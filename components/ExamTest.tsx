import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Bookmark, Clock, LayoutGrid, Languages, ListChecks, Repeat2, ShieldCheck, Timer, X } from 'lucide-react';
import { ExitTestSheet } from './ExitTestSheet';
import { MathText } from './MathText';
import { SubjectArt, SUBJECTS_DATA } from './PracticeScreen';
import { OptionDiagram, QuestionDiagram } from './QuestionDiagram';
import { TestCountdown } from './TestCountdown';
import { checkExam, dropExam, ExamPaper, keepExam, Option, Report, saveExam, secondsLeft } from '../services/examService';
import { ReviewedQuestion } from '../services/libraryService';
import { useBackHandler } from '../hooks/useBackHandler';
import { ACCENT_TEXT, CARD, HERO, MUTED, PAGE, subjectLook, TEXT_FONT, TITLE_FONT } from '../utils/testLook';

const OPTIONS: Option[] = ['A', 'B', 'C', 'D'];
const LAST_MINUTES = 5 * 60;
const PRIMARY = 'bg-[var(--main)] text-white font-semibold active:scale-[0.98] transition-transform disabled:opacity-60';
const PLAIN = 'bg-[#eceef5] text-[#12141c] dark:bg-[#232a3a] dark:text-white font-semibold active:scale-[0.98] transition-transform disabled:opacity-40';

const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

const Rule: React.FC<{ icon: React.ReactNode; title: string; text: string }> = ({ icon, title, text }) => (
  <li className="flex gap-3.5">
    <span className={`w-10 h-10 shrink-0 rounded-2xl flex items-center justify-center bg-[var(--soft)] dark:bg-[#232a3a] ${ACCENT_TEXT}`}>{icon}</span>
    <span className="min-w-0">
      <span className="block text-sm leading-6 font-semibold">{title}</span>
      <span className={`block text-xs leading-5 ${MUTED}`}>{text}</span>
    </span>
  </li>
);

const Sheet: React.FC<{ open: boolean; label: string; onClose: () => void; children: React.ReactNode }> = ({ open, label, onClose, children }) => (
  <div className={`exit-sheet fixed inset-0 z-[70] ${open ? 'is-open' : ''}`}>
    <div className="exit-sheet-shade absolute inset-0 bg-black/40" onClick={onClose} />
    <div role="dialog" aria-modal="true" aria-label={label} className="exit-sheet-card absolute inset-x-0 bottom-0 mx-auto max-w-xl max-h-[80dvh] flex flex-col rounded-t-3xl bg-white text-[#12141c] dark:bg-[#161b27] dark:text-white shadow-xl pb-[env(safe-area-inset-bottom)]" style={TEXT_FONT}>
      <div className="shrink-0 flex items-center justify-between pl-5 pr-3 pt-4 pb-1">
        <h2 className="text-xl font-bold" style={TITLE_FONT}>{label}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="w-11 h-11 rounded-full flex items-center justify-center"><X size={22} /></button>
      </div>
      {children}
    </div>
  </div>
);

/** A test like a real exam: rules, a clock that runs down, answers that can be changed, and no word about right or wrong before the end. */
export const ExamTest: React.FC<{
  paper: ExamPaper;
  defaultLanguage?: 'Hindi' | 'English';
  onLeave: () => void;
  onDone: (report: Report, questions: ReviewedQuestion[]) => void;
}> = ({ paper: first, defaultLanguage, onLeave, onDone }) => {
  const [paper, setPaper] = useState(first);
  const [index, setIndex] = useState(() => (first.startedAt ? first.seen[first.seen.length - 1] || 0 : 0));
  const [left, setLeft] = useState(() => secondsLeft(first));
  const [isCounting, setIsCounting] = useState(false);
  const [sheet, setSheet] = useState<'all' | 'submit' | 'exit' | null>(null);
  const [saving, setSaving] = useState<'no' | 'busy' | 'failed'>('no');
  const [isHindi, setIsHindi] = useState(() => {
    const saved = localStorage.getItem('raftaar-language');
    return saved ? ['Hindi', 'hi'].includes(saved) : defaultLanguage === 'Hindi';
  });
  const bodyRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const handedIn = useRef<ReturnType<typeof checkExam> | null>(null);

  const { questions, answers, marked, seen, startedAt } = paper;
  const question = questions[index];
  const answered = Object.keys(answers).length;
  const isRunning = startedAt !== null;

  const change = (part: Partial<ExamPaper>) => {
    const next = { ...paper, ...part };
    setPaper(next);
    keepExam(next);
  };

  const submit = async () => {
    if (saving === 'busy') return;
    setSheet(null);
    setSaving('busy');
    handedIn.current ??= checkExam(paper); // the time of the first try counts
    if (!(await saveExam(paper, handedIn.current.report))) {
      setSaving('failed');
      return;
    }
    dropExam();
    onDone(handedIn.current.report, handedIn.current.questions);
  };

  useEffect(() => {
    if (!isRunning) return;
    const tick = () => setLeft(secondsLeft(paper));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isRunning, startedAt]);

  useEffect(() => {
    if (isRunning && left === 0 && saving === 'no') submit(); // time is up
  }, [isRunning, left, saving]);

  // The number of this question stays in the middle of the line of numbers
  useEffect(() => {
    const strip = stripRef.current;
    const number = strip?.children[index] as HTMLElement | undefined;
    if (strip && number) strip.scrollTo({ left: number.offsetLeft - strip.offsetLeft - strip.clientWidth / 2 + number.offsetWidth / 2, behavior: 'smooth' });
  }, [index, isRunning, saving]);

  useBackHandler(() => {
    if (saving === 'busy') return true;
    if (sheet) setSheet(null);
    else if (isRunning && saving === 'no') setSheet('exit');
    else leave();
    return true;
  });

  const leave = () => {
    if (!isRunning) dropExam(); // nothing was started
    onLeave();
  };
  const start = () => {
    setIsCounting(false);
    change({ startedAt: Date.now() });
  };
  const go = (to: number) => {
    setIndex(to);
    setSheet(null);
    change({ seen: [...seen.filter(i => i !== to), to] });
    bodyRef.current?.scrollTo({ top: 0 });
  };
  const choose = (option: Option) => change({ answers: { ...answers, [index]: option } });
  const clear = () => {
    const { [index]: _, ...rest } = answers;
    change({ answers: rest });
  };
  const mark = () => change({ marked: marked.includes(index) ? marked.filter(i => i !== index) : [...marked, index] });
  const switchLanguage = () => {
    localStorage.setItem('raftaar-language', isHindi ? 'English' : 'Hindi');
    setIsHindi(!isHindi);
  };
  const text = (field: string): string => {
    const q = question as any;
    return (isHindi ? q[`${field}_hi`] || q[`${field}_en`] : q[`${field}_en`] || q[`${field}_hi`]) || '';
  };

  const look = subjectLook(paper.subject);
  const languageButton = (onHero: boolean) => (
    <button type="button" onClick={switchLanguage} className={`h-10 px-3.5 shrink-0 flex items-center gap-2 rounded-full text-xs font-semibold ${onHero ? 'bg-white/20 text-white' : 'bg-[#eceef5] dark:bg-[#232a3a]'}`}>
      <Languages size={16} aria-hidden="true" />{isHindi ? 'English' : 'हिन्दी'}
    </button>
  );

  // ---------- Before the start ----------
  if (!isRunning) {
    const art = SUBJECTS_DATA.find(s => s.id.toLowerCase() === paper.subject.toLowerCase());
    return (
      <div className={`relative h-[100dvh] flex flex-col ${PAGE}`} style={{ ...TEXT_FONT, ...look }}>
        {isCounting && <TestCountdown title={paper.chapter} onDone={start} />}
        <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar">
          <div className={`relative overflow-hidden rounded-b-[32px] ${HERO}`}>
            <span className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-white/10" aria-hidden="true" />
            {art && <svg viewBox="-4 -4 68 74" className="absolute right-6 bottom-14 w-[76px] opacity-25" aria-hidden="true"><SubjectArt id={art.id} color="#ffffff" light="rgba(255,255,255,.55)" /></svg>}
            <header className="relative pt-safe-header px-2 flex items-center">
              <button type="button" onClick={leave} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
              <span className="ml-auto mr-2">{languageButton(true)}</span>
            </header>
            <div className="relative max-w-xl mx-auto px-5 pt-3 pb-16">
              <p className="text-sm font-medium text-white/85">{paper.subject} chapter test</p>
              <h1 className="mt-1 text-[clamp(1.75rem,8vw,2.2rem)] leading-[1.15] font-bold" style={TITLE_FONT}>{paper.chapter}</h1>
            </div>
          </div>
          <div className="relative max-w-xl mx-auto px-5 -mt-10 pb-6">
            <dl className={`py-4 grid grid-cols-3 rounded-[24px] text-center shadow-[0_8px_24px_rgba(18,20,28,.08)] ${CARD}`}>
              {[['Questions', questions.length], ['Minutes', paper.minutes], ['Marks', questions.length]].map(([name, value]) => (
                <div key={name} className="flex flex-col-reverse">
                  <dt className={`text-xs leading-5 ${MUTED}`}>{name}</dt>
                  <dd className={`text-[28px] leading-8 font-bold tabular-nums ${ACCENT_TEXT}`} style={TITLE_FONT}>{value}</dd>
                </div>
              ))}
            </dl>
            <h2 className="mt-7 mb-4 text-xl font-bold" style={TITLE_FONT}>Before you start</h2>
            <ul className="space-y-4">
              <Rule icon={<Timer size={20} />} title="The clock does not stop" text="It keeps running if you leave. When the time is up, the test is submitted on its own." />
              <Rule icon={<Repeat2 size={20} />} title="You can change your answer" text="Right and wrong answers are shown only after you submit." />
              <Rule icon={<ListChecks size={20} />} title="1 mark for each right answer" text="No marks are cut for a wrong one, so try every question." />
              <Rule icon={<ShieldCheck size={20} />} title="Your answers are saved" text="If the app closes, open All Tests again and go on." />
            </ul>
          </div>
        </div>
        <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => setIsCounting(true)} className={`block w-full max-w-xl mx-auto h-[54px] rounded-full text-base ${PRIMARY}`}>Start test</button>
        </div>
      </div>
    );
  }

  // ---------- Handing in ----------
  if (saving !== 'no') {
    return (
      <div className={`h-[100dvh] px-8 flex flex-col items-center justify-center gap-3 text-center ${PAGE}`} style={{ ...TEXT_FONT, ...look }} role="status">
        {saving === 'busy' ? (
          <>
            <span className="w-10 h-10 rounded-full border-4 border-[var(--main)] border-t-transparent animate-spin" />
            <p className="text-lg font-semibold" style={TITLE_FONT}>{left === 0 ? 'Time is up. Making your report…' : 'Making your report…'}</p>
          </>
        ) : (
          <>
            <p className="text-xl font-bold" style={TITLE_FONT}>Your test could not be saved</p>
            <p className={`text-sm leading-6 max-w-xs ${MUTED}`}>Your answers are safe on this phone. Check your internet and submit again.</p>
            <button type="button" onClick={submit} className={`mt-3 h-12 px-8 rounded-full text-sm ${PRIMARY}`}>Submit again</button>
            <button type="button" onClick={leave} className={`h-11 px-6 text-sm ${MUTED}`}>Later</button>
          </>
        )}
      </div>
    );
  }

  // ---------- The questions ----------
  const isMarked = marked.includes(index);
  const isLast = index === questions.length - 1;
  const hasOptionDiagram = Boolean(question.option_diagram_url && String(question.option_diagram_url).trim());
  const numberLook = (i: number) =>
    answers[i] ? 'bg-[var(--main)] text-white'
      : seen.includes(i) ? 'bg-[#ffe7bf] text-[#6b3e00] dark:bg-[#4a3512] dark:text-[#ffd48a]'
      : `bg-[#eceef5] dark:bg-[#232a3a] ${MUTED}`;
  const numberButton = (i: number, size: string) => (
    <button key={i} type="button" onClick={() => go(i)} aria-current={i === index ? 'true' : undefined} aria-label={`Question ${i + 1}${answers[i] ? ', answered' : ''}${marked.includes(i) ? ', marked' : ''}`} className={`relative shrink-0 rounded-2xl text-sm font-semibold tabular-nums ${size} ${numberLook(i)} ${i === index ? 'ring-2 ring-inset ring-[#12141c] dark:ring-white' : ''}`}>
      {i + 1}
      {marked.includes(i) && <Bookmark size={14} fill="currentColor" className="absolute -top-1 right-0 text-[#c26a00] dark:text-[#ffc15c]" />}
    </button>
  );

  return (
    <div className={`relative h-[100dvh] flex flex-col ${PAGE}`} style={{ ...TEXT_FONT, ...look }}>
      <header className={`shrink-0 pt-safe-header pb-4 rounded-b-[28px] ${HERO}`}>
        <div className="max-w-2xl mx-auto px-2 flex items-center gap-1">
          <button type="button" onClick={() => setSheet('exit')} aria-label="Leave the test" className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
          <p className="flex-1 min-w-0 truncate text-[17px] font-semibold" style={TITLE_FONT}>{paper.chapter}</p>
          <button type="button" onClick={() => setSheet('submit')} className="mr-2 h-10 px-5 shrink-0 rounded-full bg-white text-[var(--deep)] text-sm font-semibold active:scale-[0.97] transition-transform">Submit</button>
        </div>
        <div className="max-w-2xl mx-auto mt-2 px-5 flex items-end gap-5">
          <div role="timer" aria-label={`${Math.ceil(left / 60)} minutes left`} className={`flex items-center gap-2 text-[30px] leading-8 font-bold tabular-nums ${left <= LAST_MINUTES ? 'px-3 -ml-1 rounded-full bg-white text-[#b3261e]' : ''}`} style={TITLE_FONT}>
            <Clock size={20} strokeWidth={2.4} aria-hidden="true" />{clock(left)}
          </div>
          <div className="flex-1 pb-1">
            <p className="text-right text-xs leading-5 font-medium tabular-nums">{answered} of {questions.length} answered</p>
            <div className="h-1.5 rounded-full bg-white/25 overflow-hidden" aria-hidden="true">
              <div className="h-full rounded-full bg-white transition-[width] duration-300" style={{ width: `${(answered / questions.length) * 100}%` }} />
            </div>
          </div>
        </div>
      </header>

      <div className="shrink-0 w-full max-w-2xl mx-auto pt-3 pl-4 flex items-center gap-2">
        <button type="button" onClick={() => setSheet('all')} aria-haspopup="dialog" aria-label="All questions" className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center ${CARD}`}><LayoutGrid size={20} aria-hidden="true" /></button>
        <div ref={stripRef} className="flex-1 min-w-0 py-1 pr-4 flex gap-2 overflow-x-auto overscroll-x-contain hide-scrollbar">{questions.map((_, i) => numberButton(i, 'w-11 h-11'))}</div>
      </div>

      <div ref={bodyRef} className="flex-1 min-h-0 overflow-y-auto hide-scrollbar px-4 pt-3 pb-6">
        <div className="max-w-2xl mx-auto">
          <section className={`p-4 sm:p-5 rounded-[24px] ${CARD}`}>
            <div className="flex items-center gap-1">
              <h2 className={`mr-auto whitespace-nowrap text-lg font-bold tabular-nums ${ACCENT_TEXT}`} style={TITLE_FONT}>Question {index + 1}</h2>
              <button type="button" onClick={mark} aria-pressed={isMarked} aria-label={isMarked ? 'Marked to check again' : 'Mark to check again'} className={`h-11 px-2.5 flex items-center gap-1.5 text-xs font-semibold ${isMarked ? 'text-[#a35c00] dark:text-[#ffc15c]' : MUTED}`}>
                <Bookmark size={18} fill={isMarked ? 'currentColor' : 'none'} aria-hidden="true" /><span className="max-[359px]:hidden">{isMarked ? 'Marked' : 'Mark'}</span>
              </button>
              {languageButton(false)}
            </div>
            <div className="mt-3 text-[17px] leading-[1.7] font-medium break-words"><MathText text={text('question_text')} /></div>
            <QuestionDiagram diagramSvg={question.diagram_svg} diagramUrl={question.diagram_url} alt="Question diagram" />
            <OptionDiagram optionDiagramUrl={question.option_diagram_url} />
          </section>

          <div role="radiogroup" aria-label="Answers" className="mt-3 space-y-2.5">
            {OPTIONS.map(option => {
              const isChosen = answers[index] === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={isChosen}
                  onClick={() => choose(option)}
                  className={`w-full min-h-[60px] pl-2.5 pr-4 py-2.5 flex items-center gap-3.5 rounded-[20px] text-left transition-colors ${isChosen ? 'bg-[var(--main)] text-white' : CARD}`}
                >
                  <span className={`w-10 h-10 shrink-0 rounded-[14px] flex items-center justify-center text-lg font-bold ${isChosen ? 'bg-white text-[var(--main)]' : `bg-[var(--soft)] dark:bg-[#232a3a] ${ACCENT_TEXT}`}`} style={TITLE_FONT}>{option}</span>
                  <span className="flex-1 min-w-0 text-[15px] leading-6 font-medium break-words"><MathText text={hasOptionDiagram ? `Figure (${option})` : text(`option_${option.toLowerCase()}`)} /></span>
                </button>
              );
            })}
          </div>
          {answers[index] && <button type="button" onClick={clear} className={`mt-1 h-11 px-3 block ml-auto text-sm font-medium ${MUTED}`}>Clear answer</button>}
        </div>
      </div>

      <div className={`shrink-0 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] rounded-t-[26px] shadow-[0_-6px_20px_rgba(18,20,28,.06)] ${CARD}`}>
        <div className="max-w-2xl mx-auto flex gap-3">
          <button type="button" onClick={() => go(index - 1)} disabled={!index} aria-label="Previous question" className={`w-[52px] h-[52px] shrink-0 rounded-full flex items-center justify-center ${PLAIN}`}><ArrowLeft size={22} /></button>
          <button type="button" onClick={() => (isLast ? setSheet('submit') : go(index + 1))} className={`flex-1 h-[52px] flex items-center justify-center gap-2 rounded-full text-base ${PRIMARY}`}>{isLast ? 'Finish' : answers[index] ? 'Save & Next' : 'Next'}<ArrowRight size={20} aria-hidden="true" /></button>
        </div>
      </div>

      <Sheet open={sheet === 'all'} label="All questions" onClose={() => setSheet(null)}>
        <div className={`px-5 pb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs ${MUTED}`}>
          {[['bg-[var(--main)]', `${answered} answered`], ['bg-[#e8a33d]', `${seen.filter(i => !answers[i]).length} not answered`], ['bg-[#c9cedb] dark:bg-[#4a5368]', `${questions.length - new Set([...seen, ...Object.keys(answers).map(Number)]).size} not opened`]].map(([dot, label]) => (
            <span key={label} className="flex items-center gap-1.5"><span className={`w-2.5 h-2.5 rounded-full ${dot}`} />{label}</span>
          ))}
          <span className="flex items-center gap-1"><Bookmark size={12} fill="currentColor" className="text-[#a35c00] dark:text-[#f5c26b]" />{marked.length} marked</span>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pt-1 pb-6 grid grid-cols-6 sm:grid-cols-8 gap-2.5">
          {questions.map((_, i) => numberButton(i, 'h-11'))}
        </div>
      </Sheet>

      <Sheet open={sheet === 'submit'} label="Submit the test?" onClose={() => setSheet(null)}>
        <div className="px-5 pb-5">
          <dl className="mt-2 divide-y divide-[#eceef5] dark:divide-[#232a3a] text-sm">
            {[['Answered', answered], ['Not answered', questions.length - answered], ['Marked to check again', marked.length], ['Time left', clock(left)]].map(([name, value]) => (
              <div key={name} className="py-3 flex justify-between"><dt className={MUTED}>{name}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>
            ))}
          </dl>
          <p className={`mt-2 text-xs leading-5 ${MUTED}`}>You cannot change your answers after this.</p>
          <div className="mt-4 flex gap-3">
            <button type="button" onClick={() => setSheet(null)} className={`flex-1 h-12 rounded-full text-sm ${PLAIN}`}>Continue</button>
            <button type="button" onClick={submit} className={`flex-1 h-12 rounded-full text-sm ${PRIMARY}`}>Submit</button>
          </div>
        </div>
      </Sheet>

      <ExitTestSheet open={sheet === 'exit'} note="Your answers are saved, but the clock keeps running. You can go on from All Tests." onExit={leave} onStay={() => setSheet(null)} />
    </div>
  );
};
