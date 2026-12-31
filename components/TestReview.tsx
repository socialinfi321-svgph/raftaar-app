import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { MathText } from './MathText';
import { OptionDiagram, QuestionDiagram } from './QuestionDiagram';
import { ReviewedQuestion } from '../services/libraryService';
import { CARD, MUTED, RIGHT, TEXT_FONT, WRONG } from '../utils/testLook';

const LETTERS = ['A', 'B', 'C', 'D'] as const;

/** Every question of a finished test with the own answer, the right one and the solution. */
export const TestReview: React.FC<{ questions: ReviewedQuestion[]; show?: (question: ReviewedQuestion) => boolean }> = ({ questions, show }) => {
  const [isHindi, setIsHindi] = useState(() => {
    try { return ['Hindi', 'hi'].includes(localStorage.getItem('raftaar-language') || ''); } catch { return false; }
  });
  const pick = (q: any, name: string): string => (isHindi ? q[`${name}_hi`] || q[`${name}_en`] : q[`${name}_en`] || q[`${name}_hi`]) || '';

  return (
    <div className="text-left text-[#14161d] dark:text-[#eceef3]" style={TEXT_FONT}>
      <div className="flex justify-end mb-3">
        <button type="button" onClick={() => setIsHindi(!isHindi)} className={`h-9 px-4 rounded-full text-xs font-medium ${CARD}`}>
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
            <li key={i} data-question={i + 1} className={`scroll-mt-3 p-4 sm:p-5 rounded-2xl ${CARD}`}>
              <p className="flex items-center justify-between gap-3">
                <span className={`text-[13px] font-medium ${MUTED}`}>Question {i + 1}</span>
                <span className={`text-[13px] font-semibold ${!chosen ? MUTED : chosen === right ? RIGHT : WRONG}`}>{!chosen ? 'Skipped' : chosen === right ? 'Correct' : 'Wrong'}</span>
              </p>
              <div className="mt-2 text-[15px] leading-[1.7] font-medium break-words"><MathText text={pick(q, 'question_text')} /></div>
              <QuestionDiagram diagramUrl={q.diagram_url} diagramSvg={q.diagram_svg} />
              {q.option_diagram_url && <OptionDiagram optionDiagramUrl={q.option_diagram_url} />}
              <ul className="mt-3 divide-y divide-[#eef0f4] dark:divide-[#212734]">
                {LETTERS.map(letter => {
                  const text = pick(q, `option_${letter.toLowerCase()}`);
                  if (!text && letter !== right && letter !== chosen) return null;
                  const isRight = letter === right;
                  const isWrong = !isRight && letter === chosen;
                  return (
                    <li key={letter} className={`py-2.5 flex gap-3 text-sm leading-6 ${isRight ? `font-medium ${RIGHT}` : isWrong ? WRONG : MUTED}`}>
                      <span className="w-4 shrink-0 font-semibold">{letter}</span>
                      <span className="flex-1 min-w-0 break-words"><MathText text={text} /></span>
                      {(isRight || isWrong) && (
                        <span className="shrink-0 flex items-center gap-1 h-6 text-xs font-medium">
                          {isRight ? <Check size={16} strokeWidth={2.4} aria-hidden="true" /> : <X size={16} strokeWidth={2.4} aria-hidden="true" />}
                          {isRight && letter !== chosen ? 'Right answer' : 'Your answer'}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {solution && (
                <div className="mt-3 pt-4 border-t border-[#e6e8ee] dark:border-[#252b38]">
                  <p className="text-[13px] font-semibold">Solution</p>
                  <div className="mt-1 text-sm leading-[1.8] text-[#3d4250] dark:text-[#c4cad6] break-words"><MathText text={solution} /></div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
};
