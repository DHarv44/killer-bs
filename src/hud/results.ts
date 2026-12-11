import type { Playback } from '../watch/playback';
import { fmt, fmtGap, shortName } from '../watch/tower';
import type { Entry } from '../sim/entries';

const setupText = (e: Entry) => `${e.setup.tire === 'soft' ? 'Soft' : 'Hard'} / ${e.setup.suspension[0].toUpperCase()}${e.setup.suspension.slice(1)}`;

/** Full stage classification with class positions. Names are generated, never user text. */
export function renderResults(pb: Playback): string {
  const cars = pb.cars.filter((c) => c.run);
  const fin = cars.filter((c) => c.run!.time !== null).sort((a, b) => a.run!.time! - b.run!.time!);
  const out = cars.filter((c) => c.run!.time === null);
  const best = fin[0]?.run!.time ?? 0;
  const classPos: Record<string, number> = {};
  const rows = fin.map((c, i) => {
    const e = c.entry;
    classPos[e.carClass] = (classPos[e.carClass] ?? 0) + 1;
    const gap = i === 0 ? '' : fmtGap(c.run!.time! - best);
    return `<tr class="${e.player ? 'me' : ''}"><td class="n">${i + 1}</td><td class="n wide">#${e.number}</td><td>${shortName(e.driver.name)}</td><td class="wide">${e.team}</td><td>${e.carClass} (${classPos[e.carClass]})</td><td class="wide">${setupText(e)}</td><td class="n">${fmt(c.run!.time!)}</td><td class="n">${gap}</td></tr>`;
  });
  for (const c of out) {
    const e = c.entry;
    const why = c.run!.events.at(-1)!.type === 'mechanical' ? 'mechanical' : 'crash';
    rows.push(
      `<tr class="dnf ${e.player ? 'me' : ''}"><td class="n">–</td><td class="n wide">#${e.number}</td><td>${shortName(e.driver.name)}</td><td class="wide">${e.team}</td><td>${e.carClass}</td><td class="wide">${setupText(e)}</td><td colspan="2">Out: ${why} at ${(c.run!.reached / 1000).toFixed(1)} km</td></tr>`,
    );
  }
  return `<thead><tr><th>Pos</th><th class="wide">No.</th><th>Driver</th><th class="wide">Team</th><th>Class</th><th class="wide">Tires / susp.</th><th>Time</th><th>Gap</th></tr></thead><tbody>${rows.join('')}</tbody>`;
}
