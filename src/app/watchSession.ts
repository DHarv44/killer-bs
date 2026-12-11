import { Quaternion, Vector3 } from 'three';
import { CameraRig, type CamMode } from '../render/cameras';
import type { ChaseCam } from '../render/chaseCam';
import type { Dust } from '../render/dust';
import type { World } from '../render/sceneSetup';
import type { Entry } from '../sim/entries';
import type { StageRun } from '../sim/runStage';
import { simulateStage, type SimStats } from '../sim/simClient';
import type { Stage } from '../stage/stage';
import type { BroadcastHud } from '../watch/broadcastHud';
import { Director } from '../watch/director';
import { Incidents } from '../watch/incidents';
import { Playback } from '../watch/playback';
import type { Tower } from '../watch/tower';

export const START_INTERVAL = 30; // s between cars (compressed from the real one to two minutes)

export interface WatchDeps {
  world: World;
  cam: ChaseCam;
  dust: Dust;
  hud: BroadcastHud;
  tower: Tower;
  banner: HTMLElement;
}

export interface WatchCallbacks {
  /** The first recording arrived: the broadcast can start. */
  ready(): void;
  /** Every car has been simulated. */
  simDone(runs: StageRun[]): void;
  error(message: string): void;
}

const _hp = new Vector3();
const _hq = new Quaternion();

/**
 * One stage as a broadcast: the background simulation streams recordings,
 * the playback runs them on a shared clock, the director and the incident
 * scenes pick the shots, the HUD and tower show the timing.
 */
export class WatchSession {
  readonly pb: Playback;
  readonly director: Director;
  readonly incidents: Incidents;
  readonly rig: CameraRig;
  readonly runs: StageRun[] = [];
  sim: SimStats | null = null;
  simDone = false;
  private cancel: () => void;
  private started = false;

  constructor(
    private deps: WatchDeps,
    readonly stage: Stage,
    readonly entries: Entry[],
    simSeed: number,
    camMode: CamMode,
    cb: WatchCallbacks,
  ) {
    deps.world.setMood(stage.surface);
    deps.dust.setSurface(stage.surface);
    this.pb = new Playback(entries, START_INTERVAL);
    deps.tower.reset();
    this.rig = new CameraRig(deps.cam, stage);
    this.rig.mode = camMode;
    this.incidents = new Incidents(deps.world.scene, stage, this.pb, deps.dust);
    this.director = new Director(deps.world.scene, this.pb, stage, this.rig, deps.dust, this.incidents);
    this.cancel = simulateStage(
      stage.spec,
      simSeed,
      entries,
      (run, stats) => {
        this.pb.addRun(run);
        this.runs.push(run);
        this.sim = stats;
        if (!this.started) {
          this.started = true;
          cb.ready();
        }
      },
      (stats) => {
        this.sim = stats;
        this.simDone = true;
        if (!this.started) {
          this.started = true;
          cb.ready();
        }
        cb.simDone(this.runs);
      },
      (msg) => cb.error(msg),
    );
  }

  /** One rendered frame while watching. Returns true when the broadcast has ended. */
  frame(dt: number, live: boolean): boolean {
    const { pb, director, incidents, deps } = this;
    if (live) pb.advance(dt);
    const shown = director.update(dt);
    deps.dust.update(live ? dt * pb.speed : 0);
    if (shown) deps.world.followShadow(deps.cam.camera.position);
    if (!live) return false;
    deps.tower.render(pb, director.followed ?? shown?.entry.id ?? null, dt);
    const n = pb.cars.length;
    const status = !this.simDone && this.sim ? `Simulating ${this.sim.done}/${n}${pb.waitingForSim ? ' · waiting for the next car' : ''}` : '';
    deps.hud.update(pb, shown, status, shown ? (pb.pose(shown, _hp, _hq)?.speed ?? null) : null);
    const banner = incidents.banner;
    if (deps.banner.textContent !== banner) {
      deps.banner.textContent = banner;
      deps.banner.hidden = !banner;
    }
    // A hit into the crowd stops the stage once its scene has played.
    if (incidents.redFlag && !incidents.inScene && this.simDone) return true;
    return pb.complete;
  }

  skipToEnd(): void {
    this.pb.skipToEnd();
  }

  dispose(): void {
    this.cancel();
    this.director.dispose();
    this.incidents.dispose();
    this.deps.banner.hidden = true;
  }
}
