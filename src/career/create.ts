import { clamp } from '../core/math';
import { hash2, Rng } from '../core/rng';
import type { CarClass } from '../sim/entries';
import type { StageSpec } from '../stage/spec';
import { CLASS_COST, newCar } from './carPerf';
import { DIFFICULTIES, MAKERS, PRESET_ROUNDS, PRESETS, RALLIES, SPONSOR_NAMES } from './data';
import { makePerson } from './people';
import { PARTS, type Career, type CareerSettings, type Car, type Person, type Round, type Sponsor, type Team } from './types';

export const FIRST_YEAR = 1982;
export const LAST_YEAR = 1986;

/** Rival works team count and field share for the chosen season length. */
export const presetOf = (s: CareerSettings) => PRESETS[s.preset];

function emptyTeam(c: Career, name: string, nat: string, works: boolean, maker: string, cls: CarClass, livery: Team['livery'], strength: number): Team {
  return { id: c.nextId++, name, nat, player: false, works, maker, cls, livery, crews: [], engineer: null, mechanic: null, aide: null, crew: 6, reserve: null, strength };
}

/** Sign a person to a team (contract length in seasons). */
export function sign(c: Career, personId: number, team: Team, seasons: number): void {
  const p = c.people.find((x) => x.id === personId)!;
  p.teamId = team.id;
  p.contract = seasons;
}

function staffRival(c: Career, rng: Rng, t: Team, cars: number, level: number): void {
  for (let k = 0; k < cars; k++) {
    const d = makePerson(c, rng, 'driver', clamp(level - k * 1.5 + rng.range(-1, 1), 6, 19));
    const n = makePerson(c, rng, 'codriver', clamp(level - 1, 5, 19), d.nat);
    c.people.push(d, n);
    const car = newCar(c.nextId++, t.id, t.maker, t.cls, c.year, t.works ? 4 + Math.round(t.strength * 3) : 2, t.livery);
    c.cars.push(car);
    t.crews.push({ car: car.id, driver: d.id, codriver: n.id });
    sign(c, d.id, t, rng.int(1, 3));
    sign(c, n.id, t, rng.int(1, 3));
  }
  for (const role of ['engineer', 'mechanic', 'aide'] as const) {
    const p = makePerson(c, rng, role, clamp(level - 1, 5, 19));
    c.people.push(p);
    sign(c, p.id, t, 2);
    t[role] = p.id;
  }
}

/** Build the world: rival works teams, a pool of privateers and production-class entrants, the market. */
/** How the player gets a car: a works deal with a manufacturer, or buying one. */
export type CarDeal = { kind: 'works'; maker: string } | { kind: 'buy'; offer: CarOffer } | { kind: 'takeover'; teamId: number; rebrand: boolean };

export interface CarOffer {
  maker: string;
  cls: CarClass;
  year: number;
  level: number;
  cap: number;
  wear: number;
  price: number; // $k per car
  note: string;
}

/** Cars on sale for a garage or privateer start. */
export function carOffers(s: CareerSettings, seed: number): CarOffer[] {
  const rng = new Rng(seed ^ 0xca5);
  const y = s.startYear;
  if (s.difficulty === 'garage')
    return [
      { maker: 'Ostmark', cls: 'N', year: y - 2, level: 1, cap: 4, wear: 0.75, price: 22, note: 'Tired but tough. Cheap to run.' },
      { maker: 'Solano', cls: 'N', year: y - 1, level: 2, cap: 4, wear: 0.85, price: 34, note: 'A tidy rear-engine car with a few upgrades.' },
      { maker: 'Kaiyo', cls: 'N', year: y - 1, level: 1, cap: 4, wear: 0.9, price: 38, note: 'Four-wheel-drive production coupe. Unbreakable.' },
    ];
  const used = MAKERS.filter((m) => m.name !== 'Ostmark').sort(() => rng.next() - 0.5).slice(0, 3);
  return [
    ...used.map((m, i) => ({ maker: m.name, cls: 'B' as const, year: y - 1, level: 3 + (i === 0 ? 1 : 0), cap: 6, wear: 0.8, price: 140 + i * 25 + (i === 0 ? 40 : 0), note: `Last year's works ${m.name}. ${m.blurb}` })),
    { maker: 'Kaiyo', cls: 'A', year: y, level: 3, cap: 6, wear: 1, price: 70, note: 'A new Group A coupe: slower, cheaper, reliable. Class wins are there for the taking.' },
  ];
}

/**
 * The world without the player: rival works teams, then privateers and
 * production-class entrants. Deterministic for a seed and settings, so the
 * teams offered for a takeover are the ones the career is built with.
 */
function buildWorld(settings: CareerSettings, seed: number, worksMaker: string | null): { c: Career; rng: Rng } {
  const rng = new Rng(seed);
  const c: Career = {
    version: 1,
    seed,
    settings,
    year: settings.startYear,
    round: 0,
    money: DIFFICULTIES[settings.difficulty].money,
    people: [],
    teams: [],
    cars: [],
    calendar: [],
    sponsors: [],
    offers: [],
    projects: [],
    board: null,
    points: { drivers: {}, teams: {}, classes: { A: {}, N: {} } },
    wins: {},
    pressure: 10 + 8 * (settings.startYear - FIRST_YEAR),
    news: [],
    intel: { setupEdge: 0, blueprints: [] },
    evoUsed: false,
    rally: null,
    history: [],
    over: null,
    nextId: 1,
  };
  const preset = presetOf(settings);
  // Rival works teams, strongest first. One works team per manufacturer.
  const makers = MAKERS.filter((m) => m.name !== worksMaker);
  for (let i = 0; i < preset.rivals; i++) {
    const m = makers[i % makers.length];
    const strength = clamp(0.95 - i * 0.1 + rng.range(-0.08, 0.08), 0.2, 1);
    const t = emptyTeam(c, `${m.name}${rng.pick([' Rally Team', ' Sport', ' Competition', ' Works'])}`, m.nat, true, m.name, 'B', m.livery, strength);
    c.teams.push(t);
    staffRival(c, rng, t, strength > 0.75 ? 3 : 2, 13 + strength * 6);
  }
  // Privateers and production classes: one-car teams that fill out the field.
  const maxField = Math.round(Math.max(...RALLIES.map((r) => r.entries)) * preset.field) + 4;
  const room = Math.max(10, maxField - c.cars.length - settings.cars);
  for (let i = 0; i < room; i++) {
    const r = i / room;
    const cls: CarClass = r < 0.25 ? 'B' : r < 0.62 ? 'A' : 'N';
    const m = rng.pick(MAKERS);
    const name = `${rng.pick(['Team', 'Ecurie', 'Scuderia', 'Racing', 'Motorsport', 'Rallysport'])} ${rng.pick(['Nord', 'Alpi', 'Atlantic', 'Sud', 'Delta', 'Monti', 'Lago', 'Costa', 'Vulcan', 'Polar', 'Sierra', 'Kappa'])}`;
    const livery = rng.pick(MAKERS).livery;
    const t = emptyTeam(c, name, rng.pick(['FIN', 'SWE', 'ITA', 'FRA', 'GBR', 'GER', 'ESP', 'POR']), false, m.name, cls, { body: livery.stripe, stripe: livery.body }, rng.range(0.1, 0.5));
    c.teams.push(t);
    staffRival(c, rng, t, 1, cls === 'B' ? rng.range(9, 14) : cls === 'A' ? rng.range(7, 13) : rng.range(5, 11));
    // Production cars are production cars, whatever the badge says.
    for (const cr of t.crews) {
      const car = c.cars.find((x) => x.id === cr.car)!;
      if (cls !== 'B') car.archetype = rng.next() < 0.6 ? 'awd-coupe' : 'rear-rwd';
      car.year = c.year - rng.int(0, 2);
    }
  }
  return { c, rng };
}

export function createCareer(settings: CareerSettings, deal: CarDeal, seed = Math.floor(Math.random() * 1e9)): Career {
  const { c, rng } = buildWorld(settings, seed, deal.kind === 'works' ? deal.maker : null);
  let fame = settings.difficulty === 'works' ? 55 : settings.difficulty === 'privateer' ? 22 : 8;
  if (deal.kind === 'takeover') fame = takeOver(c, deal);
  else addPlayer(c, rng, deal);
  fillMarket(c, rng);
  c.calendar = buildCalendar(c);
  c.offers = makeOffers(c, rng, fame, 8);
  return c;
}

// ---------- takeover: buying a team that already races ----------

export interface TeamForSale {
  team: Team;
  cars: Car[];
  /** Asking price, $k. */
  price: number;
  /** Salaries of everyone under contract, $k a season. */
  payroll: number;
  /** Best driver on the books. */
  star: Person | null;
  /** Reputation: what sponsors will offer the new owner, 0–100. */
  fame: number;
}

const CAR_VALUE: Record<CarClass, number> = { B: 160, A: 60, N: 25 };

function saleOf(c: Career, t: Team): TeamForSale {
  const cars = t.crews.map((cr) => c.cars.find((x) => x.id === cr.car)!);
  const ids = [...t.crews.flatMap((cr) => [cr.driver, cr.codriver]), t.engineer, t.mechanic, t.aide];
  const people = ids.map((id) => c.people.find((p) => p.id === id)).filter((p): p is Person => !!p);
  const payroll = people.reduce((a, p) => a + p.salary, 0);
  const carValue = cars.reduce((a, car) => {
    const dev = PARTS.reduce((s, p) => s + car.dev[p], 0) / PARTS.length;
    const wear = PARTS.reduce((s, p) => s + car.wear[p], 0) / PARTS.length;
    return a + CAR_VALUE[car.cls] * (0.6 + 0.4 * wear) + dev * 20 * CLASS_COST[car.cls];
  }, 0);
  // The contracts come with the team: a third of a season's wages in goodwill. Works know-how costs extra.
  const goodwill = payroll * 0.3 + (t.works ? 300 + t.strength * 500 : t.strength * 120);
  const star = people.filter((p) => p.role === 'driver').sort((a, b) => b.rating - a.rating)[0] ?? null;
  return { team: t, cars, price: Math.round((carValue + goodwill) / 10) * 10, payroll, star, fame: teamFame(t) };
}

const teamFame = (t: Team) => Math.round(t.works ? 30 + t.strength * 40 : 8 + t.strength * 30);

/** Every team in the world the player could buy, works teams first. */
export function teamsForSale(settings: CareerSettings, seed: number): TeamForSale[] {
  const { c } = buildWorld(settings, seed, null);
  const order: Record<CarClass, number> = { B: 0, A: 1, N: 2 };
  return c.teams
    .map((t) => saleOf(c, t))
    .sort((a, b) => Number(b.team.works) - Number(a.team.works) || order[a.team.cls] - order[b.team.cls] || b.price - a.price);
}

/** The player buys a team: its cars, people and contracts. A works team loses its factory backing. */
function takeOver(c: Career, deal: { teamId: number; rebrand: boolean }): number {
  const idx = c.teams.findIndex((t) => t.id === deal.teamId);
  if (idx < 0) throw new Error('No such team for sale.');
  const t = c.teams[idx];
  const sale = saleOf(c, t);
  const s = c.settings;
  const old = t.name;
  t.player = true;
  t.works = false;
  if (deal.rebrand) {
    t.name = s.team;
    t.nat = s.country;
    t.livery = { ...s.colors };
    for (const car of sale.cars) car.livery = { ...s.colors };
  } else {
    s.team = t.name;
    s.country = t.nat;
    s.colors = { ...t.livery };
  }
  s.cars = t.crews.length;
  c.teams.splice(idx, 1);
  c.teams.unshift(t);
  c.money -= sale.price;
  c.news.unshift({ year: c.year, round: 0, text: deal.rebrand ? `${old} bought and renamed ${t.name}.` : `${old} under new ownership.`, tone: 'good' });
  return sale.fame;
}

/** A manufacturer's season budget for its works team: patient boards spend more. */
export function worksBudget(maker: string): number {
  const m = MAKERS.find((x) => x.name === maker)!;
  return Math.round(2400 + 300 * (m.patience - 2));
}

function addPlayer(c: Career, rng: Rng, deal: Exclude<CarDeal, { kind: 'takeover' }>): void {
  const s = c.settings;
  const maker = deal.kind === 'works' ? deal.maker : deal.offer.maker;
  const cls: CarClass = deal.kind === 'works' ? 'B' : deal.offer.cls;
  const t = emptyTeam(c, s.team, s.country, deal.kind === 'works', maker, cls, s.colors, 0.5);
  t.player = true;
  t.crew = DIFFICULTIES[s.difficulty].crew;
  c.teams.unshift(t);
  for (let k = 0; k < s.cars; k++) {
    const car = deal.kind === 'works' ? newCar(c.nextId++, t.id, maker, 'B', c.year, 4, s.colors) : newCar(c.nextId++, t.id, maker, cls, deal.offer.year, deal.offer.level, s.colors);
    if (deal.kind === 'buy') {
      car.cap = deal.offer.cap;
      for (const p of Object.keys(car.wear) as (keyof Car['wear'])[]) car.wear[p] = clamp(deal.offer.wear + rng.range(-0.05, 0.05), 0.4, 1);
      c.money -= deal.offer.price;
    }
    c.cars.push(car);
    t.crews.push({ car: car.id, driver: null, codriver: null });
  }
  if (deal.kind === 'works') {
    const budget = worksBudget(maker);
    c.board = { budget, target: 3, patience: MAKERS.find((x) => x.name === maker)!.patience };
    c.money = budget;
  }
  if (s.difficulty === 'privateer') {
    const offer = makeOffers(c, rng, 15, 10).find((o) => o.tier === 'minor');
    if (offer) c.sponsors.push({ ...offer, pay: Math.min(offer.pay, 90), target: { kind: 'finishes', value: 2 } });
  }
}

/** Free agents for every role, from journeymen to a couple of stars. */
export function fillMarket(c: Career, rng: Rng): void {
  const want = { driver: 18, codriver: 12, engineer: 8, mechanic: 8, aide: 6 } as const;
  for (const role of Object.keys(want) as (keyof typeof want)[]) {
    const have = c.people.filter((p) => p.teamId === null && p.role === role && p.status === 'ok').length;
    for (let i = have; i < want[role]; i++) c.people.push(makePerson(c, rng, role, rng.range(4, 18)));
  }
}

/** This season's rallies and their stages. */
export function buildCalendar(c: Career): Round[] {
  const s = c.settings;
  const preset = presetOf(s);
  const count = clamp(s.preset === 'custom' ? s.rallies : preset.rallies, 3, 12);
  const defs = PRESET_ROUNDS[count];
  return defs.map((d, ri) => {
    const def = RALLIES[d];
    const n = s.preset === 'realistic' ? def.realStages : clamp(s.preset === 'custom' ? s.stages : preset.stages, 1, 60);
    const stages: StageSpec[] = [];
    for (let i = 0; i < n; i++) {
      const h = (k: number) => hash2(c.seed + c.year * 131, ri * 97 + i, k);
      stages.push({
        seed: Math.floor(h(1) * 1e6) + 1,
        surface: def.surfaces[i % def.surfaces.length],
        length: Math.round(2200 + h(2) * 1400),
        rough: def.rough * (0.8 + 0.4 * h(3)),
        abrasion: def.abrasion * (0.85 + 0.3 * h(4)),
        jumps: def.jumps * (0.6 + 0.8 * h(5)),
        width: def.width,
        crowd: clamp(def.crowd * (0.7 + 0.5 * h(6)) * (i === 0 || i === n - 1 ? 1.25 : 1), 0, 1),
      });
    }
    const every = n <= 4 ? 2 : n <= 12 ? 3 : 4;
    const services = stages.map((_, i) => i).filter((i) => (i + 1) % every === 0 && i < n - 1);
    const field = s.preset === 'custom' ? 0.35 : preset.field;
    return { def: d, stages, services, fieldSize: Math.max(14, Math.round(def.entries * field)), entered: true, done: false };
  });
}

/** Sponsor offers, scaled by the team's fame and the aide's skill. */
export function makeOffers(c: Career, rng: Rng, fame: number, aide: number): Sponsor[] {
  const out: Sponsor[] = [];
  const scale = (0.4 + fame / 100) * (0.75 + aide / 40);
  const tiers: Sponsor['tier'][] = fame > 45 ? ['title', 'minor', 'minor', 'supplier'] : fame > 20 ? ['minor', 'minor', 'supplier'] : ['minor', 'supplier'];
  for (const tier of tiers) {
    const pay = Math.round((tier === 'title' ? 900 : tier === 'minor' ? 160 : 40) * scale * rng.range(0.8, 1.2));
    const kind = rng.pick(['points', 'podiums', 'finishes', 'clean'] as const);
    const rounds = c.calendar.length;
    const value = kind === 'points' ? Math.round(rng.range(8, 30) * (fame / 50 + 0.4)) : kind === 'podiums' ? Math.max(1, Math.round((rounds / 4) * (fame / 60))) : kind === 'finishes' ? Math.ceil(rounds * 0.6) : 1;
    out.push({
      id: c.nextId++,
      name: rng.pick(SPONSOR_NAMES[tier]),
      tier,
      pay: tier === 'supplier' ? Math.round(pay * 0.3) : pay,
      bonus: Math.round(pay * 0.06),
      target: { kind, value },
      partsDiscount: tier === 'supplier' ? 0.3 : 0,
      seasons: rng.int(1, 2),
    });
  }
  return out;
}

export const carOf = (c: Career, id: number | null): Car | null => (id === null ? null : (c.cars.find((x) => x.id === id) ?? null));
export const playerTeam = (c: Career): Team => c.teams.find((t) => t.player)!;
