import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowLeft, ChartPie, ChevronRight, FileText, RotateCw } from 'lucide-react';
import { CARD_FONT } from './PracticeScreen';
import { DayColumns, HERO, KINDS, ReportTitle, Ring, ScoreColumns, SplitBar, SubjectIcon, Topic, TopicBar } from './TestCharts';
import { averageOf, countedIn, fetchRecord, keptRecord, Report, scoreOf, TestKind, TestRecord } from '../services/examService';
import { afterSlide, slidePage } from '../utils/pageSlide';
import { CARD, MUTED, PAGE, RIGHT, SOFT, TEXT_FONT, WRONG } from '../utils/testLook';
import { useBackHandler } from '../hooks/useBackHandler';

const dayOf = (iso: string) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

type Tab = 'overview' | 'tests';
// Closing a report shows the same place again
let lastTab: Tab = 'overview';
let lastSubject = '';
const scrollPositions = new Map<string, number>();

const LAST_TESTS = 10;
const LONGEST_LIST = 10; // more tests than this are sorted into one collection for each subject
const WEAK_BELOW = 0.6;
const STRONG_FROM = 0.75;
const TOPICS_SHOWN = 4;
const FEWEST_ANSWERS = 5; // to call a subject weak

const ROW = `relative min-h-[72px] flex items-center rounded-2xl ${CARD}`;
const HEADING = 'mb-3 text-base font-semibold';
const PILL = `h-9 px-3.5 shrink-0 rounded-full text-xs font-medium active:scale-[0.97] transition-transform disabled:opacity-60 ${SOFT}`;

const sum = (reports: Report[], part: 'correct' | 'wrong' | 'seconds') => reports.reduce((all, report) => all + report[part], 0);
const hours = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};
// The questions of Shorts come from all subjects
const subjectOf = (report: Report) => (report.kind === 'shorts' ? 'Mixed' : report.subject);

const ReportRow: React.FC<{ report: Report; onOpen: (report: Report) => void }> = ({ report, onOpen }) => {
  const score = scoreOf(report);
  return (
    <button type="button" data-report={report.id} onClick={() => onOpen(report)} className={`w-full pl-4 pr-3 gap-4 text-left active:scale-[0.985] transition-transform ${ROW}`}>
      <SubjectIcon subject={report.subject} />
      <span className="flex-1 min-w-0">
        <ReportTitle report={report} className="block truncate text-sm leading-6 font-medium" />
        <span className={`block truncate text-xs leading-5 ${MUTED}`}>{KINDS[report.kind].name} • {score === null ? 'Not answered' : `${report.correct} of ${countedIn(report)}`} • {dayOf(report.at)}</span>
      </span>
      <Ring percent={score} size={44}><span className="text-[11px] font-semibold tabular-nums">{score === null ? '–' : `${score}%`}</span></Ring>
      <ChevronRight size={18} className={`shrink-0 -ml-2 ${MUTED}`} />
    </button>
  );
};

/** The tests of one subject, like a playlist: two more sheets look out behind the card. */
const Collection: React.FC<{ subject: string; reports: Report[]; onOpen: () => void }> = ({ subject, reports, onOpen }) => {
  const average = averageOf(reports);
  return (
    <button type="button" data-subject={subject} onClick={onOpen} className="relative pt-3 text-left active:scale-[0.98] transition-transform">
      <span className="absolute inset-x-6 top-0 h-6 rounded-t-xl bg-[#e3e6ec] dark:bg-[#232b3a]" aria-hidden="true" />
      <span className="absolute inset-x-3 top-1.5 h-6 rounded-t-xl bg-[#d3d8e1] dark:bg-[#2f394b]" aria-hidden="true" />
      <span className={`relative block p-4 rounded-2xl ${CARD}`}>
        <span className="block w-6"><SubjectIcon subject={subject} /></span>
        <span className="mt-3 block truncate text-[15px] leading-6 font-semibold">{subject}</span>
        <span className={`block truncate text-xs leading-5 ${MUTED}`}>{reports.length} {reports.length === 1 ? 'test' : 'tests'}{average !== null && ` • ${average}%`}</span>
      </span>
    </button>
  );
};

const Chapters: React.FC<{ title: string; topics: Topic[]; startingId?: number | null; onTest?: (topic: Topic) => void }> = ({ title, topics, startingId, onTest }) => {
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

/** Which subject goes well and which does not. */
const Subjects: React.FC<{ reports: Report[] }> = ({ reports }) => {
  const names = [...new Set<string>(reports.filter(report => report.kind !== 'shorts').map(report => report.subject))];
  const rows = names.map(name => {
    const own = reports.filter(report => report.kind !== 'shorts' && report.subject === name);
    const correct = sum(own, 'correct');
    const done = correct + sum(own, 'wrong');
    return { name, tests: own.length, correct, done, rate: done ? correct / done : 0 };
  }).filter(row => row.done).sort((a, b) => b.rate - a.rate);
  if (!rows.length) return null;
  const judged = rows.filter(row => row.done >= FEWEST_ANSWERS);
  const best = judged.length > 1 ? judged[0] : null;
  const worst = judged.length > 1 ? judged[judged.length - 1] : null;
  return (
    <section className="mt-8">
      <h2 className="mb-1 text-base font-semibold">Subjects</h2>
      <ul>
        {rows.map(row => (
          <li key={row.name} className="py-3 flex items-center gap-3.5">
            <SubjectIcon subject={row.name} />
            <span className="flex-1 min-w-0">
              <span className="flex items-baseline gap-2">
                <span className="truncate text-sm leading-6 font-medium">{row.name}</span>
                {row === best && <span className={`text-xs font-medium ${RIGHT}`}>Best</span>}
                {row === worst && worst !== best && <span className={`text-xs font-medium ${WRONG}`}>Weakest</span>}
                <span className={`ml-auto shrink-0 text-xs ${MUTED}`}>{row.tests} {row.tests === 1 ? 'test' : 'tests'}</span>
              </span>
              <span className="mt-0.5 flex items-center gap-3">
                <span className="flex-1"><SplitBar correct={row.correct} wrong={row.done - row.correct} thin /></span>
                <span className="w-9 shrink-0 text-right text-[13px] leading-5 font-semibold tabular-nums">{Math.round(row.rate * 100)}%</span>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** How everything went, in pictures. */
const Overview: React.FC<{ record: TestRecord; startingId: number | null; onReport: (report: Report) => void; onTest: (topic: Topic) => void }> = ({ record: { tests, older, topics }, startingId, onReport, onTest }) => {
  const all = [...tests, ...older];
  const average = averageOf(all);
  const correct = sum(all, 'correct');
  const wrong = sum(all, 'wrong');
  const last = tests.filter(test => scoreOf(test) !== null).slice(0, LAST_TESTS).reverse();
  const [chosenId, setChosenId] = useState('');
  const chosen = last.find(test => test.id === chosenId) || last[last.length - 1];
  const rate = (topic: Topic) => topic.correct / topic.done;
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - 6 + i);
    const own = all.filter(report => new Date(report.at).toDateString() === day.toDateString());
    return { name: i === 6 ? 'Today' : day.toLocaleDateString('en-IN', { weekday: 'short' }), correct: sum(own, 'correct'), wrong: sum(own, 'wrong') };
  });

  return (
    <>
      <section className={`p-5 ${HERO}`}>
        <div className="flex items-center gap-6">
          <Ring percent={average} size={120} onHero>
            <span className="text-[30px] leading-9 font-semibold tracking-tight tabular-nums">{average === null ? '–' : `${average}%`}</span>
            <span className="text-xs leading-4 text-white/70">Average</span>
          </Ring>
          <dl className="flex-1 min-w-0 space-y-3">
            {([['Correct', correct, 'bg-[#2fae84]'], ['Wrong', wrong, 'bg-[#e0705f]']] as const).map(([name, value, color]) => (
              <div key={name} className="flex flex-col-reverse">
                <dt className="flex items-center gap-1.5 text-xs leading-5 text-white/70"><span className={`w-2 h-2 rounded-full ${color}`} aria-hidden="true" />{name}</dt>
                <dd className="text-[26px] leading-8 font-semibold tracking-tight tabular-nums">{value.toLocaleString('en-IN')}</dd>
              </div>
            ))}
          </dl>
        </div>
        {correct + wrong > 0 && <div className="mt-5"><SplitBar correct={correct} wrong={wrong} onHero /></div>}
        <dl className="mt-5 pt-4 grid grid-cols-3 border-t border-white/10">
          {([['Tests', all.length.toLocaleString('en-IN')], ['Questions', (correct + wrong).toLocaleString('en-IN')], ['Time', hours(sum(all, 'seconds'))]] as const).map(([name, value]) => (
            <div key={name} className="flex flex-col-reverse">
              <dt className="text-xs leading-5 text-white/70">{name}</dt>
              <dd className="text-[17px] leading-7 font-semibold whitespace-nowrap tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {last.length > 1 && (
        <section className="mt-8">
          <h2 className={HEADING}>Your last {last.length} tests</h2>
          <ScoreColumns tests={last} chosen={chosen.id} onChoose={setChosenId} />
          <div className="mt-3"><ReportRow report={chosen} onOpen={onReport} /></div>
        </section>
      )}
      <Subjects reports={all} />
      <Chapters title="Weak chapters" topics={topics.filter(topic => rate(topic) < WEAK_BELOW)} startingId={startingId} onTest={onTest} />
      <Chapters title="Strong chapters" topics={topics.filter(topic => rate(topic) >= STRONG_FROM).reverse()} />
      {days.some(day => day.correct + day.wrong) && (
        <section className="mt-8">
          <h2 className={HEADING}>Questions this week</h2>
          <DayColumns days={days} />
        </section>
      )}
    </>
  );
};

/** Everything a student did in tests: how it goes, and each test with its report. */
export const StudyDashboard: React.FC<{
  userId?: string;
  onReport: (report: Report) => void;
  onTest: (topic: Topic) => Promise<void>;
  onClose: () => void;
}> = ({ userId, onReport, onTest, onClose }) => {
  const [tab, setTab] = useState<Tab>(lastTab);
  const [subject, setSubject] = useState(lastSubject); // the open collection
  const [kind, setKind] = useState<TestKind | null>(null);
  const [record, setRecord] = useState<TestRecord | null>(() => keptRecord(userId));
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [startingId, setStartingId] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const place = subject || tab;

  useEffect(() => {
    let isMounted = true;
    setFailed(false);
    fetchRecord().then(
      async found => { await afterSlide(); if (isMounted) setRecord(found); },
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
    slidePage(next === 'tests' ? 'forward' : 'back', () => flushSync(() => setTab(next)), 'tests');
  };
  const showSubject = (next: string) => {
    remember();
    if (next) scrollPositions.delete(next);
    lastSubject = next;
    slidePage(next ? 'forward' : 'back', () => flushSync(() => { setSubject(next); setKind(null); }));
  };
  const close = () => {
    if (subject) { showSubject(''); return; }
    scrollPositions.clear();
    lastTab = 'overview';
    onClose();
  };
  useBackHandler(() => { close(); return true; });

  const openReport = (report: Report) => { remember(); onReport(report); };
  const start = async (topic: Topic) => {
    remember();
    setStartingId(topic.chapterId);
    await onTest(topic);
    setStartingId(null);
  };
  const nothing = (text: string) => <p className={`py-14 text-center text-sm ${MUTED}`}>{text}</p>;
  const chip = (isOn: boolean) => `h-8 px-3 shrink-0 flex items-center gap-1.5 rounded-full border text-xs font-medium whitespace-nowrap transition-colors duration-200 ${
    isOn ? 'bg-[#45c49a] border-[#45c49a] text-[#04110c]' : 'bg-white border-[#dce4e1] text-[#0b1512] dark:bg-[#161e28] dark:border-[#263140] dark:text-white'
  }`;
  const list = (reports: Report[]) => <div className="space-y-3">{reports.map(report => <ReportRow key={report.id} report={report} onOpen={openReport} />)}</div>;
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

  // ---------- The tests of one subject ----------
  if (subject && record) {
    const reports = record.tests.filter(test => subjectOf(test) === subject);
    const kinds = (Object.keys(KINDS) as TestKind[]).filter(id => reports.some(report => report.kind === id));
    return page(`${subject} tests`, (
      <>
        {kinds.length > 1 && (
          <div className="px-4 sm:px-6 flex gap-2 overflow-x-auto hide-scrollbar" style={CARD_FONT}>
            {[null, ...kinds].map(id => <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)} className={chip(kind === id)}>{id ? KINDS[id].name : 'All'}</button>)}
          </div>
        )}
        <div className="mt-4 px-4 sm:px-6">{list(reports.filter(report => !kind || report.kind === kind))}</div>
      </>
    ));
  }

  const tests = record?.tests || [];
  const older = record?.older.length || 0;
  return page('Dashboard', (
    <>
      <div role="tablist" aria-label="Dashboard" className="px-4 sm:px-6 flex gap-2" style={CARD_FONT}>
        {([['overview', 'Overview', ChartPie], ['tests', 'Tests', FileText]] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => choose(id)} className={chip(tab === id)}><Icon size={15} aria-hidden="true" />{label}</button>
        ))}
      </div>
      <div className={`tests-body min-h-[70dvh] pt-5 px-4 sm:px-6 ${PAGE}`}>
        {!record ? (failed ? (
          <div className="py-14 text-center">
            <p className="text-sm font-medium">Your tests could not be loaded</p>
            <button type="button" onClick={() => setRound(round + 1)} className={`mt-4 mx-auto h-11 px-5 flex items-center gap-2 rounded-full text-sm font-medium ${SOFT}`}><RotateCw size={16} aria-hidden="true" />Try again</button>
          </div>
        ) : (
          <div className="space-y-3 animate-pulse"><div className="h-[270px] rounded-3xl bg-[#eceef3] dark:bg-[#1a202c]" /><div className="h-[124px] rounded-2xl bg-[#eceef3] dark:bg-[#1a202c]" /></div>
        )) : !tests.length && !older ? nothing('Your tests will be shown here') : tab === 'overview' ? (
          <Overview record={record} startingId={startingId} onReport={openReport} onTest={start} />
        ) : (
          <section>
            <h2 className={HEADING}>Your tests</h2>
            {!tests.length ? nothing('No reports yet') : tests.length <= LONGEST_LIST ? list(tests) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[...new Set<string>(tests.map(subjectOf))].map(name => <Collection key={name} subject={name} reports={tests.filter(test => subjectOf(test) === name)} onOpen={() => showSubject(name)} />)}
              </div>
            )}
            {older > 0 && <p className={`mt-5 text-xs leading-5 ${MUTED}`}>{older} older {older === 1 ? 'test has' : 'tests have'} no saved report. {older === 1 ? 'It is' : 'They are'} counted in Overview.</p>}
          </section>
        )}
      </div>
    </>
  ));
};
