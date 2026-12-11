/** Phone or tablet: a coarse primary pointer, or touch with no fine pointer at all. */
export function isTouchDevice(): boolean {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const fine = window.matchMedia?.('(any-pointer: fine)').matches ?? false;
  return coarse || (navigator.maxTouchPoints > 0 && !fine);
}

export function isPortrait(): boolean {
  return window.innerHeight > window.innerWidth;
}

/** Fullscreen and landscape lock where the browser allows it (Android Chrome; not iPhone Safari). */
export async function enterFullscreen(): Promise<void> {
  const el = document.documentElement;
  if (document.fullscreenElement || !document.fullscreenEnabled || !el.requestFullscreen) return;
  try {
    await el.requestFullscreen({ navigationUI: 'hide' });
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await o.lock?.('landscape').catch(() => {});
  } catch {
    /* refused (embedded frame, user setting): play windowed */
  }
}

/** Pause hooks: tab hidden, phone locked, app switched. */
export function onBackground(fn: () => void): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') fn();
  });
  window.addEventListener('pagehide', fn);
}

/** Block browser gestures that fight the game (pinch zoom on iOS, context menus). */
export function blockBrowserGestures(): void {
  const stop = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('contextmenu', stop);
  document.addEventListener('dblclick', stop, { passive: false });
}

export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage unavailable */
    }
  },
};
