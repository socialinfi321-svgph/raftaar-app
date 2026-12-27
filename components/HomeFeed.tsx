import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bookmark, ChevronRight, Play } from 'lucide-react';
import { SmartThumbnail } from './SmartThumbnail';
import { InlinePreviewPlayer } from './InlinePreviewPlayer';
import { CARD_FONT, FONT } from './PracticeScreen';
import { fetchHomeRow, HomeRowQuery, homeTurn, HOME_SUBJECTS, HOME_TOPICS, nextHomeTurn, VideoItem } from '../services/videoService';
import { formatViews, lessonTitle, subjectName, videoAge } from '../utils/videoTitle';

const ROW_SIZE = 12;
const PAGES = 8; // a row starts at another one of these pages each time the app is opened
const RECENT_KEY = 'raftaar_recent_watch';
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2f6fde]';
const ICON_BUTTON = `w-11 h-11 shrink-0 flex items-center justify-center rounded-full active:scale-95 transition-transform ${FOCUS}`;

// Kept while the app is open, so closing a video shows the same Home at the same place
const rowCache = new Map<string, VideoItem[]>();
const railPositions = new Map<string, number>();

/** For pull to refresh: the next Home shows other videos. */
export const clearHomeRows = () => {
  nextHomeTurn();
  rowCache.clear();
  railPositions.clear();
};

type Watched = { id: string; subject?: string };

const recentlyWatched = (): Watched[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

/** Remembers on this phone what was watched, for "Recommended for You". */
export const rememberWatched = (video: VideoItem) => {
  try {
    const rest = recentlyWatched().filter(w => w.id !== video.id);
    localStorage.setItem(RECENT_KEY, JSON.stringify([{ id: video.id, subject: video.subject }, ...rest].slice(0, 20)));
  } catch {}
};

// Three pages further each time: what was just seen lower down does not come first the next time
const firstPage = () => homeTurn() * 3;

/** One from each list in turn, without repeats. */
const mix = (lists: VideoItem[][]): VideoItem[] => {
  const result = new Map<string, VideoItem>();
  const longest = Math.max(0, ...lists.map(l => l.length));
  for (let i = 0; i < longest; i++) {
    lists.forEach(list => { if (list[i]) result.set(list[i].id, list[i]); });
  }
  return [...result.values()];
};

/** The subjects watched most lately; popular videos of every subject for a new student. */
const loadRecommended = async (): Promise<VideoItem[]> => {
  const recent = recentlyWatched();
  const counts = new Map<string, number>();
  recent.forEach(w => {
    if (w.subject && HOME_SUBJECTS.includes(w.subject)) counts.set(w.subject, (counts.get(w.subject) || 0) + 1);
  });
  const favourites = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([subject]) => subject);

  // Not the page that the subject rows show now
  const offset = ((firstPage() + PAGES / 2) % PAGES) * ROW_SIZE;
  const lists = favourites.length > 0
    ? await Promise.all(favourites.flatMap(subject => [
        fetchHomeRow({ subject, order: 'views', offset, limit: ROW_SIZE }),
        fetchHomeRow({ subject, order: 'latest', offset, limit: ROW_SIZE })
      ]))
    : await Promise.all(HOME_SUBJECTS.map(subject => fetchHomeRow({ subject, order: 'views', offset, limit: 3 })));

  const watched = new Set(recent.map(w => w.id));
  return mix(lists).filter(v => !watched.has(v.id)).slice(0, ROW_SIZE);
};

interface RowSpec {
  id: string;
  title: string;
  load: () => Promise<VideoItem[]>;
  ranked?: boolean;
}

const queryRow = (title: string, query: HomeRowQuery, ranked = false): RowSpec => ({
  id: JSON.stringify([title, query]),
  title,
  load: () => fetchHomeRow(query),
  ranked
});

const REVISION = { title: 'Exam se pehle revision', match: 'revision' };
const ONE_SHOT = { title: 'One Shot', match: 'one shot' };
const OBJECTIVE = { title: 'Objective sawaal', match: 'objective' };
const LATEST = { title: 'Naye video', order: 'latest' as const };
const bySubject = (subject: string) => ({ title: subjectName(subject), subject });

/** The rows between the big videos. They start again with further videos when the list ends.
 *  `pages`: how many pages take turns; 1 where a tab has too few videos for that. */
const rowAt = (category: string, index: number): RowSpec => {
  const subject = HOME_SUBJECTS.find(s => s === category.toLowerCase());
  const topic = HOME_TOPICS[category];

  const list: { title: string; subject?: string; match?: string; order?: 'latest'; pages?: number }[] = subject
    ? [{ ...ONE_SHOT, pages: 1 }, { ...REVISION, pages: 2 }, { ...OBJECTIVE, pages: 4 }, LATEST].map(row => ({ ...row, subject }))
    : topic
    ? HOME_SUBJECTS.map(s => ({ ...bySubject(s), match: topic, pages: category === 'Questions' ? 4 : 1 }))
    : [
        bySubject('physics'), bySubject('maths'), REVISION, bySubject('chemistry'), bySubject('biology'),
        ONE_SHOT, bySubject('hindi'), bySubject('english'), LATEST, OBJECTIVE
      ];

  const { title, pages = PAGES, ...query } = list[index % list.length];
  const round = Math.floor(index / list.length);
  const page = round < pages ? (firstPage() + round) % pages : round;
  return queryRow(round ? `${title}, aur video` : title, { order: 'views', ...query, offset: page * ROW_SIZE, limit: ROW_SIZE });
};

// Small pictures: the rows load many of them at once
const RailThumbnail = ({ video }: { video: VideoItem }) => (
  <span className="relative block">
    <img
      src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
      alt=""
      loading="lazy"
      draggable={false}
      className="w-full aspect-video object-cover rounded-xl bg-[#e6eaf3] dark:bg-slate-800"
    />
    {video.duration && (
      <span className="absolute left-1.5 bottom-1.5 px-1.5 py-[3px] rounded-[5px] bg-black/75 text-white text-[11px] leading-none font-medium tabular-nums">{video.duration}</span>
    )}
  </span>
);

const RowSkeleton = ({ ranked }: { ranked?: boolean }) => (
  <>
    {Array.from({ length: 4 }).map((_, i) => (
      <div key={i} className={`shrink-0 animate-pulse ${ranked ? 'w-[206px] h-28 pl-14 pt-3' : 'w-[158px]'}`}>
        <div className="w-full aspect-video rounded-xl bg-[#e6eaf3] dark:bg-slate-800" />
        {!ranked && <div className="mt-2 mb-9 h-4 w-3/4 rounded bg-[#e6eaf3] dark:bg-slate-800" />}
      </div>
    ))}
  </>
);

const VideoRow: React.FC<{
  row: RowSpec;
  scrollRoot: React.RefObject<HTMLDivElement | null>;
  onSelect: (video: VideoItem) => void;
}> = ({ row, scrollRoot, onSelect }) => {
  const [videos, setVideos] = useState<VideoItem[] | null>(() => rowCache.get(row.id) || null);
  const sectionRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLDivElement>(null);

  // Load a little before the row is reached
  useEffect(() => {
    if (videos || !sectionRef.current) return;
    let isMounted = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      observer.disconnect();
      row.load().then(
        items => {
          if (items.length > 0) rowCache.set(row.id, items);
          if (isMounted) setVideos(items);
        },
        () => { if (isMounted) setVideos([]); }
      );
    }, { root: scrollRoot.current, rootMargin: '700px 0px' });
    observer.observe(sectionRef.current);
    return () => { isMounted = false; observer.disconnect(); };
  }, []);

  useLayoutEffect(() => {
    if (railRef.current) railRef.current.scrollLeft = railPositions.get(row.id) || 0;
  }, []);

  if (videos && videos.length === 0) return null;

  return (
    <section ref={sectionRef}>
      <div className="h-11 pl-4 pr-2 flex items-center">
        <h2 className="flex-1 min-w-0 truncate text-xl leading-[26px] font-bold tracking-tight" style={FONT}>{row.title}</h2>
        <button
          type="button"
          onClick={() => railRef.current?.scrollBy({ left: railRef.current.clientWidth * 0.85, behavior: 'smooth' })}
          aria-label={`${row.title}, aage ke video`}
          className={`${ICON_BUTTON} text-[#4f586b] dark:text-slate-400`}
        >
          <ChevronRight size={22} />
        </button>
      </div>
      <div
        ref={railRef}
        onScroll={e => railPositions.set(row.id, e.currentTarget.scrollLeft)}
        className="flex gap-3 px-4 pt-0.5 overflow-x-auto overscroll-x-contain hide-scrollbar snap-x snap-proximity scroll-pl-4"
      >
        {!videos ? <RowSkeleton ranked={row.ranked} /> : videos.map((video, i) => row.ranked ? (
          <button
            type="button"
            key={video.id}
            onClick={() => onSelect(video)}
            aria-label={`Number ${i + 1}, ${lessonTitle(video)}`}
            className={`relative shrink-0 snap-start h-28 rounded-xl active:scale-[0.97] transition-transform ${FOCUS} ${i < 9 ? 'w-[206px]' : 'w-[262px]'}`}
          >
            <svg className="absolute left-0 top-0 h-full w-[120px] overflow-visible fill-white dark:fill-slate-950 stroke-[#2f6fde] dark:stroke-[#6fa2ff]" viewBox="0 0 120 112" aria-hidden="true">
              <text x={i === 0 || i === 9 ? 6 : 0} y="104" fontSize="128" fontWeight="800" strokeWidth="8" strokeLinejoin="round" letterSpacing="-6" style={{ ...FONT, paintOrder: 'stroke' }}>{i + 1}</text>
            </svg>
            <span className="absolute right-0 top-3 w-[150px]"><RailThumbnail video={video} /></span>
          </button>
        ) : (
          <button
            type="button"
            key={video.id}
            onClick={() => onSelect(video)}
            className={`w-[158px] shrink-0 snap-start text-left rounded-xl active:scale-[0.97] transition-transform ${FOCUS}`}
          >
            <RailThumbnail video={video} />
            <span className="block mt-2 truncate text-[13px] leading-[18px] font-medium">{lessonTitle(video)}</span>
            <span className="block text-xs leading-[17px] text-[#4f586b] dark:text-slate-400">{formatViews(video.viewCount)}<br />{videoAge(video)}</span>
          </button>
        ))}
      </div>
    </section>
  );
};

const videoFacts = (video: VideoItem) => [subjectName(video.subject), formatViews(video.viewCount), videoAge(video)].filter(Boolean).join(' • ');

interface CardProps {
  video: VideoItem;
  isSaved: boolean;
  onToggleSave: (id: string) => void;
}

/** A video across the whole width. It plays without sound while it is in the middle of the screen. */
export const FullVideoCard: React.FC<CardProps & {
  isPreviewing: boolean;
  priority?: boolean;
  mediaRef: (element: HTMLDivElement | null) => void;
  onSelect: (video: VideoItem, seconds?: number) => void;
}> = ({ video, isSaved, onToggleSave, isPreviewing, priority, mediaRef, onSelect }) => {
  const title = lessonTitle(video);
  return (
    <article style={CARD_FONT}>
      <div
        ref={mediaRef}
        data-video-id={video.id}
        onClick={() => onSelect(video)}
        className="relative w-full aspect-video overflow-hidden bg-black cursor-pointer sm:rounded-2xl"
      >
        <SmartThumbnail videoId={video.id} title={title} duration={video.duration} priority={priority} flush />
        {isPreviewing && (
          <div className="absolute inset-0 z-30">
            <InlinePreviewPlayer
              videoId={video.id}
              title={title}
              thumbnailUrl={video.thumbnail}
              durationStr={video.duration}
              durationSeconds={video.durationSeconds}
              onSelect={seconds => onSelect(video, seconds)}
            />
          </div>
        )}
      </div>
      <div className="flex items-center gap-3 pl-4 pr-2 pt-2.5 sm:px-1">
        <button type="button" onClick={() => onSelect(video)} className={`flex-1 min-w-0 text-left rounded ${FOCUS}`}>
          <span className="line-clamp-2 text-[15px] leading-[21px] font-semibold">{title}</span>
          <span className="block text-xs leading-[18px] text-[#4f586b] dark:text-slate-400">
            {videoFacts(video)}
          </span>
        </button>
        <button type="button" onClick={() => onToggleSave(video.id)} aria-label="Save" aria-pressed={isSaved} className={ICON_BUTTON}>
          <Bookmark size={24} fill={isSaved ? 'currentColor' : 'none'} />
        </button>
      </div>
    </article>
  );
};

const HERO_ID = 'hero';

/** One of the most watched one shots, another one each time the app is opened. */
const Hero: React.FC<{ savedIds: Set<string>; onToggleSave: (id: string) => void; onSelect: (video: VideoItem) => void }> = ({ savedIds, onToggleSave, onSelect }) => {
  const [choices, setChoices] = useState<VideoItem[] | null>(() => rowCache.get(HERO_ID) || null);

  useEffect(() => {
    if (choices) return;
    let isMounted = true;
    fetchHomeRow({ match: 'one shot', order: 'views', limit: ROW_SIZE }).then(
      items => {
        if (items.length > 0) rowCache.set(HERO_ID, items);
        if (isMounted) setChoices(items);
      },
      () => { if (isMounted) setChoices([]); }
    );
    return () => { isMounted = false; };
  }, []);

  if (!choices) return <div className="mx-4 h-[338px] sm:h-60 rounded-[22px] bg-[#e6eaf3] dark:bg-slate-800 animate-pulse" />;
  if (choices.length === 0) return null;

  const video = choices[homeTurn() % choices.length];
  const isSaved = savedIds.has(video.id);
  const button = 'flex-1 h-[46px] rounded-[14px] flex items-center justify-center gap-1.5 text-sm font-semibold active:scale-[0.97] transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-white';

  return (
    <section className="mx-4 rounded-[22px] overflow-hidden bg-[#173a86] text-white sm:flex sm:items-center">
      <div onClick={() => onSelect(video)} className="cursor-pointer sm:w-1/2 sm:shrink-0">
        <SmartThumbnail videoId={video.id} title={lessonTitle(video)} duration={video.duration} priority flush />
      </div>
      <div className="flex-1 min-w-0 px-4 pt-3.5 pb-4 sm:px-6">
        <h2 className="line-clamp-2 text-[23px] leading-[29px] font-bold tracking-tight" style={FONT}>{lessonTitle(video)}</h2>
        <p className="mt-0.5 text-[13px] leading-[19px] text-[#d5e1ff]">{videoFacts(video)}</p>
        <div className="mt-3.5 flex gap-2.5">
          <button type="button" onClick={() => onSelect(video)} className={`${button} bg-white text-[#0b0d12]`}>
            <Play size={18} fill="currentColor" /> Dekhein
          </button>
          <button type="button" onClick={() => onToggleSave(video.id)} aria-pressed={isSaved} className={`${button} bg-white/[0.18]`}>
            <Bookmark size={18} fill={isSaved ? 'currentColor' : 'none'} /> {isSaved ? 'Saved' : 'Save'}
          </button>
        </div>
      </div>
    </section>
  );
};

interface HomeFeedProps {
  category: string;
  videos: VideoItem[]; // the big ones; more are added while scrolling
  scrollRoot: React.RefObject<HTMLDivElement | null>;
  savedIds: Set<string>;
  onToggleSave: (id: string) => void;
  onSelect: (video: VideoItem) => void;
  renderFullVideo: (video: VideoItem, index: number) => React.ReactNode;
}

/** Home: rows that move sideways, with two big videos after every two rows. */
export const HomeFeed: React.FC<HomeFeedProps> = ({ category, videos, scrollRoot, savedIds, onToggleSave, onSelect, renderFullVideo }) => {
  const isAll = category === 'All';
  const subject = HOME_SUBJECTS.find(s => s === category.toLowerCase());
  const lastWatched = useRef(recentlyWatched()[0]?.id || '').current;

  const topRows: RowSpec[] = [
    queryRow('Most Watched', { subject, match: HOME_TOPICS[category], order: 'views', limit: 10 }, true)
  ];
  if (isAll) topRows.push({ id: `recommended:${lastWatched}`, title: 'Recommended for You', load: loadRecommended });

  const row = (spec: RowSpec) => <VideoRow key={spec.id} row={spec} scrollRoot={scrollRoot} onSelect={onSelect} />;
  const pairs = Array.from({ length: Math.ceil(videos.length / 2) }, (_, i) => videos.slice(i * 2, i * 2 + 2));

  return (
    <div className="space-y-[22px] pt-4 text-[#0b0d12] dark:text-white" style={CARD_FONT}>
      {isAll && <Hero savedIds={savedIds} onToggleSave={onToggleSave} onSelect={onSelect} />}
      {topRows.map(row)}
      {pairs.map((pair, i) => (
        <React.Fragment key={pair[0].id}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:px-4">
            {pair.map((video, k) => renderFullVideo(video, i * 2 + k))}
          </div>
          {row(rowAt(category, i * 2))}
          {row(rowAt(category, i * 2 + 1))}
        </React.Fragment>
      ))}
    </div>
  );
};
