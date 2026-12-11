import { Color, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3, type Scene } from 'three';
import { spectatorLat, tauFor, type Spectator } from '../stage/crowd';
import type { Stage } from '../stage/stage';
import { mergeBoxes } from './boxes';

/** Jacket colors: mid-80s anoraks. */
export const JACKETS = [0xc4302b, 0x2a5db0, 0xf2c230, 0x2f6d3a, 0xe07a1f, 0x6a2c7a, 0xe8e2d4, 0x1f2a36];

/** The car that matters to a spectator right now. */
export interface Passing {
  key: number; // entry id
  s: number; // road distance
  speed: number; // m/s
}

const _m = new Matrix4();
const _q = new Quaternion();
const _p = new Vector3();
const _s = new Vector3(1, 1, 1);
const _up = new Vector3(0, 1, 0);
const _c = new Color();

/**
 * The crowd as one instanced draw: blocky people who stand in the road and
 * scatter to the verge as cars come, using the same stateless dodge model as
 * the simulation. People who are currently ragdolls are hidden here.
 */
export class CrowdMesh {
  readonly mesh: InstancedMesh;
  readonly hidden = new Set<number>();
  private yaw: Float32Array;

  constructor(
    private scene: Scene,
    private stage: Stage,
  ) {
    const geo = mergeBoxes([
      { size: [0.16, 0.82, 0.18], pos: [-0.11, 0.41, 0], color: 0x2b2b30 },
      { size: [0.16, 0.82, 0.18], pos: [0.11, 0.41, 0], color: 0x2b2b30 },
      { size: [0.46, 0.62, 0.26], pos: [0, 1.13, 0], color: 0xffffff },
      { size: [0.12, 0.58, 0.14], pos: [-0.3, 1.12, 0.02], color: 0xffffff },
      { size: [0.12, 0.58, 0.14], pos: [0.3, 1.12, 0.02], color: 0xffffff },
      { size: [0.24, 0.26, 0.24], pos: [0, 1.6, 0], color: 0xe0b48f },
    ]);
    const crowd = stage.crowd;
    this.mesh = new InstancedMesh(geo, new MeshLambertMaterial({ vertexColors: true }), Math.max(1, crowd.length));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.yaw = new Float32Array(crowd.length);
    const tr = stage.track;
    crowd.forEach((p, k) => {
      const i = tr.indexAt(p.s);
      // Face the road (toward the centerline), a little turned toward oncoming cars.
      const toward = p.lat > 0 ? -1 : 1;
      this.yaw[k] = Math.atan2(tr.tz[i] * toward, -tr.tx[i] * toward) - 0.5 * toward;
      this.mesh.setColorAt(k, _c.setHex(JACKETS[p.look]));
    });
    this.mesh.count = crowd.length;
    scene.add(this.mesh);
  }

  /** Place everyone for the cars currently on the stage. */
  update(cars: Passing[], clock: number): void {
    const crowd = this.stage.crowd;
    const tr = this.stage.track;
    for (let k = 0; k < crowd.length; k++) {
      const p = crowd[k];
      if (this.hidden.has(p.id)) {
        _m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(k, _m);
        continue;
      }
      const lat = latFor(p, cars);
      const i = tr.indexAt(p.s);
      _p.set(tr.x[i] + tr.tz[i] * lat, this.stage.ground.height(tr.x[i] + tr.tz[i] * lat, tr.z[i] - tr.tx[i] * lat), tr.z[i] - tr.tx[i] * lat);
      const moving = Math.abs(lat - p.lat) > 0.05 && Math.abs(lat - p.safe) > 0.05;
      // Hop while running; otherwise a small idle sway so the crowd is alive.
      _p.y += moving ? Math.abs(Math.sin(clock * 11 + k)) * 0.12 : 0;
      _q.setFromAxisAngle(_up, this.yaw[k] + (moving ? Math.sign(p.safe - p.lat) * 1.2 : Math.sin(clock * 0.7 + k) * 0.25));
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(k, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshLambertMaterial).dispose();
  }
}

/** Lateral position for the passing car nearest in time (the one they are reacting to). */
export function latFor(p: Spectator, cars: Passing[]): number {
  let best: Passing | null = null;
  let bestTau = Infinity;
  for (const c of cars) {
    const tau = tauFor(p, c.s, c.speed);
    const key = tau >= 0 ? tau : -tau * 0.5; // a car that just passed still matters
    if (key < bestTau) {
      bestTau = key;
      best = c;
    }
  }
  return best ? spectatorLat(p, tauFor(p, best.s, best.speed), best.key) : p.lat;
}
