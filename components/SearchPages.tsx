import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowLeft, X } from 'lucide-react';
import { SearchResults } from './SearchResults';
import { SearchSuggestions } from './SearchSuggestions';
import { CARD_FONT } from './PracticeScreen';
import { saveSearch, saveSearchClick } from '../services/historyService';
import { loadMe, rememberSearch } from '../services/searchService';
import { VideoItem } from '../services/videoService';
import { afterSlide, slidePage, SlideDirection } from '../utils/pageSlide';

type Page = { id: number; kind: 'typing'; text: string } | { id: number; kind: 'results'; text: string };
const MAX_RESULTS = 6; // older searches are let go, they hold many pictures

export interface SearchPagesHandle {
  /** One step back: results, then the page for typing. False when only Home is left. */
  back: () => boolean;
}

interface SearchPagesProps {
  ref?: React.Ref<SearchPagesHandle>;
  isCovered: boolean; // a video is open; everything here stays as it is
  savedIds: Set<string>;
  onToggleSave: (video: VideoItem) => void;
  onSelect: (video: VideoItem, seconds?: number) => void;
  onClose: () => void;
}

/**
 * Search over Home, one page on top of the other: typing > results > next results.
 * The search bar stays in its place, only what is below it slides.
 */
export const SearchPages: React.FC<SearchPagesProps> = ({ ref, isCovered, savedIds, onToggleSave, onSelect, onClose }) => {
  const [pages, setPages] = useState<Page[]>([{ id: 0, kind: 'typing', text: '' }]);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  const top = pages[pages.length - 1];
  const isTyping = top.kind === 'typing';

  useEffect(() => { loadMe(); }, []);

  // The keyboard would push the page around while it slides in
  useEffect(() => {
    let isOpen = true;
    afterSlide().then(() => { if (isOpen) inputRef.current?.focus(); });
    return () => { isOpen = false; };
  }, []);

  // No bottom bar over the keyboard
  useEffect(() => {
    if (!isTyping || isCovered) return;
    const show = (visible: boolean) => window.dispatchEvent(new CustomEvent('app:nav-visible', { detail: { visible } }));
    show(false);
    return () => show(true);
  }, [isTyping, isCovered]);

  const slide = (direction: SlideDirection, update: () => void) => slidePage(direction, () => flushSync(update), 'results');

  const search = (input: string) => {
    const query = input.trim();
    if (!query) return;
    inputRef.current?.blur(); // hides the keyboard
    rememberSearch(query);
    const below = pages[pages.length - 2];
    // The same words again: back to the results that are already there
    if (isTyping && below?.text === query) {
      setPages(pages.slice(0, -1));
      setText(query);
      return;
    }
    slide('forward', () => {
      // The first typing page stays underneath, typing over results is replaced by the new results
      const rest = isTyping && pages.length > 1 ? pages.slice(0, -1) : pages.map(p => (p === top && isTyping ? { ...p, text: query } : p));
      const [first, ...results] = rest;
      setPages([first, ...results.slice(1 - MAX_RESULTS), { id: nextId.current++, kind: 'results', text: query }]);
      setText(query);
    });
  };

  // The list below the suggestions: the search belongs to the video that was opened
  const openWhileTyping = (query: string, video: VideoItem) => {
    inputRef.current?.blur();
    rememberSearch(query);
    saveSearch(query, 1);
    saveSearchClick(query, video.id);
    onSelect(video);
  };

  const back = () => {
    inputRef.current?.blur();
    if (pages.length === 1) return false;
    const rest = pages.slice(0, -1);
    const update = () => {
      setPages(rest);
      setText(rest[rest.length - 1].text);
    };
    if (isTyping) update();
    else slide('back', update);
    return true;
  };
  useImperativeHandle(ref, () => ({ back }));

  const startTyping = () => {
    if (!isTyping) setPages([...pages, { id: nextId.current++, kind: 'typing', text }]);
  };

  const fill = (value: string) => {
    setText(value);
    inputRef.current?.focus();
  };

  return (
    <div style={CARD_FONT} className={`absolute inset-0 z-[60] flex flex-col bg-[#f7f9fa] dark:bg-[#0e141b] ${isCovered ? 'invisible' : ''}`}>
      <div className="shrink-0 h-[var(--sat)]" />
      <form
        role="search"
        onSubmit={e => { e.preventDefault(); search(text); }}
        className="shrink-0 pl-1 pr-4 sm:pl-3 sm:pr-6 pb-2 pt-[max(0px,calc(0.625rem-var(--sat)))] flex items-center"
      >
        <button type="button" onClick={() => { if (!back()) onClose(); }} aria-label="Back" className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-[#0b1512] dark:text-white active:scale-95 transition-transform">
          <ArrowLeft size={22} />
        </button>
        <div className="flex-1 min-w-0 h-10 pl-3.5 flex items-center rounded-xl border bg-white border-[#dce4e1] dark:bg-[#161e28] dark:border-[#263140] focus-within:border-[#1f8f6b] dark:focus-within:border-[#45c49a]">
          <input
            ref={inputRef}
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={120}
            aria-label="Search videos, chapters"
            placeholder="Search videos, chapters..."
            value={text}
            onFocus={startTyping}
            onChange={e => setText(e.target.value)}
            className="flex-1 min-w-0 h-full bg-transparent text-[15px] text-[#0b1512] dark:text-white placeholder-[#5a6972] dark:placeholder-[#9fabb8] outline-none"
          />
          {text && (
            <button type="button" onClick={() => fill('')} aria-label="Clear search" className="w-10 h-10 shrink-0 flex items-center justify-center text-[#4b5a63] dark:text-[#9fabb8]">
              <X size={17} />
            </button>
          )}
        </div>
      </form>

      <div className="search-body relative flex-1 min-h-0">
        {pages.map(page => {
          const isTop = page === top;
          if (page.kind === 'typing') {
            return isTop && (
              <div key={page.id} className="absolute inset-0 overflow-y-auto hide-scrollbar bg-[#f7f9fa] dark:bg-[#0e141b]">
                <div className="max-w-6xl mx-auto"><SearchSuggestions text={text} onPick={search} onFill={fill} onSelect={openWhileTyping} /></div>
              </div>
            );
          }
          return (
            <div key={page.id} className={`absolute inset-0 ${isTop ? '' : 'invisible'}`}>
              <SearchResults query={page.text} isActive={isTop && !isCovered} savedIds={savedIds} onToggleSave={onToggleSave} onSelect={onSelect} onSearch={search} />
            </div>
          );
        })}
      </div>
    </div>
  );
};
