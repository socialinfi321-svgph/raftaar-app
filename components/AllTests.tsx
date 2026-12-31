import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Clock, FileText, PlayCircle, Sparkles, Trash2, X } from 'lucide-react';
import { CardMenu } from './CardMenu';
import { SubjectArt, SUBJECTS_DATA } from './PracticeScreen';
import { ExamPaper, fetchReports, openExam, Report, secondsLeft } from '../services/examService';
import { fetchMyTests, hideTest, MyTest } from '../services/libraryService';
import { afterSlide } from '../utils/pageSlide';
import { ACCENT_TEXT, CARD, HERO, MUTED, PAGE, subjectLook, TEXT_FONT, TITLE_FONT } from '../utils/testLook';
import { useBackHandler } from '../hooks/useBackHandler';

const reason = (test: MyTest) =>
  test.minutes_watched ? `You watched ${test.minutes_watched} min` : `You got ${test.wrong} wrong before`;
const dayOf = (iso: string) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

type Tab = 'suggestions' | 'reports';
let lastTab: Tab = 'suggestions'; // closing a report shows the reports again

const SuggestionCard: React.FC<{ test: MyTest; isAlone: boolean; isOpening: boolean; isBusy: boolean; onStart: () => void; onHide: (remove: boolean) => void }> = ({ test, isAlone, isOpening, isBusy, onStart, onHide }) => {
  const art = SUBJECTS_DATA.find(s => s.id.toLowerCase() === test.subject.toLowerCase());
  return (
    <article className={`relative shrink-0 snap-center h-[232px] ${isAlone ? 'w-full max-w-[420px]' : 'w-[84%] max-w-[340px]'}`} style={subjectLook(test.subject)}>
      <div className={`absolute inset-0 overflow-hidden rounded-[26px] ${HERO}`} aria-hidden="true">
        <span className="absolute -right-12 -top-14 w-44 h-44 rounded-full bg-white/10" />
        {art && <svg viewBox="-4 -4 68 74" className="absolute right-4 bottom-[74px] w-16 opacity-25"><SubjectArt id={art.id} color="#ffffff" light="rgba(255,255,255,.55)" /></svg>}
      </div>
      <div className="relative h-full p-5 flex flex-col text-white">
        <div className="flex items-center">
          <span className="h-7 px-3 flex items-center rounded-full bg-white/20 text-xs font-semibold">{test.subject}</span>
          <span className="ml-auto -mr-3 -my-2">
            <CardMenu onPicture label={`Options for the ${test.chapter} test`} items={[
              { label: 'Close for 3 days', icon: X, onPick: () => onHide(false) },
              { label: 'Remove test', icon: Trash2, onPick: () => onHide(true) }
            ]} />
          </span>
        </div>
        <h3 className="mt-3 text-[23px] leading-[1.2] font-bold line-clamp-2" style={TITLE_FONT}>{test.chapter}</h3>
        <p className="mt-1 text-xs leading-5 text-white/85">{reason(test)}</p>
        <div className="mt-auto flex items-center justify-between gap-3">
          <p className="text-[13px] leading-5 font-medium tabular-nums whitespace-nowrap">{test.questions} questions<br />{test.questions} minutes</p>
          <button type="button" onClick={onStart} disabled={isBusy} className="h-11 px-5 shrink-0 rounded-full bg-white text-[var(--deep)] text-sm font-semibold active:scale-[0.97] transition-transform disabled:opacity-70">{isOpening ? 'Opening…' : 'Start test'}</button>
        </div>
      </div>
    </article>
  );
};

/** All tests of a student: suggestions from the chapters that were watched, the one that is not finished, and the reports. */
export const AllTests: React.FC<{
  userId?: string;
  onStart: (test: MyTest) => Promise<void>;
  onResume: (paper: ExamPaper) => void;
  onReport: (report: Report) => void;
  onWatch: () => void;
  onClose: () => void;
}> = ({ userId, onStart, onResume, onReport, onWatch, onClose }) => {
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
  const bone = 'rounded-[26px] bg-[#e3e6ef] dark:bg-[#161b27] animate-pulse';

  return (
    <div className={`min-h-[100dvh] ${PAGE}`} style={TEXT_FONT}>
      <div className="max-w-3xl mx-auto pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <header className="pt-safe-header px-2 pb-2 flex items-center gap-1">
          <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
          <h1 className="text-[22px] leading-8 font-bold" style={TITLE_FONT}>All Tests</h1>
        </header>

        <div role="tablist" aria-label="Tests" className={`mx-4 sm:mx-6 p-1.5 flex gap-1.5 rounded-full ${CARD}`}>
          {([['suggestions', 'Suggestions', Sparkles], ['reports', 'Reports', FileText]] as const).map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => choose(id)} className={`flex-1 h-11 flex items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors ${tab === id ? 'bg-[#12141c] text-white dark:bg-white dark:text-[#12141c]' : MUTED}`}>
              <Icon size={17} aria-hidden="true" />{label}
            </button>
          ))}
        </div>

        {paper && (
          <div className={`mx-4 sm:mx-6 mt-5 p-4 flex items-center gap-3 rounded-[22px] ${CARD}`}>
            <span className="w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center bg-[#fff1d9] text-[#8f5200] dark:bg-[#33260f] dark:text-[#f5c26b]"><Clock size={22} /></span>
            <span className="flex-1 min-w-0">
              <span className="block truncate text-sm leading-6 font-semibold">{paper.chapter}</span>
              <span className={`block text-xs leading-5 ${MUTED}`}>{secondsLeft(paper) ? `Not finished • ${Math.ceil(secondsLeft(paper) / 60)} min left` : 'Time is up • see your report'}</span>
            </span>
            <button type="button" onClick={() => onResume(paper)} className="h-11 px-5 shrink-0 rounded-full bg-[#12141c] text-white dark:bg-white dark:text-[#12141c] text-sm font-semibold active:scale-[0.97] transition-transform">{secondsLeft(paper) ? 'Continue' : 'Open'}</button>
          </div>
        )}

        {tab === 'suggestions' ? (
          <section className="mt-6">
            <h2 className="mb-3 px-4 sm:px-6 text-xl leading-7 font-bold" style={TITLE_FONT}>Your Test Suggestions</h2>
            {!tests ? (
              <div className={`mx-4 sm:mx-6 h-[232px] ${bone}`} />
            ) : shown.length ? (
              <div className="px-4 sm:px-6 pb-2 flex gap-3.5 overflow-x-auto overscroll-x-contain snap-x snap-mandatory scroll-px-4 sm:scroll-px-6 hide-scrollbar">
                {shown.map(test => (
                  <SuggestionCard key={test.chapter_id} test={test} isAlone={shown.length === 1} isOpening={startingId === test.chapter_id} isBusy={startingId !== null} onStart={() => start(test)} onHide={remove => hide(test, remove)} />
                ))}
              </div>
            ) : (
              <button type="button" onClick={onWatch} className={`mx-4 sm:mx-6 p-5 w-[calc(100%-2rem)] sm:w-[calc(100%-3rem)] flex items-center gap-4 text-left rounded-[26px] ${CARD}`}>
                <PlayCircle size={34} strokeWidth={1.6} className={`shrink-0 ${ACCENT_TEXT}`} style={subjectLook('')} />
                <span className="flex-1 min-w-0">
                  <span className="block text-base leading-6 font-semibold">Watch a chapter, get its test</span>
                  <span className={`mt-0.5 block text-[13px] leading-5 ${MUTED}`}>Watch 5 minutes of any Class 12 Physics, Chemistry, Maths or Biology chapter. Its test will be ready here.</span>
                </span>
                <ChevronRight size={20} className={`shrink-0 ${MUTED}`} />
              </button>
            )}
          </section>
        ) : (
          <section className="mt-6 px-4 sm:px-6">
            <h2 className="mb-3 text-xl leading-7 font-bold" style={TITLE_FONT}>Your Reports</h2>
            {!reports ? (
              <div className={`h-[232px] ${bone}`} />
            ) : reports.length ? (
              <ul className="space-y-2.5">
                {reports.map(report => {
                  const total = report.correct + report.wrong + report.skipped;
                  const percent = total ? Math.round((report.correct / total) * 100) : 0;
                  return (
                    <li key={report.id} style={subjectLook(report.subject)}>
                      <button type="button" onClick={() => onReport(report)} className={`w-full p-3.5 flex items-center gap-3.5 text-left rounded-[22px] active:scale-[0.985] transition-transform ${CARD}`}>
                        <span className={`w-14 h-14 shrink-0 rounded-2xl flex items-center justify-center text-[17px] font-bold tabular-nums ${HERO}`} style={TITLE_FONT}>{percent}%</span>
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-[15px] leading-6 font-semibold">{report.chapter}</span>
                          <span className={`block truncate text-xs leading-5 ${MUTED}`}>{report.subject} • {report.correct} of {total} right • {dayOf(report.at)}</span>
                        </span>
                        <ChevronRight size={20} className={`shrink-0 ${MUTED}`} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={`p-6 text-center text-sm leading-6 rounded-[26px] ${CARD} ${MUTED}`}>No reports yet. Finish a test and its report will be here.</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
