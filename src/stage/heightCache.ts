import type { Ground, GroundSample } from '../physics/ground';
import type { Surface } from '../physics/surface';
import type { StageGround } from './terrain';

const CELL = 1; // m between cached height samples
const SIZE = 64; // cells per chunk side
const STRIDE = SIZE + 1;

interface Chunk {
  h: Float32Array; // (SIZE+1)² heights
  road: Uint8Array; // 1 where the surface is road
}

/**
 * Heightfield cache over the analytic stage ground. Physics asks for heights
 * hundreds of times per tick; the analytic version does a closest-point search
 * on the road every time. This bakes 1 m samples per 64 m chunk on first use
 * and answers with bilinear interpolation. Chunks are filled independently, so
 * results never depend on the order they were requested in.
 */
export class CachedGround implements Ground {
  private chunks = new Map<number, Chunk>();

  constructor(readonly source: StageGround) {}

  private chunk(cx: number, cz: number): Chunk {
    const key = (cx + 32768) * 65536 + (cz + 32768);
    let c = this.chunks.get(key);
    if (c) return c;
    const h = new Float32Array(STRIDE * STRIDE);
    const road = new Uint8Array(STRIDE * STRIDE);
    const x0 = cx * SIZE * CELL;
    const z0 = cz * SIZE * CELL;
    for (let j = 0; j < STRIDE; j++)
      for (let i = 0; i < STRIDE; i++) {
        const x = x0 + i * CELL;
        const z = z0 + j * CELL;
        h[j * STRIDE + i] = this.source.height(x, z);
        road[j * STRIDE + i] = this.source.surfaceAt(x, z) === this.source.roadSurface ? 1 : 0;
      }
    c = { h, road };
    this.chunks.set(key, c);
    return c;
  }

  height(x: number, z: number): number {
    const gx = x / CELL;
    const gz = z / CELL;
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const cx = Math.floor(ix / SIZE);
    const cz = Math.floor(iz / SIZE);
    const c = this.chunk(cx, cz);
    const lx = ix - cx * SIZE;
    const lz = iz - cz * SIZE;
    const fx = gx - ix;
    const fz = gz - iz;
    const o = lz * STRIDE + lx;
    const a = c.h[o];
    const b = c.h[o + 1];
    const d = c.h[o + STRIDE];
    const e = c.h[o + STRIDE + 1];
    return a + (b - a) * fx + (d - a) * fz + (a - b - d + e) * fx * fz;
  }

  surfaceAt(x: number, z: number): Surface {
    const ix = Math.round(x / CELL);
    const iz = Math.round(z / CELL);
    const cx = Math.floor(ix / SIZE);
    const cz = Math.floor(iz / SIZE);
    const c = this.chunk(cx, cz);
    // The stage's own road and verge: tarmac and grass, gravel and grass, snow and snow.
    return c.road[(iz - cz * SIZE) * STRIDE + (ix - cx * SIZE)] ? this.source.roadSurface : this.source.vergeSurface;
  }

  sample(x: number, z: number, out: GroundSample): GroundSample {
    const e = 0.5;
    const h = this.height(x, z);
    const nx = -(this.height(x + e, z) - h) / e;
    const nz = -(this.height(x, z + e) - h) / e;
    const l = Math.hypot(nx, 1, nz);
    out.height = h;
    out.nx = nx / l;
    out.ny = 1 / l;
    out.nz = nz / l;
    out.surface = this.surfaceAt(x, z);
    return out;
  }
}
