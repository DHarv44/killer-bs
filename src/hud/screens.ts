export type ScreenId = 'loading' | 'setup' | 'menu' | 'results';
export type Quality = 'low' | 'medium' | 'high';

const IDS: ScreenId[] = ['loading', 'setup', 'menu', 'results'];

/** Menu overlays. Buttons are wired by data attributes. */
export class Screens {
  private els = Object.fromEntries(IDS.map((id) => [id, document.getElementById(`screen-${id}`)!])) as Record<ScreenId, HTMLElement>;
  current: ScreenId | null = 'setup';

  constructor(onAct: (act: string) => void) {
    document.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onAct(b.dataset.act!);
      }),
    );
  }

  show(id: ScreenId | null): void {
    this.current = id;
    for (const k of IDS) this.els[k].hidden = k !== id;
  }

  setText(id: string, text: string): void {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }
}

/** A segmented control: one selected button, a callback on change. */
export function segmented(id: string, attr: string, initial: string, onChange: (v: string) => void): (v: string) => void {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(`#${id} [data-${attr}]`));
  const mark = (v: string) => buttons.forEach((b) => b.classList.toggle('sel', b.dataset[attr] === v));
  buttons.forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset[attr]!;
      mark(v);
      onChange(v);
    }),
  );
  mark(initial);
  return mark;
}
