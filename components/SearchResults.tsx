import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { FullVideoCard, ListCard, RailCard, RowTitle } from './HomeFeed';
import { CARD_FONT } from './PracticeScreen';
import { useInlinePreview } from '../hooks/useInlinePreview';
import { saveSearch, saveSearchClick } from '../services/historyService';
import { findVideos } from '../services/searchService';
import { fetchFromYouTube, SearchSort, VideoItem } from '../services/videoService';
import { afterSlide } from '../utils/pageSlide';

const SORTS: { id: SearchSort; label: string }[] = [
  { id: 'best', label: 'Relevant' },
  { id: 'latest', label: 'Latest' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'views', label: 'Most viewed' }
];
const FEW_VIDEOS = 5;     // fewer that have all the words: YouTube is asked too
const OWN_BEFORE = 10;    // of our own videos stand above those of YouTube
const BONE = 'rounded-2xl bg-[#e3ebe8] dark:bg-[#1c2631]';
const MUTED = 'text-[#5a6972] dark:text-[#9fabb8]';

// The cards of Home in turn. The videos stay in the order of the search, from top to bottom.
type Look = 'big' | 'list' | 'rail' | 'large';
const LOOKS: Look[] = ['big', 'list', 'big', 'rail', 'big', 'list', 'big', 'large'];
const RAIL_TITLES: Partial<Record<Look, string>> = { rail: 'More on This', large: 'You May Also Like' };

const toBlocks = (videos: VideoItem[], isComplete: boolean) => {
  const sizes: Record<Look, number> = { big: window.innerWidth >= 640 ? 2 : 1, list: 3, rail: 8, large: 6 };
  const blocks: { look: Look; videos: VideoItem[] }[] = [];
  for (let at = 0; at < videos.length;) {
    const look = LOOKS[blocks.length % LOOKS.length];
    const part = videos.slice(at, at + sizes[look]);
    // One or two left over look lost in a row that moves sideways
    blocks.push({ look: isComplete && part.length < 3 && look !== 'big' ? 'list' : look, videos: part });
    at += part.length;
  }
  return blocks;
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
    const seen = new Set(videos.map(v => v.id));
    let fresh: VideoItem[] = [];
    // A page with nothing new must not end the list
    while (!fresh.length && next.current !== null) {
      const found = await findVideos(query, { sort, exact: isExact, isNew: Boolean(info.isNew), offset: next.current }).catch(() => null);
      if (id !== request.current) return;
      failed = !found;
      if (!found) break;
      next.current = found.next;
      fresh = found.videos.filter(v => !seen.has(v.id));
    }
    isLoadingMore.current = false;
    if (fresh.length) setVideos(old => [...old, ...fresh]);
    setIsStuck(failed);
    setIsComplete(next.current === null);
  }, [query, sort, isExact, videos, info.isNew]);

  useEffect(() => {
    if (status !== 'ready' || !endRef.current) return;
    const observer = new IntersectionObserver(entries => { if (entries[0].isIntersecting) loadMore(); }, { root: rootRef.current, rootMargin: '1200px 0px' });
    observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [status, loadMore]);

  const open = (video: VideoItem, seconds?: number) => {
    saveSearchClick(query, video.id);
    onSelect(video, seconds);
  };

  const chooseSort = (id: SearchSort) => {
    if (id !== sort) setSort(id);
  };

  const blocks = useMemo(() => toBlocks(videos, isComplete), [videos, isComplete]);
  const drawBlock = (look: Look, part: VideoItem[], i: number) => {
    if (look === 'big') {
      return (
        <div key={i} className="grid grid-cols-1 sm:grid-cols-2 gap-5 px-4 sm:px-6">
          {part.map(video => (
            <FullVideoCard
              key={video.id}
              video={video}
              priority={i === 0}
              isSaved={savedIds.has(video.id)}
              isPreviewing={playingId === video.id}
              onToggleSave={onToggleSave}
              onSelect={open}
              mediaRef={mediaRef(video.id)}
            />
          ))}
        </div>
      );
    }
    if (look === 'list') {
      return (
        <div key={i} className="px-4 sm:px-6 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {part.map(video => <ListCard key={video.id} video={video} onSelect={open} />)}
        </div>
      );
    }
    return (
      <section key={i}>
        <RowTitle title={RAIL_TITLES[look]!} />
        <div className="flex gap-3 px-4 sm:px-6 pt-0.5 overflow-x-auto overscroll-x-contain hide-scrollbar snap-x snap-proximity scroll-pl-4 sm:scroll-pl-6">
          {part.map(video => <RailCard key={video.id} video={video} isLarge={look === 'large'} onSelect={open} />)}
        </div>
      </section>
    );
  };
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
            const row = drawBlock(look, part, i);
            return i === youTubeAt ? <React.Fragment key={i}>{row}{youTubeRow}</React.Fragment> : row;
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
