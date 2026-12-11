import { hire, release, setCrew, signingCost, type Slot } from '../career/actions';
import { carOf, playerTeam } from '../career/create';
import { NAT_NAMES } from '../career/data';
import { personById, ROLE_BLURB, ROLE_LABEL } from '../career/people';
import type { Career, Person, Role } from '../career/types';
import { btn, esc, money, ratingBar } from './dom';

export interface TeamTabState {
  market: Role;
  /** A seat picked for signing ("driver:0", "engineer", ...). */
  seat: string | null;
}

const STAT_LABEL: [keyof NonNullable<Person['stats']>, string][] = [
  ['pace', 'Pace'],
  ['control', 'Control'],
  ['consistency', 'Consistency'],
  ['nerve', 'Nerve'],
  ['gravel', 'Gravel'],
  ['tarmac', 'Tarmac'],
  ['snow', 'Snow'],
];

function statusText(p: Person): string {
  if (p.status === 'injured') return `<span class="bad">Injured: out ${p.out} rall${p.out === 1 ? 'y' : 'ies'}</span>`;
  return `${p.contract} season${p.contract === 1 ? '' : 's'} left`;
}

function personRow(c: Career, p: Person, actions: string): string {
  const stats = p.stats
    ? `<div class="stats">${STAT_LABEL.map(([k, l]) => `<span><em>${l}</em>${p.stats![k]}</span>`).join('')}</div>`
    : '';
  const record = p.role === 'driver' && p.starts ? ` · ${p.wins} win${p.wins === 1 ? '' : 's'}, ${p.podiums} podium${p.podiums === 1 ? '' : 's'} in ${p.starts} starts` : '';
  const rival = p.teamId !== null && p.teamId !== playerTeam(c).id ? ` · <span class="dim">at ${esc(c.teams.find((t) => t.id === p.teamId)?.name ?? '')}</span>` : '';
  return `<div class="person"><div class="p-head"><b>${esc(p.name)}</b><span class="dim">${esc(NAT_NAMES[p.nat] ?? p.nat)} · ${p.age}</span>${ratingBar(p.rating, 'Rating')}</div>
    <div class="p-meta">${money(p.salary)}/season · ${statusText(p)}${record}${rival}</div>${stats}<div class="p-act">${actions}</div></div>`;
}

const seatSlot = (seat: string): Slot => {
  const [kind, car] = seat.split(':');
  return kind === 'driver' || kind === 'codriver' ? { kind, car: Number(car) } : ({ kind } as Slot);
};

export function teamTab(c: Career, st: TeamTabState): string {
  const me = playerTeam(c);
  const seat = (key: string, label: string, id: number | null, role: Role) => {
    const p = personById(c, id);
    const picking = st.seat === key;
    const acts = `${btn(picking ? 'Choosing…' : p ? 'Replace' : 'Hire', 'seat', { v: key, role }, picking ? 'sel' : p ? '' : 'primary')}${p ? btn('Release', 'release', { v: p.id }) : ''}`;
    return `<div class="seat${picking ? ' picking' : ''}"><h4>${esc(label)}</h4>${p ? personRow(c, p, acts) : `<div class="person empty"><p class="dim">${esc(ROLE_BLURB[role])}</p><div class="p-act">${acts}</div></div>`}</div>`;
  };
  const crews = me.crews
    .map((cr, i) => {
      const car = carOf(c, cr.car)!;
      return `<div class="crew"><h3>Car ${i + 1} · ${esc(car.maker)} Group ${car.cls}</h3>${seat(`driver:${i}`, 'Driver', cr.driver, 'driver')}${seat(`codriver:${i}`, 'Co-driver', cr.codriver, 'codriver')}</div>`;
    })
    .join('');
  const staff = (['engineer', 'mechanic', 'aide'] as const).map((r) => seat(r, ROLE_LABEL[r], me[r], r)).join('') + (c.settings.reserve ? seat('reserve', 'Reserve driver', me.reserve, 'driver') : '');
  const role = st.seat ? (st.seat.startsWith('driver') || st.seat === 'reserve' ? 'driver' : (st.seat.split(':')[0] as Role)) : st.market;
  // Free agents first, then rivals' people who could be poached.
  const pool = c.people
    .filter((p) => p.role === role && p.status === 'ok' && p.teamId !== me.id)
    .sort((a, b) => (a.teamId === null ? 0 : 1) - (b.teamId === null ? 0 : 1) || b.rating - a.rating)
    .slice(0, 26);
  const market = pool
    .map((p) => {
      const fee = signingCost(c, p);
      const action = st.seat ? btn(p.teamId === null ? `Sign · ${money(fee)}` : `Poach · ${money(fee)}`, 'sign', { v: p.id }, 'primary', c.money < fee) : '';
      return personRow(c, p, action);
    })
    .join('');
  const roles: Role[] = ['driver', 'codriver', 'engineer', 'mechanic', 'aide'];
  return `<div class="tab-team">
    <section><h3>Crews</h3>${crews}</section>
    <section><h3>Staff</h3>${staff}
      <div class="stepper wide"><span>Mechanics on the payroll (${money(8)}/season each): faster, better repairs at service</span>${btn('−', 'crew', { v: -1 })}<b>${me.crew}</b>${btn('+', 'crew', { v: 1 })}</div>
    </section>
    <section class="market"><h3>${st.seat ? `Signing: ${esc(ROLE_LABEL[role])}` : 'Market'}</h3>
      ${st.seat ? btn('Cancel', 'seat', { v: '' }) : `<div class="seg scroll-x">${roles.map((r) => btn(ROLE_LABEL[r], 'market', { v: r }, r === st.market ? 'sel' : '')).join('')}</div>`}
      <p class="note">${esc(ROLE_BLURB[role])} Signing a free agent costs a quarter of a season's salary; poaching from a rival costs more but brings some of their secrets.</p>
      <div class="people">${market || '<p class="dim">Nobody available.</p>'}</div>
    </section></div>`;
}

/** Returns a message for the player, or null. */
export function teamAct(c: Career, st: TeamTabState, a: string, d: DOMStringMap): string | null {
  if (a === 'seat') {
    st.seat = d.v ? (st.seat === d.v ? null : d.v) : null;
    return null;
  }
  if (a === 'market') {
    st.market = d.v as Role;
    return null;
  }
  if (a === 'crew') {
    setCrew(c, playerTeam(c).crew + Number(d.v));
    return null;
  }
  if (a === 'release') return release(c, Number(d.v)) ?? 'Released.';
  if (a === 'sign' && st.seat) {
    const err = hire(c, Number(d.v), seatSlot(st.seat));
    if (!err) st.seat = null;
    return err ?? 'Signed.';
  }
  return null;
}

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
