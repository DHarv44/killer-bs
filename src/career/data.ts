import type { Archetype } from '../sim/entries';
import type { RallyDef } from './types';

/** Fictional manufacturers. Strengths are multipliers on the shared car model. */
export interface Maker {
  name: string;
  nat: string;
  archetype: Archetype;
  power: number;
  handling: number;
  reliability: number;
  /** Board temperament: how fast they lose patience (works). */
  patience: number;
  livery: { body: number; stripe: number };
  blurb: string;
}

export const MAKERS: Maker[] = [
  { name: 'Valcour', nat: 'FRA', archetype: 'mid-awd', power: 1.0, handling: 1.04, reliability: 0.95, patience: 2, livery: { body: 0xf2efe6, stripe: 0x2a5db0 }, blurb: 'Mid-engine four-wheel drive hatch. The benchmark, and the board knows it.' },
  { name: 'Nordhalm', nat: 'GER', archetype: 'awd-coupe', power: 1.06, handling: 0.96, reliability: 1.0, patience: 3, livery: { body: 0xf2efe6, stripe: 0xc4302b }, blurb: 'Five-cylinder turbo coupe. Brutal power, a heavy nose, endless lag.' },
  { name: 'Ardenza', nat: 'ITA', archetype: 'mid-rwd', power: 0.98, handling: 1.05, reliability: 0.92, patience: 2, livery: { body: 0xc4302b, stripe: 0xf2efe6 }, blurb: 'Light mid-engine rear-drive. Untouchable on tarmac, a handful on gravel.' },
  { name: 'Krafthaus', nat: 'GER', archetype: 'wedge-awd', power: 1.05, handling: 0.95, reliability: 1.02, patience: 3, livery: { body: 0x111418, stripe: 0xf2c230 }, blurb: 'Boxy four-wheel-drive wedge. Big power, big weight, built to last.' },
  { name: 'Bellport', nat: 'GBR', archetype: 'mid-awd', power: 0.97, handling: 1.02, reliability: 0.9, patience: 2, livery: { body: 0x2f6d3a, stripe: 0xf2efe6 }, blurb: 'Compact mid-engine hatch. Clever, quick, fragile.' },
  { name: 'Kaiyo', nat: 'JPN', archetype: 'awd-coupe', power: 1.0, handling: 0.98, reliability: 1.08, patience: 4, livery: { body: 0xf2c230, stripe: 0x1f3f8a }, blurb: 'Turbo coupe from a patient factory. Unspectacular and nearly unbreakable.' },
  { name: 'Solano', nat: 'ESP', archetype: 'rear-rwd', power: 0.95, handling: 1.0, reliability: 1.0, patience: 3, livery: { body: 0xe07a1f, stripe: 0x111418 }, blurb: 'Rear-engine rear-drive. Traction off the line, a pendulum in the corners.' },
  { name: 'Ostmark', nat: 'AUT', archetype: 'rear-rwd', power: 0.9, handling: 0.97, reliability: 1.05, patience: 4, livery: { body: 0x9aa3ad, stripe: 0x1f3f8a }, blurb: 'A cheap, tough rear-engine car. A privateer favorite.' },
];

export const NATS = ['FIN', 'SWE', 'ITA', 'FRA', 'GER', 'POR', 'NOR', 'AUT', 'ESP', 'GBR', 'USA', 'JPN', 'NZL', 'ARG', 'KEN', 'BEL'];
export const NAT_NAMES: Record<string, string> = {
  FIN: 'Finland', SWE: 'Sweden', ITA: 'Italy', FRA: 'France', GER: 'West Germany', POR: 'Portugal', NOR: 'Norway', AUT: 'Austria',
  ESP: 'Spain', GBR: 'Britain', USA: 'United States', JPN: 'Japan', NZL: 'New Zealand', ARG: 'Argentina', KEN: 'Kenya', BEL: 'Belgium',
  GRE: 'Greece', CIV: 'Ivory Coast',
};

export const FIRST = ['Aki', 'Jari', 'Marco', 'Bruno', 'Lars', 'Pekka', 'Henrik', 'Didier', 'Klaus', 'Sven', 'Tomas', 'Rui', 'Jean', 'Erik', 'Paolo', 'Ville', 'Gunnar', 'Andre', 'Miguel', 'Stig', 'Olli', 'Franz', 'Teo', 'Kalle', 'Hannu', 'Michel', 'Bernard', 'Ingvar', 'Walter', 'Luis', 'Carlos', 'Juha', 'Timo', 'Fabrizio', 'Gerard', 'Per', 'Rolf', 'Massimo', 'Yves', 'Hugo'];
export const LAST = ['Rautio', 'Vasko', 'Bellandi', 'Morel', 'Lindqvist', 'Haapala', 'Strand', 'Ferreira', 'Kessler', 'Dahl', 'Novak', 'Coutinho', 'Lafarge', 'Ekholm', 'Rinaldi', 'Salmi', 'Brandt', 'Duval', 'Ortega', 'Nyberg', 'Kivela', 'Hofer', 'Marchetti', 'Aalto', 'Lehto', 'Sundin', 'Pirelli', 'Castell', 'Vidal', 'Oberg', 'Kemppi', 'Arnoux', 'Berger', 'Sola', 'Mattila', 'Ricci', 'Dupont', 'Hagen', 'Lund', 'Varga'];

export const SPONSOR_NAMES = {
  title: ['Gauloise Bleue', 'Rothwell Lights', 'Martell Oil', 'Totalis', 'Olympus Film', 'Castrol Blue', 'Lancaster Tobacco', 'Marbella Rum', 'Nordkap Beer', 'Agip-Ro'],
  minor: ['Halcyon Watches', 'Fennica Insurance', 'Brava Coffee', 'Kestrel Radios', 'Polarstern Ski', 'Velox Jeans', 'Atlas Batteries', 'Ravensburg Pens', 'Sunline Sunglasses', 'Dorado Sardines'],
  supplier: ['Michelson Tyres', 'Pirelto Tyres', 'Bosca Spark Plugs', 'Ferodex Brakes', 'Bilsen Dampers', 'Recarlo Seats', 'Champion Lights', 'Elfin Fuel'],
};

/**
 * Fictional rallies, each modeled on a kind of event from the real 1985
 * season: entries and stage counts are that season's real numbers for the
 * event it echoes.
 */
export const RALLIES: RallyDef[] = [
  { id: 0, name: 'Rallye des Neiges', nat: 'FRA', month: 1, surfaces: ['tarmac', 'snow', 'tarmac'], rough: 0.3, abrasion: 0.8, jumps: 0.3, width: 0.2, crowd: 0.9, entries: 117, realStages: 35, freight: 1, prestige: 1.3, blurb: 'Mountain tarmac with snow and ice on the cols. Tire choice is a lottery.' },
  { id: 1, name: 'Nordic Snow Rally', nat: 'SWE', month: 2, surfaces: ['snow'], rough: 0.6, abrasion: 0.6, jumps: 1, width: 0.4, crowd: 0.6, entries: 115, realStages: 30, freight: 1, prestige: 1.1, blurb: 'Snowbanks, frozen forest roads, and speed you would not believe.' },
  { id: 2, name: 'Rally das Serras', nat: 'POR', month: 3, surfaces: ['gravel', 'tarmac'], rough: 0.9, abrasion: 1, jumps: 1, width: -0.2, crowd: 1, entries: 94, realStages: 44, freight: 1, prestige: 1.1, blurb: 'Hill roads packed with fans standing in the road. The craziest crowds of the year.' },
  { id: 3, name: 'Savanna Rally', nat: 'KEN', month: 4, surfaces: ['gravel'], rough: 1.6, abrasion: 1.4, jumps: 0.6, width: 0.6, crowd: 0.3, entries: 71, realStages: 25, freight: 2, prestige: 1.2, blurb: 'Endless rough roads. Survival first: a money pit for the service crews.' },
  { id: 4, name: "Tour de l'Île", nat: 'FRA', month: 5, surfaces: ['tarmac'], rough: 0.2, abrasion: 1.1, jumps: 0.2, width: 0.1, crowd: 0.8, entries: 139, realStages: 30, freight: 1.1, prestige: 1.2, blurb: 'Ten thousand corners of mountain tarmac. Rear-drive country.' },
  { id: 5, name: 'Aegean Stone Rally', nat: 'GRE', month: 6, surfaces: ['gravel'], rough: 1.4, abrasion: 1.6, jumps: 0.6, width: -0.1, crowd: 0.7, entries: 110, realStages: 40, freight: 1.2, prestige: 1.1, blurb: 'Sharp rocks, dust and heat. Breaks cars and eats tires.' },
  { id: 6, name: 'Southern Highlands Rally', nat: 'NZL', month: 7, surfaces: ['gravel'], rough: 0.7, abrasion: 0.8, jumps: 1, width: 0.2, crowd: 0.4, entries: 67, realStages: 38, freight: 2, prestige: 0.9, blurb: 'Flowing gravel on the other side of the world.' },
  { id: 7, name: 'Rally de la Pampa', nat: 'ARG', month: 8, surfaces: ['gravel'], rough: 1.1, abrasion: 1.2, jumps: 0.8, width: 0.3, crowd: 0.7, entries: 138, realStages: 32, freight: 1.8, prestige: 1, blurb: 'Fast, rough and remote. Big fields of local heroes.' },
  { id: 8, name: 'Lakeland Rally', nat: 'FIN', month: 8, surfaces: ['gravel'], rough: 0.6, abrasion: 0.7, jumps: 2, width: 0.3, crowd: 0.9, entries: 176, realStages: 50, freight: 1, prestige: 1.3, blurb: 'Crests, jumps and blind landings at absurd speed. The fastest rally on earth.' },
  { id: 9, name: 'Rally della Riviera', nat: 'ITA', month: 10, surfaces: ['tarmac', 'gravel'], rough: 0.7, abrasion: 1, jumps: 0.6, width: 0, crowd: 0.8, entries: 98, realStages: 45, freight: 1, prestige: 1.1, blurb: 'Tarmac by day, gravel by night. A setup headache.' },
  { id: 10, name: 'Coastal Marathon', nat: 'CIV', month: 10, surfaces: ['gravel'], rough: 1.5, abrasion: 1.3, jumps: 0.4, width: 0.5, crowd: 0.3, entries: 50, realStages: 25, freight: 2.2, prestige: 0.8, blurb: 'A brutal endurance event. Finishing is winning.' },
  { id: 11, name: 'Forest Kingdom Rally', nat: 'GBR', month: 11, surfaces: ['gravel'], rough: 1.0, abrasion: 0.9, jumps: 1.2, width: -0.1, crowd: 0.8, entries: 155, realStages: 60, freight: 1, prestige: 1.2, blurb: 'Muddy forest stages in the cold and dark. The longest rally of the year.' },
];

/** Which rallies make each season length (spread across the year and the surfaces). */
export const PRESET_ROUNDS: Record<number, number[]> = {
  3: [0, 5, 8],
  4: [0, 4, 8, 11],
  5: [1, 4, 5, 8, 11],
  6: [0, 2, 4, 5, 8, 11],
  7: [0, 1, 2, 4, 5, 8, 11],
  8: [0, 1, 2, 3, 4, 5, 8, 11],
  9: [0, 1, 2, 3, 4, 5, 8, 9, 11],
  10: [0, 1, 2, 3, 4, 5, 7, 8, 9, 11],
  11: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11],
  12: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

export const PRESETS = {
  arcade: { rallies: 4, stages: 3, field: 0.18, rivals: 4, label: 'Arcade', blurb: '4 rallies of 3 stages. About 20 minutes of watching a season.' },
  short: { rallies: 6, stages: 6, field: 0.3, rivals: 5, label: 'Short', blurb: '6 rallies of 6 stages. About an hour a season.' },
  standard: { rallies: 8, stages: 10, field: 0.5, rivals: 6, label: 'Standard', blurb: '8 rallies of 10 stages. About 3 hours a season.' },
  realistic: { rallies: 12, stages: 0, field: 1, rivals: 8, label: 'Realistic', blurb: 'The real 1985 calendar: 12 rallies, 25–60 stages, full-size fields.' },
  custom: { rallies: 6, stages: 6, field: 0.35, rivals: 5, label: 'Custom', blurb: 'Pick the number of rallies and stages yourself.' },
} as const;

export const DIFFICULTIES = {
  garage: { label: 'Garage', money: 150, crew: 3, blurb: 'No sponsors, a used Group N car, a small crew. Earn your way up to Group B.' },
  privateer: { label: 'Privateer', money: 520, crew: 6, blurb: 'One small sponsor and a customer Group B car. You cannot afford every round.' },
  works: { label: 'Works', money: 0, crew: 12, blurb: 'A factory budget and a new car, and a board that expects results.' },
  takeover: { label: 'Takeover', money: 2000, crew: 6, blurb: 'Buy a team that already races: its cars, drivers, staff and contracts. You pay what it is worth.' },
} as const;
