import { useSyncExternalStore } from 'react';
import type { VideoItem } from '../services/videoService';

/**
 * The one video that is open in the app: on its page or as the small player over the other pages.
 * components/VideoHost.tsx draws it, above all pages, so leaving the video page does not load it again.
 */
export type VideoList = { id: string; title: string; videos: VideoItem[] } | null;
interface PlayerState {
  video: VideoItem | null;
  list: VideoList;
  mode: 'page' | 'mini';
  isCovered: boolean; // a channel or playlist page lies over the video page
}

const CLOSED: PlayerState = { video: null, list: null, mode: 'page', isCovered: false };
let state = CLOSED;
const listeners = new Set<() => void>();
const set = (next: PlayerState) => { state = next; listeners.forEach(listener => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export const player = {
  get: () => state,
  /** The place on the video page that the player lies on */
  slot: null as HTMLElement | null,
  /** What comes after this video, known by the video page */
  next: null as (() => void) | null,
  /** This video cannot be played any more, known by the video page */
  dead: null as ((id: string) => void) | null,
  seekTo: null as ((seconds: number) => void) | null,
  /** The title pulled down by `px`; `isBack`: let go there, too early */
  pull: null as ((px: number, isBack: boolean) => void) | null,
  /** False once it was paused, has ended or cannot be played. Until it starts it counts as playing. */
  isPlaying: true,
  show: (video: VideoItem, list: VideoList, isCovered: boolean) => {
    if (state.video?.id !== video.id) player.isPlaying = true;
    set({ video, list, mode: 'page', isCovered });
  },
  minimize: () => { if (state.video) set({ ...state, mode: 'mini', isCovered: false }); },
  close: () => { if (state.video) set(CLOSED); },
  /** The video page went away. The small player stays. */
  leavePage: () => { if (state.mode === 'page') player.close(); }
};

export const usePlayer = () => useSyncExternalStore(subscribe, player.get);
export const useIsMini = () => useSyncExternalStore(subscribe, () => Boolean(state.video) && state.mode === 'mini');
export const useHasVideo = () => useSyncExternalStore(subscribe, () => Boolean(state.video));

/** Small: a bit more than half of a phone's width */
export const miniSize = (screenWidth: number) => {
  const width = Math.round(Math.max(180, Math.min(screenWidth * 0.54, 320)));
  return { width, height: Math.round(width * 9 / 16) };
};

const EDGE = 8;
/** Keeps the small player on the screen: below the status bar, above the menu and away from the edges. */
export const keepInside = (
  at: { x: number; y: number },
  box: { width: number; height: number },
  screen: { width: number; height: number; top: number; bottom: number }
) => {
  const between = (value: number, low: number, high: number) => Math.max(low, Math.min(value, Math.max(low, high)));
  return {
    x: between(at.x, EDGE, screen.width - box.width - EDGE),
    y: between(at.y, screen.top + EDGE, screen.height - screen.bottom - box.height - EDGE)
  };
};
