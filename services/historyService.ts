import { supabase } from './supabase';

/**
 * Saves what a student searches, watches and answers (tables: supabase/learning-history.sql).
 * Nothing here may ever break or slow down the screen: every failure is only logged.
 */
const quietly = async (what: string, work: () => PromiseLike<{ error: any }>) => {
  try {
    const { error } = await work();
    if (error) console.warn(`[history] ${what}:`, error.message);
    return !error;
  } catch (e) {
    console.warn(`[history] ${what}:`, e);
    return false;
  }
};

const newId = (): string =>
  crypto.randomUUID?.() ??
  '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c =>
    (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16)
  );

// ---------- Searches ----------
type SavedSearch = { query: string; id: string; saved: Promise<boolean> };
let searches: SavedSearch[] = []; // newest first, so a video opened after going back to an older search still belongs to it
const asSaved = (query: string) => query.trim().slice(0, 200);

/** Called when a student searches, taps a suggestion or opens a video, never for single letters. The same search again is not a new one. */
export const saveSearch = (query: string, resultsCount: number) => {
  const text = asSaved(query);
  if (!text || searches[0]?.query === text) return;
  const id = newId();
  const saved = quietly('search', () => supabase.from('search_history').insert({ id, query: text, results_count: resultsCount }));
  searches = [{ query: text, id, saved }, ...searches].slice(0, 20);
};

/** The first video opened from the results says what the student really wanted. */
export const saveSearchClick = async (query: string, videoId: string) => {
  const search = searches.find(s => s.query === asSaved(query));
  if (!search || !(await search.saved)) return;
  await quietly('search click', () =>
    supabase.from('search_history').update({ clicked_video_id: videoId }).eq('id', search.id).is('clicked_video_id', null)
  );
};

// ---------- Watching ----------
const SEND_EVERY_SECONDS = 24;
let watching = { videoId: '', seconds: 0, position: 0, duration: 0 };

export const flushWatch = () => {
  const { videoId, seconds, position, duration } = watching;
  if (!videoId || seconds < 1) return;
  watching = { ...watching, seconds: 0 };
  quietly('watch', () =>
    supabase.rpc('record_watch', {
      p_video_id: videoId,
      p_seconds: Math.round(seconds),
      p_position: Math.floor(position),
      p_duration: Math.floor(duration)
    })
  );
};

/** Called by the player while a video is really playing. */
export const trackWatch = (videoId: string, seconds: number, position: number, duration: number) => {
  if (watching.videoId !== videoId) {
    flushWatch();
    watching = { videoId, seconds: 0, position: 0, duration: 0 };
  }
  watching = { videoId, seconds: watching.seconds + seconds, position, duration };
  if (watching.seconds >= SEND_EVERY_SECONDS) flushWatch();
};

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushWatch(); // the app may be closed next
  });
}

// ---------- Tests ----------
export interface TestAnswer {
  id: number;
  option: string | null; // null = skipped
}

/** Questions built into the app (shown when the database has none) have no created_at and are left out. */
export const toTestAnswers = (questions: any[], optionAt: (question: any, index: number) => string | null | undefined): TestAnswer[] =>
  questions.map((q, i) => ({ q, option: optionAt(q, i) || null })).filter(({ q }) => q?.created_at).map(({ q, option }) => ({ id: q.id, option }));

export const saveTestAnswers = async (sessionId: string, source: 'class_12' | 'class_12_pyq', answers: TestAnswer[]) => {
  if (!answers.length) return;
  await quietly('test answers', () =>
    supabase.rpc('save_test_answers', { p_session_id: sessionId, p_source: source, p_answers: answers.slice(0, 500) })
  );
};

// ---------- Clear ----------
/** Removes searches and watched videos, in the account and on this phone. Test marks stay. */
export const clearMyHistory = async (): Promise<boolean> => {
  watching = { ...watching, seconds: 0 };
  const done = await quietly('clear', () => supabase.rpc('clear_my_history'));
  if (!done) return false;
  searches = [];
  try {
    Object.keys(localStorage)
      .filter(key => key.startsWith('raftaar_progress_') || key === 'raftaar_recent_watch' || key === 'raftaar_recent_shown_ids')
      .forEach(key => localStorage.removeItem(key));
  } catch {}
  return true;
};

/** After a logout: what this phone kept of the student. */
export const forgetOnPhone = () => {
  searches = [];
  watching = { videoId: '', seconds: 0, position: 0, duration: 0 };
  try {
    Object.keys(localStorage)
      .filter(key => key.startsWith('raftaar_progress_') || key.startsWith('learnix-old-form-') || ['raftaar_recent_watch', 'raftaar_recent_shown_ids', 'raftaar_class_asked', 'leaderboard_first_names', 'leaderboard_cache'].includes(key))
      .forEach(key => localStorage.removeItem(key));
  } catch {}
};

export { newId };
