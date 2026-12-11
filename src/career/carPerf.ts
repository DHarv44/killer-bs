import { clamp } from '../core/math';
import type { CarClass } from '../sim/entries';
import { MAKERS, type Maker } from './data';
import { PARTS, type Car, type Part } from './types';

export const PART_LABEL: Record<Part, string> = {
  engine: 'Engine & turbo',
  drivetrain: 'Drivetrain',
  suspension: 'Suspension',
  chassis: 'Chassis weight',
  reliability: 'Reliability',
  safety: 'Safety cell',
};

export const PART_BLURB: Record<Part, string> = {
  engine: '+3.5% power a level. Wears fastest.',
  drivetrain: 'Diffs and gearbox: more drive put down, a little more grip.',
  suspension: 'Travel and damping: grip on broken roads.',
  chassis: 'Lightening: 8 kg a level.',
  reliability: 'Fewer mechanical retirements.',
  safety: 'Cage and seats: lighter injuries in a crash. Adds weight.',
};

export const makerOf = (name: string): Maker => MAKERS.find((m) => m.name === name) ?? MAKERS[0];

/** How a design year's car compares: Group B grew from about 350 hp to well over 500. */
export function yearPower(cls: CarClass, year: number): number {
  return cls === 'B' ? 0.86 + 0.05 * (year - 1982) : 0.97 + 0.01 * (year - 1982);
}

const BASE_FRAGILITY: Record<CarClass, number> = { B: 0.02, A: 0.014, N: 0.01 };

export interface CarPerf {
  power: number;
  grip: number;
  mass: number;
  fragility: number; // chance per stage of a mechanical retirement
  safety: number;
}

const avgWear = (c: Car) => PARTS.reduce((a, p) => a + c.wear[p], 0) / PARTS.length;

export function carPerf(c: Car): CarPerf {
  const m = makerOf(c.maker);
  const d = c.dev;
  return {
    power: yearPower(c.cls, c.year) * m.power * (1 + 0.035 * d.engine + 0.012 * d.drivetrain) * (0.9 + 0.1 * c.wear.engine) * (1 - 0.15 * c.damage),
    grip: m.handling * (1 + 0.008 * d.suspension + 0.004 * d.drivetrain) * (0.97 + 0.03 * c.wear.suspension),
    mass: -8 * d.chassis + 3 * d.safety,
    fragility: clamp((BASE_FRAGILITY[c.cls] / m.reliability) * (1 - 0.07 * d.reliability) * (1 + 2.5 * (1 - avgWear(c))) + 0.06 * c.damage, 0.002, 0.5),
    safety: d.safety,
  };
}

/** A one-number car rating for menus, 0–100. */
export function carScore(c: Car): number {
  const p = carPerf(c);
  const cls = c.cls === 'B' ? 1 : c.cls === 'A' ? 0.62 : 0.5;
  return Math.round(clamp((p.power * cls * 60 + p.grip * 25 - p.fragility * 300 + 10) * (1 - 0.2 * c.damage), 0, 100));
}

/** Wear from one stage. Rough roads punish suspension and drivetrain. */
export function wearStage(c: Car, rough: number, km: number): void {
  const k = km / 3;
  c.wear.engine = Math.max(0, c.wear.engine - 0.012 * k);
  c.wear.drivetrain = Math.max(0, c.wear.drivetrain - 0.01 * k * (0.6 + rough * 0.5));
  c.wear.suspension = Math.max(0, c.wear.suspension - 0.014 * k * (0.4 + rough));
  c.wear.chassis = Math.max(0, c.wear.chassis - 0.005 * k * (0.5 + rough));
  c.wear.reliability = Math.max(0, c.wear.reliability - 0.008 * k);
  c.wear.safety = Math.max(0, c.wear.safety - 0.002 * k);
}

/** Cost ($k) of rebuilding a part to fresh, and of a level of development. */
export const CLASS_COST: Record<CarClass, number> = { B: 1, A: 0.45, N: 0.22 };
export const rebuildCost = (c: Car, p: Part) => Math.round((1 - c.wear[p]) * 40 * CLASS_COST[c.cls]);
export const repairCost = (c: Car) => Math.round(c.damage * 90 * CLASS_COST[c.cls]);
export const devCost = (c: Car, p: Part) => Math.round((25 + 18 * c.dev[p]) * CLASS_COST[c.cls] * (p === 'engine' ? 1.4 : 1));
/** Homologation: an evolution (20 cars) lifts the cap; a new car (200) starts a new design. */
export const evoCost = (cls: CarClass) => Math.round(260 * CLASS_COST[cls]);
export const newCarCost = (cls: CarClass) => (cls === 'B' ? 1500 : cls === 'A' ? 420 : 140);

export function newCar(id: number, teamId: number, maker: string, cls: CarClass, year: number, level: number, livery: Car['livery']): Car {
  const dev = Object.fromEntries(PARTS.map((p) => [p, level])) as Car['dev'];
  const wear = Object.fromEntries(PARTS.map((p) => [p, 1])) as Car['wear'];
  return { id, teamId, maker, archetype: makerOf(maker).archetype, cls, year, dev, cap: Math.max(4, level + 2), wear, damage: 0, livery };
}
