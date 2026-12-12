import { Rng } from '../core/rng';
import { catmullRom, resample, type P2 } from './spline';

export interface LayoutOptions {
  length: number; // target road length, m
  spacing: number; // centerline sample spacing, m
  minRadius: number; // tightest allowed corner, m
  clearance: number; // min distance between road sections far apart along the road, m
  switchbackGap: number; // min distance between the stacked legs of a switchback, m
  /** forest: flowing gravel roads. mountain: tarmac cols, a corner every few seconds and hairpin ladders. */
  profile?: 'forest' | 'mountain';
}

export const DEFAULT_LAYOUT: LayoutOptions = { length: 2800, spacing: 2, minRadius: 9, clearance: 34, switchbackGap: 22 };

export interface Feature {
  kind: 'switchback';
  s0: number;
  s1: number;
}

type Kind = 'straight' | 'sweeper' | 'medium' | 'tight' | 'hairpin' | 'switchback';
// [weight, heading change range (rad), step range (m)] — tuned for a twisty, demanding gravel stage
type KindTable = Record<Kind, [number, [number, number], [number, number]]>;
const FOREST: KindTable = {
  straight: [0.2, [0, 0.1], [100, 160]],
  sweeper: [0.2, [0.15, 0.4], [70, 110]],
  medium: [0.24, [0.45, 0.8], [50, 80]],
  tight: [0.18, [0.85, 1.15], [40, 55]],
  hairpin: [0.1, [1.25, 1.4], [30, 36]],
  switchback: [0.05, [0, 0], [0, 0]],
};

/**
 * Mountain tarmac (the Corsica and Sanremo kind): barely a straight, corner
 * after corner in both directions, tighter bends and many more hairpins.
 */
const MOUNTAIN: KindTable = {
  straight: [0.12, [0, 0.08], [70, 120]],
  sweeper: [0.22, [0.2, 0.45], [70, 110]],
  medium: [0.3, [0.45, 0.8], [50, 75]],
  tight: [0.2, [0.8, 1.05], [40, 52]],
  hairpin: [0.04, [1.25, 1.42], [29, 34]],
  switchback: [0.12, [0, 0], [0, 0]],
};

interface Profile {
  kinds: KindTable;
  /** Switchback ladders allowed per 2.8 km. */
  ladders: number;
  /** How often the next bend turns the other way. */
  alternate: number;
  /** How strongly the road is pulled back to its general direction (0 = free walk). */
  drift: number;
}
const PROFILES: Record<NonNullable<LayoutOptions['profile']>, Profile> = {
  forest: { kinds: FOREST, ladders: 2, alternate: 0.65, drift: 0 },
  mountain: { kinds: MOUNTAIN, ladders: 3, alternate: 0.75, drift: 0.8 },
};

const STEPS = 24; // spline samples per control segment

function pickKind(rng: Rng, prev: Kind, total: number, switchbacks: number, pr: Profile, length: number): Kind {
  const ladders = Math.max(1, Math.round((pr.ladders * length) / 2800));
  for (;;) {
    let r = rng.next();
    for (const k of Object.keys(pr.kinds) as Kind[]) {
      r -= pr.kinds[k][0];
      if (r > 0) continue;
      if ((k === 'hairpin' || k === 'switchback') && (prev === 'hairpin' || prev === 'switchback')) break;
      if (k === 'switchback' && (total < 400 || switchbacks >= ladders)) break;
      return k;
    }
  }
}

/** A chain of 3–4 alternating hairpins joined by short legs, stacked up a hillside. */
function switchback(rng: Rng, start: P2, heading: number, dir: number): { pts: P2[]; heading: number } {
  const pts: P2[] = [];
  let h = heading;
  let p = start;
  const step = (len: number) => {
    p = { x: p.x + Math.sin(h) * len, z: p.z + Math.cos(h) * len };
    pts.push(p);
  };
  const count = rng.int(3, 4);
  for (let n = 0; n < count; n++) {
    step(rng.range(40, 55));
    for (let k = 0; k < 3; k++) {
      h += dir * 0.98;
      step(18);
    }
    dir = -dir;
  }
  step(rng.range(40, 60));
  return { pts, heading: h };
}

interface Group {
  c0: number;
  c1: number;
}

/** Random walk of control points that never comes back near itself. */
function controlPoints(rng: Rng, opt: LayoutOptions): { pts: P2[]; groups: Group[] } | null {
  const pr = PROFILES[opt.profile ?? 'forest'];
  const pts: P2[] = [
    { x: 0, z: -80 },
    { x: 0, z: 0 },
  ];
  const groups: Group[] = [];
  let heading = 0;
  let total = 80;
  let prev: Kind = 'straight';
  let turnBias = rng.sign();
  let course = 0;
  while (total < opt.length) {
    const kind = pickKind(rng, prev, total, groups.length, pr, opt.length);
    // Alternate directions more often than not, like a real road following terrain.
    if (rng.next() < pr.alternate) turnBias = -turnBias;
    if (pr.drift) {
      // A mountain road twists constantly but still gets somewhere: steer the
      // general direction back toward a slowly wandering course.
      course = Math.max(-0.9, Math.min(0.9, course + rng.range(-0.25, 0.25)));
      const off = course - heading;
      if (Math.abs(off) > 0.3 && rng.next() < pr.drift) turnBias = Math.sign(off);
    }
    let ok = false;
    for (let attempt = 0; attempt < 10 && !ok; attempt++) {
      const dir = attempt % 2 === 0 ? turnBias : -turnBias;
      let trial: P2[] = [];
      let h = heading;
      if (kind === 'switchback') {
        const sb = switchback(rng, pts[pts.length - 1], heading, dir);
        trial = sb.pts;
        h = sb.heading;
      } else {
        const [, dh, st] = pr.kinds[kind];
        let last = pts[pts.length - 1];
        for (let k = 0; k < (kind === 'hairpin' ? 2 : 1); k++) {
          h += dir * rng.range(dh[0], dh[1]);
          const step = rng.range(st[0], st[1]);
          last = { x: last.x + Math.sin(h) * step, z: last.z + Math.cos(h) * step };
          trial.push(last);
        }
      }
      if (trial.every((p) => clearOf(p, pts, opt.clearance * 1.6))) {
        if (kind === 'switchback') groups.push({ c0: pts.length - 1, c1: pts.length + trial.length - 1 });
        let len = 0;
        let a = pts[pts.length - 1];
        for (const p of trial) {
          len += Math.hypot(p.x - a.x, p.z - a.z);
          a = p;
        }
        pts.push(...trial);
        heading = h;
        total += len;
        ok = true;
      }
    }
    if (!ok) return null;
    prev = kind;
  }
  // Run-out straight after the finish.
  pts.push({ x: pts[pts.length - 1].x + Math.sin(heading) * 120, z: pts[pts.length - 1].z + Math.cos(heading) * 120 });
  return { pts, groups };
}

function clearOf(p: P2, pts: P2[], d: number): boolean {
  for (let i = 0; i < pts.length - 2; i++) if (Math.hypot(p.x - pts[i].x, p.z - pts[i].z) < d) return false;
  return true;
}

/** Validates corner radius and that distant road sections never touch (switchback legs may stack closer). */
function valid(c: P2[], opt: LayoutOptions, groups: [number, number][]): boolean {
  const n = c.length;
  for (let i = 1; i < n - 1; i++) {
    const a = c[i - 1];
    const b = c[i];
    const d = c[i + 1];
    const h1 = Math.atan2(b.x - a.x, b.z - a.z);
    const h2 = Math.atan2(d.x - b.x, d.z - b.z);
    let dh = Math.abs(h2 - h1);
    if (dh > Math.PI) dh = Math.PI * 2 - dh;
    if (dh > 1e-6 && opt.spacing / dh < opt.minRadius) return false;
  }
  const group = new Int32Array(n).fill(-1);
  groups.forEach(([i0, i1], g) => {
    for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) group[i] = g;
  });
  const cell = opt.clearance;
  const grid = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  c.forEach((p, i) => {
    const k = key(p.x, p.z);
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  });
  const skip = Math.ceil((opt.clearance * 2.4) / opt.spacing);
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(c[i].x / cell);
    const cz = Math.floor(c[i].z / cell);
    for (let gx = cx - 1; gx <= cx + 1; gx++)
      for (let gz = cz - 1; gz <= cz + 1; gz++) {
        for (const j of grid.get(`${gx},${gz}`) ?? []) {
          if (Math.abs(i - j) < skip) continue;
          const d = Math.hypot(c[i].x - c[j].x, c[i].z - c[j].z);
          const limit = group[i] >= 0 && group[i] === group[j] ? opt.switchbackGap : opt.clearance;
          if (d < limit) return false;
        }
      }
  }
  return true;
}

/** Arc length along the dense polyline at each control point. */
function controlArcs(dense: P2[], count: number): number[] {
  const out: number[] = [0];
  let acc = 0;
  for (let i = 1; i < dense.length; i++) {
    acc += Math.hypot(dense[i].x - dense[i - 1].x, dense[i].z - dense[i - 1].z);
    if (i % STEPS === 0) out.push(acc);
  }
  while (out.length < count) out.push(acc);
  return out;
}

/** Deterministic centerline for a seed. Retries derived seeds until a layout validates. */
export function generateCenterline(
  seed: number,
  opt: LayoutOptions = DEFAULT_LAYOUT,
): { points: P2[]; seedUsed: number; features: Feature[] } {
  for (let attempt = 0; attempt < 300; attempt++) {
    const seedUsed = (seed + attempt * 7919) >>> 0;
    const cp = controlPoints(new Rng(seedUsed), opt);
    if (!cp) continue;
    const dense = catmullRom(cp.pts, STEPS);
    const pts = resample(dense, opt.spacing);
    const arcs = controlArcs(dense, cp.pts.length);
    const features: Feature[] = cp.groups.map((g) => ({ kind: 'switchback', s0: arcs[g.c0], s1: arcs[Math.min(g.c1, arcs.length - 1)] }));
    const groups = features.map((f) => [Math.floor(f.s0 / opt.spacing) - 5, Math.ceil(f.s1 / opt.spacing) + 5] as [number, number]);
    if (valid(pts, opt, groups)) return { points: pts, seedUsed, features };
  }
  throw new Error(`No valid stage layout for seed ${seed}`);
}
