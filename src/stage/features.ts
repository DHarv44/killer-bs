import { smoothstep } from '../core/math';
import { hash2, Rng } from '../core/rng';
import type { Feature } from './generator';
import type { Track } from './track';
import type { StageSpec } from './spec';

/** 1D smooth noise in [0, 1] along the road. */
function noise1(s: number, seed: number): number {
  const i = Math.floor(s);
  const f = s - i;
  const u = f * f * (3 - 2 * f);
  return hash2(i, 0, seed) * (1 - u) + hash2(i + 1, 0, seed) * u;
}

const inFeature = (s: number, features: Feature[], pad = 0) => features.some((f) => s >= f.s0 - pad && s <= f.s1 + pad);

/**
 * Road width and verge vary along the stage: tight forest lanes with trees at
 * the edge, wider fast sections, narrow switchbacks. Values are design guesses.
 */
export function shapeRoad(track: Track, features: Feature[], seed: number, spec?: StageSpec): void {
  const roughMul = spec?.rough ?? 1;
  // Mountain tarmac is a proper two-lane road, if a narrow one.
  const mountain = spec?.surface === 'tarmac';
  const widen = (spec?.width ?? 0) + (mountain ? 0.8 : 0);
  for (let i = 0; i < track.n; i++) {
    const s = track.s[i];
    const w = noise1(s / 320, seed + 21);
    let hw = Math.max(1.6, 1.8 + 0.9 * w + widen); // 3.6 m to 5.4 m of road: one car wide, barely
    if (inFeature(s, features, 20)) hw = Math.min(hw + 0.4, mountain ? 3.4 : 2.6); // hairpins need a little room
    track.hw[i] = hw;
    // Narrow road usually means forest crowding right up to the edge.
    track.verge[i] = 0.5 + 2.2 * noise1(s / 240, seed + 22) * (0.4 + 0.6 * w);
    // Rough sections: broken surface, ruts and holes.
    track.rough[i] = (0.2 + 1.3 * noise1(s / 380, seed + 23) ** 1.5) * roughMul;
  }
}

/** Stage-wide character: how hard the surface is on tires. */
export function stageAbrasion(seed: number): number {
  return 0.5 + hash2(seed, 7, 99);
}

export interface Jump {
  s: number; // the lip
}

/**
 * Crests and jumps on fast straights: the road kicks up, then falls away
 * faster than a car at speed can follow. Height offsets are added to the
 * road profile; the terrain blends into them.
 */
export function placeJumps(track: Track, features: Feature[], seed: number, startS: number, finishS: number, amount = 1): Jump[] {
  const rng = new Rng(seed ^ 0x4a4a);
  const n = track.n;
  const candidates: number[] = [];
  const window = Math.round(70 / track.spacing);
  for (let i = window; i < n - window; i += 5) {
    const s = track.s[i];
    if (s < startS + 150 || s > finishS - 120 || inFeature(s, features, 80)) continue;
    let straight = true;
    // Straight in, and room to land and settle: a car at full speed flies 50-60 m.
    for (let j = i - window; j <= Math.min(n - 1, i + Math.round(110 / track.spacing)); j++)
      if (Math.abs(track.curvature[j]) > (j > i + 35 / track.spacing ? 1 / 120 : 1 / 180)) straight = false;
    // And no hairpin soon after landing: a car needs room to scrub off jump speed.
    for (let j = i; j <= Math.min(n - 1, i + Math.round(160 / track.spacing)); j++) if (Math.abs(track.curvature[j]) > 1 / 40) straight = false;
    if (inFeature(s + 150, features, 30)) straight = false;
    if (straight) candidates.push(i);
  }
  const jumps: Jump[] = [];
  const want = Math.round(rng.int(2, 4) * amount * (track.length / 2800));
  for (let k = 0; k < 40 && jumps.length < want && candidates.length; k++) {
    const i = candidates[rng.int(0, candidates.length - 1)];
    const s = track.s[i];
    if (jumps.some((j) => Math.abs(j.s - s) < 280)) continue;
    jumps.push({ s });
  }
  jumps.sort((a, b) => a.s - b.s);
  for (const j of jumps) {
    const rise = rng.range(0.9, 1.6);
    const drop = rng.range(2.2, 3.6);
    for (let i = 0; i < n; i++) {
      const d = track.s[i] - j.s;
      if (d < -24 || d > 90) continue;
      let off: number;
      if (d < 0) off = rise * ((d + 24) / 24) ** 2; // a ramp: steepest at the lip, so cars launch
      else if (d < 28) off = rise - (rise + drop) * smoothstep(0, 28, d);
      else off = -drop * (1 - smoothstep(28, 90, d));
      track.y[i] += off;
    }
  }
  return jumps;
}
