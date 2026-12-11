import type { CarState, Playback } from './playback';

export const fmt = (t: number): string => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};
export const fmtGap = (g: number): string => `${g > -0.05 ? '+' : '−'}${Math.abs(g).toFixed(1)}`;
export const shortName = (n: string) => {
  const [first, ...rest] = n.split(' ');
  return `${first[0]}. ${rest.join(' ')}`;
};

interface Row {
  li: HTMLLIElement;
  pos: HTMLElement;
  value: HTMLElement;
}

/**
 * Live timing tower. Rows are created once per car and updated in place (a
 * few times a second), so a row under a finger never gets replaced mid-tap.
 */
export class Tower {
  private el = document.getElementById('tower') as HTMLOListElement;
  private rows = new Map<number, Row>();
  private order = '';
  private acc = 0;

  constructor(onPick: (entryId: number) => void) {
    this.el.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (row) onPick(Number(row.dataset.id));
    });
  }

  reset(): void {
    this.rows.clear();
    this.order = '';
    this.el.textContent = '';
  }

  private row(c: CarState): Row {
    let r = this.rows.get(c.entry.id);
    if (r) return r;
    const e = c.entry;
    const li = document.createElement('li');
    li.dataset.id = String(e.id);
    const pos = document.createElement('b');
    const cls = document.createElement('i');
    cls.className = `k${e.carClass}`;
    cls.textContent = e.carClass;
    const name = document.createElement('span');
    name.textContent = shortName(e.driver.name);
    const value = document.createElement('em');
    li.append(pos, cls, name, value);
    r = { li, pos, value };
    this.rows.set(e.id, r);
    return r;
  }

  render(pb: Playback, followed: number | null, dt: number): void {
    this.acc += dt;
    if (this.acc < 0.2 && this.rows.size) return;
    this.acc = 0;
    const list = pb.standings();
    const lead = pb.leader();
    let pos = 0;
    for (const c of list) {
      const r = this.row(c);
      let value = '';
      if (c.status === 'finished') {
        pos++;
        value = lead && lead !== c ? fmtGap(c.t - lead.t) : fmt(c.t);
      } else if (c.status === 'running') {
        const sp = pb.split(c);
        value = sp === null ? fmt(c.t) : fmtGap(sp);
      } else if (c.status === 'dnf') {
        value = c.run?.events.at(-1)?.type === 'mechanical' ? 'Out (mech.)' : 'Out (crash)';
      } else if (c.status === 'pending') value = '…';
      const p = c.status === 'finished' ? String(pos) : c.status === 'running' ? '▸' : '';
      const cls = `${c.status}${c.entry.player ? ' me' : ''}${followed === c.entry.id ? ' on' : ''}`;
      if (r.li.className !== cls) r.li.className = cls;
      if (r.pos.textContent !== p) r.pos.textContent = p;
      if (r.value.textContent !== value) r.value.textContent = value;
    }
    const order = list.map((c) => c.entry.id).join(',');
    if (order !== this.order) {
      this.order = order;
      for (const c of list) this.el.appendChild(this.rows.get(c.entry.id)!.li);
    }
  }
}
