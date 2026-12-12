import { placeJumps, shapeRoad, stageAbrasion, type Jump } from './features';
import { DEFAULT_LAYOUT, generateCenterline, type Feature } from './generator';
import { placeWalls, scatterRocks, scatterTrees, StageObstacles, type Rock, type Tree, type WallPiece } from './scatter';
import { CachedGround } from './heightCache';
import { computeRacingLine, type RacingLine } from './racingLine';
import { fitRoadHeights, Landscape, StageGround } from './terrain';
import { Track } from './track';
import { placeCrowd, type Spectator } from './crowd';
import { toSpec, type StageSpec, type StageSurface } from './spec';

export const ROAD_HALF_WIDTH = 3.6;
const START_S = 30;
const FINISH_MARGIN = 125; // the run-out after the finish line

export interface Stage {
  seed: number;
  spec: StageSpec;
  surface: StageSurface;
  seedUsed: number;
  track: Track;
  /** Fast cached ground for physics. */
  ground: CachedGround;
  /** Exact analytic ground, for building meshes and scenery. */
  terrain: StageGround;
  trees: Tree[];
  rocks: Rock[];
  /** Stone parapets (mountain stages). */
  walls: WallPiece[];
  obstacles: StageObstacles;
  features: Feature[];
  jumps: Jump[];
  crowd: Spectator[];
  line: RacingLine;
  startS: number;
  finishS: number;
}

/** Everything needed to drive a stage, from one seed. Deterministic. */
export function buildStage(input: number | StageSpec): Stage {
  const spec = toSpec(input);
  const seed = spec.seed;
  const mountain = spec.surface === 'tarmac';
  // Mountain roads fold back on themselves a lot: allow road sections a little closer.
  const layout = mountain ? { ...DEFAULT_LAYOUT, length: spec.length, profile: 'mountain' as const, clearance: 28 } : { ...DEFAULT_LAYOUT, length: spec.length };
  const { points, seedUsed, features } = generateCenterline(seed, layout);
  const track = new Track(points, layout.spacing, ROAD_HALF_WIDTH);
  const finishS = track.length - FINISH_MARGIN;
  shapeRoad(track, features, seedUsed, spec);
  track.abrasion = stageAbrasion(seedUsed) * spec.abrasion;
  const land = new Landscape(seedUsed, spec.surface, track);
  fitRoadHeights(track, land, mountain ? 0.12 : 0.11);
  const jumps = placeJumps(track, features, seedUsed, START_S, finishS, spec.jumps);
  const terrain = new StageGround(track, seedUsed, spec.surface, land);
  const trees = scatterTrees(track, seedUsed, (x, z) => terrain.height(x, z), 75, mountain ? 0.35 : 1);
  const rocks = scatterRocks(track, seedUsed, (x, z) => terrain.height(x, z));
  const walls = mountain ? placeWalls(track, seedUsed, (x, z) => terrain.height(x, z), START_S - 20, track.length) : [];
  return {
    seed,
    spec,
    surface: spec.surface,
    seedUsed,
    track,
    ground: new CachedGround(terrain),
    terrain,
    trees,
    rocks,
    walls,
    obstacles: new StageObstacles(trees, rocks, walls),
    features,
    jumps,
    crowd: placeCrowd(track, features, jumps, seedUsed, spec.crowd, START_S, finishS),
    // Walls and drops a step off the road: mountain drivers leave more room at the edges.
    line: computeRacingLine(track, mountain ? 1.5 : undefined),
    startS: START_S,
    finishS,
  };
}

/** Position and heading on the road at distance `s`. */
export function poseAt(stage: Stage, s: number): { x: number; y: number; z: number; yaw: number } {
  const tr = stage.track;
  const i = tr.indexAt(s);
  return { x: tr.x[i], y: tr.y[i], z: tr.z[i], yaw: Math.atan2(tr.tx[i], tr.tz[i]) };
}
