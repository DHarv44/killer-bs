import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { CrowdMesh, JACKETS, latFor, type Passing } from '../render/crowdMesh';
import { Ragdoll, SEGMENTS, type RagdollWorld } from '../render/ragdoll';
import { specFor } from '../sim/carSpecs';
import type { Incident, IncidentTier } from '../sim/crowdSim';
import { spectatorPos } from '../sim/crowdSim';
import type { Stage } from '../stage/stage';
import type { CarState, Playback } from './playback';

/** How each tier is shown: lead-in and follow-through (car seconds), slow-motion rate. */
const SCENE: Record<IncidentTier, { pre: number; post: number; rate: number; dist: number; height: number }> = {
  close: { pre: 1.4, post: 1.3, rate: 0.3, dist: 9, height: 1.6 },
  minor: { pre: 1.8, post: 4.5, rate: 0.25, dist: 11, height: 2.2 },
  massive: { pre: 2.2, post: 6, rate: 0.22, dist: 16, height: 4.5 },
};
export const TIER_LABEL: Record<IncidentTier, string> = { close: 'Close call', minor: 'Spectator hit', massive: 'Into the crowd' };

interface Live {
  car: CarState;
  inc: Incident;
  dolls: Ragdoll[];
}

interface Scene_ {
  live: Live;
  resumeClock: number;
  resumeSpeed: number;
  end: number;
  eye: Vector3;
  look: Vector3;
}

const _p = new Vector3();
const _q = new Quaternion();
const _v = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _m = new Matrix4();
const _s = new Vector3();
const _up = new Vector3(0, 1, 0);
const _c = new Color();
const MAX_SEG = 10 * SEGMENTS.length;

/**
 * Spectators on the broadcast: the crowd itself, ragdolls for anyone struck,
 * and the special scenes. A scene rewinds the broadcast a couple of seconds,
 * replays the moment in slow motion from a low trackside camera, then cuts
 * back to live. A hit into the crowd red-flags the stage.
 */
export class Incidents {
  readonly crowd: CrowdMesh;
  private live: Live[] = [];
  private seen = new Set<string>();
  private scene_: Scene_ | null = null;
  private limbs: InstancedMesh;
  private heads: InstancedMesh;
  redFlag: Live | null = null;
  /** Shown in the broadcast while a scene plays. */
  banner = '';
  /** The car on screen: close calls are only replayed for it. */
  focus: number | null = null;
  private lastClose = -1e9;
  private lookAt = new Vector3();

  constructor(
    private scene: Scene,
    private stage: Stage,
    private pb: Playback,
    /** Cleared when a replay starts, so the moment is not lost in old dust. */
    private dust: { clear(): void } | null = null,
  ) {
    this.crowd = new CrowdMesh(scene, stage);
    const mat = new MeshLambertMaterial();
    this.limbs = new InstancedMesh(new BoxGeometry(1, 1, 1), mat, MAX_SEG);
    this.heads = new InstancedMesh(new BoxGeometry(0.24, 0.26, 0.24), new MeshLambertMaterial({ color: 0xe0b48f }), 10);
    for (const m of [this.limbs, this.heads]) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.count = 0;
      scene.add(m);
    }
  }

  get inScene(): boolean {
    return this.scene_ !== null;
  }

  /** Called every frame after the playback clock moved. Returns a camera override during a scene. */
  update(camera: PerspectiveCamera): boolean {
    const pb = this.pb;
    const passing: Passing[] = [];
    for (const c of pb.cars) {
      if (c.status !== 'running' || !c.run) continue;
      const pose = pb.pose(c, _p, _q);
      passing.push({ key: c.entry.id, s: c.progress, speed: Math.abs(pose?.speed ?? 0) });
      for (const inc of c.run.incidents) {
        const key = `${c.entry.id}:${inc.t}`;
        if (c.t < inc.t || this.seen.has(key)) continue;
        this.seen.add(key);
        this.start(c, inc);
      }
    }
    // Rewinding before an incident takes it back (and its ragdolls).
    this.live = this.live.filter((l) => {
      const t = this.pb.clock - l.car.start;
      if (t >= l.inc.t - 0.05 || this.scene_?.live === l) return true;
      this.seen.delete(`${l.car.entry.id}:${l.inc.t}`);
      for (const id of l.inc.ids) this.crowd.hidden.delete(id);
      return false;
    });
    this.crowd.update(passing, pb.clock);
    this.drawDolls();
    return this.runScene(camera);
  }

  private start(car: CarState, inc: Incident): void {
    const dolls: Ragdoll[] = [];
    if (inc.tier !== 'close') {
      const world = this.world(car);
      for (const id of inc.ids) {
        const sp = this.stage.crowd[id];
        // Where they were standing at the moment of the hit.
        const lat = latFor(sp, [{ key: car.entry.id, s: inc.s, speed: Math.hypot(inc.vx, inc.vz) }]);
        spectatorPos(this.stage.track, sp, lat, _a);
        _a.y = this.stage.ground.height(_a.x, _a.z);
        const yaw = Math.atan2(inc.vx, inc.vz) + Math.PI + (sp.id % 3) - 1;
        dolls.push(new Ragdoll(inc.t - 0.05, _a.clone(), yaw, world, inc.tier === 'minor'));
        this.crowd.hidden.add(id);
      }
    }
    const live = { car, inc, dolls };
    this.live.push(live);
    const worth = inc.tier !== 'close' || (car.entry.id === this.focus && this.pb.clock - this.lastClose > 45);
    if (worth && !this.scene_) {
      if (inc.tier === 'close') this.lastClose = this.pb.clock;
      this.beginScene(live);
    }
    else if (inc.tier === 'massive') this.redFlag = live;
  }

  private world(car: CarState): RagdollWorld {
    const spec = specFor(car.entry.archetype, car.entry.carClass);
    const prev = new Vector3();
    const pq = new Quaternion();
    return {
      height: (x, z) => this.stage.ground.height(x, z),
      half: spec.halfExtents,
      offsetY: spec.bodyOffsetY,
      car: (t, pos, quat, vel) => {
        if (!this.pb.poseAt(car, t, pos, quat)) return false;
        this.pb.poseAt(car, t - 0.02, prev, pq);
        vel.subVectors(pos, prev).divideScalar(0.02);
        return true;
      },
    };
  }

  private beginScene(live: Live): void {
    const k = SCENE[live.inc.tier];
    const inc = live.inc;
    // A low camera on the spectators' side, well back from the road and a
    // little ahead of the moment, looking back at the car as it arrives.
    const sp = Math.hypot(inc.vx, inc.vz) || 1;
    const fx = inc.vx / sp || 0;
    const fz = inc.vz / sp || 1;
    const who = this.stage.crowd[live.inc.ids[0]];
    const side = who && who.lat < 0 ? -1 : 1; // + = left of travel
    const eye = new Vector3(inc.px + fz * side * k.dist + fx * k.dist * 0.55, 0, inc.pz - fx * side * k.dist + fz * k.dist * 0.55);
    eye.y = this.stage.ground.height(eye.x, eye.z) + k.height;
    this.scene_ = {
      live,
      resumeClock: this.pb.clock,
      resumeSpeed: this.pb.speed,
      end: inc.t + k.post,
      eye,
      look: new Vector3(inc.px, inc.py, inc.pz),
    };
    this.pb.clock = live.car.start + inc.t - k.pre;
    this.dust?.clear();
    this.pb.speed = k.rate;
    this.lookAt.set(inc.px, inc.py, inc.pz);
    this.banner = TIER_LABEL[live.inc.tier];
  }

  private runScene(camera: PerspectiveCamera): boolean {
    const sc = this.scene_;
    if (!sc) return false;
    const t = this.pb.clock - sc.live.car.start;
    if (t >= sc.end) {
      this.pb.clock = Math.max(sc.resumeClock, this.pb.clock);
      this.pb.speed = sc.resumeSpeed;
      this.scene_ = null;
      this.banner = '';
      if (sc.live.inc.tier === 'massive') this.redFlag = sc.live;
      return false;
    }
    // Before the hit, frame the car arriving; after it, follow whoever was struck.
    const doll = sc.live.dolls[0];
    if (doll && t > sc.live.inc.t) _v.fromArray(doll.p, 3 * 2);
    else {
      this.pb.poseAt(sc.live.car, t, _p, _q);
      _v.copy(sc.look).lerp(_p, 0.45);
    }
    this.lookAt.lerp(_v, this.lookAt.distanceToSquared(_v) > 400 ? 1 : 0.12);
    _v.copy(this.lookAt);
    camera.position.copy(sc.eye);
    camera.lookAt(_v);
    return true;
  }

  private drawDolls(): void {
    let n = 0;
    let h = 0;
    for (const l of this.live) {
      const t = this.pb.clock - l.car.start;
      for (let di = 0; di < l.dolls.length; di++) {
        const d = l.dolls[di];
        d.advanceTo(t);
        _c.setHex(JACKETS[this.stage.crowd[l.inc.ids[di]].look]);
        for (const [a, b, w] of SEGMENTS) {
          if (n >= MAX_SEG) break;
          _a.fromArray(d.p, a * 3);
          _b.fromArray(d.p, b * 3);
          _p.addVectors(_a, _b).multiplyScalar(0.5);
          _v.subVectors(_b, _a);
          const len = _v.length();
          _q.setFromUnitVectors(_up, _v.divideScalar(len || 1));
          _m.compose(_p, _q, _s.set(w, len + 0.08, w * 0.75));
          this.limbs.setMatrixAt(n, _m);
          this.limbs.setColorAt(n, a === 2 ? _c.setHex(0x2b2b30) : _c);
          n++;
        }
        if (h < 10) {
          _m.compose(_p.fromArray(d.p, 0), _q.identity(), _s.set(1, 1, 1));
          this.heads.setMatrixAt(h++, _m);
        }
      }
    }
    this.limbs.count = n;
    this.heads.count = h;
    this.limbs.instanceMatrix.needsUpdate = true;
    if (this.limbs.instanceColor) this.limbs.instanceColor.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.crowd.dispose();
    for (const m of [this.limbs, this.heads]) {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as MeshLambertMaterial).dispose();
    }
  }
}
