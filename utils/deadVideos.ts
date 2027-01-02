import { useSyncExternalStore } from 'react';
import type { VideoItem } from '../services/videoService';

/**
 * Videos that YouTube no longer plays here: removed, private, or switched off for other apps by their owner.
 * Found out from the picture (YouTube sends a small grey one) or from the player. They are left out of every list.
 */
const KEY = 'learnix-dead-videos';
const KEPT_MS = 7 * 24 * 60 * 60 * 1000; // then it is tried again: the owner may have opened it
const MOST = 500;

let dead: Map<string, number> = (() => {
  try {
    const saved: [string, number][] = JSON.parse(localStorage.getItem(KEY) || '[]');
    return new Map(saved.filter(([, at]) => Date.now() - at < KEPT_MS));
  } catch { return new Map(); }
})();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export const isDead = (id: string) => dead.has(id);
export const markDead = (id: string) => {
  if (!id || dead.has(id)) return;
  dead = new Map([...dead, [id, Date.now()] as [string, number]].slice(-MOST));
  try { localStorage.setItem(KEY, JSON.stringify([...dead])); } catch {}
  listeners.forEach(listener => listener());
};
export const useIsDead = (id: string) => useSyncExternalStore(subscribe, () => dead.has(id));

/** The videos that still play */
export const useAlive = (videos: VideoItem[]): VideoItem[] => {
  const now = useSyncExternalStore(subscribe, () => dead);
  return videos.some(({ id }) => now.has(id)) ? videos.filter(({ id }) => !now.has(id)) : videos;
};

/** YouTube answers with a picture of 120x90 when a video is gone. Every other video has `hqdefault` in full size. */
export const isGonePicture = (img: HTMLImageElement) => img.naturalWidth === 120 && img.naturalHeight === 90;
