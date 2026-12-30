import React, { useState } from 'react';
import { MathText } from './MathText';
import { OptionDiagram, QuestionDiagram } from './QuestionDiagram';
import { ReviewedQuestion } from '../services/libraryService';

const LETTERS = ['A', 'B', 'C', 'D'] as const;

/** Every question of a finished test with the own answer, the right one and the solution. */
export const TestReview: React.FC<{ questions: ReviewedQuestion[]; show?: (question: ReviewedQuestion) => boolean }> = ({ questions, show }) => {
  const [isHindi, setIsHindi] = useState(() => {
    try { return ['Hindi', 'hi'].includes(localStorage.getItem('raftaar-language') || ''); } catch { return false; }
  });
  const pick = (q: any, name: string): string => (isHindi ? q[`${name}_hi`] || q[`${name}_en`] : q[`${name}_en`] || q[`${name}_hi`]) || '';

  return (
    <div className="text-left">
      <div className="flex justify-end mb-3">
        <button type="button" onClick={() => setIsHindi(!isHindi)} className="h-10 px-4 rounded-full border text-xs font-semibold bg-white border-[#dce4e1] dark:bg-[#161e28] dark:border-[#263140]">
          {isHindi ? 'Show in English' : 'हिन्दी में देखें'}
        </button>
      </div>
      <ol className="space-y-3">
        {questions.map((q, i) => {
          if (show && !show(q)) return null; // the numbers stay as in the test
          const right = (q.correct_option || '').toUpperCase();
          const chosen = (q.chosen_option || '').toUpperCase();
          const solution = pick(q, 'solution_short') || pick(q, 'answer_text');
          return (
            <li key={i} data-question={i + 1} className="scroll-mt-3 p-4 rounded-2xl border bg-white border-[#dbe5e1] text-[#0b1512] dark:bg-[#161e28] dark:border-[#263140] dark:text-[#e9eef3]">
              <p className={`text-xs font-semibold ${!chosen ? 'text-[#4b5a63] dark:text-[#9fabb8]' : chosen === right ? 'text-[#04734f] dark:text-[#45c49a]' : 'text-[#b3261e] dark:text-[#ff9a91]'}`}>
                Question {i + 1} • {!chosen ? 'Skipped' : chosen === right ? 'Correct' : 'Wrong'}
              </p>
              <div className="mt-1.5 text-[15px] leading-6 font-medium break-words"><MathText text={pick(q, 'question_text')} /></div>
              <QuestionDiagram diagramUrl={q.diagram_url} diagramSvg={q.diagram_svg} />
              {q.option_diagram_url && <OptionDiagram optionDiagramUrl={q.option_diagram_url} />}
              <ul className="mt-3 space-y-2">
                {LETTERS.map(letter => {
                  const text = pick(q, `option_${letter.toLowerCase()}`);
                  if (!text && letter !== right && letter !== chosen) return null;
                  const look = letter === right
                    ? 'border-[#1f8f6b] bg-[#e8f3ef] dark:bg-[#12302a] dark:border-[#45c49a]'
                    : letter === chosen
                    ? 'border-[#c9473f] bg-[#fdeeed] dark:bg-[#3a1c1b] dark:border-[#ff9a91]'
                    : 'border-[#dce4e1] dark:border-[#263140]';
                  return (
                    <li key={letter} className={`px-3 py-2.5 flex gap-2.5 rounded-xl border text-sm leading-5 ${look}`}>
                      <span className="font-bold">{letter}</span>
                      <span className="flex-1 min-w-0 break-words"><MathText text={text} /></span>
                      {(letter === right || letter === chosen) && <span className="shrink-0 text-xs font-semibold">{letter === right ? (letter === chosen ? 'Your answer' : 'Right answer') : 'Your answer'}</span>}
                    </li>
                  );
                })}
              </ul>
              {solution && (
                <div className="mt-3 text-sm leading-6 text-[#33424b] dark:text-[#c2ccd6] break-words">
                  <span className="font-semibold">Solution: </span><MathText text={solution} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
};
