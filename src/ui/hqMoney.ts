import { acceptSponsor, spy, SPY_ACTIONS, type SpyAction } from '../career/actions';
import { playerTeam } from '../career/create';
import { personById } from '../career/people';
import type { Career, Sponsor } from '../career/types';
import { btn, esc, money } from './dom';

const target = (s: Sponsor) => {
  const t = s.target;
  return t.kind === 'points'
    ? `${t.value} team points this season`
    : t.kind === 'podiums'
      ? `${t.value} podium${t.value === 1 ? '' : 's'} this season`
      : t.kind === 'finishes'
        ? `a car at the finish of ${t.value} rallies`
        : `no more than ${t.value} spectator hit${t.value === 1 ? '' : 's'}`;
};

const sponsorRow = (s: Sponsor, action = '') =>
  `<div class="item"><div class="item-main"><div><b>${esc(s.name)}</b> <span class="tag">${s.tier}</span><p>${money(s.pay)} a season${s.bonus ? `, ${money(s.bonus)} per podium` : ''}${s.partsDiscount ? `, ${Math.round(s.partsDiscount * 100)}% off repairs and rebuilds` : ''}. ${s.seasons} season${s.seasons === 1 ? '' : 's'}.</p><p class="dim">Wants ${esc(target(s))}.</p></div></div>${action}</div>`;

export function moneyTab(c: Career): string {
  const me = playerTeam(c);
  const ids = [...me.crews.flatMap((cr) => [cr.driver, cr.codriver]), me.engineer, me.mechanic, me.aide, me.reserve];
  const salaries = ids.reduce<number>((a, id) => a + (personById(c, id)?.salary ?? 0), 0);
  const sponsorPay = c.sponsors.reduce((a, s) => a + s.pay, 0);
  return `<div class="tab-money">
    <section><h3>Budget</h3><div class="kv">
      <span>In the bank</span><b class="${c.money < 0 ? 'bad' : ''}">${money(c.money)}</b>
      <span>Salaries this season</span><b>${money(salaries)}</b>
      <span>Mechanics (${me.crew})</span><b>${money(me.crew * 8)}</b>
      <span>Sponsors pay at season end</span><b>${money(sponsorPay)}</b>
      ${c.board ? `<span>Factory budget</span><b>${money(c.board.budget)} a season</b><span>Board target</span><b>Team top ${c.board.target} · patience ${'●'.repeat(Math.max(0, c.board.patience))}</b>` : ''}
    </div><p class="note">Each rally also costs entry fees, freight, tires and parts. Prize money goes to the top ten, and to the top three of Groups A and N.${c.board ? '' : ' Finish a season deep in debt and the team folds.'}</p></section>
    <section><h3>Sponsors</h3>${c.sponsors.length ? c.sponsors.map((s) => sponsorRow(s)).join('') : '<p class="dim">No sponsors yet.</p>'}</section>
    <section><h3>Offers</h3>${c.offers.length ? c.offers.map((s) => sponsorRow(s, btn('Sign', 'sponsor', { v: s.id }, 'primary'))).join('') : '<p class="dim">No offers right now. A better aide and better results bring more.</p>'}</section>
  </div>`;
}

export function intelTab(c: Career): string {
  const me = playerTeam(c);
  const aide = personById(c, me.aide);
  const items = (Object.keys(SPY_ACTIONS) as SpyAction[])
    .map((k) => `<div class="item"><div class="item-main"><div><b>${esc(SPY_ACTIONS[k].label)}</b><p class="dim">${esc(SPY_ACTIONS[k].blurb)}</p></div></div>${btn(money(SPY_ACTIONS[k].cost), 'spy', { v: k }, '', c.money < SPY_ACTIONS[k].cost)}</div>`)
    .join('');
  const news = c.news
    .slice(0, 30)
    .map((n) => `<li class="${n.tone}"><span class="dim">${n.year}</span> ${esc(n.text)}</li>`)
    .join('');
  return `<div class="tab-intel">
    <section><h3>Intelligence</h3><p class="note">Run by your team manager's aide${aide ? `, ${esc(aide.name)} (${aide.rating}/20)` : ' — you have none, so odds are poor'}. Rivals spy on you too; a good aide catches them.</p>
      ${items}
      <p class="dim">${c.intel.blueprints.length ? `Blueprints in hand: ${c.intel.blueprints.map(esc).join(', ')} (half-price development).` : 'No blueprints in hand.'}${c.intel.setupEdge ? ' Setup notes on the rivals for the next rally.' : ''}</p>
    </section>
    <section><h3>Spectator safety</h3><div class="meter"><i style="width:${Math.round(c.pressure)}%"></i></div><p class="note">Pressure on the governing body over crowd safety: ${Math.round(c.pressure)}/100. Hits and crashes into crowds push it up.</p></section>
    <section><h3>News</h3><ul class="news">${news || '<li class="dim">Nothing yet.</li>'}</ul></section>
  </div>`;
}

export function moneyAct(c: Career, a: string, d: DOMStringMap): string | null {
  if (a === 'sponsor') return acceptSponsor(c, Number(d.v)) ?? 'Signed. Their logo goes on the car.';
  if (a === 'spy') return spy(c, d.v as SpyAction);
  return null;
}
