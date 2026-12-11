import { clamp, smoothstep } from '../core/math';
import { hash2, Rng } from '../core/rng';
import type { Jump } from './features';
import type { Feature } from './generator';
import type { Track } from './track';

/**
 * Spectators. They gather where the action is (hairpins, jump landings, the
 * outside of tight corners), stand in the road, and scatter to the verge as a
 * car arrives. Where each one stands, and how quickly they react, is fixed by
 * the stage seed, so the simulation and the broadcast see the same crowd.
 */
export interface Spectator {
  id: number;
  /** Along the road, m. */
  s: number;
  /** Where they stand, m left of the centerline (+ = left of travel). */
  lat: number;
  /** Where they run to when a car comes (their own verge). */
  safe: number;
  /** They start moving when the car is this many seconds away. */
  react: number;
  /** Running speed, m/s. */
  run: number;
  /** Jacket color index, 0..7. */
  look: number;
}

const MAX_SPECTATORS = 900;

/** Hotspot centers along the road, with how big a crowd each draws (0..1). */
function hotspots(track: Track, features: Feature[], jumps: Jump[], startS: number, finishS: number): [number, number][] {
  const out: [number, number][] = [];
  for (const f of features) {
    // Spectators line the hairpins of a climb.
    for (let s = f.s0; s <= f.s1; s += 45) out.push([s, 1]);
  }
  for (const j of jumps) out.push([j.s + 40, 0.9]); // beside the landing (never in it)
  for (let i = 0; i < track.n; i += 10) {
    const s = track.s[i];
    if (s < startS + 120 || s > finishS - 40) continue;
    if (Math.abs(track.curvature[i]) > 1 / 32 && !out.some(([h]) => Math.abs(h - s) < 70)) out.push([s, 0.6]);
  }
  out.push([startS + 60, 0.5]);
  return out.filter(([s]) => s > startS + 40 && s < finishS - 20).sort((a, b) => a[0] - b[0]);
}

export function placeCrowd(track: Track, features: Feature[], jumps: Jump[], seed: number, density: number, startS: number, finishS: number): Spectator[] {
  const rng = new Rng(seed ^ 0xc40d);
  const out: Spectator[] = [];
  if (density <= 0) return out;
  const landings = new Set(jumps.map((j) => j.s + 40));
  for (const [hs, pull] of hotspots(track, features, jumps, startS, finishS)) {
    const landing = landings.has(hs);
    const count = Math.round(rng.range(20, 60) * pull * density);
    for (let k = 0; k < count && out.length < MAX_SPECTATORS; k++) {
      const s = hs + rng.range(-24, 24);
      const i = track.indexAt(s);
      const hw = track.hw[i];
      // The corner here or just ahead: cars overshoot to its outside.
      let k = track.curvature[i];
      for (let j = Math.max(0, i - 5); j < Math.min(track.n, i + 20); j++) if (Math.abs(track.curvature[j]) > Math.abs(k)) k = track.curvature[j];
      const bend = Math.abs(k) > 1 / 150;
      // Mostly on the verge; the bold ones stand in the road itself, and
      // most people pick the inside of the corner.
      const side = bend && rng.next() < 0.8 ? Math.sign(k) : rng.next() < 0.5 ? -1 : 1;
      const bold = !landing && rng.next() < 0.25 * density;
      // Nobody sane stands close on the outside of a corner: cars run wide there.
      const outside = bend && side === -Math.sign(k);
      const near = outside ? hw + 3.2 : hw + 1.4;
      const lat = side * (bold ? rng.range(hw * 0.1, hw * 0.9) : rng.range(near, near + 7));
      out.push({
        id: out.length,
        s,
        lat,
        safe: bold ? side * (hw + rng.range(2.2, 4.5)) : lat + side * rng.range(2, 4),
        // Most see it coming; a few are slow, distracted or too brave.
        react: rng.range(1.4, 3.0),
        run: rng.range(3.2, 6.2),
        look: rng.int(0, 7),
      });
    }
  }
  out.sort((a, b) => a.s - b.s);
  out.forEach((p, i) => (p.id = i));
  return out;
}

/**
 * Where a spectator stands, given the car that matters most to them: seconds
 * until it reaches them (`tau`, negative once it has passed). Stateless, so
 * the broadcast can show any moment and match the simulation.
 * Returns the lateral position (m left of the centerline).
 */
export function spectatorLat(p: Spectator, tau: number, car: number): number {
  const react = reactionTo(p, car);
  if (tau > react || tau < -12) return p.lat;
  const dist = Math.abs(p.safe - p.lat);
  if (dist < 0.05) return p.lat;
  let k: number;
  if (tau >= 0) k = clamp((p.run * (react - tau)) / dist, 0, 1);
  else {
    // Hold at the verge a moment after the car has gone, then wander back.
    const reached = clamp((p.run * react) / dist, 0, 1);
    const back = Math.max(0, -tau - 2.5) * 1.1;
    k = Math.max(0, reached - back / dist);
  }
  return p.lat + (p.safe - p.lat) * smoothstep(0, 1, k);
}

/**
 * How early this spectator moves for this particular car (seconds before it
 * arrives). Usually in good time; now and then they are looking the other
 * way, or chasing a photo, and leave it far too late.
 */
export function reactionTo(p: Spectator, car: number): number {
  const h = hash2(p.id, car, 77);
  if (h < 0.0004) return 0.3 + 750 * h; // distracted: 0.3–0.6 s
  // Otherwise they always leave themselves time to get clear.
  const need = Math.abs(p.safe - p.lat) / p.run + 0.4;
  return Math.max(need, p.react * (0.75 + 0.5 * hash2(p.id, car, 78)));
}

/** Seconds until a car at road distance `carS`, going `speed` m/s, reaches `p`. */
export const tauFor = (p: Spectator, carS: number, speed: number) => (p.s - carS) / Math.max(4, speed);
