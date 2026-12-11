import { Quaternion, Vector3 } from 'three';

const _a = new Vector3();
const _b = new Vector3();
const _q = new Quaternion();
const _qi = new Quaternion();

/** Single rigid body with a diagonal body-space inertia tensor. Allocation-free per step. */
export class RigidBody {
  readonly pos = new Vector3();
  readonly quat = new Quaternion();
  readonly vel = new Vector3();
  readonly angVel = new Vector3();
  readonly invInertia: Vector3;
  readonly invMass: number;
  private readonly force = new Vector3();
  private readonly torque = new Vector3();

  constructor(readonly mass: number, inertia: [number, number, number]) {
    this.invMass = 1 / mass;
    this.invInertia = new Vector3(1 / inertia[0], 1 / inertia[1], 1 / inertia[2]);
  }

  /** Body-local vector to world (rotation only). */
  toWorldDir(v: Vector3, out: Vector3): Vector3 {
    return out.copy(v).applyQuaternion(this.quat);
  }

  /** Body-local point to world. */
  toWorldPoint(v: Vector3, out: Vector3): Vector3 {
    return out.copy(v).applyQuaternion(this.quat).add(this.pos);
  }

  velocityAt(p: Vector3, out: Vector3): Vector3 {
    _a.subVectors(p, this.pos);
    return out.crossVectors(this.angVel, _a).add(this.vel);
  }

  addForce(f: Vector3): void {
    this.force.add(f);
  }

  addTorque(t: Vector3): void {
    this.torque.add(t);
  }

  addForceAtPoint(f: Vector3, p: Vector3): void {
    this.force.add(f);
    _a.subVectors(p, this.pos).cross(f);
    this.torque.add(_a);
  }

  /** out = I_world^-1 · v */
  applyInvInertia(v: Vector3, out: Vector3): Vector3 {
    _qi.copy(this.quat).invert();
    out.copy(v).applyQuaternion(_qi).multiply(this.invInertia).applyQuaternion(this.quat);
    return out;
  }

  /** Effective inverse mass along `n` at point `p` (for impulse solving). */
  invMassAlong(p: Vector3, n: Vector3): number {
    _a.subVectors(p, this.pos).cross(n);
    this.applyInvInertia(_a, _b);
    _b.cross(_a.subVectors(p, this.pos));
    return this.invMass + _b.dot(n);
  }

  applyImpulse(j: Vector3, p: Vector3): void {
    this.vel.addScaledVector(j, this.invMass);
    _a.subVectors(p, this.pos).cross(j);
    this.applyInvInertia(_a, _b);
    this.angVel.add(_b);
  }

  /** Semi-implicit Euler. Gyroscopic term omitted for stability. */
  integrate(dt: number): void {
    this.vel.addScaledVector(this.force, this.invMass * dt);
    this.applyInvInertia(this.torque, _b);
    this.angVel.addScaledVector(_b, dt);
    this.pos.addScaledVector(this.vel, dt);
    const w = this.angVel;
    _q.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(this.quat);
    this.quat.set(this.quat.x + _q.x, this.quat.y + _q.y, this.quat.z + _q.z, this.quat.w + _q.w).normalize();
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
  }
}
