import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, ChevronRight, Clock, History, RotateCw, Trash2 } from 'lucide-react';
import { CardMenu, MenuItem } from './CardMenu';
import { ListCard } from './HomeFeed';
import { CARD_FONT, FONT } from './PracticeScreen';
import { TestReview } from './TestReview';
import {
  fetchHistory, fetchPastTests, fetchSavedVideos, fetchTestReview, HistoryItem, PastTest, removeFromHistory, ReviewedQuestion, SavedList, startAt, toggleSaved,
  useSavedLists, watchedPart
} from '../services/libraryService';
import { VideoItem } from '../services/videoService';
import { afterSlide } from '../utils/pageSlide';

export type LibraryTab = 'history' | SavedList | 'tests';
const TABS: { id: LibraryTab; label: string }[] = [
  { id: 'history', label: 'Watch History' },
  { id: 'saved', label: 'Saved' },
  { id: 'later', label: 'Watch Later' },
  { id: 'tests', label: 'Past Tests' }
];
/** On a small screen the open tab may be outside the row. */
const showTab = (button: HTMLButtonElement | null) => button?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
export const isLibraryTab = (tab: string | null): tab is LibraryTab => TABS.some(({ id }) => id === tab);

const MUTED = 'text-[#5a6972] dark:text-[#9fabb8]';
const BONE = 'rounded-2xl bg-[#e3ebe8] dark:bg-[#1c2631] animate-pulse';
const PAGE = 30;

const dayOf = (iso: string) => {
  const day = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(day).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : day.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
};

/** Loads when the tab opens. `reload` also after a failure. */
const useLoaded = <T,>(load: () => Promise<T>, key: string) => {
  const [value, setValue] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let isMounted = true;
    setFailed(false);
    load().then(async found => { await afterSlide(); if (isMounted) setValue(found); }, () => { if (isMounted) setFailed(true); });
    return () => { isMounted = false; };
  }, [key, round]);
  return { value, setValue, failed, reload: () => setRound(round + 1) };
};

const Message: React.FC<{ title: string; text?: string; onRetry?: () => void }> = ({ title, text, onRetry }) => (
  <div className="px-8 py-16 flex flex-col items-center gap-2 text-center">
    <p className="text-[15px] font-semibold">{title}</p>
    {text && <p className={`text-sm leading-5 ${MUTED}`}>{text}</p>}
    {onRetry && <button type="button" onClick={onRetry} className="mt-3 h-11 px-5 flex items-center gap-2 rounded-xl bg-[#45c49a] text-[#04110c] text-sm font-semibold"><RotateCw size={15} /> Try again</button>}
  </div>
);
const Loading = () => <div className="px-4 sm:px-6 pt-2 space-y-2.5">{[1, 2, 3, 4, 5].map(i => <div key={i} className={`h-[79px] ${BONE}`} />)}</div>;

const VideoLine: React.FC<{ video: VideoItem; part?: number; menu: MenuItem[]; onSelect: () => void }> = ({ video, part, menu, onSelect }) => (
  <div className="flex items-center">
    <div className="flex-1 min-w-0"><ListCard video={video} part={part} onSelect={onSelect} /></div>
    <div className="-mr-3"><CardMenu label={`Options for ${video.title}`} items={menu} /></div>
  </div>
);

interface PageProps {
  onSelect: (video: VideoItem) => void;
  onToast: (text: string) => void;
}

const useSaveMenu = (onToast: PageProps['onToast']) => {
  const lists = useSavedLists();
  return (video: VideoItem, except?: SavedList): MenuItem[] =>
    ([['saved', Bookmark, 'Saved'], ['later', Clock, 'Watch Later']] as const)
      .filter(([list]) => list !== except)
      .map(([list, icon, name]) => ({
        label: lists[list].includes(video.id) ? `Remove from ${name}` : list === 'saved' ? 'Save video' : 'Add to Watch Later',
        icon,
        onPick: () => onToast(toggleSaved(list, video) ? `Added to ${name}` : `Removed from ${name}`)
      }));
};

const HistoryTab: React.FC<PageProps> = ({ onSelect, onToast }) => {
  const { value, setValue, failed, reload } = useLoaded(() => fetchHistory(PAGE), 'history');
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const saveMenu = useSaveMenu(onToast);
  const days = useMemo(() => {
    const groups = new Map<string, HistoryItem[]>();
    value?.items.forEach(item => { const day = dayOf(item.watchedAt); groups.set(day, [...(groups.get(day) || []), item]); });
    return [...groups];
  }, [value]);

  if (failed) return <Message title="Your history could not be loaded" text="Check your internet and try again." onRetry={reload} />;
  if (!value) return <Loading />;
  if (!value.items.length && !value.next) return <Message title="No videos watched yet" text="Videos you watch will be listed here." />;

  const more = async () => {
    setIsLoadingMore(true);
    try {
      const page = await fetchHistory(PAGE, value.next);
      setValue({ items: [...value.items, ...page.items], next: page.next });
    } catch {
      onToast('Could not load more videos');
    }
    setIsLoadingMore(false);
  };
  const remove = async (id: string) => {
    if (await removeFromHistory(id)) setValue(old => old && { ...old, items: old.items.filter(item => item.video.id !== id) });
    else onToast('Could not remove the video');
  };

  return (
    <>
      {days.map(([day, items]) => (
        <section key={day} className="px-4 sm:px-6 pb-4">
          <h2 className="h-10 flex items-center text-[15px] font-bold" style={FONT}>{day}</h2>
          <div className="space-y-2.5">
            {items.map(item => (
              <VideoLine
                key={item.video.id}
                video={item.video}
                part={watchedPart(item)}
                onSelect={() => { startAt(item); onSelect(item.video); }}
                menu={[...saveMenu(item.video), { label: 'Remove from history', icon: Trash2, onPick: () => remove(item.video.id) }]}
              />
            ))}
          </div>
        </section>
      ))}
      {value.next && (
        <button type="button" onClick={more} disabled={isLoadingMore} className="mx-auto mt-2 h-11 px-5 block rounded-xl border text-sm font-semibold border-[#dce4e1] dark:border-[#263140] disabled:opacity-60">
          {isLoadingMore ? 'Loading…' : 'Show more'}
        </button>
      )}
    </>
  );
};

const SavedTab: React.FC<PageProps & { list: SavedList }> = ({ list, onSelect, onToast }) => {
  const ids = useSavedLists()[list];
  const { value, failed, reload } = useLoaded(() => fetchSavedVideos(ids), ids.join());
  const saveMenu = useSaveMenu(onToast);
  const name = list === 'saved' ? 'Saved' : 'Watch Later';

  if (!ids.length) {
    return <Message title={list === 'saved' ? 'No saved videos yet' : 'Nothing to watch later yet'} text={list === 'saved' ? 'Tap the bookmark under a video to save it.' : 'Tap Watch Later under a video to keep it here.'} />;
  }
  if (failed) return <Message title="Your videos could not be loaded" text="Check your internet and try again." onRetry={reload} />;
  if (!value) return <Loading />;
  return (
    <div className="px-4 sm:px-6 pt-2 space-y-2.5">
      {value.filter(video => ids.includes(video.id)).map(video => (
        <VideoLine
          key={video.id}
          video={video}
          onSelect={() => onSelect(video)}
          menu={[...saveMenu(video, list), { label: `Remove from ${name}`, icon: Trash2, onPick: () => { toggleSaved(list, video); onToast(`Removed from ${name}`); } }]}
        />
      ))}
    </div>
  );
};

const TestsTab: React.FC<{ onOpen: (test: PastTest) => void }> = ({ onOpen }) => {
  const { value, failed, reload } = useLoaded(fetchPastTests, 'tests');
  if (failed) return <Message title="Your tests could not be loaded" text="Check your internet and try again." onRetry={reload} />;
  if (!value) return <Loading />;
  if (!value.length) return <Message title="No tests yet" text="Tests you finish will be listed here." />;
  return (
    <ul className="px-4 sm:px-6 pt-2 space-y-2.5">
      {value.map(test => (
        <li key={test.id}>
          <button type="button" onClick={() => onOpen(test)} className="w-full min-h-16 px-4 py-3 flex items-center gap-3 text-left rounded-2xl border bg-white border-[#dbe5e1] dark:bg-[#161e28] dark:border-[#263140] active:scale-[0.985] transition-transform">
            <span className="flex-1 min-w-0">
              <span className="block truncate text-sm leading-5 font-semibold">{test.subject || 'Test'}</span>
              <span className={`block text-xs leading-[18px] ${MUTED}`}>{test.test_type} • {dayOf(test.created_at)}</span>
            </span>
            <span className="text-sm font-bold tabular-nums">{test.correct_count}/{test.total_questions}</span>
            <ChevronRight size={18} className={MUTED} />
          </button>
        </li>
      ))}
    </ul>
  );
};

const ReviewTab: React.FC<{ test: PastTest }> = ({ test }) => {
  const { value, failed, reload } = useLoaded<ReviewedQuestion[]>(() => fetchTestReview(test.id), test.id);
  if (failed) return <Message title="The answers could not be loaded" text="Check your internet and try again." onRetry={reload} />;
  if (!value) return <Loading />;
  return (
    <div className="px-4 sm:px-6 pt-2">
      <p className={`mb-3 text-sm ${MUTED}`}>{test.correct_count} correct • {test.wrong_count} wrong • {test.skipped_count} skipped</p>
      {value.length ? <TestReview questions={value} /> : <Message title="No answers saved for this test" text="Answers are saved for newer tests." />}
    </div>
  );
};

export interface LibraryPageHandle {
  back: () => boolean; // false: nothing open on this page any more
}

/** Watch history, saved videos, watch later and past tests. */
export const LibraryPage: React.FC<PageProps & {
  ref?: React.Ref<LibraryPageHandle>;
  tab: LibraryTab;
  isCovered: boolean; // a video is open over it
  onTab: (tab: LibraryTab) => void;
  onClose: () => void;
}> = ({ ref, tab, isCovered, onTab, onClose, onSelect, onToast }) => {
  const [openTest, setOpenTest] = useState<PastTest | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [tab, openTest]);

  const back = () => {
    if (!openTest) return false;
    setOpenTest(null);
    return true;
  };
  useImperativeHandle(ref, () => ({ back }));

  return (
    <div style={CARD_FONT} className={`absolute inset-0 z-[60] flex flex-col bg-[#f7f9fa] text-[#0b1512] dark:bg-[#0e141b] dark:text-[#e9eef3] ${isCovered ? 'invisible' : ''}`}>
      <div className="shrink-0 h-[var(--sat)]" />
      <header className="shrink-0 h-14 pl-1 pr-4 flex items-center gap-1">
        <button type="button" onClick={() => { if (!back()) onClose(); }} aria-label="Back" className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full active:scale-95 transition-transform"><ArrowLeft size={22} /></button>
        <h1 className="flex-1 min-w-0 truncate text-lg font-bold" style={FONT}>{openTest ? `${openTest.subject || 'Test'} answers` : 'My Library'}</h1>
        {!openTest && <History size={20} className={MUTED} aria-hidden="true" />}
      </header>
      {!openTest && (
        <div className="shrink-0 px-4 sm:px-6 pb-2 flex gap-2 overflow-x-auto hide-scrollbar">
          {TABS.map(({ id, label }) => (
            <button key={id} ref={tab === id ? showTab : undefined} type="button" aria-pressed={tab === id} onClick={() => onTab(id)} className={`h-10 px-4 shrink-0 rounded-full border text-xs font-semibold ${tab === id ? 'bg-[#45c49a] border-[#45c49a] text-[#04110c]' : 'bg-white border-[#dce4e1] dark:bg-[#161e28] dark:border-[#263140]'}`}>{label}</button>
          ))}
        </div>
      )}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain hide-scrollbar">
        <div className="max-w-3xl mx-auto pb-24">
          {openTest ? <ReviewTab test={openTest} />
            : tab === 'history' ? <HistoryTab onSelect={onSelect} onToast={onToast} />
            : tab === 'tests' ? <TestsTab onOpen={setOpenTest} />
            : <SavedTab key={tab} list={tab} onSelect={onSelect} onToast={onToast} />}
        </div>
      </div>
    </div>
  );
};
