import { buildStage } from '../stage/stage';
import type { SimMessage, SimRequest } from './protocol';
import { runStage } from './runStage';

/**
 * Background stage simulation. Builds the same stage from its seed as the
 * main thread does, drives every entry in start order, and streams each
 * recording back as soon as it is done (buffers are transferred, not copied).
 */
interface WorkerScope {
  postMessage(m: SimMessage, transfer: Transferable[]): void;
  onmessage: ((e: MessageEvent<SimRequest>) => void) | null;
}
const scope = self as unknown as WorkerScope;
const post = (m: SimMessage, transfer: Transferable[] = []) => scope.postMessage(m, transfer);

scope.onmessage = (e: MessageEvent<SimRequest>) => {
  const req = e.data;
  if (req.type !== 'simulate') return;
  try {
    const t0 = performance.now();
    const stage = buildStage(req.stage);
    const buildMs = performance.now() - t0;
    for (const entry of req.entries) {
      const a = performance.now();
      const run = runStage(stage, entry, req.simSeed);
      post({ type: 'run', run, ms: performance.now() - a }, [run.frames.buffer, run.progress.buffer]);
    }
    post({ type: 'done', totalMs: performance.now() - t0, buildMs });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
