import { supabase } from './supabase';
import { whenStudyChanges } from '../utils/student';
import { HOME_SUBJECTS, HOME_TOPICS, normalizeSupabaseVideo, VideoItem } from './videoService';

/** Home chosen for each student (supabase/home-feed.sql). Without that function the old Home is shown. */
export interface FeedVideo {
  video: VideoItem;
  kind: 'weak' | 'search' | 'chapter' | 'teacher' | 'new' | 'mix';
  group?: string;  // the chapter, the coaching or the words searched for
  reason?: string; // why it is here
}
export type FeedPart =
  | { look: 'big'; videos: VideoItem[] }
  | { look: 'list' | 'rail' | 'large'; title: string; note?: string; videos: VideoItem[] };

export interface Feed {
  parts: FeedPart[];
  ids: string[]; // everything loaded, so nothing comes twice while scrolling
  isNew: boolean; // nothing is known about this student yet
  isEnd: boolean;
  isWide?: boolean; // a tab that was shown to its end goes on with all subjects
  again?: number; // everything was shown: from this place in `ids` on nothing comes twice
}

const PAGE = 20;
const SLOW_MS = 6000;
const SLOW_MORE_MS = 20000; // the next page may take longer: there is something to see meanwhile
let isMissing = false;

const sent = new Set<string>();
let waiting: string[] = [];

// Kept while the app is open, so another tab and back shows the same Home
const feeds = new Map<string, Feed>();
let before: string[] = []; // of the Home before a refresh
export const keptFeed = (category: string) => feeds.get(category);
/** For a refresh: the videos of the old Home do not come again. `everything`: history cleared or signed out. */
export const forgetFeeds = (everything = false) => {
  if (everything) waiting = [];
  sendShown();
  sent.clear();
  before = everything ? [] : [...before, ...[...feeds.values()].flatMap(feed => feed.ids)].slice(-200);
  feeds.clear();
};
supabase.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') forgetFeeds(true); });
whenStudyChanges(() => forgetFeeds());

// ---------- What was really on the screen ----------
export const sendShown = () => {
  const ids = waiting;
  waiting = [];
  for (let i = 0; i < ids.length; i += PAGE) {
    supabase.rpc('mark_feed_shown', { p_ids: ids.slice(i, i + PAGE) }).then(
      ({ error }) => { if (error) console.warn('[feed] shown:', error.message); },
      () => {}
    );
  }
};

export const markShown = (id: string) => {
  if (sent.has(id)) return;
  sent.add(id);
  waiting.push(id);
  if (waiting.length >= PAGE) sendShown();
};

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.hidden) sendShown(); });
}

// ---------- One page as rows and big videos ----------
const TITLES: Record<FeedVideo['kind'], (group?: string) => string> = {
  weak: () => 'Practice Your Mistakes',
  search: () => 'Based on Your Search',
  chapter: group => `More on ${group}`,
  teacher: group => `More from ${group}`,
  new: () => 'New Teachers for You',
  mix: () => 'For You'
};
const reasonOf = ({ feed_kind, feed_group, feed_reason }: any): string | undefined => {
  switch (feed_kind) {
    case 'weak': return `You got ${/ (\d+) galat/.exec(feed_reason || '')?.[1] || 'some'} wrong in ${feed_group}`;
    case 'search': return `Because you searched "${feed_group}"`;
    case 'chapter': return 'Because you are studying this chapter';
    case 'teacher': return `Because you watch ${feed_group}`;
    case 'new': return 'You have not watched them yet';
  }
};
const ORDER: FeedVideo['kind'][] = ['weak', 'search', 'chapter', 'teacher', 'new'];
const SMALLEST_ROW = 3;
const LARGEST_ROW = 10;
const LONGEST_LIST = 4;
const MOST_BIG = 2; // big videos below each other
const SMALL_LOOKS = ['rail', 'list', 'rail', 'large'] as const;

/** Only rows that are full enough; what is left over goes under "For You". The order inside a row is that of the feed. */
export const toParts = (items: FeedVideo[]): FeedPart[] => {
  const groups = new Map<string, FeedVideo[]>();
  items.forEach(item => {
    const title = TITLES[item.kind](item.group);
    groups.set(title, [...(groups.get(title) || []), item]);
  });

  // The first big video: a weak chapter or the last search if there is one
  const first = ORDER.slice(0, 2).map(kind => items.find(item => item.kind === kind)).find(Boolean) || items[0];
  // At most two big videos follow each other; most videos are small cards
  const mixed = items.filter(item => item !== first && item.kind === 'mix');
  // What a row would not miss
  const spare = [...groups.values()].filter(list => list[0].kind !== 'mix').flatMap(list => list.filter(item => item !== first).slice(4));
  const big = [first, ...mixed, ...spare].slice(0, items.length >= 12 ? MOST_BIG + 1 : 1);
  const rest = (list: FeedVideo[]) => list.filter(item => !big.includes(item));

  const rows: { title: string; items: FeedVideo[] }[] = [];
  ORDER.forEach(kind => groups.forEach((list, title) => {
    if (list[0].kind === kind && rest(list).length >= SMALLEST_ROW) rows.push({ title, items: rest(list).slice(0, LARGEST_ROW) });
  }));
  const others = rest(items).filter(item => !rows.some(row => row.items.includes(item)));
  // A new student has only these: rows of about eight
  const rowCount = Math.max(1, Math.round(others.length / 8));
  for (let i = 0; i < rowCount; i++) {
    const part = others.slice(Math.round((i * others.length) / rowCount), Math.round(((i + 1) * others.length) / rowCount));
    if (part.length) rows.push({ title: ['For You', 'You May Also Like', 'Something Different'][i % 3], items: part });
  }

  const parts: FeedPart[] = [];
  let next = Math.random() < 0.5 ? 1 : MOST_BIG;
  const addBig = () => {
    const group = big.splice(0, next);
    next = next === 1 ? MOST_BIG : 1;
    if (group.length) parts.push({ look: 'big', videos: group.map(item => item.video) });
  };
  // Small cards first, big videos from the second row on. Long rows move sideways, short ones may stand below each other.
  const turn = Math.floor(Math.random() * SMALL_LOOKS.length);
  rows.forEach(({ title, items: list }, i) => {
    const reason = list.every(item => item.reason === list[0].reason) ? list[0].reason : undefined;
    const look = SMALL_LOOKS[(turn + i) % SMALL_LOOKS.length];
    parts.push({ look: look === 'list' && list.length > LONGEST_LIST ? 'rail' : look, title, note: reason, videos: list.map(item => item.video) });
    if (i > 0 || rows.length === 1) addBig();
  });
  return parts;
};

// ---------- Loading ----------
/** The first page, or the next one of a Home that is open. Gives null when the old Home has to be shown. */
export const loadFeed = async (category: string, feed?: Feed): Promise<Feed | null> => {
  if (isMissing) return null;
  const ids = feed?.ids || [];
  const isOther = category !== 'All' && !feed?.isWide;
  const skip = feed ? ids.slice(feed.again || 0) : before;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), feed ? SLOW_MORE_MS : SLOW_MS);
  try {
    const { data, error } = await supabase
      .rpc('get_home_feed', {
        p_limit: PAGE,
        p_skip: skip,
        p_subject: (isOther && HOME_SUBJECTS.find(name => name === category.toLowerCase())) || null,
        p_match: (isOther && HOME_TOPICS[category]) || null
      })
      .abortSignal(stop.signal);
    if (error || !Array.isArray(data?.items)) {
      isMissing = error?.code === 'PGRST202' || error?.code === '42883';
      if (!isMissing) console.warn('[feed]', error?.message);
      return null;
    }
    const known = new Set(feed ? skip : []);
    const items: FeedVideo[] = data.items
      .map((row: any) => ({ video: normalizeSupabaseVideo(row), kind: row.feed_kind in TITLES ? row.feed_kind : 'mix', group: row.feed_group, reason: reasonOf(row) }))
      .filter((item: FeedVideo) => item.video.id && !known.has(item.video.id));
    if (!feed && !items.length) return null;
    const isShort = items.length < PAGE;
    const next: Feed = {
      parts: [...(feed?.parts || []), ...(items.length ? toParts(items) : [])],
      ids: [...ids, ...items.map(item => item.video.id)],
      isNew: feed ? feed.isNew : Boolean(data.new_student),
      isWide: feed?.isWide || (isShort && isOther),
      again: isShort && !isOther ? Math.max(0, ids.length + items.length - PAGE) : feed?.again,
      isEnd: Boolean(feed) && !isOther && !items.length && feed!.again !== undefined
    };
    return next;
  } catch (e) {
    console.warn('[feed]', e);
    return null;
  } finally {
    clearTimeout(timer);
  }
};
export const keepFeed = (category: string, feed: Feed) => { feeds.set(category, feed); };

// ---------- "Which class are you in?" ----------
const ASKED_KEY = 'raftaar_class_asked';
export const isClassAsked = () => {
  try { return localStorage.getItem(ASKED_KEY) === '1'; } catch { return true; }
};
/** null = skipped. It is asked only once. */
export const answerClass = async (level: string | null): Promise<boolean> => {
  try { localStorage.setItem(ASKED_KEY, '1'); } catch {}
  if (!level) return false;
  const { error } = await supabase.rpc('set_my_class', { p_class: level });
  if (error) console.warn('[feed] class:', error.message);
  return !error;
};
