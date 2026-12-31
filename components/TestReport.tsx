import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Gauge, RotateCw, Target, Timer, TrendingUp } from 'lucide-react';
import { ListCard } from './HomeFeed';
import { TestReview } from './TestReview';
import { fetchReports, Report } from '../services/examService';
import { fetchLessonsFor, fetchTestReview, ReviewedQuestion } from '../services/libraryService';
import { VideoItem } from '../services/videoService';
import { useBackHandler } from '../hooks/useBackHandler';
import { ACCENT_TEXT, CARD, HERO, MUTED, PAGE, subjectLook, TEXT_FONT, TITLE_FONT } from '../utils/testLook';

const PANEL = `rounded-[24px] ${CARD}`;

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

  const facts: [string, string, typeof Target][] = [
    ['Right out of answered', answered ? `${Math.round((report.correct / answered) * 100)}%` : '–', Target],
    ...(report.seconds ? [['Time taken', inWords(report.seconds), Timer] as [string, string, typeof Target]] : []),
    ...(report.seconds && answered ? [['For one answer', inWords(Math.round(report.seconds / answered)), Gauge] as [string, string, typeof Target]] : []),
    ...(before !== null ? [['Since your last test', percent === before ? `Same, ${before}%` : `${before}% to ${percent}%`, TrendingUp] as [string, string, typeof Target]] : [])
  ];

  return (
    <div className={`h-[100dvh] overflow-y-auto hide-scrollbar ${PAGE}`} style={{ ...TEXT_FONT, ...subjectLook(report.subject) }}>
      <div className={`relative overflow-hidden rounded-b-[36px] ${HERO}`}>
        <span className="absolute -left-20 top-24 w-56 h-56 rounded-full bg-white/[0.07]" aria-hidden="true" />
        <span className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-white/10" aria-hidden="true" />
        <header className="relative pt-safe-header px-2 flex items-center gap-1">
          <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
          <h1 className="text-lg font-bold" style={TITLE_FONT}>Test report</h1>
          <span className="ml-auto mr-3 text-xs font-medium text-white/85">{new Date(report.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}</span>
        </header>
        <div className="relative max-w-2xl mx-auto px-5 pt-3 pb-16 flex flex-col items-center text-center">
          <div className="relative w-40 h-40" role="img" aria-label={`${report.correct} of ${total} marks, ${percent} percent`}>
            <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-hidden="true">
              <circle cx="60" cy="60" r="52" fill="none" strokeWidth="10" stroke="rgba(255,255,255,.2)" />
              {percent > 0 && <circle cx="60" cy="60" r="52" fill="none" strokeWidth="10" stroke="#fff" strokeLinecap="round" strokeDasharray={`${(percent / 100) * turn} ${turn}`} />}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[44px] leading-[46px] font-extrabold tabular-nums" style={TITLE_FONT}>{percent}%</span>
              <span className="text-[13px] font-medium tabular-nums">{report.correct} of {total}</span>
            </div>
          </div>
          <p className="mt-4 text-[26px] leading-8 font-bold" style={TITLE_FONT}>{title}</p>
          <p className="mt-1 max-w-xs text-sm leading-6 text-white/90">{advice}</p>
          <p className="mt-3 max-w-full truncate px-3.5 h-8 leading-8 rounded-full bg-white/20 text-xs font-semibold">{report.subject} • {report.chapter}</p>
        </div>
      </div>

      <div className="relative max-w-2xl mx-auto px-4 sm:px-6 -mt-9 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
          <dl className={`py-4 grid grid-cols-3 text-center shadow-[0_8px_24px_rgba(18,20,28,.08)] ${PANEL}`}>
            {([['Correct', report.correct, 'text-[#0f7a4f] dark:text-[#5fd6a2]'], ['Wrong', report.wrong, 'text-[#c0342b] dark:text-[#ff9a91]'], ['Skipped', report.skipped, MUTED]] as const).map(([name, count, color]) => (
              <div key={name} className="flex flex-col-reverse">
                <dt className={`text-xs leading-5 ${MUTED}`}>{name}</dt>
                <dd className={`text-[30px] leading-9 font-bold tabular-nums ${color}`} style={TITLE_FONT}>{count}</dd>
              </div>
            ))}
          </dl>

          <dl className="mt-3 grid grid-cols-2 gap-3">
            {facts.map(([name, value, Icon], i) => (
              <div key={name} className={`p-4 ${PANEL} ${facts.length % 2 && i === facts.length - 1 ? 'col-span-2' : ''}`}>
                <Icon size={20} className={ACCENT_TEXT} aria-hidden="true" />
                <dd className="mt-2 text-lg leading-6 font-bold tabular-nums" style={TITLE_FONT}>{value}</dd>
                <dt className={`text-xs leading-5 ${MUTED}`}>{name}</dt>
              </div>
            ))}
          </dl>

          {onAgain && (
            <button
              type="button"
              disabled={isOpening}
              onClick={async () => { setIsOpening(true); await onAgain(); setIsOpening(false); }}
              className="mt-4 w-full h-[52px] flex items-center justify-center gap-2 rounded-full bg-[var(--main)] text-white text-[15px] font-semibold active:scale-[0.98] transition-transform disabled:opacity-60"
            >
              <RotateCw size={17} aria-hidden="true" />{isOpening ? 'Opening…' : 'Take a new test on this chapter'}
            </button>
          )}

          {lessons.length > 0 && (
            <section className="mt-7">
              <h2 className="mb-3 text-xl font-bold" style={TITLE_FONT}>Watch this again</h2>
              <div className="space-y-2.5">{lessons.map(video => <ListCard key={video.id} video={video} onSelect={() => onVideo(video.id)} />)}</div>
            </section>
          )}

          <section className="mt-7">
            <h2 className="mb-3 text-xl font-bold" style={TITLE_FONT}>Your answers</h2>
            {questions?.length ? (
              <>
                <div className="grid grid-cols-8 sm:grid-cols-10 gap-2">
                  {questions.map((q, i) => (
                    <button key={i} type="button" onClick={() => showQuestion(i)} aria-label={`Question ${i + 1}, ${!q.chosen_option ? 'skipped' : q.is_correct ? 'correct' : 'wrong'}`} className="h-10 rounded-xl text-[13px] font-semibold text-white tabular-nums" style={{ background: !q.chosen_option ? '#66727f' : q.is_correct ? '#0f7a4f' : '#c0342b' }}>{i + 1}</button>
                  ))}
                </div>
                <div className="my-4 flex gap-2 overflow-x-auto hide-scrollbar">
                  {parts.map(([id, label, count]) => (
                    <button key={id} type="button" aria-pressed={part === id} onClick={() => setPart(id)} className={`h-10 px-4 shrink-0 rounded-full text-[13px] font-semibold tabular-nums ${part === id ? 'bg-[#12141c] text-white dark:bg-white dark:text-[#12141c]' : CARD}`}>{label} {count}</button>
                  ))}
                </div>
                <div ref={listRef}><TestReview questions={questions} show={q => belongs(q, part)} /></div>
              </>
            ) : failed ? (
              <button type="button" onClick={() => setRound(round + 1)} className={`w-full p-6 text-sm ${PANEL}`}>The answers could not be loaded. <span className="font-semibold underline">Try again</span></button>
            ) : questions ? (
              <p className={`p-6 text-sm text-center ${PANEL} ${MUTED}`}>No answers were saved for this test.</p>
            ) : (
              <div className="h-40 rounded-[24px] bg-[#e3e6ef] dark:bg-[#161b27] animate-pulse" />
            )}
          </section>
      </div>
    </div>
  );
};
