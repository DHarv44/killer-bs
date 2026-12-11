import { Rng } from '../core/rng';
import type { Obstacles } from '../physics/ground';
import { forestDensity } from './terrain';
import { newHit, type Track } from './track';

export interface Tree {
  x: number;
  z: number;
  y: number;
  scale: number;
  hue: number; // 0..1 variation for color
}

export interface Rock {
  x: number;
  z: number;
  y: number;
  r: number; // collision radius, m
  yaw: number;
}

const CELL = 8;
const TRUNK = 0.35;

interface Circle {
  x: number;
  z: number;
  r: number;
}

/** Spatial hash of everything round the car can hit: tree trunks and boulders. */
export class StageObstacles implements Obstacles {
  private grid = new Map<number, number[]>();
  private circles: Circle[];
  constructor(trees: Tree[], rocks: Rock[]) {
    this.circles = [...trees.map((t) => ({ x: t.x, z: t.z, r: TRUNK * t.scale })), ...rocks.map((r) => ({ x: r.x, z: r.z, r: r.r }))];
    this.circles.forEach((t, i) => {
      const k = this.key(Math.floor(t.x / CELL), Math.floor(t.z / CELL));
      const l = this.grid.get(k);
      if (l) l.push(i);
      else this.grid.set(k, [i]);
    });
  }
  private key(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }
  near(x: number, z: number, r: number, fn: (ox: number, oz: number, or: number) => void): void {
    const reach = r + 1.2;
    const x0 = Math.floor((x - reach) / CELL);
    const x1 = Math.floor((x + reach) / CELL);
    const z0 = Math.floor((z - reach) / CELL);
    const z1 = Math.floor((z + reach) / CELL);
    for (let gx = x0; gx <= x1; gx++)
      for (let gz = z0; gz <= z1; gz++) {
        const l = this.grid.get(this.key(gx, gz));
        if (!l) continue;
        for (const i of l) {
          const c = this.circles[i];
          fn(c.x, c.z, c.r);
        }
      }
  }
}

/**
 * Jittered-grid forest along the road. Keeps a clear verge, thickens with
 * distance, and leaves room on the outside of corners (run-off, future crowds).
 */
export function scatterTrees(track: Track, seed: number, heightAt: (x: number, z: number) => number, corridor = 75): Tree[] {
  const rng = new Rng(seed ^ 0x5eed);
  const hit = newHit();
  const step = 7;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) {
    minX = Math.min(minX, track.x[i]);
    maxX = Math.max(maxX, track.x[i]);
    minZ = Math.min(minZ, track.z[i]);
    maxZ = Math.max(maxZ, track.z[i]);
  }
  const trees: Tree[] = [];
  for (let gx = minX - corridor; gx < maxX + corridor; gx += step)
    for (let gz = minZ - corridor; gz < maxZ + corridor; gz += step) {
      const x = gx + rng.range(0, step);
      const z = gz + rng.range(0, step);
      const roll = rng.next();
      const scale = rng.range(0.75, 1.35);
      const hue = rng.next();
      track.closest(x, z, hit, corridor);
      const verge = track.widthAt(hit) + track.verge[hit.i];
      if (hit.dist < verge || hit.dist > corridor) continue;
      if (hit.s < 30 || hit.s > track.length - 10) {
        if (hit.dist < 14) continue; // keep start and finish areas open
      }
      // Outside of a corner: keep a run-off zone free of trees.
      const k = track.curvature[hit.i];
      const outside = (k > 0 && hit.lat < 0) || (k < 0 && hit.lat > 0);
      if (outside && Math.abs(k) > 1 / 60 && hit.dist < 9) continue;
      const near = 1 - Math.min(1, (hit.dist - verge) / 30);
      const density = forestDensity(x, z, seed) * 0.85 + 0.15 - near * 0.25;
      if (roll > density) continue;
      trees.push({ x, z, y: heightAt(x, z), scale, hue });
    }
  return trees;
}

/**
 * Boulders lining the outside of some tight corners: the price of running wide.
 */
export function scatterRocks(track: Track, seed: number, heightAt: (x: number, z: number) => number): Rock[] {
  const rng = new Rng(seed ^ 0x70c5);
  const rocks: Rock[] = [];
  let i = 0;
  while (i < track.n) {
    if (Math.abs(track.curvature[i]) < 1 / 70) {
      i++;
      continue;
    }
    let j = i;
    while (j < track.n && Math.abs(track.curvature[j]) >= 1 / 70) j++;
    if (track.s[i] > 40 && rng.next() < 0.45) {
      const sign = track.curvature[i] > 0 ? -1 : 1; // outside: right of a left turn (lat < 0)
      const from = Math.max(0, i - 6);
      const to = Math.min(track.n - 1, j + 6);
      for (let k = from; k <= to; k += 2) {
        if (rng.next() < 0.35) continue;
        const lat = sign * (track.hw[k] + 1.5 + rng.next() * 1.2);
        // Left of travel is (tz, -tx).
        const x = track.x[k] + track.tz[k] * lat;
        const z = track.z[k] - track.tx[k] * lat;
        const r = rng.range(0.5, 1.0);
        rocks.push({ x, z, y: heightAt(x, z), r, yaw: rng.next() * Math.PI });
      }
    }
    i = j;
  }
  return rocks;
}
