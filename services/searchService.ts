import { supabase } from './supabase';
import { fetchSearchSuggestions, normalizeSupabaseVideo, searchVideos, SearchSort, VideoItem } from './videoService';
import { whenStudyChanges } from '../utils/student';
import { Me, mixOwn, orderIdeas, orderVideos } from '../utils/studentOrder';

/**
 * The search page. While typing only words are asked for (supabase/search-suggest.sql), the videos and the corrected spelling
 * after a search (supabase/new-search.sql). These answers are the same for every student, so raftaar-sync (api/search.js) keeps it for some minutes.
 * What belongs to one student (class, language, last searches, favourite subjects and teachers) comes separately and is mixed in here, on the phone.
 */
export interface FoundVideos {
  videos: VideoItem[];
  next: number | null;    // where the next page starts
  good: number;           // videos that have all the words
  corrected?: string;     // the spelling that was searched instead
  didYouMean?: string;
  isNew: boolean;         // answered by search_app(), later pages must come from there too
}
interface FindOptions {
  sort?: SearchSort;
  offset?: number;
  exact?: boolean;   // do not correct the spelling
  isNew?: boolean;   // of the first page
  signal?: AbortSignal;
}

const SAVED_ANSWERS_URL = 'https://raftaar-sync.vercel.app/api/search';
const PAGE = 24;
const KEEP_MS = 5 * 60 * 1000;
const KEEP_ANSWERS = 80;
const SERVER_WAIT_MS = 2500;

const tidy = (text: string) => text.replace(/\s+/g, ' ').trimStart().toLowerCase().slice(0, 120);
const isMissing = (error: { code?: string }) => error.code === 'PGRST202' || error.code === '42883';

// ---------- The student ----------
let me: Promise<Me | null> | null = null;
let meAt = 0;
let meNow: Me | null = null; // when it is there, so typing never waits for it
let justSearched: string[] = [];
supabase.auth.onAuthStateChange(event => {
  if (event === 'SIGNED_OUT') forgetSearches();
});

export const forgetSearches = () => {
  me = null;
  meNow = null;
  justSearched = [];
  seenIdeas.clear();
};

whenStudyChanges(() => forgetSearches());

/** Asked when the search page opens, so it is ready; again after some minutes, because the student has watched more. */
export const loadMe = () => {
  if (me && Date.now() - meAt < KEEP_MS) return me;
  meAt = Date.now();
  const asked: Promise<Me | null> = (async () => {
    try {
      const { data, error } = await supabase.rpc('search_me');
      if (!error && data) {
        if (me === asked) meNow = data as Me; // not when the student has signed out meanwhile
        return data as Me;
      }
    } catch {}
    if (me === asked) me = null;
    return null;
  })();
  me = asked;
  return asked;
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

// ---------- Searching ----------
let isAppSearchMissing = false; // until new-search.sql is applied
let isServerMissing = false;    // until api/search.js is there
const answers = new Map<string, { at: number; answer: any }>();
const keep = (key: string, answer: any) => {
  answers.delete(key);
  answers.set(key, { at: Date.now(), answer });
  if (answers.size > KEEP_ANSWERS) answers.delete(answers.keys().next().value!);
};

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

const ask = async (query: string, { sort = 'best', offset = 0, exact = false, signal }: FindOptions) => {
  const params: Record<string, string> = { q: query };
  if (sort !== 'best') params.s = sort;
  if (offset) params.o = String(offset);
  if (exact) params.exact = '1';
  const key = JSON.stringify(params);
  const kept = answers.get(key);
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.answer;

  let answer = await fromServer(params, signal);
  if (signal?.aborted) return null;
  if (!answer) {
    let request = supabase.rpc('search_app', { p_query: query, p_sort: sort, p_limit: PAGE, p_offset: offset, p_typing: false, p_exact: exact });
    if (signal) request = request.abortSignal(signal);
    const { data, error } = await request;
    if (error && isMissing(error)) isAppSearchMissing = true;
    if (error || !data) return null;
    answer = data;
  }
  keep(key, answer);
  return answer;
};

// ---------- What this student likes ----------
const OWN_WAIT_MS = 600; // the results do not wait longer for it
let isOwnMissing = false; // until search-for-you.sql is applied
const ownVideos = async (query: string, exact: boolean): Promise<any[]> => {
  const likes = (await loadMe())?.likes;
  if (isOwnMissing || !likes || !(likes.subjects.length || likes.teachers.length || likes.coachings.length)) return [];
  try {
    const { data, error } = await supabase.rpc('search_for_me', { p_query: query, p_exact: exact });
    if (error && isMissing(error)) isOwnMissing = true;
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
};

// ---------- While typing ----------
export interface Ideas { list: string[]; corrected?: string }
let isSuggestMissing = false;   // until search-suggest.sql is applied
const seenIdeas = new Set<string>(); // every suggestion of this session, so the next letter shows something at once

/** Suggestions that are already on the phone and go on from these letters. */
export const ideasOnPhone = (text: string): string[] => {
  const start = tidy(text).trimEnd();
  return start ? [...seenIdeas].filter(idea => idea.toLowerCase().startsWith(start) && idea.length > start.length).slice(0, 10) : [];
};

/** Only words, never videos: that is what makes it quick. Null when there is no answer. */
export const fetchIdeas = async (text: string): Promise<Ideas | null> => {
  const query = tidy(text);
  if (!query) return null;
  const params = { q: query, typing: '1' };
  const key = JSON.stringify(params);
  const kept = answers.get(key);
  let answer = kept && Date.now() - kept.at < KEEP_MS ? kept.answer : await fromServer(params);
  try {
    if (!answer && !isSuggestMissing) {
      const { data, error } = await supabase.rpc('search_suggest', { p_query: query });
      if (error && isMissing(error)) isSuggestMissing = true;
      answer = data;
    }
    if (!answer && isSuggestMissing && !isAppSearchMissing) {
      const { data, error } = await supabase.rpc('search_app', { p_query: query, p_sort: 'best', p_limit: 1, p_offset: 0, p_typing: true, p_exact: false });
      if (error && isMissing(error)) isAppSearchMissing = true;
      answer = data;
    }
    if (!answer) return isAppSearchMissing ? { list: (await fetchSearchSuggestions(query)).map(s => s.text) } : null;
  } catch {
    return null;
  }
  keep(key, answer);
  const list = orderIdeas(answer.suggestions || [], meNow, query);
  list.forEach(idea => seenIdeas.add(idea));
  return { list, corrected: answer.corrected || undefined };
};

/** Videos of one channel for the same search. The name of the channel is a search word like any other. */
export const channelVideos = async (text: string, channel: { id: string; title: string }, sort: SearchSort): Promise<VideoItem[]> => {
  if (isAppSearchMissing) return [];
  const query = tidy(`${text.trim()} ${channel.title}`).trimEnd();
  const answer = await ask(query, { sort, exact: true }).catch(() => null);
  return (answer?.items || []).filter((row: any) => row.channel_id === channel.id).map(normalizeSupabaseVideo);
};

/** Null: no answer (no internet, or a newer search has cancelled this one). */
export const findVideos = async (text: string, options: FindOptions = {}): Promise<FoundVideos | null> => {
  const query = tidy(text).trimEnd();
  if (!query) return null;
  const { sort = 'best', offset = 0, signal } = options;
  if (!isAppSearchMissing && options.isNew !== false) {
    try {
      const within = <T,>(asked: Promise<T>, otherwise: T) => Promise.race([asked, new Promise<T>(done => setTimeout(done, OWN_WAIT_MS, otherwise))]);
      const [answer, mine, own] = await Promise.all([ask(query, options), within(loadMe(), null), within(sort === 'best' && !offset ? ownVideos(query, Boolean(options.exact)) : Promise.resolve([]), [])]);
      if (signal?.aborted) return null;
      if (answer) {
        const rows = sort === 'best' ? mixOwn(orderVideos<any>(answer.items, mine, query), own) : answer.items;
        return {
          videos: rows.map(normalizeSupabaseVideo),
          next: answer.more ? offset + PAGE : null,
          good: answer.good || 0,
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
  const found = await searchVideos(query, { sort: sort === 'views' ? 'best' : sort, offset });
  if (signal?.aborted || found.error) return null;
  return {
    videos: found.items,
    next: found.nextToken ? Number(found.nextToken) : null,
    good: found.items.length,
    corrected: found.corrected,
    didYouMean: found.didYouMean,
    isNew: false
  };
};
