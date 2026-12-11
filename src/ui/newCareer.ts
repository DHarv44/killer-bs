import { carOffers, createCareer, FIRST_YEAR, LAST_YEAR, type CarOffer, type CarDeal } from '../career/create';
import { DIFFICULTIES, MAKERS, NAT_NAMES, PRESETS } from '../career/data';
import type { Career, CareerSettings, Difficulty, SeasonPreset } from '../career/types';
import { btn, esc, hex, money, type UiRoot } from './dom';

const SWATCHES = [0xf2efe6, 0x111418, 0xc4302b, 0x2a5db0, 0xf2c230, 0x2f6d3a, 0xe07a1f, 0x6a2c7a, 0x9aa3ad, 0x7d1f2a];
const COUNTRIES = ['FIN', 'SWE', 'FRA', 'ITA', 'GER', 'GBR', 'ESP', 'POR', 'NOR', 'AUT', 'BEL', 'USA', 'JPN', 'NZL', 'ARG', 'KEN'];

/** The career creation wizard: settings, then the car deal, then (in the HQ) hiring. */
export class NewCareerFlow {
  private s: CareerSettings = {
    team: 'Halcyon Rally Team',
    country: 'FIN',
    colors: { body: 0xf2efe6, stripe: 0x2a5db0 },
    difficulty: 'privateer',
    startYear: 1984,
    preset: 'short',
    rallies: 6,
    stages: 6,
    cars: 2,
    reserve: false,
  };
  private step: 'settings' | 'deal' = 'settings';
  private seed = Math.floor(Math.random() * 1e9);

  constructor(
    private ui: UiRoot,
    private done: (c: Career) => void,
    private back: () => void,
  ) {}

  show(keepScroll = true): void {
    this.ui.show(this.step === 'settings' ? this.settingsHtml() : this.dealHtml(), (a, d) => this.act(a, d), keepScroll);
  }

  private act(a: string, d: DOMStringMap): void {
    const s = this.s;
    if (a === 'name') s.team = (d.value ?? '').trim().slice(0, 28) || 'Unnamed Rally Team';
    else if (a === 'country') s.country = d.value ?? 'FIN';
    else if (a === 'body') s.colors.body = Number(d.v);
    else if (a === 'stripe') s.colors.stripe = Number(d.v);
    else if (a === 'difficulty') {
      s.difficulty = d.v as Difficulty;
      if (s.difficulty === 'garage') s.cars = 1;
    } else if (a === 'year') s.startYear = Number(d.v);
    else if (a === 'preset') {
      s.preset = d.v as SeasonPreset;
      const p = PRESETS[s.preset];
      if (s.preset !== 'custom') {
        s.rallies = p.rallies;
        s.stages = p.stages;
      }
    } else if (a === 'rallies') s.rallies = Math.max(3, Math.min(12, s.rallies + Number(d.v)));
    else if (a === 'stages') s.stages = Math.max(1, Math.min(60, s.stages + Number(d.v)));
    else if (a === 'cars') s.cars = Number(d.v);
    else if (a === 'reserve') s.reserve = !s.reserve;
    else if (a === 'next' || a === 'prev') {
      this.step = a === 'next' ? 'deal' : 'settings';
      return this.show(false);
    }
    else if (a === 'cancel') return this.back();
    else if (a === 'works') return this.create({ kind: 'works', maker: d.v! });
    else if (a === 'buy') return this.create({ kind: 'buy', offer: this.offers()[Number(d.v)] });
    if (a !== 'name') this.show();
  }

  private create(deal: CarDeal): void {
    const input = this.ui.el.querySelector<HTMLInputElement>('#team-name');
    if (input) this.s.team = input.value.trim().slice(0, 28) || this.s.team;
    this.done(createCareer({ ...this.s }, deal, this.seed));
  }

  private offers(): CarOffer[] {
    return carOffers(this.s, this.seed);
  }

  private seg(act: string, value: string | number, options: [string | number, string][]): string {
    return `<div class="seg">${options.map(([v, l]) => btn(l, act, { v }, String(v) === String(value) ? 'sel' : '')).join('')}</div>`;
  }

  private settingsHtml(): string {
    const s = this.s;
    const swatch = (act: string, cur: number) =>
      `<div class="swatches">${SWATCHES.map((c) => `<button class="sw${c === cur ? ' sel' : ''}" data-act="${act}" data-v="${c}" style="background:${hex(c)}" aria-label="Color ${hex(c)}"></button>`).join('')}</div>`;
    const card = (act: string, v: string, title: string, blurb: string, sel: boolean) =>
      `<button class="choice${sel ? ' sel' : ''}" data-act="${act}" data-v="${v}"><b>${esc(title)}</b><span>${esc(blurb)}</span></button>`;
    const years = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
    return `<div class="page"><header class="bar-top"><button class="icon-btn" data-act="cancel" aria-label="Back">‹</button><h2>New career</h2></header>
    <div class="scroll"><div class="form">
      <section><h3>Your team</h3>
        <label class="field"><span>Team name</span><input id="team-name" maxlength="28" value="${esc(s.team)}" data-act="name" autocomplete="off" /></label>
        <label class="field"><span>Home country</span><select data-act="country">${COUNTRIES.map((n) => `<option value="${n}"${n === s.country ? ' selected' : ''}>${esc(NAT_NAMES[n])}</option>`).join('')}</select></label>
        <div class="field"><span>Livery</span><div class="livery-row"><div class="livery-prev" style="background:${hex(s.colors.body)}"><i style="background:${hex(s.colors.stripe)}"></i></div><div>${swatch('body', s.colors.body)}${swatch('stripe', s.colors.stripe)}</div></div></div>
      </section>
      <section><h3>How you start</h3><div class="choices">
        ${(Object.keys(DIFFICULTIES) as Difficulty[]).map((k) => card('difficulty', k, DIFFICULTIES[k].label, DIFFICULTIES[k].blurb, s.difficulty === k)).join('')}
      </div></section>
      <section><h3>Era</h3><p class="note">The career ends with the 1986 season, when Group B ended. Starting earlier means a longer career.</p>
        ${this.seg('year', s.startYear, years.map((y) => [y, String(y)]))}
      </section>
      <section><h3>Season length</h3><div class="choices">
        ${(Object.keys(PRESETS) as SeasonPreset[]).map((k) => card('preset', k, PRESETS[k].label, PRESETS[k].blurb, s.preset === k)).join('')}
      </div>
      ${s.preset === 'custom' ? `<div class="steppers"><div class="stepper"><span>Rallies a season</span>${btn('−', 'rallies', { v: -1 })}<b>${s.rallies}</b>${btn('+', 'rallies', { v: 1 })}</div><div class="stepper"><span>Stages a rally</span>${btn('−', 'stages', { v: -1 })}<b>${s.stages}</b>${btn('+', 'stages', { v: 1 })}</div></div>` : ''}
      </section>
      <section><h3>Cars</h3><p class="note">More cars cost more, but give more chances to score. Field sizes follow the real entry lists of the era, scaled to the season length.</p>
        ${this.seg('cars', s.cars, [[1, '1 car'], [2, '2 cars'], [3, '3 cars']])}
        <label class="check"><input type="checkbox" ${s.reserve ? 'checked' : ''} data-act="reserve" /> Keep a reserve driver on the payroll</label>
      </section>
    </div></div>
    <footer class="bar-bottom">${btn('Choose a car', 'next', {}, 'primary')}</footer></div>`;
  }

  private dealHtml(): string {
    const s = this.s;
    let body: string;
    if (s.difficulty === 'works') {
      body = `<p class="note">A manufacturer builds your cars and pays the bills. Its board sets the target and decides how patient it is.</p><div class="list">${MAKERS.map(
        (m) => `<div class="item"><div class="item-main"><div class="livery-prev sm" style="background:${hex(m.livery.body)}"><i style="background:${hex(m.livery.stripe)}"></i></div><div><b>${esc(m.name)}</b> <span class="dim">${esc(NAT_NAMES[m.nat] ?? m.nat)}</span><p>${esc(m.blurb)}</p>
        <p class="dim">Power ${pct(m.power)} · handling ${pct(m.handling)} · reliability ${pct(m.reliability)} · board patience ${'●'.repeat(m.patience)}</p></div></div>${btn('Sign', 'works', { v: m.name }, 'primary')}</div>`,
      ).join('')}</div>`;
    } else {
      const offers = this.offers();
      body = `<p class="note">${s.difficulty === 'garage' ? 'A used production car to start in Group N. A new design, built and homologated, is the way up to Group A and Group B.' : 'A customer car. Last year\'s works cars are fast and worn; a new Group A car is slower and cheaper to run.'} You need ${s.cars} of them.</p><div class="list">${offers
        .map(
          (o, i) => `<div class="item"><div class="item-main"><div><b>${esc(o.maker)} · Group ${o.cls} · ${o.year}</b><p>${esc(o.note)}</p><p class="dim">Development ${o.level}/${o.cap} · condition ${Math.round(o.wear * 100)}% · ${money(o.price)} each, ${money(o.price * s.cars)} for ${s.cars}</p></div></div>${btn('Buy', 'buy', { v: i }, 'primary', o.price * s.cars > DIFFICULTIES[s.difficulty].money)}</div>`,
        )
        .join('')}</div>`;
    }
    return `<div class="page"><header class="bar-top"><button class="icon-btn" data-act="prev" aria-label="Back">‹</button><h2>${s.difficulty === 'works' ? 'Choose a manufacturer' : 'Buy your car'}</h2></header><div class="scroll"><div class="form">${body}</div></div></div>`;
  }
}

const pct = (x: number) => `${x >= 1 ? '+' : '−'}${Math.round(Math.abs(x - 1) * 100)}%`;
