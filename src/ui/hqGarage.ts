import { develop, devPrice, devTime, evolution, newDesign, rebuild, rebuildPrice, rebuildWorn, repair, repairPrice, servicePrice, WORN, wornParts } from '../career/actions';
import { carPerf, carScore, evoCost, makerOf, newCarCost, PART_BLURB, PART_LABEL, type CarPerf } from '../career/carPerf';
import { carOf, playerTeam } from '../career/create';
import { MAKERS, NAT_NAMES, type Maker } from '../career/data';
import { personById, shortName } from '../career/people';
import { PARTS, type Car, type Career, type Part } from '../career/types';
import type { CarClass } from '../sim/entries';
import { btn, esc, hex, money } from './dom';

export interface GarageTabState {
  view: 'cars' | 'homologation';
  /** Index into the team's crews. */
  car: number;
  /** The part card that is open. */
  part: Part | null;
  /** New car programme choices. */
  cls: CarClass | null;
  maker: string | null;
  /** A costly action waiting for a second tap. */
  armed: string | null;
}

export const newGarageState = (): GarageTabState => ({ view: 'cars', car: 0, part: null, cls: null, maker: null, armed: null });

export const pctOf = (x: number, lo: number, hi: number) => Math.round(Math.max(0.04, Math.min(1, (x - lo) / (hi - lo))) * 100);
export const mult = (x: number) => `×${x.toFixed(2)}`;
const kg = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x)} kg`;
const risk = (x: number) => `${(x * 100).toFixed(1)}%`;
const condClass = (w: number) => (w < 0.5 ? 'bad' : w < WORN ? 'warn' : 'ok');
/** Why a button is greyed out: say how much is missing. */
const need = (c: Career, cost: number) => (c.money < cost ? `<p class="need">${money(cost - c.money)} short.</p>` : '');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function statRow(label: string, value: string, fill: number, tone = ''): string {
  return `<span class="stat-row ${tone}"><span>${esc(label)}</span><span class="statbar"><i style="width:${fill}%"></i></span><b>${value}</b></span>`;
}

function specRows(p: CarPerf): string {
  return (
    statRow('Power', mult(p.power), pctOf(p.power, 0.7, 1.35)) +
    statRow('Grip', mult(p.grip), pctOf(p.grip, 0.9, 1.12)) +
    statRow('Weight', kg(p.mass), pctOf(-p.mass, -40, 90)) +
    statRow('Breakdown risk', `${risk(p.fragility)} a stage`, pctOf(p.fragility, 0, 0.06), p.fragility > 0.03 ? 'hot' : '')
  );
}

/** Level pips: developed, allowed by the papers, beyond the papers. */
function pips(car: Car, part: Part, busy: boolean): string {
  return `<span class="pips">${Array.from({ length: 10 }, (_, k) => `<i class="${k < car.dev[part] ? 'on' : k === car.dev[part] && busy ? 'next' : k < car.cap ? 'cap' : ''}"></i>`).join('')}</span>`;
}

/** What one step of a change does to the numbers: only what moves. */
function deltas(a: CarPerf, b: CarPerf): string {
  const out: string[] = [];
  if (Math.abs(b.power - a.power) > 0.0005) out.push(`Power ${a.power.toFixed(3)} → <b>${b.power.toFixed(3)}</b>`);
  if (Math.abs(b.grip - a.grip) > 0.0005) out.push(`Grip ${a.grip.toFixed(3)} → <b>${b.grip.toFixed(3)}</b>`);
  if (b.mass !== a.mass) out.push(`Weight ${kg(a.mass)} → <b>${kg(b.mass)}</b>`);
  if (Math.abs(b.fragility - a.fragility) > 0.00005) out.push(`Risk ${risk(a.fragility)} → <b>${risk(b.fragility)}</b>`);
  if (b.safety !== a.safety) out.push(`Cockpit safety ${a.safety} → <b>${b.safety}</b>`);
  return out.length ? `<ul class="deltas">${out.map((l) => `<li>${l}</li>`).join('')}</ul>` : '';
}

function partCard(c: Career, st: GarageTabState, car: Car, part: Part): string {
  const busy = c.projects.find((x) => x.carId === car.id && x.part === part);
  const open = st.part === part;
  const w = car.wear[part];
  const atCap = car.dev[part] >= car.cap;
  const chip = busy ? `<em class="chip dev">In development</em>` : w < WORN ? `<em class="chip ${condClass(w)}">Worn</em>` : atCap ? `<em class="chip">At limit</em>` : '';
  const head = `<span class="pc-head"><b>${esc(PART_LABEL[part])}</b>${chip}<span class="lvl">${car.dev[part]}<small>/${car.cap}</small></span></span>
    ${pips(car, part, !!busy)}
    <span class="cond ${condClass(w)}"><span>Condition</span><span class="statbar"><i style="width:${Math.round(w * 100)}%"></i></span><b>${Math.round(w * 100)}%</b></span>`;
  if (!open) return `<button class="part-card" data-act="part" data-v="${part}" aria-expanded="false">${head}</button>`;

  const now = carPerf(car);
  const dev = devPrice(c, car, part);
  const rb = rebuildPrice(c, car, part);
  const blueprint = c.intel.blueprints.includes(part);
  let develop = '';
  if (busy) develop = `<p class="note">The engineers are on it: level ${car.dev[part] + 1} is ready in ${plural(busy.ready, 'rally', 'rallies')}.</p>`;
  else if (atCap) develop = `<p class="note">At the homologation limit. An evolution lifts it to ${car.cap + 2}.</p>${btn('Go to homologation', 'view', { v: 'homologation' })}`;
  else {
    const next = carPerf({ ...car, dev: { ...car.dev, [part]: car.dev[part] + 1 } });
    develop = `<div class="pc-act"><div><h4>Develop to level ${car.dev[part] + 1}</h4>${deltas(now, next)}<p class="dim">Ready in ${plural(devTime(c), 'rally', 'rallies')}${blueprint ? ' · half price with stolen drawings' : ''}</p>${need(c, dev)}</div>
      ${btn(`Develop · ${money(dev)}`, 'dev', { part }, 'primary', c.money < dev)}</div>`;
  }
  const fresh = carPerf({ ...car, wear: { ...car.wear, [part]: 1 } });
  const rebuildBlock =
    w >= 0.995
      ? ''
      : `<div class="pc-act"><div><h4>Rebuild to fresh</h4>${deltas(now, fresh) || '<p class="dim">No change on paper, but worn parts break more.</p>'}${need(c, rb)}</div>${btn(`Rebuild · ${money(rb)}`, 'rebuild', { part }, '', c.money < rb)}</div>`;
  return `<div class="part-card open" aria-expanded="true"><button class="pc-close" data-act="part" data-v="${part}" aria-label="Close">${head}</button>
    <p class="pc-blurb">${esc(PART_BLURB[part])}</p>${develop}${rebuildBlock}</div>`;
}

function carsView(c: Career, st: GarageTabState): string {
  const me = playerTeam(c);
  const i = Math.min(st.car, me.crews.length - 1);
  const crew = me.crews[i];
  const car = carOf(c, crew.car)!;
  const perf = carPerf(car);
  const driver = personById(c, crew.driver);

  const switcher =
    me.crews.length > 1
      ? `<div class="car-switch" role="tablist">${me.crews
          .map((cr, k) => {
            const x = carOf(c, cr.car)!;
            const d = personById(c, cr.driver);
            const flag = x.damage > 0.01 || wornParts(x).length ? '<i class="dot"></i>' : '';
            return `<button role="tab" aria-selected="${k === i}" class="${k === i ? 'sel' : ''}" data-act="car" data-v="${k}"><span class="chip-livery" style="--b:${hex(x.livery.body)};--s:${hex(x.livery.stripe)}"></span><span class="cs-txt"><b>Car ${k + 1}</b><small>${d ? esc(shortName(d.name)) : 'No driver'}</small></span><span class="cs-score">${carScore(x)}</span>${flag}</button>`;
          })
          .join('')}</div>`
      : '';

  const hero = `<div class="car-hero"><div class="hero-id"><p class="kicker">Car ${i + 1} · ${driver ? esc(driver.name) : 'no driver signed'}</p>
      <h2>${esc(car.maker)} <span class="cls">Group ${car.cls}</span></h2>
      <p class="dim">${car.year} design · ${esc(NAT_NAMES[makerOf(car.maker).nat] ?? '')} · papers allow level ${car.cap}</p></div>
      <div class="rating" title="Overall rating"><b>${carScore(car)}</b><span>Rating</span></div></div>
    <div class="specs">${specRows(perf)}</div>`;

  const alerts: string[] = [];
  if (car.damage > 0.01) {
    const rp = repairPrice(c, car);
    alerts.push(`<div class="alert bad"><div><b>Crash damage ${Math.round(car.damage * 100)}%</b><p>Costs power and raises the breakdown risk until it is fixed.</p>${need(c, rp)}</div>${btn(`Repair · ${money(rp)}`, 'repair', {}, 'primary', c.money < rp)}</div>`);
  }
  const worn = wornParts(car);
  if (worn.length) {
    const sp = servicePrice(c, car);
    alerts.push(`<div class="alert warn"><div><b>${plural(worn.length, 'part')} worn</b><p>${worn.map((p) => esc(PART_LABEL[p])).join(', ')}. Worn parts break more often.</p>${need(c, sp)}</div>${btn(`Full service · ${money(sp)}`, 'service', {}, '', c.money < sp)}</div>`);
  }
  const jobs = c.projects.filter((p) => p.carId === car.id);
  if (jobs.length)
    alerts.push(`<div class="alert info"><div><b>In development</b><p>${jobs.map((j) => `${esc(PART_LABEL[j.part])} to level ${car.dev[j.part] + 1}: ${plural(j.ready, 'rally', 'rallies')}`).join(' · ')}</p></div></div>`);

  return `${switcher}${hero}${alerts.length ? `<div class="alerts">${alerts.join('')}</div>` : ''}
    <section><h3>Parts</h3><p class="note">Tap a part to develop or rebuild it.</p><div class="parts-grid">${PARTS.map((p) => partCard(c, st, car, p)).join('')}</div></section>`;
}

/** A manufacturer's character as three bars. */
export function makerStats(m: Maker): string {
  return statRow('Power', mult(m.power), pctOf(m.power, 0.85, 1.1)) + statRow('Handling', mult(m.handling), pctOf(m.handling, 0.9, 1.08)) + statRow('Reliability', mult(m.reliability), pctOf(m.reliability, 0.85, 1.1));
}

function makerCard(m: Maker, sel: boolean): string {
  return `<button class="pick${sel ? ' sel' : ''}" data-act="maker" data-v="${esc(m.name)}" aria-pressed="${sel}">
    <span class="pick-head"><span class="chip-livery" style="--b:${hex(m.livery.body)};--s:${hex(m.livery.stripe)}"></span><b>${esc(m.name)}</b><span class="dim">${esc(NAT_NAMES[m.nat] ?? m.nat)}</span></span>
    <span class="pick-blurb">${esc(m.blurb)}</span>
    <span class="mini-stats">${makerStats(m)}</span></button>`;
}

function armedBtn(st: GarageTabState, key: string, label: string, cost: number, c: Career, act: string, data: Record<string, string | number> = {}, disabled = false): string {
  if (st.armed === key)
    return `<div class="confirm"><p>Spend <b>${money(cost)}</b>? This cannot be undone.</p><div class="actions">${btn('Cancel', 'disarm')}${btn(`Confirm · ${money(cost)}`, act, data, 'primary')}</div></div>`;
  return btn(label, 'arm', { v: key }, 'primary', disabled || c.money < cost) + (disabled ? '' : need(c, cost));
}

function homologationView(c: Career, st: GarageTabState): string {
  const me = playerTeam(c);
  const first = carOf(c, me.crews[0].car)!;
  const top = Math.max(...me.crews.flatMap((cr) => PARTS.map((p) => carOf(c, cr.car)!.dev[p])));
  const evo = me.works ? 0 : evoCost(me.cls);
  const evoCard = `<div class="h-card"><div class="h-head"><h4>Evolution</h4><span class="tag">20 cars</span></div>
    <p>Lifts the development limit on every car from <b>${first.cap}</b> to <b>${first.cap + 2}</b>. Once a year.</p>
    ${c.evoUsed ? '<p class="dim">Already homologated this year.</p>' : armedBtn(st, 'evo', me.works ? 'Homologate · factory pays' : `Homologate · ${money(evo)}`, evo, c, 'evo')}</div>`;

  const up: CarClass | null = me.cls === 'N' ? 'A' : me.cls === 'A' ? 'B' : null;
  const classes = [...(up ? [up] : []), me.cls];
  const cls = st.cls && classes.includes(st.cls) ? st.cls : classes[0];
  const makers = me.works ? [makerOf(me.maker)] : MAKERS;
  const maker = me.works ? me.maker : st.maker;
  const cost = me.works ? Math.round(newCarCost(cls) * 0.3) : newCarCost(cls);
  const lost = c.projects.length;
  const clsSeg = `<div class="seg">${classes.map((k) => btn(k === up ? `Group ${k} · step up` : `Group ${k} · new design`, 'cls', { v: k }, k === cls ? 'sel' : '')).join('')}</div>`;
  const newCar = `<div class="h-card"><div class="h-head"><h4>New car</h4><span class="tag">200 cars</span></div>
    <p>The only way up a class${me.works ? '' : ', and the only way to change maker'}. Every car is rebuilt as the new design; development restarts at level 2 of 6.</p>
    ${clsSeg}
    ${me.works ? '' : '<p class="note">Choose a maker:</p>'}<div class="picks">${makers.map((m) => makerCard(m, m.name === maker)).join('')}</div>
    <div class="h-sum"><span>${maker ? `${esc(maker)} Group ${cls}, ${c.year} design` : 'Choose a maker'}</span><b>${money(cost)}</b></div>
    ${lost ? `<p class="bad">${plural(lost, 'development project')} in progress will be scrapped.</p>` : ''}
    ${armedBtn(st, 'design', maker ? `Build · ${money(cost)}` : 'Choose a maker first', cost, c, 'design', { cls, maker: maker ?? '' }, !maker)}</div>`;

  return `<div class="h-status"><div><span class="dim">Homologated</span><b>Group ${me.cls} · level ${first.cap}</b></div><div><span class="dim">Best part</span><b>level ${top}</b></div><div><span class="dim">Evolution</span><b>${c.evoUsed ? 'used' : 'available'}</b></div></div>
    ${evoCard}${newCar}`;
}

export function garageTab(c: Career, st: GarageTabState): string {
  const sub = `<div class="seg sub">${btn('Cars', 'view', { v: 'cars' }, st.view === 'cars' ? 'sel' : '')}${btn('Homologation', 'view', { v: 'homologation' }, st.view === 'homologation' ? 'sel' : '')}</div>`;
  return `<div class="tab-garage">${sub}${st.view === 'cars' ? carsView(c, st) : homologationView(c, st)}</div>`;
}

/** Returns a message for the player, or null. */
export function garageAct(c: Career, st: GarageTabState, a: string, d: DOMStringMap): string | null {
  const me = playerTeam(c);
  const car = carOf(c, me.crews[Math.min(st.car, me.crews.length - 1)].car)!;
  if (a !== 'arm') st.armed = null;
  switch (a) {
    case 'view':
      st.view = d.v as GarageTabState['view'];
      return null;
    case 'car':
      st.car = Number(d.v);
      return null;
    case 'part':
      st.part = st.part === d.v ? null : (d.v as Part);
      return null;
    case 'cls':
      st.cls = d.v as CarClass;
      return null;
    case 'maker':
      st.maker = d.v ?? null;
      return null;
    case 'arm':
      st.armed = d.v ?? null;
      return null;
    case 'disarm':
      return null;
    case 'dev':
      return develop(c, car.id, d.part as Part) ?? `${PART_LABEL[d.part as Part]}: project started.`;
    case 'rebuild':
      return rebuild(c, car.id, d.part as Part) ?? `${PART_LABEL[d.part as Part]} rebuilt.`;
    case 'service':
      return rebuildWorn(c, car.id) ?? 'Serviced: every worn part rebuilt.';
    case 'repair':
      return repair(c, car.id) ?? 'Repaired.';
    case 'evo':
      return evolution(c) ?? 'Evolution homologated.';
    case 'design': {
      const err = newDesign(c, d.cls as CarClass, d.maker!);
      if (!err) Object.assign(st, { view: 'cars', part: null, cls: null, maker: null });
      return err ?? 'New car homologated.';
    }
  }
  return null;
}

/** The garage view needs the 3D cars rebuilt after these. */
export const GARAGE_CHANGES_CARS = new Set(['repair', 'design']);
