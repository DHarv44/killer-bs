import { describe, expect, it } from 'vitest';
import { generateField, type Entry } from '../src/sim/entries';
import type { SuspensionChoice, TireChoice } from '../src/sim/setup';
import { CachedGround } from '../src/stage/heightCache';
import { buildStage } from '../src/stage/stage';
import { typicalTime } from './pace';

const base = generateField(1984, 20)[0];
const entry = (suspension: SuspensionChoice, tire: TireChoice): Entry => ({
  ...base,
  fragility: 0,
  setup: { suspension, tire },
  driver: { ...base.driver, stats: { pace: 16, control: 16, consistency: 20, nerve: 12, gravel: 16, tarmac: 16, snow: 16 } },
});
const avgTime = (st: ReturnType<typeof buildStage>, e: Entry) => typicalTime(st, e, [1, 2, 3, 4, 5]);
const withRough = (rough: number) => {
  const st = buildStage(1984);
  st.track.rough.fill(rough);
  st.ground = new CachedGround(st.terrain);
  return st;
};

describe('setup choices change results', () => {
  it('soft suspension wins on a broken road, stiff on a smooth one', () => {
    const rough = withRough(1.4);
    expect(avgTime(rough, entry('soft', 'soft'))).toBeLessThan(avgTime(rough, entry('stiff', 'soft')));
    const smooth = withRough(0.1);
    expect(avgTime(smooth, entry('stiff', 'soft'))).toBeLessThan(avgTime(smooth, entry('soft', 'soft')));
  }, 60000);

  it('soft tires win on gentle gravel; on sharp, abrasive stone hard tires hold on', () => {
    const gentle = buildStage(1984);
    gentle.track.abrasion = 0.5;
    expect(avgTime(gentle, entry('medium', 'soft'))).toBeLessThan(avgTime(gentle, entry('medium', 'hard')));
    const sharp = buildStage(1984);
    sharp.track.abrasion = 1.5;
    expect(avgTime(sharp, entry('medium', 'hard'))).toBeLessThan(avgTime(sharp, entry('medium', 'soft')));
  }, 60000);
});

describe('loose gravel rewards sliding', () => {
  it('the same driver is faster committing to the slide than driving tidy', () => {
    const st = buildStage(1984);
    const e: Entry = {
      ...base,
      fragility: 0,
      driver: { ...base.driver, stats: { pace: 18, control: 18, consistency: 20, nerve: 15, gravel: 18, tarmac: 18, snow: 18 } },
    };
    const seeds = [1, 2, 3, 4, 5];
    expect(typicalTime(st, e, seeds, 1)).toBeLessThan(typicalTime(st, e, seeds, 0) * 0.995);
  }, 60000);
});
