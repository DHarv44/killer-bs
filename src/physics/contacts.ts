import { Vector3 } from 'three';
import type { CarSpec } from './carSpec';
import { newGroundSample, type Ground, type Obstacles } from './ground';
import type { RigidBody } from './rigidBody';

const _p = new Vector3();
const _n = new Vector3();
const _v = new Vector3();
const _t = new Vector3();
const _j = new Vector3();
const _gs = newGroundSample();

/** Solve one contact with restitution and Coulomb friction. Returns the normal impulse. */
function resolve(body: RigidBody, p: Vector3, n: Vector3, e: number, mu: number): number {
  body.velocityAt(p, _v);
  const vn = _v.dot(n);
  if (vn >= 0) return 0;
  const jn = (-(1 + e) * vn) / body.invMassAlong(p, n);
  _j.copy(n).multiplyScalar(jn);
  body.applyImpulse(_j, p);
  body.velocityAt(p, _v);
  _t.copy(_v).addScaledVector(n, -_v.dot(n));
  const vt = _t.length();
  if (vt > 1e-4) {
    _t.multiplyScalar(1 / vt);
    const jt = Math.min(vt / body.invMassAlong(p, _t), mu * jn);
    body.applyImpulse(_j.copy(_t).multiplyScalar(-jt), p);
  }
  return jn;
}

/** Body corners vs terrain (roofs and bumpers hitting the ground). Returns total impulse. */
export function bodyGroundContacts(body: RigidBody, ground: Ground, corners: Vector3[]): number {
  let total = 0;
  for (const c of corners) {
    body.toWorldPoint(c, _p);
    const h = ground.height(_p.x, _p.z);
    if (_p.y >= h) continue;
    ground.sample(_p.x, _p.z, _gs);
    _n.set(_gs.nx, _gs.ny, _gs.nz);
    const pen = (h - _p.y) * _gs.ny;
    total += resolve(body, _p, _n, 0.15, 0.5);
    body.pos.addScaledVector(_n, pen * 0.35);
  }
  return total;
}

const CIRCLES = [-1.35, 0, 1.35];
const CAR_RADIUS = 0.95;

/** Car footprint (three circles along its length) vs round obstacles such as tree trunks. */
export function obstacleContacts(body: RigidBody, obstacles: Obstacles): number {
  let total = 0;
  body.toWorldDir(_t.set(0, 0, 1), _t);
  const fx = _t.x;
  const fz = _t.z;
  const len = Math.hypot(fx, fz) || 1;
  for (const off of CIRCLES) {
    const cx = body.pos.x + (fx / len) * off;
    const cz = body.pos.z + (fz / len) * off;
    obstacles.near(cx, cz, CAR_RADIUS, (ox, oz, or) => {
      const dx = cx - ox;
      const dz = cz - oz;
      const d = Math.hypot(dx, dz);
      const minD = CAR_RADIUS + or;
      if (d >= minD || d < 1e-4) return;
      _n.set(dx / d, 0, dz / d);
      _p.set(ox + _n.x * or, body.pos.y, oz + _n.z * or);
      total += resolve(body, _p, _n, 0.2, 0.35);
      body.pos.addScaledVector(_n, (minD - d) * 0.8);
    });
  }
  return total;
}

export function bodyCorners(spec: CarSpec): Vector3[] {
  const [hx, hy, hz] = spec.halfExtents;
  const out: Vector3[] = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) out.push(new Vector3(sx * hx, spec.bodyOffsetY + sy * hy, sz * hz));
  out.push(new Vector3(0, spec.bodyOffsetY + hy + 0.35, -0.3)); // roof
  return out;
}
