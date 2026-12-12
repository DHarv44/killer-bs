import { Color, ConeGeometry, DodecahedronGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Stage } from '../stage/stage';
import { mergeBoxes, paint, type BoxSpec } from './boxes';

const PINE_A = new Color(0x3f5a3c);
const PINE_B = new Color(0x56704a);

/** Instanced pines: one draw call for all trees. */
export function buildTrees(stage: Stage): InstancedMesh {
  const trunk = mergeBoxes([{ size: [0.4, 1.6, 0.4], pos: [0, 0.8, 0], color: 0x5b4636 }]);
  const lower = paint(new ConeGeometry(1.9, 3.4, 6).translate(0, 2.9, 0), 0xffffff);
  const upper = paint(new ConeGeometry(1.35, 2.8, 6).translate(0, 4.7, 0), 0xffffff);
  // Trunk keeps its brown via a dark vertex color the instance tint barely affects.
  const geo = mergeGeometries([trunk, lower, upper])!;
  const mat = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new InstancedMesh(geo, mat, stage.trees.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const s = new Vector3();
  const p = new Vector3();
  const c = new Color();
  const up = new Vector3(0, 1, 0);
  stage.trees.forEach((t, i) => {
    q.setFromAxisAngle(up, t.hue * Math.PI * 2);
    s.set(t.scale, t.scale * (0.9 + t.hue * 0.35), t.scale);
    p.set(t.x, t.y - 0.2, t.z);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.copy(PINE_A).lerp(PINE_B, t.hue));
  });
  mesh.frustumCulled = false; // bounding sphere covers the whole stage anyway
  return mesh;
}

/** Instanced boulders: one draw call. */
export function buildRocks(stage: Stage): InstancedMesh {
  const geo = paint(new DodecahedronGeometry(1, 0), 0x8d8a82);
  const mesh = new InstancedMesh(geo, new MeshLambertMaterial({ vertexColors: true, flatShading: true }), Math.max(1, stage.rocks.length));
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const c = new Color();
  stage.rocks.forEach((r, i) => {
    q.setFromAxisAngle(up, r.yaw);
    m.compose(new Vector3(r.x, r.y + r.r * 0.25, r.z), q, new Vector3(r.r * 1.1, r.r * 0.8, r.r));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setScalar(0.85 + 0.3 * ((i * 0.618) % 1)));
  });
  mesh.count = stage.rocks.length;
  mesh.frustumCulled = false;
  return mesh;
}

/** Stone parapets along mountain roads: merged boxes, one draw call. */
export function buildWalls(stage: Stage): Mesh | null {
  if (!stage.walls.length) return null;
  // Pale limestone with a darker coping, so the line of the wall reads against the rock.
  const boxes: BoxSpec[] = stage.walls.flatMap((w, i): BoxSpec[] => {
    const tone = 0.9 + ((i * 0.618) % 1) * 0.14;
    const body = new Color(0xe2dccb).multiplyScalar(tone).getHex();
    return [
      { size: [0.5, 0.95, w.len], pos: [w.x, w.y + 0.02, w.z], rot: [0, w.yaw, 0], color: body },
      { size: [0.62, 0.14, w.len], pos: [w.x, w.y + 0.55, w.z], rot: [0, w.yaw, 0], color: 0x9c9482 },
    ];
  });
  const mesh = new Mesh(mergeBoxes(boxes), new MeshLambertMaterial({ vertexColors: true }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Start and finish gantries plus distance boards every 500 m. */
export function buildProps(stage: Stage): Group {
  const g = new Group();
  const mat = new MeshLambertMaterial({ vertexColors: true });
  const tr = stage.track;
  const gate = (s: number, color: number) => {
    const i = tr.indexAt(s);
    const W = tr.hw[i] + 1.6;
    const boxes: BoxSpec[] = [
      { size: [0.35, 4.6, 0.35], pos: [-W, 2.3, 0], color: 0x2a2a2a },
      { size: [0.35, 4.6, 0.35], pos: [W, 2.3, 0], color: 0x2a2a2a },
      { size: [W * 2 + 0.6, 1.1, 0.25], pos: [0, 4.4, 0], color },
      { size: [W * 2 - 0.4, 0.5, 0.27], pos: [0, 4.4, 0], color: 0xf4f1e8 },
    ];
    const mesh = new Mesh(mergeBoxes(boxes), mat);
    mesh.position.set(tr.x[i], tr.y[i], tr.z[i]);
    mesh.rotation.y = Math.atan2(tr.tx[i], tr.tz[i]);
    g.add(mesh);
  };
  gate(stage.startS, 0x2f6d3a);
  gate(stage.finishS, 0xb8322b);
  const boards: BoxSpec[] = [];
  for (let s = 500; s < stage.finishS - 100; s += 500) {
    const i = tr.indexAt(s);
    const rx = tr.tz[i];
    const rz = -tr.tx[i];
    const off = tr.hw[i] + 2.4;
    const x = tr.x[i] + rx * off;
    const z = tr.z[i] + rz * off;
    const y = stage.terrain.height(x, z);
    boards.push({ size: [0.12, 1.4, 0.12], pos: [x, y + 0.7, z], color: 0x2a2a2a });
    boards.push({ size: [0.9, 0.6, 0.08], pos: [x, y + 1.5, z], color: 0xf2c230, rot: [0, Math.atan2(tr.tx[i], tr.tz[i]), 0] });
  }
  if (boards.length) g.add(new Mesh(mergeBoxes(boards), mat));
  return g;
}
