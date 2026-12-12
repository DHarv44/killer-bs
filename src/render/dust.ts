import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Float32BufferAttribute,
  Mesh,
  NormalBlending,
  ShaderMaterial,
  Vector3,
} from 'three';

const MAX = 3000;

/**
 * Gravel dust: soft camera-facing puffs that billow up, drift and fade,
 * hanging in the air after a car has gone. One draw call for every car's dust.
 *
 * Billboards rather than GL points: phones cap point sprites at a few hundred
 * pixels and drop a point entirely once its center leaves the screen, which
 * made big close puffs vanish exactly where they matter (behind the car,
 * in front of the chase camera).
 */
export class Dust {
  readonly mesh: Mesh;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private age = new Float32Array(MAX).fill(1e9);
  private life = new Float32Array(MAX).fill(1);
  private grow = new Float32Array(MAX).fill(1);
  private spin = new Float32Array(MAX);
  private inst = new Float32Array(MAX * 4); // x, y, z, size
  private look = new Float32Array(MAX * 2); // alpha, rotation
  private next = 0;
  private instAttr: InstancedBufferAttribute;
  private lookAttr: InstancedBufferAttribute;

  /** How much the surface throws up (tarmac only tire smoke, gravel and snow a lot). */
  amount = 1;
  private lifeScale = 1;
  private mat: ShaderMaterial;

  /**
   * How thick the cloud may look for this camera. Chase and on-board look
   * through the cloud at the car, so what is in front of it is thinned out;
   * from the helicopter the whole cloud is halved.
   */
  setView(shot: 'chase' | 'trackside' | 'heli' | 'onboard', focusDistance: number): void {
    const u = this.mat.uniforms;
    u.focus.value = focusDistance;
    u.clear.value = shot === 'chase' ? 0.12 : shot === 'onboard' ? 0.08 : shot === 'trackside' ? 0.5 : 0.6;
    u.opacity.value = shot === 'heli' ? 0.5 : 1;
  }

  /** Dust for gravel, spray for snow, a faint haze of tire smoke on tarmac. */
  setSurface(surface: 'gravel' | 'tarmac' | 'snow'): void {
    const [c, s, a] = surface === 'snow' ? [0xffffff, 0xc8d3dd, 1] : surface === 'tarmac' ? [0xf2f2ef, 0xb4b4b0, 0.45] : [0xf3ead6, 0xb9a888, 1];
    (this.mat.uniforms.color.value as Color).set(c);
    (this.mat.uniforms.shade.value as Color).set(s);
    this.amount = a;
    // Tire smoke thins out quickly; dust and snow spray hang in the air.
    this.lifeScale = surface === 'tarmac' ? 0.55 : 1;
    this.clear();
  }

  constructor(color = new Color(0xf3ead6)) {
    const geo = new InstancedBufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.instAttr = new InstancedBufferAttribute(this.inst, 4).setUsage(DynamicDrawUsage);
    this.lookAttr = new InstancedBufferAttribute(this.look, 2).setUsage(DynamicDrawUsage);
    geo.setAttribute('puff', this.instAttr);
    geo.setAttribute('look', this.lookAttr);
    geo.instanceCount = MAX;

    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      uniforms: { color: { value: color }, shade: { value: new Color(0xb9a888) }, focus: { value: 1e4 }, clear: { value: 1 }, opacity: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 puff; attribute vec2 look;
        uniform float focus; uniform float clear; uniform float opacity;
        varying vec2 vUv; varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(puff.xyz, 1.0);
          float c = cos(look.y), s = sin(look.y);
          vec2 corner = mat2(c, s, -s, c) * position.xy;
          mv.xy += corner * puff.w;
          vUv = position.xy;
          // Thin out puffs right at the lens so the screen never fogs solid.
          float d = -mv.z;
          vA = look.x * smoothstep(1.2, 4.8, d);
          // Between the camera and the car being followed: thin it right out,
          // so the car reads through its own cloud. Behind the car: full.
          vA *= mix(clear, 1.0, smoothstep(focus - 3.0, focus + 0.5, d)) * opacity;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color; uniform vec3 shade;
        varying vec2 vUv; varying float vA;
        void main() {
          float r = dot(vUv, vUv) * 4.0;
          if (r > 1.0) discard;
          float soft = (1.0 - r) * (1.0 - r * 0.35);
          // Sunlit on top, darker underneath: reads as a volume, not a decal.
          vec3 col = mix(shade, color, clamp(0.55 + vUv.y * 0.9, 0.0, 1.0));
          gl_FragColor = vec4(col, vA * soft);
        }`,
    });
    this.mat = mat;
    this.mesh = new Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /**
   * Spawn `count` puffs at `at` (between the rear wheels), thrown back along
   * `back` (unit, horizontal). `side` is the car's left vector.
   */
  emit(at: Vector3, back: Vector3, speed: number, count: number, heavy = 1): void {
    count = Math.round(count * this.amount);
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % MAX;
      const o = i * 3;
      const side = Math.random() < 0.5 ? -1 : 1;
      this.pos[o] = at.x - back.z * side * 0.8 + (Math.random() - 0.5) * 0.6;
      this.pos[o + 1] = at.y + 0.1 + Math.random() * 0.3;
      this.pos[o + 2] = at.z + back.x * side * 0.8 + (Math.random() - 0.5) * 0.6;
      // Dragged along in the car's wake at first, then left hanging as the car
      // pulls away; thrown up and out off the tires.
      const kick = -speed * (0.1 + Math.random() * 0.2);
      const out = 1.5 + Math.random() * 3.5;
      this.vel[o] = back.x * kick - back.z * side * out;
      this.vel[o + 1] = 2 + Math.random() * 3.5 * heavy;
      this.vel[o + 2] = back.z * kick + back.x * side * out;
      this.age[i] = 0;
      this.life[i] = (3.5 + Math.random() * 4.5) * this.lifeScale;
      this.grow[i] = (0.8 + Math.random() * 0.6) * heavy;
      this.spin[i] = Math.random() * 6.28;
    }
  }

  update(dt: number): void {
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < MAX; i++) {
      const a = (this.age[i] += dt);
      const t = a / this.life[i];
      const q = i * 4;
      if (t >= 1) {
        this.inst[q + 3] = 0;
        this.look[i * 2] = 0;
        continue;
      }
      const o = i * 3;
      this.vel[o] *= drag;
      this.vel[o + 1] = this.vel[o + 1] * drag + 0.25 * dt; // warm, light dust keeps rising a little
      this.vel[o + 2] *= drag;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      this.inst[q] = this.pos[o];
      this.inst[q + 1] = this.pos[o + 1];
      this.inst[q + 2] = this.pos[o + 2];
      this.inst[q + 3] = (2.2 + 9 * Math.sqrt(t)) * this.grow[i];
      this.look[i * 2] = 0.85 * Math.min(1, t * 40) * (1 - t) ** 1.2;
      this.look[i * 2 + 1] = this.spin[i] + a * 0.3;
    }
    this.instAttr.needsUpdate = true;
    this.lookAttr.needsUpdate = true;
  }

  clear(): void {
    this.age.fill(1e9);
  }
}
