import { PHYSICS_DT } from '../core/loop';
import { Rng } from '../core/rng';
import { Vehicle } from '../physics/vehicle';
import { poseAt, type Stage } from '../stage/stage';
import { newHit } from '../stage/track';
import { handlingFor, specFor } from './carSpecs';
import { AIDriver } from './driverAI';
import type { Entry } from './entries';
import { platformGrip, tireGrip, withSuspension } from './setup';
import { CrowdSim, type Incident } from './crowdSim';

/** Pose samples: x, y, z, qx, qy, qz, qw, speed (m/s), steer. */
export const FRAME = 9;
export const FRAME_HZ = 20;
const TICKS_PER_FRAME = Math.round(1 / (PHYSICS_DT * FRAME_HZ));
// Maximum time allowed on a stage: 8 minutes, or 160 s/km on long twisty ones.
const maxTimeFor = (km: number) => Math.max(8 * 60, Math.ceil(km * 160));
const RESET_PENALTY = 15; // s: getting pushed back onto the road
const CRASH_IMPULSE = 19000; // N·s: hits harder than this retire the car (about a 60 km/h stop)

export type StageEventType = 'off' | 'crash' | 'mechanical' | 'finish' | 'maxTime';

export interface StageEvent {
  t: number; // s of stage time (recording clock)
  type: StageEventType;
  s: number; // m along the road
}

export interface StageRun {
  entryId: number;
  /** Stage time in seconds, null when the car did not finish. */
  time: number | null;
  frames: Float32Array;
  events: StageEvent[];
  /** Distance reached, m (for live progress and DNF position). */
  reached: number;
  /** Progress samples (m along the road), one per frame, for live splits. */
  progress: Float32Array;
  /** Spectator incidents, in time order. */
  incidents: Incident[];
  /** Damage picked up on this stage, 0..1 (hits, offs, heavy landings). */
  damage: number;
  /** Hardest single hit, N·s (for injuries). */
  peakImpact: number;
}

/**
 * Drive one entry through one stage, headless. Deterministic for a given
 * (stage, entry, seed): watching a recording never changes the result.
 */
export function runStage(
  stage: Stage,
  entry: Entry,
  seed: number,
  opts: {
    /** 1 = commit to slides like a rally driver, 0 = tidy (for comparisons). */
    sideways?: number;
    /** Debug hook, called every physics tick. */
    onTick?: (car: Vehicle, s: number, lat: number, driver: AIDriver) => void;
  } = {},
): StageRun {
  const onTick = opts.onTick;
  const rng = new Rng(seed ^ (entry.id * 7919));
  const handling = handlingFor(entry.carClass);
  const setup = entry.setup;
  const mods = entry.mods;
  const base = specFor(entry.archetype, entry.carClass, mods?.power ?? 1, mods?.mass ?? 0);
  const car = new Vehicle(withSuspension(base, setup.suspension), handling);
  const carGrip = (mods?.grip ?? 1) * (1 - 0.08 * (mods?.damage ?? 0));
  const driver = new AIDriver(entry.driver.stats, rng.int(0, 1 << 30), entry.driver.stats[stage.surface]);
  // Good notes: braking points and crests called right. Poor ones: more misjudgements.
  driver.notes = 1.5 - (entry.codriver ?? 14) / 20;
  // Sliding only pays where a sideways tire digs in (loose surfaces).
  driver.loose = stage.surface !== 'tarmac';
  driver.jumps = stage.jumps.map((j) => j.s);
  driver.sideways = opts.sideways ?? 1;
  const tr = stage.track;
  const start = poseAt(stage, stage.startS - 8);
  car.reset(start.x, start.y + 0.55, start.z, start.yaw);

  const MAX_TIME = maxTimeFor((stage.finishS - stage.startS) / 1000);
  const maxFrames = MAX_TIME * FRAME_HZ + 2;
  const frames = new Float32Array(maxFrames * FRAME);
  const progress = new Float32Array(maxFrames);
  const events: StageEvent[] = [];
  const hit = newHit();
  // A mechanical failure, if one happens, strikes at a random point on the stage.
  const failAt = rng.next() < entry.fragility ? stage.startS + rng.next() * (stage.finishS - stage.startS) : Infinity;

  let n = 0;
  let tick = 0;
  let penalty = 0;
  let lastGood = stage.startS;
  let trouble = 0;
  let outcome: StageEventType = 'maxTime';
  let s = 0;
  let hint = tr.indexAt(stage.startS - 8);
  const crowd = new CrowdSim(stage.crowd, tr, entry.id);
  let damage = mods?.damage ?? 0;
  const startDamage = damage;
  let peakImpact = 0;
  const record = () => {
    const b = car.body;
    const o = n * FRAME;
    frames[o] = b.pos.x;
    frames[o + 1] = b.pos.y;
    frames[o + 2] = b.pos.z;
    frames[o + 3] = b.quat.x;
    frames[o + 4] = b.quat.y;
    frames[o + 5] = b.quat.z;
    frames[o + 6] = b.quat.w;
    frames[o + 7] = car.forwardSpeed;
    frames[o + 8] = car.steerAngle;
    progress[n] = s;
    n++;
  };

  for (; tick * PHYSICS_DT < MAX_TIME; tick++) {
    // Follow the road the car is on (not a parallel switchback leg).
    tr.closestNear(car.body.pos.x, car.body.pos.z, hint, hit);
    hint = hit.i;
    s = hit.s;
    if (tick % TICKS_PER_FRAME === 0) record();
    if (s >= stage.finishS) {
      outcome = 'finish';
      break;
    }
    if (s >= failAt) {
      outcome = 'mechanical';
      break;
    }
    const km = Math.max(0, s - stage.startS) / 1000;
    car.gripFactor = tireGrip(setup.tire, km, tr.abrasion) * platformGrip(setup.suspension, tr.rough[hit.i]) * carGrip;
    const surface = stage.ground.surfaceAt(car.body.pos.x, car.body.pos.z);
    car.step(PHYSICS_DT, driver.drive(car, tr, stage.line, hit, surface.muPeak * handling.gripScale * car.gripFactor, PHYSICS_DT, surface.peakSlip), stage.ground, stage.obstacles);
    onTick?.(car, s, hit.lat, driver);
    crowd.step(car, s, tick * PHYSICS_DT);
    if (car.impact > 2500) damage += (car.impact - 2500) / 60000;
    peakImpact = Math.max(peakImpact, car.impact);
    if (car.impact > CRASH_IMPULSE) {
      outcome = 'crash';
      break;
    }
    if (hit.dist < tr.widthAt(hit) + 1.5) lastGood = s;
    const lost = hit.dist > 18 || car.uprightness < 0.3 || (car.speedKmh < 3 && tick > 120);
    trouble = lost ? trouble + PHYSICS_DT : 0;
    if (trouble > 3) {
      events.push({ t: tick * PHYSICS_DT, type: 'off', s });
      const p = poseAt(stage, Math.max(stage.startS - 8, lastGood - 6));
      car.reset(p.x, p.y + 0.6, p.z, p.yaw);
      s = lastGood - 6;
      hint = tr.indexAt(s);
      penalty += RESET_PENALTY;
      damage += 0.06;
      trouble = 0;
    }
  }
  // Hold the final pose for a moment so playback can show the stop.
  record();
  crowd.finish();
  const t = tick * PHYSICS_DT;
  events.push({ t, type: outcome, s });
  return {
    entryId: entry.id,
    time: outcome === 'finish' ? t + penalty : null,
    frames: frames.slice(0, n * FRAME),
    events,
    reached: s,
    progress: progress.slice(0, n),
    incidents: crowd.incidents.sort((a, b) => a.t - b.t),
    damage: Math.min(1, damage - startDamage),
    peakImpact,
  };
}
