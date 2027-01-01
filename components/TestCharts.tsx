import React from 'react';
import { FileText, History, Infinity as InfinityIcon, LucideIcon, PencilLine, Smartphone, Sparkles } from 'lucide-react';
import { ChapterName } from './ChapterName';
import { SUBJECTS_DATA } from './PracticeScreen';
import { MUTED } from '../utils/testLook';
import { Report, scoreOf, TestKind } from '../services/examService';

/** The pictures of the reports. Green is always right, red always wrong, and a number or word stands next to each. */
export const KINDS: Record<TestKind, { name: string; icon: LucideIcon }> = {
  suggested: { name: 'Suggested', icon: Sparkles },
  practice: { name: 'Practice', icon: PencilLine },
  pyq: { name: 'PYQ', icon: History },
  infinity: { name: 'Infinity', icon: InfinityIcon },
  shorts: { name: 'Shorts', icon: Smartphone }
};

const GOOD = 'bg-[#0c7a58] dark:bg-[#2fae84]';
const BAD = 'bg-[#f08a76] dark:bg-[#c9564a]';
const OPEN = 'bg-[#cdd3dd] dark:bg-[#3a4456]';
// On the dark panel, the same in both themes
export const HERO = 'rounded-3xl bg-[#0f2a23] text-white dark:bg-[#12241f]';
const HERO_GOOD = 'bg-[#2fae84]';
const HERO_BAD = 'bg-[#e0705f]';
const HERO_OPEN = 'bg-white/30';

export const SubjectIcon: React.FC<{ subject: string }> = ({ subject }) => {
  const known = SUBJECTS_DATA.find(s => s.id.toLowerCase() === subject.toLowerCase());
  return <span className="w-6 shrink-0 flex justify-center dark:brightness-150" style={{ color: known?.color }}>{known?.icon || <FileText size={22} />}</span>;
};

const titleOf = (report: Report) =>
  report.chapter || (report.kind === 'shorts' ? 'Mixed questions' : `${report.subject}, ${report.chapters} chapters`);

/** What a test was about: its chapter, or what stands for several. */
export const ReportTitle: React.FC<{ report: Report; className: string; small?: string }> = ({ report, className, small }) =>
  report.chapter ? <ChapterName name={report.chapter} className={className} small={small} /> : <span className={className}>{titleOf(report)}</span>;

/** A part of a whole as a ring. */
export const Ring: React.FC<{ percent: number | null; size: number; onHero?: boolean; children?: React.ReactNode }> = ({ percent, size, onHero, children }) => {
  const width = size > 80 ? 9 : 4;
  const radius = (size - width) / 2;
  const turn = 2 * Math.PI * radius;
  return (
    <span className="relative shrink-0 block" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full -rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={width} className={onHero ? 'stroke-white/15' : 'stroke-[#e8ebf0] dark:stroke-[#263040]'} />
        {!!percent && <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={width} strokeLinecap="round" strokeDasharray={`${(percent / 100) * turn} ${turn}`} className={onHero ? 'stroke-[#45c49a]' : 'stroke-[#0c7a58] dark:stroke-[#2fae84]'} />}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</span>
    </span>
  );
};

/** Right, wrong and skipped as one line. */
export const SplitBar: React.FC<{ correct: number; wrong: number; skipped?: number; onHero?: boolean; thin?: boolean }> = ({ correct, wrong, skipped = 0, onHero, thin }) => (
  <span className={`flex gap-[2px] ${thin ? 'h-1.5' : 'h-2.5'}`} aria-hidden="true">
    {([[correct, onHero ? HERO_GOOD : GOOD], [wrong, onHero ? HERO_BAD : BAD], [skipped, onHero ? HERO_OPEN : OPEN]] as const).map(([count, color], i) => (
      count > 0 && <span key={i} className={`rounded-[3px] min-w-[3px] ${color}`} style={{ flex: `${count} 1 0` }} />
    ))}
  </span>
);

export const SplitLegend: React.FC<{ correct: number; wrong: number; skipped?: number }> = ({ correct, wrong, skipped = 0 }) => (
  <span className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] leading-5 text-white/75">
    {([['Correct', correct, HERO_GOOD], ['Wrong', wrong, HERO_BAD], ['Skipped', skipped, HERO_OPEN]] as const).map(([name, count, color]) => (
      (count > 0 || name !== 'Skipped') && (
        <span key={name} className="flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${color}`} aria-hidden="true" />{name}<span className="font-semibold text-white tabular-nums">{count}</span>
        </span>
      )
    ))}
  </span>
);

/** The score of one test after the other, the newest on the right. The chosen one is dark. */
export const ScoreColumns: React.FC<{ tests: Report[]; chosen: string; onChoose: (id: string) => void }> = ({ tests, chosen, onChoose }) => (
  <div className="relative h-[124px] flex items-stretch gap-1 border-b border-[#d5dae3] dark:border-[#344056]" role="group" aria-label="Scores of the last tests">
    {tests.map(test => {
      const score = scoreOf(test) || 0;
      const isChosen = test.id === chosen;
      return (
        <button key={test.id} type="button" onClick={() => onChoose(test.id)} aria-pressed={isChosen} aria-label={`${titleOf(test)}, ${score}%`} className="flex-1 min-w-0 flex flex-col items-center justify-end">
          <span className={`mb-1 text-[11px] leading-4 font-semibold tabular-nums ${isChosen ? '' : 'invisible'}`}>{score}%</span>
          <span className={`w-full max-w-[20px] rounded-t-[4px] transition-colors duration-200 ${isChosen ? GOOD : 'bg-[#b9d9ce] dark:bg-[#27493f]'}`} style={{ height: Math.max(3, score) }} />
        </button>
      );
    })}
  </div>
);

/** Questions answered on each day: right ones below, wrong ones above. */
export const DayColumns: React.FC<{ days: { name: string; correct: number; wrong: number }[] }> = ({ days }) => {
  const most = Math.max(1, ...days.map(day => day.correct + day.wrong));
  return (
    <div role="img" aria-label={days.map(day => `${day.name}: ${day.correct} right, ${day.wrong} wrong`).join('; ')}>
      <div className="h-[112px] flex gap-1 border-b border-[#d5dae3] dark:border-[#344056]">
        {days.map((day, i) => (
          <div key={i} className="flex-1 flex flex-col items-center justify-end gap-[2px]">
            {day.correct + day.wrong > 0 && <span className="mb-0.5 text-[11px] leading-4 font-semibold tabular-nums">{day.correct + day.wrong}</span>}
            {day.wrong > 0 && <span className={`w-full max-w-[20px] rounded-t-[4px] ${BAD}`} style={{ height: Math.max(3, (day.wrong / most) * 84) }} />}
            {day.correct > 0 && <span className={`w-full max-w-[20px] ${day.wrong ? '' : 'rounded-t-[4px]'} ${GOOD}`} style={{ height: Math.max(3, (day.correct / most) * 84) }} />}
          </div>
        ))}
      </div>
      <div className={`mt-1.5 flex gap-1 text-[11px] leading-4 ${MUTED}`}>{days.map((day, i) => <span key={i} className="flex-1 text-center">{day.name}</span>)}</div>
      <div className={`mt-3 flex gap-5 text-xs leading-5 ${MUTED}`}>
        {[['Correct', GOOD], ['Wrong', BAD]].map(([name, color]) => <span key={name} className="flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${color}`} aria-hidden="true" />{name}</span>)}
      </div>
    </div>
  );
};

export interface Topic {
  chapterId: number | null;
  subject: string;
  chapter: string;
  done: number;
  correct: number;
}

/** One chapter: how much of the last answers was right. */
export const TopicBar: React.FC<{ topic: Topic; children?: React.ReactNode }> = ({ topic, children }) => (
  <li className="relative py-3 flex items-center gap-3.5">
    <SubjectIcon subject={topic.subject} />
    <span className="flex-1 min-w-0">
      <ChapterName name={topic.chapter} className="block truncate text-sm leading-6 font-medium" />
      <span className="mt-0.5 flex items-center gap-3">
        <span className="flex-1"><SplitBar correct={topic.correct} wrong={topic.done - topic.correct} thin /></span>
        <span className="w-9 shrink-0 text-right text-[13px] leading-5 font-semibold tabular-nums">{Math.round((topic.correct / topic.done) * 100)}%</span>
      </span>
      <span className="sr-only">{topic.correct} of {topic.done} right</span>
    </span>
    {children}
  </li>
);
