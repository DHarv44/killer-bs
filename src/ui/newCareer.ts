import { carOffers, createCareer, FIRST_YEAR, LAST_YEAR, teamsForSale, worksBudget, type CarDeal, type CarOffer, type TeamForSale } from '../career/create';
import { makerOf } from '../career/carPerf';
import { DIFFICULTIES, MAKERS, NAT_NAMES, PRESET_ROUNDS, PRESETS, RALLIES } from '../career/data';
import type { Career, CareerSettings, Difficulty, SeasonPreset } from '../career/types';
import type { CarClass } from '../sim/entries';
import type { GarageCar } from '../render/garageScene';
import { btn, esc, hex, money, type UiRoot } from './dom';
import { makerStats, pctOf, statRow } from './hqGarage';

const SWATCHES = [0xf2efe6, 0x111418, 0xc4302b, 0x2a5db0, 0xf2c230, 0x2f6d3a, 0xe07a1f, 0x6a2c7a, 0x9aa3ad, 0x7d1f2a];
const COUNTRIES = ['FIN', 'SWE', 'FRA', 'ITA', 'GER', 'GBR', 'ESP', 'POR', 'NOR', 'AUT', 'BEL', 'USA', 'JPN', 'NZL', 'ARG', 'KEN'];

/** Period paint schemes: a quick start before custom colors. */
const SCHEMES: { name: string; body: number; stripe: number }[] = [
  { name: 'Works white', body: 0xf2efe6, stripe: 0x2a5db0 },
  { name: 'Corsa red', body: 0xc4302b, stripe: 0xf2efe6 },
  { name: 'Night run', body: 0x111418, stripe: 0xf2c230 },
  { name: 'Forest', body: 0x2f6d3a, stripe: 0xf2efe6 },
  { name: 'Sunburst', body: 0xf2c230, stripe: 0x111418 },
  { name: 'Tangerine', body: 0xe07a1f, stripe: 0x111418 },
  { name: 'Royal', body: 0x2a5db0, stripe: 0xf2c230 },
  { name: 'Claret', body: 0x7d1f2a, stripe: 0xf2c230 },
];

const NAME_A = ['Halcyon', 'Northlight', 'Polaris', 'Tempest', 'Meridian', 'Kestrel', 'Sterling', 'Vortex', 'Cobalt', 'Saltire', 'Granite', 'Aurora', 'Ridgeway', 'Falcon'];
const NAME_B = ['Rally Team', 'Racing', 'Motorsport', 'Rallysport', 'Competition', 'Sport', 'Rally Engineering'];

const STEPS = [
  ['team', 'Team'],
  ['start', 'Start'],
  ['season', 'Season'],
  ['car', 'Car'],
  ['sign', 'Sign'],
] as const;
type Step = (typeof STEPS)[number][0];

/** What each way in gives you, in the player's terms. Money and crew come from the rules. */
const START_FACTS: Record<Difficulty, { car: string; sponsors: string; feel: string }> = {
  garage: { car: 'A used Group N production car', sponsors: 'None yet', feel: 'The long road' },
  privateer: { car: 'A customer Group B, or a new Group A', sponsors: 'One small sponsor', feel: 'Balanced' },
  works: { car: 'New works Group B cars', sponsors: 'The factory pays', feel: 'High pressure' },
  takeover: { car: 'Whatever the team runs', sponsors: 'Offers match its name', feel: 'Buy in' },
};

type SaleFilter = 'works' | CarClass;

const ERA: Record<number, string> = {
  1982: 'Group B arrives. Four-wheel drive is new and unproven.',
  1983: 'Rear-drive cars still rule the tarmac.',
  1984: 'Mid-engine four-wheel-drive cars change everything.',
  1985: 'Over 500 horsepower. The fastest season yet.',
  1986: 'The last season, with crowds standing in the road.',
};

export interface NewCareerHooks {
  done(c: Career): void;
  back(): void;
  /** Show this car in the showroom. */
  preview(car: GarageCar): void;
}

/** The career creation wizard: team, start, season, car, then sign. Hiring follows in the HQ. */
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
  private step = 0;
  private reached = 0;
  /** Chosen offer index (buy) or maker name (works). */
  private pick: number | string | null = null;
  private seed = Math.floor(Math.random() * 1e9);
  /** Takeover: keep the team's name and colors, or put yours on it. */
  private rebrand = true;
  private saleFilter: SaleFilter = 'works';
  /** The world the takeover pick was made in: a changed world voids the pick. */
  private pickWorld = '';
  private saleCache: { key: string; list: TeamForSale[] } | null = null;

  constructor(
    private ui: UiRoot,
    private hooks: NewCareerHooks,
  ) {}

  show(keepScroll = false): void {
    this.ui.show(this.html(), (a, d) => this.act(a, d), keepScroll);
    this.hooks.preview(this.previewCar());
  }

  private get stepId(): Step {
    return STEPS[this.step][0];
  }

  private label(i: number): string {
    return STEPS[i][0] === 'car' && this.s.difficulty === 'takeover' ? 'Buy' : STEPS[i][1];
  }

  /** Everything the generated world depends on. */
  private worldKey(): string {
    const s = this.s;
    return `${this.seed}|${s.startYear}|${s.preset}|${s.cars}`;
  }

  private sales(): TeamForSale[] {
    const key = this.worldKey();
    if (this.saleCache?.key !== key) this.saleCache = { key, list: teamsForSale({ ...this.s, colors: { ...this.s.colors } }, this.seed) };
    return this.saleCache.list;
  }

  private sale(): TeamForSale | null {
    if (this.s.difficulty !== 'takeover' || typeof this.pick !== 'number' || this.pickWorld !== this.worldKey()) return null;
    return this.sales().find((x) => x.team.id === this.pick) ?? null;
  }

  private syncName(): void {
    const input = this.ui.el.querySelector<HTMLInputElement>('#team-name');
    if (input) this.s.team = input.value.trim().slice(0, 28) || 'Unnamed Rally Team';
  }

  private act(a: string, d: DOMStringMap): void {
    const s = this.s;
    this.syncName();
    let top = false;
    switch (a) {
      case 'name':
        s.team = (d.value ?? '').trim().slice(0, 28) || 'Unnamed Rally Team';
        return;
      case 'random-name': {
        const r = (xs: string[]) => xs[Math.floor(Math.random() * xs.length)];
        s.team = `${r(NAME_A)} ${r(NAME_B)}`;
        break;
      }
      case 'country':
        s.country = d.value ?? 'FIN';
        return;
      case 'scheme':
        s.colors = { body: SCHEMES[Number(d.v)].body, stripe: SCHEMES[Number(d.v)].stripe };
        break;
      case 'body':
        s.colors = { ...s.colors, body: Number(d.v) };
        break;
      case 'stripe':
        s.colors = { ...s.colors, stripe: Number(d.v) };
        break;
      case 'difficulty':
        if (s.difficulty !== d.v) this.pick = null;
        s.difficulty = d.v as Difficulty;
        if (s.difficulty === 'garage') s.cars = 1;
        break;
      case 'year':
        if (s.startYear !== Number(d.v)) this.pick = null;
        s.startYear = Number(d.v);
        break;
      case 'preset': {
        s.preset = d.v as SeasonPreset;
        const p = PRESETS[s.preset];
        if (s.preset !== 'custom') {
          s.rallies = p.rallies;
          s.stages = p.stages;
        }
        break;
      }
      case 'rallies':
        s.rallies = Math.max(3, Math.min(12, s.rallies + Number(d.v)));
        break;
      case 'stages':
        s.stages = Math.max(1, Math.min(60, s.stages + Number(d.v)));
        break;
      case 'cars':
        s.cars = Number(d.v);
        break;
      case 'reserve':
        s.reserve = !s.reserve;
        break;
      case 'pick':
        this.pick = s.difficulty === 'works' ? (d.v ?? null) : Number(d.v);
        this.pickWorld = this.worldKey();
        break;
      case 'sale-filter':
        this.saleFilter = d.v as SaleFilter;
        break;
      case 'rebrand':
        this.rebrand = !this.rebrand;
        break;
      case 'goto':
        if (Number(d.v) <= this.reached) this.step = Number(d.v);
        top = true;
        break;
      case 'next':
        if (this.blocker()) return;
        if (this.step === STEPS.length - 1) return this.create();
        this.step++;
        this.reached = Math.max(this.reached, this.step);
        top = true;
        break;
      case 'prev':
        if (this.step === 0) return this.hooks.back();
        this.step--;
        top = true;
        break;
      default:
        return;
    }
    this.show(!top);
  }

  /** Why the player cannot go on from this step, or null. */
  private blocker(): string | null {
    if (this.stepId === 'car' || this.stepId === 'sign') {
      const deal = this.deal();
      if (!deal) return this.s.difficulty === 'works' ? 'Choose a manufacturer.' : this.s.difficulty === 'takeover' ? 'Choose a team to buy.' : 'Choose a car.';
      if (deal.kind === 'buy' && deal.offer.price * this.s.cars > this.startMoney()) return `Short by ${money(deal.offer.price * this.s.cars - this.startMoney())}.`;
      const sale = this.sale();
      if (deal.kind === 'takeover' && sale && sale.price > this.startMoney()) return `Short by ${money(sale.price - this.startMoney())}.`;
    }
    return null;
  }

  private create(): void {
    const deal = this.deal();
    if (deal) this.hooks.done(createCareer({ ...this.s, colors: { ...this.s.colors } }, deal, this.seed));
  }

  private offers(): CarOffer[] {
    return carOffers(this.s, this.seed);
  }

  private deal(): CarDeal | null {
    if (this.pick === null) return null;
    if (this.s.difficulty === 'works') return typeof this.pick === 'string' ? { kind: 'works', maker: this.pick } : null;
    if (this.s.difficulty === 'takeover') {
      const sale = this.sale();
      return sale ? { kind: 'takeover', teamId: sale.team.id, rebrand: this.rebrand } : null;
    }
    const offer = typeof this.pick === 'number' ? this.offers()[this.pick] : undefined;
    return offer ? { kind: 'buy', offer } : null;
  }

  private startMoney(): number {
    return DIFFICULTIES[this.s.difficulty].money;
  }

  /** The car in the showroom: the chosen one, or what this kind of start usually gets. */
  private previewCar(): GarageCar {
    const deal = this.deal();
    const s = this.s;
    if (s.difficulty === 'takeover') {
      const sale = this.sale() ?? this.sales()[0];
      const car = sale.cars[0];
      return { archetype: car.archetype, cls: car.cls, livery: this.rebrand || !this.sale() ? { ...s.colors } : { ...sale.team.livery }, damage: 0 };
    }
    if (deal?.kind === 'takeover') throw new Error('unreachable');
    const maker = deal ? (deal.kind === 'works' ? deal.maker : deal.offer.maker) : s.difficulty === 'works' ? MAKERS[0].name : this.offers()[0].maker;
    const cls = deal?.kind === 'buy' ? deal.offer.cls : s.difficulty === 'garage' ? 'N' : 'B';
    return { archetype: makerOf(maker).archetype, cls, livery: { ...s.colors }, damage: 0 };
  }

  // ---------- markup ----------

  private html(): string {
    const id = this.stepId;
    const body = id === 'team' ? this.teamStep() : id === 'start' ? this.startStep() : id === 'season' ? this.seasonStep() : id === 'car' ? this.carStep() : this.signStep();
    const rail = `<ol class="rail">${STEPS.map((_, i) => {
      const label = this.label(i);
      const cls = i === this.step ? 'cur' : i < this.step ? 'done' : i <= this.reached ? 'seen' : '';
      return `<li class="${cls}"><button data-act="goto" data-v="${i}" ${i > this.reached ? 'disabled' : ''} aria-current="${i === this.step ? 'step' : 'false'}"><i></i><span>${label}</span></button></li>`;
    }).join('')}</ol>`;
    const block = this.blocker();
    const last = this.step === STEPS.length - 1;
    const nextLabel = last ? 'Sign the papers' : `Next: ${this.label(this.step + 1)}`;
    // The rail sits under the title bar, or inside it on short landscape screens (CSS picks one).
    return `<div class="page wizard"><header class="bar-top"><button class="icon-btn" data-act="prev" aria-label="Back">‹</button>
        <div class="hq-title"><b>New career</b><span class="dim">Step ${this.step + 1} of ${STEPS.length} · ${this.label(this.step)}</span></div>${rail.replace('class="rail"', 'class="rail in-bar"')}${this.budgetHtml()}</header>
      ${rail}
      <div class="scroll"><div class="form">${body}</div></div>
      <footer class="bar-bottom">${block && this.stepId === 'car' ? `<p class="hint-line bad">${esc(block)}</p>` : ''}${btn(this.step === 0 ? 'Cancel' : 'Back', 'prev')}${btn(nextLabel, 'next', {}, 'primary', !!block)}</footer></div>`;
  }

  /** The money readout in the title bar: what you start with, and what the chosen car leaves. */
  private budgetHtml(): string {
    const s = this.s;
    const deal = this.deal();
    let label = 'Budget';
    let value: string;
    let bad = false;
    if (s.difficulty === 'works') {
      if (deal?.kind === 'works') value = money(worksBudget(deal.maker));
      else {
        const all = MAKERS.map((m) => worksBudget(m.name));
        value = `${money(Math.min(...all))}–${money(Math.max(...all))}`;
      }
      label = 'Factory budget';
    } else if (deal?.kind === 'takeover') {
      const left = this.startMoney() - (this.sale()?.price ?? 0);
      label = `Left of ${money(this.startMoney())}`;
      value = money(left);
      bad = left < 0;
    } else if (deal?.kind === 'buy') {
      const left = this.startMoney() - deal.offer.price * s.cars;
      label = `Left of ${money(this.startMoney())}`;
      value = money(left);
      bad = left < 0;
    } else value = money(this.startMoney());
    return `<div class="budget" aria-live="polite"><span>${esc(label)}</span><b class="cash${bad ? ' bad' : ''}">${value}</b></div>`;
  }

  private teamStep(): string {
    const s = this.s;
    const swatch = (act: string, cur: number) =>
      `<div class="swatches">${SWATCHES.map((c) => `<button class="sw${c === cur ? ' sel' : ''}" data-act="${act}" data-v="${c}" style="background:${hex(c)}" aria-label="Color ${hex(c)}" aria-pressed="${c === cur}"></button>`).join('')}</div>`;
    const schemes = SCHEMES.map((sc, i) => {
      const sel = sc.body === s.colors.body && sc.stripe === s.colors.stripe;
      return `<button class="scheme${sel ? ' sel' : ''}" data-act="scheme" data-v="${i}" aria-pressed="${sel}"><span class="chip-livery" style="--b:${hex(sc.body)};--s:${hex(sc.stripe)}"></span><span>${esc(sc.name)}</span></button>`;
    }).join('');
    return `<section><h3>Name and nation</h3>
        <label class="field"><span>Team name</span><div class="input-row"><input id="team-name" maxlength="28" value="${esc(s.team)}" data-act="name" autocomplete="off" spellcheck="false" />${btn('Random', 'random-name')}</div></label>
        <label class="field"><span>Home country</span><select data-act="country">${COUNTRIES.map((n) => `<option value="${n}"${n === s.country ? ' selected' : ''}>${esc(NAT_NAMES[n])}</option>`).join('')}</select></label>
      </section>
      <section><h3>Livery</h3><p class="note">Your cars wear it on every stage. Pick a scheme, then fine-tune.</p>
        <div class="schemes">${schemes}</div>
        <div class="field"><span>Body</span>${swatch('body', s.colors.body)}</div>
        <div class="field"><span>Stripe</span>${swatch('stripe', s.colors.stripe)}</div>
      </section>`;
  }

  private startStep(): string {
    const s = this.s;
    const cards = (Object.keys(DIFFICULTIES) as Difficulty[])
      .map((k) => {
        const d = DIFFICULTIES[k];
        const f = START_FACTS[k];
        const sel = s.difficulty === k;
        const works = MAKERS.map((m) => worksBudget(m.name));
        const budget = k === 'works' ? `${money(Math.min(...works))}–${money(Math.max(...works))} a season` : k === 'takeover' ? `${money(d.money)} to buy with` : money(d.money);
        return `<button class="start-card${sel ? ' sel' : ''}" data-act="difficulty" data-v="${k}" aria-pressed="${sel}">
          <span class="sc-head"><b>${esc(d.label)}</b><em class="tag">${esc(f.feel)}</em></span>
          <span class="sc-blurb">${esc(d.blurb)}</span>
          <span class="facts"><span><em>Budget</em>${budget}</span><span><em>Car</em>${esc(f.car)}</span><span><em>Mechanics</em>${k === 'takeover' ? 'The team\'s own' : d.crew}</span><span><em>Sponsors</em>${esc(f.sponsors)}</span></span></button>`;
      })
      .join('');
    return `<section><h3>How you start</h3><p class="note">Where you begin decides your money, your car and who you answer to.</p><div class="start-cards">${cards}</div></section>`;
  }

  private seasonStep(): string {
    const s = this.s;
    const years = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
    const eras = years
      .map((y) => {
        const n = LAST_YEAR - y + 1;
        return `<button class="era${y === s.startYear ? ' sel' : ''}" data-act="year" data-v="${y}" aria-pressed="${y === s.startYear}"><b>${y}</b><span>${n} season${n === 1 ? '' : 's'}</span></button>`;
      })
      .join('');
    const presets = (Object.keys(PRESETS) as SeasonPreset[])
      .map((k) => `<button class="choice${s.preset === k ? ' sel' : ''}" data-act="preset" data-v="${k}" aria-pressed="${s.preset === k}"><b>${esc(PRESETS[k].label)}</b><span>${esc(PRESETS[k].blurb)}</span></button>`)
      .join('');
    const garage = s.difficulty === 'garage';
    const takeover = s.difficulty === 'takeover';
    const carSeg = `<div class="seg">${[1, 2, 3].map((n) => btn(`${n} car${n > 1 ? 's' : ''}`, 'cars', { v: n }, n === s.cars ? 'sel' : '', garage && n > 1)).join('')}</div>`;
    return `<section><h3>Era</h3><div class="eras">${eras}</div><p class="era-note">${esc(ERA[s.startYear])} The career ends with the 1986 season, when Group B ended.</p></section>
      <section><h3>Season length</h3><div class="choices">${presets}</div>
        ${s.preset === 'custom' ? `<div class="steppers"><div class="stepper"><span>Rallies a season</span>${btn('−', 'rallies', { v: -1 })}<b>${s.rallies}</b>${btn('+', 'rallies', { v: 1 })}</div><div class="stepper"><span>Stages a rally</span>${btn('−', 'stages', { v: -1 })}<b>${s.stages}</b>${btn('+', 'stages', { v: 1 })}</div></div>` : ''}
        <div class="sum-strip">${this.seasonSummary()}</div></section>
      <section><h3>Entries</h3><p class="note">${takeover ? 'You run the cars the team you buy already has.' : garage ? 'A garage start runs one car.' : 'More cars cost more, but give more chances to score.'} Field sizes follow the real entry lists of the era.</p>
        ${takeover ? '' : carSeg}
        <button class="toggle" role="switch" aria-checked="${s.reserve}" data-act="reserve"><i></i><span>Keep a reserve driver on the payroll<small>Takes the seat when a driver is injured.</small></span></button></section>`;
  }

  private seasonSummary(): string {
    const s = this.s;
    const rallies = s.preset === 'custom' ? s.rallies : PRESETS[s.preset].rallies;
    const defs = PRESET_ROUNDS[Math.max(3, Math.min(12, rallies))];
    const stages = s.preset === 'realistic' ? defs.reduce((a, d) => a + RALLIES[d].realStages, 0) : rallies * (s.preset === 'custom' ? s.stages : PRESETS[s.preset].stages);
    const seasons = LAST_YEAR - s.startYear + 1;
    return `<span><b>${rallies}</b>rallies a season</span><span><b>${stages}</b>stages a season</span><span><b>${seasons}</b>season${seasons === 1 ? '' : 's'}</span>`;
  }

  private takeoverStep(): string {
    const s = this.s;
    const have = this.startMoney();
    const all = this.sales();
    const f = this.saleFilter;
    const list = all.filter((x) => (f === 'works' ? x.team.works : !x.team.works && x.team.cls === f));
    const count = (k: SaleFilter) => all.filter((x) => (k === 'works' ? x.team.works : !x.team.works && x.team.cls === k)).length;
    const seg = `<div class="seg sale-seg">${(['works', 'B', 'A', 'N'] as SaleFilter[]).map((k) => btn(`${k === 'works' ? 'Works' : `Group ${k}`} <small>${count(k)}</small>`, 'sale-filter', { v: k }, k === f ? 'sel' : '')).join('')}</div>`;
    const cards = list
      .map((x) => {
        const t = x.team;
        const sel = this.pick === t.id && this.pickWorld === this.worldKey();
        const left = have - x.price;
        const cars = x.cars.length;
        const dev = Math.round((x.cars.reduce((a, car) => a + Object.values(car.dev).reduce((p, q) => p + q, 0) / 6, 0) / cars) * 10) / 10;
        return `<button class="pick${sel ? ' sel' : ''}${left < 0 ? ' short' : ''}" data-act="pick" data-v="${t.id}" aria-pressed="${sel}">
          <span class="pick-head"><span class="chip-livery" style="--b:${hex(t.livery.body)};--s:${hex(t.livery.stripe)}"></span><b>${esc(t.name)}</b><span class="price">${money(x.price)}</span></span>
          <span class="pick-blurb">${t.works ? `${esc(t.maker)}'s factory team. The factory pulls its money out when you buy.` : `A privateer from ${esc(NAT_NAMES[t.nat] ?? t.nat)}.`} ${cars} ${esc(t.maker)} Group ${t.cls} car${cars > 1 ? 's' : ''}.</span>
          <span class="mini-stats">${statRow('Operation', `${Math.round(t.strength * 100)}%`, Math.round(t.strength * 100))}${statRow('Car level', `${dev}`, pctOf(dev, 0, 8))}${statRow('Reputation', `${x.fame}`, x.fame)}</span>
          <span class="facts"><span><em>Lead driver</em>${x.star ? `${esc(x.star.name)} · ${x.star.rating}` : '—'}</span><span><em>Wage bill</em>${money(x.payroll)}/season</span></span>
          <span class="pick-foot"><span>Price <b>${money(x.price)}</b></span><span class="${left < 0 ? 'bad' : 'dim'}">${left < 0 ? `Short by ${money(-left)}` : `Leaves ${money(left)}`}</span></span></button>`;
      })
      .join('');
    return `<section><h3>Buy a team</h3><p class="note">Every team on the entry lists is for sale at a price. You get its cars, drivers, co-drivers and staff, contracts and wages included. You have ${money(have)}.</p>
        <button class="toggle" role="switch" aria-checked="${this.rebrand}" data-act="rebrand"><i></i><span>Rebrand as ${esc(s.team)}<small>Your name and colors from step 1. Off: keep the team's own.</small></span></button>
        ${seg}<div class="picks">${cards || '<p class="dim">None in this group.</p>'}</div></section>`;
  }

  private carStep(): string {
    const s = this.s;
    const have = this.startMoney();
    if (s.difficulty === 'takeover') return this.takeoverStep();
    if (s.difficulty === 'works') {
      const cards = MAKERS.map((m) => {
        const sel = this.pick === m.name;
        return `<button class="pick${sel ? ' sel' : ''}" data-act="pick" data-v="${esc(m.name)}" aria-pressed="${sel}">
          <span class="pick-head"><span class="chip-livery" style="--b:${hex(m.livery.body)};--s:${hex(m.livery.stripe)}"></span><b>${esc(m.name)}</b><span class="dim">${esc(NAT_NAMES[m.nat] ?? m.nat)}</span><span class="price">${money(worksBudget(m.name))}<small>a season</small></span></span>
          <span class="pick-blurb">${esc(m.blurb)}</span>
          <span class="mini-stats">${makerStats(m)}${statRow('Board patience', '●'.repeat(m.patience) + '○'.repeat(4 - m.patience), pctOf(m.patience, 0, 4))}</span></button>`;
      }).join('');
      return `<section><h3>Choose a manufacturer</h3><p class="note">A manufacturer builds your cars and pays the bills. Its board sets the target and decides how patient it is.</p><div class="picks">${cards}</div></section>`;
    }
    const cards = this.offers()
      .map((o, i) => {
        const sel = this.pick === i;
        const total = o.price * s.cars;
        const left = have - total;
        const lvl = Array.from({ length: 10 }, (_, k) => `<i class="${k < o.level ? 'on' : k < o.cap ? 'cap' : ''}"></i>`).join('');
        return `<button class="pick${sel ? ' sel' : ''}${left < 0 ? ' short' : ''}" data-act="pick" data-v="${i}" aria-pressed="${sel}">
          <span class="pick-head"><span class="cls-badge k${o.cls}">${o.cls}</span><b>${esc(o.maker)}</b><span class="dim">${o.year} design</span><span class="price">${money(o.price)}<small>each</small></span></span>
          <span class="pick-blurb">${esc(o.note)}</span>
          <span class="mini-stats">${statRow('Condition', `${Math.round(o.wear * 100)}%`, Math.round(o.wear * 100), o.wear < 0.8 ? 'hot' : '')}<span class="stat-row"><span>Development</span><span class="pips">${lvl}</span><b>${o.level}/${o.cap}</b></span></span>
          <span class="pick-foot"><span>${s.cars} × ${money(o.price)} = <b>${money(total)}</b></span><span class="${left < 0 ? 'bad' : 'dim'}">${left < 0 ? `Short by ${money(-left)}` : `Leaves ${money(left)}`}</span></span></button>`;
      })
      .join('');
    return `<section><h3>${s.difficulty === 'garage' ? 'Buy your car' : 'Buy your cars'}</h3>
      <p class="note">${s.difficulty === 'garage' ? 'A used production car to start in Group N. A new design, built and homologated, is the way up to Group A and Group B.' : "Last year's works cars are fast and worn; a new Group A car is slower and cheaper to run."} You have ${money(have)} and need ${s.cars}.</p>
      <div class="picks">${cards}</div></section>`;
  }

  private signStep(): string {
    const s = this.s;
    const deal = this.deal();
    const rallies = s.preset === 'custom' ? s.rallies : PRESETS[s.preset].rallies;
    let carLine = '—';
    let moneyLine = money(this.startMoney());
    const sale = this.sale();
    let name = s.team;
    let livery = s.colors;
    let nat = s.country;
    if (deal?.kind === 'takeover' && sale) {
      carLine = `${sale.team.name}: ${sale.cars.length} ${sale.team.maker} Group ${sale.team.cls}`;
      moneyLine = `${money(this.startMoney() - sale.price)} after buying`;
      if (!this.rebrand) ({ name, livery, nat } = { name: sale.team.name, livery: sale.team.livery, nat: sale.team.nat });
    } else if (deal?.kind === 'works') {
      carLine = `${deal.maker} works Group B`;
      moneyLine = `${money(worksBudget(deal.maker))} factory budget`;
    } else if (deal?.kind === 'buy') {
      carLine = `${deal.offer.maker} Group ${deal.offer.cls}, ${deal.offer.year} design`;
      moneyLine = `${money(this.startMoney() - deal.offer.price * s.cars)} after buying`;
    }
    const row = (label: string, value: string, step: number) => `<div class="sg-row"><span>${label}</span><b>${value}</b>${btn('Edit', 'goto', { v: step }, 'link')}</div>`;
    return `<section><div class="entry-form">
        <p class="kicker">Entry form · ${s.startYear} season</p>
        <div class="ef-team"><span class="chip-livery lg" style="--b:${hex(livery.body)};--s:${hex(livery.stripe)}"></span><div><h2>${esc(name)}</h2><p class="dim">${esc(NAT_NAMES[nat] ?? nat)}</p></div></div>
        ${row('Start', `${DIFFICULTIES[s.difficulty].label}`, 1)}
        ${row('Era', `${s.startYear}–${LAST_YEAR}`, 2)}
        ${row('Season', `${PRESETS[s.preset].label} · ${rallies} rallies`, 2)}
        ${deal?.kind === 'takeover' ? '' : row('Entries', `${s.cars} car${s.cars > 1 ? 's' : ''}${s.reserve ? ' + reserve driver' : ''}`, 2)}
        ${row(deal?.kind === 'takeover' ? 'Team' : 'Cars', esc(carLine), 3)}
        ${row('Money', moneyLine, 3)}
      </div>
      <p class="note">${deal?.kind === 'takeover' ? 'The team comes staffed. Check its people and cars at headquarters before the first rally.' : 'Next: sign your drivers, co-drivers and staff at headquarters before the first rally.'}</p></section>`;
  }
}
