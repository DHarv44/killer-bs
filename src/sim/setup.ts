import type { CarSpec } from '../physics/carSpec';

export type TireChoice = 'soft' | 'hard';
export type SuspensionChoice = 'soft' | 'medium' | 'stiff';

export interface Setup {
  tire: TireChoice;
  suspension: SuspensionChoice;
}

export const DEFAULT_SETUP: Setup = { tire: 'soft', suspension: 'medium' };

/**
 * Tires: soft gravel tires bite harder but wear fast on sharp stone; hard ones
 * start slower and last. Grip factor at a distance into the stage (km).
 * Numbers are design guesses, tuned so the right choice flips with abrasion.
 */
export function tireGrip(tire: TireChoice, km: number, abrasion: number): number {
  return tire === 'soft' ? 1.06 - 0.045 * abrasion * km : 0.985 - 0.007 * abrasion * km;
}

/**
 * Suspension: soft and long travel keeps the wheels on a broken road and soaks
 * up landings; stiff and low keeps the body flat and sharp on smooth roads but
 * skips over bumps (and a skipping wheel has no grip).
 */
export function withSuspension(spec: CarSpec, s: SuspensionChoice): CarSpec {
  if (s === 'medium') return spec;
  const soft = s === 'soft';
  return {
    ...spec,
    springK: spec.springK * (soft ? 0.65 : 1.5),
    damperBump: spec.damperBump * (soft ? 0.75 : 1.3),
    damperRebound: spec.damperRebound * (soft ? 0.75 : 1.3),
    antiRoll: spec.antiRoll * (soft ? 0.6 : 1.6),
    restLength: spec.restLength + (soft ? 0.05 : -0.03),
  };
}

/**
 * Grip the chassis setup gives on a road of a given roughness, on top of what
 * the suspension physics does with the bumps. Smooth: a stiff, low car keeps
 * its tires flat (less camber change from roll); a soft one leans. Broken: a
 * soft car keeps its tires pressed into the ruts, a stiff one skates across
 * the tops. Sizes are design guesses.
 */
export function platformGrip(s: SuspensionChoice, rough: number): number {
  const smooth = Math.max(0, 1 - rough / 0.6);
  const broken = Math.min(1, Math.max(0, (rough - 0.5) / 0.9));
  if (s === 'stiff') return 1 + 0.03 * smooth - 0.05 * broken;
  if (s === 'soft') return 1 - 0.03 * smooth + 0.035 * broken;
  return 1;
}

export interface StageCharacter {
  rough: number; // average roughness
  broken: number; // share of the stage that is rough (roughness > 0.8)
  abrasion: number;
}

export function describeStage(rough: Float32Array, abrasion: number): StageCharacter {
  let sum = 0;
  let broken = 0;
  for (const r of rough) {
    sum += r;
    if (r > 0.8) broken++;
  }
  return { rough: sum / rough.length, broken: broken / rough.length, abrasion };
}

/** What a good engineer would pick for this stage. */
export function bestSetup(c: StageCharacter): Setup {
  return {
    tire: c.abrasion > 1.25 ? 'hard' : 'soft',
    suspension: c.rough > 0.85 ? 'soft' : c.rough < 0.5 ? 'stiff' : 'medium',
  };
}

/**
 * A team's pick: right more often with a better engineer (0..1), otherwise a
 * guess. `roll` values are 0..1 random numbers from the caller's seeded RNG.
 */
export function teamSetup(c: StageCharacter, engineer: number, roll1: number, roll2: number, roll3: number): Setup {
  const best = bestSetup(c);
  const tires: TireChoice[] = ['soft', 'hard'];
  const susp: SuspensionChoice[] = ['soft', 'medium', 'stiff'];
  return {
    tire: roll1 < 0.45 + 0.5 * engineer ? best.tire : tires[Math.floor(roll3 * 2)],
    suspension: roll2 < 0.4 + 0.55 * engineer ? best.suspension : susp[Math.floor(roll3 * 3) % 3],
  };
}
