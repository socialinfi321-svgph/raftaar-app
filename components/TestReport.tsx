import React, { useEffect, useRef, useState } from 'react';
import { Check, ArrowDown, ArrowLeft, ArrowUp, RotateCw } from 'lucide-react';
import { ListCard } from './HomeFeed';
import { TestReview } from './TestReview';
import { HERO, KINDS, Ring, SplitBar, SplitLegend, ReportTitle, Topic, TopicBar } from './TestCharts';
import { countedIn, fetchBoard, Report, scoreOf } from '../services/examService';
import { fetchLessonsFor, fetchTestReview, ReviewedQuestion } from '../services/libraryService';
import { VideoItem } from '../services/videoService';
import { useBackHandler } from '../hooks/useBackHandler';
import { CARD, INK, MUTED, PAGE, RIGHT, SOFT, TEXT_FONT, WRONG } from '../utils/testLook';

const PANEL = `rounded-2xl ${CARD}`;

type Part = 'all' | 'wrong' | 'skipped' | 'correct';
const belongs = (q: ReviewedQuestion, part: Part) =>
  part === 'all' || (part === 'skipped' ? !q.chosen_option : part === 'correct' ? q.is_correct === true : q.is_correct === false);

const verdict = (percent: number) => (percent >= 80 ? 'Excellent work' : percent >= 60 ? 'Good work' : percent >= 33 ? 'Keep going' : 'Needs more practice');

const inWords = (seconds: number) => (seconds < 60 ? `${seconds} sec` : `${Math.floor(seconds / 60)}m${seconds % 60 ? ` ${seconds % 60}s` : ''}`);

/** What a finished test says: marks, time, change since the last one, every question with its solution, and lessons for the mistakes. */
export const TestReport: React.FC<{
  report: Report;
  questions?: ReviewedQuestion[]; // of a test from before they are loaded here
  onClose: () => void;
  onVideo: (id: string) => void;
  onAgain?: () => Promise<void>;
  onDashboard?: () => void; // for a test that was just finished
}> = ({ report, questions: given, onClose, onVideo, onAgain, onDashboard }) => {
  const [questions, setQuestions] = useState<ReviewedQuestion[] | null>(given || null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [part, setPart] = useState<Part>('all');
  const [before, setBefore] = useState<number | null>(null);
  const [lessons, setLessons] = useState<VideoItem[]>([]);
  const [isOpening, setIsOpening] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  useBackHandler(() => { onClose(); return true; });

  const all = report.correct + report.wrong + report.skipped;
  const total = countedIn(report);
  const percent = scoreOf(report) || 0;
  const answered = report.correct + report.wrong;
  const { name: kindName, icon: KindIcon } = KINDS[report.kind];

  useEffect(() => {
    if (questions) return;
    let isMounted = true;
    setFailed(false);
    fetchTestReview(report.id).then(found => { if (isMounted) setQuestions(found); }, () => { if (isMounted) setFailed(true); });
    return () => { isMounted = false; };
  }, [round]);

  useEffect(() => {
    let isMounted = true;
    if (report.chapterId) fetchBoard().then(({ tests }) => {
      const last = tests.find(r => r.kind === report.kind && r.chapterId === report.chapterId && r.id !== report.id && new Date(r.at) < new Date(report.at));
      if (isMounted && last) setBefore(scoreOf(last));
    }, () => {});
    return () => { isMounted = false; };
  }, [report.id]);

  useEffect(() => {
    const wrong = new Map<string, number>();
    questions?.forEach(q => { if (q.is_correct !== true && q.chapter_name_en) wrong.set(q.chapter_name_en, (wrong.get(q.chapter_name_en) || 0) + 1); });
    if (!wrong.size) return;
    let isMounted = true;
    fetchLessonsFor([...wrong].sort((a, b) => b[1] - a[1]).map(([chapter]) => chapter)).then(found => { if (isMounted) setLessons(found); }, () => {});
    return () => { isMounted = false; };
  }, [questions]);

  const showQuestion = (i: number) => {
    setPart('all');
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-question="${i + 1}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const parts = ([['all', 'All', all], ['wrong', 'Wrong', report.wrong], ['skipped', 'Skipped', report.skipped], ['correct', 'Correct', report.correct]] as const).filter(([id, , count]) => id === 'all' || count);

  const change = before === null ? 0 : percent - before;
  const facts: [string, React.ReactNode][] = [];
  if (report.seconds) facts.push(['Time', inWords(report.seconds)]);
  if (report.seconds && answered) facts.push(['Per question', inWords(Math.round(report.seconds / answered))]);
  if (before !== null) facts.push(['Last time', <span className="inline-flex items-center gap-1">{before}%{change !== 0 && (change > 0 ? <ArrowUp size={15} className={RIGHT} aria-label="better now" /> : <ArrowDown size={15} className={WRONG} aria-label="lower now" />)}</span>]);

  // How each chapter went, when there were several
  const topics = new Map<string, Topic>();
  questions?.forEach(q => {
    if (!q.chosen_option || !q.chapter_name_en) return;
    const topic = topics.get(q.chapter_name_en) || { chapterId: null, subject: q.subject || report.subject, chapter: q.chapter_name_en, done: 0, correct: 0 };
    topics.set(q.chapter_name_en, { ...topic, done: topic.done + 1, correct: topic.correct + (q.is_correct ? 1 : 0) });
  });
  const byChapter = [...topics.values()].sort((a, b) => a.correct / a.done - b.correct / b.done);

  return (
    <div className={`h-[100dvh] overflow-y-auto hide-scrollbar ${PAGE}`} style={TEXT_FONT}>
      <header className="pt-safe-header px-2 flex items-center gap-1">
        <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
        <h1 className="text-base font-semibold">Test report</h1>
        <span className={`ml-auto mr-3 text-xs ${MUTED}`}>{new Date(report.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}</span>
      </header>

      <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-4 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
          <p className={`flex items-center gap-1.5 text-[13px] leading-5 ${MUTED}`}><KindIcon size={15} aria-hidden="true" />{kindName} test • {report.subject}</p>
          <h2 className="mt-1 text-[22px] leading-8 font-semibold tracking-tight"><ReportTitle report={report} className="block" small={`block text-sm leading-6 font-normal tracking-normal ${MUTED}`} /></h2>

          <section className={`mt-5 p-5 ${HERO}`}>
            <div className="flex items-center gap-6">
              <Ring percent={percent} size={120} onHero>
                <span className="text-[30px] leading-9 font-semibold tracking-tight tabular-nums">{percent}%</span>
                <span className="text-xs leading-4 text-white/70 tabular-nums">{report.correct} of {total}</span>
              </Ring>
              <p className="flex-1 min-w-0 text-[22px] leading-8 font-semibold tracking-tight">{verdict(percent)}</p>
            </div>
            <div className="mt-5 space-y-3">
              <SplitBar correct={report.correct} wrong={report.wrong} skipped={report.skipped} onHero />
              <SplitLegend correct={report.correct} wrong={report.wrong} skipped={report.skipped} />
            </div>
          </section>

          {facts.length > 0 && (
            <dl className="mt-3 flex gap-3">
              {facts.map(([name, value]) => (
                <div key={name} className={`flex-1 min-w-0 px-3 py-3.5 flex flex-col-reverse text-center ${PANEL}`}>
                  <dt className={`text-[11px] leading-5 ${MUTED}`}>{name}</dt>
                  <dd className="text-sm leading-6 font-semibold whitespace-nowrap tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          )}

          {onAgain && (
            <button
              type="button"
              disabled={isOpening}
              onClick={async () => { setIsOpening(true); await onAgain(); setIsOpening(false); }}
              className={`mt-4 w-full h-[52px] flex items-center justify-center gap-2 rounded-2xl text-sm font-medium active:scale-[0.98] transition-transform disabled:opacity-60 ${INK}`}
            >
              <RotateCw size={17} aria-hidden="true" />{isOpening ? 'Opening…' : 'Take a new test on this chapter'}
            </button>
          )}

          {onDashboard && (
            <button type="button" onClick={onDashboard} className={`mt-3 w-full h-12 flex items-center justify-center gap-2 rounded-2xl text-sm font-medium active:scale-[0.98] transition-transform ${SOFT}`}>
              <Check size={17} className={RIGHT} aria-hidden="true" />Saved in your Dashboard
            </button>
          )}

          {byChapter.length > 1 && (
            <section className="mt-8">
              <h2 className="mb-1 text-base font-semibold">Chapter by chapter</h2>
              <ul>{byChapter.map(topic => <TopicBar key={topic.chapter} topic={topic} />)}</ul>
            </section>
          )}

          {lessons.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-3 text-base font-semibold">Watch this again</h2>
              <div className="space-y-2.5">{lessons.map(video => <ListCard key={video.id} video={video} onSelect={() => onVideo(video.id)} />)}</div>
            </section>
          )}

          <section className="mt-8">
            <h2 className="mb-3 text-base font-semibold">Your answers</h2>
            {questions?.length ? (
              <>
                <div className="grid grid-cols-8 sm:grid-cols-10 gap-2">
                  {questions.map((q, i) => (
                    <button key={i} type="button" onClick={() => showQuestion(i)} aria-label={`Question ${i + 1}, ${!q.chosen_option ? 'skipped' : q.is_correct ? 'correct' : 'wrong'}`} className={`h-10 rounded-xl text-[13px] font-medium tabular-nums ${!q.chosen_option ? `${SOFT} ${MUTED}` : q.is_correct ? `bg-[#e2f2ec] dark:bg-[#16332a] ${RIGHT}` : `bg-[#fdeae6] dark:bg-[#3a201d] ${WRONG}`}`}>{i + 1}</button>
                  ))}
                </div>
                <div className="my-4 flex gap-2 overflow-x-auto hide-scrollbar">
                  {parts.map(([id, label, count]) => (
                    <button key={id} type="button" aria-pressed={part === id} onClick={() => setPart(id)} className={`h-9 px-4 shrink-0 rounded-full text-xs font-medium tabular-nums ${part === id ? INK : CARD}`}>{label} {count}</button>
                  ))}
                </div>
                <div ref={listRef}><TestReview questions={questions} show={q => belongs(q, part)} /></div>
              </>
            ) : failed ? (
              <button type="button" onClick={() => setRound(round + 1)} className={`w-full p-6 text-sm ${PANEL}`}>The answers could not be loaded. <span className="font-semibold underline">Try again</span></button>
            ) : questions ? (
              <p className={`p-6 text-sm text-center ${PANEL} ${MUTED}`}>No answers were saved for this test.</p>
            ) : (
              <div className="h-40 rounded-2xl bg-[#eceef3] dark:bg-[#1a202c] animate-pulse" />
            )}
          </section>
      </div>
    </div>
  );
};
