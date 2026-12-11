/**
 * Car parameters. Body frame: +z forward, +y up, so +x is the driver's LEFT (right-handed); origin at the center of mass.
 * Numbers are informed guesses for a ~1150 kg, ~400 hp Group B-style car.
 */
export interface CarSpec {
  name: string;
  mass: number;
  inertia: [number, number, number]; // pitch (x), yaw (y), roll (z), kg·m²
  halfExtents: [number, number, number]; // collision box around the center of mass
  bodyOffsetY: number; // collision box center relative to center of mass
  wheelbase: number;
  frontAxle: number; // z of front axle
  track: number;
  mountY: number; // suspension top, relative to center of mass
  restLength: number;
  wheelRadius: number;
  springK: number; // N/m per wheel
  damperBump: number; // N·s/m
  damperRebound: number;
  antiRoll: number; // N/m of compression difference per axle
  forceLift: number; // tire forces applied this far above the contact patch (rollover tuning)
  maxSteer: number; // rad at standstill
  steerSpeedFalloff: number; // m/s; lock shrinks as maxSteer / (1 + v / falloff)
  steerRate: number; // rad/s the rack can move
  caster: number; // self-aligning toward travel direction when no steering is held
  steerRelative: number; // 0..1: at speed, input sets front slip angle instead of a fixed lock
  steerSlipGain: number; // full input = this × the surface's peak slip angle
  torqueCurve: [number, number][]; // [rpm, Nm]
  idleRpm: number;
  redline: number;
  upshiftRpm: number;
  downshiftRpm: number;
  launchRpm: number;
  gears: number[];
  reverseRatio: number;
  finalDrive: number;
  driveEfficiency: number;
  engineBrake: number; // Nm at redline, off throttle
  shiftTime: number; // s without drive during a shift
  frontDriveShare: number; // 0 = RWD, 1 = FWD, between = AWD split
  frontSideGripUnderPower: number; // side grip kept when the front wheels start to spin
  rearSideGripUnderPower: number; // lower than front = the tail steps out on throttle
  brakeForce: number; // N total at full pedal
  brakeFront: number; // share of brake on the front axle
  handbrakeForce: number; // N per rear wheel; above grip the wheel locks
  dragArea: number; // Cd·A, m²
}

export const GRAYBOX_AWD: CarSpec = {
  name: 'Graybox AWD',
  mass: 1150,
  inertia: [1700, 1900, 520],
  halfExtents: [0.88, 0.42, 2.05],
  bodyOffsetY: 0.12,
  wheelbase: 2.5,
  frontAxle: 1.22,
  track: 1.56,
  mountY: 0.05,
  restLength: 0.3,
  wheelRadius: 0.32,
  springK: 36000,
  damperBump: 2600,
  damperRebound: 3600,
  antiRoll: 14000,
  forceLift: 0.22,
  maxSteer: 0.56,
  steerSpeedFalloff: 17,
  steerRate: 5.5,
  caster: 0.7,
  steerRelative: 1,
  steerSlipGain: 1.3,
  torqueCurve: [
    [1000, 180],
    [2500, 290],
    [4000, 460],
    [5500, 520],
    [7000, 470],
    [7800, 400],
  ],
  idleRpm: 1000,
  redline: 7800,
  upshiftRpm: 7300,
  downshiftRpm: 3800,
  launchRpm: 4800,
  gears: [3.3, 2.25, 1.68, 1.32, 1.06],
  reverseRatio: 3.4,
  finalDrive: 4.3,
  driveEfficiency: 0.85,
  engineBrake: 90,
  shiftTime: 0.16,
  frontDriveShare: 0.4,
  frontSideGripUnderPower: 0.92,
  rearSideGripUnderPower: 0.85,
  brakeForce: 12500,
  brakeFront: 0.62,
  handbrakeForce: 6000,
  dragArea: 0.8,
};
