import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { Question } from '../types';
import { normalizeSupabaseVideo, VIDEO_SELECT, VideoItem } from './videoService';

/** Watch history, saved videos and own tests (supabase/tests-and-library.sql). */

// ---------- Kept on this phone ----------
const RECENT_KEY = 'raftaar_recent_watch';
const CLOSED_KEY = 'raftaar_continue_closed'; // video -> where it was when it was taken off "Continue Watching"

const read = <T,>(key: string, empty: T): T => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value && typeof value === 'object' && Array.isArray(value) === Array.isArray(empty) ? value : empty;
  } catch {
    return empty;
  }
};
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

export type Watched = { id: string; subject?: string; video?: VideoItem };
export const recentlyWatched = (): Watched[] => read<Watched[]>(RECENT_KEY, []);

/** Remembers on this phone what was opened, so it is there at once and without internet. */
export const rememberWatched = (video: VideoItem) => {
  const rest = recentlyWatched().filter(w => w.id !== video.id);
  write(RECENT_KEY, [{ id: video.id, subject: video.subject, video: { ...video, description: '', tags: [], hashtags: [] } }, ...rest].slice(0, 20));
};

const secondsKey = (id: string) => `raftaar_progress_${id}`; // the player starts here
const localSeconds = (id: string) => { try { return Number(localStorage.getItem(secondsKey(id))) || 0; } catch { return 0; } };

// ---------- Watch history ----------
export interface HistoryItem {
  video: VideoItem;
  seconds: number; // where to go on
  watchedAt: string;
}

const videosByIds = async (ids: string[]): Promise<Map<string, VideoItem>> => {
  const videos = new Map<string, VideoItem>();
  recentlyWatched().forEach(w => { if (w.video) videos.set(w.id, w.video); }); // also videos that came from YouTube
  if (ids.length) {
    const { data, error } = await supabase.from('youtube_videos').select(VIDEO_SELECT).not('embeddable', 'is', false).in('video_id', ids);
    if (error) throw error;
    (data || []).map(normalizeSupabaseVideo).forEach(video => videos.set(video.id, video));
  }
  return videos;
};

/** Newest first. Throws when it cannot be loaded. */
export const fetchHistory = async (limit: number, before?: string): Promise<{ items: HistoryItem[]; next?: string }> => {
  let query = supabase.from('watch_history').select('video_id, position_seconds, duration_seconds, last_watched_at').order('last_watched_at', { ascending: false }).limit(limit);
  if (before) query = query.lt('last_watched_at', before);
  const { data, error } = await query;
  if (error) throw error;
  const rows = data || [];
  const videos = await videosByIds(rows.map(row => row.video_id));
  const items = rows.flatMap(row => {
    const video = videos.get(row.video_id);
    if (!video) return [];
    return [{
      video: { ...video, durationSeconds: video.durationSeconds || row.duration_seconds || undefined },
      seconds: localSeconds(row.video_id) || row.position_seconds,
      watchedAt: row.last_watched_at
    }];
  });
  return { items, next: rows.length === limit ? rows[rows.length - 1].last_watched_at : undefined };
};

export const watchedPart = ({ video, seconds }: HistoryItem) => (video.durationSeconds ? Math.min(1, seconds / video.durationSeconds) : 0);

export const removeFromHistory = async (id: string): Promise<boolean> => {
  const { error } = await supabase.from('watch_history').delete().eq('video_id', id);
  if (error) return false;
  write(RECENT_KEY, recentlyWatched().filter(w => w.id !== id));
  try { localStorage.removeItem(secondsKey(id)); } catch {}
  return true;
};

// ---------- Continue watching ----------
const MOST = 10;
const isUnfinished = (item: HistoryItem) => item.seconds >= 30 && watchedPart(item) > 0 && watchedPart(item) < 0.95;
const isClosed = (item: HistoryItem) => {
  const at = read<Record<string, number>>(CLOSED_KEY, {})[item.video.id];
  return at !== undefined && item.seconds <= at + 30; // watched further: it is back
};

/** What this phone knows, at once. */
export const continueOnPhone = (): HistoryItem[] =>
  recentlyWatched()
    .flatMap(({ id, video }) => (video ? [{ video, seconds: localSeconds(id), watchedAt: '' }] : []))
    .filter(item => isUnfinished(item) && !isClosed(item)).slice(0, MOST);

/** With what was watched on another phone. */
export const fetchContinue = async (): Promise<HistoryItem[]> => {
  const onPhone = continueOnPhone();
  try {
    const { items } = await fetchHistory(40);
    const known = new Set(onPhone.map(item => item.video.id));
    return [...onPhone, ...items.filter(item => !known.has(item.video.id) && isUnfinished(item) && !isClosed(item))].slice(0, MOST);
  } catch {
    return onPhone;
  }
};

export const closeContinue = (item: HistoryItem) => write(CLOSED_KEY, { ...read<Record<string, number>>(CLOSED_KEY, {}), [item.video.id]: item.seconds });

/** The player starts where this phone or another one stopped. */
export const startAt = ({ video, seconds }: HistoryItem) => {
  if (!localSeconds(video.id) && seconds > 0) { try { localStorage.setItem(secondsKey(video.id), String(Math.floor(seconds))); } catch {} }
};

// ---------- Saved and Watch Later ----------
export type SavedList = 'saved' | 'later';
const LIST_KEYS: Record<SavedList, string> = { saved: 'raftaar_feed_saved', later: 'raftaar_watch_later' };
const SYNCED_KEY = 'raftaar_saved_synced';

type Lists = Record<SavedList, string[]>; // newest first
let lists: Lists = { saved: read<string[]>(LIST_KEYS.saved, []), later: read<string[]>(LIST_KEYS.later, []) };
const listeners = new Set<() => void>();
const setLists = (next: Lists) => {
  lists = next;
  write(LIST_KEYS.saved, next.saved);
  write(LIST_KEYS.later, next.later);
  listeners.forEach(listener => listener());
};

let isSyncing = false;
/** The account knows the lists of every phone. The first time, what is only on this phone is added to it. */
export const syncSaved = async () => {
  if (isSyncing) return;
  isSyncing = true;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const isFirst = localStorage.getItem(SYNCED_KEY) !== session.user.id;
    const { data, error } = await supabase.from('saved_videos').select('list, video_id').order('created_at', { ascending: false });
    if (error) return; // no table or no internet: the lists of this phone stay
    const account: Lists = { saved: [], later: [] };
    (data || []).forEach(row => account[row.list as SavedList]?.push(row.video_id));
    if (isFirst) {
      const missing = (Object.keys(account) as SavedList[]).flatMap(list => lists[list].filter(id => !account[list].includes(id)).map(video_id => ({ list, video_id })));
      if (missing.length) {
        const added = await supabase.from('saved_videos').insert(missing);
        if (added.error) return;
        missing.forEach(({ list, video_id }) => account[list].unshift(video_id));
      }
      localStorage.setItem(SYNCED_KEY, session.user.id);
    }
    setLists(account);
  } catch {
    // stays as it is on this phone
  } finally {
    isSyncing = false;
  }
};
supabase.auth.onAuthStateChange(event => {
  if (event !== 'SIGNED_OUT') return;
  try {
    if (localStorage.getItem(SYNCED_KEY)) { localStorage.removeItem(SYNCED_KEY); setLists({ saved: [], later: [] }); }
    localStorage.removeItem(CLOSED_KEY);
  } catch {}
});

export const toggleSaved = (list: SavedList, video: VideoItem): boolean => {
  const willSave = !lists[list].includes(video.id);
  setLists({ ...lists, [list]: willSave ? [video.id, ...lists[list]] : lists[list].filter(id => id !== video.id) });
  const work = willSave
    ? supabase.from('saved_videos').insert({ list, video_id: video.id })
    : supabase.from('saved_videos').delete().eq('list', list).eq('video_id', video.id);
  work.then(({ error }) => { if (error && error.code !== '23505') console.warn('[saved]', error.message); }, () => {});
  return willSave;
};

export const useSavedLists = (): Lists => useSyncExternalStore(
  listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  () => lists
);

export const fetchSavedVideos = async (ids: string[]): Promise<VideoItem[]> => {
  const videos = await videosByIds(ids.slice(0, 200));
  return ids.flatMap(id => videos.get(id) || []);
};

// ---------- Own tests ----------
export interface MyTest {
  chapter_id: number;
  subject: string;
  chapter: string;
  chapter_hi: string | null;
  questions: number;
  wrong: number | null;
  minutes_watched: number | null;
}

export const fetchMyTests = async (): Promise<MyTest[]> => {
  try {
    const { data, error } = await supabase.rpc('get_my_tests');
    return error || !Array.isArray(data) ? [] : data;
  } catch {
    return [];
  }
};

/** Close: back after 3 days. Remove: after 30. */
export const hideTest = (chapterId: number, remove: boolean) => {
  supabase.rpc('hide_test', { p_chapter_id: chapterId, p_remove: remove }).then(({ error }) => { if (error) console.warn('[tests]', error.message); }, () => {});
};

export const fetchTestQuestions = async (chapterId: number): Promise<Question[]> => {
  const { data, error } = await supabase.rpc('get_test_questions', { p_chapter_id: chapterId });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

export interface PastTest {
  id: string;
  test_type: string;
  subject: string | null;
  total_questions: number;
  correct_count: number;
  wrong_count: number;
  skipped_count: number;
  created_at: string;
}
export type ReviewedQuestion = Question & { chosen_option: string | null; is_correct: boolean | null };

export const fetchPastTests = async (): Promise<PastTest[]> => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return [];
  const { data, error } = await supabase.from('user_test_sessions')
    .select('id, test_type, subject, total_questions, correct_count, wrong_count, skipped_count, created_at')
    .eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  return data || [];
};

export const fetchTestReview = async (sessionId: string): Promise<ReviewedQuestion[]> => {
  const { data, error } = await supabase.rpc('get_test_review', { p_session_id: sessionId });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
};

/** Lessons for the chapters that went wrong in a test. */
export const fetchLessonsFor = async (chapters: string[]): Promise<VideoItem[]> => {
  const lists = await Promise.all(chapters.slice(0, 3).map(async chapter => {
    const { data } = await supabase.from('youtube_videos').select(VIDEO_SELECT)
      .eq('class_level', '12').eq('chapter_name_en', chapter).eq('is_short', false).eq('embeddable', true)
      .order('published_at', { ascending: false }).limit(3);
    return (data || []).map(normalizeSupabaseVideo);
  }));
  const videos: VideoItem[] = [];
  for (let i = 0; i < 3; i++) lists.forEach(list => { if (list[i] && videos.length < 3) videos.push(list[i]); });
  return videos;
};
