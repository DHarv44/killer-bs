import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { clamp, damp } from '../core/math';
import type { Stage } from '../stage/stage';
import type { CarMesh } from './carMesh';
import type { ChaseCam } from './chaseCam';

export type CamMode = 'director' | 'chase' | 'trackside' | 'heli' | 'onboard';
export const CAM_MODES: CamMode[] = ['director', 'chase', 'trackside', 'heli', 'onboard'];
export const CAM_LABEL: Record<CamMode, string> = {
  director: 'Director',
  chase: 'Chase',
  trackside: 'Trackside',
  heli: 'Helicopter',
  onboard: 'On-board',
};

interface Spot {
  s: number; // where along the road it looks
  pos: Vector3;
  why: 'jump' | 'hairpin' | 'corner';
}

export type Shot = 'chase' | 'trackside' | 'heli' | 'onboard';

const _a = new Vector3();
const _b = new Vector3();
const _fwd = new Vector3();

/**
 * Broadcast cameras. Trackside spots sit on the outside of hairpins, beside
 * jump landings and at corners along the stage, zooming to keep the car a
 * steady size. The director cuts between shots on its own; the viewer can
 * also lock any single mode.
 */
export class CameraRig {
  mode: CamMode = 'director';
  private spots: Spot[] = [];
  private shot: Shot = 'chase';
  private shotTime = 0;

  /** The shot on screen right now (the director's pick, or the chosen mode). */
  get activeShot(): Shot {
    return this.shot;
  }
  private heliPos = new Vector3();
  private heliReady = false;
  private lastTarget = -1;

  constructor(
    private chase: ChaseCam,
    stage: Stage,
  ) {
    this.buildSpots(stage);
  }

  get camera(): PerspectiveCamera {
    return this.chase.camera;
  }

  private buildSpots(stage: Stage): void {
    const tr = stage.track;
    const line = stage.line;
    const add = (s: number, lat: number, h: number, why: Spot['why']) => {
      const i = tr.indexAt(s);
      // Try the outside first, then the inside, raising the camera until it can see the road.
      for (const side of [1, -1]) {
        const l = lat * side;
        const x = tr.x[i] + tr.tz[i] * l;
        const z = tr.z[i] - tr.tx[i] * l;
        let clearOfTrees = true;
        stage.obstacles.near(x, z, 2.5, (ox, oz) => {
          if (Math.hypot(ox - x, oz - z) < 2.5) clearOfTrees = false;
        });
        if (!clearOfTrees) continue;
        const ground = stage.terrain.height(x, z);
        for (let lift = h; lift <= h + 8; lift += 2) {
          const pos = new Vector3(x, ground + lift, z);
          if (this.canSee(pos, stage, i)) {
            this.spots.push({ s, pos, why });
            return;
          }
        }
      }
    };
    for (const j of stage.jumps) {
      const i = tr.indexAt(j.s + 30);
      add(j.s + 30, (tr.hw[i] + 5) * (i % 2 ? 1 : -1), 0.9, 'jump');
    }
    let last = -Infinity;
    for (let i = 0; i < tr.n; i += 3) {
      const k = line.k[i];
      const s = tr.s[i];
      if (s < stage.startS || s > stage.finishS || Math.abs(k) < 1 / 90 || s - last < 140) continue;
      if (this.spots.some((p) => Math.abs(p.s - s) < 80)) continue;
      const hairpin = Math.abs(k) > 1 / 25;
      // Outside of the corner: right of travel (lat < 0) for a left-hander.
      add(s, -Math.sign(k) * (tr.hw[i] + (hairpin ? 7 : 5.5)), hairpin ? 3.2 : 1.8, hairpin ? 'hairpin' : 'corner');
      last = s;
    }
    this.spots.sort((a, b) => a.s - b.s);
  }

  /** Clear line from the camera to the road around sample i (terrain only). */
  private canSee(pos: Vector3, stage: Stage, i: number): boolean {
    const tr = stage.track;
    for (const di of [-15, 0, 15]) {
      const j = Math.max(0, Math.min(tr.n - 1, i + di));
      const tx = tr.x[j];
      const ty = tr.y[j] + 0.8;
      const tz = tr.z[j];
      for (let k = 1; k < 12; k++) {
        const f = k / 12;
        const x = pos.x + (tx - pos.x) * f;
        const z = pos.z + (tz - pos.z) * f;
        const y = pos.y + (ty - pos.y) * f;
        if (stage.terrain.height(x, z) > y - 0.2) return false;
      }
    }
    return true;
  }

  /** The trackside spot covering this point of the stage, if any. */
  private spotFor(s: number): Spot | null {
    let best: Spot | null = null;
    for (const p of this.spots) if (p.s > s - 25 && p.s < s + 70 && (!best || p.s < best.s)) best = p;
    return best;
  }

  cycle(): CamMode {
    this.mode = CAM_MODES[(CAM_MODES.indexOf(this.mode) + 1) % CAM_MODES.length];
    this.shotTime = 99;
    this.chase.snap();
    this.heliReady = false;
    return this.mode;
  }

  update(target: number, mesh: CarMesh, progress: number, speed: number, dt: number, stage: Stage, vel?: Vector3): void {
    if (target !== this.lastTarget) {
      this.lastTarget = target;
      this.shotTime = 99;
      this.chase.snap();
      this.heliReady = false;
    }
    this.shotTime += dt;
    const spot = this.spotFor(progress);
    let shot: Shot = this.mode === 'director' ? this.shot : this.mode;
    if (this.mode === 'director') shot = this.direct(spot);
    else if (shot === 'trackside' && !spot) shot = 'chase';
    if (shot !== this.shot) {
      this.shot = shot;
      this.shotTime = 0;
      if (shot === 'chase') this.chase.snap();
      if (shot === 'heli') this.heliReady = false;
    }
    if (shot === 'trackside' && spot) this.trackside(spot, mesh);
    else if (shot === 'heli') this.heli(mesh, dt);
    else if (shot === 'onboard') this.onboard(mesh);
    else this.chase.update(mesh, speed, dt, stage.ground, stage.obstacles, vel);
  }

  /** Director: trackside whenever a spot covers the car, otherwise mix chase, heli and on-board. */
  private direct(spot: Spot | null): Shot {
    if (spot && (this.shot === 'trackside' || this.shotTime > 2.5)) return 'trackside';
    if (this.shot === 'trackside' && this.shotTime < 1) return 'trackside';
    if (this.shot !== 'trackside' && this.shotTime < 4) return this.shot;
    if (this.shot === 'chase' && this.shotTime < 7) return 'chase';
    const r = Math.random();
    if (this.shot === 'chase') return r < 0.55 ? 'heli' : 'onboard';
    return 'chase';
  }

  private trackside(spot: Spot, mesh: CarMesh): void {
    const cam = this.camera;
    cam.position.copy(spot.pos);
    _a.copy(mesh.root.position);
    _a.y += 0.4;
    cam.lookAt(_a);
    // Zoom like a TV camera: keep the car about the same size on screen.
    const dist = cam.position.distanceTo(_a);
    const fov = clamp(MathUtils.radToDeg(2 * Math.atan(5.5 / Math.max(dist, 1))), 14, 70);
    if (Math.abs(fov - cam.fov) > 0.1) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private heli(mesh: CarMesh, dt: number): void {
    const cam = this.camera;
    _fwd.set(0, 0, 1).applyQuaternion(mesh.root.quaternion);
    _fwd.y = 0;
    _fwd.normalize();
    // Behind and off to one side, high up.
    _b.set(-_fwd.z, 0, _fwd.x);
    _a.copy(mesh.root.position).addScaledVector(_fwd, -22).addScaledVector(_b, 14);
    _a.y += 20;
    if (!this.heliReady) {
      this.heliPos.copy(_a);
      this.heliReady = true;
    }
    this.heliPos.lerp(_a, damp(1.2, dt));
    cam.position.copy(this.heliPos);
    _a.copy(mesh.root.position).addScaledVector(_fwd, 8);
    cam.lookAt(_a);
    if (cam.fov !== 38) {
      cam.fov = 38;
      cam.updateProjectionMatrix();
    }
  }

  private onboard(mesh: CarMesh): void {
    const cam = this.camera;
    // Roof camera, looking down the hood.
    _a.set(0, 1.0, 0.3).applyQuaternion(mesh.root.quaternion).add(mesh.root.position);
    cam.position.copy(_a);
    _b.set(0, 0.6, 12).applyQuaternion(mesh.root.quaternion).add(mesh.root.position);
    cam.up.set(0, 1, 0).applyQuaternion(mesh.root.quaternion);
    cam.lookAt(_b);
    cam.up.set(0, 1, 0);
    if (cam.fov !== 72) {
      cam.fov = 72;
      cam.updateProjectionMatrix();
    }
  }

  get label(): string {
    return CAM_LABEL[this.mode];
  }
}
