import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Clock, Eye, Play } from 'lucide-react';
import { SmartThumbnail } from './SmartThumbnail';
import { InlinePreviewPlayer } from './InlinePreviewPlayer';
import { CARD_FONT, FONT } from './PracticeScreen';
import { fetchHomeRow, HomeRowQuery, homeTurn, HOME_SUBJECTS, HOME_TOPICS, nextHomeTurn, VideoItem } from '../services/videoService';
import { formatViews, lessonTitle, subjectName, videoAge } from '../utils/videoTitle';

const ROW_SIZE = 12;
const PAGES = 8; // a row starts at another one of these pages each time the app is opened
const RECENT_KEY = 'raftaar_recent_watch';
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0aa673]';
const ICON_BUTTON = `w-11 h-11 shrink-0 flex items-center justify-center rounded-full active:scale-95 transition-transform ${FOCUS}`;

// Kept while the app is open, so closing a video shows the same Home at the same place
const rowCache = new Map<string, VideoItem[]>();
const railPositions = new Map<string, number>();
const layouts = new Map<string, Layout>();

/** For pull to refresh: the next Home shows other videos. */
export const clearHomeRows = () => {
  nextHomeTurn();
  rowCache.clear();
  railPositions.clear();
  layouts.clear();
};

type Watched = { id: string; subject?: string; video?: VideoItem };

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
    localStorage.setItem(RECENT_KEY, JSON.stringify([{ id: video.id, subject: video.subject, video: { ...video, description: '', tags: [], hashtags: [] } }, ...rest].slice(0, 20)));
  } catch {}
};

// Three pages further each time: what was just seen lower down does not come first the next time
const firstPage = () => homeTurn() * 3;

/** The last video that was left in the middle, with the seconds already seen. */
const unfinishedVideo = (): { video: VideoItem; seconds: number } | null => {
  for (const { id, video } of recentlyWatched()) {
    const seconds = Number(localStorage.getItem(`raftaar_progress_${id}`)) || 0;
    const length = video?.durationSeconds || 0;
    if (video && seconds >= 30 && seconds < length * 0.95) return { video, seconds };
  }
  return null;
};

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
  return mix(lists).filter(v => !watched.has(v.id));
};

// How a row looks
type Format = 'grid' | 'list' | 'rail' | 'ranked';
const FORMATS: Format[] = ['grid', 'list', 'rail', 'grid', 'list'];
const CARDS: Record<Format, number> = { grid: 4, list: 3, rail: 10, ranked: 10 };

interface RowSpec {
  id: string;
  title: string;
  load: () => Promise<VideoItem[]>;
  format: Format;
  seeAll?: string; // the tab with more of these
}

const queryRow = (title: string, query: HomeRowQuery, format: Format, seeAll?: string): RowSpec => ({
  id: JSON.stringify([title, query]),
  title,
  load: () => fetchHomeRow(query),
  format,
  seeAll
});

const REVISION = { title: 'Exam se pehle revision', match: 'revision' };
const ONE_SHOT = { title: 'One Shot', match: 'one shot' };
const OBJECTIVE = { title: 'Objective sawaal', match: 'objective' };
const LATEST = { title: 'Naye video', order: 'latest' as const };
const bySubject = (subject: string) => ({ title: subjectName(subject), subject });

/** The rows between the big videos. They start again with further videos when the list ends.
 *  `pages`: how many pages take turns; 1 where a tab has too few videos for that. */
const rowAt = (category: string, index: number, { order, formats }: Layout): RowSpec => {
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

  const position = order.filter(i => i < list.length)[index % list.length];
  const { title, pages = PAGES, ...query } = list[position];
  const round = Math.floor(index / list.length);
  const page = round < pages ? (firstPage() + round) % pages : round;
  const seeAll = category !== 'All' ? undefined : query.subject ? title : query.match === ONE_SHOT.match ? 'One Shot' : undefined;
  return queryRow(
    round ? `${title}, aur video` : title,
    { order: 'views', ...query, offset: page * ROW_SIZE, limit: ROW_SIZE },
    formats[index % formats.length],
    seeAll
  );
};

const shuffled = <T,>(list: T[]): T[] => {
  const result = [...list];
  for (let i = result.length - 1; i > 0; i--) {
    const other = Math.floor(Math.random() * (i + 1));
    [result[i], result[other]] = [result[other], result[i]];
  }
  return result;
};

/** Everything that is different each time the app is opened. */
interface Layout {
  order: number[]; // of the rows
  formats: Format[]; // never the same twice in a row
  blocks: string[][]; // where the big videos (V) stand between the rows (R)
  mostWatchedAt: number;
  recommendedAt: number;
  slides: number[];
  unfinished: ReturnType<typeof unfinishedVideo>; // chosen once, so Home does not move after a video is closed
  placeOf: Map<string, string>; // video -> the row that shows it, so none comes twice
}

const newLayout = (): Layout => {
  const formats: Format[] = [];
  while (formats.length < 60) {
    shuffled(FORMATS).forEach(format => { if (format !== formats[formats.length - 1]) formats.push(format); });
  }
  if (formats[0] === formats[formats.length - 1]) formats.pop();
  const [mostWatchedAt, recommendedAt] = shuffled([0, 1, 2]);
  return {
    order: shuffled(Array.from({ length: 10 }, (_, i) => i)),
    formats,
    blocks: Array.from({ length: 12 }, () => shuffled(['V', 'V', 'R', 'R', 'R'])),
    mostWatchedAt,
    recommendedAt,
    slides: shuffled([0, 1, 2]),
    unfinished: unfinishedVideo(),
    placeOf: new Map()
  };
};

const layoutOf = (category: string): Layout => {
  const layout = layouts.get(category) || newLayout();
  layouts.set(category, layout);
  return layout;
};

// Small pictures: the rows load many of them at once
const RailThumbnail = ({ video }: { video: VideoItem }) => (
  <span className="relative block">
    <img
      src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
      alt=""
      loading="lazy"
      draggable={false}
      className="w-full aspect-video object-cover rounded-xl bg-[#e3ebe8] dark:bg-[#141d2b]"
    />
    {video.duration && (
      <span className="absolute right-1.5 bottom-1.5 px-1.5 py-[3px] rounded-[5px] bg-black/75 text-white text-[11px] leading-none font-medium tabular-nums">{video.duration}</span>
    )}
  </span>
);

const PANEL = 'rounded-2xl border bg-white border-[#dbe5e1] dark:bg-[#0c1420] dark:border-[#1c2736]';
const MUTED = 'text-[#4b5a63] dark:text-[#98a5b5]';
const BONE = 'rounded-xl bg-[#e3ebe8] dark:bg-[#141d2b]';

const RowSkeleton = ({ format }: { format: Format }) => (
  <>
    {Array.from({ length: Math.min(4, CARDS[format]) }).map((_, i) => (
      <div
        key={i}
        className={`animate-pulse ${{
          grid: 'h-[196px] rounded-2xl', list: 'h-[90px] rounded-2xl', rail: 'w-[158px] h-[145px] shrink-0', ranked: 'w-[206px] h-28 shrink-0'
        }[format]} ${BONE}`}
      />
    ))}
  </>
);

const videoFacts = (video: VideoItem) => [subjectName(video.subject), formatViews(video.viewCount), videoAge(video)].filter(Boolean).join(' • ');

interface RowCardProps {
  video: VideoItem;
  isSaved: boolean;
  onToggleSave: (id: string) => void;
  onSelect: (video: VideoItem) => void;
}

/** Picture above, title and Save below; two next to each other. */
const GridCard: React.FC<RowCardProps> = ({ video, isSaved, onToggleSave, onSelect }) => (
  <article className={`relative overflow-hidden ${PANEL}`}>
    <button type="button" onClick={() => onSelect(video)} className={`block w-full h-full text-left rounded-2xl ${FOCUS}`}>
      <RailThumbnail video={video} />
      <span className="block px-2.5 pt-2 pb-2.5">
        <span className="block pr-7 h-9 line-clamp-2 text-[13px] leading-[18px] font-semibold">{lessonTitle(video)}</span>
        <span className={`mt-1.5 flex items-center gap-1.5 text-[11px] leading-4 ${MUTED}`}><Eye size={13} /> {formatViews(video.viewCount)}</span>
        <span className={`flex items-center gap-1.5 text-[11px] leading-4 ${MUTED}`}><Clock size={13} /> {videoAge(video)}</span>
      </span>
    </button>
    <button
      type="button"
      onClick={() => onToggleSave(video.id)}
      aria-label="Save"
      aria-pressed={isSaved}
      className={`absolute right-0 bottom-9 w-10 h-11 flex items-center justify-center rounded-full ${FOCUS}`}
    >
      <Bookmark size={19} fill={isSaved ? 'currentColor' : 'none'} />
    </button>
  </article>
);

const PlayCircle = () => (
  <span className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-[#e8f3ef] text-[#04734f] dark:bg-[#172130] dark:text-white">
    <Play size={16} fill="currentColor" className="ml-0.5" />
  </span>
);

/** Picture on the left, title in the middle, play on the right. */
const ListCard: React.FC<Pick<RowCardProps, 'video' | 'onSelect'>> = ({ video, onSelect }) => (
  <button type="button" onClick={() => onSelect(video)} className={`w-full p-1.5 pr-2 flex items-center gap-2.5 text-left active:scale-[0.985] transition-transform ${PANEL} ${FOCUS}`}>
    <span className="w-[116px] shrink-0"><RailThumbnail video={video} /></span>
    <span className="flex-1 min-w-0">
      <span className="line-clamp-2 text-[13px] leading-[18px] font-semibold">{lessonTitle(video)}</span>
      <span className={`mt-1 block text-[11px] leading-4 ${MUTED}`}>
        <span className="block truncate">{subjectName(video.subject)} • {formatViews(video.viewCount)}</span>
        {videoAge(video)}
      </span>
    </span>
    <PlayCircle />
  </button>
);

const RowTitle: React.FC<{ title: string; onSeeAll?: () => void }> = ({ title, onSeeAll }) => (
  <div className="h-11 px-4 flex items-center gap-2.5">
    <span className="w-1 h-[18px] shrink-0 rounded-full bg-[#0aa673] dark:bg-[#14e39a]" />
    <h2 className="flex-1 min-w-0 truncate text-lg leading-[26px] font-bold tracking-tight" style={FONT}>{title}</h2>
    {onSeeAll && (
      <button type="button" onClick={onSeeAll} aria-label={`${title}, sab dekhein`} className={`h-11 shrink-0 flex items-center gap-1 text-[13px] font-semibold text-[#04734f] dark:text-[#14e39a] rounded ${FOCUS}`}>
        See All <ArrowRight size={15} />
      </button>
    )}
  </div>
);

const VideoRow: React.FC<{
  row: RowSpec;
  placeOf: Map<string, string>;
  scrollRoot: React.RefObject<HTMLDivElement | null>;
  savedIds: Set<string>;
  onToggleSave: (id: string) => void;
  onSelect: (video: VideoItem) => void;
  onCategory: (category: string) => void;
}> = ({ row, placeOf, scrollRoot, savedIds, onToggleSave, onSelect, onCategory }) => {
  const [videos, setVideos] = useState<VideoItem[] | null>(() => rowCache.get(row.id) || null);
  const sectionRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const { format } = row;

  // Load a little before the row is reached
  useEffect(() => {
    if (videos || !sectionRef.current) return;
    let isMounted = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      observer.disconnect();
      row.load().then(
        items => {
          // The ranking stays true; every other row leaves out what is already on the page
          const free = format === 'ranked' ? items : items.filter(v => (placeOf.get(v.id) || row.id) === row.id);
          const shown = free.slice(0, CARDS[format]);
          shown.forEach(v => placeOf.set(v.id, row.id));
          if (shown.length > 0) rowCache.set(row.id, shown);
          if (isMounted) setVideos(shown);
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

  const title = <RowTitle title={row.title} onSeeAll={row.seeAll ? () => onCategory(row.seeAll!) : undefined} />;

  if (format === 'grid' || format === 'list') {
    return (
      <section ref={sectionRef}>
        {title}
        <div className={`px-4 grid ${format === 'grid' ? 'grid-cols-2 sm:grid-cols-4 gap-3' : 'grid-cols-1 sm:grid-cols-3 gap-2.5'}`}>
          {!videos ? <RowSkeleton format={format} /> : videos.map(video => format === 'grid'
            ? <GridCard key={video.id} video={video} isSaved={savedIds.has(video.id)} onToggleSave={onToggleSave} onSelect={onSelect} />
            : <ListCard key={video.id} video={video} onSelect={onSelect} />)}
        </div>
      </section>
    );
  }

  return (
    <section ref={sectionRef}>
      {title}
      <div
        ref={railRef}
        onScroll={e => railPositions.set(row.id, e.currentTarget.scrollLeft)}
        className="flex gap-3 px-4 pt-0.5 overflow-x-auto overscroll-x-contain hide-scrollbar snap-x snap-proximity scroll-pl-4"
      >
        {!videos ? <RowSkeleton format={format} /> : videos.map((video, i) => format === 'ranked' ? (
          <button
            type="button"
            key={video.id}
            onClick={() => onSelect(video)}
            aria-label={`Number ${i + 1}, ${lessonTitle(video)}`}
            className={`relative shrink-0 snap-start h-28 rounded-xl active:scale-[0.97] transition-transform ${FOCUS} ${i < 9 ? 'w-[206px]' : 'w-[262px]'}`}
          >
            <svg className="absolute left-0 top-0 h-full w-[120px] overflow-visible fill-[#f6faf8] dark:fill-[#03080c] stroke-[#0aa673] dark:stroke-[#14e39a]" viewBox="0 0 120 112" aria-hidden="true">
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
            <span className={`block text-xs leading-[17px] ${MUTED}`}>{formatViews(video.viewCount)}<br />{videoAge(video)}</span>
          </button>
        ))}
      </div>
    </section>
  );
};

/** The video that was left in the middle. */
const ContinueWatching: React.FC<{ unfinished: Layout['unfinished']; onSelect: (video: VideoItem) => void }> = ({ unfinished, onSelect }) => {
  if (!unfinished) return null;
  const { video, seconds } = unfinished;
  const percent = Math.round((seconds / video.durationSeconds!) * 100);
  const left = Math.max(1, Math.round((video.durationSeconds! - seconds) / 60));
  return (
    <section>
      <RowTitle title="Continue Watching" />
      <div className="px-4">
        <button type="button" onClick={() => onSelect(video)} className={`w-full p-2 pr-3 flex items-center gap-3 text-left ${PANEL} ${FOCUS}`}>
          <span className="relative w-[148px] shrink-0 overflow-hidden rounded-xl">
            <RailThumbnail video={video} />
            <span className="absolute inset-x-0 bottom-0 h-1 bg-white/30"><span className="block h-full bg-[#14e39a]" style={{ width: `${percent}%` }} /></span>
          </span>
          <span className="flex-1 min-w-0">
            <span className="line-clamp-2 text-sm leading-5 font-semibold">{lessonTitle(video)}</span>
            <span className={`mt-1 block text-xs leading-[18px] ${MUTED}`}>
              {subjectName(video.subject)}<br />{left < 60 ? `${left} min` : `${Math.floor(left / 60)}h ${left % 60}m`} baaki
            </span>
          </span>
          <PlayCircle />
        </button>
      </div>
    </section>
  );
};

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
          <span className="block text-xs leading-[18px] text-[#4b5a63] dark:text-[#98a5b5]">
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
const FADE = { maskImage: 'linear-gradient(to right, transparent, #000 32%)', WebkitMaskImage: 'linear-gradient(to right, transparent, #000 32%)' };

/** Three wide pictures: one of the most watched one shots, the Physics tab and the library. */
const Banner: React.FC<{ slides: number[]; onSelect: (video: VideoItem) => void; onCategory: (category: string) => void }> = ({ slides, onSelect, onCategory }) => {
  const [choices, setChoices] = useState<VideoItem[]>(() => rowCache.get(HERO_ID) || []);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (choices.length > 0) return;
    let isMounted = true;
    fetchHomeRow({ match: 'one shot', order: 'views', limit: ROW_SIZE }).then(
      items => {
        if (items.length > 0) rowCache.set(HERO_ID, items);
        if (isMounted) setChoices(items);
      },
      () => {} // the two other pictures stay
    );
    return () => { isMounted = false; };
  }, []);

  const video = choices[homeTurn() % (choices.length || 1)];
  const all = [
    video
      ? { label: `Class 12 ${subjectName(video.subject)}`, title: lessonTitle(video), text: [formatViews(video.viewCount), videoAge(video)].filter(Boolean).join(' • '), image: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`, open: () => onSelect(video) }
      : null,
    { label: 'Class 12', title: 'Physics', text: 'Poora syllabus ek jagah', image: '/assets/home-physics.webp', open: () => onCategory('Physics') },
    { label: 'Learnix', title: 'Video Library', text: 'Learn. Practice. Excel.', image: '/assets/home-library.webp', open: undefined }
  ];
  const shown = slides.map(i => all[i]).filter(slide => slide !== null);

  return (
    <section className="relative mx-4 h-[176px] sm:h-60 rounded-[20px] overflow-hidden border border-[#143d31] bg-[#03231a] text-white">
      <div
        onScroll={e => setActive(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="h-full flex overflow-x-auto overscroll-x-contain hide-scrollbar snap-x snap-mandatory"
      >
        {shown.map(slide => (
          <div key={slide.image} className="relative w-full h-full shrink-0 snap-start snap-always bg-gradient-to-r from-[#032a1e] to-[#04121a]">
            <img src={slide.image} alt="" draggable={false} className={`absolute right-0 top-0 h-full w-[62%] ${slide.open ? 'object-cover' : 'object-contain'}`} style={FADE} />
            {slide.open && <div className="absolute inset-0 bg-gradient-to-r from-[#032a1e] via-[#032a1e]/60 to-transparent" />}
            <div className="relative h-full w-[64%] pl-4 pt-4">
              <p className="text-xs leading-4 font-bold uppercase tracking-wide text-[#14e39a]">{slide.label}</p>
              <h2 className="mt-1 line-clamp-2 text-[22px] leading-[27px] font-bold tracking-tight" style={FONT}>{slide.title}</h2>
              <p className="mt-0.5 text-[13px] leading-[18px] text-[#cfe3dc]">{slide.text}</p>
              {slide.open && (
                <button type="button" onClick={slide.open} className="absolute left-4 bottom-3 h-11 px-4 flex items-center gap-2 rounded-full bg-white text-[#04110c] text-sm font-semibold active:scale-[0.97] transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
                  <Play size={15} fill="currentColor" /> Watch Now
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="absolute bottom-2.5 right-4 flex gap-1.5 pointer-events-none" aria-hidden="true">
        {shown.map((slide, i) => <span key={slide.image} className={`h-1.5 rounded-full transition-all ${i === active ? 'w-4 bg-[#14e39a]' : 'w-1.5 bg-white/60'}`} />)}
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
  onCategory: (category: string) => void;
  renderFullVideo: (video: VideoItem, index: number) => React.ReactNode;
}

const BIG = 'big';

/** Home: small cards in several forms with big videos in between, in another order each time the app is opened. */
export const HomeFeed: React.FC<HomeFeedProps> = ({ category, videos, scrollRoot, savedIds, onToggleSave, onSelect, onCategory, renderFullVideo }) => {
  const isAll = category === 'All';
  const subject = HOME_SUBJECTS.find(s => s === category.toLowerCase());
  const lastWatched = useRef(recentlyWatched()[0]?.id || '').current;
  const layout = layoutOf(category);
  const { placeOf } = layout;

  const row = (spec: RowSpec) => (
    <VideoRow key={spec.id} row={spec} placeOf={placeOf} scrollRoot={scrollRoot} savedIds={savedIds} onToggleSave={onToggleSave} onSelect={onSelect} onCategory={onCategory} />
  );

  // A big video that a row already shows is left out
  const big = videos.filter(video => {
    if (!placeOf.has(video.id)) placeOf.set(video.id, BIG);
    return placeOf.get(video.id) === BIG;
  });
  const isWide = window.innerWidth >= 640;

  const parts: React.ReactNode[] = [];
  let rows = 0;
  const addRow = () => { parts.push(row(rowAt(category, rows, layout))); rows += 1; };
  const addSpecial = (place: number) => {
    if (place === layout.mostWatchedAt) {
      parts.push(row(queryRow('Most Watched', { subject, match: HOME_TOPICS[category], order: 'views', limit: 10 }, 'ranked')));
    }
    if (isAll && place === layout.recommendedAt) {
      parts.push(row({ id: `recommended:${lastWatched}`, title: 'Recommended for You', load: loadRecommended, format: 'rail' }));
    }
  };

  for (let i = 0; i < big.length; i += 2) {
    const pair = big.slice(i, i + 2);
    const block = layout.blocks[(i / 2) % layout.blocks.length];
    addSpecial(i / 2);
    let next = 0;
    block.forEach(part => {
      if (part === 'R') { addRow(); return; }
      if (next >= pair.length) return;
      // Wide screens show the two next to each other
      const group = isWide ? pair : [pair[next]];
      parts.push(
        <div key={pair[next].id} className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:px-4">
          {group.map((video, k) => renderFullVideo(video, i + next + k))}
        </div>
      );
      next += group.length;
    });
  }

  return (
    <div className="space-y-5 pt-2 text-[#0b1512] dark:text-white" style={CARD_FONT}>
      {isAll && <Banner slides={layout.slides} onSelect={onSelect} onCategory={onCategory} />}
      {isAll && <ContinueWatching unfinished={layout.unfinished} onSelect={onSelect} />}
      {parts}
    </div>
  );
};
