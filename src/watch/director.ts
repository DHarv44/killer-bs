import { Quaternion, Vector3, type Scene } from 'three';
import { CarMesh } from '../render/carMesh';
import type { CameraRig } from '../render/cameras';
import type { Dust } from '../render/dust';
import { specFor } from '../sim/carSpecs';
import type { Stage } from '../stage/stage';
import type { CarState, Playback } from './playback';
import type { Incidents } from './incidents';

const _p = new Vector3();
const _q = new Quaternion();
const _v = new Vector3();
const _fwd = new Vector3();
const _at = new Vector3();

/**
 * Draws every car that is on the stage and runs the TV director: follow the
 * car the viewer picked, or (auto) one of the player's cars when they are
 * running, otherwise the car that started most recently.
 */
export class Director {
  private meshes = new Map<number, CarMesh>();
  followed: number | null = null;
  auto = true;
  private shown: CarState | null = null;
  private last = new Map<number, Vector3>();
  private vel = new Map<number, Vector3>();
  private dustDebt = new Map<number, number>();

  constructor(
    private scene: Scene,
    private pb: Playback,
    private stage: Stage,
    private cam: CameraRig,
    private dust: Dust,
    private incidents: Incidents | null = null,
  ) {}

  pick(entryId: number): void {
    this.followed = entryId;
    this.auto = false;
  }

  setAuto(): void {
    this.auto = true;
  }

  private choose(): CarState | null {
    const cars = this.pb.cars;
    if (!this.auto && this.followed !== null) {
      const c = cars.find((x) => x.entry.id === this.followed)!;
      // A finished car has driven out of shot: hand back to the director.
      const gone = c.status === 'finished' && !this.meshes.get(c.entry.id)?.root.visible;
      if (gone) this.auto = true;
      else return c;
    }
    const running = cars.filter((c) => c.status === 'running');
    const mine = running.find((c) => c.entry.player);
    if (mine) return mine;
    // Stay on the current car while it is still running.
    if (this.shown && this.shown.status === 'running') return this.shown;
    if (running.length) return running[running.length - 1];
    // Nobody on stage: the next car on the start line.
    return cars.find((c) => c.status === 'waiting' || c.status === 'pending') ?? this.shown;
  }

  private mesh(c: CarState): CarMesh {
    let m = this.meshes.get(c.entry.id);
    if (!m) {
      m = new CarMesh(specFor(c.entry.archetype, c.entry.carClass), c.entry.livery);
      this.meshes.set(c.entry.id, m);
      this.scene.add(m.root);
    }
    return m;
  }

  update(dt: number): CarState | null {
    for (const c of this.pb.cars) {
      const pose = this.pb.pose(c, _p, _q);
      if (!pose) {
        const m = this.meshes.get(c.entry.id);
        if (m) m.root.visible = false;
        continue;
      }
      const m = this.mesh(c);
      m.root.visible = true;
      const simDt = dt * this.pb.speed;
      m.setPose(_p, _q, pose.steer, pose.speed, simDt);
      this.kickDust(c.entry.id, _p, _q, pose.speed, simDt);
    }
    const target = this.choose();
    this.shown = target;
    if (this.incidents) this.incidents.focus = target?.entry.id ?? null;
    if (this.incidents?.update(this.cam.camera)) return target;
    if (target) {
      const m = this.meshes.get(target.entry.id);
      if (m?.root.visible) {
        const pose = this.pb.pose(target, _p, _q);
        this.cam.update(target.entry.id, m, target.progress, Math.abs(pose?.speed ?? 0), dt * Math.min(this.pb.speed, 4), this.stage, this.vel.get(target.entry.id));
        // Keep the followed car visible through its own dust and smoke.
        this.dust.setView(this.cam.activeShot, this.cam.camera.position.distanceTo(m.root.position));
      } else this.startLineShot();
    }
    if (!this.auto && target) this.followed = target.entry.id;
    return target;
  }

  /** Dust from the rear wheels: more with speed, much more when sideways. */
  private kickDust(id: number, pos: Vector3, quat: Quaternion, speed: number, dt: number): void {
    let prev = this.last.get(id);
    if (!prev) {
      prev = pos.clone();
      this.last.set(id, prev);
      return;
    }
    if (dt <= 0) return;
    _v.subVectors(pos, prev).divideScalar(dt);
    prev.copy(pos);
    if (_v.lengthSq() < 90 * 90) {
      let stored = this.vel.get(id);
      if (!stored) this.vel.set(id, (stored = new Vector3()));
      stored.lerp(_v, 0.5);
    }
    const v = Math.hypot(_v.x, _v.z);
    if (v < 6 || v > 90) return;
    _fwd.set(0, 0, 1).applyQuaternion(quat);
    const slip = Math.acos(Math.max(-1, Math.min(1, (_fwd.x * _v.x + _fwd.z * _v.z) / (Math.hypot(_fwd.x, _fwd.z) * v))));
    // Thinner during a replay, so the moment is not lost in the cloud.
    const replay = this.incidents?.inScene ? 0.35 : 1;
    // Loose surfaces throw up dust at any speed; tarmac only smokes when the tires slide.
    const tarmac = this.stage.surface === 'tarmac';
    const base = tarmac ? Math.max(0, slip - 0.06) * 340 : v * 2.2 + slip * 180;
    const rate = base * replay * Math.min(1, this.pb.speed <= 4 ? 1 : 4 / this.pb.speed);
    const debt = (this.dustDebt.get(id) ?? 0) + rate * dt;
    const n = Math.floor(debt);
    this.dustDebt.set(id, debt - n);
    if (n <= 0) return;
    _at.copy(pos).addScaledVector(_fwd, -1.9);
    _at.y -= 0.35;
    _v.set(-_v.x / v, 0, -_v.z / v);
    this.dust.emit(_at, _v, speed, Math.min(n, 24), tarmac ? 0.7 + Math.min(0.8, slip * 2) : 1 + Math.min(1, slip * 2));
  }

  /** A car still waiting: park the camera behind the start line. */
  private startLineShot(): void {
    const tr = this.stage.track;
    const i = tr.indexAt(this.stage.startS - 20);
    const j = tr.indexAt(this.stage.startS + 10);
    const cam = this.cam.camera;
    cam.position.set(tr.x[i], tr.y[i] + 3, tr.z[i]);
    cam.lookAt(tr.x[j], tr.y[j] + 0.5, tr.z[j]);
  }

  dispose(): void {
    for (const m of this.meshes.values()) {
      this.scene.remove(m.root);
      m.dispose();
    }
    this.meshes.clear();
    this.last.clear();
    this.vel.clear();
    this.dust.clear();
  }
}
