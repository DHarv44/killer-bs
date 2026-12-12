import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { PHYSICS_DT } from '../src/core/loop';
import { ctl, heading, launchAt, makeCar, run } from './physicsHelpers';
import { unwrapHeading } from './unwrap';
import { ARCADE } from '../src/physics/handling';

/*
 * Expected ranges start from real-world ballparks for a ~1150 kg, ~400 hp rally
 * car without ABS, shifted for the arcade-sim grip levels (about 1 g on gravel). They guard against regressions,
 * not against tuning: change them deliberately when the feel is retuned.
 */

function stoppingDistance(surface: 'tarmac' | 'gravel' | 'snow'): number {
  const { car, ground } = makeCar(surface);
  launchAt(car, 100 / 3.6);
  const z0 = car.body.pos.z;
  run(car, ground, ctl({ brake: 1 }), 20, () => car.body.vel.length() < 0.3);
  return car.body.pos.z - z0;
}

describe('vehicle physics', () => {
  it('settles on its springs and stays put', () => {
    const { car, ground } = makeCar('gravel');
    run(car, ground, ctl({ handbrake: 1 }), 2);
    expect(car.body.vel.length()).toBeLessThan(0.02);
    expect(car.body.pos.y).toBeGreaterThan(0.4);
    expect(car.body.pos.y).toBeLessThan(0.6);
    for (const w of car.wheels) expect(w.contact).toBe(true);
  });

  it.each([
    ['tarmac', 32, 46],
    ['gravel', 34, 52],
    ['snow', 48, 90], // studded rally tires on packed snow
  ] as const)('stops from 100 km/h on %s in %i–%i m', (surface, lo, hi) => {
    const d = stoppingDistance(surface);
    expect(d).toBeGreaterThan(lo);
    expect(d).toBeLessThan(hi);
  });

  it('needs more room to stop as grip drops: tarmac < gravel < snow', () => {
    expect(stoppingDistance('tarmac')).toBeLessThan(stoppingDistance('gravel'));
    expect(stoppingDistance('gravel')).toBeLessThan(stoppingDistance('snow'));
  });

  it('tops out between 185 and 215 km/h on a flat road', () => {
    const { car, ground } = makeCar('tarmac');
    run(car, ground, ctl({ throttle: 1 }), 60);
    expect(car.speedKmh).toBeGreaterThan(185);
    expect(car.speedKmh).toBeLessThan(215);
    expect(car.drivetrain.gear).toBe(car.spec.gears.length);
  });

  it('gets to 100 km/h on gravel in 3–6 s', () => {
    const { car, ground } = makeCar('gravel');
    const t = run(car, ground, ctl({ throttle: 1 }), 15, () => car.speedKmh >= 100);
    expect(t).toBeGreaterThan(3);
    expect(t).toBeLessThan(6);
  });

  it('drives in a straight line with no steering', () => {
    const { car, ground } = makeCar('gravel');
    run(car, ground, ctl({ throttle: 1 }), 8);
    expect(Math.abs(car.body.pos.x)).toBeLessThan(0.3);
    expect(car.uprightness).toBeGreaterThan(0.99);
  });

  it.each([
    ['right', 1],
    ['left', -1],
  ] as const)('steering %s turns the car to the driver’s %s', (_name, steer) => {
    const { car, ground } = makeCar('gravel');
    launchAt(car, 40 / 3.6);
    // Driver's right = forward × up (in a right-handed, +y up world).
    const fwd = new Vector3(0, 0, 1).applyQuaternion(car.body.quat);
    const right = fwd.clone().cross(new Vector3(0, 1, 0));
    const start = car.body.pos.clone();
    run(car, ground, ctl({ steer, throttle: 0.3 }), 1.5);
    const side = car.body.pos.clone().sub(start).dot(right);
    expect(Math.sign(side)).toBe(steer);
    expect(Math.abs(side)).toBeGreaterThan(2);
    // The visible front wheels point the same way the car turns.
    expect(Math.sign(car.steerAngle)).toBe(steer);
  });

  it.each([
    [40, 50],
    [70, 90],
    [100, 150],
  ])('holds a line under full gas and full lock: from %i km/h, path radius under %i m (gravel)', (kmh, maxR) => {
    // Regression guard for the milestone 1 understeer report: the gas button is
    // all-or-nothing on a phone, so full throttle must still let the car turn.
    const { car, ground } = makeCar('gravel');
    launchAt(car, kmh / 3.6);
    const course = () => Math.atan2(car.body.vel.x, car.body.vel.z);
    run(car, ground, ctl({ steer: 1, throttle: 1 }), 0.5);
    const u = unwrapHeading(course());
    let dist = 0;
    let px = car.body.pos.x;
    let pz = car.body.pos.z;
    run(car, ground, ctl({ steer: 1, throttle: 1 }), 1.5, () => {
      dist += Math.hypot(car.body.pos.x - px, car.body.pos.z - pz);
      px = car.body.pos.x;
      pz = car.body.pos.z;
      u.push(course());
    });
    expect(dist / Math.abs(u.total())).toBeLessThan(maxR);
  });

  it('Arcade turns tighter than Realistic under full gas and full lock, and keeps slides small', () => {
    const ride = (arcade: boolean) => {
      const { car, ground } = makeCar('gravel');
      if (arcade) car.handling = ARCADE;
      launchAt(car, 70 / 3.6);
      const course = () => Math.atan2(car.body.vel.x, car.body.vel.z);
      run(car, ground, ctl({ steer: 1, throttle: 1 }), 0.5);
      const u = unwrapHeading(course());
      let dist = 0;
      let slip = 0;
      let px = car.body.pos.x;
      let pz = car.body.pos.z;
      run(car, ground, ctl({ steer: 1, throttle: 1 }), 1.5, () => {
        dist += Math.hypot(car.body.pos.x - px, car.body.pos.z - pz);
        px = car.body.pos.x;
        pz = car.body.pos.z;
        u.push(course());
        const f = new Vector3(0, 0, 1).applyQuaternion(car.body.quat);
        slip = Math.max(slip, Math.acos(Math.min(1, f.dot(car.body.vel) / car.body.vel.length())));
      });
      return { radius: dist / Math.abs(u.total()), slip };
    };
    const real = ride(false);
    const arc = ride(true);
    expect(arc.radius).toBeLessThan(real.radius * 0.75);
    expect(arc.slip).toBeLessThan(0.25);
  });

  it('Arcade still lets the handbrake swing the car around', () => {
    const { car, ground } = makeCar('gravel');
    car.handling = ARCADE;
    launchAt(car, 50 / 3.6);
    const u = unwrapHeading(heading(car));
    run(car, ground, ctl({ steer: 1, handbrake: 1 }), 1.5, () => {
      u.push(heading(car));
    });
    expect(Math.abs(u.total())).toBeGreaterThan(1.2);
  });

  it('turns much tighter with the handbrake (gravel, 50 km/h, full lock)', () => {
    const radius = (hb: number) => {
      const { car, ground } = makeCar('gravel');
      launchAt(car, 50 / 3.6);
      run(car, ground, ctl({ throttle: 0.3 }), 0.5);
      const u = unwrapHeading(heading(car));
      let dist = 0;
      let px = car.body.pos.x;
      let pz = car.body.pos.z;
      run(car, ground, ctl({ steer: 1, handbrake: hb }), 1.5, () => {
        dist += Math.hypot(car.body.pos.x - px, car.body.pos.z - pz);
        px = car.body.pos.x;
        pz = car.body.pos.z;
        u.push(heading(car));
      });
      expect(car.uprightness).toBeGreaterThan(0.9);
      return dist / Math.abs(u.total());
    };
    const plain = radius(0);
    const pulled = radius(1);
    expect(pulled).toBeLessThan(16);
    expect(pulled).toBeLessThan(plain * 0.6);
  });

  it('holding the brake at a standstill selects reverse and backs up', () => {
    const { car, ground } = makeCar('gravel');
    run(car, ground, ctl({ brake: 1 }), 2);
    expect(car.drivetrain.gear).toBe(-1);
    expect(car.forwardSpeed).toBeLessThan(-1);
    run(car, ground, ctl({ throttle: 1 }), 2);
    expect(car.drivetrain.gear).toBeGreaterThanOrEqual(1);
  });

  it('is deterministic: the same inputs give bit-identical results', () => {
    const drive = () => {
      const { car, ground } = makeCar('gravel');
      for (let i = 0; i < 600; i++) {
        const steer = Math.sin(i * 0.02);
        car.step(PHYSICS_DT, ctl({ throttle: 1, steer, handbrake: i % 200 > 180 ? 1 : 0 }), ground);
      }
      return [...car.body.pos.toArray(), ...car.body.quat.toArray()];
    };
    expect(drive()).toEqual(drive());
  });
});
