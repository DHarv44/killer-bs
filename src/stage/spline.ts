/** Centripetal Catmull-Rom (alpha 0.5): no cusps or self-loops between control points. */
export interface P2 {
  x: number;
  z: number;
}

function tj(ti: number, a: P2, b: P2): number {
  return ti + Math.sqrt(Math.hypot(b.x - a.x, b.z - a.z)) + 1e-6;
}

function segment(p0: P2, p1: P2, p2: P2, p3: P2, steps: number, out: P2[]): void {
  const t0 = 0;
  const t1 = tj(t0, p0, p1);
  const t2 = tj(t1, p1, p2);
  const t3 = tj(t2, p2, p3);
  for (let i = 0; i < steps; i++) {
    const t = t1 + ((t2 - t1) * i) / steps;
    const a1x = ((t1 - t) * p0.x + (t - t0) * p1.x) / (t1 - t0);
    const a1z = ((t1 - t) * p0.z + (t - t0) * p1.z) / (t1 - t0);
    const a2x = ((t2 - t) * p1.x + (t - t1) * p2.x) / (t2 - t1);
    const a2z = ((t2 - t) * p1.z + (t - t1) * p2.z) / (t2 - t1);
    const a3x = ((t3 - t) * p2.x + (t - t2) * p3.x) / (t3 - t2);
    const a3z = ((t3 - t) * p2.z + (t - t2) * p3.z) / (t3 - t2);
    const b1x = ((t2 - t) * a1x + (t - t0) * a2x) / (t2 - t0);
    const b1z = ((t2 - t) * a1z + (t - t0) * a2z) / (t2 - t0);
    const b2x = ((t3 - t) * a2x + (t - t1) * a3x) / (t3 - t1);
    const b2z = ((t3 - t) * a2z + (t - t1) * a3z) / (t3 - t1);
    out.push({
      x: ((t2 - t) * b1x + (t - t1) * b2x) / (t2 - t1),
      z: ((t2 - t) * b1z + (t - t1) * b2z) / (t2 - t1),
    });
  }
}

/** Dense polyline through all control points (end points extrapolated). */
export function catmullRom(points: P2[], stepsPerSegment = 24): P2[] {
  const n = points.length;
  const first = { x: 2 * points[0].x - points[1].x, z: 2 * points[0].z - points[1].z };
  const last = { x: 2 * points[n - 1].x - points[n - 2].x, z: 2 * points[n - 1].z - points[n - 2].z };
  const pts = [first, ...points, last];
  const out: P2[] = [];
  for (let i = 0; i < n - 1; i++) segment(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], stepsPerSegment, out);
  out.push(points[n - 1]);
  return out;
}

/** Resample a polyline at a fixed arc-length spacing. */
export function resample(poly: P2[], spacing: number): P2[] {
  const out: P2[] = [{ ...poly[0] }];
  let carry = 0;
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1];
    const b = poly[i];
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    let d = spacing - carry;
    while (d <= seg) {
      const t = d / seg;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      d += spacing;
    }
    carry = seg - (d - spacing);
  }
  return out;
}
