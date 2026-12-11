import { playerTeam } from '../career/create';
import { RALLIES } from '../career/data';
import { driverStandings, ordinal, type RallyReport, type SeasonReport } from '../career/season';
import type { Career, RallyEntrant } from '../career/types';
import { btn, esc, fmtTime, money } from './dom';

export function titleHtml(hasSave: string | null): string {
  return `<div class="page title"><div class="title-card">
    <p class="kicker">Group B · 1982 – 1986</p><h1>Killer B&#39;s</h1><p class="lede">Run a rally team through the wildest years the sport ever had. You hire, build, plan and spend. On the stage, you watch.</p>
    <div class="actions col">${hasSave ? btn(`Continue: ${esc(hasSave)}`, 'continue', {}, 'primary') : ''}${btn('New career', 'new', {}, hasSave ? '' : 'primary')}${btn('Quick stage', 'quick')}</div>
    <p class="note">Every car is driven by an AI on full vehicle physics. Fictional teams, cars, people and rallies.</p></div></div>`;
}

export function rallyReportHtml(c: Career, round: number, rep: RallyReport, final: RallyEntrant[]): string {
  const def = RALLIES[c.calendar[round].def];
  const lead = final[0]?.total ?? 0;
  const rows = final
    .slice(0, 10)
    .concat(final.filter((e, i) => e.player && i >= 10))
    .map((e) => `<tr class="${e.player ? 'me' : ''}"><td>${final.indexOf(e) + 1}</td><td>${esc(e.name)}</td><td class="dim">${esc(e.team)}</td><td class="dim">${e.cls}</td><td>${e === final[0] ? fmtTime(e.total) : `+${fmtTime(e.total - lead)}`}</td></tr>`)
    .join('');
  const ds = driverStandings(c).slice(0, 6);
  return `<div class="page report"><header class="bar-top"><h2>${esc(def.name)}: final result</h2></header><div class="scroll"><div class="report-body">
    <section><ul class="notes">${rep.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></section>
    <section><h3>Classification</h3><table class="standings"><tbody>${rows || '<tr><td>Nobody finished.</td></tr>'}</tbody></table></section>
    <section><h3>Championship after round ${round + 1}</h3><table class="standings"><tbody>${ds.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td class="dim">${esc(r.team)}</td><td>${r.points}</td></tr>`).join('')}</tbody></table></section>
  </div></div><footer class="bar-bottom">${btn('Back to headquarters', 'hq', {}, 'primary')}</footer></div>`;
}

export function seasonReportHtml(c: Career, year: number, rep: SeasonReport): string {
  return `<div class="page report"><header class="bar-top"><h2>The ${year} season</h2></header><div class="scroll"><div class="report-body">
    <section><ul class="notes">${rep.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></section>
    <section><p>Money in the bank: <b>${money(c.money)}</b></p></section>
  </div></div><footer class="bar-bottom">${btn(c.over ? 'Continue' : `On to ${c.year}`, 'next', {}, 'primary')}</footer></div>`;
}

/** The end of the career: the ban, or being fired, or going broke. */
export function endHtml(c: Career): string {
  const me = playerTeam(c);
  const hist = c.history.map((h) => `<tr><td>${h.year}</td><td>Driver ${ordinal(h.driverPos)}</td><td>Team ${ordinal(h.teamPos)}</td><td>${money(h.money)}</td></tr>`).join('');
  const story =
    c.over === 'era'
      ? `<p>Spring 1986. A car leaves the road into the crowd. Weeks later, a crash on a mountain stage kills a crew instantly; the car burns out before anyone can reach it. Within hours, the governing body bans Group B from the next season.</p>
         <p>${c.pressure > 70 ? 'Nobody in the paddock is surprised. The crowds, the speed, the near misses: everyone had seen it coming.' : 'The decision stuns the paddock. The cars that made the sport famous are finished overnight.'} The monsters go to museums and private collections. The era is over.</p>`
      : c.over === 'fired'
        ? '<p>The factory board has run out of patience. Your contract is terminated, the cars go back to the factory, and someone else will run the team next season.</p>'
        : '<p>The money has run out. The cars are sold to pay the debts, the crew goes home, and the team folds.</p>';
  return `<div class="page report end"><header class="bar-top"><h2>${c.over === 'era' ? 'The end of an era' : 'The end of the road'}</h2></header><div class="scroll"><div class="report-body">
    <section>${story}</section>
    <section><h3>${esc(me.name)}</h3><table class="standings"><tbody>${hist}</tbody></table></section>
  </div></div><footer class="bar-bottom">${btn('Main menu', 'title', {}, 'primary')}</footer></div>`;
}
