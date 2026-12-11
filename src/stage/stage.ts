import { placeJumps, shapeRoad, stageAbrasion, type Jump } from './features';
import { DEFAULT_LAYOUT, generateCenterline, type Feature } from './generator';
import { scatterRocks, scatterTrees, StageObstacles, type Rock, type Tree } from './scatter';
import { CachedGround } from './heightCache';
import { computeRacingLine, type RacingLine } from './racingLine';
import { fitRoadHeights, StageGround } from './terrain';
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
  const layout = { ...DEFAULT_LAYOUT, length: spec.length };
  const { points, seedUsed, features } = generateCenterline(seed, layout);
  const track = new Track(points, layout.spacing, ROAD_HALF_WIDTH);
  const finishS = track.length - FINISH_MARGIN;
  shapeRoad(track, features, seedUsed, spec);
  track.abrasion = stageAbrasion(seedUsed) * spec.abrasion;
  fitRoadHeights(track, seedUsed);
  const jumps = placeJumps(track, features, seedUsed, START_S, finishS, spec.jumps);
  const terrain = new StageGround(track, seedUsed, spec.surface);
  const trees = scatterTrees(track, seedUsed, (x, z) => terrain.height(x, z));
  const rocks = scatterRocks(track, seedUsed, (x, z) => terrain.height(x, z));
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
    obstacles: new StageObstacles(trees, rocks),
    features,
    jumps,
    crowd: placeCrowd(track, features, jumps, seedUsed, spec.crowd, START_S, finishS),
    line: computeRacingLine(track),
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
