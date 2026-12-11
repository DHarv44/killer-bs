import type { Entry } from './entries';
import type { StageRun } from './runStage';
import type { StageSpec } from '../stage/spec';

/** Main thread → worker. */
export interface SimRequest {
  type: 'simulate';
  stage: StageSpec;
  simSeed: number;
  entries: Entry[];
}

/** Worker → main thread. Runs stream in start order so playback can begin early. */
export type SimMessage =
  | { type: 'run'; run: StageRun; ms: number }
  | { type: 'done'; totalMs: number; buildMs: number }
  | { type: 'error'; message: string };
