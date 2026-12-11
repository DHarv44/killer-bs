import { storage } from '../platform/device';
import type { Career } from './types';

const KEY = 'rally.career.v1';

/** Saves are plain JSON in local storage: one career slot. */
export function saveCareer(c: Career): boolean {
  try {
    storage.set(KEY, JSON.stringify(c));
    return true;
  } catch {
    return false;
  }
}

export function loadCareer(): Career | null {
  try {
    const raw = storage.get(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Career;
    return c.version === 1 ? c : null;
  } catch {
    return null;
  }
}

export function deleteCareer(): void {
  storage.set(KEY, '');
}
