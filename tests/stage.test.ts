import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT } from '../src/stage/generator';
import { buildStage } from '../src/stage/stage';
import { newHit } from '../src/stage/track';

describe('stage generation', () => {
  it('is deterministic for a seed', () => {
    const a = buildStage(1984);
    const b = buildStage(1984);
    expect(Array.from(a.track.x)).toEqual(Array.from(b.track.x));
    expect(Array.from(a.track.y)).toEqual(Array.from(b.track.y));
    expect(a.trees.length).toBe(b.trees.length);
  });

  it.each([1, 2, 3, 1984, 40000])('seed %i makes a 2.5–3.5 km stage with no impossible corners', (seed) => {
    const st = buildStage(seed);
    const len = st.finishS - st.startS;
    expect(len).toBeGreaterThan(2500);
    expect(len).toBeLessThan(3500);
    let maxK = 0;
    for (let i = 3; i < st.track.n - 3; i++) maxK = Math.max(maxK, Math.abs(st.track.curvature[i]));
    expect(1 / maxK).toBeGreaterThan(DEFAULT_LAYOUT.minRadius);
    // No tree on the road.
    const hit = newHit();
    for (const t of st.trees) {
      st.track.closest(t.x, t.z, hit);
      expect(hit.dist).toBeGreaterThan(st.track.widthAt(hit) + 0.5);
    }
    for (const r of st.rocks) {
      st.track.closest(r.x, r.z, hit);
      expect(hit.dist - r.r).toBeGreaterThan(st.track.widthAt(hit) + 0.3);
    }
  });

  it('has switchbacks, jumps and a narrow road that varies from about 3.6 to 5.4 m', () => {
    let switchbacks = 0;
    let jumps = 0;
    let narrow = 0;
    let wide = 0;
    for (const seed of [1, 2, 3, 1984]) {
      const st = buildStage(seed);
      switchbacks += st.features.length;
      jumps += st.jumps.length;
      for (const w of st.track.hw) {
        if (w < 2.1) narrow++;
        if (w > 2.4) wide++;
      }
    }
    expect(switchbacks).toBeGreaterThanOrEqual(3);
    expect(jumps).toBeGreaterThanOrEqual(6);
    expect(narrow).toBeGreaterThan(100);
    expect(wide).toBeGreaterThan(100);
    const st = buildStage(1984);
    expect(Math.max(...st.track.hw) * 2).toBeLessThan(6);
    expect(Math.min(...st.track.hw) * 2).toBeGreaterThan(3.4);
  });

});
