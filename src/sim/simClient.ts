import type { Entry } from './entries';
import type { SimMessage, SimRequest } from './protocol';
import type { StageRun } from './runStage';
import type { StageSpec } from '../stage/spec';
import SimWorker from './sim.worker?worker&inline';

export interface SimStats {
  done: number;
  total: number;
  /** Physics time per car, ms. */
  perCar: number[];
  totalMs: number;
  buildMs: number;
}

/** Runs a stage on a background thread and streams the recordings back. */
export function simulateStage(
  stage: StageSpec,
  simSeed: number,
  entries: Entry[],
  onRun: (run: StageRun, stats: SimStats) => void,
  onDone: (stats: SimStats) => void,
  onError: (message: string) => void,
): () => void {
  const worker = new SimWorker();
  const stats: SimStats = { done: 0, total: entries.length, perCar: [], totalMs: 0, buildMs: 0 };
  worker.onmessage = (e: MessageEvent<SimMessage>) => {
    const m = e.data;
    if (m.type === 'run') {
      stats.done++;
      stats.perCar.push(m.ms);
      onRun(m.run, stats);
    } else if (m.type === 'done') {
      stats.totalMs = m.totalMs;
      stats.buildMs = m.buildMs;
      onDone(stats);
      worker.terminate();
    } else {
      onError(m.message);
      worker.terminate();
    }
  };
  worker.onerror = (e) => onError(e.message || 'Simulation worker failed');
  const req: SimRequest = { type: 'simulate', stage, simSeed, entries };
  worker.postMessage(req);
  return () => worker.terminate();
}
