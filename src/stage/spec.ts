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

/** A stand-alone stage with the usual character of its surface. */
export function quickSpec(seed: number, surface: StageSurface = 'gravel'): StageSpec {
  if (surface === 'tarmac') return { seed, surface, length: 2800, rough: 0.2, abrasion: 1.1, jumps: 0.2, width: 0.1, crowd: 0.8 };
  if (surface === 'snow') return { seed, surface, length: 2800, rough: 0.6, abrasion: 0.6, jumps: 1, width: 0.4, crowd: 0.6 };
  return { seed, surface, length: 2800, rough: 1, abrasion: 1, jumps: 1, width: 0, crowd: 0.6 };
}

/** Accept an old-style bare seed anywhere a spec is wanted. */
export const toSpec = (s: number | StageSpec): StageSpec => (typeof s === 'number' ? quickSpec(s) : s);

/** A kind of stage for quick play: a surface with the character of a rally. */
export interface Course {
  id: string;
  label: string;
  /** Leave out to use the surface's usual character. */
  character?: Pick<StageSpec, 'rough' | 'abrasion' | 'jumps' | 'width' | 'crowd'>;
  surface: StageSurface;
}

export function courseSpec(course: Course, seed: number): StageSpec {
  const base = quickSpec(seed, course.surface);
  return course.character ? { ...base, ...course.character } : base;
}
