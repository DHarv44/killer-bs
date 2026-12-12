import { hire, payroll, release, setCrew, signingCost, MECHANIC_WAGE, type Slot } from '../career/actions';
import { carOf, playerTeam } from '../career/create';
import { NAT_NAMES } from '../career/data';
import { personById, ROLE_BLURB, ROLE_LABEL } from '../career/people';
import type { Career, Person, Role } from '../career/types';
import { btn, esc, money, ratingBar } from './dom';

export type MarketSort = 'best' | 'cheap' | 'free';

export interface TeamTabState {
  /** The seat being filled ("driver:0", "engineer", ...): the market opens for it. */
  seat: string | null;
  sort: MarketSort;
}

export const newTeamState = (): TeamTabState => ({ seat: null, sort: 'best' });

const STAT_LABEL: [keyof NonNullable<Person['stats']>, string][] = [
  ['pace', 'Pace'],
  ['control', 'Control'],
  ['consistency', 'Consistency'],
  ['nerve', 'Nerve'],
  ['gravel', 'Gravel'],
  ['tarmac', 'Tarmac'],
  ['snow', 'Snow'],
];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function statusText(p: Person): string {
  if (p.status === 'injured') return `<span class="bad">Injured: out ${plural(p.out, 'rally', 'rallies')}</span>`;
  return `${plural(p.contract, 'season')} left`;
}

function personRow(c: Career, p: Person, actions: string, extra = ''): string {
  const stats = p.stats ? `<div class="stats">${STAT_LABEL.map(([k, l]) => `<span><em>${l}</em>${p.stats![k]}</span>`).join('')}</div>` : '';
  const record = p.role === 'driver' && p.starts ? ` · ${plural(p.wins, 'win')}, ${plural(p.podiums, 'podium')} in ${p.starts} starts` : '';
  const rival = p.teamId !== null && p.teamId !== playerTeam(c).id ? ` · <span class="dim">at ${esc(c.teams.find((t) => t.id === p.teamId)?.name ?? '')}</span>` : '';
  return `<div class="person"><div class="p-head"><b>${esc(p.name)}</b><span class="dim">${esc(NAT_NAMES[p.nat] ?? p.nat)} · ${p.age}</span>${ratingBar(p.rating, 'Rating')}</div>
    <div class="p-meta">${money(p.salary)}/season · ${statusText(p)}${record}${rival}</div>${stats}${extra}<div class="p-act">${actions}</div></div>`;
}

const seatSlot = (seat: string): Slot => {
  const [kind, car] = seat.split(':');
  return kind === 'driver' || kind === 'codriver' ? { kind, car: Number(car) } : ({ kind } as Slot);
};
const seatRole = (seat: string): Role => (seat.startsWith('driver') || seat === 'reserve' ? 'driver' : (seat.split(':')[0] as Role));

/** "Car 1 driver", "Chief engineer", ... */
function seatName(seat: string): string {
  const [kind, car] = seat.split(':');
  if (kind === 'driver' || kind === 'codriver') return `Car ${Number(car) + 1} ${kind === 'driver' ? 'driver' : 'co-driver'}`;
  return kind === 'reserve' ? 'Reserve driver' : ROLE_LABEL[kind as Role];
}

function seatHolder(c: Career, seat: string): Person | null {
  const me = playerTeam(c);
  const s = seatSlot(seat);
  return personById(c, s.kind === 'driver' || s.kind === 'codriver' ? me.crews[s.car][s.kind] : me[s.kind]);
}

/** The roster: every seat, filled or waiting to be. */
function rosterView(c: Career): string {
  const me = playerTeam(c);
  const pay = payroll(c, me);
  const seats: string[] = [...me.crews.flatMap((_, i) => [`driver:${i}`, `codriver:${i}`]), 'engineer', 'mechanic', 'aide', ...(c.settings.reserve ? ['reserve'] : [])];
  const empty = seats.filter((k) => !seatHolder(c, k));
  const mustFill = empty.filter((k) => k.includes(':'));
  const seat = (key: string, label: string) => {
    const p = seatHolder(c, key);
    const role = seatRole(key);
    if (!p)
      return `<div class="seat"><h4>${esc(label)}</h4><button class="hire-slot" data-act="seat" data-v="${key}"><b>+ Hire a ${esc(ROLE_LABEL[role].toLowerCase())}</b><span>${esc(ROLE_BLURB[role])}</span></button></div>`;
    return `<div class="seat"><h4>${esc(label)}</h4>${personRow(c, p, `${btn('Replace', 'seat', { v: key })}${btn('Release', 'release', { v: p.id })}`)}</div>`;
  };
  const crews = me.crews
    .map((cr, i) => {
      const car = carOf(c, cr.car)!;
      return `<div class="crew"><h3>Car ${i + 1} · ${esc(car.maker)} Group ${car.cls}</h3>${seat(`driver:${i}`, 'Driver')}${seat(`codriver:${i}`, 'Co-driver')}</div>`;
    })
    .join('');
  const staff = (['engineer', 'mechanic', 'aide'] as const).map((r) => seat(r, ROLE_LABEL[r])).join('') + (c.settings.reserve ? seat('reserve', 'Reserve driver') : '');
  const banner = mustFill.length
    ? `<div class="alert warn"><div><b>${plural(mustFill.length, 'seat')} to fill before the first rally</b><p>Every car needs a driver and a co-driver. Tap a seat to open the market for it.</p></div>${btn('Fill next seat', 'seat', { v: mustFill[0] }, 'primary')}</div>`
    : empty.length
      ? `<div class="alert info"><div><b>${plural(empty.length, 'staff role')} open</b><p>Not required, but staff make the cars faster, more reliable and better funded.</p></div></div>`
      : '';
  return `<div class="tab-team">
    <div class="team-sum"><div><span class="dim">Payroll</span><b>${money(pay.total)}<small>/season</small></b></div><div><span class="dim">In the bank</span><b class="${c.money < 0 ? 'bad' : ''}">${money(c.money)}</b></div><div><span class="dim">Seats filled</span><b>${seats.length - empty.length}/${seats.length}</b></div></div>
    ${banner ? `<div class="alerts">${banner}</div>` : ''}
    <section><h3>Crews</h3>${crews}</section>
    <section><h3>Staff</h3>${staff}
      <div class="stepper wide"><span>Mechanics on the payroll (${money(MECHANIC_WAGE)}/season each): faster, better repairs at service</span>${btn('−', 'crew', { v: -1 })}<b>${me.crew}</b>${btn('+', 'crew', { v: 1 })}</div>
    </section></div>`;
}

/** The market for one seat: who you can sign, what it costs now and every season. */
function marketView(c: Career, st: TeamTabState, seat: string): string {
  const me = playerTeam(c);
  const role = seatRole(seat);
  const holder = seatHolder(c, seat);
  const pay = payroll(c, me);
  let pool = c.people.filter((p) => p.role === role && p.status === 'ok' && p.teamId !== me.id);
  if (st.sort === 'free') pool = pool.filter((p) => p.teamId === null);
  pool.sort((a, b) => (st.sort === 'cheap' ? signingCost(c, a) - signingCost(c, b) || b.rating - a.rating : b.rating - a.rating || signingCost(c, a) - signingCost(c, b)));
  const cards = pool
    .slice(0, 30)
    .map((p) => {
      const fee = signingCost(c, p);
      const delta = p.salary - (holder?.salary ?? 0);
      const short = c.money < fee;
      const extra = `<div class="p-cost"><span>Fee now <b>${money(fee)}</b></span><span>Payroll ${delta >= 0 ? '+' : '−'}${money(Math.abs(delta))}/season</span></div>`;
      const action = btn(`${p.teamId === null ? 'Sign' : 'Poach'} · ${money(fee)}`, 'sign', { v: p.id }, 'primary', short) + (short ? `<span class="need">${money(fee - c.money)} short</span>` : '');
      return personRow(c, p, action, extra);
    })
    .join('');
  const sortSeg = `<div class="seg">${(
    [
      ['best', 'Best first'],
      ['cheap', 'Cheapest first'],
      ['free', 'Free agents'],
    ] as [MarketSort, string][]
  )
    .map(([k, l]) => btn(l, 'sort', { v: k }, k === st.sort ? 'sel' : ''))
    .join('')}</div>`;
  return `<div class="tab-team market-view">
    <div class="mv-head">${btn('‹ Team', 'seat', { v: '' })}<div><p class="kicker">Signing</p><h2>${esc(seatName(seat))}</h2></div></div>
    <p class="note">${esc(ROLE_BLURB[role])}</p>
    ${holder ? `<p class="note">Replaces <b>${esc(holder.name)}</b>, who goes back to the market.</p>` : ''}
    <div class="team-sum"><div><span class="dim">In the bank</span><b>${money(c.money)}</b></div><div><span class="dim">Payroll now</span><b>${money(pay.total)}<small>/season</small></b></div></div>
    ${sortSeg}
    <div class="people">${cards || '<p class="dim">Nobody available.</p>'}</div>
    <p class="note">The fee is paid now: a quarter of a season's salary for a free agent, more to poach from a rival (they bring some of the rival's secrets). Salaries are paid out over the season's rallies.</p></div>`;
}

export function teamTab(c: Career, st: TeamTabState): string {
  return st.seat ? marketView(c, st, st.seat) : rosterView(c);
}

/** Returns a message for the player, or null. */
export function teamAct(c: Career, st: TeamTabState, a: string, d: DOMStringMap): string | null {
  if (a === 'seat') {
    st.seat = d.v || null;
    return null;
  }
  if (a === 'sort') {
    st.sort = d.v as MarketSort;
    return null;
  }
  if (a === 'crew') {
    setCrew(c, playerTeam(c).crew + Number(d.v));
    return null;
  }
  if (a === 'release') return release(c, Number(d.v)) ?? 'Released.';
  if (a === 'sign' && st.seat) {
    const seat = st.seat;
    const p = personById(c, Number(d.v));
    const err = hire(c, Number(d.v), seatSlot(seat));
    if (err) return err;
    st.seat = null;
    return `${p?.name ?? 'Signed'}: ${seatName(seat).toLowerCase()}.`;
  }
  return null;
}

/** Actions after which the Team tab starts at the top. */
export const TEAM_NAVIGATES = new Set(['seat', 'sign', 'sort']);

/** Can the season start? Every car needs a driver and a co-driver. */
export function crewProblems(c: Career): string[] {
  const me = playerTeam(c);
  const out: string[] = [];
  me.crews.forEach((cr, i) => {
    if (cr.driver === null) out.push(`Car ${i + 1} has no driver.`);
    if (cr.codriver === null) out.push(`Car ${i + 1} has no co-driver.`);
  });
  return out;
}
