import { Rng } from '../core/rng';
import { DEFAULT_SETUP, type Setup } from './setup';

/** Car classes in a Group B-era field: B (the monsters), A and N (production-based). */
export type CarClass = 'B' | 'A' | 'N';
export type Archetype = 'awd-coupe' | 'mid-rwd' | 'mid-awd' | 'rear-rwd' | 'wedge-awd';
export const ARCHETYPES: Archetype[] = ['awd-coupe', 'mid-rwd', 'mid-awd', 'rear-rwd', 'wedge-awd'];

/** 1–20 ratings. */
export interface DriverStats {
  pace: number;
  control: number;
  consistency: number;
  nerve: number;
  gravel: number;
  tarmac: number;
  snow: number;
}

export interface Driver {
  name: string;
  nat: string;
  stats: DriverStats;
}

export interface Entry {
  id: number;
  number: number;
  team: string;
  driver: Driver;
  carClass: CarClass;
  archetype: Archetype;
  livery: { body: number; stripe: number };
  works: boolean;
  player: boolean;
  /** Chance per stage of a mechanical retirement (0..1). */
  fragility: number;
  setup: Setup;
  /** Car development and condition, from the career (1 = baseline). */
  mods?: CarMods;
  /** Co-driver note quality 1–20 (missing = 14). */
  codriver?: number;
}

export interface CarMods {
  power: number; // torque multiplier
  grip: number; // tire grip multiplier
  mass: number; // kg added (negative = lighter)
  /** Damage carried into the stage, 0..1. */
  damage: number;
}

const FIRST = ['Aki', 'Jari', 'Marco', 'Bruno', 'Lars', 'Pekka', 'Henrik', 'Didier', 'Klaus', 'Sven', 'Tomas', 'Rui', 'Jean', 'Erik', 'Paolo', 'Ville', 'Gunnar', 'Andre', 'Miguel', 'Stig', 'Olli', 'Franz', 'Teo', 'Kalle'];
const LAST = ['Rautio', 'Vasko', 'Bellandi', 'Morel', 'Lindqvist', 'Haapala', 'Strand', 'Ferreira', 'Kessler', 'Dahl', 'Novak', 'Coutinho', 'Lafarge', 'Ekholm', 'Rinaldi', 'Salmi', 'Brandt', 'Duval', 'Ortega', 'Nyberg', 'Kivela', 'Hofer', 'Marchetti', 'Aalto'];
const NATS = ['FIN', 'SWE', 'ITA', 'FRA', 'GER', 'POR', 'NOR', 'AUT', 'ESP', 'GBR'];
const TEAM_A = ['Valcour', 'Nordhalm', 'Ardenza', 'Krafthaus', 'Solano', 'Torvik', 'Bellport', 'Ostmark', 'Rivola', 'Halden'];
const TEAM_B = ['Rally Team', 'Sport', 'Racing', 'Motorsport', 'Competition', 'Works'];
const COLORS: [number, number][] = [
  [0xf2efe6, 0xc4302b],
  [0x1f3f8a, 0xf2c230],
  [0xc4302b, 0xf2efe6],
  [0x111418, 0xf2c230],
  [0x2f6d3a, 0xf2efe6],
  [0xf2c230, 0x1f3f8a],
  [0x6a2c7a, 0xf2efe6],
  [0xe07a1f, 0x111418],
  [0x9aa3ad, 0x1f3f8a],
  [0x7d1f2a, 0xe8c8a0],
];

const stat = (rng: Rng, lo: number, hi: number) => Math.round(rng.range(lo, hi));

function driver(rng: Rng, lo: number, hi: number): Driver {
  return {
    name: `${rng.pick(FIRST)} ${rng.pick(LAST)}`,
    nat: rng.pick(NATS),
    stats: {
      pace: stat(rng, lo, hi),
      control: stat(rng, lo, hi),
      consistency: stat(rng, lo - 2, hi),
      nerve: stat(rng, lo - 3, hi),
      gravel: stat(rng, lo - 3, hi),
      tarmac: stat(rng, lo - 3, hi),
      snow: stat(rng, lo - 4, hi),
    },
  };
}

/**
 * A field shaped like a real mid-1980s world championship round: a handful of
 * works Group B cars, some privateer Group B, and a tail of Group A and N.
 * Shares are estimates until checked against real entry lists.
 */
export function generateField(seed: number, size: number, playerName = 'Your team'): Entry[] {
  const rng = new Rng(seed ^ 0xf1e1d);
  const out: Entry[] = [];
  const add = (e: Omit<Entry, 'id' | 'number' | 'setup'>) => out.push({ ...e, id: out.length, number: out.length + 1, setup: { ...DEFAULT_SETUP } });
  const teamNames = [...TEAM_A];
  const worksTeams = Math.max(2, Math.round(size * 0.12));
  const privB = Math.round(size * 0.18);
  const classA = Math.round(size * 0.35);

  // Player: two works cars, solid but not top drivers.
  for (let k = 0; k < 2; k++)
    add({ team: playerName, driver: driver(rng, 12, 17), carClass: 'B', archetype: 'awd-coupe', livery: { body: 0xf2efe6, stripe: 0x2a6fd6 }, works: true, player: true, fragility: 0.012 });

  for (let t = 0; t < worksTeams; t++) {
    const name = `${teamNames.splice(rng.int(0, teamNames.length - 1), 1)[0]} ${rng.pick(TEAM_B)}`;
    const arch = ARCHETYPES[(t + 1) % ARCHETYPES.length];
    const livery = COLORS[t % COLORS.length];
    for (let k = 0; k < 2; k++)
      add({ team: name, driver: driver(rng, 13 - k, 20 - k), carClass: 'B', archetype: arch, livery: { body: livery[0], stripe: livery[1] }, works: true, player: false, fragility: 0.012 });
  }
  while (out.length < size) {
    const i = out.length;
    const isB = i < 2 + worksTeams * 2 + privB;
    const isA = !isB && i < 2 + worksTeams * 2 + privB + classA;
    const cls: CarClass = isB ? 'B' : isA ? 'A' : 'N';
    const [lo, hi] = cls === 'B' ? [9, 15] : cls === 'A' ? [7, 14] : [5, 12];
    const c = COLORS[rng.int(0, COLORS.length - 1)];
    add({
      team: `${rng.pick(LAST)} ${cls === 'N' ? 'Club' : 'Privateer'}`,
      driver: driver(rng, lo, hi),
      carClass: cls,
      archetype: cls === 'B' ? rng.pick(ARCHETYPES) : rng.pick(['awd-coupe', 'rear-rwd'] as Archetype[]),
      livery: { body: c[0], stripe: c[1] },
      works: false,
      player: false,
      fragility: cls === 'B' ? 0.025 : 0.018,
    });
  }
  // Seeded running order: works cars by driver pace, then everyone else.
  const seedScore = (e: Entry) => (e.works ? 100 : e.carClass === 'B' ? 50 : e.carClass === 'A' ? 25 : 0) + e.driver.stats.pace;
  out.sort((a, b) => seedScore(b) - seedScore(a));
  out.forEach((e, i) => (e.number = i + 1));
  return out;
}
