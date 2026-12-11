import { SURFACES, type Surface } from './surface';

export interface GroundSample {
  height: number;
  nx: number;
  ny: number;
  nz: number;
  surface: Surface;
}

/** Anything the car can drive on. Stages and test fixtures implement this. */
export interface Ground {
  height(x: number, z: number): number;
  sample(x: number, z: number, out: GroundSample): GroundSample;
}

/** Round obstacles (tree trunks, posts) the body can hit. */
export interface Obstacles {
  /** Calls `fn` for every obstacle whose circle may overlap (x, z, r). */
  near(x: number, z: number, r: number, fn: (ox: number, oz: number, or: number) => void): void;
}

export const NO_OBSTACLES: Obstacles = { near: () => {} };

export const newGroundSample = (): GroundSample => ({
  height: 0,
  nx: 0,
  ny: 1,
  nz: 0,
  surface: SURFACES.gravel,
});

/** Infinite flat plane, used by the headless physics tests. */
export class FlatGround implements Ground {
  constructor(private surface: Surface, private y = 0) {}
  height(): number {
    return this.y;
  }
  sample(_x: number, _z: number, out: GroundSample): GroundSample {
    out.height = this.y;
    out.nx = 0;
    out.ny = 1;
    out.nz = 0;
    out.surface = this.surface;
    return out;
  }
}
