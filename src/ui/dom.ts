/** Tiny helpers for the career screens: string templates, escaping, one delegated click handler. */

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string | number) => String(s).replace(/[&<>"']/g, (ch) => ESC[ch]);

export const money = (k: number) => `${k < 0 ? '−' : ''}$${Math.abs(Math.round(k)).toLocaleString('en-US')}k`;

export const fmtTime = (t: number | null | undefined) => {
  if (t == null) return '—';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}` : `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

export const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** A 1–20 rating as a small bar plus the number. */
export const ratingBar = (r: number, label = '') =>
  `<span class="rbar" title="${esc(label)}"><i style="width:${Math.round((r / 20) * 100)}%"></i></span><b class="rnum">${r}</b>`;

/** Button with an action and optional data. */
export function btn(label: string, act: string, data: Record<string, string | number> = {}, cls = '', disabled = false): string {
  const attrs = Object.entries(data)
    .map(([k, v]) => ` data-${k}="${esc(v)}"`)
    .join('');
  return `<button class="${cls}" data-act="${esc(act)}"${attrs}${disabled ? ' disabled' : ''}>${label}</button>`;
}

export type Handler = (act: string, data: DOMStringMap, el: HTMLElement) => void;

/** Renders screens into one root; clicks and input changes come back as actions. */
export class UiRoot {
  readonly el: HTMLElement;
  private handler: Handler = () => {};

  constructor(id: string) {
    this.el = document.getElementById(id)!;
    this.el.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!t || !this.el.contains(t) || (t as HTMLButtonElement).disabled) return;
      if (t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
      e.preventDefault();
      this.handler(t.dataset.act!, t.dataset, t);
    });
    this.el.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.act) this.handler(t.dataset.act, { ...t.dataset, value: t.value }, t);
    });
  }

  show(html: string, handler: Handler, keepScroll = false): void {
    const scroller = this.el.querySelector<HTMLElement>('.scroll');
    const top = keepScroll && scroller ? scroller.scrollTop : 0;
    this.handler = handler;
    this.el.innerHTML = html;
    this.el.hidden = false;
    if (keepScroll) {
      const s = this.el.querySelector<HTMLElement>('.scroll');
      if (s) s.scrollTop = top;
    }
  }

  hide(): void {
    this.el.hidden = true;
    this.el.innerHTML = '';
  }

  /** A short message that fades: results of actions. */
  toast(text: string): void {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }
}
