import type { CarSpec } from './carSpec';

const RPM_PER_RADS = 60 / (2 * Math.PI);

/** Engine + automatic gearbox. Gear 0 = neutral, -1 = reverse. */
export class Drivetrain {
  rpm: number;
  gear = 1;
  private shiftTimer = 0;

  constructor(private spec: CarSpec) {
    this.rpm = spec.idleRpm;
  }

  reset(): void {
    this.rpm = this.spec.idleRpm;
    this.gear = 1;
    this.shiftTimer = 0;
  }

  get shifting(): boolean {
    return this.shiftTimer > 0;
  }

  ratio(gear = this.gear): number {
    if (gear === -1) return -this.spec.reverseRatio;
    if (gear === 0) return 0;
    return this.spec.gears[gear - 1];
  }

  torqueAt(rpm: number): number {
    const c = this.spec.torqueCurve;
    if (rpm <= c[0][0]) return c[0][1];
    for (let i = 1; i < c.length; i++) {
      if (rpm <= c[i][0]) {
        const t = (rpm - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
        return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t;
      }
    }
    return c[c.length - 1][1];
  }

  /**
   * Advance one step. `wheelSpeed` is the forward speed (m/s) of the driven wheels.
   * Returns the total drive force at the contact patches (N, signed).
   */
  update(dt: number, throttle: number, wheelSpeed: number): number {
    const s = this.spec;
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    const ratio = this.ratio();
    const overall = ratio * s.finalDrive;
    const wheelRpm = Math.abs((wheelSpeed / s.wheelRadius) * overall * RPM_PER_RADS);

    // A slipping clutch lets the engine rev above wheel speed in first and reverse.
    const clutchRpm = s.idleRpm + throttle * (s.launchRpm - s.idleRpm);
    const target = this.gear === 1 || this.gear === -1 ? Math.max(wheelRpm, clutchRpm) : Math.max(wheelRpm, s.idleRpm);
    // Engine inertia: rpm follows the target quickly but not instantly.
    this.rpm += (target - this.rpm) * Math.min(1, dt * 18);

    this.autoShift(wheelSpeed);

    if (this.shiftTimer > 0 || this.gear === 0) return 0;
    let torque = this.torqueAt(this.rpm) * throttle - s.engineBrake * (1 - throttle) * (this.rpm / s.redline);
    if (this.rpm >= s.redline) torque = Math.min(torque, 0);
    // Engine braking must not push a stopped car backwards.
    if (throttle === 0 && Math.abs(wheelSpeed) < 1) torque = 0;
    return (torque * overall * s.driveEfficiency) / s.wheelRadius;
  }

  private autoShift(wheelSpeed: number): void {
    const s = this.spec;
    if (this.gear < 1 || this.shiftTimer > 0) return;
    if (this.rpm > s.upshiftRpm && this.gear < s.gears.length && wheelSpeed > 0) {
      this.gear++;
      this.shiftTimer = s.shiftTime;
      return;
    }
    if (this.gear > 1 && this.rpm < s.downshiftRpm) {
      const lowerRpm = this.rpm * (this.ratio(this.gear - 1) / this.ratio());
      if (lowerRpm < s.upshiftRpm - 600) {
        this.gear--;
        this.shiftTimer = s.shiftTime * 0.6;
      }
    }
  }

  setReverse(on: boolean): void {
    if (on && this.gear !== -1) {
      this.gear = -1;
      this.shiftTimer = this.spec.shiftTime;
    } else if (!on && this.gear === -1) {
      this.gear = 1;
      this.shiftTimer = this.spec.shiftTime;
    }
  }
}
