import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { FullVideoCard, ListCard, RailCard, RowTitle } from './HomeFeed';
import { CARD_FONT } from './PracticeScreen';
import { useInlinePreview } from '../hooks/useInlinePreview';
import { saveSearch, saveSearchClick } from '../services/historyService';
import { searchVideos, SearchSort, VideoItem } from '../services/videoService';
import { afterSlide } from '../utils/pageSlide';

const SORTS: { id: SearchSort; label: string }[] = [
  { id: 'best', label: 'Sabse sahi' },
  { id: 'latest', label: 'Latest' },
  { id: 'oldest', label: 'Purani' }
];
const BONE = 'rounded-2xl bg-[#e3ebe8] dark:bg-[#1c2631]';
const MUTED = 'text-[#5a6972] dark:text-[#9fabb8]';

// The cards of Home in turn. The videos stay in the order of the search, from top to bottom.
type Look = 'big' | 'list' | 'rail' | 'large';
const LOOKS: Look[] = ['big', 'list', 'big', 'rail', 'big', 'list', 'big', 'large'];
const RAIL_TITLES: Partial<Record<Look, string>> = { rail: 'Isi par aur video', large: 'Ye bhi dekho' };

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
  onToggleSave: (id: string) => void;
  onSelect: (video: VideoItem, seconds?: number) => void;
  onSearch: (text: string) => void;
}

/** The videos of one search. Stays as it is while a video or another search is open over it. */
export const SearchResults: React.FC<SearchResultsProps> = ({ query, isActive, savedIds, onToggleSave, onSelect, onSearch }) => {
  const [sort, setSort] = useState<SearchSort>('best');
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [info, setInfo] = useState<{ smart?: boolean; corrected?: string; didYouMean?: string }>({});
  const [isComplete, setIsComplete] = useState(false);
  const [isStuck, setIsStuck] = useState(false); // the next videos did not load

  const rootRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const next = useRef<string | null>(null);
  const isLoadingMore = useRef(false);
  const { playingId, stop, onScroll, mediaRef } = useInlinePreview(rootRef, !isActive, videos);

  const load = useCallback(async () => {
    const id = ++request.current;
    isLoadingMore.current = false;
    next.current = null;
    stop();
    setVideos([]);
    setIsComplete(false);
    setIsStuck(false);
    setStatus('loading');
    const found = await searchVideos(query, { sort }).catch(() => null);
    await afterSlide(); // drawing the cards in the middle of a slide makes it stutter
    if (id !== request.current) return;
    if (!found || found.error) {
      setStatus('failed');
      return;
    }
    saveSearch(query, found.items.length);
    next.current = found.nextToken;
    setInfo({ smart: found.smart, corrected: found.corrected, didYouMean: found.didYouMean });
    setVideos(found.items);
    setIsComplete(!found.nextToken);
    setStatus('ready');
  }, [query, sort, stop]);

  useEffect(() => {
    load();
    return () => { request.current++; };
  }, [load]);

  const loadMore = useCallback(async () => {
    if (isLoadingMore.current || !next.current) return;
    isLoadingMore.current = true;
    setIsStuck(false);
    let failed = false;
    const id = request.current;
    const seen = new Set(videos.map(v => v.id));
    let fresh: VideoItem[] = [];
    // A page with nothing new must not end the list
    while (!fresh.length && next.current) {
      const found = await searchVideos(query, { sort, smart: Boolean(info.smart), offset: Number(next.current) || 0 }).catch(() => null);
      if (id !== request.current) return;
      failed = !found || Boolean(found.error);
      if (failed) break;
      next.current = found.nextToken;
      fresh = found.items.filter(v => !seen.has(v.id));
    }
    isLoadingMore.current = false;
    if (fresh.length) setVideos(old => [...old, ...fresh]);
    setIsStuck(failed);
    setIsComplete(!next.current);
  }, [query, sort, videos, info.smart]);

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
    if (id === sort) return;
    rootRef.current?.scrollTo({ top: 0 });
    setSort(id);
  };

  const blocks = useMemo(() => toBlocks(videos, isComplete), [videos, isComplete]);
  const button = 'min-h-11 px-5 rounded-xl bg-[#45c49a] text-[#04110c] text-sm font-semibold active:scale-[0.97] transition-transform';

  return (
    <div ref={rootRef} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain hide-scrollbar" style={CARD_FONT}>
      <div className="max-w-6xl mx-auto pb-24 text-[#0b1512] dark:text-[#e9eef3]">
        {info.smart && (videos.length > 0 || sort !== 'best') && (
          <div className="px-4 sm:px-6 pt-1 flex gap-2">
            {SORTS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={sort === id}
                onClick={() => chooseSort(id)}
                className={`h-9 px-3.5 rounded-full border text-xs font-semibold ${sort === id ? 'bg-[#45c49a] border-[#45c49a] text-[#04110c]' : 'bg-white border-[#dce4e1] dark:bg-[#161e28] dark:border-[#263140] dark:text-white'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {info.corrected && videos.length > 0 && (
          <p className={`px-4 sm:px-6 pt-3 text-xs ${MUTED}`}>
            Spelling theek karke dhoondha: <strong className="text-[#0b1512] dark:text-white">{info.corrected}</strong>
          </p>
        )}

        {status === 'loading' && (
          <div className="px-4 sm:px-6 pt-4 space-y-3 animate-pulse" aria-label="Video dhoondh rahe hain">
            <div className={`aspect-video sm:aspect-[3/1] ${BONE}`} />
            <div className="h-5 w-3/4 rounded bg-[#e3ebe8] dark:bg-[#1c2631]" />
            {[1, 2, 3].map(i => <div key={i} className={`h-[79px] ${BONE}`} />)}
          </div>
        )}

        {status === 'failed' && (
          <div className="px-6 py-16 flex flex-col items-center gap-4 text-center">
            <p className="text-sm font-semibold">Search nahi ho payi. Internet dekh kar dobara try karo.</p>
            <button type="button" onClick={load} className={`${button} flex items-center gap-2`}><RotateCw size={15} /> Dobara try karo</button>
          </div>
        )}

        {status === 'ready' && videos.length === 0 && (
          <div className="px-6 py-16 text-center">
            <p className="text-sm font-semibold">"{query}" par koi video nahi mila.</p>
            {info.didYouMean && (
              <>
                <p className={`mt-4 mb-2 text-sm ${MUTED}`}>Kya aap ye dhoondh rahe the?</p>
                <button type="button" onClick={() => onSearch(info.didYouMean!)} className={button}>{info.didYouMean}</button>
              </>
            )}
          </div>
        )}

        <div className="space-y-6 pt-3">
          {blocks.map(({ look, videos: part }, i) => {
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
          })}
        </div>
        <div ref={endRef} className="min-h-10 pt-6 px-4 sm:px-6">
          {status === 'ready' && !isComplete && (isStuck ? (
            <button type="button" onClick={loadMore} className={`${button} mx-auto flex items-center gap-2`}><RotateCw size={15} /> Aur video dikhao</button>
          ) : (
            <div className={`h-[79px] animate-pulse ${BONE}`} aria-label="Aur video aa rahe hain" />
          ))}
        </div>
      </div>
    </div>
  );
};
