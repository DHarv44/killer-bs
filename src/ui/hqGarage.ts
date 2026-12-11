import { develop, evolution, newDesign, rebuild, repair } from '../career/actions';
import { carPerf, carScore, devCost, evoCost, makerOf, newCarCost, PART_BLURB, PART_LABEL, rebuildCost, repairCost } from '../career/carPerf';
import { carOf, playerTeam } from '../career/create';
import { MAKERS } from '../career/data';
import { personById } from '../career/people';
import { PARTS, type Career, type Part } from '../career/types';
import type { CarClass } from '../sim/entries';
import { btn, esc, money } from './dom';

export function garageTab(c: Career): string {
  const me = playerTeam(c);
  const eng = personById(c, me.engineer)?.rating ?? 4;
  const cars = me.crews
    .map((cr, i) => {
      const car = carOf(c, cr.car)!;
      const perf = carPerf(car);
      const rows = PARTS.map((p) => {
        const busy = c.projects.find((x) => x.carId === car.id && x.part === p);
        const cost = Math.round(devCost(car, p) * (1.15 - eng / 40) * (c.intel.blueprints.includes(p) ? 0.5 : 1));
        const rb = rebuildCost(car, p);
        const pips = Array.from({ length: 10 }, (_, k) => `<i class="${k < car.dev[p] ? 'on' : k < car.cap ? 'cap' : ''}"></i>`).join('');
        return `<tr><th>${esc(PART_LABEL[p])}<small>${esc(PART_BLURB[p])}</small></th><td><span class="pips">${pips}</span></td>
          <td class="${car.wear[p] < 0.5 ? 'bad' : ''}">${Math.round(car.wear[p] * 100)}%</td>
          <td>${busy ? `<span class="dim">Ready in ${busy.ready} rall${busy.ready === 1 ? 'y' : 'ies'}</span>` : btn(`Develop ${money(cost)}`, 'dev', { car: car.id, part: p }, '', car.dev[p] >= car.cap || c.money < cost)}
          ${btn(`Rebuild ${money(rb)}`, 'rebuild', { car: car.id, part: p }, '', rb <= 0 || c.money < rb)}</td></tr>`;
      }).join('');
      return `<div class="car-card"><div class="car-head"><h3>Car ${i + 1}: ${esc(car.maker)} Group ${car.cls} (${car.year} design)</h3><span class="score">${carScore(car)}</span></div>
        <p class="dim">${esc(makerOf(car.maker).blurb)} Power ×${perf.power.toFixed(2)} · grip ×${perf.grip.toFixed(2)} · ${perf.mass >= 0 ? '+' : ''}${perf.mass} kg · mechanical risk ${(perf.fragility * 100).toFixed(1)}% a stage.</p>
        ${car.damage > 0.01 ? `<p class="bad">Damage ${Math.round(car.damage * 100)}% ${btn(`Repair ${money(repairCost(car))}`, 'repair', { car: car.id }, 'primary', c.money < repairCost(car))}</p>` : ''}
        <table class="parts"><thead><tr><th>Part</th><th>Level (homologated ${car.cap})</th><th>Condition</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
    })
    .join('');
  const up: CarClass | null = me.cls === 'N' ? 'A' : me.cls === 'A' ? 'B' : null;
  const makers = me.works ? [makerOf(me.maker)] : MAKERS;
  return `<div class="tab-garage">${cars}
    <section><h3>Homologation</h3>
      <p class="note">Development stops at the homologated limit. An evolution (20 cars) lifts it by 2, once a year. A new car (200 built) is the only way up a class, and the only way to change maker.</p>
      <div class="list"><div class="item"><div class="item-main"><div><b>Evolution</b><p class="dim">${c.evoUsed ? 'Already homologated this year.' : `Lifts the limit to ${(carOf(c, me.crews[0].car)?.cap ?? 0) + 2}.`}</p></div></div>${btn(me.works ? 'Homologate (factory pays)' : `Homologate ${money(evoCost(me.cls))}`, 'evo', {}, '', c.evoUsed || c.money < (me.works ? 0 : evoCost(me.cls)))}</div>
      ${[...(up ? [up] : []), me.cls]
        .map((cls) =>
          makers
            .map((m) => {
              const cost = me.works ? Math.round(newCarCost(cls) * 0.3) : newCarCost(cls);
              return `<div class="item"><div class="item-main"><div><b>New ${esc(m.name)} Group ${cls}</b><p class="dim">${esc(m.blurb)} Development restarts at 2 of 6.</p></div></div>${btn(`Build ${money(cost)}`, 'design', { cls, maker: m.name }, cls !== me.cls ? 'primary' : '', c.money < cost)}</div>`;
            })
            .join(''),
        )
        .join('')}</div>
    </section></div>`;
}

export function garageAct(c: Career, a: string, d: DOMStringMap): string | null {
  if (a === 'dev') return develop(c, Number(d.car), d.part as Part) ?? 'Project started.';
  if (a === 'rebuild') return rebuild(c, Number(d.car), d.part as Part) ?? 'Rebuilt.';
  if (a === 'repair') return repair(c, Number(d.car)) ?? 'Repaired.';
  if (a === 'evo') return evolution(c) ?? 'Evolution homologated.';
  if (a === 'design') return newDesign(c, d.cls as CarClass, d.maker!) ?? 'New car homologated.';
  return null;
}
