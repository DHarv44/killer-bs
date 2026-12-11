import { hash2, Rng } from '../core/rng';
import type { CarClass, Entry } from '../sim/entries';
import { bestSetup, describeStage, teamSetup, type Setup } from '../sim/setup';
import { buildStage, type Stage } from '../stage/stage';
import type { StageSpec } from '../stage/spec';
import { carPerf } from './carPerf';
import { carOf } from './create';
import { RALLIES } from './data';
import { isAvailable, personById } from './people';
import type { Career, Person, RallyEntrant, RallyState, Team } from './types';

/** Cars driven on the real physics each stage (the rest use the calibrated time model). */
export const PHYSICS_CARS = 16;

function entrantFor(c: Career, t: Team, carId: number, driver: Person, codriver: Person | null, key: number): RallyEntrant {
  const car = carOf(c, carId)!;
  const perf = carPerf({ ...car, damage: 0 });
  return {
    key,
    teamId: t.id,
    carId,
    driverId: driver.id,
    codriverId: codriver?.id ?? null,
    name: driver.name,
    nat: driver.nat,
    team: t.name,
    cls: car.cls,
    archetype: car.archetype,
    livery: car.livery,
    stats: { ...driver.stats! },
    codriver: codriver?.rating ?? 8,
    power: perf.power,
    grip: perf.grip,
    mass: perf.mass,
    fragility: perf.fragility,
    safety: perf.safety,
    setup: { tire: 'soft', suspension: 'medium' },
    physics: false,
    works: t.works,
    player: t.player,
    number: 0,
    total: 0,
    out: null,
    damage: car.damage,
    stageTimes: [],
    hits: 0,
  };
}

/** A stand-in from the market when a rival's driver is hurt. */
function standIn(c: Career, role: 'driver' | 'codriver'): Person | null {
  return c.people.filter((p) => p.role === role && p.teamId === null && isAvailable(p)).sort((a, b) => b.rating - a.rating)[0] ?? null;
}

/** Entry list for this round: the player's crews, every works team, then privateers to fill the field. */
export function startRally(c: Career): RallyState {
  const round = c.calendar[c.round];
  const rng = new Rng(c.seed ^ (c.year * 7919 + c.round * 104729));
  const entrants: RallyEntrant[] = [];
  const log: string[] = [];
  let key = 0;
  const add = (t: Team, crew: Team['crews'][number], mayStandIn: boolean) => {
    let d = personById(c, crew.driver);
    let n = personById(c, crew.codriver);
    if (!d || !isAvailable(d)) {
      const sub = t.player ? personById(c, t.reserve) : mayStandIn ? standIn(c, 'driver') : null;
      if (d && t.player) log.push(sub && isAvailable(sub) ? `${sub.name} takes the seat of the injured ${d.name}.` : `${d.name} is injured and there is no reserve: that car stays home.`);
      d = sub && isAvailable(sub) ? sub : null;
    }
    if (n && !isAvailable(n)) n = mayStandIn ? standIn(c, 'codriver') : null;
    if (!d || !d.stats) return;
    entrants.push(entrantFor(c, t, crew.car, d, n, key++));
  };
  const me = c.teams.find((t) => t.player)!;
  if (round.entered) for (const cr of me.crews) add(me, cr, false);
  for (const t of c.teams.filter((x) => x.works && !x.player)) for (const cr of t.crews) add(t, cr, true);
  // Privateers: the bigger the rally, the more of them turn up.
  const pool = c.teams.filter((x) => !x.works && !x.player);
  const order = pool.map((t) => ({ t, r: rng.next() - (t.cls === 'B' ? 0.2 : 0) })).sort((a, b) => a.r - b.r);
  for (const { t } of order) {
    if (entrants.length >= round.fieldSize) break;
    for (const cr of t.crews) add(t, cr, false);
  }
  // Start order: works cars by driver rating, then Group B privateers, then A and N.
  const seedScore = (e: RallyEntrant) => (e.works ? 300 : 0) + (e.cls === 'B' ? 200 : e.cls === 'A' ? 100 : 0) + e.stats.pace * 2 + e.stats.control;
  entrants.sort((a, b) => seedScore(b) - seedScore(a));
  entrants.forEach((e, i) => {
    e.number = i + 1;
    e.key = i;
  });
  choosePhysics(entrants);
  return { round: c.round, stage: 0, entrants, outcomes: [], serviceDue: true, servicedAt: -1, log };
}

/** The cars worth watching run on the physics: yours, the works cars, the fastest privateers, a few from each class. */
function choosePhysics(es: RallyEntrant[]): void {
  const pick = (e: RallyEntrant) => (e.physics = true);
  es.filter((e) => e.player).forEach(pick);
  const count = () => es.filter((e) => e.physics).length;
  for (const e of es) if (e.works && count() < PHYSICS_CARS - 2) pick(e);
  for (const cls of ['A', 'N'] as CarClass[]) es.filter((e) => e.cls === cls && !e.physics).slice(0, 1).forEach(pick);
  for (const e of es) if (!e.physics && count() < PHYSICS_CARS) pick(e);
}

let cached: { key: string; stage: Stage } | null = null;
/** Stage builds take a few hundred ms: keep the last one. */
export function stageFor(spec: StageSpec): Stage {
  const key = JSON.stringify(spec);
  if (cached?.key !== key) cached = { key, stage: buildStage(spec) };
  return cached.stage;
}

/** Setup an engineer of this rating would pick for a stage (sometimes wrong). */
export function engineerSetup(spec: StageSpec, rating: number, roll: number[]): Setup {
  const st = stageFor(spec);
  return teamSetup(describeStage(st.track.rough, st.track.abrasion), rating / 20, roll[0], roll[1], roll[2]);
}

/** What the best engineer would choose (shown as a hint). */
export function idealSetup(spec: StageSpec): Setup {
  const st = stageFor(spec);
  return bestSetup(describeStage(st.track.rough, st.track.abrasion));
}

/** Rivals pick setups at each service; the player's cars keep what was chosen. */
export function rivalSetups(c: Career, rs: RallyState, spec: StageSpec): void {
  const st = stageFor(spec);
  const ch = describeStage(st.track.rough, st.track.abrasion);
  for (const e of rs.entrants) {
    if (e.player || e.out) continue;
    const t = c.teams.find((x) => x.id === e.teamId)!;
    const eng = personById(c, t.engineer)?.rating ?? 6;
    const h = (k: number) => hash2(e.key, rs.stage * 31 + c.round, c.seed + k);
    e.setup = teamSetup(ch, eng / 20, h(1), h(2), h(3));
  }
}

/** Sim entries for the physics cars still running, in start order. */
export function simEntries(rs: RallyState): Entry[] {
  return rs.entrants
    .filter((e) => e.physics && !e.out)
    .map((e) => ({
      id: e.key,
      number: e.number,
      team: e.team,
      driver: { name: e.name, nat: e.nat, stats: e.stats },
      carClass: e.cls,
      archetype: e.archetype,
      livery: e.livery,
      works: e.works,
      player: e.player,
      fragility: e.fragility * (1 + e.damage),
      setup: e.setup,
      mods: { power: e.power * (1 - 0.15 * e.damage), grip: e.grip, mass: e.mass, damage: e.damage },
      codriver: e.codriver,
    }));
}

export const rallyName = (c: Career) => RALLIES[c.calendar[c.round].def].name;
