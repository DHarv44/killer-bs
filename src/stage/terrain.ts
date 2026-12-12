import type { StageSurface } from './spec';
import { smoothstep } from '../core/math';
import { hash2 } from '../core/rng';
import type { Ground, GroundSample } from '../physics/ground';
import { SURFACES, type Surface } from '../physics/surface';
import { newHit, type Track, type TrackHit } from './track';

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
 * Mountain (tarmac) stages sit on a big hillside tilted across the stage; the
 * ground next to the road is then shaped from the road itself (see StageGround).
 */
export class Landscape {
  readonly mountain: boolean;
  private gx = 0;
  private gz = 0;
  /** Unit vector pointing uphill (mountain). */
  readonly ux: number = 0;
  readonly uz: number = 0;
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
      this.ux = (dz / l) * side;
      this.uz = (-dx / l) * side;
      this.gx = this.ux * MOUNTAIN_GRADE;
      this.gz = this.uz * MOUNTAIN_GRADE;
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

/**
 * A mountain road is a shelf cut into the hillside: the ground beside it
 * rises steeply on the uphill side (a rock cut, then the slope) and falls away
 * on the other (a steep bank, then the valley). Heights in m at `out` m beyond
 * the shoulder, for a road running straight across the slope (f = 1).
 */
function shelf(out: number, uphill: boolean): number {
  return uphill ? 0.95 * Math.min(out, 5) + 0.55 * Math.max(0, out - 5) : -(0.8 * Math.min(out, 14) + 0.42 * Math.max(0, out - 14));
}
const SECTION_GAP = 70; // m along the road before another stretch counts as a different leg
const LEG_REACH = 55; // m: terrain blends between legs this close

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
    if (this.land.mountain) {
      // How squarely each bit of road runs across the slope (+: uphill on its left), smoothed.
      const n = track.n;
      const raw = new Float32Array(n);
      for (let i = 0; i < n; i++) raw[i] = track.tz[i] * this.land.ux - track.tx[i] * this.land.uz;
      const across = new Float32Array(n);
      const w = 12;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        let cnt = 0;
        for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) {
          sum += raw[k];
          cnt++;
        }
        across[i] = sum / cnt;
      }
      this.across = across;
    }
  }
  private across: Float32Array | null = null;
  private hit2 = newHit();

  /** Ground beside one stretch of mountain road, from that stretch alone. */
  private besideRoad(x: number, z: number, h: TrackHit, road: number, out: number): number {
    const a = this.across![h.i];
    const left = h.lat > 0;
    const uphill = (a >= 0) === left;
    const f = Math.min(1, 0.3 + Math.abs(a) * 1.1);
    let y = road + f * shelf(out, uphill);
    // Broken ground, not a smooth ramp.
    y += valueNoise(x / 16, z / 16, this.seed + 31) * 2.4 * smoothstep(2, 10, out);
    // Far from the road, settle into the big landscape.
    const far = smoothstep(45, 95, out);
    if (far > 0) y += (road + Math.max(-45, Math.min(45, this.land.height(x, z) - road)) - y) * far;
    return y;
  }

  get roadSurface(): Surface {
    return this.road;
  }
  get vergeSurface(): Surface {
    return this.verge;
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
    const y1 = this.besideRoad(x, z, h, road, out);
    if (out > LEG_REACH) return y1;
    // Between two legs of the road (switchbacks, hairpin ladders): blend the
    // ground of both so the hillside between them is one slope, not a step.
    const h2 = tr.closestOther(x, z, h.s, SECTION_GAP, this.hit2, LEG_REACH + 8);
    if (h2.dist === Infinity) return y1;
    const out2 = Math.max(0, h2.dist - tr.widthAt(h2) - SHOULDER);
    if (out2 > LEG_REACH) return y1;
    const y2 = this.besideRoad(x, z, h2, tr.roadHeightAt(h2.i, h2.t), out2);
    const w = smoothstep(0, 1, out / Math.max(1e-3, out + out2));
    return y1 + (y2 - y1) * w;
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
