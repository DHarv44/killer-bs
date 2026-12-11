import { Vector3 } from 'three';
import { PHYSICS_DT } from '../src/core/loop';
import { GRAYBOX_AWD, type CarSpec } from '../src/physics/carSpec';
import { FlatGround } from '../src/physics/ground';
import { SURFACES, type SurfaceId } from '../src/physics/surface';
import { Vehicle, type Controls } from '../src/physics/vehicle';

export const ctl = (c: Partial<Controls> = {}): Controls => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, ...c });

export function makeCar(surface: SurfaceId = 'gravel', spec: CarSpec = GRAYBOX_AWD) {
  const ground = new FlatGround(SURFACES[surface]);
  const car = new Vehicle(spec);
  car.reset(0, 0.55, 0, 0);
  // Settle on the springs (handbrake, since a held brake at rest selects reverse).
  run(car, ground, ctl({ handbrake: 1 }), 2);
  return { car, ground };
}

export function run(car: Vehicle, ground: FlatGround, c: Controls, seconds: number, each?: () => boolean | void): number {
  const ticks = Math.round(seconds / PHYSICS_DT);
  for (let i = 0; i < ticks; i++) {
    car.step(PHYSICS_DT, c, ground);
    if (each && each() === true) return (i + 1) * PHYSICS_DT;
  }
  return seconds;
}

/** Give the car a forward speed (m/s) along its heading, in a sensible gear. */
export function launchAt(car: Vehicle, speed: number): void {
  const fwd = new Vector3(0, 0, 1).applyQuaternion(car.body.quat);
  car.body.vel.copy(fwd).multiplyScalar(speed);
  for (const w of car.wheels) w.spinAngle = 0;
  const spec = car.spec;
  // Pick the gear the automatic box would be in.
  for (let g = 1; g <= spec.gears.length; g++) {
    const rpm = (speed / spec.wheelRadius) * spec.gears[g - 1] * spec.finalDrive * (60 / (2 * Math.PI));
    car.drivetrain.gear = g;
    car.drivetrain.rpm = rpm;
    if (rpm < spec.upshiftRpm) break;
  }
}

export const heading = (car: Vehicle): number => {
  const f = new Vector3(0, 0, 1).applyQuaternion(car.body.quat);
  return Math.atan2(f.x, f.z);
};
