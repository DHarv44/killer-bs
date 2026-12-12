import type { Track } from './track';

export interface RacingLine {
  /** Lateral offset from the centerline per sample, m (+ = left of travel). */
  off: Float32Array;
  x: Float32Array;
  z: Float32Array;
  /** Curvature of the line itself, 1/m (+ = turning left). */
  k: Float32Array;
}

const MARGIN = 0.9; // m kept from the road edge (car half-width plus a little)
const REACH = 7; // samples either side when straightening (14 m)
const ITERATIONS = 80;

/**
 * Minimum-curvature line: start on the centerline, then repeatedly pull every
 * point toward the midpoint of its neighbors, clamped to the road. This gives
 * the classic wide entry, clipped apex, wide exit, and it opens up chicanes.
 */
export function computeRacingLine(tr: Track, margin = MARGIN): RacingLine {
  const n = tr.n;
  const off = new Float32Array(n);
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  const place = (i: number) => {
    // Left of travel is (tz, -tx).
    x[i] = tr.x[i] + tr.tz[i] * off[i];
    z[i] = tr.z[i] - tr.tx[i] * off[i];
  };
  for (let i = 0; i < n; i++) place(i);
  for (let it = 0; it < ITERATIONS; it++) {
    for (let i = REACH; i < n - REACH; i++) {
      const mx = (x[i - REACH] + x[i + REACH]) * 0.5;
      const mz = (z[i - REACH] + z[i + REACH]) * 0.5;
      // Move along the left vector toward the midpoint.
      const d = (mx - x[i]) * tr.tz[i] - (mz - z[i]) * tr.tx[i];
      const lim = Math.max(0, tr.hw[i] - margin);
      off[i] = Math.max(-lim, Math.min(lim, off[i] + d * 0.5));
      place(i);
    }
  }
  // Iron out ripples left by clamping at the road edges.
  const tmp = new Float32Array(n);
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 1; i < n - 1; i++) tmp[i] = (off[i - 1] + 2 * off[i] + off[i + 1]) / 4;
    for (let i = 1; i < n - 1; i++) {
      const lim = Math.max(0, tr.hw[i] - margin);
      off[i] = Math.max(-lim, Math.min(lim, tmp[i]));
    }
  }
  for (let i = 0; i < n; i++) place(i);
  // Curvature: heading change between the chords (i-3 → i-1) and (i+1 → i+3), over the distance between their midpoints.
  const k = new Float32Array(n);
  for (let i = 3; i < n - 3; i++) {
    const ha = Math.atan2(x[i - 1] - x[i - 3], z[i - 1] - z[i - 3]);
    const hb = Math.atan2(x[i + 3] - x[i + 1], z[i + 3] - z[i + 1]);
    let dh = hb - ha;
    if (dh > Math.PI) dh -= Math.PI * 2;
    if (dh < -Math.PI) dh += Math.PI * 2;
    const len = Math.hypot((x[i + 1] + x[i + 3] - x[i - 1] - x[i - 3]) / 2, (z[i + 1] + z[i + 3] - z[i - 1] - z[i - 3]) / 2);
    k[i] = dh / Math.max(1e-3, len);
  }
  // Smooth the curvature too: the drivers' feedforward reads it directly.
  const ks = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let cnt = 0;
    for (let j = Math.max(0, i - 4); j <= Math.min(n - 1, i + 4); j++) {
      sum += k[j];
      cnt++;
    }
    ks[i] = sum / cnt;
  }
  return { off, x, z, k: ks };
}
