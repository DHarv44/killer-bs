import { GRAYBOX_AWD, type CarSpec } from '../physics/carSpec';
import { REALISTIC, type Handling } from '../physics/handling';
import type { Archetype, CarClass } from './entries';

/**
 * Car specs per layout and class, derived from the tuned base car. Differences
 * are guesses that give each layout a distinct character on the same physics.
 */
const LAYOUT: Record<Archetype, Partial<CarSpec>> = {
  // Front-engine AWD coupe: heavy nose, stable, strong but laggy.
  'awd-coupe': { mass: 1180, frontAxle: 1.05, frontDriveShare: 0.45 },
  // Mid-engine RWD: light, nimble, tail-happy.
  'mid-rwd': { mass: 1000, frontAxle: 1.4, frontDriveShare: 0, inertia: [1500, 1600, 480], rearSideGripUnderPower: 0.7 },
  // Mid-engine AWD hatch: the benchmark.
  'mid-awd': { mass: 1050, frontAxle: 1.35, frontDriveShare: 0.4, inertia: [1500, 1650, 480] },
  // Rear-engine RWD: traction off the line, pendulum in the corners.
  'rear-rwd': { mass: 1060, frontAxle: 1.45, frontDriveShare: 0, rearSideGripUnderPower: 0.72 },
  // Boxy AWD wedge: big power, big weight.
  'wedge-awd': { mass: 1200, frontDriveShare: 0.38, inertia: [1800, 2050, 560] },
};

const CLASS_POWER: Record<CarClass, number> = { B: 1, A: 0.55, N: 0.42 };
const CLASS_MASS: Record<CarClass, number> = { B: 0, A: -60, N: -20 };

export function specFor(arch: Archetype, cls: CarClass, power = 1, massDelta = 0): CarSpec {
  const base: CarSpec = { ...GRAYBOX_AWD, ...LAYOUT[arch] };
  const p = CLASS_POWER[cls] * power;
  return {
    ...base,
    name: `${arch} ${cls}`,
    mass: base.mass + CLASS_MASS[cls] + massDelta,
    torqueCurve: base.torqueCurve.map(([rpm, nm]) => [rpm, nm * p] as [number, number]),
    brakeForce: cls === 'B' ? base.brakeForce : base.brakeForce * 0.85,
  };
}

/** Tire grip per class: Group B ran far wider wheels and freer suspension. */
const CLASS_GRIP: Record<CarClass, number> = { B: 1, A: 0.93, N: 0.87 };

/**
 * Handling for an AI-driven car: the Realistic physics, nothing added. No
 * stability torque, no slide-angle hold: every slide comes from tire forces,
 * and the AI has to catch it with steering, throttle and brakes. Only the
 * tire width (grip) differs by class.
 */
export function handlingFor(cls: CarClass): Handling {
  return { ...REALISTIC, gripScale: CLASS_GRIP[cls] };
}
