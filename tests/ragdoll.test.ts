import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { PELVIS, Ragdoll, type RagdollWorld } from '../src/render/ragdoll';

/** A car box driving along +z at constant speed over flat ground. */
function world(speed: number): RagdollWorld {
  return {
    height: () => 0,
    half: [0.85, 0.55, 2.1],
    offsetY: 0,
    car: (t, pos, quat, vel) => {
      pos.set(0, 0.75, -2.2 + speed * t);
      quat.identity();
      vel.set(0, 0, speed);
      return true;
    },
  };
}

describe('struck spectator', () => {
  it('is thrown forward by a car at speed, then comes to rest on the ground', () => {
    const d = new Ragdoll(0, new Vector3(0, 0, 0), Math.PI, world(16), false);
    for (let t = 0; t <= 4; t += 0.05) d.advanceTo(t);
    for (const v of d.p) expect(Number.isFinite(v)).toBe(true);
    expect(d.p[PELVIS * 3 + 2]).toBeGreaterThan(6); // carried and flung well down the road
    expect(d.p[PELVIS * 3 + 1]).toBeLessThan(0.5); // lying down at the end
  });

  it('after a light knock, gets back up', () => {
    const d = new Ragdoll(0, new Vector3(0, 0, 0), Math.PI, world(5), true);
    for (let t = 0; t <= 9; t += 0.05) d.advanceTo(t);
    expect(d.p[1]).toBeGreaterThan(1.4); // head up again
  });

  it('replays identically after a rewind', () => {
    const d = new Ragdoll(0, new Vector3(0, 0, 0), Math.PI, world(12), false);
    d.advanceTo(1.5);
    const a = Array.from(d.p);
    d.advanceTo(0.5);
    d.advanceTo(1.5);
    expect(Array.from(d.p)).toEqual(a);
  });
});
