import React, { useEffect, useState } from 'react';
import { ChevronRight, ClipboardList, Clock, PlayCircle, Trash2, X } from 'lucide-react';
import { CardMenu } from './CardMenu';
import { CARD_FONT, FONT, SubjectArt, SUBJECTS_DATA } from './PracticeScreen';
import { ExamPaper, fetchReports, openExam, Report, secondsLeft } from '../services/examService';
import { fetchMyTests, hideTest, MyTest } from '../services/libraryService';
import { afterSlide } from '../utils/pageSlide';

const MUTED = 'text-[#4f586b] dark:text-slate-400';
const PANEL = 'rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm';
const BUTTON = 'h-11 px-5 shrink-0 rounded-xl bg-brand-600 active:bg-brand-700 text-white text-sm font-semibold transition-colors disabled:opacity-60';
const FEW = 3;

const reason = (test: MyTest) =>
  test.minutes_watched ? `You watched ${test.minutes_watched} min of this chapter` : `You got ${test.wrong} wrong in this chapter`;
const dayOf = (iso: string) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

/** On the Study page: a test for every chapter the student has watched, the one that is not finished, and the reports. */
export const StudyTests: React.FC<{
  userId?: string;
  onStart: (test: MyTest) => Promise<void>;
  onResume: (paper: ExamPaper) => void;
  onReport: (report: Report) => void;
  onWatch: () => void;
}> = ({ userId, onStart, onResume, onReport, onWatch }) => {
  const [tests, setTests] = useState<MyTest[] | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [startingId, setStartingId] = useState<number | null>(null);
  const [isAllOpen, setIsAllOpen] = useState(false);
  const [paper] = useState(() => {
    const open = openExam(userId);
    return open?.startedAt ? open : null;
  });

  useEffect(() => {
    let isMounted = true;
    Promise.all([fetchMyTests(), fetchReports().catch(() => [])]).then(async ([found, done]) => {
      await afterSlide();
      if (!isMounted) return;
      setTests(found);
      setReports(done);
    });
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
    <section className="mt-6 sm:mt-8 px-5 sm:px-6 text-[#0b0d12] dark:text-white" style={CARD_FONT}>
      <h2 className="mb-3 sm:mb-4 text-[clamp(1rem,3.5vw,1.25rem)] font-bold text-slate-900 dark:text-white lg:text-xl xl:text-2xl">Your Tests</h2>

      {paper && (
        <div className={`mb-3 p-4 flex items-center gap-3 ${PANEL}`}>
          <span className="w-11 h-11 shrink-0 rounded-xl flex items-center justify-center bg-[#fff4e5] text-[#a35c00] dark:bg-[#33260f] dark:text-[#f5c26b]"><Clock size={22} /></span>
          <span className="flex-1 min-w-0">
            <span className="block truncate text-sm leading-6 font-semibold">{paper.chapter}</span>
            <span className={`block text-xs leading-5 ${MUTED}`}>{secondsLeft(paper) ? `Not finished • ${Math.ceil(secondsLeft(paper) / 60)} min left` : 'Time is up • see your report'}</span>
          </span>
          <button type="button" onClick={() => onResume(paper)} className={BUTTON}>{secondsLeft(paper) ? 'Continue' : 'Open'}</button>
        </div>
      )}

      {!tests ? (
        <div className="h-[172px] rounded-2xl bg-slate-200/70 dark:bg-slate-900 animate-pulse" />
      ) : shown.length ? (
        <div className={shown.length > 1 ? '-mx-5 sm:-mx-6 px-5 sm:px-6 scroll-px-5 sm:scroll-px-6 flex gap-3 overflow-x-auto snap-x hide-scrollbar' : ''}>
          {shown.map(test => {
            const art = SUBJECTS_DATA.find(s => s.id.toLowerCase() === test.subject.toLowerCase());
            return (
              <article key={test.chapter_id} className={`relative overflow-hidden p-4 flex flex-col ${PANEL} ${shown.length > 1 ? 'w-[86%] max-w-[360px] shrink-0 snap-start' : ''}`}>
                {art && <svg viewBox="-4 -4 68 74" className="absolute right-4 bottom-[68px] w-14 opacity-20 max-[359px]:hidden" aria-hidden="true"><SubjectArt id={art.id} color={art.color} light={art.light} /></svg>}
                <div className="flex items-start">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs leading-5 font-semibold dark:brightness-150" style={{ color: art?.color }}>{test.subject}</p>
                    <h3 className="text-[17px] leading-6 font-bold line-clamp-2" style={FONT}>{test.chapter}</h3>
                  </div>
                  <div className="-mt-2 -mr-3">
                    <CardMenu label={`Options for the ${test.chapter} test`} items={[
                      { label: 'Close for 3 days', icon: X, onPick: () => hide(test, false) },
                      { label: 'Remove test', icon: Trash2, onPick: () => hide(test, true) }
                    ]} />
                  </div>
                </div>
                <p className={`mt-1 text-xs leading-5 ${MUTED}`}>{reason(test)}</p>
                <div className="relative mt-auto pt-5 flex items-center justify-between gap-3">
                  <p className="text-sm font-medium tabular-nums">{test.questions} questions • {test.questions} min</p>
                  <button type="button" onClick={() => start(test)} disabled={startingId !== null} className={BUTTON}>{startingId === test.chapter_id ? 'Opening…' : 'Start test'}</button>
                </div>
              </article>
            );
          })}
        </div>
      ) : !paper && (
        <button type="button" onClick={onWatch} className={`w-full p-4 flex items-center gap-3.5 text-left ${PANEL}`}>
          <span className="w-11 h-11 shrink-0 rounded-xl flex items-center justify-center bg-brand-50 text-brand-700 dark:bg-slate-800 dark:text-brand-400"><PlayCircle size={24} /></span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm leading-6 font-semibold">Watch a chapter, get its test</span>
            <span className={`block text-xs leading-5 ${MUTED}`}>Watch 5 minutes of any Class 12 Physics, Chemistry, Maths or Biology chapter. Its test will be ready here.</span>
          </span>
          <ChevronRight size={20} className={`shrink-0 ${MUTED}`} />
        </button>
      )}

      {reports.length > 0 && (
        <div className={`mt-3 ${PANEL}`}>
          <div className="pl-4 pr-2 pt-1.5 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><ClipboardList size={17} className={MUTED} aria-hidden="true" />Reports</h3>
            {reports.length > FEW ? <button type="button" aria-expanded={isAllOpen} onClick={() => setIsAllOpen(!isAllOpen)} className="h-11 px-2 text-xs font-semibold text-brand-700 dark:text-brand-400">{isAllOpen ? 'Show less' : `See all ${reports.length}`}</button> : <span className="h-11" />}
          </div>
          <ul className="px-2 pb-2">
            {reports.slice(0, isAllOpen ? undefined : FEW).map(report => {
              const total = report.correct + report.wrong + report.skipped;
              return (
                <li key={report.id}>
                  <button type="button" onClick={() => onReport(report)} className="w-full min-h-14 px-2 py-2 flex items-center gap-3 text-left rounded-xl active:bg-slate-50 dark:active:bg-slate-800">
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-sm leading-5 font-medium">{report.chapter}</span>
                      <span className={`block text-xs leading-5 ${MUTED}`}>{report.subject} • {dayOf(report.at)}</span>
                    </span>
                    <span className="text-sm font-bold tabular-nums">{report.correct}<span className={`font-medium ${MUTED}`}>/{total}</span></span>
                    <ChevronRight size={18} className={`shrink-0 ${MUTED}`} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
};
