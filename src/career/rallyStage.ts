import { clamp } from '../core/math';
import { Rng } from '../core/rng';
import type { StageRun } from '../sim/runStage';
import { platformGrip, tireGrip } from '../sim/setup';
import { carOf } from './create';
import { repairCost, wearStage, CLASS_COST } from './carPerf';
import { personById } from './people';
import { stageFor } from './rallyField';
import type { Career, Person, RallyEntrant, RallyState, StageOutcome } from './types';

const OFF_PENALTY = 15;

/** Effective pace used by the time model (and for the start order). */
export function paceIndex(e: RallyEntrant, surface: 'gravel' | 'tarmac' | 'snow'): number {
  const s = e.stats;
  return 0.42 * s.pace + 0.2 * s.control + 0.13 * s.consistency + 0.05 * s.nerve + 0.2 * s[surface];
}

/** How much slower than a baseline car this entrant should be (multiplier on time). */
function slowness(e: RallyEntrant, surface: 'gravel' | 'tarmac' | 'snow', km: number, abrasion: number, rough: number): number {
  const pace = 1 + 0.011 * (16 - paceIndex(e, surface));
  const car = 1 - 0.3 * (e.power * (1 - 0.15 * e.damage) - 1) - 0.5 * (e.grip - 1) + e.mass / 6000;
  const tires = 1 / (tireGrip(e.setup.tire, km / 2, abrasion) * platformGrip(e.setup.suspension, rough));
  return pace * car * Math.pow(tires, 0.5);
}

const gauss = (rng: Rng) => (rng.next() + rng.next() + rng.next() - 1.5) / 0.5;

/**
 * Fold one stage into the rally: physics runs as recorded, everyone else from
 * a time model calibrated on those runs (seconds per km for each class, from
 * this very stage). Then damage, wear, retirements, injuries and incidents.
 */
export function resolveStage(c: Career, rs: RallyState, runs: StageRun[]): StageOutcome {
  const round = c.calendar[rs.round];
  const spec = round.stages[rs.stage];
  const stage = stageFor(spec);
  const km = (stage.finishS - stage.startS) / 1000;
  const rough = stage.track.rough.reduce((a, b) => a + b, 0) / stage.track.n;
  const rng = new Rng(c.seed ^ (rs.round * 7001 + rs.stage * 131 + c.year));
  const out: StageOutcome = { index: rs.stage, cancelled: false, times: {}, events: [] };
  const byKey = new Map(runs.map((r) => [r.entryId, r]));
  const running = rs.entrants.filter((e) => !e.out);

  // Calibrate: clean physics finishers give the class baseline (s/km at slowness 1).
  const base: Record<string, number[]> = { B: [], A: [], N: [] };
  for (const e of running) {
    const r = byKey.get(e.key);
    if (!r || r.time === null || r.events.some((x) => x.type === 'off')) continue;
    base[e.cls].push(r.time / km / slowness(e, spec.surface, km, stage.track.abrasion, rough));
  }
  const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
  const b = med(base.B) ?? (med(base.A) ?? med(base.N) ?? 52) / 1.03;
  const ref = { B: b, A: med(base.A) ?? b * 1.04, N: med(base.N) ?? b * 1.08 };

  for (const e of running) {
    const r = byKey.get(e.key);
    let time: number | null;
    let crashImpact = 0;
    if (r) {
      time = r.time;
      e.damage = clamp(e.damage + r.damage, 0, 1);
      e.hits += r.incidents.filter((i) => i.tier !== 'close').length;
      const last = r.events.at(-1)!;
      if (last.type === 'crash') crashImpact = r.peakImpact;
      if (time === null) e.out = last.type === 'crash' ? 'Crashed' : last.type === 'mechanical' ? 'Mechanical failure' : 'Out of time';
      for (const inc of r.incidents) incident(c, out, e, inc.tier);
      const offs = r.events.filter((x) => x.type === 'off').length;
      if (offs && e.player) out.events.push(`${e.name} went off ${offs > 1 ? `${offs} times` : 'the road'} and lost ${offs * OFF_PENALTY} s.`);
    } else {
      // The time model, with the same kinds of trouble the physics cars get.
      const s = e.stats;
      const crashP = 0.004 + 0.0011 * s.nerve * (1.3 - s.control / 25);
      const offP = 0.02 + 0.003 * (s.nerve - s.consistency / 2);
      const u = rng.next();
      if (u < e.fragility * (1 + e.damage)) {
        time = null;
        e.out = 'Mechanical failure';
      } else if (u < e.fragility * (1 + e.damage) + crashP) {
        time = null;
        e.out = 'Crashed';
        crashImpact = rng.range(15000, 45000);
      } else {
        const noise = 1 + gauss(rng) * (0.005 + (20 - s.consistency) * 0.0009);
        time = ref[e.cls] * km * slowness(e, spec.surface, km, stage.track.abrasion, rough) * noise;
        if (rng.next() < offP) time += OFF_PENALTY;
        e.damage = clamp(e.damage + rng.range(0, 0.05), 0, 1);
      }
    }
    if (e.damage >= 1 && time !== null) {
      time = null;
      e.out = 'Too badly damaged to continue';
    }
    out.times[e.key] = time;
    e.stageTimes[rs.stage] = time;
    if (time !== null) e.total += time;
    if (crashImpact) injuries(c, out, e, crashImpact, rng);
    if (e.out && e.player) out.events.push(`${e.name} is out: ${e.out.toLowerCase()}.`);
    const car = carOf(c, e.carId);
    if (car && e.player) wearStage(car, rough, km);
  }
  if (out.cancelled) {
    // Red flag: the stage does not count; everyone gets nothing added.
    for (const e of running) if (out.times[e.key] != null) e.total -= out.times[e.key]!;
    out.events.unshift('Red flag: the stage was stopped after a car went into the crowd. Times do not count.');
  }
  // Tires and parts used on the stage.
  const mine = running.filter((e) => e.player && out.times[e.key] !== undefined);
  c.money -= Math.round(mine.reduce((a, e) => a + 1.5 * CLASS_COST[e.cls], 0));
  rs.outcomes.push(out);
  rs.stage++;
  rs.serviceDue = round.services.includes(out.index);
  return out;
}

function incident(c: Career, out: StageOutcome, e: RallyEntrant, tier: 'close' | 'minor' | 'massive'): void {
  c.pressure = clamp(c.pressure + (tier === 'close' ? 0.3 : tier === 'minor' ? 4 : 20), 0, 100);
  if (tier === 'close') return;
  if (tier === 'massive') {
    out.cancelled = true;
    out.events.push(`${e.name} went into the crowd. Several spectators were hurt.`);
  } else out.events.push(`${e.name} struck a spectator, who got up again. The car carried on.`);
  if (e.player) {
    c.news.unshift({ year: c.year, round: c.round, text: `${e.name} hit a spectator${tier === 'massive' ? ' in a crowd' : ''}.`, tone: 'bad' });
    const d = personById(c, e.driverId);
    if (d) d.morale = clamp(d.morale - (tier === 'massive' ? 0.35 : 0.1), 0, 1);
  }
}

/** A crash can hurt the crew: most injuries heal; some end careers; very rarely, worse. */
function injuries(c: Career, out: StageOutcome, e: RallyEntrant, impact: number, rng: Rng): void {
  const roll = (p: Person | null, scale: number) => {
    if (!p) return;
    const chance = clamp((impact - 14000) / 35000, 0.05, 0.85) * (1 - 0.06 * e.safety) * scale;
    if (rng.next() > chance) return;
    const u = rng.next();
    const role = p.role === 'driver' ? '' : 'co-driver ';
    if (u < 0.62) {
      p.status = 'injured';
      p.out = rng.int(1, 2);
      if (e.player) out.events.push(`${role}${p.name} is injured and will miss ${p.out} rall${p.out === 1 ? 'y' : 'ies'}.`);
    } else if (u < 0.9) {
      p.status = 'injured';
      p.out = rng.int(3, 6);
      out.events.push(`${role}${p.name} is seriously injured: out for ${p.out} rallies.`);
    } else if (u < 0.985) {
      p.status = 'retired';
      p.teamId = null;
      out.events.push(`${role}${p.name}'s injuries end the career.`);
    } else {
      p.status = 'dead';
      p.teamId = null;
      c.pressure = clamp(c.pressure + 15, 0, 100);
      out.events.push(`${role}${p.name} was killed in the crash.`);
    }
  };
  roll(personById(c, e.driverId), 1);
  roll(personById(c, e.codriverId), 0.85);
}

/**
 * Service: the chief mechanic's crew repairs what they can in the time
 * allowed. The player pays for parts; a better mechanic and a bigger crew fix more.
 */
export function service(c: Career, rs: RallyState): string[] {
  const notes: string[] = [];
  for (const e of rs.entrants) {
    if (e.out || e.damage <= 0) continue;
    const t = c.teams.find((x) => x.id === e.teamId)!;
    const mech = personById(c, t.mechanic)?.rating ?? 5;
    const share = clamp(0.25 + t.crew * 0.03 + (mech / 20) * 0.35, 0.2, 0.95);
    const fixed = e.damage * share;
    if (e.player) {
      const car = carOf(c, e.carId)!;
      const cost = repairCost({ ...car, damage: fixed });
      c.money -= cost;
      notes.push(`${e.name}'s car: ${Math.round(fixed * 100)}% of the damage repaired ($${cost}k).`);
    }
    e.damage -= fixed;
  }
  rs.servicedAt = rs.stage;
  return notes;
}
