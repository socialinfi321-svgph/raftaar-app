import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { BigVideos, FullVideoCard, ListCard, RailCard, RowTitle } from './HomeFeed';
import { CARD_FONT } from './PracticeScreen';
import { useInlinePreview } from '../hooks/useInlinePreview';
import { saveSearch, saveSearchClick } from '../services/historyService';
import { channelVideos, findVideos } from '../services/searchService';
import { fetchFromYouTube, SearchSort, VideoItem } from '../services/videoService';
import { afterSlide } from '../utils/pageSlide';
import { channelName } from '../utils/videoTitle';

const SORTS: { id: SearchSort; label: string }[] = [
  { id: 'best', label: 'Relevant' },
  { id: 'latest', label: 'Latest' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'views', label: 'Most viewed' }
];
const FEW_VIDEOS = 5;     // fewer that have all the words: YouTube is asked too
const OWN_BEFORE = 10;    // of our own videos stand above those of YouTube
const BONE = 'rounded-2xl bg-[#e3ebe8] dark:bg-[#1c2631]';
const RAIL = 'flex items-start gap-3 px-4 sm:px-6 pt-0.5 overflow-x-auto overscroll-x-contain hide-scrollbar snap-x snap-proximity scroll-pl-4 sm:scroll-pl-6';
const MUTED = 'text-[#5a6972] dark:text-[#9fabb8]';

// The cards of Home in turn. The videos stay in the order of the search, from top to bottom.
type Look = 'big' | 'list' | 'rail';
const LOOKS: Look[] = ['list', 'big', 'rail', 'big'];
const CHANNEL_ROW_EVERY = 4; // blocks; a row with more of one channel stands below the first of them. Each is a search of its own, so they are few
const CHANNEL_ROW_SIZE = 10;
const SMALLEST_ROW = 3;
const BIG_RUNS = [2, 1]; // so many big videos below each other, in turn
const LIST_SIZE = 3;
const RAIL_SIZE = 8;

const toBlocks = (videos: VideoItem[]) => {
  const blocks: { look: Look; videos: VideoItem[] }[] = [];
  for (let at = 0; at < videos.length;) {
    const look = LOOKS[blocks.length % LOOKS.length];
    const size = look === 'list' ? LIST_SIZE : look === 'rail' ? RAIL_SIZE : BIG_RUNS[((blocks.length - 1) / 2) % BIG_RUNS.length];
    const part = videos.slice(at, at + size);
    blocks.push({ look, videos: part });
    at += part.length;
  }
  return blocks;
};

interface Channel { id: string; title: string }

/** The channels of the first results, those with the most videos first. Of several channels of one coaching only the first, because their names look the same. */
const topChannels = (videos: VideoItem[]): Channel[] => {
  const found = new Map<string, Channel & { count: number }>();
  videos.forEach(({ channelId: id, channelTitle: title }) => {
    if (id && title) found.set(id, { id, title, count: (found.get(id)?.count || 0) + 1 });
  });
  const names = new Set<string>();
  return [...found.values()].sort((a, b) => b.count - a.count).filter(({ title }) => {
    const name = channelName(title).replace('…', '').toLowerCase();
    return !names.has(name) && names.add(name);
  });
};

/** Small cards with more of the same search, all from the channel in the heading. */
const ChannelRow: React.FC<{
  query: string;
  channel: Channel;
  sort: SearchSort;
  isLarge: boolean;
  scrollRoot: React.RefObject<HTMLDivElement | null>;
  taken: React.RefObject<Map<string, string>>; // video -> the channel row that shows it, '' for the list itself
  onSelect: (video: VideoItem) => void;
}> = ({ query, channel, sort, isLarge, scrollRoot, taken, onSelect }) => {
  const [videos, setVideos] = useState<VideoItem[] | null>(null);
  const sectionRef = useRef<HTMLElement>(null);

  // Asked for a little before the row is reached
  useEffect(() => {
    let isMounted = true;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      observer.disconnect();
      channelVideos(query, channel, sort).then(found => {
        if (!isMounted) return;
        const fresh = found.filter(video => (taken.current.get(video.id) ?? channel.id) === channel.id).slice(0, CHANNEL_ROW_SIZE);
        if (fresh.length >= SMALLEST_ROW) fresh.forEach(video => taken.current.set(video.id, channel.id));
        setVideos(fresh);
      });
    }, { root: scrollRoot.current, rootMargin: '900px 0px' });
    observer.observe(sectionRef.current!);
    return () => { isMounted = false; observer.disconnect(); };
  }, []);

  if (videos && videos.length < SMALLEST_ROW) return null;
  return (
    <section ref={sectionRef} data-channel-row={channel.id}>
      <RowTitle title={`More from ${channelName(channel.title)}`} />
      <div className={RAIL}>
        {videos
          ? videos.map(video => <RailCard key={video.id} video={video} isLarge={isLarge} onSelect={onSelect} />)
          : [1, 2, 3, 4].map(i => <div key={i} className={`shrink-0 animate-pulse ${isLarge ? 'w-[264px] h-[196px]' : 'w-[158px] h-[134px]'} ${BONE}`} />)}
      </div>
    </section>
  );
};

interface SearchResultsProps {
  query: string;
  isActive: boolean; // on top, and no video open over it
  savedIds: Set<string>;
  onToggleSave: (video: VideoItem) => void;
  onSelect: (video: VideoItem, seconds?: number) => void;
  onSearch: (text: string) => void;
}

/** The videos of one search. Stays as it is while a video or another search is open over it. */
export const SearchResults: React.FC<SearchResultsProps> = ({ query, isActive, savedIds, onToggleSave, onSelect, onSearch }) => {
  const [sort, setSort] = useState<SearchSort>('best');
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [info, setInfo] = useState<{ isNew?: boolean; corrected?: string; didYouMean?: string }>({});
  const [isExact, setIsExact] = useState(false); // as it was written, without correcting
  const [fromYouTube, setFromYouTube] = useState<VideoItem[]>([]);
  const [isComplete, setIsComplete] = useState(false);
  const [isStuck, setIsStuck] = useState(false); // the next videos did not load

  const rootRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const next = useRef<number | null>(null);
  const isLoadingMore = useRef(false);
  const taken = useRef(new Map<string, string>()); // no video comes twice
  const [searchNo, setSearchNo] = useState(0);
  const { playingId, stop, onScroll, mediaRef } = useInlinePreview(rootRef, !isActive, videos);

  const load = useCallback(async () => {
    const id = ++request.current;
    isLoadingMore.current = false;
    next.current = null;
    stop();
    setIsStuck(false);
    setStatus(old => (old === 'ready' ? 'ready' : 'loading')); // another order: the videos stay until the new ones are there
    const found = await findVideos(query, { sort, exact: isExact }).catch(() => null);
    await afterSlide(); // drawing the cards in the middle of a slide makes it stutter
    if (id !== request.current) return;
    if (!found) {
      setVideos([]);
      setStatus('failed');
      return;
    }
    const askYouTube = found.good < FEW_VIDEOS && sort === 'best' && !fromYouTube.length;
    const show = () => {
      saveSearch(query, found.videos.length);
      next.current = found.next;
      rootRef.current?.scrollTo({ top: 0 });
      setInfo({ isNew: found.isNew, corrected: found.corrected, didYouMean: found.didYouMean });
      taken.current = new Map(found.videos.map(v => [v.id, '']));
      setSearchNo(id);
      setVideos(found.videos);
      setIsComplete(found.next === null);
      setStatus('ready');
    };
    if (found.videos.length) show();
    if (askYouTube) {
      const more = await fetchFromYouTube(query);
      if (id !== request.current) return;
      const known = new Set(found.videos.map(v => v.id));
      setFromYouTube(more.filter(v => v.id && !known.has(v.id)));
    }
    if (!found.videos.length) show();
  }, [query, sort, isExact, stop]);

  useEffect(() => {
    load();
    return () => { request.current++; };
  }, [load]);

  const loadMore = useCallback(async () => {
    if (isLoadingMore.current || next.current === null) return;
    isLoadingMore.current = true;
    setIsStuck(false);
    let failed = false;
    const id = request.current;
    let fresh: VideoItem[] = [];
    // A page with nothing new must not end the list
    while (!fresh.length && next.current !== null) {
      const found = await findVideos(query, { sort, exact: isExact, isNew: Boolean(info.isNew), offset: next.current }).catch(() => null);
      if (id !== request.current) return;
      failed = !found;
      if (!found) break;
      next.current = found.next;
      fresh = found.videos.filter(v => !taken.current.has(v.id));
    }
    fresh.forEach(v => taken.current.set(v.id, ''));
    isLoadingMore.current = false;
    if (fresh.length) setVideos(old => [...old, ...fresh]);
    setIsStuck(failed);
    setIsComplete(next.current === null);
  }, [query, sort, isExact, info.isNew]);

  useEffect(() => {
    if (status !== 'ready' || !endRef.current) return;
    const observer = new IntersectionObserver(entries => { if (entries[0].isIntersecting) loadMore(); }, { root: rootRef.current, rootMargin: '1200px 0px' });
    observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [status, loadMore, videos]);

  const open = (video: VideoItem, seconds?: number) => {
    saveSearchClick(query, video.id);
    onSelect(video, seconds);
  };

  const chooseSort = (id: SearchSort) => {
    if (id !== sort) setSort(id);
  };

  const blocks = useMemo(() => toBlocks(videos), [videos]);
  const drawBlock = (look: Look, part: VideoItem[], i: number) => {
    if (look === 'big') {
      return (
        <BigVideos key={i}>
          {part.map((video, k) => (
            <FullVideoCard
              key={video.id}
              video={video}
              priority={i === 0 && k === 0}
              isSaved={savedIds.has(video.id)}
              isPreviewing={playingId === video.id}
              onToggleSave={onToggleSave}
              onSelect={open}
              mediaRef={mediaRef(video.id)}
            />
          ))}
        </BigVideos>
      );
    }
    if (look === 'rail') return <div key={i} data-rail className={RAIL}>{part.map(video => <RailCard key={video.id} video={video} isLarge={false} onSelect={open} />)}</div>;
    return (
      <div key={i} className="px-4 sm:px-6 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {part.map(video => <ListCard key={video.id} video={video} onSelect={open} />)}
      </div>
    );
  };
  // Chosen from the first page, so the rows stay as they are while more videos come
  const channels = useMemo(() => topChannels(videos.slice(0, 24)), [searchNo]);
  // Below our own best videos, also when those of fewer words go on after them
  let own = 0;
  const youTubeAt = blocks.findIndex(block => (own += block.videos.length) >= OWN_BEFORE);
  const youTubeRow = fromYouTube.length > 0 && sort === 'best' && status === 'ready' && (
    <section key="youtube">
      <RowTitle title="More from YouTube" />
      <div className="px-4 sm:px-6 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {fromYouTube.map(video => <ListCard key={video.id} video={video} onSelect={open} />)}
      </div>
    </section>
  );
  const button = 'min-h-11 px-5 rounded-xl bg-[#45c49a] text-[#04110c] text-sm font-semibold active:scale-[0.97] transition-transform';

  return (
    <div ref={rootRef} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain hide-scrollbar" style={CARD_FONT}>
      <div className="max-w-6xl mx-auto pb-24 text-[#0b1512] dark:text-[#e9eef3]">
        {info.isNew && (videos.length > 0 || sort !== 'best') && (
          <div className="px-4 sm:px-6 pt-1 flex gap-2 overflow-x-auto overscroll-x-contain hide-scrollbar">
            {SORTS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={sort === id}
                onClick={() => chooseSort(id)}
                className={`h-9 px-3.5 shrink-0 whitespace-nowrap rounded-full border text-xs font-semibold ${sort === id ? 'bg-[#45c49a] border-[#45c49a] text-[#04110c]' : 'bg-white border-[#dce4e1] dark:bg-[#161e28] dark:border-[#263140] dark:text-white'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {info.corrected && videos.length > 0 && (
          <p className={`px-4 sm:px-6 pt-3 text-xs ${MUTED}`}>
            Showing results for <strong className="text-[#0b1512] dark:text-white">{info.corrected}</strong>
            {info.isNew && (
              <button type="button" onClick={() => setIsExact(true)} className="block min-h-9 text-left">
                Search instead for <span className="font-semibold text-[#1f8f6b] dark:text-[#45c49a]">{query}</span>
              </button>
            )}
          </p>
        )}

        {status === 'loading' && (
          <div className="px-4 sm:px-6 pt-4 space-y-3 animate-pulse" aria-label="Searching for videos">
            <div className={`aspect-video sm:aspect-[3/1] ${BONE}`} />
            <div className="h-5 w-3/4 rounded bg-[#e3ebe8] dark:bg-[#1c2631]" />
            {[1, 2, 3].map(i => <div key={i} className={`h-[79px] ${BONE}`} />)}
          </div>
        )}

        {status === 'failed' && (
          <div className="px-6 py-16 flex flex-col items-center gap-4 text-center">
            <p className="text-sm font-semibold">Search did not work. Check your internet and try again.</p>
            <button type="button" onClick={load} className={`${button} flex items-center gap-2`}><RotateCw size={15} /> Try again</button>
          </div>
        )}

        {status === 'ready' && videos.length === 0 && fromYouTube.length === 0 && (
          <div className="px-6 py-16 text-center">
            <p className="text-sm font-semibold">No videos found for "{query}".</p>
            {info.didYouMean && (
              <>
                <p className={`mt-4 mb-2 text-sm ${MUTED}`}>Did you mean this?</p>
                <button type="button" onClick={() => onSearch(info.didYouMean!)} className={button}>{info.didYouMean}</button>
              </>
            )}
          </div>
        )}

        <div className="space-y-6 pt-3">
          {blocks.map(({ look, videos: part }, i) => {
            const place = i / CHANNEL_ROW_EVERY;
            const channel = info.isNew && Number.isInteger(place) ? channels[place] : undefined;
            return (
              <React.Fragment key={i}>
                {drawBlock(look, part, i)}
                {channel && <ChannelRow key={`${searchNo}:${channel.id}`} query={info.corrected || query} channel={channel} sort={sort} isLarge={place % 2 === 1} scrollRoot={rootRef} taken={taken} onSelect={open} />}
                {i === youTubeAt && youTubeRow}
              </React.Fragment>
            );
          })}
          {youTubeAt < 0 && youTubeRow}
        </div>
        <div ref={endRef} className="min-h-10 pt-6 px-4 sm:px-6">
          {status === 'ready' && !isComplete && (isStuck ? (
            <button type="button" onClick={loadMore} className={`${button} mx-auto flex items-center gap-2`}><RotateCw size={15} /> Show more videos</button>
          ) : (
            <div className={`h-[79px] animate-pulse ${BONE}`} aria-label="More videos are loading" />
          ))}
        </div>
      </div>
    </div>
  );
};
