import { playerTeam } from '../career/create';
import { NAT_NAMES, RALLIES } from '../career/data';
import { driverStandings, teamStandings } from '../career/season';
import type { Career } from '../career/types';
import { btn, esc, money, type UiRoot } from './dom';
import { GARAGE_CHANGES_CARS, garageAct, garageTab, newGarageState, type GarageTabState } from './hqGarage';
import { intelTab, moneyAct, moneyTab } from './hqMoney';
import { crewProblems, newTeamState, TEAM_NAVIGATES, teamAct, teamTab, type TeamTabState } from './hqTeam';

export type HqTab = 'rally' | 'team' | 'garage' | 'money' | 'intel' | 'table';
const TABS: [HqTab, string][] = [
  ['rally', 'Rally'],
  ['team', 'Team'],
  ['garage', 'Garage'],
  ['money', 'Money'],
  ['intel', 'Intel'],
  ['table', 'Table'],
];
/** Simple line icons for the tab bar (24×24, stroked). */
const ICON: Record<HqTab, string> = {
  rally: '<path d="M6 21V4M6 4h11l-2 4 2 4H6"/>',
  team: '<circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9.5" r="2.4"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M15 14.5c3 0 6 1.8 6 5.5"/>',
  garage: '<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5a4 4 0 0 0-2-2z"/>',
  money: '<path d="M12 3v18M16.5 7.5c-.6-1.6-2.4-2.5-4.5-2.5-2.6 0-4.5 1.3-4.5 3.3 0 4.7 9.5 2.6 9.5 7.3 0 2-2 3.4-5 3.4-2.4 0-4.3-1-5-2.8"/>',
  intel: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  table: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1.5 4.5 3.5 4.5M17 6h3c0 3-1.5 4.5-3.5 4.5"/>',
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SURF: Record<string, string> = { gravel: 'gravel', tarmac: 'tarmac', snow: 'snow and ice' };

export interface HqHooks {
  startRally(): void;
  skipRally(): void;
  save(): void;
  quit(): void;
  /** Point the workshop camera at one car (index into the crews), or the line-up. */
  focusCar(i: number | null): void;
  /** The cars changed shape or condition: redraw them. */
  refreshCars(): void;
}

/** Team headquarters: the hub between rallies. */
export class Hq {
  tab: HqTab = 'rally';
  private team: TeamTabState = newTeamState();
  private garage: GarageTabState = newGarageState();
  private table: 'drivers' | 'teams' | 'A' | 'N' = 'drivers';

  constructor(
    private ui: UiRoot,
    private c: Career,
    private hooks: HqHooks,
  ) {}

  show(keepScroll = false): void {
    const c = this.c;
    const me = playerTeam(c);
    const body = this.tab === 'rally' ? this.rallyTab() : this.tab === 'team' ? teamTab(c, this.team) : this.tab === 'garage' ? garageTab(c, this.garage) : this.tab === 'money' ? moneyTab(c) : this.tab === 'intel' ? intelTab(c) : this.tableTab();
    const html = `<div class="page hq"><header class="bar-top"><button class="icon-btn" data-act="quit" aria-label="Main menu">‹</button>
      <div class="hq-title"><b>${esc(me.name)}</b><span class="dim">${c.year} · round ${Math.min(c.round + 1, c.calendar.length)}/${c.calendar.length}</span></div>
      <b class="cash ${c.money < 0 ? 'bad' : ''}">${money(c.money)}</b></header>
      <div class="scroll">${body}</div>
      <nav class="tabs" aria-label="Headquarters">${TABS.map(([k, l]) => `<button class="tab${k === this.tab ? ' sel' : ''}" data-act="tab" data-v="${k}" aria-current="${k === this.tab ? 'page' : 'false'}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg><span>${l}</span></button>`).join('')}</nav></div>`;
    this.ui.show(html, (a, d) => this.act(a, d), keepScroll);
    // Portrait shows the workshop picture only on the Garage tab: elsewhere the page gets the room.
    document.body.dataset.hqtab = this.tab;
    this.hooks.focusCar(this.tab === 'garage' && this.garage.view === 'cars' ? this.garage.car : null);
  }

  private act(a: string, d: DOMStringMap): void {
    const c = this.c;
    if (a === 'tab') {
      this.tab = d.v as HqTab;
      this.team.seat = null;
      this.garage.armed = null;
      return this.show();
    }
    if (a === 'quit') return this.hooks.quit();
    if (a === 'go') return this.hooks.startRally();
    if (a === 'skip') return this.hooks.skipRally();
    if (a === 'table') {
      this.table = d.v as typeof this.table;
      return this.show(true);
    }
    const msg = this.tab === 'team' ? teamAct(c, this.team, a, d) : this.tab === 'garage' ? garageAct(c, this.garage, a, d) : moneyAct(c, a, d);
    if (msg) this.ui.toast(msg);
    if (this.tab === 'garage' && GARAGE_CHANGES_CARS.has(a)) this.hooks.refreshCars();
    this.hooks.save();
    // Switching car or sub-view starts at the top; everything else keeps the place.
    const top = (this.tab === 'garage' && (a === 'view' || a === 'car')) || (this.tab === 'team' && TEAM_NAVIGATES.has(a));
    this.show(!top);
  }

  private rallyTab(): string {
    const c = this.c;
    const round = c.calendar[c.round];
    const def = RALLIES[round.def];
    const problems = crewProblems(c);
    const surfaces = [...new Set(round.stages.map((s) => s.surface))].map((s) => SURF[s]).join(' and ');
    const km = round.stages.reduce((a, s) => a + s.length - 155, 0) / 1000;
    const me = playerTeam(c);
    const next = `<div class="rally-card"><p class="kicker">Round ${c.round + 1} · ${MONTHS[def.month - 1]} ${c.year}</p><h2>${esc(def.name)}</h2>
      <p class="dim">${esc(NAT_NAMES[def.nat] ?? def.nat)} · ${round.stages.length} stage${round.stages.length === 1 ? '' : 's'} · ${km.toFixed(0)} km of ${surfaces} · ${round.fieldSize} entries</p>
      <p>${esc(def.blurb)}</p>
      ${problems.length ? `<p class="bad">${problems.map(esc).join(' ')}</p>` : ''}
      <div class="actions">${problems.length ? btn('Hire your crews', 'tab', { v: 'team' }, 'primary') : btn('Go to the rally', 'go', {}, 'primary')}${me.works ? '' : btn('Skip this one', 'skip')}</div></div>`;
    const cal = c.calendar
      .map((r, i) => {
        const d = RALLIES[r.def];
        const cur = i === c.round;
        return `<tr class="${cur ? 'cur' : ''}"><td>${MONTHS[d.month - 1]}</td><td>${esc(d.name)}</td><td>${r.done ? esc(r.myBest ?? '') : cur ? 'Next' : ''}</td><td class="dim">${r.done ? esc(r.winner ?? '') : ''}</td></tr>`;
      })
      .join('');
    const ds = driverStandings(c).slice(0, 5);
    return `<div class="tab-rally">${next}
      <section><h3>${c.year} calendar</h3><table class="cal"><tbody>${cal}</tbody></table></section>
      ${ds.length ? `<section><h3>Championship</h3>${standingTable(ds.map((r) => [r.name, r.team, r.points]), this.mine())}</section>` : ''}
    </div>`;
  }

  private mine(): Set<string> {
    const me = playerTeam(this.c);
    return new Set([me.name, ...this.c.people.filter((p) => p.teamId === me.id && p.role === 'driver').map((p) => p.name)]);
  }

  private tableTab(): string {
    const c = this.c;
    const rows =
      this.table === 'teams'
        ? teamStandings(c).map((r) => [r.name, `${r.team} · Group ${r.cls}`, r.points] as [string, string, number])
        : driverStandings(c, this.table === 'drivers' ? undefined : this.table).map((r) => [r.name, r.team, r.points] as [string, string, number]);
    const seg = (['drivers', 'teams', 'A', 'N'] as const).map((k) => btn(k === 'drivers' ? 'Drivers' : k === 'teams' ? 'Teams' : `Group ${k}`, 'table', { v: k }, k === this.table ? 'sel' : '')).join('');
    return `<div class="tab-table"><div class="seg">${seg}</div>${rows.length ? standingTable(rows, this.mine()) : '<p class="dim">No points scored yet this season.</p>'}
      <p class="note">Points for the top ten overall: 20, 15, 12, 10, 8, 6, 4, 3, 2, 1. Teams score with their best car. Groups A and N score on class position.</p></div>`;
  }
}

function standingTable(rows: [string, string, number][], mine: Set<string>): string {
  return `<table class="standings"><tbody>${rows
    .map(([n, t, p], i) => `<tr class="${mine.has(n) ? 'me' : ''}"><td>${i + 1}</td><td>${esc(n)}</td><td class="dim">${esc(t)}</td><td>${p}</td></tr>`)
    .join('')}</tbody></table>`;
}
