import React, { useEffect, useState } from 'react';
import { ArrowLeft, Sparkles, Trash2, X } from 'lucide-react';
import { CardMenu } from './CardMenu';
import { ChapterName } from './ChapterName';
import { SubjectIcon } from './TestCharts';
import { ExamPaper, openExam, secondsLeft } from '../services/examService';
import { fetchMyTests, hideTest, MyTest } from '../services/libraryService';
import { afterSlide } from '../utils/pageSlide';
import { CARD, INK, MUTED, PAGE, TEXT_FONT } from '../utils/testLook';
import { useBackHandler } from '../hooks/useBackHandler';

// As flat as the chapter cards of Practice
const ROW = `relative min-h-[72px] flex items-center rounded-2xl ${CARD}`;

const SuggestionCard: React.FC<{ test: MyTest; isOpening: boolean; isBusy: boolean; onStart: () => void; onHide: (remove: boolean) => void }> = ({ test, isOpening, isBusy, onStart, onHide }) => (
  <article className={ROW}>
    <button type="button" onClick={onStart} disabled={isBusy} className="flex-1 min-w-0 self-stretch pl-4 py-2.5 flex items-center gap-4 text-left rounded-2xl">
      <SubjectIcon subject={test.subject} />
      <span className="flex-1 min-w-0">
        <ChapterName name={test.chapter} hindi={test.chapter_hi} className="block truncate text-sm leading-6 font-medium" />
        <span className={`block truncate text-xs leading-5 ${MUTED}`}>{isOpening ? 'Opening…' : `${test.subject} • ${test.questions} questions`}</span>
      </span>
    </button>
    <span className="absolute right-0 top-0 h-5 px-2.5 flex items-center rounded-bl-xl rounded-tr-2xl bg-[#e8f3ef] text-[#04734f] dark:bg-[#1b2a2a] dark:text-[#45c49a] text-[10px] font-medium">Suggestion</span>
    <span className="self-end pr-1">
      <CardMenu label={`Options for the ${test.chapter} test`} items={[
        { label: 'Close for 3 days', icon: X, onPick: () => onHide(false) },
        { label: 'Remove test', icon: Trash2, onPick: () => onHide(true) }
      ]} />
    </span>
  </article>
);

/** Tests on the chapters a student watched, and the one that is not finished. Finished tests are in the Dashboard. */
export const AllTests: React.FC<{
  userId?: string;
  onStart: (test: MyTest) => Promise<void>;
  onResume: (paper: ExamPaper) => void;
  onClose: () => void;
}> = ({ userId, onStart, onResume, onClose }) => {
  const [tests, setTests] = useState<MyTest[] | null>(null);
  const [startingId, setStartingId] = useState<number | null>(null);
  const [paper] = useState(() => {
    const open = openExam(userId);
    return open?.startedAt ? open : null;
  });
  useBackHandler(() => { onClose(); return true; });

  useEffect(() => {
    let isMounted = true;
    fetchMyTests().then(async found => { await afterSlide(); if (isMounted) setTests(found); });
    return () => { isMounted = false; };
  }, []);

  const hide = (test: MyTest, remove: boolean) => {
    setTests(old => (old || []).filter(t => t.chapter_id !== test.chapter_id));
    hideTest(test.chapter_id, remove);
  };
  const start = async (test: MyTest) => {
    setStartingId(test.chapter_id);
    await onStart(test);
    setStartingId(null);
  };
  const shown = (tests || []).filter(t => t.chapter_id !== paper?.chapterId);

  return (
    <div className={`min-h-[100dvh] ${PAGE}`} style={TEXT_FONT}>
      <div className="max-w-3xl mx-auto pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <header className="pt-safe-header px-2 pb-1 flex items-center gap-1">
          <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
          <h1 className="text-lg font-semibold">All Tests</h1>
        </header>
        <section className="mt-3 px-4 sm:px-6">
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold"><Sparkles size={18} aria-hidden="true" />Your Test Suggestions</h2>
          {paper && (
            <div className={`mb-3 pl-4 pr-3 gap-3 ${ROW}`}>
              <SubjectIcon subject={paper.subject} />
              <span className="flex-1 min-w-0 pl-1">
                <ChapterName name={paper.chapter} className="block truncate text-sm leading-6 font-medium" />
                <span className={`block truncate text-xs leading-5 ${MUTED}`}>{secondsLeft(paper) ? `Not finished • ${Math.ceil(secondsLeft(paper) / 60)} min left` : 'Time is up'}</span>
              </span>
              <button type="button" onClick={() => onResume(paper)} className={`h-10 px-4 shrink-0 rounded-full text-[13px] font-medium active:scale-[0.97] transition-transform ${INK}`}>{secondsLeft(paper) ? 'Continue' : 'Open'}</button>
            </div>
          )}
          {!tests ? (
            <div className="space-y-3">{[1, 2, 3].map(i => <div key={i} className="h-[72px] rounded-2xl bg-[#eceef3] dark:bg-[#1a202c] animate-pulse" />)}</div>
          ) : shown.length ? (
            <div className="space-y-3">
              {shown.map(test => (
                <SuggestionCard key={test.chapter_id} test={test} isOpening={startingId === test.chapter_id} isBusy={startingId !== null} onStart={() => start(test)} onHide={remove => hide(test, remove)} />
              ))}
            </div>
          ) : !paper && <p className={`py-14 text-center text-sm ${MUTED}`}>No test suggestions yet</p>}
        </section>
      </div>
    </div>
  );
};
