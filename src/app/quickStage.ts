import { Rng } from '../core/rng';
import type { StageView } from '../game/stageView';
import { renderResults } from '../hud/results';
import { segmented, type Screens } from '../hud/screens';
import { enterFullscreen, isTouchDevice, storage } from '../platform/device';
import type { CamMode } from '../render/cameras';
import { generateField } from '../sim/entries';
import { describeStage, teamSetup, type Setup } from '../sim/setup';
import { courseSpec, type Course } from '../stage/spec';
import { RALLIES } from '../career/data';
import type { Stage } from '../stage/stage';
import { WatchSession, type WatchDeps } from './watchSession';

export interface QuickDeps {
  deps: WatchDeps;
  view: StageView;
  screens: Screens;
  setPhase(p: string): void;
  camMode(): CamMode;
  setSession(s: WatchSession | null): void;
  title(): void;
}

const SURF_NAME = { gravel: 'gravel', tarmac: 'tarmac', snow: 'snow' } as const;

/**
 * Courses for a quick stage: the three plain surfaces, then every rally of
 * the calendar on each of its surfaces, with that rally's roughness, jumps,
 * road width and crowds.
 */
const COURSES: Course[] = [
  { id: 'forest', label: 'Forest · gravel', surface: 'gravel' },
  { id: 'mountain', label: 'Mountain · tarmac', surface: 'tarmac' },
  { id: 'snow', label: 'Snow · snow', surface: 'snow' },
  ...RALLIES.flatMap((r) =>
    [...new Set(r.surfaces)].map((surface): Course => ({
      id: `${r.id}-${surface}`,
      label: `${r.name} · ${SURF_NAME[surface]}`,
      surface,
      character: { rough: r.rough, abrasion: r.abrasion, jumps: r.jumps, width: r.width, crowd: r.crowd },
    })),
  ),
];

/** A single stage, outside any career: pick a setup, watch a field of 12–48 cars. */
export class QuickStage {
  private seed = Number(storage.get('rally.stageSeed')) || 1984;
  private fieldSize = Number(storage.get('rally.field')) || 24;
  private setup: Setup = {
    tire: storage.get('rally.tire') === 'hard' ? 'hard' : 'soft',
    suspension: (['soft', 'medium', 'stiff'] as const).find((v) => v === storage.get('rally.susp')) ?? 'medium',
  };
  private course: Course = COURSES.find((c) => c.id === storage.get('rally.course')) ?? COURSES[0];
  private stage: Stage | null = null;
  private session: WatchSession | null = null;

  constructor(private q: QuickDeps) {
    segmented('seg-field', 'field', String(this.fieldSize), (v) => {
      this.fieldSize = Number(v);
      storage.set('rally.field', v);
      this.info();
    });
    const sel = document.getElementById('sel-course') as HTMLSelectElement;
    sel.innerHTML = COURSES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('');
    sel.value = this.course.id;
    sel.addEventListener('change', () => {
      this.course = COURSES.find((c) => c.id === sel.value) ?? COURSES[0];
      storage.set('rally.course', this.course.id);
      this.load(this.seed);
    });
    segmented('seg-tire', 'tire', this.setup.tire, (v) => {
      this.setup.tire = v as Setup['tire'];
      storage.set('rally.tire', v);
    });
    segmented('seg-susp', 'susp', this.setup.suspension, (v) => {
      this.setup.suspension = v as Setup['suspension'];
      storage.set('rally.susp', v);
    });
  }

  open(): void {
    this.load(this.seed);
  }

  act(a: string): void {
    if (a === 'go') this.go();
    else if (a === 'new') this.load(Math.floor(Math.random() * 100000) + 1);
    else if (a === 'setup') {
      this.stop();
      this.startLine();
      this.q.screens.show('setup');
      this.q.setPhase('setup');
    } else if (a === 'again' && this.session) {
      this.session.pb.clock = 0;
      this.session.director.setAuto();
      this.q.screens.show(null);
      this.q.setPhase('watch');
    }
  }

  private stop(): void {
    this.session?.dispose();
    this.session = null;
    this.q.setSession(null);
  }

  private load(seed: number): void {
    this.stop();
    this.seed = seed;
    storage.set('rally.stageSeed', String(seed));
    this.q.screens.setText('loading-text', 'Building stage');
    this.q.screens.show('loading');
    this.q.setPhase('loading');
    requestAnimationFrame(() =>
      setTimeout(() => {
        this.stage = this.q.view.load(courseSpec(this.course, seed));
        this.q.deps.world.setMood(this.course.surface);
        this.q.deps.dust.setSurface(this.course.surface);
        this.info();
        this.startLine();
        this.q.screens.show('setup');
        this.q.setPhase('setup');
      }, 30),
    );
  }

  private info(): void {
    const st = this.stage;
    if (!st) return;
    const s = this.q.screens;
    const kind = { gravel: ['Forest stage', 'gravel'], tarmac: ['Mountain stage', 'tarmac'], snow: ['Snow stage', 'snow and ice'] }[this.course.surface];
    s.setText('stage-name', `${this.course.character ? this.course.label.split(' · ')[0] : kind[0]} ${this.seed}`);
    s.setText('stage-meta', `${((st.finishS - st.startS) / 1000).toFixed(1)} km of ${kind[1]} · ${this.fieldSize} entries`);
    const ch = describeStage(st.track.rough, st.track.abrasion);
    const rough = ch.broken > 0.5 ? 'Rough, broken road' : ch.broken > 0.25 ? 'Patchy road, rough in places' : 'Smooth, fast road';
    const wear = ch.abrasion > 1.25 ? 'sharp stone that eats tires' : ch.abrasion < 0.8 ? 'soft sandy gravel, easy on tires' : 'average tire wear';
    const extras = [`${st.jumps.length} jump${st.jumps.length === 1 ? '' : 's'}`, `${st.crowd.length} spectators`];
    if (st.features.length) extras.push(`${st.features.length} hairpin climb${st.features.length === 1 ? '' : 's'}`);
    s.setText('stage-character', `${rough} (${Math.round(ch.broken * 100)}% broken) · ${wear} · ${extras.join(' · ')}`);
  }

  private startLine(): void {
    const st = this.stage;
    if (!st) return;
    const tr = st.track;
    const i = tr.indexAt(st.startS - 22);
    const j = tr.indexAt(st.startS + 20);
    const camera = this.q.deps.cam.camera;
    camera.position.set(tr.x[i], tr.y[i] + 3.2, tr.z[i]);
    camera.lookAt(tr.x[j], tr.y[j] + 1, tr.z[j]);
  }

  private go(): void {
    const st = this.stage;
    if (!st) return;
    if (isTouchDevice()) void enterFullscreen();
    this.stop();
    const field = generateField(this.seed * 31 + this.fieldSize, this.fieldSize);
    const ch = describeStage(st.track.rough, st.track.abrasion);
    const rng = new Rng(this.seed ^ 0x5e7);
    for (const e of field) {
      if (e.player) e.setup = { ...this.setup };
      else e.setup = teamSetup(ch, e.works ? 0.8 : e.carClass === 'N' ? 0.3 : 0.45, rng.next(), rng.next(), rng.next());
    }
    this.q.screens.setText('loading-text', 'Simulating the first cars');
    this.q.screens.show('loading');
    this.q.setPhase('loading');
    const results = document.getElementById('btn-results') as HTMLButtonElement;
    results.hidden = true;
    results.textContent = 'Results';
    this.session = new WatchSession(this.q.deps, st, field, this.seed ^ 0x5151, this.q.camMode(), {
      ready: () => {
        this.q.screens.show(null);
        this.q.setPhase('watch');
      },
      simDone: () => (results.hidden = false),
      error: (m) => this.q.screens.setText('loading-text', `Simulation failed: ${m}`),
    });
    this.q.setSession(this.session);
  }

  results(): void {
    const s = this.session;
    if (!s || !s.simDone) return;
    s.skipToEnd();
    (document.getElementById('results-table') as HTMLTableElement).innerHTML = renderResults(s.pb);
    const sim = s.sim;
    const avg = sim && sim.perCar.length ? sim.perCar.reduce((a, b) => a + b, 0) / sim.perCar.length : 0;
    this.q.screens.setText('bench', sim ? `Simulated ${sim.done} cars in ${(sim.totalMs / 1000).toFixed(1)} s on this device: ${avg.toFixed(0)} ms per car.` : '');
    this.q.screens.show('results');
    this.q.setPhase('results');
  }
}
