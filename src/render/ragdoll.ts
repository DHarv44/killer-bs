import { Quaternion, Vector3 } from 'three';

/**
 * A struck spectator: nine point masses (head, chest, pelvis, hands, knees,
 * feet) held together by distance limits, falling under gravity, colliding
 * with the ground and with the car's body box. Position-based (Verlet)
 * dynamics at 240 Hz: the car's real motion at the contact throws the body,
 * which can roll over the bonnet and roof or be flung clear.
 */
export const HEAD = 0;
export const CHEST = 1;
export const PELVIS = 2;
const N = 9;
// [a, b, min, max]: rigid bones have min = max; joints get a range.
const LINKS: [number, number, number, number][] = [
  [0, 1, 0.3, 0.3], // neck
  [1, 2, 0.5, 0.5], // spine
  [0, 2, 0.62, 0.82], // keeps the head on the spine
  [1, 3, 0.25, 0.62], // arms (shoulder to hand, elbow free)
  [1, 4, 0.25, 0.62],
  [2, 5, 0.44, 0.44], // thighs
  [2, 6, 0.44, 0.44],
  [5, 7, 0.44, 0.44], // shins
  [6, 8, 0.44, 0.44],
  [2, 7, 0.35, 0.88], // knee bends one way-ish: limits the fold
  [2, 8, 0.35, 0.88],
  [5, 6, 0.12, 0.55], // legs stay roughly together
  [3, 2, 0.2, 1.05],
  [4, 2, 0.2, 1.05],
];
/** Standing pose relative to the feet center, facing +z. */
const STAND: [number, number, number][] = [
  [0, 1.62, 0],
  [0, 1.32, 0],
  [0, 0.86, 0],
  [-0.3, 0.9, 0.05],
  [0.3, 0.9, 0.05],
  [-0.11, 0.44, 0.02],
  [0.11, 0.44, 0.02],
  [-0.11, 0.06, 0],
  [0.11, 0.06, 0],
];
export const SEGMENTS: [number, number, number][] = [
  // [a, b, thickness]
  [1, 2, 0.4],
  [1, 3, 0.12],
  [1, 4, 0.12],
  [2, 5, 0.16],
  [2, 6, 0.16],
  [5, 7, 0.15],
  [6, 8, 0.15],
];

const DT = 1 / 240;
const G = 9.81;
const R = 0.09; // particle radius
// Bonnet slope: the top of the nose sits this much lower than the roof line,
// rising over the front 0.9 m. Plane normal (up and forward).
const NOSE_DROP = 0.6;
const CH_LEN = 0.9;
const CH_NY = CH_LEN / Math.hypot(CH_LEN, NOSE_DROP);
const CH_NZ = NOSE_DROP / Math.hypot(CH_LEN, NOSE_DROP);

/** What the ragdoll collides with each step. */
export interface RagdollWorld {
  height(x: number, z: number): number;
  /** Car pose and velocity at stage time t (own clock of the striking car). */
  car(t: number, pos: Vector3, quat: Quaternion, vel: Vector3): boolean;
  /** Car body half extents and center offset in body y. */
  half: [number, number, number];
  offsetY: number;
}

const _l = new Vector3();
const _qi = new Quaternion();
const _cp = new Vector3();
const _cq = new Quaternion();
const _cv = new Vector3();
const _d = new Vector3();

export class Ragdoll {
  readonly p = new Float32Array(N * 3);
  private q = new Float32Array(N * 3);
  t: number;
  /** Seconds the body has been nearly still. */
  rest = 0;
  standing = 0;

  constructor(
    readonly t0: number,
    private at: Vector3,
    private yaw: number,
    private world: RagdollWorld,
    /** Gets back up once still (a minor hit). */
    readonly recovers: boolean,
  ) {
    this.t = t0;
    this.reset();
  }

  reset(): void {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    for (let i = 0; i < N; i++) {
      const [x, y, z] = STAND[i];
      const o = i * 3;
      this.p[o] = this.at.x + x * c + z * s;
      this.p[o + 1] = this.at.y + y;
      this.p[o + 2] = this.at.z - x * s + z * c;
    }
    this.q.set(this.p);
    this.t = this.t0;
    this.rest = 0;
    this.standing = 0;
  }

  /** Step to the car's own stage time `t`, replaying from the hit if time went back. */
  advanceTo(t: number): void {
    if (t < this.t - 0.02) this.reset();
    let guard = 0;
    while (this.t + DT <= t && guard++ < 2400) {
      this.step();
      this.t += DT;
    }
  }

  private step(): void {
    const p = this.p;
    const q = this.q;
    let motion = 0;
    for (let i = 0; i < N * 3; i += 3) {
      const vx = (p[i] - q[i]) * 0.999;
      const vy = (p[i + 1] - q[i + 1]) * 0.999 - G * DT * DT;
      const vz = (p[i + 2] - q[i + 2]) * 0.999;
      q[i] = p[i];
      q[i + 1] = p[i + 1];
      q[i + 2] = p[i + 2];
      p[i] += vx;
      p[i + 1] += vy;
      p[i + 2] += vz;
      motion += Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
    }
    const carHere = this.world.car(this.t, _cp, _cq, _cv);
    if (carHere) _qi.copy(_cq).invert();
    for (let it = 0; it < 6; it++) {
      for (const [a, b, lo, hi] of LINKS) this.link(a, b, lo, hi);
      for (let i = 0; i < N; i++) {
        if (carHere) this.carCollide(i, it === 0);
        this.ground(i);
      }
    }
    if (this.recovers) this.getUp(motion);
  }

  private link(a: number, b: number, lo: number, hi: number): void {
    const p = this.p;
    const ao = a * 3;
    const bo = b * 3;
    const dx = p[bo] - p[ao];
    const dy = p[bo + 1] - p[ao + 1];
    const dz = p[bo + 2] - p[ao + 2];
    const d = Math.hypot(dx, dy, dz) || 1e-6;
    const target = d < lo ? lo : d > hi ? hi : d;
    if (target === d) return;
    const k = (0.5 * (d - target)) / d;
    p[ao] += dx * k;
    p[ao + 1] += dy * k;
    p[ao + 2] += dz * k;
    p[bo] -= dx * k;
    p[bo + 1] -= dy * k;
    p[bo + 2] -= dz * k;
  }

  private ground(i: number): void {
    const p = this.p;
    const q = this.q;
    const o = i * 3;
    const h = this.world.height(p[o], p[o + 2]) + R;
    if (p[o + 1] >= h) return;
    p[o + 1] = h;
    // Friction: dirt and grass scrub most of the sliding speed.
    q[o] = p[o] - (p[o] - q[o]) * 0.55;
    q[o + 2] = p[o + 2] - (p[o + 2] - q[o + 2]) * 0.55;
    if (q[o + 1] < p[o + 1]) q[o + 1] = p[o + 1] + (q[o + 1] - p[o + 1]) * -0.1;
  }

  /** Push a particle out of the car's body box; it picks up the car's surface speed. */
  private carCollide(i: number, friction: boolean): void {
    const p = this.p;
    const q = this.q;
    const o = i * 3;
    const [hx, hy, hz] = this.world.half;
    _l.set(p[o] - _cp.x, p[o + 1] - _cp.y, p[o + 2] - _cp.z).applyQuaternion(_qi);
    _l.y -= this.world.offsetY;
    const px = hx + R - Math.abs(_l.x);
    const py = hy + R - Math.abs(_l.y);
    const pz = hz + R - Math.abs(_l.z);
    if (px <= 0 || py <= 0 || pz <= 0) return;
    // The nose is a wedge, not a wall: a low bumper and a sloping bonnet, so
    // a person struck at the shins folds onto it and rolls up and over.
    const pc = R - (CH_NY * _l.y + CH_NZ * (_l.z - hz) - CH_NY * (hy - NOSE_DROP));
    if (pc <= 0) return;
    _d.set(0, 0, 0);
    const m = Math.min(px, py, pz, pc);
    if (m === pc) _d.set(0, CH_NY * pc, CH_NZ * pc);
    else if (m === py) _d.y = Math.sign(_l.y || 1) * py;
    else if (m === px) _d.x = Math.sign(_l.x) * px;
    else _d.z = Math.sign(_l.z) * pz;
    _d.applyQuaternion(_cq);
    p[o] += _d.x;
    p[o + 1] += _d.y;
    p[o + 2] += _d.z;
    // Velocity: at least the car's along the push direction, and dragged
    // part of the way to its surface speed (sheet metal is not ice).
    const n = _d.normalize();
    const vx = (p[o] - q[o]) / DT;
    const vy = (p[o + 1] - q[o + 1]) / DT;
    const vz = (p[o + 2] - q[o + 2]) / DT;
    const vn = vx * n.x + vy * n.y + vz * n.z;
    const cn = _cv.x * n.x + _cv.y * n.y + _cv.z * n.z;
    let nx = vx;
    let ny = vy;
    let nz = vz;
    if (vn < cn) {
      const add = cn - vn;
      nx += n.x * add;
      ny += n.y * add;
      nz += n.z * add;
    }
    if (friction) {
      // Paint and glass are slippery: a little drag along the surface, once per step.
      nx += (_cv.x - nx) * 0.04;
      ny += (_cv.y - ny) * 0.04;
      nz += (_cv.z - nz) * 0.04;
    }
    q[o] = p[o] - nx * DT;
    q[o + 1] = p[o + 1] - ny * DT;
    q[o + 2] = p[o + 2] - nz * DT;
  }

  /** A minor hit: once still for a moment, they pick themselves up. */
  private getUp(motion: number): void {
    this.rest = motion < 0.004 ? this.rest + DT : 0;
    if (this.rest < 2.2 && this.standing === 0) return;
    this.standing = Math.min(1, this.standing + DT / 1.4);
    const p = this.p;
    const fx = (p[21] + p[24]) / 2;
    const fz = (p[23] + p[26]) / 2;
    const fy = this.world.height(fx, fz);
    const k = 0.04 * this.standing;
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      const [x, y, z] = STAND[i];
      p[o] += (fx + x - p[o]) * k;
      p[o + 1] += (fy + y - p[o + 1]) * k;
      p[o + 2] += (fz + z - p[o + 2]) * k;
      this.q[o] = p[o];
      this.q[o + 1] = p[o + 1];
      this.q[o + 2] = p[o + 2];
    }
  }
}
