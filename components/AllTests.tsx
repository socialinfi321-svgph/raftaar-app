import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, FileText, Sparkles, Trash2, X } from 'lucide-react';
import { CardMenu } from './CardMenu';
import { CARD_FONT, SUBJECTS_DATA } from './PracticeScreen';
import { ExamPaper, fetchReports, openExam, Report, secondsLeft } from '../services/examService';
import { fetchMyTests, hideTest, MyTest } from '../services/libraryService';
import { afterSlide } from '../utils/pageSlide';
import { CARD, INK, MUTED, PAGE, TEXT_FONT } from '../utils/testLook';
import { useBackHandler } from '../hooks/useBackHandler';

const dayOf = (iso: string) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

type Tab = 'suggestions' | 'reports';
let lastTab: Tab = 'suggestions'; // closing a report shows the reports again

// As flat as the chapter cards of Practice
const ROW = `relative min-h-[72px] flex items-center rounded-2xl ${CARD}`;
const SubjectIcon: React.FC<{ subject: string }> = ({ subject }) => {
  const known = SUBJECTS_DATA.find(s => s.id.toLowerCase() === subject.toLowerCase());
  return <span className="w-6 shrink-0 flex justify-center dark:brightness-150" style={{ color: known?.color }}>{known?.icon || <FileText size={22} />}</span>;
};

const SuggestionCard: React.FC<{ test: MyTest; isOpening: boolean; isBusy: boolean; onStart: () => void; onHide: (remove: boolean) => void }> = ({ test, isOpening, isBusy, onStart, onHide }) => (
  <article className={ROW}>
    <button type="button" onClick={onStart} disabled={isBusy} className="flex-1 min-w-0 self-stretch pl-4 flex items-center gap-4 text-left rounded-2xl">
      <SubjectIcon subject={test.subject} />
      <span className="flex-1 min-w-0">
        <span className="block truncate text-sm leading-6 font-medium">{test.chapter}</span>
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

/** All tests of a student: suggestions from the chapters that were watched, the one that is not finished, and the reports. */
export const AllTests: React.FC<{
  userId?: string;
  onStart: (test: MyTest) => Promise<void>;
  onResume: (paper: ExamPaper) => void;
  onReport: (report: Report) => void;
  onClose: () => void;
}> = ({ userId, onStart, onResume, onReport, onClose }) => {
  const [tab, setTab] = useState<Tab>(lastTab);
  const [tests, setTests] = useState<MyTest[] | null>(null);
  const [reports, setReports] = useState<Report[] | null>(null);
  const [startingId, setStartingId] = useState<number | null>(null);
  const [paper] = useState(() => {
    const open = openExam(userId);
    return open?.startedAt ? open : null;
  });
  useBackHandler(() => { onClose(); return true; });

  useEffect(() => {
    let isMounted = true;
    fetchMyTests().then(async found => { await afterSlide(); if (isMounted) setTests(found); });
    fetchReports().catch(() => []).then(async found => { await afterSlide(); if (isMounted) setReports(found); });
    return () => { isMounted = false; };
  }, []);

  const choose = (next: Tab) => { lastTab = next; setTab(next); };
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
  const bones = <div className="space-y-3">{[1, 2, 3].map(i => <div key={i} className="h-[72px] rounded-2xl bg-[#eceef3] dark:bg-[#1a202c] animate-pulse" />)}</div>;
  const nothing = (text: string) => <p className={`py-14 text-center text-sm ${MUTED}`}>{text}</p>;

  return (
    <div className={`min-h-[100dvh] ${PAGE}`} style={TEXT_FONT}>
      <div className="max-w-3xl mx-auto pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <header className="pt-safe-header px-2 pb-1 flex items-center gap-1">
          <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
          <h1 className="text-lg font-semibold">All Tests</h1>
        </header>

        <div role="tablist" aria-label="Tests" className="px-4 sm:px-6 flex gap-2" style={CARD_FONT}>
          {([['suggestions', 'Suggestions', Sparkles], ['reports', 'Reports', FileText]] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => choose(id)} className={`h-8 px-3 shrink-0 flex items-center gap-1.5 rounded-full border text-xs font-medium whitespace-nowrap transition-colors duration-200 ${
                        tab === id
                          ? 'bg-[#45c49a] border-[#45c49a] text-[#04110c]'
                          : 'bg-white border-[#dce4e1] text-[#0b1512] dark:bg-[#161e28] dark:border-[#263140] dark:text-white'
                      }`}>
              <Icon size={15} aria-hidden="true" />{label}
            </button>
          ))}
        </div>

        <section className="mt-5 px-4 sm:px-6">
          <h2 className="mb-3 text-base font-semibold">{tab === 'suggestions' ? 'Your Test Suggestions' : 'Your Reports'}</h2>
          {paper && tab === 'suggestions' && (
            <div className={`mb-3 pl-4 pr-3 gap-3 ${ROW}`}>
              <SubjectIcon subject={paper.subject} />
              <span className="flex-1 min-w-0 pl-1">
                <span className="block truncate text-sm leading-6 font-medium">{paper.chapter}</span>
                <span className={`block truncate text-xs leading-5 ${MUTED}`}>{secondsLeft(paper) ? `Not finished • ${Math.ceil(secondsLeft(paper) / 60)} min left` : 'Time is up'}</span>
              </span>
              <button type="button" onClick={() => onResume(paper)} className={`h-10 px-4 shrink-0 rounded-full text-[13px] font-medium active:scale-[0.97] transition-transform ${INK}`}>{secondsLeft(paper) ? 'Continue' : 'Open'}</button>
            </div>
          )}
          {tab === 'suggestions' ? (
            !tests ? bones : shown.length ? (
              <div className="space-y-3">
                {shown.map(test => (
                  <SuggestionCard key={test.chapter_id} test={test} isOpening={startingId === test.chapter_id} isBusy={startingId !== null} onStart={() => start(test)} onHide={remove => hide(test, remove)} />
                ))}
              </div>
            ) : !paper && nothing('No test suggestions yet')
          ) : !reports ? bones : reports.length ? (
            <ul className="space-y-3">
              {reports.map(report => {
                const total = report.correct + report.wrong + report.skipped;
                return (
                  <li key={report.id}>
                    <button type="button" onClick={() => onReport(report)} className={`w-full pl-4 pr-3 gap-4 text-left ${ROW}`}>
                      <SubjectIcon subject={report.subject} />
                      <span className="flex-1 min-w-0">
                        <span className="block truncate text-sm leading-6 font-medium">{report.chapter}</span>
                        <span className={`block truncate text-xs leading-5 ${MUTED}`}>{report.subject} • {dayOf(report.at)}</span>
                      </span>
                      <span className="text-sm font-semibold tabular-nums">{report.correct}<span className={`font-normal ${MUTED}`}>/{total}</span></span>
                      <ChevronRight size={18} className={`shrink-0 -ml-2 ${MUTED}`} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : nothing('No reports yet')}
        </section>
      </div>
    </div>
  );
};
