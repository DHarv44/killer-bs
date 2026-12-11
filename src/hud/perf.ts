import type { WebGLRenderer } from 'three';

/** Debug readout: fps, frame time, draw calls, triangles, memory, plus a caller line (simulation speed). */
export class PerfReadout {
  private el = document.getElementById('perf') as HTMLPreElement;
  private frames = 0;
  private frameMs = 0;
  private worst = 0;
  private acc = 0;
  visible = false;

  show(on: boolean): void {
    this.visible = on;
    this.el.hidden = !on;
  }

  /** Call after rendering each frame. */
  frame(dtSeconds: number, extra: string, renderer: WebGLRenderer): void {
    if (!this.visible) return;
    this.frames++;
    this.frameMs += dtSeconds * 1000;
    this.worst = Math.max(this.worst, dtSeconds * 1000);
    this.acc += dtSeconds;
    if (this.acc < 0.5) return;
    const info = renderer.info;
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    const buf = renderer.domElement;
    const lines = [
      `fps     ${(this.frames / this.acc).toFixed(0)}`,
      `frame   ${(this.frameMs / this.frames).toFixed(1)} ms (worst ${this.worst.toFixed(0)})`,
      `draws   ${info.render.calls}`,
      `tris    ${(info.render.triangles / 1000).toFixed(0)}k`,
      `pixels  ${buf.width}x${buf.height} @${renderer.getPixelRatio().toFixed(2)}`,
      mem ? `js heap ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB` : `js heap n/a`,
    ];
    if (extra) lines.push(extra);
    this.el.textContent = lines.join('\n');
    this.frames = 0;
    this.frameMs = 0;
    this.worst = 0;
    this.acc = 0;
  }
}
