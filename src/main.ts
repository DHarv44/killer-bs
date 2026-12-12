import './hud/style.css';
import './ui/career.css';
import { rivalSpying } from './career/actions';
import { carOf, playerTeam } from './career/create';
import { rivalSetups, simEntries, startRally } from './career/rallyField';
import { resolveStage, service } from './career/rallyStage';
import { deleteCareer, loadCareer, saveCareer } from './career/save';
import { classification, endSeason, finishRally, skipRound } from './career/season';
import type { Career } from './career/types';
import { QuickStage } from './app/quickStage';
import { WatchSession, type WatchDeps } from './app/watchSession';
import { StageView } from './game/stageView';
import { PerfReadout } from './hud/perf';
import { Screens, segmented, type Quality } from './hud/screens';
import awakeVideo from './platform/awake.mp4';
import { blockBrowserGestures, enterFullscreen, isTouchDevice, onBackground, ScreenAwake, storage } from './platform/device';
import { CAM_LABEL, type CamMode } from './render/cameras';
import { ChaseCam } from './render/chaseCam';
import { Dust } from './render/dust';
import { FULL_VIEW, GarageScene, type GarageCar, type Viewport } from './render/garageScene';
import { createWorld } from './render/sceneSetup';
import type { StageRun } from './sim/runStage';
import { simulateStage } from './sim/simClient';
import { UiRoot } from './ui/dom';
import { Hq, type HqTab } from './ui/hq';
import { NewCareerFlow } from './ui/newCareer';
import { RallyScreen } from './ui/rallyScreen';
import { endHtml, rallyReportHtml, seasonReportHtml, titleHtml } from './ui/reports';
import { BroadcastHud } from './watch/broadcastHud';
import { Tower } from './watch/tower';

const RES_SCALE: Record<Quality, number> = { low: 0.6, medium: 0.8, high: 1.0 };
const body = document.body;
const touch = isTouchDevice();
blockBrowserGestures();

const world = createWorld(document.getElementById('view') as HTMLCanvasElement);
const cam = new ChaseCam();
const view = new StageView(world.scene);
const garage = new GarageScene();
const perf = new PerfReadout();
const dust = new Dust();
world.scene.add(dust.mesh);
const ui = new UiRoot('ui');
const awake = new ScreenAwake(awakeVideo);
const tower = new Tower((id) => session?.director.pick(id));
const deps: WatchDeps = { world, cam, dust, hud: new BroadcastHud(), tower, banner: document.getElementById('w-banner')! };

let camMode: CamMode = (storage.get('rally.cam') as CamMode) || 'director';
let quality = (storage.get('rally.quality') as Quality) || 'medium';
let phase = 'ui';
let scene3d: 'garage' | 'stage' = 'garage';
let session: WatchSession | null = null;
let career: Career | null = null;
let onWatched: (() => void) | null = null;

const screens = new Screens(onAct);
const quick = new QuickStage({ deps, view, screens, setPhase, camMode: () => camMode, setSession: (s) => (session = s), title });

segmented('seg-quality', 'q', quality, (q) => {
  quality = q as Quality;
  storage.set('rally.quality', q);
  resize();
});
const perfOn = storage.get('rally.perf') === '1';
perf.show(perfOn);
segmented('seg-perf', 'perf', perfOn ? 'on' : 'off', (v) => {
  perf.show(v === 'on');
  storage.set('rally.perf', v === 'on' ? '1' : '0');
});
const markSpeed = segmented('seg-speed', 'speed', '1', (v) => session && (session.pb.speed = Number(v)));
const resultsBtn = document.getElementById('btn-results') as HTMLButtonElement;
const autoBtn = document.getElementById('btn-auto') as HTMLButtonElement;
const leaveBtn = document.getElementById('btn-leave') as HTMLButtonElement;
const camLabel = document.getElementById('cam-label')!;
camLabel.textContent = CAM_LABEL[camMode];

function cycleCamera(): void {
  if (!session) return;
  camMode = session.rig.cycle();
  camLabel.textContent = CAM_LABEL[camMode];
  storage.set('rally.cam', camMode);
}

/** Phases where the player is watching or waiting on a stage: the screen stays on. */
const AWAKE_PHASES = new Set(['loading', 'watch', 'menu', 'results']);

function setPhase(p: string): void {
  phase = p;
  body.dataset.phase = p;
  if (AWAKE_PHASES.has(p)) awake.on();
  else awake.off();
  if (p !== 'ui') ui.hide();
  else screens.show(null);
  resize();
}

function resize(): void {
  const el = world.renderer.domElement;
  const w = Math.max(1, el.clientWidth);
  const h = Math.max(1, el.clientHeight);
  world.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * RES_SCALE[quality]);
  world.renderer.setSize(w, h, false);
  cam.resize(w / h);
  garage.resize(w, h);
}

const save = () => career && !career.over && saveCareer(career);

// ---------- title and new career ----------

function title(): void {
  stopWatching();
  career = null;
  const c = loadCareer();
  const name = c && !c.over ? `${playerTeam(c).name}, ${c.year}` : null;
  scene3d = 'garage';
  garage.setMode('showroom');
  garage.setCars([{ archetype: 'mid-awd', cls: 'B', livery: { body: 0xf2efe6, stripe: 0xc4302b }, damage: 0 }]);
  garage.setTeam({ body: 0xf2efe6, stripe: 0xc4302b });
  body.dataset.view = 'title';
  setPhase('ui');
  ui.show(titleHtml(name), (a) => {
    if (a === 'continue' && c) {
      career = c;
      if (c.rally) openRally();
      else openHq('rally');
    } else if (a === 'new') newCareer();
    else if (a === 'quick') {
      scene3d = 'stage';
      quick.open();
    }
  });
}

function newCareer(): void {
  body.dataset.view = 'create';
  setPhase('ui');
  let shown = '';
  new NewCareerFlow(ui, {
    done: (nc) => {
      career = nc;
      save();
      openHq('team');
    },
    back: title,
    preview: (car: GarageCar) => {
      // Only rebuild the model when the car or its paint changed.
      const key = JSON.stringify(car);
      if (key === shown) return;
      shown = key;
      garage.setCars([car]);
      garage.setTeam(car.livery);
    },
  }).show();
}

// ---------- headquarters ----------

function workshopCars(c: Career): void {
  const me = playerTeam(c);
  garage.setCars(me.crews.map((cr) => carOf(c, cr.car)!).map((car) => ({ archetype: car.archetype, cls: car.cls, livery: car.livery, damage: car.damage })));
  garage.setTeam(me.livery);
}

function openHq(tab: HqTab): void {
  const c = career!;
  scene3d = 'garage';
  garage.setMode('workshop');
  garage.focus(null);
  workshopCars(c);
  body.dataset.view = 'hq';
  setPhase('ui');
  const hq = new Hq(ui, c, {
    startRally: () => {
      c.rally = startRally(c);
      const spied = rivalSpying(c);
      if (spied) c.news.unshift({ year: c.year, round: c.round, text: spied, tone: 'bad' });
      save();
      openRally();
    },
    skipRally: () => {
      skipRound(c);
      save();
      afterRound();
    },
    save,
    quit: () => {
      save();
      title();
    },
    focusCar: (i) => garage.focus(i),
    refreshCars: () => workshopCars(c),
  });
  hq.tab = tab;
  hq.show();
}

// ---------- the rally ----------

function openRally(): void {
  const c = career!;
  const rs = c.rally!;
  body.dataset.view = 'rally';
  scene3d = 'garage';
  setPhase('ui');
  const screen = new RallyScreen(ui, c, {
    watch: () => runStage(true),
    simulate: () => runStage(false),
    finish: finishTheRally,
    quit: () => {
      save();
      title();
    },
  });
  const round = c.calendar[rs.round];
  if (rs.serviceDue && rs.servicedAt !== rs.stage && rs.stage < round.stages.length) {
    screen.serviceNotes = service(c, rs);
    rivalSetups(c, rs, round.stages[rs.stage]);
    screen.engineerPicks();
    save();
  }
  screen.show();
}

function runStage(watch: boolean): void {
  const c = career!;
  const rs = c.rally!;
  const spec = c.calendar[rs.round].stages[rs.stage];
  const entries = simEntries(rs);
  const simSeed = c.seed ^ (c.year * 31 + rs.round * 977 + rs.stage * 13);
  const done = (runs: StageRun[]) => {
    resolveStage(c, rs, runs);
    save();
    openRally();
  };
  screens.setText('loading-text', watch ? 'Building the stage' : `Simulating SS${rs.stage + 1}`);
  screens.show('loading');
  setPhase('loading');
  requestAnimationFrame(() =>
    setTimeout(() => {
      if (!watch) return collect(spec, simSeed, entries, done);
      if (touch) void enterFullscreen();
      scene3d = 'stage';
      const stage = view.load(spec);
      leaveBtn.textContent = 'Skip to the end of the stage';
      let runs: StageRun[] | null = null;
      onWatched = () => {
        const finish = () => {
          stopWatching();
          done(runs!);
        };
        if (runs) finish();
        else {
          screens.setText('loading-text', 'Finishing the simulation');
          screens.show('loading');
          setPhase('loading');
          onWatched = finish;
        }
      };
      startSession(stage, entries, simSeed, (r) => {
        runs = r;
        if (phase === 'loading' && onWatched) onWatched();
      });
    }, 30),
  );
}

/** Simulate without watching. */
function collect(spec: Parameters<typeof simulateStage>[0], seed: number, entries: ReturnType<typeof simEntries>, done: (runs: StageRun[]) => void): void {
  const runs: StageRun[] = [];
  stopWatching();
  const cancel = simulateStage(
    spec,
    seed,
    entries,
    (r, st) => {
      runs.push(r);
      screens.setText('loading-text', `Simulating SS${career!.rally!.stage + 1}: ${st.done}/${st.total} cars`);
    },
    () => done(runs),
    (m) => screens.setText('loading-text', `Simulation failed: ${m}`),
  );
  cancelCollect = cancel;
}
let cancelCollect: (() => void) | null = null;

function startSession(stage: ReturnType<StageView['load']>, entries: ReturnType<typeof simEntries>, simSeed: number, simDone: (runs: StageRun[]) => void): void {
  stopWatching();
  markSpeed('1');
  resultsBtn.hidden = false;
  resultsBtn.textContent = 'Skip';
  session = new WatchSession(deps, stage, entries, simSeed, camMode, {
    ready: () => {
      screens.show(null);
      setPhase('watch');
    },
    simDone,
    error: (m) => screens.setText('loading-text', `Simulation failed: ${m}`),
  });
}

function finishTheRally(): void {
  const c = career!;
  const round = c.round;
  const final = classification(c.rally!.entrants);
  const rep = finishRally(c);
  save();
  ui.show(rallyReportHtml(c, round, rep, final), () => afterRound());
}

function afterRound(): void {
  const c = career!;
  if (c.round < c.calendar.length) return openHq('rally');
  const year = c.year;
  const rep = endSeason(c);
  if (c.over) deleteCareer();
  else save();
  ui.show(seasonReportHtml(c, year, rep), () => {
    if (c.over) ui.show(endHtml(c), () => title());
    else openHq('rally');
  });
}

// ---------- watching ----------

function stopWatching(): void {
  cancelCollect?.();
  cancelCollect = null;
  session?.dispose();
  session = null;
}

function onAct(act: string): void {
  if (act === 'title') return title();
  if (act === 'resume') {
    screens.show(null);
    setPhase('watch');
    return;
  }
  if (act === 'setup' && career) {
    session?.skipToEnd();
    screens.show(null);
    onWatched?.();
    return;
  }
  quick.act(act);
}

function pause(): void {
  if (phase !== 'watch') return;
  leaveBtn.textContent = career ? 'Skip to the end of the stage' : 'Back to stage setup';
  screens.show('menu');
  setPhase('menu');
}

document.getElementById('btn-menu')!.addEventListener('click', pause);
resultsBtn.addEventListener('click', () => {
  if (career) {
    session?.skipToEnd();
    onWatched?.();
  } else quick.results();
});
autoBtn.addEventListener('click', () => session?.director.setAuto());
document.getElementById('btn-cam')!.addEventListener('click', cycleCamera);
window.addEventListener('resize', resize);
// The canvas also changes size without a window resize (portrait HQ tabs): keep the renderer in step.
new ResizeObserver(() => resize()).observe(world.renderer.domElement);
screen.orientation?.addEventListener?.('change', resize);
onBackground(pause);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') phase === 'menu' ? onAct('resume') : pause();
  if (e.code === 'KeyC') cycleCamera();
});

/**
 * The part of the 3D view the career screens leave uncovered, so the garage
 * camera can frame the cars there: left of the side panel in landscape,
 * above the title card in portrait.
 */
function garageViewport(): Viewport {
  const canvas = world.renderer.domElement.getBoundingClientRect();
  const panel = ui.el.querySelector<HTMLElement>(body.dataset.view === 'title' ? '.title-card' : '.page');
  if (!panel || ui.el.hidden || canvas.width < 1 || canvas.height < 1) return FULL_VIEW;
  const r = panel.getBoundingClientRect();
  const vp = { ...FULL_VIEW };
  // No overlap (portrait HQ: the panel sits below the picture).
  if (r.top >= canvas.bottom - 1 || r.bottom <= canvas.top + 1 || r.left >= canvas.right - 1 || r.right <= canvas.left + 1) return vp;
  const gap = { l: r.left - canvas.left, r: canvas.right - r.right, t: r.top - canvas.top, b: canvas.bottom - r.bottom };
  // Frame the cars in the larger free area beside or above/below the panel.
  if (Math.max(gap.l, gap.r) * canvas.height >= Math.max(gap.t, gap.b) * canvas.width) {
    if (gap.l > gap.r) vp.x1 = gap.l / canvas.width;
    else vp.x0 = 1 - gap.r / canvas.width;
  } else if (gap.t > gap.b) vp.y1 = gap.t / canvas.height;
  else vp.y0 = 1 - gap.b / canvas.height;
  return vp;
}

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (session && (phase === 'watch' || phase === 'menu' || phase === 'results')) {
    const ended = session.frame(dt, phase === 'watch');
    autoBtn.classList.toggle('sel', session.director.auto);
    if (phase === 'watch' && ended) {
      if (career) onWatched?.();
      else quick.results();
    }
  }
  if (scene3d === 'garage' && (phase === 'ui' || phase === 'loading')) {
    garage.update(dt, garageViewport());
    world.renderer.render(garage.scene, garage.camera);
  } else world.renderer.render(world.scene, cam.camera);
  perf.frame(dt, session?.sim ? `${session.sim.done} cars simulated` : '', world.renderer);
}

resize();
requestAnimationFrame(frame);
title();
