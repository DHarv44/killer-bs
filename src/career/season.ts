import { clamp } from '../core/math';
import { Rng } from '../core/rng';
import { CLASS_COST } from './carPerf';
import { buildCalendar, carOf, fillMarket, LAST_YEAR, makeOffers, playerTeam } from './create';
import { RALLIES } from './data';
import { ageOneYear, personById } from './people';
import { PARTS, type Career, type RallyEntrant, type StandingRow } from './types';

export const POINTS = [20, 15, 12, 10, 8, 6, 4, 3, 2, 1];
const PRIZE = [120, 85, 60, 45, 34, 25, 18, 13, 9, 6];
const CLASS_PRIZE = [25, 15, 9];
const FEE = { B: 6, A: 3, N: 1.5 };
const FREIGHT = { B: 14, A: 8, N: 4 };

export const classification = (es: RallyEntrant[]) => es.filter((e) => !e.out).sort((a, b) => a.total - b.total);

export interface RallyReport {
  lines: string[];
  income: number;
  costs: number;
}

/** Close a rally: points, prize money, costs, sponsor bonuses, news, injuries healing. */
export function finishRally(c: Career): RallyReport {
  const rs = c.rally!;
  const round = c.calendar[rs.round];
  const def = RALLIES[round.def];
  const cls = classification(rs.entrants);
  const lines: string[] = [];
  let income = 0;
  let costs = 0;
  // Drivers' points by overall position; teams score with their best car.
  const teamsScored = new Set<number>();
  let teamPos = 0;
  cls.forEach((e, i) => {
    if (i < POINTS.length && e.driverId !== null) c.points.drivers[e.driverId] = (c.points.drivers[e.driverId] ?? 0) + POINTS[i];
    if (!teamsScored.has(e.teamId)) {
      teamsScored.add(e.teamId);
      if (teamPos < POINTS.length) c.points.teams[e.teamId] = (c.points.teams[e.teamId] ?? 0) + POINTS[teamPos];
      teamPos++;
    }
  });
  for (const k of ['A', 'N'] as const) {
    cls.filter((e) => e.cls === k).forEach((e, i) => {
      if (i < POINTS.length && e.driverId !== null) c.points.classes[k][e.driverId] = (c.points.classes[k][e.driverId] ?? 0) + POINTS[i];
    });
  }
  const winner = cls[0];
  if (winner?.driverId != null) c.wins[winner.driverId] = (c.wins[winner.driverId] ?? 0) + 1;
  round.winner = winner ? `${winner.name} (${winner.team})` : 'Nobody finished';
  // People records.
  for (const e of rs.entrants) {
    const d = personById(c, e.driverId);
    if (!d) continue;
    d.starts++;
    const pos = cls.indexOf(e);
    if (pos === 0) d.wins++;
    if (pos >= 0 && pos < 3) d.podiums++;
  }
  // The player's money.
  const mine = rs.entrants.filter((e) => e.player);
  const me = playerTeam(c);
  for (const e of mine) {
    const pos = cls.indexOf(e);
    costs += Math.round((FEE[e.cls] * def.prestige + FREIGHT[e.cls] * def.freight) * (c.settings.difficulty === 'works' ? 1.4 : 1));
    if (pos >= 0 && pos < PRIZE.length) income += Math.round(PRIZE[pos] * def.prestige);
    const cpos = cls.filter((x) => x.cls === e.cls).indexOf(e);
    if (e.cls !== 'B' && cpos >= 0 && cpos < CLASS_PRIZE.length) income += CLASS_PRIZE[cpos];
    if (pos >= 0 && pos < 3) for (const s of c.sponsors) income += s.bonus;
    lines.push(pos >= 0 ? `${e.name}: ${ordinal(pos + 1)} overall${e.cls !== 'B' ? `, ${ordinal(cpos + 1)} in Group ${e.cls}` : ''}.` : `${e.name}: retired (${e.out!.toLowerCase()}).`);
    const car = carOf(c, e.carId);
    if (car) car.damage = e.damage;
  }
  // Salaries and the crew, paid per round.
  const staffIds = [...me.crews.flatMap((cr) => [cr.driver, cr.codriver]), me.engineer, me.mechanic, me.aide, me.reserve];
  const salaries = staffIds.reduce<number>((a, id) => a + (personById(c, id)?.salary ?? 0), 0);
  costs += Math.round((salaries + me.crew * 8) / c.calendar.length);
  c.money += income - costs;
  lines.push(`Prize money and bonuses $${income}k; entry, freight, salaries and crew $${costs}k.`);
  c.news.unshift({ year: c.year, round: rs.round, text: `${def.name}: won by ${round.winner}.`, tone: winner?.player ? 'good' : 'info' });
  // Healing.
  for (const p of c.people) {
    if (p.status !== 'injured') continue;
    p.out = Math.max(0, p.out - 1);
    if (p.out === 0) p.status = 'ok';
  }
  // R&D projects.
  for (const pr of c.projects) pr.ready--;
  for (const pr of c.projects.filter((x) => x.ready <= 0)) {
    const car = carOf(c, pr.carId);
    if (car) car.dev[pr.part] = Math.min(car.cap, car.dev[pr.part] + 1);
    lines.push(`Development finished: ${pr.part} upgrade fitted.`);
  }
  c.projects = c.projects.filter((x) => x.ready > 0);
  // Rival teams rebuild their cars between rallies.
  for (const car of c.cars) if (car.teamId !== me.id) {
    car.damage = 0;
    for (const p of PARTS) car.wear[p] = 1;
  }
  round.done = true;
  const best = mine.map((e) => cls.indexOf(e)).filter((x) => x >= 0).sort((a, b) => a - b)[0];
  round.myBest = best === undefined ? (mine.length ? 'DNF' : 'Skipped') : ordinal(best + 1);
  c.rally = null;
  c.round++;
  c.intel.setupEdge = 0;
  return { lines, income, costs };
}

export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** Skip a round (privateers cannot afford them all). */
export function skipRound(c: Career): void {
  const round = c.calendar[c.round];
  round.entered = false;
  round.done = true;
  round.myBest = 'Skipped';
  round.winner = 'Not entered';
  c.round++;
}

export function driverStandings(c: Career, cls?: 'A' | 'N'): StandingRow[] {
  const table = cls ? c.points.classes[cls] : c.points.drivers;
  return Object.entries(table)
    .map(([id, points]) => {
      const p = personById(c, Number(id));
      const t = c.teams.find((x) => x.id === p?.teamId);
      return { id: Number(id), name: p?.name ?? '?', team: t?.name ?? '—', points, wins: c.wins[Number(id)] ?? 0 };
    })
    .sort((a, b) => b.points - a.points || b.wins - a.wins);
}

export function teamStandings(c: Career): StandingRow[] {
  return Object.entries(c.points.teams)
    .map(([id, points]) => {
      const t = c.teams.find((x) => x.id === Number(id));
      return { id: Number(id), name: t?.name ?? '?', team: t?.maker ?? '', points, wins: 0, cls: t?.cls };
    })
    .sort((a, b) => b.points - a.points);
}

export interface SeasonReport {
  lines: string[];
  driverPos: number;
  teamPos: number;
}

/** Between seasons: sponsors judged, the board's verdict, contracts, aging, rivals develop. */
export function endSeason(c: Career): SeasonReport {
  const rng = new Rng(c.seed ^ (c.year * 31337));
  const me = playerTeam(c);
  const lines: string[] = [];
  const ds = driverStandings(c);
  const myDrivers = new Set(me.crews.map((cr) => cr.driver));
  const driverPos = ds.findIndex((r) => myDrivers.has(r.id)) + 1 || ds.length + 1;
  const teamPos = teamStandings(c).findIndex((r) => r.id === me.id) + 1 || c.teams.length;
  lines.push(`Best driver ${ordinal(driverPos)} in the championship; team ${ordinal(teamPos)}.`);
  // Sponsors: paid for the season, judged on their targets.
  const myPoints = c.points.teams[me.id] ?? 0;
  const podiums = c.calendar.filter((r) => r.myBest === '1st' || r.myBest === '2nd' || r.myBest === '3rd').length;
  const finishes = c.calendar.filter((r) => r.myBest && r.myBest !== 'DNF' && r.myBest !== 'Skipped').length;
  const hits = c.news.filter((n) => n.year === c.year && n.tone === 'bad' && n.text.includes('spectator')).length;
  for (const s of [...c.sponsors]) {
    c.money += s.pay;
    const t = s.target;
    const met = t.kind === 'points' ? myPoints >= t.value : t.kind === 'podiums' ? podiums >= t.value : t.kind === 'finishes' ? finishes >= t.value : hits <= t.value;
    s.seasons--;
    if (!met) {
      lines.push(`${s.name} paid $${s.pay}k but walked away: target missed.`);
      c.sponsors = c.sponsors.filter((x) => x !== s);
    } else if (s.seasons <= 0) {
      lines.push(`${s.name} paid $${s.pay}k. The deal has run its course.`);
      c.sponsors = c.sponsors.filter((x) => x !== s);
    } else lines.push(`${s.name} paid $${s.pay}k and is happy.`);
  }
  // Works board.
  if (c.board) {
    if (teamPos <= c.board.target) {
      c.board.patience = Math.min(4, c.board.patience + 1);
      lines.push('The board is pleased. The budget is renewed.');
    } else {
      c.board.patience--;
      lines.push(c.board.patience > 0 || c.year >= LAST_YEAR ? `The board expected top ${c.board.target}. Patience is wearing thin.` : 'The board has lost patience. You are fired.');
      if (c.board.patience <= 0 && c.year < LAST_YEAR) c.over = 'fired';
    }
    c.money = Math.max(c.money, 0) + c.board.budget;
  } else if (c.money < -50 && c.year < LAST_YEAR) c.over = 'broke';
  c.history.push({ year: c.year, driverPos, teamPos, money: c.money });
  // People: age, contracts run down, some retire.
  for (const p of c.people) {
    if (p.status === 'dead' || p.status === 'retired') continue;
    ageOneYear(p, rng);
    if (p.teamId !== null) p.contract--;
    if (p.role === 'driver' && p.age > 38 && rng.next() < (p.age - 37) * 0.2) {
      p.status = 'retired';
      if (p.teamId === me.id) lines.push(`${p.name} retires from rallying.`);
      p.teamId = null;
    }
    if (p.teamId !== null && p.contract <= 0) {
      if (p.teamId === me.id) lines.push(`${p.name}'s contract has ended. Re-sign them from the market if you want them.`);
      p.teamId = null;
    }
  }
  for (const t of c.teams) for (const cr of t.crews) {
    if (personById(c, cr.driver)?.teamId !== t.id) cr.driver = null;
    if (personById(c, cr.codriver)?.teamId !== t.id) cr.codriver = null;
  }
  for (const t of c.teams) for (const role of ['engineer', 'mechanic', 'aide', 'reserve'] as const) if (personById(c, t[role])?.teamId !== t.id) t[role] = null;
  rivalsDevelop(c, rng);
  // Next year, or the end of the era.
  c.year++;
  c.round = 0;
  c.points = { drivers: {}, teams: {}, classes: { A: {}, N: {} } };
  c.wins = {};
  c.evoUsed = false;
  if (c.year > LAST_YEAR && !c.over) c.over = 'era';
  if (!c.over) {
    fillMarket(c, rng);
    c.calendar = buildCalendar(c);
    const aide = personById(c, me.aide)?.rating ?? 4;
    c.offers = makeOffers(c, rng, teamFame(c), aide);
  }
  return { lines, driverPos, teamPos };
}

/** Rival teams sign new drivers, develop and (works) build next year's car. */
function rivalsDevelop(c: Career, rng: Rng): void {
  for (const t of c.teams) {
    if (t.player) continue;
    for (const cr of t.crews) {
      const car = carOf(c, cr.car)!;
      const gain = t.works ? rng.int(1, 3) : rng.int(0, 1);
      for (let k = 0; k < gain; k++) {
        const p = rng.pick(PARTS);
        car.dev[p] = Math.min(10, car.dev[p] + 1);
      }
      if (t.works && rng.next() < 0.6 + t.strength * 0.3) car.year = c.year + 1;
      for (const role of ['driver', 'codriver'] as const) {
        if (cr[role] !== null) continue;
        const pick = c.people.filter((p) => p.role === role && p.teamId === null && p.status === 'ok').sort((a, b) => b.rating - a.rating)[t.works ? rng.int(0, 2) : rng.int(3, 10)];
        if (pick) {
          pick.teamId = t.id;
          pick.contract = rng.int(1, 3);
          cr[role] = pick.id;
        }
      }
    }
    for (const role of ['engineer', 'mechanic', 'aide'] as const) {
      if (t[role] !== null) continue;
      const pick = c.people.find((p) => p.role === role && p.teamId === null && p.status === 'ok');
      if (pick) {
        pick.teamId = t.id;
        pick.contract = 2;
        t[role] = pick.id;
      }
    }
  }
}

/** Team fame from results and drivers, 0–100. */
export function teamFame(c: Career): number {
  const me = playerTeam(c);
  const drivers = me.crews.map((cr) => personById(c, cr.driver)?.fame ?? 0);
  const recent = c.history.at(-1);
  return clamp(Math.max(0, ...drivers) * 0.5 + (recent ? Math.max(0, 40 - recent.teamPos * 4) : 0) + (me.cls === 'B' ? 15 : 0) + (me.works ? 20 : 0), 0, 100);
}

/** Running costs per stage for the player (tires and parts), for previews. */
export const stageCost = (cls: 'B' | 'A' | 'N') => Math.round(1.5 * CLASS_COST[cls]);
