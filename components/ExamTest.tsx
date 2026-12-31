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
import { CARD, INK, LINE, MUTED, PAGE, SOFT, TEXT_FONT } from '../utils/testLook';

const OPTIONS: Option[] = ['A', 'B', 'C', 'D'];
const LAST_MINUTES = 5 * 60;
const PRIMARY = `font-medium active:scale-[0.98] transition-transform disabled:opacity-60 ${INK}`;
const PLAIN = `font-medium active:scale-[0.98] transition-transform disabled:opacity-40 ${SOFT}`;

const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

const Rule: React.FC<{ icon: React.ReactNode; title: string; text: string }> = ({ icon, title, text }) => (
  <li className="flex gap-3.5">
    <span className="w-6 pt-0.5 shrink-0">{icon}</span>
    <span className="min-w-0">
      <span className="block text-sm leading-6 font-medium">{title}</span>
      <span className={`block text-xs leading-5 ${MUTED}`}>{text}</span>
    </span>
  </li>
);

const Sheet: React.FC<{ open: boolean; label: string; onClose: () => void; children: React.ReactNode }> = ({ open, label, onClose, children }) => (
  <div className={`exit-sheet fixed inset-0 z-[70] ${open ? 'is-open' : ''}`}>
    <div className="exit-sheet-shade absolute inset-0 bg-black/40" onClick={onClose} />
    <div role="dialog" aria-modal="true" aria-label={label} className="exit-sheet-card absolute inset-x-0 bottom-0 mx-auto max-w-xl max-h-[80dvh] flex flex-col rounded-t-3xl bg-white text-[#12141c] dark:bg-[#141922] dark:text-white shadow-xl pb-[env(safe-area-inset-bottom)]" style={TEXT_FONT}>
      <div className="shrink-0 flex items-center justify-between pl-5 pr-3 pt-4 pb-1">
        <h2 className="text-lg font-semibold">{label}</h2>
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

  const languageButton = (
    <button type="button" onClick={switchLanguage} className={`h-9 px-3.5 shrink-0 flex items-center gap-1.5 rounded-full text-xs font-medium ${CARD}`}>
      <Languages size={16} aria-hidden="true" />{isHindi ? 'English' : 'हिन्दी'}
    </button>
  );

  // ---------- Before the start ----------
  if (!isRunning) {
    const art = SUBJECTS_DATA.find(s => s.id.toLowerCase() === paper.subject.toLowerCase());
    return (
      <div className={`relative h-[100dvh] flex flex-col ${PAGE}`} style={TEXT_FONT}>
        {isCounting && <TestCountdown title={paper.chapter} onDone={start} />}
        <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar">
          <header className="pt-safe-header px-2 flex items-center">
            <button type="button" onClick={leave} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
            <span className="ml-auto mr-2">{languageButton}</span>
          </header>
          <div className="max-w-xl mx-auto px-5 pt-5 pb-6">
            <div className="flex items-start gap-4">
              <div className="flex-1 min-w-0">
                <p className={`text-[13px] leading-5 ${MUTED}`}>Suggested test • {paper.subject}</p>
                <h1 className="mt-1 text-[clamp(1.5rem,7vw,1.9rem)] leading-[1.25] font-semibold tracking-tight">{paper.chapter}</h1>
              </div>
              {art && <svg viewBox="-4 -4 68 74" className="w-11 mt-2 shrink-0" aria-hidden="true"><SubjectArt id={art.id} color={art.color} light={art.id === 'Physics' ? '#c9d3e6' : art.light} /></svg>}
            </div>
            <dl className={`mt-6 py-4 grid grid-cols-3 divide-x divide-[#e6e8ee] dark:divide-[#252b38] rounded-2xl text-center ${CARD}`}>
              {[['Questions', questions.length], ['Minutes', paper.minutes], ['Marks', questions.length]].map(([name, value]) => (
                <div key={name} className="flex flex-col-reverse">
                  <dt className={`text-xs leading-5 ${MUTED}`}>{name}</dt>
                  <dd className="text-[22px] leading-8 font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <h2 className="mt-8 mb-4 text-base font-semibold">Before you start</h2>
            <ul className="space-y-4">
              <Rule icon={<Timer size={20} />} title="The clock does not stop" text="It keeps running if you leave. When the time is up, the test is submitted on its own." />
              <Rule icon={<Repeat2 size={20} />} title="You can change your answer" text="Right and wrong answers are shown only after you submit." />
              <Rule icon={<ListChecks size={20} />} title="1 mark for each right answer" text="No marks are cut for a wrong one, so try every question." />
              <Rule icon={<ShieldCheck size={20} />} title="Your answers are saved" text="If the app closes, open All Tests again and go on." />
            </ul>
          </div>
        </div>
        <div className="shrink-0 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => setIsCounting(true)} className={`block w-full max-w-xl mx-auto h-[52px] rounded-2xl text-[15px] ${PRIMARY}`}>Start test</button>
        </div>
      </div>
    );
  }

  // ---------- Handing in ----------
  if (saving !== 'no') {
    return (
      <div className={`h-[100dvh] px-8 flex flex-col items-center justify-center gap-3 text-center ${PAGE}`} style={TEXT_FONT} role="status">
        {saving === 'busy' ? (
          <>
            <span className="w-10 h-10 rounded-full border-[3px] border-current border-t-transparent animate-spin" />
            <p className="text-lg font-semibold">{left === 0 ? 'Time is up. Making your report…' : 'Making your report…'}</p>
          </>
        ) : (
          <>
            <p className="text-xl font-bold">Your test could not be saved</p>
            <p className={`text-sm leading-6 max-w-xs ${MUTED}`}>Your answers are safe on this phone. Check your internet and submit again.</p>
            <button type="button" onClick={submit} className={`mt-3 h-12 px-8 rounded-2xl text-sm ${PRIMARY}`}>Submit again</button>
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
    answers[i] ? INK
      : seen.includes(i) ? 'border border-[#14161d] dark:border-[#eceef3]'
      : `border ${LINE} ${MUTED}`;
  const numberButton = (i: number, size: string) => (
    <button key={i} type="button" onClick={() => go(i)} aria-current={i === index ? 'true' : undefined} aria-label={`Question ${i + 1}${answers[i] ? ', answered' : ''}${marked.includes(i) ? ', marked' : ''}`} className={`relative shrink-0 rounded-xl text-[13px] font-medium tabular-nums ${size} ${numberLook(i)}`}>
      {i + 1}
      {i === index && <span className="absolute inset-x-3 -bottom-[7px] h-[3px] rounded-full bg-current text-[#14161d] dark:text-[#eceef3]" />}
      {marked.includes(i) && <Bookmark size={14} fill="currentColor" className="absolute -top-1 right-0 text-[#c26a00] dark:text-[#ffc15c]" />}
    </button>
  );

  return (
    <div className={`relative h-[100dvh] flex flex-col ${PAGE}`} style={TEXT_FONT}>
      <header className="shrink-0 pt-safe-header">
        <div className="max-w-2xl mx-auto px-2 flex items-center gap-1">
          <button type="button" onClick={() => setSheet('exit')} aria-label="Leave the test" className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
          <div className="flex-1 min-w-0">
            <p className="truncate text-sm leading-5 font-medium">{paper.chapter}</p>
            <p className={`truncate text-xs leading-4 tabular-nums ${MUTED}`}>{answered}/{questions.length} answered</p>
          </div>
          <div role="timer" aria-label={`${Math.ceil(left / 60)} minutes left`} className={`px-2 flex items-center gap-1.5 text-base font-semibold tabular-nums ${left <= LAST_MINUTES ? 'text-[#bf352c] dark:text-[#ff9a91]' : ''}`}>
            <Clock size={16} aria-hidden="true" />{clock(left)}
          </div>
          <button type="button" onClick={() => setSheet('submit')} className={`mr-2 h-9 px-4 shrink-0 rounded-full text-[13px] ${PRIMARY}`}>Submit</button>
        </div>
      </header>

      <div className="shrink-0 w-full max-w-2xl mx-auto pt-2 pl-4 flex items-center gap-2">
        <button type="button" onClick={() => setSheet('all')} aria-haspopup="dialog" aria-label="All questions" className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${SOFT}`}><LayoutGrid size={18} aria-hidden="true" /></button>
        <div ref={stripRef} className="flex-1 min-w-0 pt-1.5 pb-2.5 pr-4 flex gap-2 overflow-x-auto overscroll-x-contain hide-scrollbar">{questions.map((_, i) => numberButton(i, 'w-10 h-10'))}</div>
      </div>

      <div ref={bodyRef} className={`flex-1 min-h-0 overflow-y-auto hide-scrollbar border-t ${LINE} px-4 pt-3 pb-6`}>
        <div className="max-w-2xl mx-auto">
          <section>
            <div className="flex items-center gap-1">
              <h2 className={`mr-auto whitespace-nowrap text-[13px] font-medium tabular-nums ${MUTED}`}>Question {index + 1} of {questions.length}</h2>
              <button type="button" onClick={mark} aria-pressed={isMarked} aria-label={isMarked ? 'Marked to check again' : 'Mark to check again'} className={`h-11 px-2.5 flex items-center gap-1.5 text-xs font-medium ${isMarked ? 'text-[#a35c00] dark:text-[#ffc15c]' : MUTED}`}>
                <Bookmark size={18} fill={isMarked ? 'currentColor' : 'none'} aria-hidden="true" /><span className="max-[359px]:hidden">{isMarked ? 'Marked' : 'Mark'}</span>
              </button>
              {languageButton}
            </div>
            <div className="mt-2 text-[17px] leading-[1.7] font-medium break-words"><MathText text={text('question_text')} /></div>
            <QuestionDiagram diagramSvg={question.diagram_svg} diagramUrl={question.diagram_url} alt="Question diagram" />
            <OptionDiagram optionDiagramUrl={question.option_diagram_url} />
          </section>

          <div role="radiogroup" aria-label="Answers" className="mt-5 space-y-2.5">
            {OPTIONS.map(option => {
              const isChosen = answers[index] === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={isChosen}
                  onClick={() => choose(option)}
                  className={`w-full min-h-14 pl-3 pr-4 py-2.5 flex items-center gap-3.5 rounded-2xl text-left transition-shadow ${CARD} ${isChosen ? 'shadow-[inset_0_0_0_1.5px_#14161d] dark:shadow-[inset_0_0_0_1.5px_#eceef3]' : ''}`}
                >
                  <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[13px] font-semibold ${isChosen ? INK : SOFT}`}>{option}</span>
                  <span className="flex-1 min-w-0 text-[15px] leading-6 break-words"><MathText text={hasOptionDiagram ? `Figure (${option})` : text(`option_${option.toLowerCase()}`)} /></span>
                </button>
              );
            })}
          </div>
          {answers[index] && <button type="button" onClick={clear} className={`mt-1 h-11 px-3 block ml-auto text-sm font-medium ${MUTED}`}>Clear answer</button>}
        </div>
      </div>

      <div className={`shrink-0 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t ${LINE}`}>
        <div className="max-w-2xl mx-auto flex gap-3">
          <button type="button" onClick={() => go(index - 1)} disabled={!index} aria-label="Previous question" className={`w-[52px] h-[50px] shrink-0 rounded-2xl flex items-center justify-center ${PLAIN}`}><ArrowLeft size={22} /></button>
          <button type="button" onClick={() => (isLast ? setSheet('submit') : go(index + 1))} className={`flex-1 h-[50px] flex items-center justify-center gap-2 rounded-2xl text-[15px] ${PRIMARY}`}>{isLast ? 'Finish' : answers[index] ? 'Save & Next' : 'Next'}<ArrowRight size={20} aria-hidden="true" /></button>
        </div>
      </div>

      <Sheet open={sheet === 'all'} label="All questions" onClose={() => setSheet(null)}>
        <div className={`px-5 pb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs ${MUTED}`}>
          {[['bg-[#14161d] dark:bg-[#eceef3]', `${answered} answered`], ['border border-[#14161d] dark:border-[#eceef3]', `${seen.filter(i => !answers[i]).length} not answered`], ['bg-[#c9cedb] dark:bg-[#4a5368]', `${questions.length - new Set([...seen, ...Object.keys(answers).map(Number)]).size} not opened`]].map(([dot, label]) => (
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
          <dl className="mt-2 divide-y divide-[#eef0f4] dark:divide-[#212734] text-sm">
            {[['Answered', answered], ['Not answered', questions.length - answered], ['Marked to check again', marked.length], ['Time left', clock(left)]].map(([name, value]) => (
              <div key={name} className="py-3 flex justify-between"><dt className={MUTED}>{name}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>
            ))}
          </dl>
          <p className={`mt-2 text-xs leading-5 ${MUTED}`}>You cannot change your answers after this.</p>
          <div className="mt-4 flex gap-3">
            <button type="button" onClick={() => setSheet(null)} className={`flex-1 h-12 rounded-2xl text-sm ${PLAIN}`}>Continue</button>
            <button type="button" onClick={submit} className={`flex-1 h-12 rounded-2xl text-sm ${PRIMARY}`}>Submit</button>
          </div>
        </div>
      </Sheet>

      <ExitTestSheet open={sheet === 'exit'} note="Your answers are saved, but the clock keeps running. You can go on from All Tests." onExit={leave} onStay={() => setSheet(null)} />
    </div>
  );
};
