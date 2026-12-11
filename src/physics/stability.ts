import { Vector3 } from 'three';
import { clamp } from '../core/math';
import type { CarSpec } from './carSpec';
import type { Handling } from './handling';
import type { RigidBody } from './rigidBody';

const GRAVITY = 9.81;
const SLIP_STIFFNESS = 25; // 1/s²: how hard slides wider than maxBodySlip are straightened
const DRIFT_STIFFNESS = 9; // 1/s²: how firmly an AI car is held at its chosen slide angle
const DRIFT_DAMPING = 2.5; // 1/s
const _up = new Vector3();
const _fwd = new Vector3();
const _right = new Vector3();
const _t = new Vector3();
const _w = new Vector3();

/**
 * Arcade stability system. It works like a strong stability control: rotation
 * beyond what the steering asks for is pulled back, too-wide slides are
 * straightened, and the body is kept level. It never adds throttle or steering,
 * so the player still drives. Does nothing in Realistic mode.
 */
export function applyStability(
  body: RigidBody,
  spec: CarSpec,
  h: Handling,
  steerAngle: number,
  grip: number,
  grounded: boolean,
  handbrake: number,
): void {
  if (h.yawControl === 0 && h.rollControl === 0 && h.downforce === 0 && !h.driftAngle) return;
  body.toWorldDir(_up.set(0, 1, 0), _up);
  body.toWorldDir(_fwd.set(0, 0, 1), _fwd);
  body.toWorldDir(_right.set(-1, 0, 0), _right);
  const vLong = body.vel.dot(_fwd);
  const speed = body.vel.length();

  if (h.downforce > 0) body.addForce(_t.copy(_up).multiplyScalar(-h.downforce * speed * speed));

  if (h.rollControl > 0) {
    // Lean back toward upright, and damp pitch and roll (not yaw).
    _t.crossVectors(_up, _w.set(0, 1, 0)).multiplyScalar(spec.mass * GRAVITY * 0.8 * h.rollControl);
    _w.copy(body.angVel).addScaledVector(_up, -body.angVel.dot(_up));
    _t.addScaledVector(_w, -spec.inertia[0] * 2.5 * h.rollControl);
    body.addTorque(_t);
  }

  if (h.yawControl === 0 || !grounded || vLong < 5) return;
  const fade = clamp((vLong - 5) / 7, 0, 1);
  const yawInertia = spec.inertia[1];
  const yaw = body.angVel.dot(_up); // + = nose swinging left
  // What the steering asks for (kinematic yaw rate), capped by available grip.
  const maxYaw = (grip * GRAVITY) / Math.max(vLong, 1);
  const wanted = clamp((-vLong * Math.tan(steerAngle)) / spec.wheelbase, -maxYaw, maxYaw);
  const over = Math.abs(yaw) > Math.abs(wanted) || Math.sign(yaw) !== Math.sign(wanted);
  // The handbrake is how the player asks for rotation: mostly let it happen.
  const drifting = !!h.driftAngle && Math.abs(h.driftAngle) > 0.02;
  const gain = (drifting ? 0.15 : over ? 1 : h.yawAssistTurnIn) * (1 - 0.85 * handbrake);
  let torque = (wanted - yaw) * yawInertia * h.yawControl * gain;

  // Body slip: angle between the nose and the direction of travel (+ = sliding to the right).
  const beta = Math.atan2(body.vel.dot(_right), Math.max(0.5, vLong));
  const excess = Math.abs(beta) - h.maxBodySlip;
  if (excess > 0 && handbrake < 0.5) torque -= Math.sign(beta) * excess * yawInertia * SLIP_STIFFNESS;
  // AI drift: hold the slide angle the driver is asking for, damped so it doesn't swing.
  if (drifting) torque += ((h.driftAngle! - beta) * DRIFT_STIFFNESS - (yaw - wanted) * DRIFT_DAMPING) * yawInertia;

  body.addTorque(_t.copy(_up).multiplyScalar(torque * fade));
}
