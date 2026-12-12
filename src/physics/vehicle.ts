import { Quaternion, Vector3 } from 'three';
import { approach, clamp } from '../core/math';
import type { CarSpec } from './carSpec';
import { bodyCorners, bodyGroundContacts, obstacleContacts } from './contacts';
import { Drivetrain } from './drivetrain';
import { NO_OBSTACLES, type Ground, type Obstacles } from './ground';
import { REALISTIC, tuneSurface, type Handling } from './handling';
import { RigidBody } from './rigidBody';
import { applyStability } from './stability';
import { Wheel } from './wheel';

export interface Controls {
  steer: number; // -1 left .. 1 right (positive steer turns the wheels toward -x)
  throttle: number; // 0..1
  brake: number; // 0..1
  handbrake: number; // 0..1
}

export const SUBSTEPS = 4;
const GRAVITY = 9.81;
const AIR_DENSITY = 1.2;

const _v = new Vector3();
const _f = new Vector3();
const _fwd = new Vector3();
const _right = new Vector3();
const _loads = [0, 0, 0, 0];
const _yAxis = new Vector3(0, 1, 0);
const _rev: Controls = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };

/**
 * The car: rigid body, four raycast wheels, drivetrain. Runs identically on any
 * device: fixed dt, fixed substeps, no randomness.
 */
export class Vehicle {
  readonly body: RigidBody;
  readonly drivetrain: Drivetrain;
  readonly wheels: Wheel[];
  readonly prevPos = new Vector3();
  readonly prevQuat = new Quaternion();
  steerAngle = 0;
  /** Signed speed along the car's nose, m/s. */
  forwardSpeed = 0;
  /** Largest contact impulse in the last tick (for vibration and damage later). */
  impact = 0;
  /** Arcade or Realistic. Can change between stages. */
  handling: Handling;
  /** Tire compound and wear: multiplies grip (1 = a new medium tire). */
  gripFactor = 1;
  private reverseHold = 0;
  private readonly corners: Vector3[];

  constructor(readonly spec: CarSpec, handling: Handling = REALISTIC) {
    this.handling = handling;
    this.body = new RigidBody(spec.mass, spec.inertia);
    this.drivetrain = new Drivetrain(spec);
    this.wheels = [
      new Wheel(true, true, spec),
      new Wheel(true, false, spec),
      new Wheel(false, true, spec),
      new Wheel(false, false, spec),
    ];
    this.corners = bodyCorners(spec);
  }

  /** Place the car at rest. `yaw` = heading in radians (0 = +z). */
  reset(x: number, y: number, z: number, yaw: number): void {
    const b = this.body;
    b.pos.set(x, y, z);
    b.quat.setFromAxisAngle(_yAxis, yaw);
    b.vel.set(0, 0, 0);
    b.angVel.set(0, 0, 0);
    this.prevPos.copy(b.pos);
    this.prevQuat.copy(b.quat);
    this.steerAngle = 0;
    this.forwardSpeed = 0;
    this.reverseHold = 0;
    this.drivetrain.reset();
  }

  get speedKmh(): number {
    return Math.abs(this.forwardSpeed) * 3.6;
  }

  /** Height of the car's up axis (1 = upright, <0 = on its roof). */
  get uprightness(): number {
    return _v.set(0, 1, 0).applyQuaternion(this.body.quat).y;
  }

  step(dt: number, input: Controls, ground: Ground, obstacles: Obstacles = NO_OBSTACLES): void {
    this.prevPos.copy(this.body.pos);
    this.prevQuat.copy(this.body.quat);
    const c = this.mapReverse(input, dt);
    this.impact = 0;
    const h = dt / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) this.substep(h, c, ground, obstacles);
  }

  /** In reverse gear the pedals swap: brake drives backward, gas brakes. */
  private mapReverse(i: Controls, dt: number): Controls {
    const dtr = this.drivetrain;
    const slow = Math.abs(this.forwardSpeed) < 0.8;
    if (dtr.gear >= 1 && slow && i.brake > 0.5 && i.throttle < 0.1) {
      this.reverseHold += dt;
      if (this.reverseHold > 0.35) dtr.setReverse(true);
    } else this.reverseHold = 0;
    if (dtr.gear === -1 && i.throttle > 0.1 && this.forwardSpeed > -0.8) dtr.setReverse(false);
    if (dtr.gear !== -1) return i;
    _rev.steer = i.steer;
    _rev.throttle = i.brake;
    _rev.brake = i.throttle;
    _rev.handbrake = i.handbrake;
    return _rev;
  }

  private updateSteering(dt: number, steer: number): void {
    const s = this.spec;
    const b = this.body;
    const speed = Math.abs(this.forwardSpeed);
    const lock = s.maxSteer / (1 + speed / s.steerSpeedFalloff);
    let target = steer * lock;
    if (this.forwardSpeed > 3) {
      b.toWorldDir(_fwd.set(0, 0, 1), _fwd);
      b.toWorldDir(_right.set(-1, 0, 0), _right);
      _v.set(0, 0, s.frontAxle).applyQuaternion(b.quat).add(b.pos);
      b.velocityAt(_v, _v);
      // Direction the front axle is actually moving, relative to the nose (+ = right).
      const travel = clamp(Math.atan2(_v.dot(_right), Math.max(0.1, _v.dot(_fwd))), -s.maxSteer, s.maxSteer);
      const hold = Math.min(1, (this.forwardSpeed - 3) / 5);
      // Hands off: caster trails the wheels toward the direction of travel.
      const absolute = target + travel * s.caster * hold * (1 - Math.abs(steer));
      // At speed the input sets the front slip angle instead of a fixed lock:
      // full input aims the wheels just past peak grip relative to where the
      // front is going. Full input is always full cornering (no plowing on
      // over-lock), and a slide gets countersteer while the player still steers.
      // Wheels pointed where the front axle is going carry no side force: the
      // driver's input is then pure front slip angle. In a drift that is the
      // countersteer: as the tail swings out, the wheels follow the front
      // axle's travel, and the input decides how hard the nose pulls in.
      const relative = travel + steer * this.wheels[0].surface.peakSlip * s.steerSlipGain;
      const w = clamp((this.forwardSpeed - 5) / 10, 0, 1) * s.steerRelative;
      target = absolute + (relative - absolute) * w;
    }
    target = clamp(target, -s.maxSteer, s.maxSteer);
    this.steerAngle = approach(this.steerAngle, target, s.steerRate * dt);
    this.wheels[0].steer = this.steerAngle;
    this.wheels[1].steer = this.steerAngle;
  }

  private substep(dt: number, c: Controls, ground: Ground, obstacles: Obstacles): void {
    const s = this.spec;
    const b = this.body;
    this.updateSteering(dt, c.steer);

    b.toWorldDir(_fwd.set(0, 0, 1), _fwd);
    this.forwardSpeed = b.vel.dot(_fwd);

    for (const w of this.wheels) w.probe(b, ground, s);

    // Suspension loads with anti-roll bars.
    for (let axle = 0; axle < 2; axle++) {
      const l = this.wheels[axle * 2];
      const r = this.wheels[axle * 2 + 1];
      const diff = (l.compression - r.compression) * s.antiRoll;
      _loads[axle * 2] = l.suspensionForce(dt, s, l.contact && r.contact ? diff : 0);
      _loads[axle * 2 + 1] = r.suspensionForce(dt, s, l.contact && r.contact ? -diff : 0);
    }

    // Drivetrain: wheel speed from the driven wheels touching the ground.
    let ws = 0;
    let n = 0;
    for (const w of this.wheels) {
      const share = w.front ? s.frontDriveShare : 1 - s.frontDriveShare;
      if (share > 0 && w.contact) {
        ws += this.forwardSpeed;
        n++;
      }
    }
    const driveTotal = this.drivetrain.update(dt, c.throttle, n > 0 ? ws / n : this.forwardSpeed);

    const brakeTotal = c.brake * s.brakeForce;
    const locked = c.handbrake > 0.5;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const share = w.front ? s.frontDriveShare : 1 - s.frontDriveShare;
      const bShare = w.front ? s.brakeFront : 1 - s.brakeFront;
      const rearLock = !w.front && locked && _loads[i] * 1.2 < s.handbrakeForce;
      const h = this.handling;
      const keep = h.sideGripUnderPower
        ? h.sideGripUnderPower[w.front ? 0 : 1]
        : w.front
          ? s.frontSideGripUnderPower
          : s.rearSideGripUnderPower;
      w.apply(b, s, _loads[i], driveTotal * share * 0.5, brakeTotal * bShare * 0.5, rearLock, keep, h, this.gripFactor, dt);
    }

    // Gravity and aero drag.
    b.addForce(_f.set(0, -GRAVITY * s.mass, 0));
    const sp = b.vel.length();
    b.addForce(_f.copy(b.vel).multiplyScalar(-0.5 * AIR_DENSITY * s.dragArea * sp));
    // Mild angular damping (air and drivetrain losses) keeps airborne tumbles sane.
    b.angVel.multiplyScalar(1 - 0.4 * dt);

    let grounded = false;
    for (const w of this.wheels) grounded ||= w.contact;
    const grip = tuneSurface(this.wheels[0].surface, this.handling).muPeak;
    applyStability(b, s, this.handling, this.steerAngle, grip, grounded, c.handbrake);

    b.integrate(dt);
    this.impact = Math.max(this.impact, bodyGroundContacts(b, ground, this.corners), obstacleContacts(b, obstacles));
  }
}
