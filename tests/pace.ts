import type { Entry } from '../src/sim/entries';
import { runStage } from '../src/sim/runStage';
import type { Stage } from '../src/stage/stage';

/**
 * Typical stage time over several runs: the median, with a car that did not
 * finish counted as very slow. One off or crash cannot flip a comparison.
 */
export function typicalTime(stage: Stage, entry: Entry, seeds: number[], sideways = 1): number {
  const t = seeds.map((seed) => runStage(stage, entry, seed, { sideways }).time ?? 999).sort((a, b) => a - b);
  return t[Math.floor(t.length / 2)];
}
