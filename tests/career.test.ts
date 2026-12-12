import { describe, expect, it } from 'vitest';
import { develop, devPrice, hire, rebuildWorn, servicePrice, wornParts } from '../src/career/actions';
import { carOf, carOffers, createCareer, playerTeam, teamsForSale } from '../src/career/create';
import { simEntries, rivalSetups, startRally, stageFor } from '../src/career/rallyField';
import { resolveStage, service } from '../src/career/rallyStage';
import { classification, driverStandings, endSeason, finishRally } from '../src/career/season';
import type { Career, CareerSettings } from '../src/career/types';
import { runStage } from '../src/sim/runStage';

const settings = (over: Partial<CareerSettings> = {}): CareerSettings => ({
  team: 'Test Racing', country: 'FIN', colors: { body: 0xffffff, stripe: 0x2a5db0 }, difficulty: 'privateer', startYear: 1985,
  preset: 'custom', rallies: 3, stages: 2, cars: 1, reserve: false, ...over,
});

function staff(c: Career): void {
  const me = playerTeam(c);
  const free = (role: string) => c.people.filter((p) => p.role === role && p.teamId === null && p.status === 'ok').sort((a, b) => b.rating - a.rating);
  me.crews.forEach((_, i) => {
    expect(hire(c, free('driver')[6].id, { kind: 'driver', car: i })).toBeNull();
    expect(hire(c, free('codriver')[4].id, { kind: 'codriver', car: i })).toBeNull();
  });
  expect(hire(c, free('engineer')[3].id, { kind: 'engineer' })).toBeNull();
  expect(hire(c, free('mechanic')[3].id, { kind: 'mechanic' })).toBeNull();
}

/** Run a whole rally headless, the way the app does it. */
function runRally(c: Career): void {
  c.rally = startRally(c);
  const rs = c.rally;
  const round = c.calendar[c.round];
  while (rs.stage < round.stages.length) {
    if (rs.serviceDue) service(c, rs);
    const spec = round.stages[rs.stage];
    rivalSetups(c, rs, spec);
    const st = stageFor(spec);
    const runs = simEntries(rs).map((e) => runStage(st, e, 7 + rs.stage));
    resolveStage(c, rs, runs);
  }
  finishRally(c);
}

describe('career', () => {
  it('builds a world with real-shaped fields', () => {
    const s = settings();
    const c = createCareer(s, { kind: 'buy', offer: carOffers(s, 1)[0] }, 42);
    expect(c.teams.filter((t) => t.works).length).toBeGreaterThanOrEqual(4);
    expect(c.calendar).toHaveLength(3);
    expect(c.calendar[0].stages).toHaveLength(2);
    expect(c.people.filter((p) => p.teamId === null && p.role === 'driver').length).toBeGreaterThan(10);
    expect(playerTeam(c).crews).toHaveLength(1);
  });

  it('runs a season: rallies resolve, points and money move, the year turns', () => {
    const s = settings();
    const c = createCareer(s, { kind: 'buy', offer: carOffers(s, 1)[0] }, 7);
    staff(c);
    const money0 = c.money;
    expect(develop(c, playerTeam(c).crews[0].car, 'engine')).toBeNull();
    for (let r = 0; r < 3; r++) {
      c.rally = startRally(c);
      const n = c.rally.entrants.length;
      expect(n).toBeGreaterThanOrEqual(c.calendar[c.round].fieldSize - 2);
      expect(c.rally.entrants.filter((e) => e.physics).length).toBeLessThanOrEqual(16);
      c.rally = null;
      runRally(c);
    }
    expect(c.round).toBe(3);
    expect(c.money).not.toBe(money0);
    const ds = driverStandings(c);
    expect(ds[0].points).toBeGreaterThanOrEqual(20);

    // This checks the season mechanics, not the economy: keep the team solvent
    // so the year turns whatever the three rallies cost.
    c.money = Math.max(c.money, 0);
    const rep = endSeason(c);

    expect(rep.lines.length).toBeGreaterThan(0);
    expect(c.year).toBe(1986);
    expect(c.calendar.every((r) => !r.done)).toBe(true);
  }, 240000);

  it('classifies works Group B ahead of production cars on average', () => {
    const s = settings({ rallies: 3, stages: 2 });
    const c = createCareer(s, { kind: 'works', maker: 'Valcour' }, 9);
    staff(c);
    runRally(c);
    // finishRally cleared the rally; re-run one to inspect the classification.
    c.rally = startRally(c);
    const rs = c.rally;
    const round = c.calendar[c.round];
    while (rs.stage < round.stages.length) {
      const spec = round.stages[rs.stage];
      rivalSetups(c, rs, spec);
      const st = stageFor(spec);
      resolveStage(c, rs, simEntries(rs).map((e) => runStage(st, e, 3)));
    }
    const cls = classification(rs.entrants);
    const avg = (k: string) => {
      const xs = cls.map((e, i) => (e.cls === k ? i : -1)).filter((i) => i >= 0);
      return xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    };
    expect(avg('B')).toBeLessThan(avg('N'));
  }, 240000);

  it('charges what the garage shows: development, blueprints and a full service', () => {
    const s = settings();
    const c = createCareer(s, { kind: 'buy', offer: carOffers(s, 1)[0] }, 11);
    staff(c);
    const car = carOf(c, playerTeam(c).crews[0].car)!;
    c.money = 5000;
    const shown = devPrice(c, car, 'engine');
    let before = c.money;
    expect(develop(c, car.id, 'engine')).toBeNull();
    expect(before - c.money).toBe(shown);
    c.intel.blueprints.push('suspension');
    const cheap = devPrice(c, car, 'suspension');
    before = c.money;
    expect(develop(c, car.id, 'suspension')).toBeNull();
    expect(before - c.money).toBe(cheap);
    expect(c.intel.blueprints).not.toContain('suspension');

    car.wear.engine = 0.3;
    car.wear.chassis = 0.5;
    expect(wornParts(car)).toEqual(expect.arrayContaining(['engine', 'chassis']));
    const service = servicePrice(c, car);
    before = c.money;
    expect(rebuildWorn(c, car.id)).toBeNull();
    expect(before - c.money).toBe(service);
    expect(wornParts(car)).toHaveLength(0);
    expect(rebuildWorn(c, car.id)).not.toBeNull();
  });

  it('takes over a running team: the one on sale, staffed, at its price', () => {
    const s = settings({ difficulty: 'takeover', cars: 2 });
    const sale = teamsForSale(s, 21).find((x) => x.team.works)!;
    const c = createCareer({ ...s, colors: { ...s.colors } }, { kind: 'takeover', teamId: sale.team.id, rebrand: true }, 21);
    const me = playerTeam(c);
    expect(me.id).toBe(sale.team.id);
    expect(me.name).toBe('Test Racing');
    expect(me.works).toBe(false);
    expect(c.board).toBeNull();
    expect(me.crews).toHaveLength(sale.cars.length);
    expect(c.settings.cars).toBe(sale.cars.length);
    expect(me.crews.every((cr) => cr.driver !== null && cr.codriver !== null)).toBe(true);
    expect(c.money).toBe(2000 - sale.price);
    expect(c.teams.filter((t) => t.player)).toHaveLength(1);
    expect(carOf(c, me.crews[0].car)!.livery).toEqual(s.colors);

    const keep = teamsForSale(s, 21).find((x) => !x.team.works)!;
    const c2 = createCareer({ ...s, colors: { ...s.colors } }, { kind: 'takeover', teamId: keep.team.id, rebrand: false }, 21);
    expect(playerTeam(c2).name).toBe(keep.team.name);
    expect(c2.settings.team).toBe(keep.team.name);

    // The bought team races like any other.
    runRally(c);
    expect(c.round).toBe(1);
  }, 240000);
});
