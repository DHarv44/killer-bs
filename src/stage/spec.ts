/** Road surface a stage is run on. */
export type StageSurface = 'gravel' | 'tarmac' | 'snow';

/**
 * Everything that decides a stage: the seed lays out the road, the rest gives
 * it the character of its rally. Plain data, so it can go to the worker and
 * into a save file.
 */
export interface StageSpec {
  seed: number;
  surface: StageSurface;
  /** Road length, m. */
  length: number;
  /** Multipliers on the generated roughness and tire abrasion. */
  rough: number;
  abrasion: number;
  /** Multiplier on how many jumps get placed (0 = none). */
  jumps: number;
  /** Extra road half-width, m (wider fast roads, or negative for lanes). */
  width: number;
  /** Spectator density, 0..1. */
  crowd: number;
}

export function quickSpec(seed: number): StageSpec {
  return { seed, surface: 'gravel', length: 2800, rough: 1, abrasion: 1, jumps: 1, width: 0, crowd: 0.6 };
}

/** Accept an old-style bare seed anywhere a spec is wanted. */
export const toSpec = (s: number | StageSpec): StageSpec => (typeof s === 'number' ? quickSpec(s) : s);
