import { Vector3 } from 'three';
import type { CarSpec } from './carSpec';
import { newGroundSample, type Ground } from './ground';
import type { RigidBody } from './rigidBody';
import { tuneSurface, type Handling } from './handling';
import { SURFACES, type Surface } from './surface';
import { solveTire, type TireInput, type TireOutput } from './tire';

const _mountW = new Vector3();
const _up = new Vector3();
const _fwd = new Vector3();
const _right = new Vector3();
const _vc = new Vector3();
const _f = new Vector3();
const _p = new Vector3();
const _tire: TireOutput = { fx: 0, fy: 0, slip: 0, spin: 0 };
const _gs = newGroundSample();
const _in: TireInput = {
  load: 0,
  vLong: 0,
  vLat: 0,
  drive: 0,
  brake: 0,
  locked: false,
  surface: SURFACES.gravel,
  sideGripUnderPower: 0.9,
  gripFactor: 1,
};
const RAY_MIN_DOWN = 0.35; // wheel rays ignored when the car is on its side

/** One corner: raycast suspension plus tire. State is read by rendering and effects. */
export class Wheel {
  readonly mount: Vector3;
  readonly contactPoint = new Vector3();
  readonly normal = new Vector3(0, 1, 0);
  contact = false;
  compression = 0;
  private prevCompression = 0;
  load = 0;
  steer = 0;
  slip = 0;
  spin = 0;
  spinAngle = 0;
  surface: Surface = SURFACES.gravel;

  constructor(readonly front: boolean, readonly left: boolean, spec: CarSpec) {
    const z = front ? spec.frontAxle : spec.frontAxle - spec.wheelbase;
    const x = (left ? 0.5 : -0.5) * spec.track; // +x is the driver's left
    this.mount = new Vector3(x, spec.mountY, z);
  }

  /** Raycast along the body's down axis against the heightfield. */
  probe(body: RigidBody, ground: Ground, spec: CarSpec): void {
    body.toWorldPoint(this.mount, _mountW);
    body.toWorldDir(_up.set(0, 1, 0), _up);
    const downY = -_up.y;
    const maxLen = spec.restLength + spec.wheelRadius;
    this.contact = false;
    if (downY > -RAY_MIN_DOWN) {
      this.compression = 0;
      this.prevCompression = 0;
      return;
    }
    let t = (_mountW.y - ground.height(_mountW.x, _mountW.z)) / -downY;
    for (let i = 0; i < 2; i++) {
      const px = _mountW.x - _up.x * t;
      const pz = _mountW.z - _up.z * t;
      t = (_mountW.y - ground.height(px, pz)) / -downY;
    }
    if (t > maxLen || t < -0.5) {
      this.compression = 0;
      this.prevCompression = 0;
      return;
    }
    this.contact = true;
    this.compression = maxLen - t;
    this.contactPoint.copy(_mountW).addScaledVector(_up, -t);
    ground.sample(this.contactPoint.x, this.contactPoint.z, _gs);
    this.normal.set(_gs.nx, _gs.ny, _gs.nz);
    this.surface = _gs.surface;
  }

  /** Spring + damper force along the body up axis. Returns the load (N). */
  suspensionForce(dt: number, spec: CarSpec, antiRoll: number): number {
    if (!this.contact) return 0;
    const compVel = (this.compression - this.prevCompression) / dt;
    this.prevCompression = this.compression;
    const c = compVel > 0 ? spec.damperBump : spec.damperRebound;
    let f = spec.springK * this.compression + c * compVel + antiRoll;
    const bumpStart = spec.restLength * 0.85;
    if (this.compression > bumpStart) f += spec.springK * 6 * (this.compression - bumpStart);
    return Math.max(0, f);
  }

  /** Apply suspension and tire forces to the body. */
  apply(
    body: RigidBody,
    spec: CarSpec,
    load: number,
    drive: number,
    brake: number,
    locked: boolean,
    sideGripUnderPower: number,
    handling: Handling,
    gripFactor: number,
    dt: number,
  ): void {
    if (!this.contact) {
      this.slip = 0;
      this.spin = 0;
      return;
    }
    body.toWorldDir(_up.set(0, 1, 0), _up);
    _f.copy(_up).multiplyScalar(load);
    body.addForceAtPoint(_f, this.contactPoint);

    // Tire frame on the ground plane.
    body.toWorldDir(_fwd.set(-Math.sin(this.steer), 0, Math.cos(this.steer)), _fwd);
    _fwd.addScaledVector(this.normal, -_fwd.dot(this.normal)).normalize();
    _right.crossVectors(this.normal, _fwd);
    body.velocityAt(this.contactPoint, _vc);
    const vLong = _vc.dot(_fwd);
    const vLat = _vc.dot(_right);

    const surface = tuneSurface(this.surface, handling);
    const roll = Math.min(surface.rolling * load, Math.abs(vLong) * 3000) * Math.sign(vLong);
    _in.load = load;
    _in.vLong = vLong;
    _in.vLat = vLat;
    _in.drive = drive - roll;
    _in.brake = brake;
    _in.locked = locked;
    _in.surface = surface;
    _in.sideGripUnderPower = sideGripUnderPower;
    _in.gripFactor = gripFactor;
    solveTire(_in, _tire);
    _f.copy(_fwd).multiplyScalar(_tire.fx).addScaledVector(_right, _tire.fy);
    _p.copy(this.contactPoint).addScaledVector(_up, spec.forceLift);
    body.addForceAtPoint(_f, _p);

    this.slip = _tire.slip;
    this.spin = _tire.spin;
    const roll2 = locked ? 0 : vLong / spec.wheelRadius + _tire.spin * 30;
    this.spinAngle += roll2 * dt;
  }
}
