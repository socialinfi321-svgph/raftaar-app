import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RotateCw } from 'lucide-react';
import { ListCard } from './HomeFeed';
import { CARD_FONT, FONT } from './PracticeScreen';
import { TestReview } from './TestReview';
import { fetchReports, Report } from '../services/examService';
import { fetchLessonsFor, fetchTestReview, ReviewedQuestion } from '../services/libraryService';
import { VideoItem } from '../services/videoService';
import { useBackHandler } from '../hooks/useBackHandler';

const MUTED = 'text-[#4f586b] dark:text-slate-400';
const PANEL = 'rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800';
const RIGHT = '#1f8f6b';
const WRONG = '#c9473f';
const SKIPPED = '#9aa5b5';

type Part = 'all' | 'wrong' | 'skipped' | 'correct';
const belongs = (q: ReviewedQuestion, part: Part) =>
  part === 'all' || (part === 'skipped' ? !q.chosen_option : part === 'correct' ? q.is_correct === true : q.is_correct === false);

const words = (percent: number) =>
  percent >= 80 ? ['Excellent work', 'You know this chapter well.']
    : percent >= 60 ? ['Good work', 'Go through your mistakes once and you are ready.']
    : percent >= 33 ? ['Keep going', 'Revise the questions you got wrong, then try again.']
    : ['This chapter needs more time', 'Watch the lesson again and read the solutions below.'];

const inWords = (seconds: number) => (seconds < 60 ? `${seconds} sec` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} sec` : ''}`);

/** What a finished test says: marks, time, change since the last one, every question with its solution, and lessons for the mistakes. */
export const TestReport: React.FC<{
  report: Report;
  questions?: ReviewedQuestion[]; // of a test from before they are loaded here
  onClose: () => void;
  onVideo: (id: string) => void;
  onAgain?: () => Promise<void>;
}> = ({ report, questions: given, onClose, onVideo, onAgain }) => {
  const [questions, setQuestions] = useState<ReviewedQuestion[] | null>(given || null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [part, setPart] = useState<Part>('all');
  const [before, setBefore] = useState<number | null>(null);
  const [lessons, setLessons] = useState<VideoItem[]>([]);
  const [isOpening, setIsOpening] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  useBackHandler(() => { onClose(); return true; });

  const total = report.correct + report.wrong + report.skipped;
  const percent = total ? Math.round((report.correct / total) * 100) : 0;
  const answered = report.correct + report.wrong;
  const [title, advice] = words(percent);

  useEffect(() => {
    if (questions) return;
    let isMounted = true;
    setFailed(false);
    fetchTestReview(report.id).then(found => { if (isMounted) setQuestions(found); }, () => { if (isMounted) setFailed(true); });
    return () => { isMounted = false; };
  }, [round]);

  useEffect(() => {
    let isMounted = true;
    if (report.chapterId) fetchReports().then(all => {
      const last = all.find(r => r.chapterId === report.chapterId && r.id !== report.id && r.at < report.at);
      const count = last ? last.correct + last.wrong + last.skipped : 0;
      if (isMounted && last && count) setBefore(Math.round((last.correct / count) * 100));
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

  const turn = 2 * Math.PI * 52;
  const shares = [[report.correct, RIGHT], [report.wrong, WRONG], [report.skipped, SKIPPED]] as const;
  let from = 0;
  const parts = ([['all', 'All', total], ['wrong', 'Wrong', report.wrong], ['skipped', 'Skipped', report.skipped], ['correct', 'Correct', report.correct]] as const).filter(([id, , count]) => id === 'all' || count);

  return (
    <div className="h-[100dvh] flex flex-col bg-slate-50 text-[#0b0d12] dark:bg-slate-950 dark:text-white" style={CARD_FONT}>
      <header className="shrink-0 pt-safe-header pb-1 px-2 flex items-center gap-1">
        <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
        <h1 className="min-w-0 truncate text-base font-bold" style={FONT}>Test report</h1>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-1 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
          <section className={`p-5 ${PANEL}`}>
            <p className={`text-xs leading-5 ${MUTED}`}>{report.subject} • {new Date(report.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}</p>
            <h2 className="text-lg leading-6 font-bold" style={FONT}>{report.chapter}</h2>
            <div className="mt-5 flex items-center gap-5">
              <div className="relative w-32 h-32 shrink-0" role="img" aria-label={`${report.correct} of ${total} marks, ${percent} percent`}>
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-hidden="true">
                  <circle cx="60" cy="60" r="52" fill="none" strokeWidth="11" className="stroke-slate-100 dark:stroke-slate-800" />
                  {total > 0 && shares.map(([count, color]) => {
                    const length = (count / total) * turn;
                    const piece = count ? <circle key={color} cx="60" cy="60" r="52" fill="none" strokeWidth="11" stroke={color} strokeDasharray={`${Math.max(length - 2, 1)} ${turn}`} strokeDashoffset={-from} /> : null;
                    from += length;
                    return piece;
                  })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[28px] leading-8 font-bold tabular-nums" style={FONT}>{report.correct}<span className={`text-base font-semibold ${MUTED}`}>/{total}</span></span>
                  <span className={`text-xs ${MUTED}`}>{percent}%</span>
                </div>
              </div>
              <ul className="flex-1 min-w-0 space-y-2 text-sm">
                {([['Correct', report.correct, RIGHT], ['Wrong', report.wrong, WRONG], ['Skipped', report.skipped, SKIPPED]] as const).map(([name, count, color]) => (
                  <li key={name} className="flex items-center gap-2.5">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />
                    <span className={MUTED}>{name}</span>
                    <span className="ml-auto font-bold tabular-nums">{count}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="mt-5 text-base font-bold" style={FONT}>{title}</p>
            <p className={`text-sm leading-6 ${MUTED}`}>{advice}</p>
          </section>

          <dl className={`mt-3 px-5 divide-y divide-slate-100 dark:divide-slate-800 text-sm ${PANEL}`}>
            {[
              ['Right out of what you answered', answered ? `${Math.round((report.correct / answered) * 100)}%` : 'Nothing answered'],
              ...(report.seconds ? [['Time taken', inWords(report.seconds)]] : []),
              ...(report.seconds && answered ? [['Average for one answer', inWords(Math.round(report.seconds / answered))]] : []),
              ...(before !== null ? [['Since your last test', percent === before ? `Same, ${before}%` : `${percent > before ? 'Up' : 'Down'} from ${before}% to ${percent}%`]] : [])
            ].map(([name, value]) => (
              <div key={name} className="py-3.5 flex justify-between gap-4"><dt className={MUTED}>{name}</dt><dd className="font-semibold text-right tabular-nums">{value}</dd></div>
            ))}
          </dl>

          {onAgain && (
            <button
              type="button"
              disabled={isOpening}
              onClick={async () => { setIsOpening(true); await onAgain(); setIsOpening(false); }}
              className="mt-3 w-full h-12 flex items-center justify-center gap-2 rounded-2xl bg-brand-600 active:bg-brand-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              <RotateCw size={17} aria-hidden="true" />{isOpening ? 'Opening…' : 'Take a new test on this chapter'}
            </button>
          )}

          {lessons.length > 0 && (
            <section className="mt-7">
              <h2 className="mb-3 text-base font-bold" style={FONT}>Watch this again</h2>
              <div className="space-y-2.5">{lessons.map(video => <ListCard key={video.id} video={video} onSelect={() => onVideo(video.id)} />)}</div>
            </section>
          )}

          <section className="mt-7">
            <h2 className="mb-3 text-base font-bold" style={FONT}>Your answers</h2>
            {questions?.length ? (
              <>
                <div className="grid grid-cols-8 sm:grid-cols-10 gap-2">
                  {questions.map((q, i) => (
                    <button key={i} type="button" onClick={() => showQuestion(i)} aria-label={`Question ${i + 1}, ${!q.chosen_option ? 'skipped' : q.is_correct ? 'correct' : 'wrong'}`} className="h-10 rounded-lg text-xs font-bold text-white tabular-nums" style={{ background: !q.chosen_option ? '#66727f' : q.is_correct ? '#187a5b' : WRONG }}>{i + 1}</button>
                  ))}
                </div>
                <div className="my-4 flex gap-2 overflow-x-auto hide-scrollbar">
                  {parts.map(([id, label, count]) => (
                    <button key={id} type="button" aria-pressed={part === id} onClick={() => setPart(id)} className={`h-10 px-4 shrink-0 rounded-full border text-xs font-semibold tabular-nums ${part === id ? 'bg-brand-600 border-brand-600 text-white' : 'bg-white border-slate-200 dark:bg-slate-900 dark:border-slate-800'}`}>{label} {count}</button>
                  ))}
                </div>
                <div ref={listRef}><TestReview questions={questions} show={q => belongs(q, part)} /></div>
              </>
            ) : failed ? (
              <button type="button" onClick={() => setRound(round + 1)} className={`w-full p-6 text-sm ${PANEL}`}>The answers could not be loaded. <span className="font-semibold underline">Try again</span></button>
            ) : questions ? (
              <p className={`p-6 text-sm text-center ${PANEL} ${MUTED}`}>No answers were saved for this test.</p>
            ) : (
              <div className="h-40 rounded-3xl bg-slate-200/70 dark:bg-slate-900 animate-pulse" />
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
