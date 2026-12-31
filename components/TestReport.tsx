import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RotateCw } from 'lucide-react';
import { ListCard } from './HomeFeed';
import { TestReview } from './TestReview';
import { fetchReports, Report } from '../services/examService';
import { fetchLessonsFor, fetchTestReview, ReviewedQuestion } from '../services/libraryService';
import { VideoItem } from '../services/videoService';
import { useBackHandler } from '../hooks/useBackHandler';
import { CARD, INK, MUTED, PAGE, RIGHT, TEXT_FONT, WRONG } from '../utils/testLook';

const PANEL = `rounded-2xl ${CARD}`;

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
  const parts = ([['all', 'All', total], ['wrong', 'Wrong', report.wrong], ['skipped', 'Skipped', report.skipped], ['correct', 'Correct', report.correct]] as const).filter(([id, , count]) => id === 'all' || count);

  const facts = [
    ['Right out of answered', answered ? `${Math.round((report.correct / answered) * 100)}%` : '–'],
    ...(report.seconds ? [['Time taken', inWords(report.seconds)]] : []),
    ...(report.seconds && answered ? [['Average for one answer', inWords(Math.round(report.seconds / answered))]] : []),
    ...(before !== null ? [['Since your last test', percent === before ? `Same, ${before}%` : `${before}% to ${percent}%`]] : [])
  ];

  return (
    <div className={`h-[100dvh] overflow-y-auto hide-scrollbar ${PAGE}`} style={TEXT_FONT}>
      <header className="pt-safe-header px-2 flex items-center gap-1">
        <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
        <h1 className="text-base font-semibold">Test report</h1>
        <span className={`ml-auto mr-3 text-xs ${MUTED}`}>{new Date(report.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}</span>
      </header>

      <div className="max-w-2xl mx-auto px-4 sm:px-6 pt-4 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
          <p className={`text-[13px] leading-5 ${MUTED}`}>{report.subject}</p>
          <h2 className="text-[22px] leading-8 font-semibold tracking-tight">{report.chapter}</h2>

          <section className={`mt-5 p-5 ${PANEL}`}>
            <div className="flex items-center gap-6">
              <div className="relative w-[116px] h-[116px] shrink-0" role="img" aria-label={`${report.correct} of ${total} marks, ${percent} percent`}>
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-hidden="true">
                  <circle cx="60" cy="60" r="52" fill="none" strokeWidth="6" className="stroke-[#eceef3] dark:stroke-[#252b38]" />
                  {percent > 0 && <circle cx="60" cy="60" r="52" fill="none" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(percent / 100) * turn} ${turn}`} className="stroke-[#14161d] dark:stroke-[#eceef3]" />}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[28px] leading-8 font-semibold tracking-tight tabular-nums">{percent}%</span>
                  <span className={`text-xs tabular-nums ${MUTED}`}>{report.correct} of {total}</span>
                </div>
              </div>
              <dl className="flex-1 min-w-0 space-y-2.5 text-sm">
                {([['Correct', report.correct, RIGHT], ['Wrong', report.wrong, WRONG], ['Skipped', report.skipped, '']] as const).map(([name, count, color]) => (
                  <div key={name} className="flex justify-between"><dt className={MUTED}>{name}</dt><dd className={`font-semibold tabular-nums ${color}`}>{count}</dd></div>
                ))}
              </dl>
            </div>
            <p className="mt-5 text-[15px] leading-6 font-semibold">{title}</p>
            <p className={`text-[13px] leading-6 ${MUTED}`}>{advice}</p>
          </section>

          <dl className={`mt-3 px-5 divide-y divide-[#eef0f4] dark:divide-[#212734] text-[13px] ${PANEL}`}>
            {facts.map(([name, value]) => (
              <div key={name} className="py-3.5 flex justify-between gap-4"><dt className={MUTED}>{name}</dt><dd className="font-semibold text-right tabular-nums">{value}</dd></div>
            ))}
          </dl>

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
                    <button key={i} type="button" onClick={() => showQuestion(i)} aria-label={`Question ${i + 1}, ${!q.chosen_option ? 'skipped' : q.is_correct ? 'correct' : 'wrong'}`} className={`h-10 rounded-xl text-[13px] font-medium tabular-nums ${CARD} ${!q.chosen_option ? MUTED : q.is_correct ? RIGHT : WRONG}`}>{i + 1}</button>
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
