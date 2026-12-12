import { BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial } from 'three';
import { hash2 } from '../core/rng';
import { smoothstep } from '../core/math';
import { newHit } from '../stage/track';
import type { Stage } from '../stage/stage';
import type { StageSurface } from '../stage/spec';

const CHUNK = 64;
const RES = 32; // cells per chunk side (2 m)
const CORRIDOR = 95;

/** Ground and road colors per surface: [grass A, grass B, verge, road, wheel tracks, road edge, rock]. */
const PALETTES: Record<StageSurface, number[]> = {
  gravel: [0x7d8a5a, 0x667449, 0x8b7a5c, 0xb3a184, 0x9a8a70, 0x8f7e63, 0x857d70],
  // Dry Mediterranean scrub, pale limestone where the hill is too steep for it.
  tarmac: [0x8a8e58, 0x6f7746, 0x9a8f78, 0x4e5054, 0x424448, 0xd8d4c8, 0x8f8574],
  snow: [0xeef2f5, 0xdfe6ec, 0xd5dde4, 0xc9d2da, 0xa9b4bf, 0xe6ecf1, 0x8d959c],
};

/** Terrain as world-aligned chunks near the road; road as a ribbon laid on top. */
export function buildStageMesh(stage: Stage): Group {
  const group = new Group();
  const mat = new MeshLambertMaterial({ vertexColors: true });
  for (const geo of terrainChunks(stage)) {
    const m = new Mesh(geo, mat);
    m.receiveShadow = true;
    group.add(m);
  }
  for (const geo of roadSegments(stage)) {
    const m = new Mesh(geo, mat);
    m.receiveShadow = true;
    group.add(m);
  }
  return group;
}

function chunkKeys(stage: Stage): [number, number][] {
  const tr = stage.track;
  const keys = new Map<string, [number, number]>();
  const reach = Math.ceil(CORRIDOR / CHUNK);
  for (let i = 0; i < tr.n; i += 8) {
    const cx = Math.floor(tr.x[i] / CHUNK);
    const cz = Math.floor(tr.z[i] / CHUNK);
    for (let dx = -reach; dx <= reach; dx++)
      for (let dz = -reach; dz <= reach; dz++) {
        const k = `${cx + dx},${cz + dz}`;
        if (!keys.has(k)) keys.set(k, [cx + dx, cz + dz]);
      }
  }
  return [...keys.values()];
}

function terrainChunks(stage: Stage): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const hit = newHit();
  const tr = stage.track;
  const step = CHUNK / RES;
  const c = new Color();
  const [GRASS_A, GRASS_B, DIRT, , , , ROCK] = PALETTES[stage.surface].map((v) => new Color(v));
  const nearRoad = new Float32Array((RES + 1) * (RES + 1));
  for (const [cx, cz] of chunkKeys(stage)) {
    const verts = (RES + 1) * (RES + 1);
    const pos = new Float32Array(verts * 3);
    const col = new Float32Array(verts * 3);
    let near = false;
    for (let j = 0; j <= RES; j++)
      for (let i = 0; i <= RES; i++) {
        const x = cx * CHUNK + i * step;
        const z = cz * CHUNK + j * step;
        tr.closest(x, z, hit, CORRIDOR + 40);
        const d = hit.dist;
        if (d < CORRIDOR) near = true;
        let y = d === Infinity ? stage.terrain.natural(x, z) : stage.terrain.height(x, z);
        const hw = d === Infinity ? 0 : tr.widthAt(hit);
        if (d < hw + 1.0) y -= 0.25; // tucked under the road ribbon
        const k = (j * (RES + 1) + i) * 3;
        pos[k] = x;
        pos[k + 1] = y;
        pos[k + 2] = z;
        c.copy(GRASS_A).lerp(GRASS_B, hash2(Math.floor(x / 6), Math.floor(z / 6), 7) * 0.8);
        c.lerp(DIRT, 1 - smoothstep(hw + 1, hw + 6, d));
        nearRoad[j * (RES + 1) + i] = d < hw + 1.5 ? 1 : 0;
        col[k] = c.r;
        col[k + 1] = c.g;
        col[k + 2] = c.b;
      }
    if (!near) continue;
    // Bare rock where the ground is too steep to hold soil: road cuts and drops.
    for (let j = 0; j <= RES; j++)
      for (let i = 0; i <= RES; i++) {
        const v = j * (RES + 1) + i;
        if (nearRoad[v]) continue;
        const y = (a: number, b: number) => pos[(Math.min(RES, Math.max(0, b)) * (RES + 1) + Math.min(RES, Math.max(0, a))) * 3 + 1];
        const gx = (y(i + 1, j) - y(i - 1, j)) / (2 * step);
        const gz = (y(i, j + 1) - y(i, j - 1)) / (2 * step);
        const r = smoothstep(0.8, 1.3, Math.hypot(gx, gz)) * (0.8 + 0.2 * hash2(i + cx * RES, j + cz * RES, 11));
        if (r <= 0) continue;
        const k = v * 3;
        col[k] += (ROCK.r - col[k]) * r;
        col[k + 1] += (ROCK.g - col[k + 1]) * r;
        col[k + 2] += (ROCK.b - col[k + 2]) * r;
      }
    const idx: number[] = [];
    for (let j = 0; j < RES; j++)
      for (let i = 0; i < RES; i++) {
        const a = j * (RES + 1) + i;
        const b = a + 1;
        const d = a + RES + 1;
        const e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    out.push(g);
  }
  return out;
}

function roadSegments(stage: Stage): BufferGeometry[] {
  const tr = stage.track;
  const SHAPE = [-1, -1, -0.62, -0.25, 0.25, 0.62, 1, 1]; // across the road, in half widths
  const EDGE = [-0.7, 0, 0, 0, 0, 0, 0, 0.7]; // plus a shoulder strip, m
  const [, , , GRAVEL, GRAVEL_TRACK, GRAVEL_EDGE] = PALETTES[stage.surface].map((v) => new Color(v));
  const cols = [GRAVEL_EDGE, GRAVEL, GRAVEL_TRACK, GRAVEL, GRAVEL, GRAVEL_TRACK, GRAVEL, GRAVEL_EDGE];
  const cw = SHAPE.length;
  const SEG = 60;
  const out: BufferGeometry[] = [];
  for (let s0 = 0; s0 < tr.n - 1; s0 += SEG) {
    const s1 = Math.min(tr.n - 1, s0 + SEG);
    const rows = s1 - s0 + 1;
    const pos = new Float32Array(rows * cw * 3);
    const col = new Float32Array(rows * cw * 3);
    for (let r = 0; r < rows; r++) {
      const i = s0 + r;
      // Side vector (tz, -tx): the LEFT of travel (+x is left when facing +z). The ribbon is symmetric.
      const rx = tr.tz[i];
      const rz = -tr.tx[i];
      const W = tr.hw[i];
      for (let k = 0; k < cw; k++) {
        const lat = SHAPE[k] * W + EDGE[k];
        const x = tr.x[i] + rx * lat;
        const z = tr.z[i] + rz * lat;
        const o = (r * cw + k) * 3;
        pos[o] = x;
        pos[o + 1] = stage.terrain.height(x, z) + 0.03;
        pos[o + 2] = z;
        const shade = 0.94 + hash2(i, k, 3) * 0.08;
        col[o] = cols[k].r * shade;
        col[o + 1] = cols[k].g * shade;
        col[o + 2] = cols[k].b * shade;
      }
    }
    const idx: number[] = [];
    for (let r = 0; r < rows - 1; r++)
      for (let k = 0; k < cw - 1; k++) {
        const a = r * cw + k;
        const b = a + 1;
        const d = a + cw;
        const e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    out.push(g);
  }
  return out;
}
