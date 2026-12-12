import { Vector3 } from 'three';
import { approach, clamp } from '../core/math';
import { Rng } from '../core/rng';
import type { Controls, Vehicle } from '../physics/vehicle';
import type { RacingLine } from '../stage/racingLine';
import type { Track, TrackHit } from '../stage/track';
import type { DriverStats } from './entries';

const G = 9.81;
const SECTION = 60; // m: corner-speed misjudgments are rolled once per section of road
const _f = new Vector3();

/**
 * AI rally driver, Group B style: committed, sideways, on the limit.
 *  pace         how close to the grip limit corner speeds are judged
 *  nerve        extra commitment, later braking, bigger slides
 *  consistency  spread of corner-speed errors, missed braking points
 *  control      steering speed, throttle control of the slide, catching it
 *  surface      per-surface confidence
 * The driver drives a racing line (wide in, clip the apex, wide out), throws
 * the car into corners and holds a slide angle that grows as corners tighten:
 * a dab in fast curves, full lock and handbrake in hairpins.
 */
export class AIDriver {
  private rng: Rng;
  private steer = 0;
  private section = -1;
  private error = 0;
  private clock = 0;
  private braking = false;
  private lateUntil = -1;
  private handbrakeUntil = -1;
  private flickedFor = -1;
  private throttle = 0;
  private brake = 0;
  /** Missed braking points so far. */
  mistakes = 0;
  /** Running record of slide angles (for tests and commentary). */
  maxSlip = 0;
  /** 1 = drive sideways like a rally driver; 0 = tidy road-car style (for comparison). */
  sideways = 1;
  /** Loose surface: grip rises with slide angle, so committing pays. */
  loose = true;
  /** Note quality multiplier on misjudgements (1 = average co-driver). */
  notes = 0.8;
  readonly controls: Controls = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };

  constructor(
    private stats: DriverStats,
    seed: number,
    private surfaceSkill: number,
  ) {
    this.rng = new Rng(seed);
  }

  /** Friction the driver commits to, before this section's error. */
  private trust(mu: number): number {
    const s = this.stats;
    const surf = 0.92 + 0.08 * (this.surfaceSkill / 20);
    return mu * (0.56 + 0.28 * (s.pace / 20) + 0.1 * (s.nerve / 20)) * surf;
  }

  private rollSection(): void {
    const s = this.stats;
    const sloppiness = 1 - s.consistency / 20;
    const gauss = (this.rng.next() + this.rng.next() + this.rng.next() - 1.5) / 0.5;
    this.error = gauss * (0.015 + 0.07 * sloppiness);
  }

  private lastMoving = 0;
  private backUntil = 0;
  private backSteer = 1;

  /** Lips of the jumps on this stage (distance along the road). */
  jumps: number[] = [];
  private crestFor: Track | null = null;
  private crest = new Float32Array(0);

  /**
   * Blind crests from the notes: the fastest a car can go over each point and
   * keep its wheels on the road, v = sqrt(g / vertical curvature). A light
   * hop on a straight is fine; into a bend it is not. Jumps are handled apart.
   */
  private crestSpeeds(track: Track): Float32Array {
    if (this.crestFor === track) return this.crest;
    const n = track.n;
    const out = new Float32Array(n).fill(1e3);
    const a = Math.max(1, Math.round(3 / track.spacing));
    const h = a * track.spacing;
    const bendReach = Math.round(50 / track.spacing);
    for (let i = a; i < n - a; i++) {
      const kv = -(track.y[i + a] - 2 * track.y[i] + track.y[i - a]) / (h * h);
      if (kv <= 1e-4) continue;
      let bend = false;
      for (let j = i; j < Math.min(n, i + bendReach); j++) if (Math.abs(track.curvature[j]) > 1 / 250) bend = true;
      out[i] = Math.sqrt((G * (bend ? 0.7 : 1.6)) / kv);
    }
    for (const lip of this.jumps) {
      for (let i = 0; i < n; i++) if (track.s[i] > lip - 30 && track.s[i] < lip + 100) out[i] = 1e3;
    }
    this.crestFor = track;
    this.crest = out;
    return out;
  }

  drive(car: Vehicle, track: Track, line: RacingLine, hit: TrackHit, mu: number, dt: number, peakSlip = 0.3): Controls {
    const c = this.controls;
    const s = this.stats;
    this.clock += dt;
    const sec = Math.floor(hit.s / SECTION);
    if (sec !== this.section) {
      this.section = sec;
      this.rollSection();
    }
    const speed = Math.max(0, car.forwardSpeed);
    // The notes say how broken the road is: a bouncing car has less grip.
    // Sideways on loose stuff the tires dig in: a committed driver counts on it.
    const grip = this.trust(mu) * (1 + this.error) * (1 - 0.12 * track.rough[hit.i]) * (1 + (this.loose ? 0.07 : 0.01) * this.sideways);
    const j1 = Math.min(track.n - 1, hit.i + 10);
    const slope = (track.y[j1] - track.y[hit.i]) / Math.max(1, track.s[j1] - track.s[hit.i]);
    const decel = Math.max(1.5, grip * G * (0.62 + 0.06 * (s.nerve / 20)) + G * Math.min(0, slope) * 1.2);

    // Look ahead along the racing line: corner speeds and the braking they demand.
    let target = 60;
    let need = 0;
    let kAhead = 0;
    const reach = Math.min(track.n - 1, hit.i + Math.ceil((speed * speed) / (2 * decel) / track.spacing) + 15);
    const crest = this.crestSpeeds(track);
    for (let j = hit.i; j <= reach; j++) {
      const k = Math.abs(line.k[j]);
      const d = Math.max(0, track.s[j] - hit.s);
      if (crest[j] < 200) {
        const vc = crest[j] * (1 + 0.04 * (s.nerve / 20) + 0.1 * (this.notes - 0.8));
        target = Math.min(target, Math.sqrt(vc * vc + 2 * decel * d));
        if (speed > vc) need = Math.max(need, (speed * speed - vc * vc) / (2 * Math.max(d, 1)));
      }
      if (d < 30) kAhead = Math.max(kAhead, k);
      if (k < 1e-4) continue;
      // Tight corners are taken sideways, which costs grip: budget for it.
      const vCorner = Math.sqrt((grip * G * (0.72 + 0.28 * Math.min(1, 1 / (k * 45)))) / k);
      target = Math.min(target, Math.sqrt(vCorner * vCorner + 2 * decel * d));
      if (speed > vCorner) need = Math.max(need, (speed * speed - vCorner * vCorner) / (2 * Math.max(d, 1)));
    }
    // Jumps: the pace notes call them. Lift enough to land on the road, not
    // beyond it; the brave ones fly further.
    const sNow = track.s[hit.i];
    for (const lip of this.jumps) {
      const d = lip - sNow;
      if (d < -2 || d > 160) continue;
      const vJump = 33 + 7 * (s.nerve / 20);
      target = Math.min(target, Math.sqrt(vJump * vJump + 2 * decel * Math.max(0, d)));
      if (speed > vJump) need = Math.max(need, (speed * speed - vJump * vJump) / (2 * Math.max(d, 1)));
    }
    const lineOff = line.off[hit.i];
    const offLine = Math.abs(hit.lat - lineOff);
    const hw = track.widthAt(hit);
    if (hit.dist > hw) target *= Math.max(0.6, 1 - 0.07 * (hit.dist - hw));

    // Steering: chase a point on the racing line ahead.
    const look = Math.min(track.n - 1, hit.i + Math.round((4 + speed * 0.28) / track.spacing));
    _f.set(0, 0, 1).applyQuaternion(car.body.quat);
    let err = Math.atan2(line.x[look] - car.body.pos.x, line.z[look] - car.body.pos.z) - Math.atan2(_f.x, _f.z);
    while (err > Math.PI) err -= 2 * Math.PI;
    while (err < -Math.PI) err += 2 * Math.PI;
    // Feedforward: the steering this curvature needs before any error builds up.
    // At speed the input sets front slip angle (see Vehicle), so ask for the
    // slip that makes the needed cornering force; at low speed, plain geometry.
    const kNear = line.k[Math.min(track.n - 1, hit.i + Math.round((2 + speed * 0.12) / track.spacing))];
    const latNeed = clamp((speed * speed * Math.abs(kNear)) / (Math.max(0.3, mu) * G), 0, 1);
    const ffFast = ((2 / Math.PI) * Math.asin(latNeed)) / 1.3;
    const lock = car.spec.maxSteer / (1 + speed / car.spec.steerSpeedFalloff);
    const ffSlow = Math.min(1, Math.atan(car.spec.wheelbase * Math.abs(kNear)) / lock);
    const wFast = clamp((speed - 5) / 10, 0, 1);
    const ff = -Math.sign(kNear) * (ffSlow + (ffFast - ffSlow) * wFast);
    // Feedback: err > 0 means the point lies toward +x, the driver's left: steer negative. Pull back to the line too.
    // Hands: feel the car rotate. Spinning faster than the corner asks for
    // (yaw + = nose swinging left) means countersteer (+ = right), and vice versa.
    const yawWanted = speed * kNear;
    const yawErr = car.body.angVel.y - yawWanted;
    // Only a real snap is felt and caught; the steering geometry already
    // follows the slide by itself (caster), so small errors are left alone.
    const snap = Math.sign(yawErr) * Math.max(0, Math.abs(yawErr) - 0.6);
    const hands = 2 * (0.2 + 0.03 * s.control) * snap;
    const want = clamp(ff - err * 2.0 + (hit.lat - lineOff) * 0.15 + hands, -1, 1);
    this.steer = approach(this.steer, want, (4 + s.control * 0.3) * dt);
    c.steer = this.steer;

    // How sideways the car is (radians) and the slide this corner calls for.
    const v = car.body.vel;
    const vl = v.length();
    const slip = vl > 4 ? Math.acos(clamp(v.dot(_f) / vl, -1, 1)) : 0;
    this.maxSlip = Math.max(this.maxSlip, slip);
    const flair = 0.85 + 0.25 * (s.nerve / 20);
    // On loose surfaces the tires make their grip at big slip angles: to corner
    // fast the car has to be sideways, so the driver sets it up that way.
    // At the limit the rear tires sit at their peak slip angle, so the car is
    // sideways by about that much: the driver commits to it early instead of
    // waiting for the car to get there. Less load, less angle.
    const kTurn = line.k[Math.min(track.n - 1, hit.i + Math.round((6 + speed * 0.3) / track.spacing))];
    const demand = clamp((speed * speed * Math.abs(kTurn)) / (Math.max(0.3, mu) * G), 0, 1);
    // Tarmac drift. The tires peak at a small slip angle, but a Group B car is
    // still thrown sideways into the slower bends and held there on the power:
    // the rear tires spin and lose side grip (friction circle), the tail swings
    // out, the steering (which follows the front axle's travel) countersteers,
    // and the throttle holds the angle. Tighter bends, more angle: up to about
    // 15° at a hairpin, a few degrees in fast sweepers.
    const radius = 1 / Math.max(1e-3, Math.abs(kTurn));
    const tightness = clamp(Math.pow(70 / radius, 0.7), 0, 1);
    const wantSlip = this.loose
      ? peakSlip * (mu >= 0.8 ? 1.15 : 1.5) * Math.pow(demand, 0.7) * flair * this.sideways // snow: bigger angles
      : 0.27 * tightness * Math.sqrt(demand) * flair * this.sideways;

    // Brake late and hard: nothing until the corner demands most of the stopping power.
    let brakeNeed = clamp((need / decel - 0.55) / 0.4, 0, 1);
    if (brakeNeed > 0 && !this.braking) {
      const sloppiness = 1 - s.consistency / 20;
      if (this.rng.next() < 0.11 * sloppiness * (0.4 + s.nerve / 20) * this.notes / 0.8) {
        this.lateUntil = this.clock + 0.2 + 0.45 * this.rng.next();
        this.mistakes++;
      }
    }
    this.braking = brakeNeed > 0;
    const late = this.clock < this.lateUntil;
    if (late) brakeNeed = 0;

    // Hairpins: yank the handbrake at turn-in to swing the tail round. On
    // loose stuff a set pull; on tarmac only until the tail is coming round
    // (a locked rear on grippy tarmac spins the car if held).
    const hairpin = kAhead > 1 / 22 && speed > 7 && speed < (this.loose ? 24 : 18);
    if (hairpin && this.flickedFor !== sec && slip < wantSlip * 0.6 && Math.abs(this.steer) > 0.45) {
      this.flickedFor = sec;
      this.handbrakeUntil = this.clock + (this.loose ? 0.25 + 0.15 * (s.nerve / 20) : 0.3);
    }
    if (!this.loose && slip > wantSlip * 0.6) this.handbrakeUntil = Math.min(this.handbrakeUntil, this.clock);
    c.handbrake = this.clock < this.handbrakeUntil ? 1 : 0;


    if (late) {
      // Missed the braking point: still on it, a beat too long.
      c.throttle = 0.4;
      c.brake = 0;
    } else if (brakeNeed > 0 || speed > target + 2) {
      // Brake hard and late, easing off as the steering loads up.
      c.throttle = 0;
      c.brake = Math.min(Math.max(brakeNeed, clamp((speed - target) / 2, 0, 1)), Math.max(0.15, 1 - 1.1 * Math.abs(this.steer)));
    } else {
      // On the throttle, using it to hold the slide: more power swings the tail
      // out, less brings it back. Better car control means a tighter band.
      // In a slide, power is what pulls the car through (all-wheel drive
      // especially); only a rear-drive car has to be careful with it.
      const care = 0.5 + s.control / 40;
      const over = slip - wantSlip;
      // Gravel is where power pulls a sideways car through. On tarmac and snow
      // the tires give up when overdriven, so the floor is low.
      const gravelLike = this.loose && mu >= 0.8;
      const floor = car.spec.frontDriveShare > 0.1 && gravelLike ? 0.45 : 0.2;
      let thr = speed < target - 0.5 ? 1 : 0.5;
      // Throttle holds the angle: short of it, more power (the rear spins up
      // and steps out); past it, less (the rear bites). Tarmac tires fall off
      // sharply past their peak, so the foot works harder there.
      if (wantSlip > 0.05) thr = clamp(0.95 - over * (this.loose ? 2.5 : 4) * care, floor, 1);
      // Far too sideways: ease off and catch it. (Crawling round a hairpin the
      // angle is geometry, not a slide: lifting there only bogs the car down.)
      if (over > (gravelLike ? 0.45 : 0.3) && (gravelLike || speed > 12)) thr = Math.min(thr, gravelLike ? floor : 0.1);
      c.throttle = thr;
      c.brake = 0;
    }
    // Running wide of the line toward the outside of the corner.
    // Only a real bend has an outside (radius under ~150 m): on a long, gentle
    // curve a car off the line is just off the line, not running wide.
    const outside = kAhead > 1 / 150 ? Math.sign(-line.k[look]) * (hit.lat - lineOff) : 0;
    if (outside > 0.5) {
      if (slip > wantSlip + 0.12) {
        // Too sideways and running out of road: lift so the rear tires bite again.
        c.throttle = Math.min(c.throttle, 0.15);
        c.brake = 0;
      } else if (slip > 0.15 && this.loose && mu >= 0.8) {
        // Sideways: braking now only ploughs the front. Stay on it and let the slide carry round.
        c.brake = 0;
        c.throttle = Math.max(c.throttle, 0.55);
      } else if (speed > 12) {
        // Lifting to tighten the line only makes sense at speed: slow and
        // climbing, a lift just stalls the car.
        c.throttle = Math.min(c.throttle, Math.max(0.05, 1 - (outside - 0.5) * 0.5));
        if (outside > 1.2 && speed > 12) c.brake = Math.max(c.brake, Math.min(0.5, (outside - 1.2) * 0.4));
      } else if (outside > 1 && hit.dist > hw - 1.2) {
        // Crawling round a hairpin and pushing wide toward the edge: too much
        // power just ploughs the front. Ease it to let the nose bite.
        c.throttle = Math.min(c.throttle, 0.3);
      }
    }
    if (offLine > hw * 2) c.throttle = Math.min(c.throttle, 0.5);
    // Right foot: never ask for more drive than the tires can put down while
    // they are also cornering (friction circle). Better car control, finer feel.
    const latUse = clamp((speed * speed * Math.abs(kNear)) / (Math.max(0.3, mu) * G), 0, 0.98);
    const tractionLeft = Math.max(0.15, Math.sqrt(1 - latUse * latUse));
    const dt8 = car.drivetrain;
    const fullDrive = Math.abs((dt8.torqueAt(dt8.rpm) * dt8.ratio() * car.spec.finalDrive * car.spec.driveEfficiency) / car.spec.wheelRadius);
    // Wanting more angle, the driver deliberately overdrives the rear: power oversteer.
    const provoke = (this.loose ? mu >= 0.8 : true) && wantSlip > 0.08 && slip < wantSlip * 0.8;
    if (fullDrive > 1 && !late && !provoke) {
      const driven = car.spec.frontDriveShare > 0.1 ? 1 : 0.55; // rear-drive puts it down through half the tires
      const canUse = mu * car.spec.mass * G * driven * tractionLeft * (1.05 + 0.15 * (s.nerve / 20));
      c.throttle = Math.min(c.throttle, clamp(canUse / fullDrive, 0.12, 1));
    }
    // Nose stuck against a wall or a bank: hold the brake to select reverse,
    // back out with the wheels turned the other way, then go again.
    if (Math.abs(car.forwardSpeed) > 1) this.lastMoving = this.clock;
    if (this.clock >= this.backUntil && this.clock - this.lastMoving > 1.2 && this.clock > 2) {
      this.backUntil = this.clock + 1.8;
      this.backSteer = this.steer >= 0 ? -1 : 1;
    }
    if (this.clock < this.backUntil) {
      this.lastMoving = this.clock;
      this.steer = this.backSteer;
      c.steer = this.backSteer;
      c.throttle = this.throttle = 0;
      c.brake = this.brake = 1;
      c.handbrake = 0;
      return c;
    }
    // Feet move at human speed: no chattering between pedals.
    this.throttle = approach(this.throttle, c.throttle, 6 * dt);
    this.brake = approach(this.brake, c.brake, 8 * dt);
    c.throttle = this.throttle;
    c.brake = this.brake;
    return c;
  }
}
