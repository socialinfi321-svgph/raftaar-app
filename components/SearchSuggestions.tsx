import React, { useEffect, useState } from 'react';
import { ArrowUpLeft, History, Search } from 'lucide-react';
import { ListCard } from './HomeFeed';
import { findVideos, FoundVideos, recentSearches } from '../services/searchService';
import { VideoItem } from '../services/videoService';

const WAIT_MS = 130; // after the last letter
const MUTED = 'text-[#5a6972] dark:text-[#9fabb8]';

// "electrostatics" and "electrostatic" are one suggestion
const asOne = (text: string) => text.toLowerCase().replace(/s(?=\s|$)/g, '').trim();

interface SearchSuggestionsProps {
  text: string;
  onPick: (text: string) => void;
  onFill: (text: string) => void; // only puts it in the search bar, to write further
  onSelect: (query: string, video: VideoItem) => void;
}

/** What is not written yet stands out. */
const Rest: React.FC<{ typed: string; text: string }> = ({ typed, text }) => {
  const start = typed.replace(/\s+/g, ' ').trimStart();
  const isLonger = start && text.toLowerCase().startsWith(start.toLowerCase());
  return isLonger ? <>{text.slice(0, start.length)}<strong className="font-bold">{text.slice(start.length)}</strong></> : <>{text}</>;
};

/** The page under the search bar: last searches while it is empty, else suggestions and the videos that match so far. */
export const SearchSuggestions: React.FC<SearchSuggestionsProps> = ({ text, onPick, onFill, onSelect }) => {
  const isEmpty = !text.trim();
  const [recent, setRecent] = useState<string[] | null>(null);
  const [found, setFound] = useState<(FoundVideos & { query: string }) | null>(null); // stays until the next answer is there

  useEffect(() => {
    const newer = new AbortController(); // the next letter cancels this question
    let current = true;
    recentSearches(text).then(list => { if (current) setRecent(list); });
    if (isEmpty) setFound(null);
    const timer = isEmpty ? undefined : setTimeout(async () => {
      const answer = await findVideos(text, { typing: true, signal: newer.signal });
      if (current && answer) setFound({ ...answer, query: text });
    }, WAIT_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      newer.abort();
    };
  }, [text, isEmpty]);

  if (isEmpty && !recent) return null;
  if (isEmpty && !recent!.length) {
    return (
      <div className={`px-8 pt-16 flex flex-col items-center gap-3 text-center text-sm ${MUTED}`}>
        <Search size={28} />
        Type a chapter, teacher or topic, in Hindi or English.
      </div>
    );
  }
  const mine = recent || [];
  const known = new Set(mine.map(asOne));
  const rows = [
    ...mine.map(q => ({ text: q, isMine: true })),
    ...(isEmpty || !found ? [] : found.suggestions.filter(q => !known.has(asOne(q)))).map(q => ({ text: q, isMine: false }))
  ];
  const videos = isEmpty || !found ? [] : found.videos;

  // "determ" is kept as "determinants" when a video is opened from here: the finished word, not the letters
  const open = (video: VideoItem) => {
    const typed = (found!.corrected || found!.query).replace(/\s+/g, ' ').trim();
    const first = found!.suggestions[0] || '';
    const isFinished = first.toLowerCase().startsWith(typed.toLowerCase()) && !first.slice(typed.length).includes(' ');
    onSelect(isFinished ? first : typed, video);
  };

  return (
    <>
      {isEmpty && <h2 className={`px-4 sm:px-6 pt-2 pb-1 text-xs font-semibold ${MUTED}`}>Recent searches</h2>}
      <ul aria-label="Search suggestions">
        {rows.slice(0, isEmpty ? 15 : 10).map(item => {
          const Icon = item.isMine ? History : Search;
          return (
            <li key={item.text} className="flex items-center pr-1 sm:pr-3">
              <button
                type="button"
                onClick={() => onPick(item.text)}
                className="flex-1 min-w-0 min-h-11 pl-4 sm:pl-6 py-1.5 flex items-center gap-4 text-left active:bg-[#e8efec] dark:active:bg-[#1c2631]"
              >
                <Icon size={18} className="shrink-0 text-[#4b5a63] dark:text-[#9fabb8]" />
                <span className="min-w-0 flex-1 line-clamp-2 text-[15px] leading-5 text-[#0b1512] dark:text-white">
                  <Rest typed={text} text={item.text} />
                </span>
              </button>
              <button
                type="button"
                onClick={() => onFill(item.text)}
                aria-label={`Put ${item.text} in the search bar`}
                className="w-11 h-11 shrink-0 flex items-center justify-center text-[#4b5a63] dark:text-[#9fabb8]"
              >
                <ArrowUpLeft size={18} />
              </button>
            </li>
          );
        })}
      </ul>
      {videos.length > 0 && (
        <section aria-label="Videos" className="px-4 sm:px-6 pt-3 pb-8 text-[#0b1512] dark:text-[#e9eef3]">
          {found!.corrected && (
            <p className={`pb-2 text-xs ${MUTED}`}>Showing results for <strong className="text-[#0b1512] dark:text-white">{found!.corrected}</strong></p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {videos.map(video => <ListCard key={video.id} video={video} onSelect={open} />)}
          </div>
          {found!.next !== null && (
            <button type="button" onClick={() => onPick(text)} className="mt-4 w-full min-h-11 rounded-xl border border-[#dce4e1] dark:border-[#263140] bg-white dark:bg-[#161e28] text-sm font-semibold active:scale-[0.99] transition-transform">
              See all videos
            </button>
          )}
        </section>
      )}
    </>
  );
};
