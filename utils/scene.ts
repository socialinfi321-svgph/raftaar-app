import { useSyncExternalStore } from 'react';

/** What the poster wall stands behind: the login, the questions of the first form, or nothing (the app itself). */
export type Scene = 'login' | 'ask' | null;

let scene: Scene = null;
const listeners = new Set<() => void>();

export const setScene = (next: Scene) => {
  if (next === scene) return;
  scene = next;
  listeners.forEach(tell => tell());
};
const listen = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
export const useScene = () => useSyncExternalStore(listen, () => scene);
