/** Accumulates heading changes across the ±π wrap. */
export function unwrapHeading(start: number) {
  let last = start;
  let total = 0;
  return {
    push(h: number) {
      let d = h - last;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      total += d;
      last = h;
    },
    total: () => total,
  };
}
