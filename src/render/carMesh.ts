import { CylinderGeometry, Group, Mesh, MeshLambertMaterial, Object3D, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarSpec } from '../physics/carSpec';
import { mergeBoxes, paint, type BoxSpec } from './boxes';

const DARK = 0x26272b;
const GLASS = 0x2f3d4a;
const LAMP = 0xffe9a8;

/** Gray-box coupe: slab body, wide arches, hood light pod, big rear wing. Origin = center of mass. */
function bodyBoxes(BODY: number, STRIPE: number, fz: number, rz: number): BoxSpec[] {
  const b: BoxSpec[] = [
    { size: [1.78, 0.46, 4.1], pos: [0, -0.06, 0], color: BODY },
    { size: [1.94, 0.34, 1.0], pos: [0, -0.02, fz], color: BODY }, // front arches
    { size: [1.98, 0.38, 1.08], pos: [0, 0.0, rz], color: BODY }, // rear arches
    { size: [1.4, 0.5, 1.95], pos: [0, 0.4, -0.3], color: GLASS }, // cabin glass
    { size: [1.44, 0.07, 1.55], pos: [0, 0.68, -0.38], color: BODY }, // roof
    { size: [1.62, 0.1, 1.35], pos: [0, 0.2, 1.3], color: BODY }, // hood
    { size: [1.82, 0.16, 0.22], pos: [0, -0.22, 2.08], color: DARK }, // front bumper
    { size: [1.82, 0.16, 0.2], pos: [0, -0.2, -2.07], color: DARK }, // rear bumper
    { size: [1.81, 0.1, 3.0], pos: [0, -0.05, 0.05], color: STRIPE }, // side stripe
    { size: [1.12, 0.17, 0.16], pos: [0, 0.33, 1.86], color: DARK }, // light pod
    { size: [1.7, 0.06, 0.42], pos: [0, 0.66, -1.86], color: DARK }, // rear wing
    { size: [0.06, 0.36, 0.22], pos: [-0.6, 0.45, -1.86], color: DARK },
    { size: [0.06, 0.36, 0.22], pos: [0.6, 0.45, -1.86], color: DARK },
    { size: [0.2, 0.2, 0.26], pos: [0.55, -0.28, -2.1], color: DARK }, // exhaust box
  ];
  for (const x of [-0.42, -0.14, 0.14, 0.42]) b.push({ size: [0.22, 0.13, 0.04], pos: [x, 0.33, 1.95], color: LAMP });
  for (const x of [-0.72, 0.72]) b.push({ size: [0.3, 0.12, 0.04], pos: [x, -0.02, 2.06], color: LAMP });
  for (const x of [-0.72, 0.72]) b.push({ size: [0.32, 0.1, 0.04], pos: [x, 0.04, -2.07], color: 0x9c1f1f });
  return b;
}

function wheelGeometry(radius: number) {
  const tire = paint(new CylinderGeometry(radius, radius, 0.26, 10).rotateZ(Math.PI / 2), 0x1b1b1d);
  const hub = paint(new CylinderGeometry(radius * 0.55, radius * 0.55, 0.28, 6).rotateZ(Math.PI / 2), 0xb9b6ad);
  return mergeGeometries([tire, hub])!;
}

export interface Livery {
  body: number;
  stripe: number;
}

/**
 * A car drawn from a pose: either a live physics body or a recording. Wheels
 * sit at the suspension's static height, steer, and spin with speed.
 */
export class CarMesh {
  readonly root = new Group();
  private wheels: { pivot: Object3D; spin: Mesh; front: boolean }[] = [];
  private spinAngle = 0;
  private restY: number;
  private radius: number;

  constructor(spec: CarSpec, livery: Livery) {
    const mat = new MeshLambertMaterial({ vertexColors: true });
    const body = new Mesh(mergeBoxes(bodyBoxes(livery.body, livery.stripe, spec.frontAxle, spec.frontAxle - spec.wheelbase)), mat);
    body.castShadow = true;
    this.root.add(body);
    this.radius = spec.wheelRadius;
    // Static sag: weight on four springs.
    const sag = (spec.mass * 9.81) / 4 / spec.springK;
    this.restY = spec.mountY - (spec.restLength - sag);
    const wg = wheelGeometry(spec.wheelRadius);
    const rearZ = spec.frontAxle - spec.wheelbase;
    for (const [x, z, front] of [
      [0.5, spec.frontAxle, true],
      [-0.5, spec.frontAxle, true],
      [0.5, rearZ, false],
      [-0.5, rearZ, false],
    ] as [number, number, boolean][]) {
      const pivot = new Object3D();
      pivot.position.set(x * spec.track, this.restY, z);
      const spin = new Mesh(wg, mat);
      spin.castShadow = true;
      pivot.add(spin);
      this.root.add(pivot);
      this.wheels.push({ pivot, spin, front });
    }
  }

  /** steer: + = right. speed in m/s along the nose. */
  setPose(pos: Vector3, quat: Quaternion, steer: number, speed: number, dt: number): void {
    this.root.position.copy(pos);
    this.root.quaternion.copy(quat);
    this.spinAngle += (speed / this.radius) * dt;
    for (const w of this.wheels) {
      w.pivot.rotation.y = w.front ? -steer : 0; // positive steer = right = toward -x
      w.spin.rotation.x = this.spinAngle;
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}
