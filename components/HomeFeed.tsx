import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Play, X } from 'lucide-react';
import { SmartThumbnail } from './SmartThumbnail';
import { InlinePreviewPlayer } from './InlinePreviewPlayer';
import { CARD_FONT, FONT } from './PracticeScreen';
import { fetchHomeRow, HomeRowQuery, homeTurn, HOME_SUBJECTS, HOME_TOPICS, nextHomeTurn, VideoItem } from '../services/videoService';
import { answerClass, Feed, isClassAsked, markShown } from '../services/feedService';
import { closeContinue, continueOnPhone, fetchContinue, HistoryItem, recentlyWatched, startAt, watchedPart } from '../services/libraryService';
import { isDead, isGonePicture, markDead, useIsDead } from '../utils/deadVideos';
import { whenBack } from '../hooks/useOnlineStatus';
import { useFormClass } from '../utils/student';
import { cardTitle, channelName, formatViews, subjectName, videoAge } from '../utils/videoTitle';

const ROW_SIZE = 12;
const PAGES = 8; // a row starts at another one of these pages each time the app is opened
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1f8f6b]';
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
  return mix(lists).filter(v => !watched.has(v.id));
};

// How a row looks
type Format = 'list' | 'rail' | 'large'; // `large` is a rail with wider cards
const FORMATS: Format[] = ['rail', 'list', 'rail', 'large']; // take turns; most rows move sideways
const CARDS: Record<Format, number> = { list: 3, rail: 10, large: 10 };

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

const REVISION = { title: 'Revise Before the Exam', match: 'revision' };
const ONE_SHOT = { title: 'One Shot', match: 'one shot' };
const OBJECTIVE = { title: 'Objective Questions', match: 'objective' };
const LATEST = { title: 'New Videos', order: 'latest' as const };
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
    round ? `More ${title}` : title,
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
  formats: Format[];
  rowsBefore: number[]; // how many rows stand above each group of big videos
  runs: number[]; // how many big videos one group has, never more than two
  mostWatchedAt: number;
  recommendedAt: number;
  slides: number[];
  placeOf: Map<string, string>; // video -> the row that shows it, so none comes twice
}

const newLayout = (): Layout => {
  const start = Math.floor(Math.random() * FORMATS.length);
  const [mostWatchedAt, recommendedAt] = shuffled([0, 1, 2]);
  return {
    order: shuffled(Array.from({ length: 10 }, (_, i) => i)),
    formats: FORMATS.map((_, i) => FORMATS[(start + i) % FORMATS.length]),
    rowsBefore: [2, ...shuffled([2, 3, 2, 3])],
    runs: shuffled([1, 2, 1, 2]),
    mostWatchedAt,
    recommendedAt,
    slides: shuffled(BANNERS.map((_, i) => i)),
    placeOf: new Map()
  };
};

const layoutOf = (category: string): Layout => {
  const layout = layouts.get(category) || newLayout();
  layouts.set(category, layout);
  return layout;
};

// Small pictures: the rows load many of them at once
/** `part`: how much of it was watched, 0 to 1. */
const PICTURE_TRIES = 3;

const RailThumbnail = ({ video, part }: { video: VideoItem; part?: number }) => (
  <span className="relative block overflow-hidden rounded-xl">
    <img
      src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
      alt=""
      loading="lazy"
      draggable={false}
      onLoad={e => {
        e.currentTarget.style.opacity = '';
        if (isGonePicture(e.currentTarget)) markDead(video.id);
      }}
      onError={({ currentTarget: img }) => {
        img.style.opacity = '0'; // no broken picture; it is asked for again later
        const tries = Number(img.dataset.tries || 0) + 1;
        img.dataset.tries = String(tries);
        if (tries < PICTURE_TRIES) whenBack(() => { if (img.isConnected) img.src = img.src; });
      }}
      className="w-full aspect-video object-cover rounded-xl bg-[#e3ebe8] dark:bg-[#1c2631]"
    />
    {video.duration && (
      <span className="absolute right-1.5 bottom-1.5 px-1.5 py-[3px] rounded-[5px] bg-black/75 text-white text-[11px] leading-none font-medium tabular-nums">{video.duration}</span>
    )}
    {!!part && <span className="absolute inset-x-0 bottom-0 h-1 bg-white/40"><span className="block h-full bg-[#45c49a]" style={{ width: `${Math.round(part * 100)}%` }} /></span>}
  </span>
);

const PANEL = 'rounded-2xl border bg-white border-[#dbe5e1] dark:bg-[#161e28] dark:border-[#263140]';
const MUTED = 'text-[#4b5a63] dark:text-[#9fabb8]';
const BONE = 'rounded-xl bg-[#e3ebe8] dark:bg-[#1c2631]';

const MOST_WATCHED = 'Most Watched';

const RowSkeleton = ({ format }: { format: Format }) => (
  <>
    {Array.from({ length: Math.min(4, CARDS[format]) }).map((_, i) => (
      <div
        key={i}
        className={`animate-pulse ${{
          list: 'h-[79px]', rail: 'w-[158px] h-[134px] shrink-0', large: 'w-[264px] h-[196px] shrink-0'
        }[format]} ${BONE}`}
      />
    ))}
  </>
);

/**
 * The one line below a title: channel, subject, views and how old the video is. Small cards have no place for the channel.
 * What does not fit any more goes to a second line that is not shown, so the age is there whole or not at all.
 * `className` gives the height of the line.
 */
export const VideoLine: React.FC<{ video: VideoItem; isSmall?: boolean; className?: string }> = ({ video, isSmall, className = 'text-xs leading-[18px] h-[calc(18px*var(--tz,1))]' }) => {
  const channel = isSmall ? '' : channelName(video.channelTitle);
  const rest = [subjectName(video.subject), formatViews(video.viewCount)].filter(Boolean).join(' • ');
  const age = videoAge(video.publishedAt);
  return (
    <span className={`flex flex-wrap content-start overflow-hidden whitespace-pre ${MUTED} ${className}`}>
      {channel && <span className={`truncate ${channel.length > 6 ? 'flex-[1_1_2.6rem] max-w-max' : 'shrink-0'}`}>{channel}</span>}
      {rest && <span className={channel ? 'shrink-0' : 'max-w-full truncate'}>{channel ? ' • ' : ''}{rest}</span>}
      {age && <span data-age className="shrink-0">{channel || rest ? ' • ' : ''}{age}</span>}
    </span>
  );
};

const PlayCircle = () => (
  <span className="w-9 h-9 shrink-0 flex big:hidden items-center justify-center rounded-full bg-[#e8f3ef] text-[#04734f] dark:bg-[#202b37] dark:text-white">
    <Play size={16} fill="currentColor" className="ml-0.5" />
  </span>
);

/** Picture on the left, title and one line in the middle, play on the right. */
export const ListCard: React.FC<{ video: VideoItem; part?: number; onSelect: (video: VideoItem) => void }> = ({ video, part, onSelect }) => useIsDead(video.id) ? null : (
  <button type="button" data-card={video.id} onClick={() => onSelect(video)} className={`w-full p-1.5 pr-2 flex items-center gap-2.5 text-left active:scale-[0.985] transition-transform ${PANEL} ${FOCUS}`}>
    <span className="w-[112px] shrink-0"><RailThumbnail video={video} part={part} /></span>
    <span className="flex-1 min-w-0">
      <span data-title className="block truncate big:whitespace-normal big:line-clamp-2 text-[14px] leading-[21px] font-semibold">{cardTitle(video)}</span>
      <VideoLine video={video} isSmall className="mt-1 text-[11px] leading-4 h-[calc(16px*var(--tz,1))]" />
    </span>
    <PlayCircle />
  </button>
);

export const RowTitle: React.FC<{ title: string; note?: string; onSeeAll?: () => void }> = ({ title, note, onSeeAll }) => (
  <>
  <div className="min-h-11 big:py-1 px-4 sm:px-6 flex items-center gap-2">
    <span className="w-[3px] h-4 shrink-0 rounded-full bg-[#1f8f6b] dark:bg-[#45c49a]" />
    <h2 className="flex-1 min-w-0 truncate big:whitespace-normal text-[17px] leading-6 font-bold tracking-tight" style={FONT}>{title}</h2>
    {onSeeAll && (
      <button type="button" onClick={onSeeAll} aria-label={`See all: ${title}`} className={`min-h-11 shrink-0 flex items-center gap-1 text-[13px] font-semibold text-[#04734f] dark:text-[#45c49a] rounded ${FOCUS}`}>
        See All <ArrowRight size={15} />
      </button>
    )}
  </div>
  {note && <p className={`-mt-1.5 mb-2 px-4 sm:px-6 text-xs leading-[18px] line-clamp-1 big:line-clamp-3 ${MUTED}`}>{note}</p>}
  </>
);

/** A card of a row that moves sideways. */
export const RailCard: React.FC<{ video: VideoItem; isLarge: boolean; onSelect: (video: VideoItem) => void }> = ({ video, isLarge, onSelect }) => useIsDead(video.id) ? null : (
  <button
    type="button"
    data-card={video.id}
    onClick={() => onSelect(video)}
    className={`${isLarge ? 'w-[264px]' : 'w-[158px] big:w-[230px]'} shrink-0 snap-start text-left rounded-xl active:scale-[0.98] transition-transform ${FOCUS}`}
  >
    <RailThumbnail video={video} />
    <span data-title className={`mt-2 block truncate big:whitespace-normal big:line-clamp-2 font-semibold ${isLarge ? 'text-sm leading-[21px]' : 'text-[13px] leading-[19px]'}`}>{cardTitle(video)}</span>
    <VideoLine video={video} isSmall={!isLarge} className={isLarge ? undefined : 'text-[11px] leading-[17px] h-[calc(17px*var(--tz,1))]'} />
  </button>
);

/** A row of small cards. Without videos: grey boxes while they load. */
const CardRow: React.FC<{
  id: string; // remembers how far it was moved sideways
  title: string;
  note?: string;
  format: Format;
  videos: VideoItem[] | null;
  sectionRef?: React.RefObject<HTMLElement | null>;
  onSelect: (video: VideoItem) => void;
  onSeeAll?: () => void;
}> = ({ id, title, note, format, videos, sectionRef, onSelect, onSeeAll }) => {
  const railRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (railRef.current) railRef.current.scrollLeft = railPositions.get(id) || 0;
  }, []);
  return (
    <section ref={sectionRef}>
      <RowTitle title={title} note={note} onSeeAll={onSeeAll} />
      {format === 'list' ? (
        <div className="px-4 sm:px-6 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {!videos ? <RowSkeleton format={format} /> : videos.map(video => <ListCard key={video.id} video={video} onSelect={onSelect} />)}
        </div>
      ) : (
        <div
          ref={railRef}
          onScroll={e => railPositions.set(id, e.currentTarget.scrollLeft)}
          className="flex items-start gap-3 px-4 sm:px-6 pt-0.5 overflow-x-auto overscroll-x-contain hide-scrollbar snap-x snap-proximity scroll-pl-4 sm:scroll-pl-6"
        >
          {!videos ? <RowSkeleton format={format} /> : videos.map(video => (
            <RailCard key={video.id} video={video} isLarge={format === 'large'} onSelect={onSelect} />
          ))}
        </div>
      )}
    </section>
  );
};

const VideoRow: React.FC<{
  row: RowSpec;
  placeOf: Map<string, string>;
  scrollRoot: React.RefObject<HTMLDivElement | null>;
  onSelect: (video: VideoItem) => void;
  onCategory: (category: string) => void;
}> = ({ row, placeOf, scrollRoot, onSelect, onCategory }) => {
  const [videos, setVideos] = useState<VideoItem[] | null>(() => rowCache.get(row.id) || null);
  const sectionRef = useRef<HTMLElement>(null);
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
          // Most Watched stays true; every other row leaves out what is already on the page
          const free = row.title === MOST_WATCHED ? items : items.filter(v => (placeOf.get(v.id) || row.id) === row.id);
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

  if (videos && videos.length === 0) return null;

  return (
    <CardRow
      id={row.id}
      title={row.title}
      format={format}
      videos={videos}
      sectionRef={sectionRef}
      onSelect={onSelect}
      onSeeAll={row.seeAll ? () => onCategory(row.seeAll!) : undefined}
    />
  );
};

/** Videos that were left in the middle, with how far they were watched. They go on from there. */
const ContinueRow: React.FC<{ onSelect: (video: VideoItem) => void }> = ({ onSelect }) => {
  const [items, setItems] = useState(continueOnPhone);
  useEffect(() => {
    let isMounted = true;
    fetchContinue().then(found => { if (isMounted) setItems(found); });
    return () => { isMounted = false; };
  }, []);

  const shown = items.filter(item => !isDead(item.video.id));
  if (!shown.length) return null;
  const close = (item: HistoryItem) => {
    closeContinue(item);
    setItems(old => old.filter(other => other.video.id !== item.video.id));
  };
  return (
    <section>
      <RowTitle title="Continue Watching" />
      <div className="flex items-start gap-3 px-4 sm:px-6 pt-0.5 overflow-x-auto overscroll-x-contain hide-scrollbar snap-x snap-proximity scroll-pl-4 sm:scroll-pl-6">
        {shown.map(item => {
          const left = Math.max(1, Math.round((item.video.durationSeconds! - item.seconds) / 60));
          return (
            <div key={item.video.id} className="relative w-[212px] big:w-[264px] shrink-0 snap-start">
              <button type="button" onClick={() => { startAt(item); onSelect(item.video); }} className={`w-full text-left rounded-xl active:scale-[0.98] transition-transform ${FOCUS}`}>
                <RailThumbnail video={item.video} part={watchedPart(item)} />
                <span data-title className="mt-2 block truncate big:whitespace-normal big:line-clamp-2 text-[13px] leading-[19px] font-semibold">{cardTitle(item.video)}</span>
                <span className={`block truncate text-xs leading-[18px] ${MUTED}`}>
                  {[subjectName(item.video.subject), `${left < 60 ? `${left} min` : `${Math.floor(left / 60)}h ${left % 60}m`} left`].filter(Boolean).join(' • ')}
                </span>
              </button>
              <button type="button" onClick={() => close(item)} aria-label={`Remove ${cardTitle(item.video)} from Continue Watching`} className={`absolute -top-1 -right-1 ${ICON_BUTTON} text-white`}>
                <span className="w-7 h-7 flex items-center justify-center rounded-full bg-black/65"><X size={15} /></span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};

interface CardProps {
  video: VideoItem;
  isSaved: boolean;
  onToggleSave: (video: VideoItem) => void;
}

/** A video across the whole width. It plays without sound while it is in the middle of the screen. */
export const FullVideoCard: React.FC<CardProps & {
  isPreviewing: boolean;
  priority?: boolean;
  mediaRef: (element: HTMLDivElement | null) => void;
  onSelect: (video: VideoItem, seconds?: number) => void;
}> = ({ video, isSaved, onToggleSave, isPreviewing, priority, mediaRef, onSelect }) => {
  const title = cardTitle(video);
  if (useIsDead(video.id)) return null;
  return (
    <article style={CARD_FONT}>
      <div
        ref={mediaRef}
        data-video-id={video.id}
        onClick={() => onSelect(video)}
        className="relative w-full aspect-video overflow-hidden rounded-2xl bg-black cursor-pointer"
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
      <div className="flex items-center gap-2 pt-2">
        <button type="button" onClick={() => onSelect(video)} className={`flex-1 min-w-0 text-left rounded ${FOCUS}`}>
          <span data-title className="block truncate big:whitespace-normal big:line-clamp-2 text-[15px] leading-[22px] font-semibold">{title}</span>
          <VideoLine video={video} className="text-[13px] max-[359px]:text-[12px] leading-5 h-[calc(20px*var(--tz,1))]" />
        </button>
        <button type="button" onClick={() => onToggleSave(video)} aria-label="Save" aria-pressed={isSaved} className={ICON_BUTTON}>
          <Bookmark size={24} fill={isSaved ? 'currentColor' : 'none'} />
        </button>
      </div>
    </article>
  );
};

/** Big videos below each other. Wide screens show two in a line. */
export const BigVideos: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div data-big className="grid grid-cols-1 sm:grid-cols-2 gap-6 px-4 sm:px-6">{children}</div>
);

const FADE = { maskImage: 'linear-gradient(to right, transparent, #000 32%)', WebkitMaskImage: 'linear-gradient(to right, transparent, #000 32%)' };
const BANNER_SECONDS = 4;

const BannerPicture: React.FC<{ src: string; whole?: boolean }> = ({ src, whole }) => (
  <img src={src} alt="" draggable={false} className={`absolute right-0 top-0 h-full big:opacity-40 ${whole ? 'w-[66%] object-contain object-right' : 'w-[60%] object-cover'}`} style={FADE} />
);

/** Drawn pictures, so they stay sharp on every phone. */
const BannerDrawing: React.FC<{ glow: string; children: React.ReactNode }> = ({ glow, children }) => (
  <svg viewBox="0 0 200 160" className="absolute right-0 top-0 h-full w-[58%] big:opacity-40" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <defs>
      <radialGradient id={`glow-${glow.slice(1)}`}><stop offset="0" stopColor={glow} stopOpacity=".5" /><stop offset="1" stopColor={glow} stopOpacity="0" /></radialGradient>
    </defs>
    <circle cx="118" cy="80" r="82" fill={`url(#glow-${glow.slice(1)})`} />
    {children}
  </svg>
);

const letterStyle = { fontFamily: "'Reddit Sans', 'Noto Sans Devanagari', sans-serif", fontWeight: 700 };

interface BannerSlide {
  label?: string; // none: the class of the student
  title: string;
  text: string;
  colors: string; // Tailwind gradient
  category?: string;
  picture: React.ReactNode;
}

const BANNERS: BannerSlide[] = [
  { title: 'Physics', text: 'The full syllabus in one place', colors: 'from-[#062a22] to-[#07182c]', category: 'Physics', picture: <BannerPicture src="/assets/home-physics.webp" /> },
  { label: 'Learnix', title: 'Video Library', text: 'Learn. Practice. Excel.', colors: 'from-[#062a22] to-[#04151a]', picture: <BannerPicture src="/assets/home-library.webp" whole /> },
  {
    title: 'Chemistry', text: 'From reactions to revision', colors: 'from-[#33200d] to-[#1c130c]', category: 'Chemistry',
    picture: (
      <BannerDrawing glow="#e08a3c">
        <path d="M88 32h28M94 32v34l-32 54a10 10 0 0 0 9 15h62a10 10 0 0 0 9-15l-32-54V32" stroke="#ffd9b0" strokeWidth="4" />
        <path d="M78 96h48l15 26a7 7 0 0 1-6 10H69a7 7 0 0 1-6-10Z" fill="#e88f3e" />
        <circle cx="92" cy="112" r="5" fill="#ffe3c4" /><circle cx="110" cy="120" r="3.5" fill="#ffe3c4" /><circle cx="107" cy="82" r="4" fill="#f3b272" />
        <path d="M150 60h20M154 60v54a6.5 6.5 0 0 0 13 0V60" stroke="#ffd9b0" strokeWidth="3.5" /><path d="M155.5 88h10v26a5 5 0 0 1-10 0Z" fill="#5fb7c9" />
      </BannerDrawing>
    )
  },
  {
    title: 'Maths', text: 'Every question, step by step', colors: 'from-[#241a45] to-[#130f26]', category: 'Maths',
    picture: (
      <BannerDrawing glow="#8d6be0">
        <path d="M46 128h134M66 26v116" stroke="#6d5aa5" strokeWidth="2.5" />
        <path d="M54 116C82 116 88 44 116 44s30 66 62 66" stroke="#c4adff" strokeWidth="5" />
        <path d="M88 128V82M116 128V44M144 128V84" stroke="#8d6be0" strokeWidth="2.5" strokeDasharray="4 6" />
        <circle cx="116" cy="44" r="6.5" fill="#fff" />
        <text x="140" y="52" fontSize="34" fill="#e4d9ff" style={letterStyle}>∫ x²</text>
      </BannerDrawing>
    )
  },
  {
    title: 'Biology', text: 'Learn with diagrams', colors: 'from-[#12321c] to-[#0b1d14]', category: 'Biology',
    picture: (
      <BannerDrawing glow="#58b368">
        <path d="M88 18c0 32 60 30 60 62s-60 30-60 62" stroke="#9fe0a8" strokeWidth="6" />
        <path d="M148 18c0 32-60 30-60 62s60 30 60 62" stroke="#4fa960" strokeWidth="6" />
        <path d="M93 32h50M106 44h24M106 68h24M92 80h52M106 92h24M106 116h24M93 128h50" stroke="#d6f3d9" strokeWidth="3" />
      </BannerDrawing>
    )
  },
  {
    title: 'Hindi', text: 'Prose and poetry', colors: 'from-[#3a1822] to-[#200f16]', category: 'Hindi',
    picture: (
      <BannerDrawing glow="#d9647f">
        <path d="M118 56c-16-10-38-11-58-8v78c20-3 42-2 58 8 16-10 38-11 58-8V48c-20-3-42-2-58 8Z" fill="#54212f" stroke="#ffc4d0" strokeWidth="4" />
        <path d="M118 56v78" stroke="#ffc4d0" strokeWidth="3" />
        <text x="72" y="106" fontSize="38" fill="#ffe3e8" style={letterStyle}>अ</text><text x="130" y="106" fontSize="38" fill="#ff9fb3" style={letterStyle}>क</text>
      </BannerDrawing>
    )
  },
  {
    title: 'English', text: 'Prose, poetry and grammar', colors: 'from-[#122a45] to-[#0c1828]', category: 'English',
    picture: (
      <BannerDrawing glow="#5b97d8">
        <path d="M70 34h92a10 10 0 0 1 10 10v56a10 10 0 0 1-10 10h-48l-24 22v-22H70a10 10 0 0 1-10-10V44a10 10 0 0 1 10-10Z" fill="#1c3f66" stroke="#b5d6fa" strokeWidth="4" />
        <text x="80" y="88" fontSize="46" fill="#fff" style={letterStyle}>Aa</text><path d="M146 62h12M146 74h12M146 86h8" stroke="#8fbdf0" strokeWidth="4" />
      </BannerDrawing>
    )
  }
];

/** Wide pictures that change by themselves and can be moved by hand. */
const Banner: React.FC<{ slides: number[]; onCategory: (category: string) => void }> = ({ slides, onCategory }) => {
  const railRef = useRef<HTMLDivElement>(null);
  const isTouched = useRef(false);
  const [active, setActive] = useState(0);
  const count = slides.length;

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      const rail = railRef.current;
      if (rail && !isTouched.current) rail.scrollTo({ left: (Math.round(rail.scrollLeft / rail.clientWidth) + 1) * rail.clientWidth, behavior: 'smooth' });
    }, BANNER_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [active]);

  const classLevel = useFormClass();
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const rail = e.currentTarget;
    // The first picture stands at the end once more: from there on without a visible jump
    if (rail.scrollLeft >= count * rail.clientWidth - 1) rail.scrollLeft = 0;
    setActive(Math.round(rail.scrollLeft / rail.clientWidth) % count);
  };

  return (
    <section className="relative mx-4 sm:mx-6 h-[160px] big:h-[248px] sm:h-56 rounded-2xl overflow-hidden text-white">
      <div
        ref={railRef}
        onScroll={handleScroll}
        onTouchStart={() => { isTouched.current = true; }}
        onTouchEnd={() => { isTouched.current = false; }}
        onTouchCancel={() => { isTouched.current = false; }}
        className="h-full flex overflow-x-auto overscroll-x-contain hide-scrollbar snap-x snap-mandatory"
      >
        {[...slides, slides[0]].map((index, i) => {
          const { label, title, text, colors, category, picture } = BANNERS[index];
          return (
            <div key={i} aria-hidden={i === count} className={`relative w-full h-full shrink-0 snap-start snap-always bg-gradient-to-r ${colors}`}>
              {picture}
              <div className="relative h-full w-[62%] big:w-full big:pr-4 pl-4 pt-3.5">
                <p className="text-[11px] leading-4 font-semibold uppercase tracking-wide text-white/75">{label || `Class ${classLevel || 12}`}</p>
                <h2 className="mt-0.5 text-[22px] leading-7 font-bold tracking-tight" style={FONT}>{title}</h2>
                <p className="text-[13px] leading-[18px] text-white/80">{text}</p>
                {category && (
                  <button type="button" tabIndex={i === count ? -1 : 0} onClick={() => onCategory(category)} className="absolute left-4 bottom-3.5 h-10 big:h-12 whitespace-nowrap px-4 flex items-center gap-2 rounded-full bg-white text-[#0e141b] text-[13px] font-semibold active:scale-[0.97] transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
                    <Play size={13} fill="currentColor" /> Watch Now
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="absolute bottom-2.5 right-3.5 flex gap-1 pointer-events-none" aria-hidden="true">
        {slides.map((index, i) => <span key={index} className={`h-[5px] rounded-full transition-all duration-300 ${i === active ? 'w-3.5 bg-white' : 'w-[5px] bg-white/45'}`} />)}
      </div>
    </section>
  );
};

interface HomeFeedProps {
  category: string;
  videos: VideoItem[]; // the big ones; more are added while scrolling
  scrollRoot: React.RefObject<HTMLDivElement | null>;
  onSelect: (video: VideoItem) => void;
  onCategory: (category: string) => void;
  renderFullVideo: (video: VideoItem, index: number) => React.ReactNode;
}

const BIG = 'big';

/** Home: small cards in several forms with big videos in between, in another order each time the app is opened. */
export const HomeFeed: React.FC<HomeFeedProps> = ({ category, videos, scrollRoot, onSelect, onCategory, renderFullVideo }) => {
  const isAll = category === 'All';
  const subject = HOME_SUBJECTS.find(s => s === category.toLowerCase());
  const lastWatched = useRef(recentlyWatched()[0]?.id || '').current;
  const layout = layoutOf(category);
  const { placeOf } = layout;

  const row = (spec: RowSpec) => (
    <VideoRow key={spec.id} row={spec} placeOf={placeOf} scrollRoot={scrollRoot} onSelect={onSelect} onCategory={onCategory} />
  );

  // A big video that a row already shows is left out
  const big = videos.filter(video => {
    if (!placeOf.has(video.id)) placeOf.set(video.id, BIG);
    return placeOf.get(video.id) === BIG;
  });

  const parts: React.ReactNode[] = [];
  let rows = 0;
  const addRow = () => { parts.push(row(rowAt(category, rows, layout))); rows += 1; };
  const addSpecial = (place: number) => {
    if (place === layout.mostWatchedAt) {
      parts.push(row(queryRow(MOST_WATCHED, { subject, match: HOME_TOPICS[category], order: 'views', limit: 10 }, 'large')));
    }
    if (isAll && place === layout.recommendedAt) {
      parts.push(row({ id: `recommended:${lastWatched}`, title: 'Recommended for You', load: loadRecommended, format: 'rail' }));
    }
  };

  for (let i = 0, n = 0; i < big.length; n++) {
    const videosHere = big.slice(i, i + layout.runs[n % layout.runs.length]);
    addSpecial(n);
    for (let k = 0; k < layout.rowsBefore[n % layout.rowsBefore.length]; k++) addRow();
    parts.push(<BigVideos key={videosHere[0].id}>{videosHere.map((video, k) => renderFullVideo(video, i + k))}</BigVideos>);
    i += videosHere.length;
  }

  return (
    <div className="space-y-6 pt-2 text-[#0b1512] dark:text-[#e9eef3]" style={CARD_FONT}>
      {isAll && <Banner slides={layout.slides} onCategory={onCategory} />}
      {isAll && <ContinueRow onSelect={onSelect} />}
      {parts}
    </div>
  );
};

/** Asked once, from a student Home knows nothing about. */
const ClassQuestion: React.FC<{ onAnswer: (level: string | null) => void }> = ({ onAnswer }) => (
  <section className={`mx-4 sm:mx-6 p-4 ${PANEL}`}>
    <div className="flex items-center gap-2">
      <h2 className="flex-1 text-[15px] leading-5 font-bold" style={FONT}>Which class are you in?</h2>
      <button type="button" onClick={() => onAnswer(null)} className={`h-11 -my-3 px-1 text-[13px] font-semibold rounded ${MUTED} ${FOCUS}`}>Not now</button>
    </div>
    <div className="mt-3 grid grid-cols-4 big:grid-cols-2 gap-2">
      {['9', '10', '11', '12'].map(level => (
        <button key={level} type="button" onClick={() => onAnswer(level)} aria-label={`Class ${level}`} className={`h-11 rounded-xl text-[15px] font-bold bg-[#e8f3ef] text-[#04734f] dark:bg-[#202b37] dark:text-white active:scale-95 transition-transform ${FOCUS}`}>{level}</button>
      ))}
    </div>
  </section>
);

const SEEN_MS = 500; // a card that only flies past was not shown

/** Tells the database which cards were really on the screen. */
const useShownCards = (rootRef: React.RefObject<HTMLDivElement | null>, count: number) => {
  const observer = useRef<IntersectionObserver | null>(null);
  const known = useRef(new Set<Element>());
  useEffect(() => {
    const timers = new Map<string, number>();
    observer.current = new IntersectionObserver(entries => entries.forEach(({ target, isIntersecting }) => {
      const id = (target as HTMLElement).dataset.card!;
      clearTimeout(timers.get(id));
      if (isIntersecting) timers.set(id, window.setTimeout(() => { markShown(id); observer.current?.unobserve(target); }, SEEN_MS));
    }), { threshold: 0.6 });
    return () => { timers.forEach(timer => clearTimeout(timer)); observer.current?.disconnect(); known.current.clear(); };
  }, []);
  useEffect(() => {
    rootRef.current?.querySelectorAll('[data-card]').forEach(card => {
      if (known.current.has(card)) return;
      known.current.add(card);
      observer.current?.observe(card);
    });
  }, [count]);
};

/** Home chosen for this student: the same cards and rows, filled by services/feedService.ts. */
export const PersonalHome: React.FC<Omit<HomeFeedProps, 'videos' | 'scrollRoot'> & { feed: Feed; onReload: () => void }> = ({ category, feed, onSelect, onCategory, onReload, renderFullVideo }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [isAsking, setIsAsking] = useState(() => feed.isNew && !isClassAsked());
  useShownCards(rootRef, feed.parts.length);
  const isAll = category === 'All';
  const layout = layoutOf(category);

  const answer = async (level: string | null) => {
    setIsAsking(false);
    if (await answerClass(level)) onReload();
  };

  let big = 0;
  return (
    <div ref={rootRef} className="space-y-6 pt-2 text-[#0b1512] dark:text-[#e9eef3]" style={CARD_FONT}>
      {isAll && <Banner slides={layout.slides} onCategory={onCategory} />}
      {isAll && <ContinueRow onSelect={onSelect} />}
      {isAll && isAsking && <ClassQuestion onAnswer={answer} />}
      {feed.parts.map((part, i) => part.look === 'big' ? (
        <BigVideos key={i}>
          {part.videos.map(video => <div key={video.id} data-card={video.id} className="min-w-0 empty:hidden">{renderFullVideo(video, big++)}</div>)}
        </BigVideos>
      ) : (
        <CardRow key={i} id={`feed:${category}:${i}`} title={part.title} note={part.note} format={part.look} videos={part.videos} onSelect={onSelect} />
      ))}
    </div>
  );
};
