import { supabase } from './supabase';
import { fetchSearchSuggestions, normalizeSupabaseVideo, searchVideos, SearchSort, VideoItem } from './videoService';

/**
 * The search page. One question gives the videos, the suggestions and the corrected spelling (supabase/new-search.sql).
 * That answer is the same for every student, so raftaar-sync (api/search.js) keeps it for some minutes.
 * What belongs to one student (class, language, last searches) comes separately and is mixed in here, on the phone.
 */
export interface FoundVideos {
  videos: VideoItem[];
  next: number | null;    // where the next page starts
  good: number;           // videos that have all the words
  suggestions: string[];
  corrected?: string;     // the spelling that was searched instead
  didYouMean?: string;
  isNew: boolean;         // answered by search_app(), later pages must come from there too
}
interface FindOptions {
  sort?: SearchSort;
  offset?: number;
  typing?: boolean;  // while writing: few videos, with suggestions
  exact?: boolean;   // do not correct the spelling
  isNew?: boolean;   // of the first page
  signal?: AbortSignal;
}

const SAVED_ANSWERS_URL = 'https://raftaar-sync.vercel.app/api/search';
const PAGE = 24;
const TYPING_VIDEOS = 10;
const KEEP_MS = 5 * 60 * 1000;
const KEEP_ANSWERS = 80;
const SERVER_WAIT_MS = 2500;

const tidy = (text: string) => text.replace(/\s+/g, ' ').trimStart().toLowerCase().slice(0, 120);
const isMissing = (error: { code?: string }) => error.code === 'PGRST202' || error.code === '42883';

// ---------- The student ----------
interface Me { class: string | null; medium: string | null; recent: string[] }
let me: Promise<Me | null> | null = null;
let justSearched: string[] = [];
supabase.auth.onAuthStateChange(event => {
  if (event === 'SIGNED_OUT') forgetSearches();
});

export const forgetSearches = () => {
  me = null;
  justSearched = [];
};

/** Asked once, so the search page has it ready. */
export const loadMe = () => {
  me ??= (async () => {
    try {
      const { data, error } = await supabase.rpc('search_me');
      if (!error && data) return data as Me;
    } catch {}
    me = null;
    return null;
  })();
  return me;
};

export const rememberSearch = (query: string) => {
  justSearched = [query, ...justSearched.filter(q => q.toLowerCase() !== query.toLowerCase())].slice(0, 30);
};

/** The student's own last searches, newest first; with letters only those that begin so. */
export const recentSearches = async (text: string): Promise<string[]> => {
  const mine = await loadMe();
  const recent = mine ? mine.recent : (await fetchSearchSuggestions('')).filter(s => s.kind === 'recent').map(s => s.text);
  const seen = new Set<string>();
  const start = tidy(text).trimEnd();
  return [...justSearched, ...recent].filter(q => {
    const key = tidy(q).trimEnd();
    if (seen.has(key) || !key.startsWith(start) || (start && key === start)) return false;
    seen.add(key);
    return true;
  }).slice(0, start ? 2 : 15);
};

// ---------- Mixing in the student ----------
type Row = { grp: number; medium: string | null; class_level: string | null; channel_id: string };

/** Among videos that match equally well, those of the student's class and language move up some places. Never above a better match. */
const forStudent = (rows: Row[], mine: Me | null, query: string): Row[] => {
  if (!mine || (!mine.class && !mine.medium)) return rows;
  const classNamed = /(^|\D)(9|10|11|12)(\D|$)/.test(query);
  const places = rows.map((row, i) => {
    let place = i;
    if (!classNamed && mine.class && row.class_level && row.class_level !== mine.class) place += 6;
    if (mine.medium && row.medium && row.medium !== mine.medium) place += 3;
    return { row, place };
  });
  const left = places.sort((a, b) => b.row.grp - a.row.grp || a.place - b.place).map(p => p.row);
  // Not more than 3 of one channel in a row, when the search had them mixed
  const runs = (list: Row[]) => list.some((row, i) => i > 2 && [1, 2, 3].every(k => list[i - k].channel_id === row.channel_id));
  if (runs(rows)) return left;
  const out: Row[] = [];
  while (left.length) {
    const last = out.slice(-3);
    const isFull = last.length === 3 && last.every(r => r.channel_id === last[0].channel_id);
    const other = isFull ? left.findIndex(r => r.channel_id !== last[0].channel_id) : 0;
    out.push(...left.splice(other > 0 && left[other].grp === left[0].grp ? other : 0, 1));
  }
  return out;
};

// ---------- Searching ----------
let isAppSearchMissing = false; // until new-search.sql is applied
let isServerMissing = false;    // until api/search.js is there
const answers = new Map<string, { at: number; answer: any }>();

const fromServer = async (params: Record<string, string>, signal?: AbortSignal) => {
  if (isServerMissing) return null;
  const wait = new AbortController();
  const stop = () => wait.abort();
  const timer = setTimeout(stop, SERVER_WAIT_MS);
  signal?.addEventListener('abort', stop);
  try {
    const res = await fetch(`${SAVED_ANSWERS_URL}?${new URLSearchParams(params)}`, { signal: wait.signal });
    if (res.status === 404) isServerMissing = true;
    if (!res.ok) return null;
    const answer = await res.json();
    return Array.isArray(answer?.items) ? answer : null;
  } catch {
    if (!signal?.aborted && !wait.signal.aborted) isServerMissing = true; // blocked or not reachable: the database is asked directly
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
};

const ask = async (query: string, { sort = 'best', offset = 0, typing = false, exact = false, signal }: FindOptions) => {
  const params: Record<string, string> = { q: query };
  if (sort !== 'best') params.s = sort;
  if (offset) params.o = String(offset);
  if (typing) params.typing = '1';
  if (exact) params.exact = '1';
  const key = JSON.stringify(params);
  const kept = answers.get(key);
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.answer;

  let answer = await fromServer(params, signal);
  if (signal?.aborted) return null;
  if (!answer) {
    let request = supabase.rpc('search_app', { p_query: query, p_sort: sort, p_limit: typing ? TYPING_VIDEOS : PAGE, p_offset: offset, p_typing: typing, p_exact: exact });
    if (signal) request = request.abortSignal(signal);
    const { data, error } = await request;
    if (error && isMissing(error)) isAppSearchMissing = true;
    if (error || !data) return null;
    answer = data;
  }
  answers.delete(key);
  answers.set(key, { at: Date.now(), answer });
  if (answers.size > KEEP_ANSWERS) answers.delete(answers.keys().next().value!);
  return answer;
};

/** Null: no answer (no internet, or a newer search has cancelled this one). */
export const findVideos = async (text: string, options: FindOptions = {}): Promise<FoundVideos | null> => {
  const query = options.typing ? tidy(text) : tidy(text).trimEnd();
  if (!query.trim()) return null;
  const { sort = 'best', offset = 0, typing = false, signal } = options;
  if (!isAppSearchMissing && options.isNew !== false) {
    try {
      const [answer, mine] = await Promise.all([ask(query, options), Promise.race([loadMe(), new Promise<null>(done => setTimeout(done, 600, null))])]);
      if (signal?.aborted) return null;
      if (answer) {
        const rows = sort === 'best' ? forStudent(answer.items, mine, query) : answer.items;
        return {
          videos: rows.map(normalizeSupabaseVideo),
          next: answer.more ? offset + (typing ? TYPING_VIDEOS : PAGE) : null,
          good: answer.good || 0,
          suggestions: answer.suggestions || [],
          corrected: answer.corrected || undefined,
          isNew: true
        };
      }
    } catch (e) {
      console.warn('Search error:', e);
    }
    if (options.isNew || signal?.aborted) return null;
  }
  // The search from before, so the page never stays empty
  const [found, ideas] = await Promise.all([
    searchVideos(query, { sort: sort === 'views' ? 'best' : sort, offset }),
    typing ? fetchSearchSuggestions(query) : []
  ]);
  if (signal?.aborted || found.error) return null;
  return {
    videos: typing ? found.items.slice(0, TYPING_VIDEOS) : found.items,
    next: found.nextToken ? Number(found.nextToken) : null,
    good: found.items.length,
    suggestions: ideas.map(s => s.text),
    corrected: found.corrected,
    didYouMean: found.didYouMean,
    isNew: false
  };
};
