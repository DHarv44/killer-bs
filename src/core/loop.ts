/**
 * Fixed-timestep loop: physics always advances in 1/60 s ticks, independent of
 * display refresh. Rendering gets an interpolation alpha in [0, 1).
 */
export const PHYSICS_DT = 1 / 60;
const MAX_STEPS_PER_FRAME = 5;

export interface LoopHooks {
  tick(dt: number): void;
  render(alpha: number, frameDt: number): void;
}

export class FixedLoop {
  private acc = 0;
  private last = 0;
  private raf = 0;
  private running = false;
  /** When false, ticks stop but rendering continues (pause, menus). */
  simulating = true;

  constructor(private hooks: LoopHooks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.acc = 0;
    const frame = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(frame);
      let frameDt = (now - this.last) / 1000;
      this.last = now;
      if (frameDt > 0.25) frameDt = 0.25; // tab was asleep: never try to catch up
      if (this.simulating) {
        this.acc += frameDt;
        let steps = 0;
        while (this.acc >= PHYSICS_DT && steps < MAX_STEPS_PER_FRAME) {
          this.hooks.tick(PHYSICS_DT);
          this.acc -= PHYSICS_DT;
          steps++;
        }
        if (steps === MAX_STEPS_PER_FRAME) this.acc = 0;
      } else {
        this.acc = 0;
      }
      this.hooks.render(this.simulating ? this.acc / PHYSICS_DT : 1, frameDt);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
