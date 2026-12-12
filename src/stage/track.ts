import type { P2 } from './spline';

export interface TrackHit {
  i: number; // segment start index
  t: number; // 0..1 along the segment
  s: number; // distance along the road, m
  lat: number; // signed lateral offset, + = LEFT of travel (+x is left when facing +z), m
  dist: number; // |lat| (distance to the centerline)
}

const CELL = 16;

/** Sampled road centerline with fast closest-point queries (uniform grid). */
export class Track {
  readonly n: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly y: Float32Array; // road surface height
  readonly s: Float32Array;
  readonly tx: Float32Array; // unit tangent
  readonly tz: Float32Array;
  readonly curvature: Float32Array; // 1/m, + = turning LEFT (heading rotates toward +x)
  /** Road half width per sample, m (set by the stage builder; defaults to halfWidth). */
  readonly hw: Float32Array;
  /** Clear ground between the road edge and the first trees, per sample, m. */
  readonly verge: Float32Array;
  /** Surface roughness per sample: 0 smooth, about 1.5 broken and rutted. */
  readonly rough: Float32Array;
  /** How fast the surface wears tires (0.5 smooth sand … 1.5 sharp stone), whole stage. */
  abrasion = 1;
  readonly length: number;
  private grid = new Map<number, number[]>();

  constructor(points: P2[], readonly spacing: number, readonly halfWidth: number) {
    const n = (this.n = points.length);
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.y = new Float32Array(n);
    this.s = new Float32Array(n);
    this.tx = new Float32Array(n);
    this.tz = new Float32Array(n);
    this.curvature = new Float32Array(n);
    this.hw = new Float32Array(n).fill(halfWidth);
    this.verge = new Float32Array(n).fill(3.5);
    this.rough = new Float32Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      this.x[i] = points[i].x;
      this.z[i] = points[i].z;
      if (i > 0) acc += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
      this.s[i] = acc;
    }
    this.length = acc;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      const dx = this.x[b] - this.x[a];
      const dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
    }
    // Curvature from heading change over ±3 samples, smoothed.
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 3);
      const b = Math.min(n - 1, i + 3);
      const ha = Math.atan2(this.tx[a], this.tz[a]);
      const hb = Math.atan2(this.tx[b], this.tz[b]);
      let dh = hb - ha;
      if (dh > Math.PI) dh -= Math.PI * 2;
      if (dh < -Math.PI) dh += Math.PI * 2;
      this.curvature[i] = dh / Math.max(1e-3, this.s[b] - this.s[a]);
    }
    for (let i = 0; i < n - 1; i++) {
      const k = this.key(Math.floor(this.x[i] / CELL), Math.floor(this.z[i] / CELL));
      const list = this.grid.get(k);
      if (list) list.push(i);
      else this.grid.set(k, [i]);
    }
  }

  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  /**
   * Closest point on the centerline. Searches a growing ring of grid cells.
   * With `maxDist`, gives up early and reports dist = Infinity when nothing is that close.
   */
  closest(px: number, pz: number, out: TrackHit, maxDist = Infinity): TrackHit {
    const cx = Math.floor(px / CELL);
    const cz = Math.floor(pz / CELL);
    let best = Infinity;
    const maxRing = Math.min(12, Math.ceil(maxDist / CELL) + 1);
    for (let r = 1; r <= maxRing; r++) {
      for (let gx = cx - r; gx <= cx + r; gx++)
        for (let gz = cz - r; gz <= cz + r; gz++) {
          if (r > 1 && Math.abs(gx - cx) < r && Math.abs(gz - cz) < r) continue;
          const list = this.grid.get(this.key(gx, gz));
          if (!list) continue;
          for (const i of list) best = this.trySegment(i, px, pz, best, out);
        }
      if (best < ((r - 1) * CELL) ** 2) break;
    }
    if (best === Infinity) {
      if (maxDist !== Infinity) {
        out.dist = Infinity;
        return out;
      }
      this.trySegment(0, px, pz, best, out);
    }
    return out;
  }

  /**
   * Closest point on another stretch of the same road: ignores everything
   * within `gap` m (along the road) of `s`. For terrain between switchback legs.
   */
  closestOther(px: number, pz: number, s: number, gap: number, out: TrackHit, maxDist: number): TrackHit {
    const cx = Math.floor(px / CELL);
    const cz = Math.floor(pz / CELL);
    let best = maxDist * maxDist;
    const reach = Math.ceil(maxDist / CELL);
    out.dist = Infinity;
    for (let gx = cx - reach; gx <= cx + reach; gx++)
      for (let gz = cz - reach; gz <= cz + reach; gz++) {
        const list = this.grid.get(this.key(gx, gz));
        if (!list) continue;
        for (const i of list) if (Math.abs(this.s[i] - s) > gap) best = this.trySegment(i, px, pz, best, out);
      }
    return out;
  }

  /**
   * Closest point searching only around a known index: follows the road a car
   * is actually on, even where switchback legs run side by side.
   */
  closestNear(px: number, pz: number, hint: number, out: TrackHit, window = 40): TrackHit {
    const a = Math.max(0, hint - window);
    const b = Math.min(this.n - 2, hint + window);
    let best = Infinity;
    for (let i = a; i <= b; i++) best = this.trySegment(i, px, pz, best, out);
    return out;
  }

  private trySegment(i: number, px: number, pz: number, best: number, out: TrackHit): number {
    const ax = this.x[i];
    const az = this.z[i];
    const dx = this.x[i + 1] - ax;
    const dz = this.z[i + 1] - az;
    const l2 = dx * dx + dz * dz || 1;
    let t = ((px - ax) * dx + (pz - az) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + dx * t - px;
    const qz = az + dz * t - pz;
    const d2 = qx * qx + qz * qz;
    if (d2 >= best) return best;
    out.i = i;
    out.t = t;
    out.s = this.s[i] + (this.s[i + 1] - this.s[i]) * t;
    // cross(tangent, toPoint).y < 0 means the point is toward +x: the left of travel.
    const cross = dx * (pz - az) - dz * (px - ax);
    out.dist = Math.sqrt(d2);
    out.lat = cross < 0 ? out.dist : -out.dist;
    return d2;
  }

  /** Road half width at a closest-point hit. */
  widthAt(h: TrackHit): number {
    return this.hw[h.i] + (this.hw[Math.min(h.i + 1, this.n - 1)] - this.hw[h.i]) * h.t;
  }

  roadHeightAt(i: number, t: number): number {
    return this.y[i] + (this.y[Math.min(i + 1, this.n - 1)] - this.y[i]) * t;
  }

  /** Sample index nearest to a distance along the road. */
  indexAt(s: number): number {
    return Math.max(0, Math.min(this.n - 1, Math.round(s / this.spacing)));
  }
}

export const newHit = (): TrackHit => ({ i: 0, t: 0, s: 0, lat: 0, dist: 0 });
