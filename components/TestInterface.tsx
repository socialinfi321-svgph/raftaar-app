
import React, { useState, useEffect } from 'react';
import { Question, Language } from '../types';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Clock, X } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';
import { MathText } from './MathText';
import { QuestionDiagram, OptionDiagram } from './QuestionDiagram';

// Number boxes shown in the top row; the box after them is "All"
const PALETTE_SIZE = 7;

interface TestInterfaceProps {
  questions: Question[];
  subjectName?: string;
  userId: string;
  onComplete: (stats: { correct: number, wrong: number, skipped: number, totalTime: number }) => void;
  onExit: () => void;
  onAnswerSubmit: (qId: number, option: string, isCorrect: boolean, timeTaken: number) => void;
  defaultLanguage?: 'Hindi' | 'English'; 
}

export const TestInterface: React.FC<TestInterfaceProps> = ({ 
    questions, 
    subjectName, 
    userId, 
    onComplete, 
    onExit, 
    onAnswerSubmit,
    defaultLanguage = 'English'
}) => {
  // ✅ 1. Initialize State from Local Storage
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('raftaar-language');
    if (saved === 'Hindi' || saved === 'hi') return 'hi';
    if (saved === 'English' || saved === 'en') return 'en';
    return defaultLanguage === 'Hindi' ? 'hi' : 'en';
  });
  
  // ✅ 2. Toggle Handler
  const toggleLanguage = () => {
    setLang(prev => {
      const newLang = prev === 'en' ? 'hi' : 'en';
      localStorage.setItem('raftaar-language', newLang === 'hi' ? 'Hindi' : 'English');
      return newLang;
    });
  };
  
  const [currentIndex, setCurrentIndex] = useState(0);
  const [grid, setGrid] = useState<Record<number, { status: string, answer: string | null }>>({});
  const [timer, setTimer] = useState(0); 
  const [showSolution, setShowSolution] = useState(false);
  const [questionStartTime, setQuestionStartTime] = useState<number>(Date.now());
  const [submitting, setSubmitting] = useState(false);
  
  // Exit Modal State
  const [showExitModal, setShowExitModal] = useState(false);
  
  // Sheet with every question number
  const [showAllQuestions, setShowAllQuestions] = useState(false);

  // Centralized Logic for Back Action
  const handleNavigationBack = () => {
     if (showAllQuestions) {
         setShowAllQuestions(false);
         return true;
     }
     if (showExitModal) {
         setShowExitModal(false); // Close Modal if open
         return true; 
     }
     if (!submitting) {
         setShowExitModal(true); // Open Modal
         return true;
     }
     return true; // Trap if submitting
  };

  // Sync Hardware Back Button
  useBackHandler(() => {
    return handleNavigationBack();
  }, !submitting); 

  // Initialize Grid
  useEffect(() => {
    const initialGrid: any = {};
    questions.forEach((_, i) => {
        initialGrid[i] = { status: 'not-visited', answer: null };
    });
    if(initialGrid[0]) initialGrid[0].status = 'not-answered';
    setGrid(initialGrid);
    setQuestionStartTime(Date.now()); 
  }, [questions]);

  // Timer
  useEffect(() => {
    const t = setInterval(() => setTimer(time => time + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const currentQ = questions[currentIndex];
  if (!currentQ) return <div className="p-10 text-center flex flex-col items-center justify-center h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"><div className="w-8 h-8 border-4 border-brand-500 border-t-transparent rounded-full animate-spin"></div><p className="mt-4 text-slate-500 dark:text-slate-400 font-bold">Loading Test...</p></div>;

  const currentStatus = grid[currentIndex] || { status: 'not-visited', answer: null };

  const handleOptionSelect = (option: string) => {
    if (showSolution) return; 

    // Robust case-insensitive check
    const isCorrect = option.toUpperCase() === (currentQ.correct_option || '').toUpperCase();
    const timeTaken = Math.floor((Date.now() - questionStartTime) / 1000); 
    
    const newGrid = { ...grid };
    newGrid[currentIndex] = {
        answer: option,
        status: isCorrect ? 'answered' : 'not-answered', 
    };
    setGrid(newGrid);
    setShowSolution(true);
    
    onAnswerSubmit(currentQ.id, option, isCorrect, timeTaken);
  };

  const finishTest = async () => {
    if (submitting) return;
    setSubmitting(true);

    let correct = 0, wrong = 0, skipped = 0;
    Object.values(grid).forEach((g: any, i) => {
        const q = questions[i];
        if (g.answer) {
            if (g.answer.toUpperCase() === (q.correct_option || '').toUpperCase()) correct++;
            else wrong++;
        } else {
            skipped++;
        }
    });

    onComplete({ correct, wrong, skipped, totalTime: timer });
  };

  const handleNext = () => {
    if (currentIndex < questions.length - 1) {
      const nextIndex = currentIndex + 1;
      const newGrid = { ...grid };
      if (newGrid[nextIndex].status === 'not-visited') {
          newGrid[nextIndex].status = 'not-answered';
      }
      setGrid(newGrid);
      setCurrentIndex(nextIndex);
      setQuestionStartTime(Date.now());
      
      // Lock if next question is already answered
      setShowSolution(!!newGrid[nextIndex]?.answer);
    } else {
        finishTest();
    }
  };

  const handlePrev = () => {
      if (currentIndex > 0) {
        const prevIndex = currentIndex - 1;
        setCurrentIndex(prevIndex);
        setQuestionStartTime(Date.now());
        
        // Lock if prev question is already answered
        setShowSolution(!!grid[prevIndex]?.answer);
      }
  }

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const getText = (field: string) => {
    const en = currentQ[`${field}_en` as keyof Question] as string;
    const hi = currentQ[`${field}_hi` as keyof Question] as string;
    return lang === 'hi' ? (hi || en) : en;
  };

  const goToQuestion = (index: number) => {
    setCurrentIndex(index);
    setShowSolution(!!grid[index]?.answer);
    setQuestionStartTime(Date.now());
    setShowAllQuestions(false);
  };

  const renderNumberBox = (i: number) => {
    const answer = grid[i]?.answer;
    const isCorrect = !!answer && answer.toUpperCase() === (questions[i].correct_option || '').toUpperCase();
    const isCurrent = i === currentIndex;

    let tone = 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    if (answer) {
      tone = isCorrect ? 'bg-green-600 text-white border-green-600' : 'bg-red-600 text-white border-red-600';
    } else if (isCurrent) {
      tone = 'bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 border-brand-500';
    }

    return (
      <button
        type="button"
        key={i}
        onClick={() => goToQuestion(i)}
        aria-label={`Question ${i + 1}${answer ? (isCorrect ? ', correct' : ', wrong') : ''}`}
        aria-current={isCurrent ? 'true' : undefined}
        className={`w-full h-10 rounded-lg flex items-center justify-center text-sm font-bold border transition-colors ${tone} ${isCurrent ? 'ring-2 ring-brand-500 ring-offset-1 ring-offset-white dark:ring-offset-slate-900' : ''}`}
      >
        {i + 1}
      </button>
    );
  };

  // The row moves in sets of 7 and always contains the current question
  const paletteStart = Math.max(0, Math.min(Math.floor(currentIndex / PALETTE_SIZE) * PALETTE_SIZE, questions.length - PALETTE_SIZE));
  const paletteIndexes = questions.map((_, i) => i).slice(paletteStart, paletteStart + PALETTE_SIZE);

  return (
    <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-950 relative font-sans animate-fade-in overflow-hidden transition-colors duration-300">
        
        {/* --- HEADER (Fixed with Safe Area) --- */}
        <div className="px-4 pb-2 pt-safe-header bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center z-50 sticky top-0 shadow-sm shrink-0 transition-colors">
             <div className="flex items-center gap-3">
                 {/* UI Back Button */}
                 <button onClick={handleNavigationBack} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white p-1 -ml-1 rounded-full active:bg-slate-100 dark:active:bg-slate-900">
                    <ArrowLeft size={20} />
                 </button>
                 
                 <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-900 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800">
                    <Clock size={14} className="text-slate-500 dark:text-slate-400" />
                    <span className="font-mono font-bold text-slate-700 dark:text-slate-200 text-sm tracking-wider">{formatTime(timer)}</span>
                 </div>
            </div>
            
            <div className="text-xs text-slate-500 font-bold uppercase tracking-wider truncate max-w-[120px]">{subjectName || 'Test'}</div>

            <button 
                onClick={finishTest} 
                disabled={submitting}
                className="bg-red-500/10 text-red-500 dark:text-red-400 px-3 py-1.5 rounded-lg text-[10px] font-bold border border-red-500/20 hover:bg-red-500/20 transition-colors disabled:opacity-50 flex items-center gap-2"
            >
                {submitting && <div className="w-3 h-3 border-2 border-red-500 border-t-transparent rounded-full animate-spin"></div>}
                {submitting ? 'Saving...' : 'Submit'}
            </button>
        </div>

        {/* --- QUESTION NUMBERS: 7 boxes + All --- */}
        <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3 shrink-0 transition-colors">
            <div className="grid grid-cols-8 gap-1.5 sm:gap-2">
                {paletteIndexes.map(renderNumberBox)}
                {questions.length > PALETTE_SIZE && (
                    <button
                        type="button"
                        onClick={() => setShowAllQuestions(true)}
                        aria-haspopup="dialog"
                        className="w-full h-10 rounded-lg flex items-center justify-center text-sm font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-900 active:scale-95 transition-transform"
                    >
                        All
                    </button>
                )}
            </div>
        </div>

        {/* --- QUESTION AREA (Scrollable) --- */}
        <div 
            className="flex-1 overflow-y-auto p-5 pb-[calc(8rem+env(safe-area-inset-bottom))] hide-scrollbar w-full bg-white dark:bg-slate-950 transition-colors"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        >
            <div className="flex justify-between items-start mb-4">
                 <span className="font-bold text-slate-500 text-[10px] uppercase tracking-wider bg-slate-100 dark:bg-slate-900 px-2 py-1 rounded border border-slate-200 dark:border-slate-800">Question {currentIndex + 1}</span>
                 
                 {/* ✅ 3. Update Toggle Button */}
                 <button 
                    onClick={toggleLanguage} 
                    className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 px-3 py-1 rounded-full border border-slate-200 dark:border-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-400 active:scale-95 transition-transform shadow-sm"
                 >
                    <i className="fa-solid fa-language"></i> {lang === 'en' ? 'ENG' : 'HIN'}
                </button>
            </div>

            {/* Question Text with Word Break */}
            <div className="text-lg font-bold text-slate-900 dark:text-white leading-relaxed mb-4 font-serif break-words">
                <MathText text={getText('question_text')} />
            </div>

            <QuestionDiagram
              diagramSvg={currentQ.diagram_svg}
              diagramUrl={currentQ.diagram_url}
              alt="Question diagram"
            />

            <div className="flex items-center gap-2 mb-6">
                <span className="bg-green-500/10 text-green-600 dark:text-green-400 text-[10px] font-bold px-2 py-1 rounded border border-green-500/20">
                    +1.0
                </span>
                <span className="bg-red-500/10 text-red-600 dark:text-red-400 text-[10px] font-bold px-2 py-1 rounded border border-red-500/20">
                    -0.0
                </span>
                {currentQ.exam_year && String(currentQ.exam_year).trim() && (
                  <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-900/20 text-[10px] font-bold text-amber-700 dark:text-amber-400 border border-amber-100 dark:border-amber-900/50">
                    {String(currentQ.exam_year).trim()}
                  </span>
                )}
            </div>

            {(() => {
              const hasOptionDiagram = Boolean(currentQ.option_diagram_url && String(currentQ.option_diagram_url).trim());
              return (
                <>
                  <OptionDiagram optionDiagramUrl={currentQ.option_diagram_url} />

                  <div className="space-y-4">
                      {['A','B','C','D'].map((opt) => {
                          const optText = getText(`option_${opt.toLowerCase()}`);
                          const displayOptText = hasOptionDiagram ? `Figure (${opt})` : optText;
                          const isSelected = currentStatus.answer === opt;
                          const isCorrect = opt.toUpperCase() === (currentQ.correct_option || '').toUpperCase();

                          let cardClass = "p-4 rounded-xl border-2 cursor-pointer flex items-start gap-4 transition-all active:scale-[0.98] ";
                          let circleClass = "w-7 h-7 rounded-full border-2 flex items-center justify-center text-sm font-bold shrink-0 transition-colors mt-0.5 ";
                          
                          if (showSolution) {
                              if(isCorrect) {
                                  cardClass += "border-green-500 bg-green-50 dark:bg-green-950/30";
                                  circleClass += "bg-green-500 text-white border-green-500";
                              } else if (isSelected && !isCorrect) {
                                  cardClass += "border-red-500 bg-red-50 dark:bg-red-950/30";
                                  circleClass += "bg-red-500 text-white border-red-500";
                              } else {
                                  cardClass += "border-slate-200 dark:border-slate-800 opacity-50 bg-slate-50 dark:bg-slate-900/50";
                                  circleClass += "border-slate-300 dark:border-slate-700 text-slate-400";
                              }
                          } else {
                              cardClass += "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-brand-500/50";
                              circleClass += "border-slate-300 dark:border-slate-700 text-slate-400 bg-white dark:bg-slate-950";
                          }

                          return (
                              <div key={opt} onClick={() => handleOptionSelect(opt)} className={cardClass}>
                                  <div className={circleClass}>{opt}</div>
                                  <div className="flex-1 text-sm font-medium text-slate-700 dark:text-slate-200 break-words leading-relaxed min-w-0">
                                      <MathText text={displayOptText} />
                                  </div>
                              </div>
                          )
                      })}
                  </div>
                </>
              );
            })()}

            {showSolution && (
                <div className="mt-6 p-5 rounded-xl bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 animate-slide-up">
                    <div className="flex items-center gap-2 mb-2">
                        <i className="fa-solid fa-lightbulb text-blue-500 dark:text-blue-400"></i>
                        <p className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase">Explanation</p>
                    </div>
                    <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                      <MathText text={getText('solution_short') || "No detailed explanation available for this question."} />
                    </div>
                </div>
            )}
        </div>

        {/* --- BOTTOM BAR (Fixed & Safe Area) --- */}
        <div className="absolute bottom-0 w-full bg-white dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 p-4 pb-safe shadow-[0_-5px_20px_rgba(0,0,0,0.05)] dark:shadow-[0_-5px_20px_rgba(0,0,0,0.2)] z-30 flex items-center gap-4 transition-colors">
            <div className="w-full flex gap-4 pb-2">
                <button onClick={handlePrev} disabled={currentIndex === 0} className="w-1/3 py-3.5 rounded-xl font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-50 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors">
                    Previous
                </button>
                
                <button onClick={handleNext} className="flex-1 bg-brand-600 text-white font-bold py-3.5 rounded-xl shadow-lg shadow-brand-500/30 dark:shadow-brand-900 hover:bg-brand-500 transition-colors flex items-center justify-center gap-2 active:scale-[0.98]">
                    {currentIndex === questions.length - 1 ? 'Finish' : 'Save & Next'}
                </button>
            </div>
        </div>

        {/* --- ALL QUESTIONS SHEET --- */}
        {showAllQuestions && (
          <>
              <div onClick={() => setShowAllQuestions(false)} className="fixed inset-0 bg-black/50 z-[60]" />
              <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="All questions"
                  className="fixed bottom-0 left-0 right-0 max-h-[75dvh] flex flex-col bg-white dark:bg-slate-900 rounded-t-3xl z-[70] shadow-2xl animate-slide-up"
              >
                  <div className="flex items-center justify-between pl-5 pr-3 pt-4 pb-2 shrink-0">
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">All questions</h3>
                      <button type="button" onClick={() => setShowAllQuestions(false)} aria-label="Close" className="w-11 h-11 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300">
                          <X size={22} />
                      </button>
                  </div>
                  <div className="overflow-y-auto px-5 pt-1 pb-[calc(1.5rem+env(safe-area-inset-bottom))] grid grid-cols-6 sm:grid-cols-10 gap-2.5">
                      {questions.map((_, i) => renderNumberBox(i))}
                  </div>
              </div>
          </>
        )}

        {/* --- EXIT CONFIRMATION MODAL --- */}
        <AnimatePresence>
          {showExitModal && (
              <>
                <motion.div 
                    initial={{ opacity: 0 }} animate={{ opacity: 0.5 }} exit={{ opacity: 0 }}
                    onClick={() => setShowExitModal(false)}
                    className="fixed inset-0 bg-black z-40"
                />
                <motion.div
                    initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
                    transition={{ type: "spring", damping: 25, stiffness: 300 }}
                    className="fixed bottom-0 left-0 right-0 bg-white dark:bg-slate-900 rounded-t-[2rem] z-50 p-6 pb-safe shadow-2xl border-t border-slate-100 dark:border-slate-800"
                >
                    <div className="w-12 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto mb-6 mt-2"></div>
                    
                    <div className="flex flex-col items-center text-center mb-8">
                        <div className="w-16 h-16 bg-red-500/10 rounded-full flex items-center justify-center mb-4">
                            <i className="fa-solid fa-arrow-right-from-bracket text-2xl text-red-500"></i>
                        </div>
                        <p className="text-slate-900 dark:text-white font-bold text-lg">Exit Test?</p>
                        <p className="text-slate-500 dark:text-slate-400 text-sm mt-1 max-w-xs leading-relaxed">
                            Your current progress will be lost if you exit without submitting.
                        </p>
                    </div>

                    <div className="flex gap-4 pb-4">
                        <button 
                            onClick={onExit} 
                            className="flex-1 py-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                        >
                            Exit
                        </button>
                        <button 
                            onClick={() => setShowExitModal(false)} 
                            className="flex-1 py-3.5 rounded-xl bg-brand-600 text-white font-bold shadow-lg shadow-brand-500/30 dark:shadow-brand-900 hover:bg-brand-500 transition-colors"
                        >
                            Continue
                        </button>
                    </div>
                </motion.div>
              </>
          )}
      </AnimatePresence>
    </div>
  );
};
