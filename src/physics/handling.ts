import type { Surface } from './surface';

/**
 * Handling modes layered over the same physics. Realistic runs the tire and
 * suspension model untouched. Arcade adds grip, downforce, and a stability
 * system that keeps the car's rotation close to what the steering asks for,
 * so it is much easier to stay on the road. Arcade numbers are starting
 * guesses to tune on a phone.
 */
export type HandlingId = 'arcade' | 'realistic';

export interface Handling {
  id: HandlingId;
  gripScale: number; // multiplies every surface's peak grip
  slideKeepMin: number; // sliding tires keep at least this share of peak grip
  sideGripUnderPower: [number, number] | null; // [front, rear]; null = the car's own values
  downforce: number; // N per (m/s)², pushes the car into the road at speed
  yawControl: number; // 1/s: how hard excess rotation is pulled back to what the steering asks for
  yawAssistTurnIn: number; // 0..1 share of that help given when the car turns less than asked
  maxBodySlip: number; // rad: slides wider than this are straightened
  rollControl: number; // 0..1: keeps the body level, resists flips
  recoverAfter: number; // s off the road before the car is put back
  /** AI only: slide angle (rad, + = tail out to the left, i.e. a left-hand drift) the stability layer steers toward; 0 = off. */
  driftAngle?: number;
}

export const REALISTIC: Handling = {
  id: 'realistic',
  gripScale: 1,
  slideKeepMin: 0,
  sideGripUnderPower: null,
  downforce: 0,
  yawControl: 0,
  yawAssistTurnIn: 0,
  maxBodySlip: Math.PI,
  rollControl: 0,
  recoverAfter: 2.5,
};

export const ARCADE: Handling = {
  id: 'arcade',
  gripScale: 1.3,
  slideKeepMin: 0.92,
  sideGripUnderPower: [1, 0.96],
  downforce: 1.6,
  yawControl: 2,
  yawAssistTurnIn: 0.5,
  maxBodySlip: 0.38,
  rollControl: 0.5,
  recoverAfter: 1.5,
};

export const HANDLING: Record<HandlingId, Handling> = { arcade: ARCADE, realistic: REALISTIC };

const tuned = new WeakMap<Handling, Map<Surface, Surface>>();

/** The surface as this handling mode sees it (cached; no per-step allocation). */
export function tuneSurface(s: Surface, h: Handling): Surface {
  if (h.gripScale === 1 && h.slideKeepMin === 0) return s;
  let m = tuned.get(h);
  if (!m) tuned.set(h, (m = new Map()));
  let t = m.get(s);
  if (!t) {
    t = { ...s, muPeak: s.muPeak * h.gripScale, muSlide: Math.max(s.muSlide, h.slideKeepMin) };
    m.set(s, t);
  }
  return t;
}
