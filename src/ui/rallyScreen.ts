import { playerTeam } from '../career/create';
import { RALLIES } from '../career/data';
import { personById } from '../career/people';
import { engineerSetup, stageFor } from '../career/rallyField';
import { classification } from '../career/season';
import type { Career, RallyEntrant, StageOutcome } from '../career/types';
import { hash2 } from '../core/rng';
import { describeStage, type Setup } from '../sim/setup';
import { btn, esc, fmtTime, type UiRoot } from './dom';

const SURF: Record<string, string> = { gravel: 'Gravel', tarmac: 'Tarmac', snow: 'Snow and ice' };

export interface RallyHooks {
  watch(): void;
  simulate(): void;
  finish(): void;
  quit(): void;
}

/** Between stages: the classification, the next stage, service and setups. */
export class RallyScreen {
  serviceNotes: string[] = [];

  constructor(
    private ui: UiRoot,
    private c: Career,
    private hooks: RallyHooks,
  ) {}

  /** The engineer picks setups for the player's cars at service (the player can overrule). */
  engineerPicks(): void {
    const c = this.c;
    const rs = c.rally!;
    const spec = c.calendar[rs.round].stages[rs.stage];
    if (!spec) return;
    const eng = (personById(c, playerTeam(c).engineer)?.rating ?? 4) + c.intel.setupEdge * 20;
    for (const e of rs.entrants.filter((x) => x.player && !x.out)) {
      const h = (k: number) => hash2(e.key, rs.stage, c.seed + k);
      e.setup = engineerSetup(spec, Math.min(20, eng), [h(1), h(2), h(3)]);
    }
  }

  show(keepScroll = false): void {
    const c = this.c;
    const rs = c.rally!;
    const round = c.calendar[rs.round];
    const def = RALLIES[round.def];
    const done = rs.stage >= round.stages.length;
    const mine = rs.entrants.filter((e) => e.player);
    let next = '';
    if (!done) {
      const spec = round.stages[rs.stage];
      const st = stageFor(spec);
      const ch = describeStage(st.track.rough, st.track.abrasion);
      const km = ((st.finishS - st.startS) / 1000).toFixed(1);
      const rough = ch.broken > 0.5 ? 'rough, broken road' : ch.broken > 0.25 ? 'rough in places' : 'smooth and fast';
      const wear = ch.abrasion > 1.25 ? 'sharp stone, hard on tires' : ch.abrasion < 0.8 ? 'easy on tires' : 'average tire wear';
      const crowd = spec.crowd > 0.8 ? 'huge crowds' : spec.crowd > 0.5 ? 'big crowds' : 'a few spectators';
      const extras = [`${st.jumps.length} jump${st.jumps.length === 1 ? '' : 's'}`, ...(st.features.length ? [`${st.features.length} hairpin climb${st.features.length === 1 ? '' : 's'}`] : []), crowd];
      const setups = rs.serviceDue
        ? mine
            .filter((e) => !e.out)
            .map((e) => `<div class="setup-row"><b>${esc(e.name)}</b><label class="setup-k"><span>Tires</span>${this.setupSeg(e, 'tire', [['soft', 'Soft'], ['hard', 'Hard']])}</label><label class="setup-k"><span>Suspension</span>${this.setupSeg(e, 'suspension', [['soft', 'Soft'], ['medium', 'Medium'], ['stiff', 'Stiff']])}</label></div>`)
            .join('')
        : '';
      next = `<div class="rally-card"><p class="kicker">Stage ${rs.stage + 1} of ${round.stages.length}</p><h2>SS${rs.stage + 1} · ${SURF[spec.surface]}, ${km} km</h2>
        <p>${esc(rough[0].toUpperCase() + rough.slice(1))}, ${wear}. ${esc(extras.join(' · '))}.</p>
        ${rs.serviceDue ? `<h4>Service${rs.stage === 0 ? ' before the start' : ''}: setups until the next service</h4><p class="note">Your engineer's picks are set. Soft tires grip but wear on sharp stone; soft suspension for broken roads, stiff for smooth.</p>${setups}${this.serviceNotes.length ? `<ul class="notes">${this.serviceNotes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}` : `<p class="dim">No service before this stage: the cars run as they are.</p>`}
        <div class="actions">${btn('Watch the stage', 'watch', {}, 'primary')}${btn('Simulate it', 'sim')}</div></div>`;
    } else next = `<div class="rally-card"><h2>All stages done</h2>${btn('Finish the rally', 'finish', {}, 'primary')}</div>`;
    const last = rs.outcomes.at(-1);
    const html = `<div class="page rally"><header class="bar-top"><button class="icon-btn" data-act="quit" aria-label="Save and leave">‹</button>
      <div class="hq-title"><b>${esc(def.name)}</b><span class="dim">${c.year} · ${rs.stage === 0 ? 'before the start' : done ? 'all stages run' : `after SS${rs.stage}`}</span></div></header>
      <div class="scroll"><div class="rally-body">${next}${last ? this.lastStage(last) : ''}${this.classTable()}</div></div></div>`;
    this.ui.show(html, (a, d) => this.act(a, d), keepScroll);
  }

  private setupSeg(e: RallyEntrant, key: keyof Setup, opts: [string, string][]): string {
    return `<div class="seg">${opts.map(([v, l]) => btn(l, 'setup', { key: e.key, k: key, v }, e.setup[key] === v ? 'sel' : '')).join('')}</div>`;
  }

  private act(a: string, d: DOMStringMap): void {
    if (a === 'watch') return this.hooks.watch();
    if (a === 'sim') return this.hooks.simulate();
    if (a === 'finish') return this.hooks.finish();
    if (a === 'quit') return this.hooks.quit();
    if (a === 'setup') {
      const e = this.c.rally!.entrants.find((x) => x.key === Number(d.key))!;
      (e.setup as unknown as Record<string, string>)[d.k!] = d.v!;
      this.show(true);
    }
  }

  private lastStage(o: StageOutcome): string {
    const rs = this.c.rally!;
    const times = rs.entrants
      .filter((e) => o.times[e.key] != null)
      .sort((a, b) => o.times[a.key]! - o.times[b.key]!);
    const best = times[0] ? o.times[times[0].key]! : 0;
    const rows = times
      .slice(0, 5)
      .concat(times.filter((e, i) => e.player && i >= 5))
      .map((e) => `<tr class="${e.player ? 'me' : ''}"><td>${times.indexOf(e) + 1}</td><td>${esc(e.name)}</td><td class="dim">${e.cls}</td><td>${fmtTime(o.times[e.key])}</td><td class="dim">${e === times[0] ? '' : `+${(o.times[e.key]! - best).toFixed(1)}`}</td></tr>`)
      .join('');
    return `<section><h3>SS${o.index + 1} ${o.cancelled ? '(cancelled)' : 'times'}</h3>${o.events.length ? `<ul class="notes">${o.events.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<table class="standings"><tbody>${rows}</tbody></table></section>`;
  }

  private classTable(): string {
    const rs = this.c.rally!;
    const cls = classification(rs.entrants);
    if (!rs.outcomes.length) {
      const order = rs.entrants.slice(0, 10).concat(rs.entrants.filter((e, i) => e.player && i >= 10));
      return `<section><h3>Entry list (${rs.entrants.length} cars)</h3><table class="standings"><tbody>${order.map((e) => `<tr class="${e.player ? 'me' : ''}"><td>#${e.number}</td><td>${esc(e.name)}</td><td class="dim">${esc(e.team)}</td><td class="dim">${e.cls}</td></tr>`).join('')}</tbody></table></section>`;
    }
    const lead = cls[0]?.total ?? 0;
    const rows = cls
      .slice(0, 10)
      .concat(cls.filter((e, i) => e.player && i >= 10))
      .map((e) => `<tr class="${e.player ? 'me' : ''}"><td>${cls.indexOf(e) + 1}</td><td>${esc(e.name)}</td><td class="dim">${esc(e.team)}</td><td>${e === cls[0] ? fmtTime(e.total) : `+${fmtTime(e.total - lead)}`}</td></tr>`)
      .join('');
    const outs = rs.entrants.filter((e) => e.out);
    const myOut = outs.filter((e) => e.player).map((e) => `<li class="bad">${esc(e.name)}: ${esc(e.out!)}</li>`).join('');
    return `<section><h3>Rally classification</h3><table class="standings"><tbody>${rows}</tbody></table><p class="dim">${outs.length} of ${rs.entrants.length} cars out.</p>${myOut ? `<ul class="notes">${myOut}</ul>` : ''}</section>`;
  }
}
