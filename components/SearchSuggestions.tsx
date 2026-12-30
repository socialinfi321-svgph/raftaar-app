import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpLeft, History, Search } from 'lucide-react';
import { fetchIdeas, ideasOnPhone, recentSearches } from '../services/searchService';

const WAIT_MS = 130; // after the last letter
const MUTED = 'text-[#5a6972] dark:text-[#9fabb8]';

// "electrostatics" and "electrostatic" are one suggestion
const asOne = (text: string) => text.toLowerCase().replace(/s(?=\s|$)/g, '').trim();

interface SearchSuggestionsProps {
  text: string;
  onPick: (text: string) => void;
  onFill: (text: string) => void; // only puts it in the search bar, to write further
}

/** What is not written yet stands out. */
const Rest: React.FC<{ typed: string; text: string }> = ({ typed, text }) => {
  const start = typed.replace(/\s+/g, ' ').trimStart();
  const isLonger = start && text.toLowerCase().startsWith(start.toLowerCase());
  return isLonger ? <>{text.slice(0, start.length)}<strong className="font-bold">{text.slice(start.length)}</strong></> : <>{text}</>;
};

/** The page under the search bar: last searches while it is empty, else suggestions. The videos come after a search. */
export const SearchSuggestions: React.FC<SearchSuggestionsProps> = ({ text, onPick, onFill }) => {
  const isEmpty = !text.trim();
  const [recent, setRecent] = useState<string[] | null>(null);
  const [ideas, setIdeas] = useState<string[]>([]); // the old ones stay until there are better ones
  const latest = useRef(text);
  const isAsking = useRef(false);
  latest.current = text;

  useEffect(() => {
    let current = true;
    recentSearches(text).then(list => { if (current) setRecent(list); });
    if (isEmpty) {
      setIdeas([]);
      return () => { current = false; };
    }
    // At once: what is on the phone and goes on from these letters
    const known = ideasOnPhone(text);
    if (known.length) setIdeas(known);
    // One question at a time. Letters written meanwhile are asked together when the answer is there.
    const timer = setTimeout(async () => {
      if (isAsking.current) return;
      isAsking.current = true;
      let asked = '';
      while (latest.current !== asked && latest.current.trim()) {
        asked = latest.current;
        const found = await fetchIdeas(asked);
        if (found && latest.current.trim() && (latest.current === asked || !ideasOnPhone(latest.current).length)) setIdeas(found.list);
      }
      isAsking.current = false;
    }, WAIT_MS);
    return () => {
      current = false;
      clearTimeout(timer);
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
    ...(isEmpty ? [] : ideas.filter(q => !known.has(asOne(q)))).map(q => ({ text: q, isMine: false }))
  ];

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
    </>
  );
};
