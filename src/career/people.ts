import { clamp } from '../core/math';
import type { Rng } from '../core/rng';
import type { DriverStats } from '../sim/entries';
import { FIRST, LAST, NATS } from './data';
import type { Career, Person, Role } from './types';

export const ROLE_LABEL: Record<Role, string> = {
  driver: 'Driver',
  codriver: 'Co-driver',
  engineer: 'Chief engineer',
  mechanic: 'Chief mechanic',
  aide: "Team manager's aide",
};

export const ROLE_BLURB: Record<Role, string> = {
  driver: 'Pace, car control, consistency, nerve and surface skills drive the car on the real physics.',
  codriver: 'Note quality: fewer missed braking points and misjudged crests. Also recce.',
  engineer: 'Setup choices for each stage, and the speed and cost of car development.',
  mechanic: 'Repairs in the service time limit, rebuild quality, and failures from bad work.',
  aide: 'Sponsor offers and terms, spying, protecting you from spies, finding talent.',
};

/** Salary ($k per season) a rating commands. Stars cost a lot more than good. */
export function salaryFor(role: Role, rating: number, fame = 0): number {
  const base = role === 'driver' ? 5 + 0.45 * rating * rating : role === 'codriver' ? 3 + 0.13 * rating * rating : 3 + 0.2 * rating * rating;
  return Math.round(base * (1 + fame / 250));
}

/** A driver's overall rating from their stats. */
export function driverRating(s: DriverStats): number {
  return Math.round((s.pace * 3 + s.control * 2 + s.consistency * 2 + s.nerve + (s.gravel + s.tarmac + s.snow) / 3) / 9);
}

const st = (rng: Rng, mid: number, spread: number) => Math.round(clamp(mid + rng.range(-spread, spread), 1, 20));

export function makeStats(rng: Rng, level: number): DriverStats {
  return {
    pace: st(rng, level, 2),
    control: st(rng, level, 2.5),
    consistency: st(rng, level - 1, 3),
    nerve: st(rng, level, 4),
    gravel: st(rng, level, 3.5),
    tarmac: st(rng, level - 1, 4),
    snow: st(rng, level - 2, 4.5),
  };
}

export function makePerson(c: Career, rng: Rng, role: Role, level: number, nat?: string): Person {
  const stats = role === 'driver' ? makeStats(rng, level) : undefined;
  const rating = stats ? driverRating(stats) : st(rng, level, 2);
  const age = role === 'driver' ? rng.int(21, 38) : rng.int(24, 55);
  const fame = clamp(Math.round((rating - 8) * 7 + rng.range(-10, 15)), 0, 100);
  // No two people with the same name: the timing screens would be ambiguous.
  let name = `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
  for (let k = 0; k < 30 && c.people.some((p) => p.name === name); k++) name = `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
  return {
    id: c.nextId++,
    name,
    nat: nat ?? rng.pick(NATS),
    age,
    role,
    rating,
    stats,
    fame,
    salary: salaryFor(role, rating, fame),
    contract: rng.int(1, 3),
    teamId: null,
    status: 'ok',
    out: 0,
    morale: 0.7,
    wins: 0,
    podiums: 0,
    starts: 0,
  };
}

/** A year older: drivers improve into their late twenties, hold, then fade. */
export function ageOneYear(p: Person, rng: Rng): void {
  p.age++;
  if (p.role !== 'driver' || !p.stats) {
    if (p.age < 40 && rng.next() < 0.3) p.rating = Math.min(20, p.rating + 1);
    if (p.age > 58 && rng.next() < 0.3) p.rating = Math.max(1, p.rating - 1);
    return;
  }
  const s = p.stats;
  const grow = p.age < 27 ? 1 : p.age < 33 ? 0.3 : p.age < 37 ? -0.3 : -1;
  for (const k of Object.keys(s) as (keyof DriverStats)[]) {
    if (rng.next() < Math.abs(grow) * 0.6) s[k] = clamp(s[k] + Math.sign(grow), 1, 20);
  }
  p.rating = driverRating(s);
}

export const isAvailable = (p: Person) => p.status === 'ok' && p.out === 0;
export const personById = (c: Career, id: number | null) => (id === null ? null : (c.people.find((p) => p.id === id) ?? null));
export const shortName = (name: string) => {
  const parts = name.split(' ');
  return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : name;
};
