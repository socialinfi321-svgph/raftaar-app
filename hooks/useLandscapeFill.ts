import { useSyncExternalStore } from 'react';
import { turnsFullscreen } from '../utils/nativeApp';

/** A phone held sideways (never a computer): the video fills the screen */
const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && !turnsFullscreen()
  ? window.matchMedia('(orientation: landscape) and (max-height: 520px) and (pointer: coarse)')
  : null;

const subscribe = (listener: () => void) => {
  if (!query) return () => {};
  if (typeof query.addEventListener !== 'function') { // old phones
    query.addListener(listener);
    return () => query.removeListener(listener);
  }
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};

export const useLandscapeFill = (): boolean => useSyncExternalStore(subscribe, () => Boolean(query?.matches), () => false);
