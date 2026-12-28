import React, { useEffect, useState } from 'react';
import { BookOpen, History, UserRound } from 'lucide-react';
import { fetchSearchSuggestions, SearchSuggestion } from '../services/videoService';

const WAIT_MS = 300; // after the last letter
const ICONS = { recent: History, chapter: BookOpen, teacher: UserRound };

/** The list under the search bar: last searches while it is empty, else chapters, teachers and own searches. */
export const SearchSuggestions: React.FC<{ text: string; onPick: (text: string) => void }> = ({ text, onPick }) => {
  const [items, setItems] = useState<SearchSuggestion[]>([]);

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

  if (!items.length) return null;
  return (
    <ul
      // Keeps the search bar focused, so the list is still there when the tap ends
      onMouseDown={e => e.preventDefault()}
      className="absolute left-4 right-4 sm:left-6 sm:right-6 top-11 z-50 py-1 max-h-[60vh] overflow-y-auto rounded-xl border shadow-lg bg-white border-[#dce4e1] dark:bg-[#161e28] dark:border-[#263140]"
      aria-label="Search suggestions"
    >
      {!text.trim() && <li className="px-3 pt-1.5 pb-1 text-xs font-semibold text-[#5a6972] dark:text-[#9fabb8]">Pichli search</li>}
      {items.map(item => {
        const Icon = ICONS[item.kind];
        return (
          <li key={`${item.kind}-${item.text}`}>
            <button
              type="button"
              onClick={() => onPick(item.text)}
              className="w-full min-h-11 px-3 py-1.5 flex items-center gap-3 text-left active:bg-[#eef4f1] dark:active:bg-[#1c2631]"
            >
              <Icon size={16} className="shrink-0 text-[#4b5a63] dark:text-[#9fabb8]" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-[#0b1512] dark:text-white">{item.text}</span>
                {item.hint && <span className="block truncate text-xs text-[#5a6972] dark:text-[#9fabb8]">{item.hint}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};
