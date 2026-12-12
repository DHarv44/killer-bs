import {
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  PCFShadowMap,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';

/** Gray-box lighting: late-afternoon sun, cool sky fill, fog matched to the horizon. */
export const PALETTE = {
  zenith: new Color(0x6f8fae),
  horizon: new Color(0xd9d3c4),
  fog: new Color(0xc9c6bb),
  sun: new Color(0xfff0d8),
  skyFill: new Color(0xbcd0e2),
  groundFill: new Color(0x5d5646),
};

const MOODS = {
  gravel: { horizon: 0xd9d3c4, fog: 0xc9c6bb, groundFill: 0x5d5646 },
  // Mountain tarmac: dry, bright, a warm haze over the valleys.
  tarmac: { horizon: 0xe4dac2, fog: 0xd8cfb8, groundFill: 0x6b5f49 },
  snow: { horizon: 0xe8edf2, fog: 0xdfe5eb, groundFill: 0x9aa6b2 },
};

export interface World {
  renderer: WebGLRenderer;
  scene: Scene;
  sun: DirectionalLight;
  /** Sky, fog and bounce light for the stage's surface. */
  setMood(surface: keyof typeof MOODS): void;
  /** Keeps the small shadow map centered on the car. */
  followShadow(target: Vector3): void;
}

const SUN_DIR = new Vector3(-0.55, 0.62, -0.56).normalize();
const SHADOW_EXTENT = 14;

export function createWorld(canvas: HTMLCanvasElement): World {
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  scene.background = PALETTE.fog;
  scene.fog = new Fog(PALETTE.fog, 90, 430);

  const hemi = new HemisphereLight(PALETTE.skyFill, PALETTE.groundFill, 1.35);
  scene.add(hemi);
  const sun = new DirectionalLight(PALETTE.sun, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const cam = sun.shadow.camera;
  cam.left = -SHADOW_EXTENT;
  cam.right = SHADOW_EXTENT;
  cam.top = SHADOW_EXTENT;
  cam.bottom = -SHADOW_EXTENT;
  cam.near = 1;
  cam.far = 80;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  scene.add(skyDome());

  return {
    renderer,
    scene,
    sun,
    setMood(surface) {
      const m = MOODS[surface];
      PALETTE.horizon.set(m.horizon);
      PALETTE.fog.set(m.fog);
      PALETTE.groundFill.set(m.groundFill);
      hemi.groundColor.copy(PALETTE.groundFill);
    },
    followShadow(target: Vector3) {
      // Snap to shadow texels so the shadow edge does not shimmer as the car moves.
      const texel = (SHADOW_EXTENT * 2) / sun.shadow.mapSize.x;
      const x = Math.round(target.x / texel) * texel;
      const z = Math.round(target.z / texel) * texel;
      sun.target.position.set(x, target.y, z);
      sun.position.set(x, target.y, z).addScaledVector(SUN_DIR, 40);
    },
  };
}

function skyDome(): Mesh {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { zenith: { value: PALETTE.zenith }, horizon: { value: PALETTE.horizon }, fogc: { value: PALETTE.fog } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 zenith; uniform vec3 horizon; uniform vec3 fogc;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, -1.0, 1.0);
        vec3 c = mix(horizon, zenith, smoothstep(0.02, 0.55, h));
        c = mix(fogc, c, smoothstep(-0.02, 0.12, h));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const dome = new Mesh(new SphereGeometry(500, 16, 10), mat);
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  dome.onBeforeRender = (_r, _s, camera) => dome.position.copy(camera.position);
  return dome;
}
