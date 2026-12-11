import type { CarState, Playback } from './playback';
import { fmt, fmtGap } from './tower';

const $ = (id: string) => document.getElementById(id)!;

/** The followed car's plate (name, team, live time, split) and the status line. */
export class BroadcastHud {
  private plate = $('w-car');
  private num = $('w-num');
  private name = $('w-name');
  private cls = $('w-class');
  private team = $('w-team');
  private time = $('w-time');
  private split = $('w-split');
  private status = $('w-status');
  private kmh = $('w-kmh');
  private shownId = -1;

  /** `speed` is the followed car's road speed in m/s, if it is on the stage. */
  update(pb: Playback, c: CarState | null, simStatus: string, speed: number | null): void {
    if (c && c.entry.id !== this.shownId) {
      this.shownId = c.entry.id;
      const e = c.entry;
      this.num.textContent = `#${e.number}`;
      this.name.textContent = e.driver.name;
      this.cls.textContent = `Group ${e.carClass}`;
      this.team.textContent = `${e.team} · ${e.driver.nat}`;
      this.plate.classList.toggle('me', e.player);
    }
    let time = '';
    let split = '';
    let dir = '';
    if (c) {
      if (c.status === 'waiting' || c.status === 'pending') time = `Starts in ${Math.ceil(c.start - pb.clock)} s`;
      else if (c.status === 'dnf') time = c.run?.events.at(-1)?.type === 'mechanical' ? 'Retired: mechanical' : 'Retired: crash';
      else {
        time = fmt(c.t);
        const sp = c.status === 'running' ? pb.split(c) : null;
        const lead = pb.leader();
        if (sp !== null) {
          split = fmtGap(sp);
          dir = sp <= 0 ? 'up' : 'down';
        } else if (c.status === 'finished' && lead && lead !== c) {
          split = fmtGap(c.t - lead.t);
          dir = 'down';
        } else if (c.status === 'finished') {
          split = 'Fastest';
          dir = 'up';
        }
      }
    }
    if (this.time.textContent !== time) this.time.textContent = time;
    if (this.split.textContent !== split) this.split.textContent = split;
    this.split.className = dir;
    const kmh = c?.status === 'running' && speed !== null ? `${Math.round(Math.abs(speed) * 3.6)} km/h` : '';
    if (this.kmh.textContent !== kmh) this.kmh.textContent = kmh;
    if (this.status.textContent !== simStatus) this.status.textContent = simStatus;
  }
}
