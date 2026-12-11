import { Quaternion, Vector3 } from 'three';
import type { Entry } from '../sim/entries';
import { FRAME, FRAME_HZ, type StageRun } from '../sim/runStage';

export type CarStatus = 'waiting' | 'pending' | 'running' | 'finished' | 'dnf';

export interface CarState {
  entry: Entry;
  start: number; // stage clock when this car leaves the line, s
  run?: StageRun;
  status: CarStatus;
  t: number; // own stage time, s
  progress: number; // m along the road
}

const _qa = new Quaternion();
const _qb = new Quaternion();

/** Duration of a recording in seconds. */
export const runLength = (r: StageRun) => (r.frames.length / FRAME - 1) / FRAME_HZ;

/** Stage time a run reached a distance along the road (linear between samples). */
export function timeAt(run: StageRun, s: number): number | null {
  const p = run.progress;
  if (p.length === 0 || s > p[p.length - 1]) return null;
  let lo = 0;
  let hi = p.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (p[mid] < s) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return 0;
  const a = p[lo - 1];
  const b = p[lo];
  const f = b > a ? (s - a) / (b - a) : 0;
  return (lo - 1 + f) / FRAME_HZ;
}

/**
 * The stage as it is broadcast: cars leave the line at fixed intervals and
 * play back their recordings on one shared clock. The clock never runs past a
 * car whose recording has not arrived yet.
 */
export class Playback {
  clock = 0;
  speed = 1;
  readonly cars: CarState[];

  constructor(entries: Entry[], readonly interval: number) {
    this.cars = entries.map((entry, i) => ({ entry, start: i * interval, status: 'waiting', t: 0, progress: 0 }));
  }

  addRun(run: StageRun): void {
    const car = this.cars.find((c) => c.entry.id === run.entryId);
    if (car) car.run = run;
  }

  /** Latest clock the broadcast can show with the recordings available so far. */
  private limit(): number {
    for (const c of this.cars) if (!c.run) return c.start;
    return this.end;
  }

  get end(): number {
    let e = 0;
    for (const c of this.cars) e = Math.max(e, c.start + (c.run ? runLength(c.run) : 0) + 3);
    return e;
  }

  get complete(): boolean {
    return this.cars.every((c) => c.run) && this.clock >= this.end;
  }

  get waitingForSim(): boolean {
    return this.clock >= this.limit() && !this.cars.every((c) => c.run);
  }

  advance(dt: number): void {
    this.clock = Math.min(this.clock + dt * this.speed, this.limit());
    for (const c of this.cars) this.update(c);
  }

  skipToEnd(): void {
    this.clock = this.limit();
    for (const c of this.cars) this.update(c);
  }

  private update(c: CarState): void {
    const t = this.clock - c.start;
    c.t = Math.max(0, t);
    if (t < 0) {
      c.status = 'waiting';
      return;
    }
    if (!c.run) {
      c.status = 'pending';
      return;
    }
    const len = runLength(c.run);
    if (t >= len) {
      c.status = c.run.time === null ? 'dnf' : 'finished';
      c.t = c.run.time ?? len;
      c.progress = c.run.reached;
      return;
    }
    c.status = 'running';
    const i = Math.min(c.run.progress.length - 1, Math.floor(t * FRAME_HZ));
    c.progress = c.run.progress[i];
  }

  /** Interpolated pose. Returns false if the car is not on the stage to be drawn. */
  pose(c: CarState, pos: Vector3, quat: Quaternion): { speed: number; steer: number } | null {
    if (!c.run || c.status === 'waiting' || c.status === 'pending') return null;
    const t = this.clock - c.start;
    if (c.status === 'finished' && t > runLength(c.run) + 1.5) return null;
    return this.poseAt(c, t, pos, quat);
  }

  /** Pose at the car's own stage time `t` (clamped to its recording). */
  poseAt(c: CarState, t: number, pos: Vector3, quat: Quaternion): { speed: number; steer: number } | null {
    if (!c.run) return null;
    const len = runLength(c.run);
    t = Math.max(0, t);
    const f = Math.min(t, len) * FRAME_HZ;
    const i = Math.min(Math.floor(f), c.run.frames.length / FRAME - 1);
    const j = Math.min(i + 1, c.run.frames.length / FRAME - 1);
    const a = f - i;
    const fr = c.run.frames;
    const o = i * FRAME;
    const p = j * FRAME;
    pos.set(fr[o] + (fr[p] - fr[o]) * a, fr[o + 1] + (fr[p + 1] - fr[o + 1]) * a, fr[o + 2] + (fr[p + 2] - fr[o + 2]) * a);
    _qa.set(fr[o + 3], fr[o + 4], fr[o + 5], fr[o + 6]);
    _qb.set(fr[p + 3], fr[p + 4], fr[p + 5], fr[p + 6]);
    quat.slerpQuaternions(_qa, _qb, a);
    const stopped = t >= len;
    return { speed: stopped ? 0 : fr[o + 7], steer: fr[o + 8] };
  }

  /** Fastest finished run so far (the reference for live splits). */
  leader(): CarState | null {
    let best: CarState | null = null;
    for (const c of this.cars)
      if (c.status === 'finished' && c.run?.time != null && (!best || c.run.time < best.run!.time!)) best = c;
    return best;
  }

  /** Live gap to the leader at the same point on the road (s, + = slower). */
  split(c: CarState): number | null {
    const lead = this.leader();
    if (!lead || lead === c || !lead.run || c.status !== 'running') return null;
    const ref = timeAt(lead.run, c.progress);
    return ref === null ? null : c.t - ref;
  }

  /** Broadcast order: finished by time, then cars on the stage by distance, then the rest. */
  standings(): CarState[] {
    const rank = (c: CarState) => (c.status === 'finished' ? 0 : c.status === 'running' ? 1 : c.status === 'dnf' ? 2 : 3);
    return [...this.cars].sort((a, b) => {
      const r = rank(a) - rank(b);
      if (r !== 0) return r;
      if (a.status === 'finished') return a.t - b.t;
      if (a.status === 'running') return b.progress - a.progress;
      return a.start - b.start;
    });
  }
}
