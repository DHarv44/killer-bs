import { clamp } from '../core/math';
import { Rng } from '../core/rng';
import type { CarClass } from '../sim/entries';
import { carOf, playerTeam } from './create';
import { devCost, evoCost, makerOf, newCarCost, rebuildCost, repairCost } from './carPerf';
import { personById } from './people';
import { PARTS, type Car, type Career, type Part, type Person, type Team } from './types';

/** Every action returns null on success or a reason it cannot be done. */
export type Result = string | null;

export type Slot = { kind: 'driver' | 'codriver'; car: number } | { kind: 'engineer' | 'mechanic' | 'aide' | 'reserve' };

const rngFor = (c: Career, salt: number) => new Rng(c.seed ^ (c.year * 977 + c.round * 61 + salt + c.nextId));
const supplierDiscount = (c: Career) => Math.max(0, ...c.sponsors.map((s) => s.partsDiscount));

/** Signing fee: a quarter of a season's salary; poaching from a rival costs a buyout too. */
export function signingCost(c: Career, p: Person): number {
  const rival = p.teamId !== null && p.teamId !== playerTeam(c).id;
  return Math.round(p.salary * (rival ? 1.2 : 0.25));
}

/** What the team pays a season: everyone signed, plus the mechanics on the payroll. */
export const MECHANIC_WAGE = 8;
export function payroll(c: Career, t: Team = playerTeam(c)): { people: number; crew: number; total: number } {
  const ids = [...t.crews.flatMap((cr) => [cr.driver, cr.codriver]), t.engineer, t.mechanic, t.aide, t.reserve];
  const people = ids.reduce<number>((a, id) => a + (personById(c, id)?.salary ?? 0), 0);
  const crew = t.crew * MECHANIC_WAGE;
  return { people, crew, total: people + crew };
}

export function slotRole(slot: Slot): Person['role'] {
  return slot.kind === 'reserve' ? 'driver' : slot.kind;
}

export function hire(c: Career, personId: number, slot: Slot): Result {
  const me = playerTeam(c);
  const p = personById(c, personId);
  if (!p || p.status !== 'ok') return 'Not available.';
  if (p.role !== slotRole(slot)) return 'Wrong role for that seat.';
  const cost = signingCost(c, p);
  if (c.money < cost) return `Signing costs $${cost}k.`;
  const fromRival = p.teamId !== null && p.teamId !== me.id ? c.teams.find((t) => t.id === p.teamId) : null;
  if (fromRival) {
    // Poached: the rival loses them, and they bring some of the rival's secrets.
    for (const cr of fromRival.crews) {
      if (cr.driver === p.id) cr.driver = null;
      if (cr.codriver === p.id) cr.codriver = null;
    }
    for (const r of ['engineer', 'mechanic', 'aide'] as const) if (fromRival[r] === p.id) fromRival[r] = null;
    if (p.role === 'engineer' || p.role === 'mechanic') c.intel.blueprints.push(PARTS[rngFor(c, 3).int(0, PARTS.length - 1)]);
    c.news.unshift({ year: c.year, round: c.round, text: `${p.name} poached from ${fromRival.name}.`, tone: 'info' });
  }
  // Whoever held the seat goes to the market.
  const prev = slot.kind === 'driver' || slot.kind === 'codriver' ? me.crews[slot.car][slot.kind] : me[slot.kind];
  if (prev !== null && prev !== p.id) release(c, prev, false);
  if (slot.kind === 'driver' || slot.kind === 'codriver') me.crews[slot.car][slot.kind] = p.id;
  else me[slot.kind] = p.id;
  p.teamId = me.id;
  p.contract = 2;
  p.morale = 0.75;
  c.money -= cost;
  return null;
}

/** Let someone go. Paying off the contract costs half of what is left of this season. */
export function release(c: Career, personId: number, payOff = true): Result {
  const me = playerTeam(c);
  const p = personById(c, personId);
  if (!p || p.teamId !== me.id) return 'Not on your team.';
  if (payOff) c.money -= Math.round(p.salary * 0.5 * (1 - c.round / Math.max(1, c.calendar.length)));
  for (const cr of me.crews) {
    if (cr.driver === p.id) cr.driver = null;
    if (cr.codriver === p.id) cr.codriver = null;
  }
  for (const r of ['engineer', 'mechanic', 'aide', 'reserve'] as const) if (me[r] === p.id) me[r] = null;
  p.teamId = null;
  return null;
}

export function setCrew(c: Career, n: number): void {
  playerTeam(c).crew = clamp(Math.round(n), 2, 24);
}

const engineerRating = (c: Career) => personById(c, playerTeam(c).engineer)?.rating ?? 4;

/**
 * What the player actually pays: the chief engineer, stolen blueprints and a
 * supplier deal all move the price. The screens show these, the actions charge them.
 */
export function devPrice(c: Career, car: Car, part: Part): number {
  const cost = Math.round(devCost(car, part) * (1.15 - engineerRating(c) / 40));
  return c.intel.blueprints.includes(part) ? Math.round(cost / 2) : cost;
}
/** Rallies until a development project is ready. */
export const devTime = (c: Career) => Math.max(1, 3 - Math.round(engineerRating(c) / 8));
export const rebuildPrice = (c: Career, car: Car, part: Part) => Math.round(rebuildCost(car, part) * (1 - supplierDiscount(c)));
export const repairPrice = (c: Career, car: Car) => Math.round(repairCost(car) * (1 - supplierDiscount(c)));
/** Parts below this condition are flagged as worn and covered by a full service. */
export const WORN = 0.7;
export const wornParts = (car: Car) => PARTS.filter((p) => car.wear[p] < WORN);
export const servicePrice = (c: Career, car: Car) => wornParts(car).reduce((a, p) => a + rebuildPrice(c, car, p), 0);

/** Start a development project on one part of one car. */
export function develop(c: Career, carId: number, part: Part): Result {
  const car = carOf(c, carId);
  if (!car) return 'No such car.';
  if (c.projects.some((p) => p.carId === carId && p.part === part)) return 'Already in development.';
  if (car.dev[part] >= car.cap) return 'Homologation limit reached: an evolution is needed first.';
  const cost = devPrice(c, car, part);
  if (c.money < cost) return `Costs $${cost}k.`;
  const blue = c.intel.blueprints.indexOf(part);
  if (blue >= 0) c.intel.blueprints.splice(blue, 1);
  c.money -= cost;
  c.projects.push({ carId, part, cost, ready: devTime(c) });
  return null;
}

export function rebuild(c: Career, carId: number, part: Part): Result {
  const car = carOf(c, carId);
  if (!car) return 'No such car.';
  const cost = rebuildPrice(c, car, part);
  if (c.money < cost) return `Costs $${cost}k.`;
  c.money -= cost;
  car.wear[part] = 1;
  return null;
}

/** Rebuild every worn part of one car in one go. All or nothing. */
export function rebuildWorn(c: Career, carId: number): Result {
  const car = carOf(c, carId);
  if (!car) return 'No such car.';
  const worn = wornParts(car);
  if (!worn.length) return 'Nothing is worn.';
  const cost = servicePrice(c, car);
  if (c.money < cost) return `Costs $${cost}k.`;
  for (const p of worn) rebuild(c, carId, p);
  return null;
}

export function repair(c: Career, carId: number): Result {
  const car = carOf(c, carId);
  if (!car) return 'No such car.';
  const cost = repairPrice(c, car);
  if (c.money < cost) return `Costs $${cost}k.`;
  c.money -= cost;
  car.damage = 0;
  return null;
}

/** Homologate an evolution: 20 cars, once a year, lifts the development limit. */
export function evolution(c: Career): Result {
  const me = playerTeam(c);
  if (c.evoUsed) return 'One evolution a year.';
  const cost = me.works ? 0 : evoCost(me.cls);
  if (c.money < cost) return `Costs $${cost}k.`;
  c.money -= cost;
  c.evoUsed = true;
  for (const cr of me.crews) carOf(c, cr.car)!.cap += 2;
  c.news.unshift({ year: c.year, round: c.round, text: `${me.name} homologated an evolution.`, tone: 'info' });
  return null;
}

/** A new car: 200 road cars built and homologated. The only way up a class. */
export function newDesign(c: Career, cls: CarClass, maker: string): Result {
  const me = playerTeam(c);
  if (me.works && maker !== me.maker) return 'A works team builds its own manufacturer\'s car.';
  const cost = me.works ? Math.round(newCarCost(cls) * 0.3) : newCarCost(cls);
  if (c.money < cost) return `Costs $${cost}k.`;
  c.money -= cost;
  me.cls = cls;
  me.maker = maker;
  for (const cr of me.crews) {
    const car = carOf(c, cr.car)!;
    car.cls = cls;
    car.maker = maker;
    car.archetype = makerOf(maker).archetype;
    car.year = c.year;
    car.cap = 6;
    car.damage = 0;
    for (const p of PARTS) {
      car.dev[p] = 2;
      car.wear[p] = 1;
    }
  }
  c.projects = [];
  c.news.unshift({ year: c.year, round: c.round, text: `${me.name} homologated a new Group ${cls} car.`, tone: 'good' });
  return null;
}

export function acceptSponsor(c: Career, id: number): Result {
  const o = c.offers.find((x) => x.id === id);
  if (!o) return 'Offer withdrawn.';
  if (o.tier === 'title' && c.sponsors.some((s) => s.tier === 'title')) return 'You already have a title sponsor.';
  if (c.sponsors.length >= 4) return 'No room left on the car.';
  c.sponsors.push(o);
  c.offers = c.offers.filter((x) => x !== o);
  return null;
}

export const SPY_ACTIONS = {
  watch: { label: 'Watch rival service parks', cost: 6, blurb: 'See what setups the top teams run. Your engineer gets the next rally\'s setups closer to right.' },
  bribe: { label: 'Bribe a rival mechanic', cost: 45, blurb: 'Buy a blueprint: your next project on that part costs half. Fines if caught.' },
  protest: { label: 'Protest a rival at scrutineering', cost: 18, blurb: 'If something is not legal, they lose their points from the last rally. If not, you pay and look bad.' },
} as const;
export type SpyAction = keyof typeof SPY_ACTIONS;

/** Espionage, run by the team manager's aide. Returns what happened. */
export function spy(c: Career, action: SpyAction): string {
  const me = playerTeam(c);
  const aide = personById(c, me.aide)?.rating ?? 3;
  const a = SPY_ACTIONS[action];
  if (c.money < a.cost) return `Not enough money ($${a.cost}k).`;
  c.money -= a.cost;
  const rng = rngFor(c, action.length * 13);
  const rivals = c.teams.filter((t) => t.works && !t.player);
  const target = rng.pick(rivals);
  if (action === 'watch') {
    if (rng.next() < 0.5 + aide / 40) {
      c.intel.setupEdge = 0.25;
      return `Your people watched ${target.name}'s service all weekend. The engineer has notes.`;
    }
    return 'Nothing useful seen: they kept the covers on.';
  }
  if (action === 'bribe') {
    const caught = rng.next() < 0.3 - aide / 100;
    if (rng.next() < 0.35 + aide / 50) {
      const part = rng.pick(PARTS);
      c.intel.blueprints.push(part);
      if (!caught) return `A ${target.name} mechanic sold you ${part} drawings.`;
    }
    if (caught) {
      const fine = rng.int(50, 150);
      c.money -= fine;
      c.news.unshift({ year: c.year, round: c.round, text: `${me.name} fined $${fine}k for industrial espionage.`, tone: 'bad' });
      for (const s of c.sponsors) s.seasons = Math.min(s.seasons, 1);
      return `Caught. The governing body fined you $${fine}k, and the sponsors are nervous.`;
    }
    return 'The mechanic took the money and delivered nothing.';
  }
  // Protest: rivals sometimes do run something dubious.
  if (rng.next() < 0.18 + aide / 200) {
    c.points.teams[target.id] = Math.max(0, (c.points.teams[target.id] ?? 0) - 15);
    c.news.unshift({ year: c.year, round: c.round, text: `${target.name} excluded after a protest by ${me.name}.`, tone: 'good' });
    return `Upheld: ${target.name}'s turbo restrictor was not legal. They lose 15 points.`;
  }
  c.money -= 12;
  return `Rejected: ${target.name}'s car was legal. You pay $12k more in costs.`;
}

/** Rivals spy on you too: a good aide catches them. Called once per rally. */
export function rivalSpying(c: Career): string | null {
  const me = playerTeam(c);
  const aide = personById(c, me.aide)?.rating ?? 3;
  const rng = rngFor(c, 991);
  if (rng.next() > 0.25 - aide / 100) return null;
  const thief = rng.pick(c.teams.filter((t) => t.works && !t.player));
  const myBest = carOf(c, me.crews[0]?.car ?? null);
  if (!thief || !myBest) return null;
  const part = PARTS.reduce((a, p) => (myBest.dev[p] > myBest.dev[a] ? p : a), PARTS[0]);
  for (const cr of thief.crews) {
    const car = carOf(c, cr.car)!;
    car.dev[part] = Math.min(10, Math.max(car.dev[part], myBest.dev[part]));
  }
  return `${thief.name} got hold of your ${part} drawings.`;
}
