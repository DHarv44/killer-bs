import {
  AmbientLight,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  PointLight,
  Quaternion,
  RingGeometry,
  Scene,
  SpotLight,
  Vector3,
} from 'three';
import { specFor } from '../sim/carSpecs';
import type { Archetype, CarClass } from '../sim/entries';
import { mergeBoxes, type BoxSpec } from './boxes';
import { CarMesh } from './carMesh';

export interface GarageCar {
  archetype: Archetype;
  cls: CarClass;
  livery: { body: number; stripe: number };
  /** 0..1: damaged cars sit up on stands. */
  damage: number;
}

/** The part of the canvas not covered by UI, as fractions of its size (y down). */
export interface Viewport {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export const FULL_VIEW: Viewport = { x0: 0, x1: 1, y0: 0, y1: 1 };

/**
 * workshop: the team's cars in their bays, the camera drifts over the whole
 *           line-up or settles on one car.
 * showroom: one car on a turntable under a spot, for choosing a livery and a car.
 */
export type GarageMode = 'workshop' | 'showroom';

const BAY = 3.8;
const CAR_RADIUS = 2.5;
const _v = new Vector3();
const _q = new Quaternion();
const UP = new Vector3(0, 1, 0);

/** The workshop: concrete floor, painted bays, benches, tire stacks, your cars, a slow camera. */
export class GarageScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(40, 1, 0.1, 200);
  private cars: { mesh: CarMesh; stands: Mesh | null; x: number; y: number; yaw: number }[] = [];
  private mode: GarageMode = 'workshop';
  private focusIndex: number | null = null;
  private t = Math.random() * 10;
  private spin = 0.6;
  private width = 1;
  private height = 1;
  private turntable: Group;
  private bays: Mesh | null = null;
  private banner: MeshLambertMaterial;
  private spot: SpotLight;
  // Smoothed camera state.
  private target = new Vector3(0, 0.6, 0);
  private dist = 9;
  private off = { x: 0, y: 0 };
  private snap = true;
  private fog = new Fog(0x15171a, 16, 38);

  constructor() {
    this.scene.background = new Color(0x15171a);
    this.scene.fog = this.fog;
    this.scene.add(new AmbientLight(0xbfc4cc, 0.95));
    const key = new DirectionalLight(0xfff1dc, 1.2);
    key.position.set(4, 9, 6);
    this.scene.add(key);
    for (const x of [-7, 0, 7]) {
      const lamp = new PointLight(0xffe9c4, 10, 13, 1.6);
      lamp.position.set(x, 4.4, -1);
      this.scene.add(lamp);
    }
    // One spot follows the car being looked at: it grounds the car with a shadow.
    this.spot = new SpotLight(0xfff4e0, 60, 16, 0.55, 0.5, 1.4);
    this.spot.position.set(0, 7, 2);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(512, 512);
    this.spot.shadow.camera.near = 2;
    this.spot.shadow.camera.far = 14;
    this.scene.add(this.spot, this.spot.target);

    const b: BoxSpec[] = [
      { size: [34, 0.1, 18], pos: [0, -0.05, 0], color: 0x55575a },
      { size: [34, 7, 0.3], pos: [0, 3.5, -6.2], color: 0x363b41 },
      { size: [0.3, 7, 18], pos: [-14, 3.5, 0], color: 0x30353b },
      { size: [0.3, 7, 18], pos: [14, 3.5, 0], color: 0x30353b },
      // Hazard band along the back wall.
      { size: [34, 0.5, 0.32], pos: [0, 0.9, -6.05], color: 0xf2c230 },
      // Workbench, tool wall, a drawer chest.
      { size: [4, 0.9, 0.9], pos: [-9, 0.45, -5.4], color: 0x6d4b2f },
      { size: [3.6, 1.6, 0.1], pos: [-9, 2.3, -6.0], color: 0x24272b },
      { size: [0.9, 1.2, 0.6], pos: [-6.4, 0.6, -5.5], color: 0xa8321f },
      // Tire stacks.
      ...[0, 1, 2, 3].map((k): BoxSpec => ({ size: [0.7, 0.24, 0.7], pos: [9.5, 0.12 + k * 0.25, -5], color: 0x1b1b1d })),
      ...[0, 1, 2].map((k): BoxSpec => ({ size: [0.7, 0.24, 0.7], pos: [10.4, 0.12 + k * 0.25, -4.8], color: 0x1b1b1d })),
      ...[0, 1, 2, 3, 4].map((k): BoxSpec => ({ size: [0.7, 0.24, 0.7], pos: [11.3, 0.12 + k * 0.25, -5.1], color: 0x1b1b1d })),
      // Oil drums and an engine on a stand.
      { size: [0.6, 0.9, 0.6], pos: [12, 0.45, -3], color: 0x2a5db0 },
      { size: [0.6, 0.9, 0.6], pos: [12, 0.45, -2.2], color: 0xc4302b },
      { size: [0.9, 0.7, 0.7], pos: [-11.5, 0.95, -2], color: 0x8a8d91 },
      { size: [0.2, 0.6, 0.2], pos: [-11.5, 0.3, -2], color: 0x2a2a2a },
    ];
    const props = new Mesh(mergeBoxes(b), new MeshLambertMaterial({ vertexColors: true }));
    props.receiveShadow = true;
    this.scene.add(props);

    // Team banner on the back wall, in the team's colors.
    this.banner = new MeshLambertMaterial({ color: 0x2a5db0 });
    const banner = new Mesh(mergeBoxes([{ size: [10, 0.9, 0.08], pos: [0, 2.7, -6.0], color: 0xffffff }]), this.banner);
    this.scene.add(banner);

    // Turntable: a low disc with a yellow ring.
    this.turntable = new Group();
    const disc = new Mesh(new CylinderGeometry(3.1, 3.2, 0.12, 48), new MeshLambertMaterial({ color: 0x2b2e33 }));
    disc.position.y = 0.06;
    disc.receiveShadow = true;
    const ring = new Mesh(new RingGeometry(3.0, 3.12, 48).rotateX(-Math.PI / 2), new MeshLambertMaterial({ color: 0xf2c230 }));
    ring.position.y = 0.125;
    this.turntable.add(disc, ring);
    this.turntable.visible = false;
    this.scene.add(this.turntable);
  }

  setMode(mode: GarageMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.turntable.visible = mode === 'showroom';
    this.layout();
    this.snap = true;
  }

  /** null = the whole line-up. */
  focus(i: number | null): void {
    this.focusIndex = i !== null && i >= 0 && i < this.cars.length ? i : null;
  }

  setTeam(livery: { body: number; stripe: number }): void {
    this.banner.color.setHex(livery.stripe === 0x111418 ? livery.body : livery.stripe);
  }

  setCars(cars: GarageCar[]): void {
    for (const c of this.cars) {
      this.scene.remove(c.mesh.root);
      c.mesh.dispose();
      if (c.stands) {
        this.scene.remove(c.stands);
        c.stands.geometry.dispose();
      }
    }
    this.cars = cars.map((c) => {
      const mesh = new CarMesh(specFor(c.archetype, c.cls), c.livery);
      this.scene.add(mesh.root);
      return { mesh, stands: null, x: 0, y: c.damage > 0.2 ? 0.9 : 0.62, yaw: 0 };
    });
    this.layout(cars);
    if (this.focusIndex !== null && this.focusIndex >= this.cars.length) this.focusIndex = null;
  }

  /** Bays side by side; a damaged car stands on axle stands. */
  private layout(src?: GarageCar[]): void {
    const n = this.cars.length;
    const show = this.mode === 'showroom';
    if (this.bays) {
      this.scene.remove(this.bays);
      this.bays.geometry.dispose();
      this.bays = null;
    }
    const lines: BoxSpec[] = [];
    this.cars.forEach((c, i) => {
      c.x = show ? 0 : (i - (n - 1) / 2) * BAY;
      c.yaw = show ? 0 : 0.42 - (n > 1 ? (i / (n - 1) - 0.5) * 0.3 : 0);
      if (show) c.y = 0.74;
      else if (src) c.y = src[i].damage > 0.2 ? 0.9 : 0.62;
      c.mesh.root.visible = !show || i === 0;
      if (!show) {
        // Painted bay: two side lines and a stop line.
        const x = c.x;
        lines.push(
          { size: [0.08, 0.012, 5.2], pos: [x - BAY / 2 + 0.2, 0.006, 0.2], color: 0xd9b13a },
          { size: [0.08, 0.012, 5.2], pos: [x + BAY / 2 - 0.2, 0.006, 0.2], color: 0xd9b13a },
          { size: [BAY - 0.4, 0.012, 0.08], pos: [x, 0.006, -2.4], color: 0xd9b13a },
        );
      }
      if (c.stands) {
        this.scene.remove(c.stands);
        c.stands.geometry.dispose();
        c.stands = null;
      }
      if (!show && c.y > 0.8) {
        const s: BoxSpec[] = [-1, 1].flatMap((sx) => [-1.2, 1.2].map((sz): BoxSpec => ({ size: [0.16, 0.5, 0.16], pos: [sx * 0.7, 0.25, sz], color: 0xc4302b })));
        c.stands = new Mesh(mergeBoxes(s), new MeshLambertMaterial({ vertexColors: true }));
        c.stands.position.x = c.x;
        c.stands.rotation.y = c.yaw;
        this.scene.add(c.stands);
      }
      this.pose(c, c.yaw);
    });
    if (lines.length) {
      this.bays = new Mesh(mergeBoxes(lines), new MeshLambertMaterial({ vertexColors: true }));
      this.scene.add(this.bays);
    }
  }

  private pose(c: (typeof this.cars)[number], yaw: number): void {
    c.mesh.setPose(_v.set(c.x, c.y, 0), _q.setFromAxisAngle(UP, yaw), 0.18, 0, 0);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Frame the subject inside the visible part of the canvas: the projection
   * center moves there (view offset), and the distance fits the subject to it.
   */
  update(dt: number, vp: Viewport = FULL_VIEW): void {
    this.t += dt;
    const show = this.mode === 'showroom';
    const n = this.cars.length;
    const f = show ? 0 : this.focusIndex;
    let tx = 0;
    let radius = CAR_RADIUS;
    if (show) {
      radius = 3.3;
      this.spin += dt * 0.35;
      if (this.cars[0]) this.pose(this.cars[0], this.spin);
      this.turntable.rotation.y = this.spin;
    } else if (f !== null && this.cars[f]) {
      tx = this.cars[f].x;
    } else if (n > 1) {
      radius = ((n - 1) * BAY) / 2 + CAR_RADIUS;
    }
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 3.2);
    this.snap = false;
    this.target.x += (tx - this.target.x) * k;

    // Distance that fits the subject's radius in the visible window.
    const tanV = Math.tan(((this.camera.fov / 2) * Math.PI) / 180);
    const visW = Math.max(0.2, vp.x1 - vp.x0);
    const visH = Math.max(0.2, vp.y1 - vp.y0);
    const fit = Math.min(tanV * visH, tanV * this.camera.aspect * visW);
    const want = (radius / fit) * (show ? 1.08 : 1.3) + 1.2;
    this.dist += (want - this.dist) * k;
    // Haze starts behind the subject, however far back the camera has to sit.
    this.fog.near = this.dist + 4;
    this.fog.far = this.dist + 26;

    // Orbit: a slow sway around a front three-quarter view.
    // A focused car is seen from its outer side, so its neighbors stay out of the shot.
    const side = f !== null && n > 1 ? Math.sign(tx) : 0;
    const yaw = show ? 0.62 + Math.sin(this.t * 0.11) * 0.08 : side !== 0 ? side * (0.55 + Math.sin(this.t * 0.09) * 0.18) : 0.3 + Math.sin(this.t * 0.09) * 0.3;
    const pitch = show ? 0.3 : 0.34 + Math.sin(this.t * 0.07) * 0.04;
    const tgt = this.target;
    this.camera.position.set(tgt.x + Math.sin(yaw) * Math.cos(pitch) * this.dist, tgt.y + Math.sin(pitch) * this.dist, tgt.z + Math.cos(yaw) * Math.cos(pitch) * this.dist);
    this.camera.lookAt(tgt);

    // Put the projection center at the center of the visible window.
    const ox = (0.5 - (vp.x0 + vp.x1) / 2) * this.width;
    const oy = (0.5 - (vp.y0 + vp.y1) / 2) * this.height;
    this.off.x += (ox - this.off.x) * k;
    this.off.y += (oy - this.off.y) * k;
    this.camera.setViewOffset(this.width, this.height, this.off.x, this.off.y, this.width, this.height);

    this.spot.position.set(tgt.x + 1.5, 7, 3);
    this.spot.target.position.set(tgt.x, 0, 0);
    this.spot.angle = show || f !== null || n <= 1 ? 0.5 : 0.9;
  }
}
