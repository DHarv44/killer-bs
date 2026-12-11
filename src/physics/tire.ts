import type { Surface } from './surface';

/**
 * Tire model: lateral force follows a slip-angle curve (rise to a peak, fall
 * off to a sliding plateau). Longitudinal demand (drive / brake) and lateral
 * slip share one friction circle, so wheelspin or a locked wheel steals
 * cornering grip. That is what makes power oversteer and handbrake turns work.
 */
export interface TireInput {
  load: number; // N, vertical
  vLong: number; // m/s along the wheel's rolling direction
  vLat: number; // m/s sideways (positive = toward the wheel's right axis)
  drive: number; // N requested from the engine (signed, along rolling direction)
  brake: number; // N of brake capacity available (>= 0)
  locked: boolean; // handbrake fully locks the wheel
  surface: Surface;
  sideGripUnderPower: number; // share of side grip kept at the onset of wheelspin (per axle)
  gripFactor: number; // tire compound and wear (1 = new medium tire)
}

export interface TireOutput {
  fx: number; // N along rolling direction
  fy: number; // N along the wheel's right axis
  slip: number; // 0 = gripping, 1+ = sliding (for effects and audio)
  spin: number; // >0 when the wheel is spinning under power
}

const LOW_SPEED = 4; // m/s; below this lateral force blends to a viscous model (no jitter)
const NOMINAL_LOAD = 2800; // N, a quarter of the car at rest
const LOAD_SENSITIVITY = 0.15;
const SPIN_FADE = 1.5; // demand above grip (in grip units) at which spin side grip bottoms out
const SPIN_MIN = 0.45; // side grip share left by a wheel spinning flat out
const LOCK_SIDE_GRIP = 0.3; // share kept by a brake-locked wheel

/** Normalized lateral curve: 0..1 at s=0..1, then falls to muSlide. Odd function. */
export function lateralCurve(s: number, surface: Surface): number {
  const a = Math.abs(s);
  let f: number;
  if (a <= 1) f = Math.sin(a * Math.PI * 0.5);
  else f = 1 - (1 - surface.muSlide) * Math.min(1, (a - 1) / surface.falloff);
  return s < 0 ? -f : f;
}

export function solveTire(i: TireInput, out: TireOutput): TireOutput {
  out.fx = 0;
  out.fy = 0;
  out.slip = 0;
  out.spin = 0;
  // Load sensitivity: a tire pressed twice as hard grips less than twice as much,
  // so a wheel bouncing over bumps averages less grip than a planted one.
  const loadFactor = Math.max(0.7, Math.min(1.15, 1 - LOAD_SENSITIVITY * (i.load / NOMINAL_LOAD - 1)));
  const maxF = i.surface.muPeak * i.gripFactor * loadFactor * i.load;
  if (maxF <= 0) return out;
  const speed = Math.hypot(i.vLong, i.vLat);

  if (i.locked) {
    // Sliding wheel: friction opposes the contact velocity; viscous near standstill.
    const slideF = maxF * i.surface.muSlide;
    const k = slideF / Math.max(speed, 0.5);
    out.fx = -i.vLong * k;
    out.fy = -i.vLat * k;
    out.slip = speed > 1 ? 2 : speed;
    return out;
  }

  // Longitudinal demand as a fraction of peak grip.
  let fxDemand = i.drive;
  if (i.brake > 0) {
    // Brake opposes rolling; viscous around zero so the car can hold still.
    const b = Math.min(i.brake, Math.abs(i.vLong) * 6000);
    fxDemand -= Math.sign(i.vLong) * b;
  }
  const fxR = fxDemand / maxF;

  // Lateral: slip angle curve, blended to viscous damping at low speed.
  const alpha = Math.atan2(i.vLat, Math.max(Math.abs(i.vLong), 0.5));
  const sy = alpha / i.surface.peakSlip;
  let fyR = -lateralCurve(sy, i.surface);
  if (speed < LOW_SPEED) {
    const visc = Math.max(-1, Math.min(1, -i.vLat / 0.4));
    const b = speed / LOW_SPEED;
    fyR = visc * (1 - b) + fyR * b;
  }

  // Friction circle with sliding falloff on the combined slip.
  const s = Math.hypot(Math.min(Math.abs(fxR), 1.6), sy);
  const limit = s <= 1 ? 1 : 1 - (1 - i.surface.muSlide) * Math.min(1, (s - 1) / i.surface.falloff);
  let fx = fxR;
  let fy = fyR;
  if (Math.hypot(fxR, fyR) > limit) {
    // A spinning or locked wheel keeps part of its side grip (an implicit slip
    // ratio): enough to steer a slide, not enough to stay planted.
    let keep = LOCK_SIDE_GRIP;
    if (fxR > 0) {
      const excess = Math.min(1, Math.max(0, fxR - limit) / SPIN_FADE);
      keep = i.sideGripUnderPower + (SPIN_MIN - i.sideGripUnderPower) * excess;
    }
    const floor = limit * keep;
    const fyCap = Math.max(floor, Math.sqrt(Math.max(0, limit * limit - fxR * fxR)));
    fy = Math.max(-fyCap, Math.min(fyCap, fyR));
    const fxCap = Math.sqrt(Math.max(0, limit * limit - fy * fy));
    fx = Math.max(-fxCap, Math.min(fxCap, fxR));
  }
  out.fx = fx * maxF;
  out.fy = fy * maxF;
  out.slip = Math.max(0, s - 0.8);
  out.spin = i.drive > 0 ? Math.max(0, fxR - fx) : 0;
  return out;
}
