import { Quaternion, Vector3 } from 'three';
import type { Vehicle } from '../physics/vehicle';
import { spectatorLat, tauFor, type Spectator } from '../stage/crowd';
import type { Track } from '../stage/track';

export type IncidentTier = 'close' | 'minor' | 'massive';

/** A spectator incident: what the broadcast needs to replay it with real physics. */
export interface Incident {
  t: number; // stage clock, s
  s: number;
  tier: IncidentTier;
  /** Spectators struck (empty for a close call: the nearest one). */
  ids: number[];
  /** Contact point and the car's velocity there, world frame. */
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
}

const PERSON_MASS = 75; // kg
const PERSON_RADIUS = 0.28; // m
const CLOSE = 1.4; // m of clearance that counts as a close call
const RESTITUTION = 0.15;

const _p = new Vector3();
const _l = new Vector3();
const _qi = new Quaternion();
const _n = new Vector3();
const _v = new Vector3();
const _j = new Vector3();

/** World position of a spectator at a lateral offset (+ = left of travel). */
export function spectatorPos(track: Track, p: Spectator, lat: number, out: Vector3): Vector3 {
  const i = track.indexAt(p.s);
  return out.set(track.x[i] + track.tz[i] * lat, track.y[i], track.z[i] - track.tx[i] * lat);
}

/**
 * Checks the car against nearby spectators every tick. A hit passes real
 * momentum between a 75 kg person and the car at the contact point (the car
 * barely notices; the person is flung). Close calls are logged once the car
 * has gone past.
 */
export class CrowdSim {
  readonly incidents: Incident[] = [];
  private hit = new Set<number>();
  private nearest = new Map<number, { gap: number; t: number }>();
  private pending: Incident | null = null;
  private lo = 0;

  constructor(
    private crowd: Spectator[],
    private track: Track,
    /** Who is driving: spectators react a little differently to every car. */
    private car: number,
  ) {}

  step(car: Vehicle, s: number, t: number): void {
    const crowd = this.crowd;
    if (crowd.length === 0) return;
    while (this.lo < crowd.length && crowd[this.lo].s < s - 30) this.flush(crowd[this.lo++].id);
    const b = car.body;
    const he = car.spec.halfExtents;
    const speed = Math.max(0, car.forwardSpeed);
    _qi.copy(b.quat).invert();
    for (let k = this.lo; k < crowd.length && crowd[k].s < s + 14; k++) {
      const p = crowd[k];
      if (this.hit.has(p.id)) continue;
      spectatorPos(this.track, p, spectatorLat(p, tauFor(p, s, speed), this.car), _p);
      _p.y += 0.9; // the middle of a standing person
      _l.subVectors(_p, b.pos).applyQuaternion(_qi);
      _l.y -= car.spec.bodyOffsetY;
      // Clearance from the car body (a box) to the person (a vertical capsule).
      const dx = Math.max(0, Math.abs(_l.x) - he[0]);
      const dz = Math.max(0, Math.abs(_l.z) - he[2]);
      const dy = Math.max(0, Math.abs(_l.y) - he[1] - 0.6);
      const gap = Math.hypot(dx, dy, dz) - PERSON_RADIUS;
      if (gap > 0) {
        if (gap < CLOSE) {
          const was = this.nearest.get(p.id);
          if (!was || gap < was.gap) this.nearest.set(p.id, { gap, t });
        }
        continue;
      }
      this.strike(car, p, t, s);
    }
    if (this.pending && t - this.pending.t > 1.2) this.commit();
  }

  /** End of the run: log anything still open. */
  finish(): void {
    for (const id of [...this.nearest.keys()]) this.flush(id);
    if (this.pending) this.commit();
  }

  private strike(car: Vehicle, p: Spectator, t: number, s: number): void {
    const b = car.body;
    this.hit.add(p.id);
    this.nearest.delete(p.id);
    b.velocityAt(_p, _v);
    // Push direction: from the car's center out through the contact point, flattened.
    _n.subVectors(_p, b.pos).setY(0).normalize();
    const vn = Math.max(0, _v.dot(_n));
    // Two-body impulse along the normal (person treated as a free point mass).
    const jn = ((1 + RESTITUTION) * vn) / (1 / PERSON_MASS + b.invMassAlong(_p, _n));
    b.applyImpulse(_j.copy(_n).multiplyScalar(-jn), _p);
    const kmh = _v.length() * 3.6;
    const inc = this.pending;
    if (inc && t - inc.t < 1.2) {
      inc.ids.push(p.id);
      if (inc.ids.length >= 2 || kmh > 110) inc.tier = 'massive';
      return;
    }
    if (inc) this.commit();
    this.pending = {
      t,
      s,
      tier: kmh > 110 ? 'massive' : 'minor',
      ids: [p.id],
      px: _p.x,
      py: _p.y,
      pz: _p.z,
      vx: _v.x,
      vy: _v.y,
      vz: _v.z,
    };
  }

  private commit(): void {
    this.incidents.push(this.pending!);
    this.pending = null;
  }

  /** A spectator the car has passed: if it came close, log a close call. */
  private flush(id: number): void {
    const near = this.nearest.get(id);
    if (near === undefined) return;
    this.nearest.delete(id);
    const p = this.crowd[id];
    // Only the closest shave in a moment counts; the clip shows them diving clear.
    if (this.incidents.some((i) => Math.abs(near.t - i.t) < 4)) return;
    const pos = spectatorPos(this.track, p, p.lat, _p);
    this.incidents.push({ t: near.t, s: p.s, tier: 'close', ids: [id], px: pos.x, py: pos.y + 0.9, pz: pos.z, vx: 0, vy: 0, vz: 0 });
  }
}
