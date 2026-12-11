import { PerspectiveCamera, Vector3 } from 'three';
import { clamp, damp, wrapAngle } from '../core/math';
import type { Ground, Obstacles } from '../physics/ground';
import type { CarMesh } from './carMesh';

/**
 * Third-person chase camera. Yaw lags the car (so slides read), field of view
 * widens with speed, and it never sinks into the ground or a tree. The look
 * target sits ahead of and above the car, so the car rides below screen center
 * and the road ahead stays clear of the thumbs.
 */
export interface ChaseSettings {
  distance: number;
  height: number;
  lookAhead: number;
  lookHeight: number;
  yawRate: number; // 1/s
  fovMin: number;
  fovMax: number;
}

export const CHASE_DEFAULT: ChaseSettings = {
  distance: 5.4,
  height: 1.75,
  lookAhead: 4,
  lookHeight: 0.6,
  yawRate: 4,
  fovMin: 64,
  fovMax: 84,
};

const _fwd = new Vector3();
const _target = new Vector3();
const _desired = new Vector3();
const MAX_YAW_RATE = 2.4; // rad/s the camera may swing

export class ChaseCam {
  readonly camera = new PerspectiveCamera(65, 16 / 9, 0.2, 450) // far ≈ fog end: chunks past it are culled;
  private yaw = 0;
  private height = 0;
  private ready = false;
  private pull = 0;
  private t = 0;
  /** Portrait screens get a taller field of view so the sides of the road stay in shot. */
  private fovScale = 1;

  constructor(private settings: ChaseSettings = CHASE_DEFAULT) {}

  snap(): void {
    this.ready = false;
  }

  /**
   * `vel` is the car's velocity (from the recording). The camera follows the
   * direction of travel, not the nose, so a car going sideways stays framed
   * instead of the camera swinging round with it.
   */
  update(mesh: CarMesh, speed: number, dt: number, ground: Ground, obstacles: Obstacles, vel?: Vector3): void {
    const s = this.settings;
    const car = mesh.root;
    _fwd.set(0, 0, 1).applyQuaternion(car.quaternion);
    // Blend the travel direction (mostly) with the nose direction (a little).
    let hx = _fwd.x * 0.25;
    let hz = _fwd.z * 0.25;
    if (vel && Math.hypot(vel.x, vel.z) > 4) {
      const v = Math.hypot(vel.x, vel.z);
      hx += (vel.x / v) * 0.75;
      hz += (vel.z / v) * 0.75;
    } else {
      hx = _fwd.x;
      hz = _fwd.z;
    }
    const wantYaw = Math.atan2(hx, hz);
    if (!this.ready) {
      this.yaw = wantYaw;
      this.height = car.position.y + s.height;
      this.pull = 0;
      this.ready = true;
      this.camera.fov = s.fovMin * this.fovScale;
      this.camera.updateProjectionMatrix();
    }
    // Smooth, with a cap on how fast the camera may swing.
    const turn = wrapAngle(wantYaw - this.yaw) * damp(s.yawRate, dt);
    this.yaw += clamp(turn, -MAX_YAW_RATE * dt, MAX_YAW_RATE * dt);
    const sx = Math.sin(this.yaw);
    const sz = Math.cos(this.yaw);
    const dist = (s.distance + clamp(speed, 0, 50) * 0.02) * (1 - 0.45 * this.pull);

    _desired.set(car.position.x - sx * dist, 0, car.position.z - sz * dist);
    // Ease in toward the car when a tree would block the lens; ease back out after.
    const blocked = this.treeAt(_desired.x, _desired.z, obstacles);
    this.pull += ((blocked ? 1 : 0) - this.pull) * damp(blocked ? 3 : 1.5, dt);
    const floor = ground.height(_desired.x, _desired.z) + 0.8;
    const wantY = Math.max(car.position.y + s.height, floor);
    this.height += (wantY - this.height) * damp(6, dt);
    _desired.y = Math.max(this.height, floor);

    // A little shake at speed: rough gravel through a stiff chassis.
    this.t += dt;
    const shake = 0.012 + clamp(speed / 50, 0, 1) * 0.03;
    _desired.x += Math.sin(this.t * 37.1) * shake;
    _desired.y += Math.sin(this.t * 43.7 + 1.3) * shake;

    this.camera.position.copy(_desired);
    _target.set(car.position.x + sx * s.lookAhead, car.position.y + s.lookHeight, car.position.z + sz * s.lookAhead);
    this.camera.lookAt(_target);
    const fov = (s.fovMin + (s.fovMax - s.fovMin) * clamp(speed / 45, 0, 1)) * this.fovScale;
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * damp(3, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  /** A tree trunk close enough to fill the lens. */
  private treeAt(x: number, z: number, obstacles: Obstacles): boolean {
    let hit = false;
    obstacles.near(x, z, 1.4, (ox, oz) => {
      if (Math.hypot(x - ox, z - oz) < 1.4) hit = true;
    });
    return hit;
  }

  resize(aspect: number): void {
    this.fovScale = aspect < 1 ? clamp(1 / Math.sqrt(aspect), 1, 1.45) : 1;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
