import React, { useEffect, useState } from 'react';
import { ArrowUpLeft, BookOpen, History, Search, UserRound } from 'lucide-react';
import { fetchSearchSuggestions, SearchSuggestion } from '../services/videoService';

const WAIT_MS = 300; // after the last letter
const ICONS = { recent: History, chapter: BookOpen, teacher: UserRound };
const MUTED = 'text-[#5a6972] dark:text-[#9fabb8]';

interface SearchSuggestionsProps {
  text: string;
  onPick: (text: string) => void;
  onFill: (text: string) => void; // only puts it in the search bar, to write further
}

/** The page under the search bar: last searches while it is empty, else own searches, chapters and teachers. */
export const SearchSuggestions: React.FC<SearchSuggestionsProps> = ({ text, onPick, onFill }) => {
  const [items, setItems] = useState<SearchSuggestion[] | null>(null);

  useEffect(() => {
    let current = true; // a slow answer for older letters must not replace a newer one
    const timer = setTimeout(async () => {
      const found = await fetchSearchSuggestions(text);
      if (current) setItems(found);
    }, text.trim() ? WAIT_MS : 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text]);

  if (!items) return null;
  if (!items.length) {
    return text.trim() ? null : (
      <div className={`px-8 pt-16 flex flex-col items-center gap-3 text-center text-sm ${MUTED}`}>
        <Search size={28} />
        Chapter, teacher ya topic likho. Hindi ya English, dono chalega.
      </div>
    );
  }
  return (
    <>
      {!text.trim() && items[0].kind === 'recent' && <h2 className={`px-4 sm:px-6 pt-2 pb-1 text-xs font-semibold ${MUTED}`}>Pichli search</h2>}
      <ul aria-label="Search suggestions">
        {items.map(item => {
          const Icon = ICONS[item.kind];
          return (
            <li key={`${item.kind}-${item.text}`} className="flex items-center pr-1 sm:pr-3">
              <button
                type="button"
                onClick={() => onPick(item.text)}
                className="flex-1 min-w-0 min-h-12 pl-4 sm:pl-6 py-1.5 flex items-center gap-4 text-left active:bg-[#e8efec] dark:active:bg-[#1c2631]"
              >
                <Icon size={18} className="shrink-0 text-[#4b5a63] dark:text-[#9fabb8]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] leading-5 text-[#0b1512] dark:text-white">{item.text}</span>
                  {item.hint && <span className={`block truncate text-xs ${MUTED}`}>{item.hint}</span>}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onFill(item.text)}
                aria-label={`${item.text}, search bar mein likho`}
                className="w-11 h-12 shrink-0 flex items-center justify-center text-[#4b5a63] dark:text-[#9fabb8]"
              >
                <ArrowUpLeft size={18} />
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
};
