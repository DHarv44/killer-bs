import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { generateField, type Entry } from '../src/sim/entries';
import { FRAME, runStage } from '../src/sim/runStage';
import { buildStage } from '../src/stage/stage';
import { typicalTime } from './pace';
import { Playback, timeAt } from '../src/watch/playback';

const stage = buildStage(1984);
const field = generateField(1984, 20);

const withStats = (base: Entry, pace: number): Entry => ({
  ...base,
  fragility: 0,
  driver: { ...base.driver, stats: { pace, control: pace, consistency: pace, nerve: 12, gravel: pace, tarmac: pace, snow: pace } },
});

describe('stage simulation', () => {
  it('is deterministic: the same entry and seed give identical recordings', () => {
    const a = runStage(stage, field[0], 42);
    const b = runStage(stage, field[0], 42);
    expect(a.time).toBe(b.time);
    expect(Array.from(a.frames)).toEqual(Array.from(b.frames));
  });

  it('records 20 poses a second from the start line to the finish', () => {
    const r = runStage(stage, withStats(field[0], 15), 1);
    expect(r.time).not.toBeNull();
    const frames = r.frames.length / FRAME;
    const penalties = r.events.filter((e) => e.type === 'off').length * 15;
    expect(frames).toBeGreaterThan((r.time! - penalties) * 20 - 5);
    expect(r.reached).toBeGreaterThanOrEqual(stage.finishS);
    expect(r.progress.length).toBe(frames);
  });

  it('a better driver in the same car is faster', () => {
    const base = field.find((e) => e.carClass === 'B')!;
    const times = [8, 14, 20].map((p) => typicalTime(stage, withStats(base, p), [1, 2, 3, 4, 5]));
    expect(times[1]).toBeLessThan(times[0]);
    expect(times[2]).toBeLessThan(times[1]);
  });

  it('Group B is faster than Group A, which is faster than Group N, with the same driver', () => {
    const t = (['B', 'A', 'N'] as const).map((cls) => {
      const e = withStats({ ...field[0], carClass: cls, archetype: 'awd-coupe' }, 14);
      return typicalTime(stage, e, [1, 2, 3, 4, 5]);
    });
    expect(t[0]).toBeLessThan(t[1]);
    expect(t[1]).toBeLessThan(t[2]);
  });

  it('a car that cannot finish is recorded as out, with where it stopped', () => {
    const r = runStage(stage, { ...field[5], fragility: 1 }, 9);
    expect(r.time).toBeNull();
    expect(r.events.at(-1)!.type).toBe('mechanical');
    expect(r.reached).toBeLessThan(stage.finishS);
  });
});

/** Share of moving time a recording spends more than `deg` sideways. */
function slideShare(frames: Float32Array, deg: number): number {
  const q = new Quaternion();
  const f = new Vector3();
  let n = 0;
  let over = 0;
  for (let i = 1; i < frames.length / FRAME; i++) {
    const o = i * FRAME;
    const p = o - FRAME;
    const vx = (frames[o] - frames[p]) * 20;
    const vz = (frames[o + 2] - frames[p + 2]) * 20;
    const sp = Math.hypot(vx, vz);
    if (sp < 8) continue;
    q.set(frames[o + 3], frames[o + 4], frames[o + 5], frames[o + 6]);
    f.set(0, 0, 1).applyQuaternion(q);
    const slip = Math.acos(Math.max(-1, Math.min(1, (f.x * vx + f.z * vz) / (Math.hypot(f.x, f.z) * sp))));
    n++;
    if (slip > (deg * Math.PI) / 180) over++;
  }
  return over / n;
}

describe('Group B driving style', () => {
  it('works drivers spend real time sideways: over 20% of the stage beyond 5°, some beyond 15°', () => {
    const r = runStage(stage, withStats(field[0], 17), 2);
    expect(slideShare(r.frames, 5)).toBeGreaterThan(0.2);
    expect(slideShare(r.frames, 15)).toBeGreaterThan(0.04);
  });
});

describe('broadcast playback', () => {
  it('starts cars at intervals, never runs past a missing recording, and orders the tower', () => {
    const entries = field.slice(0, 3);
    const pb = new Playback(entries, 30);
    pb.addRun(runStage(stage, entries[0], 1));
    pb.advance(100); // car 2 starts at 30 s but has no recording yet
    expect(pb.clock).toBe(30);
    expect(pb.waitingForSim).toBe(true);
    pb.addRun(runStage(stage, entries[1], 1));
    pb.addRun(runStage(stage, entries[2], 1));
    pb.skipToEnd();
    expect(pb.complete).toBe(true);
    const order = pb.standings().filter((c) => c.status === 'finished');
    for (let i = 1; i < order.length; i++) expect(order[i].t).toBeGreaterThanOrEqual(order[i - 1].t);
  });

  it('live split compares two cars at the same point on the road', () => {
    const r = runStage(stage, withStats(field[0], 15), 1);
    expect(timeAt(r, 0)).toBe(0);
    const mid = timeAt(r, (stage.startS + stage.finishS) / 2)!;
    expect(mid).toBeGreaterThan(10);
    expect(mid).toBeLessThan(r.time!);
  });
});
