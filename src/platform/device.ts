/** Phone or tablet: a coarse primary pointer, or touch with no fine pointer at all. */
export function isTouchDevice(): boolean {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const fine = window.matchMedia?.('(any-pointer: fine)').matches ?? false;
  return coarse || (navigator.maxTouchPoints > 0 && !fine);
}

export function isPortrait(): boolean {
  return window.innerHeight > window.innerWidth;
}

/**
 * Fullscreen where the browser allows it (Android Chrome; not iPhone Safari).
 * Never locks the orientation: the broadcast works held either way.
 */
export async function enterFullscreen(): Promise<void> {
  const el = document.documentElement;
  if (document.fullscreenElement || !document.fullscreenEnabled || !el.requestFullscreen) return;
  try {
    await el.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    /* refused (embedded frame, user setting): play windowed */
  }
}

/**
 * Keeps the screen on while a stage plays. The Screen Wake Lock API where the
 * browser allows it; otherwise (embedded frames, older iPhones) a tiny silent
 * looping video, which phones treat as "something is playing".
 */
export class ScreenAwake {
  private lock: { release(): Promise<void>; addEventListener(t: 'release', f: () => void): void } | null = null;
  private video: HTMLVideoElement | null = null;
  private want = false;
  private pending = false;

  constructor(private videoSrc: string) {
    // The browser drops the lock when the page is hidden; take it back on return.
    document.addEventListener('visibilitychange', () => {
      if (this.want && document.visibilityState === 'visible') void this.acquire();
    });
  }

  on(): void {
    this.want = true;
    void this.acquire();
  }

  off(): void {
    this.want = false;
    const l = this.lock;
    this.lock = null;
    l?.release().catch(() => {});
    this.video?.pause();
  }

  private async acquire(): Promise<void> {
    if (this.lock || this.pending || document.visibilityState !== 'visible') return;
    this.pending = true;
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<NonNullable<ScreenAwake['lock']>> } }).wakeLock;
      if (wl) {
        const lock = await wl.request('screen');
        if (!this.want) {
          void lock.release().catch(() => {});
          return;
        }
        this.lock = lock;
        lock.addEventListener('release', () => {
          if (this.lock === lock) this.lock = null;
        });
        this.video?.pause();
        return;
      }
    } catch {
      /* refused: not allowed in this frame, or battery saver */
    } finally {
      this.pending = false;
    }
    if (this.want) this.playVideo();
  }

  private playVideo(): void {
    if (!this.video) {
      const v = document.createElement('video');
      v.src = this.videoSrc;
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('aria-hidden', 'true');
      // Must stay "visible" to count as playing: one transparent pixel in a corner.
      v.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;pointer-events:none;z-index:-1';
      document.body.appendChild(v);
      this.video = v;
    }
    void this.video.play().catch(() => {});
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
