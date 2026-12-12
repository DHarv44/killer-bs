import type { Archetype, CarClass, DriverStats } from '../sim/entries';
import type { Setup } from '../sim/setup';
import type { StageSpec, StageSurface } from '../stage/spec';

export type Difficulty = 'garage' | 'privateer' | 'works' | 'takeover';
export type SeasonPreset = 'arcade' | 'short' | 'standard' | 'realistic' | 'custom';
export type Role = 'driver' | 'codriver' | 'engineer' | 'mechanic' | 'aide';
export const PARTS = ['engine', 'drivetrain', 'suspension', 'chassis', 'reliability', 'safety'] as const;
export type Part = (typeof PARTS)[number];

export interface CareerSettings {
  team: string;
  country: string;
  colors: { body: number; stripe: number };
  difficulty: Difficulty;
  startYear: number; // 1982–1986; the career ends after 1986
  preset: SeasonPreset;
  rallies: number; // per season
  stages: number; // per rally (realistic: each rally's own number)
  cars: number; // 1–3
  reserve: boolean;
}

export type PersonStatus = 'ok' | 'injured' | 'retired' | 'dead';

/** Anyone on a team or in the market. Ratings are 1–20. */
export interface Person {
  id: number;
  name: string;
  nat: string;
  age: number;
  role: Role;
  rating: number;
  /** Driver only. */
  stats?: DriverStats;
  fame: number; // 0–100: sponsor value
  salary: number; // $k per season
  contract: number; // seasons left
  teamId: number | null;
  status: PersonStatus;
  /** Rallies left to sit out while injured. */
  out: number;
  morale: number; // 0..1
  /** One-line career record, e.g. "2 wins, 7 podiums". */
  wins: number;
  podiums: number;
  starts: number;
}

export interface Car {
  id: number;
  teamId: number;
  maker: string;
  archetype: Archetype;
  cls: CarClass;
  /** Model year (homologation year): newer designs are faster. */
  year: number;
  /** Development level per part, 0..10. */
  dev: Record<Part, number>;
  /** Highest level the homologation papers allow. */
  cap: number;
  /** Condition per part, 1 = fresh, 0 = worn out. */
  wear: Record<Part, number>;
  damage: number; // 0..1
  /** Car number this season (for the timing screens). */
  livery: { body: number; stripe: number };
}

export interface Team {
  id: number;
  name: string;
  nat: string;
  player: boolean;
  works: boolean;
  maker: string;
  cls: CarClass;
  livery: { body: number; stripe: number };
  /** Car slots: driver and co-driver per car. */
  crews: { car: number; driver: number | null; codriver: number | null }[];
  engineer: number | null;
  mechanic: number | null;
  aide: number | null;
  /** Mechanics on the payroll (service speed). */
  crew: number;
  reserve: number | null;
  /** Rival AI: quality of the whole operation, 0..1. */
  strength: number;
}

export interface Sponsor {
  id: number;
  name: string;
  tier: 'title' | 'minor' | 'supplier';
  pay: number; // $k per season
  bonus: number; // $k per podium
  target: SponsorTarget;
  /** Supplier deals pay in kind: cheaper repairs and rebuilds. */
  partsDiscount: number;
  seasons: number;
}

export type SponsorTarget =
  | { kind: 'points'; value: number } // championship points this season
  | { kind: 'podiums'; value: number }
  | { kind: 'finishes'; value: number } // rallies with a car at the finish
  | { kind: 'clean'; value: number }; // max spectator hits

export interface RallyDef {
  id: number;
  name: string;
  nat: string;
  month: number;
  /** Surfaces of its stages, cycled. */
  surfaces: StageSurface[];
  rough: number;
  abrasion: number;
  jumps: number;
  width: number;
  crowd: number;
  /** Real 1985 entry count for a rally of this kind. */
  entries: number;
  /** Real number of special stages for a rally of this kind. */
  realStages: number;
  /** Cost multiplier for freight (long-haul events). */
  freight: number;
  prestige: number;
  blurb: string;
}

/** One rally on this season's calendar. */
export interface Round {
  def: number; // index into RALLIES
  stages: StageSpec[];
  /** Service after these stage indices (0-based, inclusive). */
  services: number[];
  fieldSize: number;
  entered: boolean;
  done: boolean;
  winner?: string;
  myBest?: string;
}

export interface RallyEntrant {
  key: number; // unique within the rally (sim entry id)
  teamId: number;
  carId: number | null; // null for a background car
  driverId: number | null;
  codriverId: number | null;
  /** For background cars without a Person record. */
  name: string;
  nat: string;
  team: string;
  cls: CarClass;
  archetype: Archetype;
  livery: { body: number; stripe: number };
  stats: DriverStats;
  codriver: number;
  power: number;
  grip: number;
  mass: number;
  fragility: number;
  safety: number;
  setup: Setup;
  physics: boolean;
  works: boolean;
  player: boolean;
  number: number;
  /** Totals. */
  total: number;
  out: string | null; // retirement reason
  damage: number;
  stageTimes: (number | null)[];
  hits: number;
}

export interface StageOutcome {
  index: number;
  cancelled: boolean;
  /** key → time (null = retired on this stage). */
  times: Record<number, number | null>;
  events: string[];
}

export interface RallyState {
  round: number;
  stage: number; // next stage to run
  entrants: RallyEntrant[];
  outcomes: StageOutcome[];
  /** Service due before the next stage. */
  serviceDue: boolean;
  /** Stage index whose service has been done (repairs happen once). */
  servicedAt: number;
  log: string[];
}

export interface StandingRow {
  id: number; // person id (drivers) or team id
  name: string;
  team: string;
  points: number;
  wins: number;
  cls?: CarClass;
}

export interface NewsItem {
  year: number;
  round: number;
  text: string;
  tone: 'good' | 'bad' | 'info';
}

export interface Project {
  carId: number;
  part: Part;
  cost: number;
  ready: number; // rallies until done
}

export interface Career {
  version: 1;
  seed: number;
  settings: CareerSettings;
  year: number;
  round: number; // next round index this season
  money: number; // $k
  people: Person[];
  teams: Team[];
  cars: Car[];
  calendar: Round[];
  sponsors: Sponsor[];
  offers: Sponsor[];
  projects: Project[];
  /** Board (works): budget per season and the result it expects. */
  board: { budget: number; target: number; patience: number } | null;
  points: { drivers: Record<number, number>; teams: Record<number, number>; classes: Record<string, Record<number, number>> };
  wins: Record<number, number>;
  /** Spectator-safety pressure on the governing body, 0–100. */
  pressure: number;
  news: NewsItem[];
  /** Bonuses from espionage for the next rally / next project. */
  intel: { setupEdge: number; blueprints: Part[] };
  evoUsed: boolean;
  rally: RallyState | null;
  history: { year: number; driverPos: number; teamPos: number; money: number }[];
  over: null | 'fired' | 'broke' | 'era';
  nextId: number;
}
