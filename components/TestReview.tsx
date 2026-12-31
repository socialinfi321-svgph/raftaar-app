import React, { useState } from 'react';
import { MathText } from './MathText';
import { OptionDiagram, QuestionDiagram } from './QuestionDiagram';
import { ReviewedQuestion } from '../services/libraryService';
import { CARD, TEXT_FONT, TITLE_FONT } from '../utils/testLook';

const LETTERS = ['A', 'B', 'C', 'D'] as const;

/** Every question of a finished test with the own answer, the right one and the solution. */
export const TestReview: React.FC<{ questions: ReviewedQuestion[]; show?: (question: ReviewedQuestion) => boolean }> = ({ questions, show }) => {
  const [isHindi, setIsHindi] = useState(() => {
    try { return ['Hindi', 'hi'].includes(localStorage.getItem('raftaar-language') || ''); } catch { return false; }
  });
  const pick = (q: any, name: string): string => (isHindi ? q[`${name}_hi`] || q[`${name}_en`] : q[`${name}_en`] || q[`${name}_hi`]) || '';

  return (
    <div className="text-left text-[#12141c] dark:text-[#eef0f6]" style={TEXT_FONT}>
      <div className="flex justify-end mb-3">
        <button type="button" onClick={() => setIsHindi(!isHindi)} className={`h-10 px-4 rounded-full text-xs font-semibold ${CARD}`}>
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
            <li key={i} data-question={i + 1} className={`scroll-mt-3 p-4 rounded-[24px] ${CARD}`}>
              <p className="flex items-center justify-between gap-3">
                <span className="text-lg font-bold" style={TITLE_FONT}>Question {i + 1}</span>
                <span className={`h-7 px-3 flex items-center rounded-full text-xs font-semibold ${!chosen ? 'bg-[#eceef5] text-[#4b5163] dark:bg-[#232a3a] dark:text-[#c3cad8]' : chosen === right ? 'bg-[#dcf5e8] text-[#0b5f3d] dark:bg-[#12372a] dark:text-[#7fe0b3]' : 'bg-[#fde4e2] text-[#9c231b] dark:bg-[#431d1b] dark:text-[#ffb1aa]'}`}>{!chosen ? 'Skipped' : chosen === right ? 'Correct' : 'Wrong'}</span>
              </p>
              <div className="mt-2 text-base leading-[1.7] font-medium break-words"><MathText text={pick(q, 'question_text')} /></div>
              <QuestionDiagram diagramUrl={q.diagram_url} diagramSvg={q.diagram_svg} />
              {q.option_diagram_url && <OptionDiagram optionDiagramUrl={q.option_diagram_url} />}
              <ul className="mt-3 space-y-2">
                {LETTERS.map(letter => {
                  const text = pick(q, `option_${letter.toLowerCase()}`);
                  if (!text && letter !== right && letter !== chosen) return null;
                  const look = letter === right
                    ? 'bg-[#dcf5e8] dark:bg-[#12372a]'
                    : letter === chosen
                    ? 'bg-[#fde4e2] dark:bg-[#431d1b]'
                    : 'bg-[#f3f4f9] dark:bg-[#1e2433]';
                  return (
                    <li key={letter} className={`px-3.5 py-3 flex gap-3 rounded-2xl text-sm leading-6 ${look}`}>
                      <span className="text-base font-bold" style={TITLE_FONT}>{letter}</span>
                      <span className="flex-1 min-w-0 break-words"><MathText text={text} /></span>
                      {(letter === right || letter === chosen) && <span className="shrink-0 text-xs leading-6 font-semibold">{letter === right ? (letter === chosen ? 'Your answer' : 'Right answer') : 'Your answer'}</span>}
                    </li>
                  );
                })}
              </ul>
              {solution && (
                <div className="mt-4 text-sm leading-[1.75] break-words">
                  <p className="text-base font-bold" style={TITLE_FONT}>Solution</p><MathText text={solution} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
};
