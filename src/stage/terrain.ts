import type { StageSurface } from './spec';
import { smoothstep } from '../core/math';
import { hash2 } from '../core/rng';
import type { Ground, GroundSample } from '../physics/ground';
import { SURFACES, type Surface } from '../physics/surface';
import { newHit, type Track } from './track';

/** Smooth value noise in [-1, 1]. */
function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}

/** Rolling hills: three octaves (wavelengths 240, 95, 34 m). Amplitudes are guesses. */
export function naturalHeight(x: number, z: number, seed: number): number {
  return (
    valueNoise(x / 240, z / 240, seed) * 16 +
    valueNoise(x / 95, z / 95, seed + 1) * 5 +
    valueNoise(x / 34, z / 34, seed + 2) * 1.2
  );
}

/**
 * The land a stage is built on. Forest and snow stages roll over hills.
 * Mountain (tarmac) stages hang on a steep hillside: the whole landscape tilts
 * across the stage, so the road runs along a slope with a rock face on one
 * side and a drop on the other.
 */
export class Landscape {
  readonly mountain: boolean;
  private gx = 0;
  private gz = 0;
  constructor(
    readonly seed: number,
    surface: StageSurface,
    track: { n: number; x: ArrayLike<number>; z: ArrayLike<number> },
  ) {
    this.mountain = surface === 'tarmac';
    if (this.mountain) {
      // Tilt across the stage's general direction, downhill to a seeded side.
      const dx = track.x[track.n - 1] - track.x[0];
      const dz = track.z[track.n - 1] - track.z[0];
      const l = Math.hypot(dx, dz) || 1;
      const side = hash2(seed, 3, 17) < 0.5 ? -1 : 1;
      this.gx = (dz / l) * MOUNTAIN_GRADE * side;
      this.gz = (-dx / l) * MOUNTAIN_GRADE * side;
    }
  }

  height(x: number, z: number): number {
    const h = naturalHeight(x, z, this.seed);
    return this.mountain ? h * 1.3 + x * this.gx + z * this.gz : h;
  }
}

/** Mountain hillside slope across the stage (rise over run). */
const MOUNTAIN_GRADE = 0.34;

/** Forest density 0..1 for scenery placement. */
export function forestDensity(x: number, z: number, seed: number): number {
  return valueNoise(x / 70, z / 70, seed + 9) * 0.5 + 0.5;
}

const SHOULDER = 0.6; // flat gravel shoulder beyond the road edge
const BLEND = 9; // distance over which the road cut blends into the hills
// Mountain roads: a steep rock cut on the uphill side, a long drop on the other.
const CUT_BLEND = 4.5;
const DROP_BLEND = 13;
const MAX_DROP = 32; // deepest drop beside a mountain road, m
const MAX_CUT = 7; // tallest rock face cut beside it; the hillside rises gently above that

/** Fits the road elevation to the hills: smoothed and grade-limited. */
export function fitRoadHeights(track: Track, land: Landscape | number, maxGrade = 0.11): void {
  const n = track.n;
  const natural = typeof land === 'number' ? (x: number, z: number) => naturalHeight(x, z, land) : (x: number, z: number) => land.height(x, z);
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = natural(track.x[i], track.z[i]);
  const smooth = (src: Float32Array, w: number) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let cnt = 0;
      for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) {
        sum += src[k];
        cnt++;
      }
      out[i] = sum / cnt;
    }
    return out;
  };
  let y = smooth(smooth(raw, 12), 12);
  const step = maxGrade * track.spacing;
  for (let i = 1; i < n; i++) y[i] = Math.min(y[i - 1] + step, Math.max(y[i - 1] - step, y[i]));
  for (let i = n - 2; i >= 0; i--) y[i] = Math.min(y[i + 1] + step, Math.max(y[i + 1] - step, y[i]));
  y = smooth(y, 3);
  track.y.set(y);
}

/** The drivable world: road ribbon carved into value-noise hills. */
export class StageGround implements Ground {
  private hit = newHit();
  private road: Surface;
  private verge: Surface;
  readonly land: Landscape;
  constructor(
    readonly track: Track,
    readonly seed: number,
    surface: StageSurface = 'gravel',
    land?: Landscape,
  ) {
    this.road = SURFACES[surface];
    this.verge = surface === 'snow' ? SURFACES.snow : SURFACES.grass;
    this.land = land ?? new Landscape(seed, surface, track);
  }

  /** The land with no road in it. */
  natural(x: number, z: number): number {
    return this.land.height(x, z);
  }

  /** Height plus how "on the road" the point is (0 = road, 1 = natural ground). */
  private eval(x: number, z: number): number {
    const tr = this.track;
    const h = tr.closest(x, z, this.hit);
    let road = tr.roadHeightAt(h.i, h.t);
    const hw = tr.widthAt(h);
    // Bumps, holes and washboard in the road surface, worse in rough sections.
    const rough = tr.rough[h.i];
    if (rough > 0 && h.dist < hw + SHOULDER + 2) {
      const fade = 1 - smoothstep(hw + SHOULDER, hw + SHOULDER + 2, h.dist);
      road += rough * fade * (0.1 * valueNoise(h.s / 3.2, h.lat / 2.2, this.seed + 5) + 0.045 * valueNoise(h.s / 1.6, h.lat / 1.2, this.seed + 6));
    }
    if (!this.land.mountain) {
      const w = smoothstep(hw + SHOULDER, hw + SHOULDER + BLEND, h.dist);
      if (w <= 0) return road;
      return road + (naturalHeight(x, z, this.seed) - road) * w;
    }
    if (h.dist <= hw + SHOULDER) return road;
    const out = h.dist - hw - SHOULDER;
    const diff = Math.max(-MAX_DROP, Math.min(MAX_CUT + 0.45 * Math.max(0, out - CUT_BLEND), this.land.height(x, z) - road));
    const w = smoothstep(0, diff > 0 ? CUT_BLEND : DROP_BLEND, out);
    return road + diff * w;
  }

  height(x: number, z: number): number {
    return this.eval(x, z);
  }

  surfaceAt(x: number, z: number): Surface {
    this.track.closest(x, z, this.hit);
    return this.hit.dist < this.track.widthAt(this.hit) + SHOULDER * 0.6 ? this.road : this.verge;
  }

  sample(x: number, z: number, out: GroundSample): GroundSample {
    const e = 0.5;
    const h = this.eval(x, z);
    const hx = this.eval(x + e, z);
    const hz = this.eval(x, z + e);
    const nx = -(hx - h) / e;
    const nz = -(hz - h) / e;
    const l = Math.hypot(nx, 1, nz);
    out.height = h;
    out.nx = nx / l;
    out.ny = 1 / l;
    out.nz = nz / l;
    out.surface = this.surfaceAt(x, z);
    return out;
  }
}
