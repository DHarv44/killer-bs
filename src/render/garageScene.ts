import { AmbientLight, Color, DirectionalLight, Fog, Group, Mesh, MeshLambertMaterial, PerspectiveCamera, PointLight, Quaternion, Scene, Vector3 } from 'three';
import { specFor } from '../sim/carSpecs';
import type { Archetype, CarClass } from '../sim/entries';
import { mergeBoxes, type BoxSpec } from './boxes';
import { CarMesh } from './carMesh';

export interface GarageCar {
  archetype: Archetype;
  cls: CarClass;
  livery: { body: number; stripe: number };
  /** 0..1: worn and damaged cars sit on stands with wheels off. */
  damage: number;
}

/** The workshop: concrete floor, benches, tire stacks, your cars on stands, a slow camera. */
export class GarageScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(46, 1, 0.1, 200);
  private cars: CarMesh[] = [];
  private props: Group;
  private t = Math.random() * 10;

  constructor() {
    this.scene.background = new Color(0x1a1c1f);
    this.scene.fog = new Fog(0x1a1c1f, 18, 40);
    this.scene.add(new AmbientLight(0xbfc4cc, 1.1));
    const key = new DirectionalLight(0xfff1dc, 1.6);
    key.position.set(4, 9, 6);
    this.scene.add(key);
    for (const x of [-5, 0, 5]) {
      const lamp = new PointLight(0xffe9c4, 14, 14, 1.6);
      lamp.position.set(x, 4.2, 0);
      this.scene.add(lamp);
    }
    const b: BoxSpec[] = [
      { size: [30, 0.1, 16], pos: [0, -0.05, 0], color: 0x5c5e60 },
      { size: [30, 6, 0.3], pos: [0, 3, -6], color: 0x3b4046 },
      { size: [0.3, 6, 16], pos: [-12, 3, 0], color: 0x34393f },
      { size: [30, 0.6, 0.32], pos: [0, 1.0, -5.9], color: 0xf2c230 },
      // Workbench and tool wall.
      { size: [4, 0.9, 0.9], pos: [-7, 0.45, -5.2], color: 0x6d4b2f },
      { size: [3.6, 1.6, 0.1], pos: [-7, 2.2, -5.8], color: 0x2a2d31 },
      // Tire stacks.
      ...[0, 1, 2, 3].map((k): BoxSpec => ({ size: [0.7, 0.24, 0.7], pos: [7.5, 0.12 + k * 0.25, -4.8], color: 0x1b1b1d })),
      ...[0, 1, 2].map((k): BoxSpec => ({ size: [0.7, 0.24, 0.7], pos: [8.4, 0.12 + k * 0.25, -4.6], color: 0x1b1b1d })),
      // Oil drums and an engine on a stand.
      { size: [0.6, 0.9, 0.6], pos: [9.6, 0.45, -3], color: 0x2a5db0 },
      { size: [0.6, 0.9, 0.6], pos: [9.6, 0.45, -2.2], color: 0xc4302b },
      { size: [0.9, 0.7, 0.7], pos: [-9, 0.95, -2], color: 0x8a8d91 },
      { size: [0.2, 0.6, 0.2], pos: [-9, 0.3, -2], color: 0x2a2a2a },
    ];
    this.props = new Group();
    this.props.add(new Mesh(mergeBoxes(b), new MeshLambertMaterial({ vertexColors: true })));
    this.scene.add(this.props);
  }

  setCars(cars: GarageCar[]): void {
    for (const m of this.cars) {
      this.scene.remove(m.root);
      m.dispose();
    }
    this.cars = cars.map((c, i) => {
      const m = new CarMesh(specFor(c.archetype, c.cls), c.livery);
      const x = (i - (cars.length - 1) / 2) * 3.6;
      m.setPose(new Vector3(x, c.damage > 0.2 ? 0.9 : 0.62, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.5 - i * 0.25), 0.2, 0, 0);
      this.scene.add(m.root);
      return m;
    });
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Slow drift around the cars. `side` shifts the cars into the visible part of the screen. */
  update(dt: number, side: number): void {
    this.t += dt * 0.12;
    const r = 7.5 + Math.max(0, this.cars.length - 1) * 1.6;
    this.camera.position.set(Math.sin(this.t) * r * 0.55 + side * 2.2, 2.6 + Math.sin(this.t * 0.7) * 0.3, 4.5 + Math.cos(this.t) * 2.5 + r * 0.35);
    this.camera.lookAt(side * 2.2, 0.7, 0);
  }
}
