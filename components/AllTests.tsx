import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowLeft, ChevronRight, FileText, RotateCw, Sparkles, Trash2, X } from 'lucide-react';
import { CardMenu } from './CardMenu';
import { CARD_FONT } from './PracticeScreen';
import { HERO, KINDS, Ring, ScoreColumns, SplitBar, SplitLegend, SubjectIcon, titleOf, Topic, TopicBar } from './TestCharts';
import { averageOf, ExamPaper, fetchBoard, keptBoard, openExam, Report, scoreOf, secondsLeft, TestBoard, TestKind } from '../services/examService';
import { fetchMyTests, hideTest, MyTest } from '../services/libraryService';
import { afterSlide, slidePage } from '../utils/pageSlide';
import { CARD, INK, MUTED, PAGE, SOFT, TEXT_FONT } from '../utils/testLook';
import { useBackHandler } from '../hooks/useBackHandler';

const dayOf = (iso: string) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

type Tab = 'suggestions' | 'reports';
// Closing a report shows the same place again
let lastTab: Tab = 'suggestions';
let lastKind: TestKind | null = null;
const scrollPositions = new Map<string, number>();

const LAST_TESTS = 10;
const WEAK_BELOW = 0.6;
const STRONG_FROM = 0.75;
const TOPICS_SHOWN = 4;

// As flat as the chapter cards of Practice
const ROW = `relative min-h-[72px] flex items-center rounded-2xl ${CARD}`;
const HEADING = 'mb-3 text-base font-semibold';
const PILL = `h-9 px-3.5 shrink-0 rounded-full text-xs font-medium active:scale-[0.97] transition-transform disabled:opacity-60 ${SOFT}`;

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

const ReportRow: React.FC<{ report: Report; onOpen: (report: Report) => void }> = ({ report, onOpen }) => {
  const score = scoreOf(report);
  return (
    <button type="button" data-report={report.id} onClick={() => onOpen(report)} className={`w-full pl-4 pr-3 gap-4 text-left active:scale-[0.985] transition-transform ${ROW}`}>
      <SubjectIcon subject={report.subject} />
      <span className="flex-1 min-w-0">
        <span className="block truncate text-sm leading-6 font-medium">{titleOf(report)}</span>
        <span className={`block truncate text-xs leading-5 ${MUTED}`}>{KINDS[report.kind].name} • {dayOf(report.at)}</span>
      </span>
      <Ring percent={score} size={44}><span className="text-[11px] font-semibold tabular-nums">{score === null ? '–' : `${score}%`}</span></Ring>
      <ChevronRight size={18} className={`shrink-0 -ml-2 ${MUTED}`} />
    </button>
  );
};

/** The tests of one kind, like a playlist: two more sheets look out behind the card. */
const Collection: React.FC<{ kind: TestKind; reports: Report[]; onOpen: () => void }> = ({ kind, reports, onOpen }) => {
  const { name, icon: Icon } = KINDS[kind];
  const average = averageOf(reports);
  return (
    <button type="button" data-kind={kind} onClick={onOpen} className="relative pt-3 text-left active:scale-[0.98] transition-transform">
      <span className="absolute inset-x-6 top-0 h-6 rounded-t-xl bg-[#e3e6ec] dark:bg-[#232b3a]" aria-hidden="true" />
      <span className="absolute inset-x-3 top-1.5 h-6 rounded-t-xl bg-[#d3d8e1] dark:bg-[#2f394b]" aria-hidden="true" />
      <span className={`relative block p-4 rounded-2xl ${CARD}`}>
        <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
        <span className="mt-3 block truncate text-[15px] leading-6 font-semibold">{name}</span>
        <span className={`block truncate text-xs leading-5 ${MUTED}`}>{reports.length} {reports.length === 1 ? 'test' : 'tests'}{average !== null && ` • ${average}%`}</span>
      </span>
    </button>
  );
};

const Topics: React.FC<{ title: string; topics: Topic[]; startingId?: number | null; onTest?: (topic: Topic) => void }> = ({ title, topics, startingId, onTest }) => {
  const [isAll, setIsAll] = useState(false);
  if (!topics.length) return null;
  return (
    <section className="mt-8">
      <h2 className="mb-1 text-base font-semibold">{title}</h2>
      <ul>
        {(isAll ? topics : topics.slice(0, TOPICS_SHOWN)).map(topic => (
          <TopicBar key={topic.subject + topic.chapter} topic={topic}>
            {onTest && topic.chapterId && (
              <button type="button" disabled={startingId != null} onClick={() => onTest(topic)} aria-label={`Take a test on ${topic.chapter}`} className={PILL}>{startingId === topic.chapterId ? 'Opening…' : 'Take test'}</button>
            )}
          </TopicBar>
        ))}
      </ul>
      {topics.length > TOPICS_SHOWN && <button type="button" onClick={() => setIsAll(!isAll)} className="h-11 text-[13px] font-medium underline underline-offset-4">{isAll ? 'Show less' : `Show all ${topics.length}`}</button>}
    </section>
  );
};

/** How all tests went, in pictures. */
const Dashboard: React.FC<{ board: TestBoard; startingId: number | null; onKind: (kind: TestKind) => void; onReport: (report: Report) => void; onTest: (topic: Topic) => void }> = ({ board, startingId, onKind, onReport, onTest }) => {
  const { tests, topics } = board;
  const average = averageOf(tests);
  const correct = tests.reduce((sum, test) => sum + test.correct, 0);
  const wrong = tests.reduce((sum, test) => sum + test.wrong, 0);
  const last = tests.filter(test => scoreOf(test) !== null).slice(0, LAST_TESTS).reverse();
  const [chosenId, setChosenId] = useState(last[last.length - 1]?.id || '');
  const chosen = last.find(test => test.id === chosenId) || last[last.length - 1];
  const rate = (topic: Topic) => topic.correct / topic.done;

  return (
    <>
      <section className={`p-5 ${HERO}`}>
        <div className="flex items-center gap-6">
          <Ring percent={average} size={120} onHero>
            <span className="text-[30px] leading-9 font-semibold tracking-tight tabular-nums">{average === null ? '–' : `${average}%`}</span>
            <span className="text-xs leading-4 text-white/70">Average</span>
          </Ring>
          <dl className="min-w-0 space-y-3">
            {[[tests.length, tests.length === 1 ? 'Test taken' : 'Tests taken'], [correct + wrong, 'Questions answered']].map(([value, name]) => (
              <div key={name} className="flex flex-col-reverse">
                <dt className="text-xs leading-5 text-white/70">{name}</dt>
                <dd className="text-[26px] leading-8 font-semibold tracking-tight tabular-nums">{value.toLocaleString('en-IN')}</dd>
              </div>
            ))}
          </dl>
        </div>
        {correct + wrong > 0 && <div className="mt-5 space-y-3"><SplitBar correct={correct} wrong={wrong} onHero /><SplitLegend correct={correct} wrong={wrong} /></div>}
      </section>

      {last.length > 1 && (
        <section className="mt-8">
          <h2 className={HEADING}>Your last {last.length} tests</h2>
          <ScoreColumns tests={last} chosen={chosen.id} onChoose={setChosenId} />
          <div className="mt-3"><ReportRow report={chosen} onOpen={onReport} /></div>
        </section>
      )}

      <Topics title="Weak topics" topics={topics.filter(topic => rate(topic) < WEAK_BELOW)} startingId={startingId} onTest={onTest} />
      <Topics title="Strong topics" topics={topics.filter(topic => rate(topic) >= STRONG_FROM).reverse()} />

      <section className="mt-8">
        <h2 className={HEADING}>Your tests</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {(Object.keys(KINDS) as TestKind[]).map(kind => {
            const reports = tests.filter(test => test.kind === kind);
            return reports.length > 0 && <Collection key={kind} kind={kind} reports={reports} onOpen={() => onKind(kind)} />;
          })}
        </div>
      </section>
    </>
  );
};

/** All tests of a student: suggestions from the chapters that were watched, the one that is not finished, and how the finished ones went. */
export const AllTests: React.FC<{
  userId?: string;
  onStart: (test: MyTest) => Promise<void>;
  onResume: (paper: ExamPaper) => void;
  onReport: (report: Report) => void;
  onClose: () => void;
}> = ({ userId, onStart, onResume, onReport, onClose }) => {
  const [tab, setTab] = useState<Tab>(lastTab);
  const [kind, setKind] = useState<TestKind | null>(lastKind); // the open collection
  const [subject, setSubject] = useState('');
  const [tests, setTests] = useState<MyTest[] | null>(null);
  const [board, setBoard] = useState<TestBoard | null>(() => keptBoard(userId));
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [startingId, setStartingId] = useState<number | null>(null);
  const [paper] = useState(() => {
    const open = openExam(userId);
    return open?.startedAt ? open : null;
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const place = kind || tab;

  useEffect(() => {
    let isMounted = true;
    fetchMyTests().then(async found => { await afterSlide(); if (isMounted) setTests(found); });
    return () => { isMounted = false; };
  }, []);
  useEffect(() => {
    let isMounted = true;
    setFailed(false);
    fetchBoard().then(
      async found => { await afterSlide(); if (isMounted) setBoard(found); },
      () => { if (isMounted) setFailed(true); }
    );
    return () => { isMounted = false; };
  }, [round]);
  useLayoutEffect(() => { if (rootRef.current) rootRef.current.scrollTop = scrollPositions.get(place) || 0; }, [place]);

  const remember = () => { scrollPositions.set(place, rootRef.current?.scrollTop || 0); };
  const choose = (next: Tab) => {
    if (next === tab) return;
    remember();
    lastTab = next;
    slidePage(next === 'reports' ? 'forward' : 'back', () => flushSync(() => setTab(next)), 'tests');
  };
  const showKind = (next: TestKind | null) => {
    remember();
    if (next) scrollPositions.delete(next);
    lastKind = next;
    slidePage(next ? 'forward' : 'back', () => flushSync(() => { setKind(next); setSubject(''); }));
  };
  const close = () => {
    if (kind) { showKind(null); return; }
    scrollPositions.clear();
    onClose();
  };
  useBackHandler(() => { close(); return true; });

  const openReport = (report: Report) => { remember(); onReport(report); };
  const hide = (test: MyTest, remove: boolean) => {
    setTests(old => (old || []).filter(t => t.chapter_id !== test.chapter_id));
    hideTest(test.chapter_id, remove);
  };
  const start = async (test: MyTest) => {
    remember();
    setStartingId(test.chapter_id);
    await onStart(test);
    setStartingId(null);
  };
  const shown = (tests || []).filter(t => t.chapter_id !== paper?.chapterId);
  const bones = <div className="space-y-3">{[1, 2, 3].map(i => <div key={i} className="h-[72px] rounded-2xl bg-[#eceef3] dark:bg-[#1a202c] animate-pulse" />)}</div>;
  const nothing = (text: string) => <p className={`py-14 text-center text-sm ${MUTED}`}>{text}</p>;
  const chip = (isOn: boolean) => `h-8 px-3 shrink-0 flex items-center gap-1.5 rounded-full border text-xs font-medium whitespace-nowrap transition-colors duration-200 ${
    isOn ? 'bg-[#45c49a] border-[#45c49a] text-[#04110c]' : 'bg-white border-[#dce4e1] text-[#0b1512] dark:bg-[#161e28] dark:border-[#263140] dark:text-white'
  }`;
  const page = (title: string, children: React.ReactNode) => (
    <div ref={rootRef} className={`relative h-[100dvh] overflow-y-auto hide-scrollbar ${PAGE}`} style={TEXT_FONT}>
      <div className="max-w-3xl mx-auto pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
        <header className="pt-safe-header px-2 pb-1 flex items-center gap-1">
          <button type="button" onClick={close} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
          <h1 className="text-lg font-semibold">{title}</h1>
        </header>
        {children}
      </div>
    </div>
  );

  // ---------- The tests of one kind ----------
  if (kind && board) {
    const reports = board.tests.filter(test => test.kind === kind);
    const subjects = [...new Set(reports.map(report => report.subject))];
    return page(`${KINDS[kind].name} tests`, (
      <>
        {subjects.length > 1 && (
          <div className="px-4 sm:px-6 flex gap-2 overflow-x-auto hide-scrollbar" style={CARD_FONT}>
            {['', ...subjects].map(name => <button key={name} type="button" aria-pressed={subject === name} onClick={() => setSubject(name)} className={chip(subject === name)}>{name || 'All'}</button>)}
          </div>
        )}
        <div className="mt-4 px-4 sm:px-6 space-y-3">
          {reports.filter(report => !subject || report.subject === subject).map(report => <ReportRow key={report.id} report={report} onOpen={openReport} />)}
        </div>
      </>
    ));
  }

  return page('All Tests', (
    <>
      <div role="tablist" aria-label="Tests" className="px-4 sm:px-6 flex gap-2" style={CARD_FONT}>
        {([['suggestions', 'Suggestions', Sparkles], ['reports', 'Reports', FileText]] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => choose(id)} className={chip(tab === id)}><Icon size={15} aria-hidden="true" />{label}</button>
        ))}
      </div>

      <div className={`tests-body min-h-[70dvh] pt-5 px-4 sm:px-6 ${PAGE}`}>
        {tab === 'suggestions' ? (
          <section>
            <h2 className={HEADING}>Your Test Suggestions</h2>
            {paper && (
              <div className={`mb-3 pl-4 pr-3 gap-3 ${ROW}`}>
                <SubjectIcon subject={paper.subject} />
                <span className="flex-1 min-w-0 pl-1">
                  <span className="block truncate text-sm leading-6 font-medium">{paper.chapter}</span>
                  <span className={`block truncate text-xs leading-5 ${MUTED}`}>{secondsLeft(paper) ? `Not finished • ${Math.ceil(secondsLeft(paper) / 60)} min left` : 'Time is up'}</span>
                </span>
                <button type="button" onClick={() => onResume(paper)} className={`h-10 px-4 shrink-0 rounded-full text-[13px] font-medium active:scale-[0.97] transition-transform ${INK}`}>{secondsLeft(paper) ? 'Continue' : 'Open'}</button>
              </div>
            )}
            {!tests ? bones : shown.length ? (
              <div className="space-y-3">
                {shown.map(test => (
                  <SuggestionCard key={test.chapter_id} test={test} isOpening={startingId === test.chapter_id} isBusy={startingId !== null} onStart={() => start(test)} onHide={remove => hide(test, remove)} />
                ))}
              </div>
            ) : !paper && nothing('No test suggestions yet')}
          </section>
        ) : board?.tests.length ? (
          <Dashboard board={board} startingId={startingId} onKind={showKind} onReport={openReport} onTest={topic => start({ chapter_id: topic.chapterId, subject: topic.subject, chapter: topic.chapter } as MyTest)} />
        ) : board ? nothing('No reports yet') : failed ? (
          <div className="py-14 text-center">
            <p className="text-sm font-medium">Your reports could not be loaded</p>
            <button type="button" onClick={() => setRound(round + 1)} className={`mt-4 mx-auto h-11 px-5 flex items-center gap-2 rounded-full text-sm font-medium ${SOFT}`}><RotateCw size={16} aria-hidden="true" />Try again</button>
          </div>
        ) : (
          <div className="space-y-3 animate-pulse"><div className="h-[232px] rounded-3xl bg-[#eceef3] dark:bg-[#1a202c]" /><div className="h-[124px] rounded-2xl bg-[#eceef3] dark:bg-[#1a202c]" /></div>
        )}
      </div>
    </>
  ));
};
