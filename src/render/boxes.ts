import { BoxGeometry, BufferGeometry, Color, Euler, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Code-built models: lists of colored boxes merged into one geometry with
 * vertex colors (one draw call per model). Bevels arrive with the art pass.
 */
export interface BoxSpec {
  size: [number, number, number];
  pos: [number, number, number];
  color: number;
  rot?: [number, number, number];
}

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _c = new Color();

export function boxGeometry(b: BoxSpec): BufferGeometry {
  const g = new BoxGeometry(...b.size);
  _q.setFromEuler(_e.set(...(b.rot ?? [0, 0, 0])));
  _m.compose(new Vector3(...b.pos), _q, new Vector3(1, 1, 1));
  g.applyMatrix4(_m);
  paint(g, b.color);
  return g;
}

export function paint(g: BufferGeometry, color: number): BufferGeometry {
  _c.setHex(color);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = _c.r;
    arr[i * 3 + 1] = _c.g;
    arr[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new Float32BufferAttribute(arr, 3));
  return g;
}

export function mergeBoxes(boxes: BoxSpec[]): BufferGeometry {
  const parts = boxes.map(boxGeometry);
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged!;
}
