import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Check } from 'lucide-react';
import { api } from '../services/api';
import { useBackHandler } from '../hooks/useBackHandler';
import { ChapterName } from './ChapterName';
import { CARD_FONT, CARD_NOTE, CARD_TITLE, ChapterCount, ChapterIcon, FONT, SUBJECTS_DATA, SubjectArt, SubjectItem } from './PracticeScreen';

interface InfinityPracticeModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  onStartSession: (subject: string, chapters: string[]) => void;
  initialSubject?: string | null;
  onUpdateSubject: (subject: string | null) => void;
  instantOpen?: boolean;
}

type Chapter = { en: string; hi: string; count: number };

const MIN_CHAPTERS = 2;
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0b7d74]';
const CHAPTER_CARD = 'w-full h-16 px-4 rounded-2xl border flex items-center gap-4 text-left';

const LOOP = 'M80 45C98 72 112 78 125 78A33 33 0 0 0 125 12C112 12 98 18 80 45C62 72 48 78 35 78A33 33 0 0 1 35 12C48 12 62 18 80 45Z';

// Infinity ribbon. The left loop holds the subject, or a question mark on the subject list
const InfinityArt = ({ subject }: { subject?: SubjectItem }) => (
  <svg className="absolute right-4 bottom-11 w-[42vw] max-w-[176px]" viewBox="-7 2 174 86" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="infinity-ribbon" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="160" y2="0">
        <stop offset="0" stopColor="#12a594" /><stop offset="0.5" stopColor="#1c8fd1" /><stop offset="1" stopColor="#35c4c9" />
      </linearGradient>
    </defs>
    <circle cx="35" cy="45" r="26" fill="#ffffff" />
    <circle cx="125" cy="45" r="26" fill="#ffffff" />
    <path d={LOOP} stroke="url(#infinity-ribbon)" strokeWidth="15" strokeLinejoin="round" />
    <path d="M75 52.500L85 37.500" stroke="#0b5f86" strokeOpacity="0.4" strokeWidth="19" />
    <path d="M62 67C70 60 75 53 80 45C85 37 90 30 98 23" stroke="url(#infinity-ribbon)" strokeWidth="15" />
    <path d="M14 36A23 23 0 0 1 35 9.500M128 9.500A35 35 0 0 1 157 32" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="3" strokeLinecap="round" />
    {subject ? (
      <g transform="translate(22.500 32) scale(0.42)"><SubjectArt id={subject.id} color={subject.color} light={subject.light === '#ffffff' ? '#ffb224' : subject.light} /></g>
    ) : (
      <g stroke="#0b7d74" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M27.500 38A7.500 7.500 0 1 1 38 45Q35 46.500 35 50" /><path d="M35 58V58.100" />
      </g>
    )}
    <path d="M114 46L122 54L137 38" stroke="#e08a00" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const InfinityHeader = ({ title, subtitle, subject, onBack }: { title: string; subtitle: string; subject?: SubjectItem; onBack: () => void }) => (
  <div className="relative overflow-hidden pt-safe-header pb-16 bg-gradient-to-br from-[#e3f9ee] via-[#c5f0ea] to-[#bfdffb] dark:from-[#06282a] dark:via-[#0a2c3a] dark:to-[#10264a]">
    {/* Rings around the ribbon */}
    <svg className="absolute top-0 right-0 h-full opacity-60 dark:opacity-10" viewBox="0 0 216 210" preserveAspectRatio="xMaxYMid slice" fill="none" stroke="#ffffff" strokeWidth="14" aria-hidden="true">
      <circle cx="176" cy="96" r="52" /><circle cx="176" cy="96" r="90" /><circle cx="176" cy="96" r="128" />
    </svg>
    <button
      type="button"
      onClick={onBack}
      aria-label="Back"
      className={`relative z-10 ml-2.5 w-11 h-11 rounded-full flex items-center justify-center text-[#15161c] dark:text-white active:scale-95 transition-transform ${FOCUS}`}
    >
      <ArrowLeft size={24} strokeWidth={2.2} />
    </button>
    <h1 className="relative z-10 mt-2 px-5 text-[clamp(1.75rem,8.6vw,2.1rem)] leading-[1.28] font-bold tracking-tight">
      <span className="block text-[#0b7d74] dark:text-[#5eead4]">{title}</span>
      <span className="block text-[#15161c] dark:text-white">{subtitle}</span>
    </h1>
    <InfinityArt subject={subject} />
    {/* Curved lower edge */}
    <svg className="absolute -bottom-0.5 left-0 w-full h-[34px] text-white dark:text-slate-950" viewBox="0 0 100 32" preserveAspectRatio="none" fill="currentColor" aria-hidden="true">
      <path d="M0 0Q50 44 100 0V32H0Z" />
    </svg>
  </div>
);

export const InfinityPracticeModal: React.FC<InfinityPracticeModalProps> = ({
  isOpen,
  onClose,
  userId,
  onStartSession,
  initialSubject,
  onUpdateSubject,
  instantOpen = false
}) => {
  // The address decides which page is open: no subject shows the subjects, a subject shows its chapters
  const selectedSubject = (isOpen && initialSubject) || null;
  const subjectData = SUBJECTS_DATA.find(s => s.id === selectedSubject);

  const [loaded, setLoaded] = useState<{ subject: string; chapters: Chapter[] } | null>(null);
  const [selectedChapters, setSelectedChapters] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const loading = loaded?.subject !== selectedSubject;
  const chapters = loading ? [] : loaded!.chapters;
  const canStart = !loading && selectedChapters.length >= MIN_CHAPTERS;

  const handleAppBack = () => {
    if (selectedSubject) onUpdateSubject(null);
    else onClose();
    return true;
  };

  useBackHandler(handleAppBack, isOpen);

  useEffect(() => {
    setLoaded(null);
    setSelectedChapters([]);
    if (!selectedSubject) return;

    let isCurrent = true;
    const show = (data: Chapter[]) => {
      if (!isCurrent) return;
      setLoaded({ subject: selectedSubject, chapters: data });
      setSelectedChapters(data.slice(0, 3).map(c => c.en)); // a quick start
    };
    api.getChapterStats(selectedSubject).then(show, () => show([]));
    return () => { isCurrent = false; };
  }, [selectedSubject]);

  const toggleChapter = (name: string) => {
    setSelectedChapters(prev => prev.includes(name) ? prev.filter(c => c !== name) : [...prev, name]);
  };

  const handleStart = async () => {
    if (!selectedSubject || !canStart) return;
    setCreating(true);
    try {
      await api.createPracticeSession(userId, selectedSubject, selectedChapters);
    } finally {
      setCreating(false);
    }
    onStartSession(selectedSubject, selectedChapters);
  };

  // Same movement as the page slide in index.css
  const side = selectedSubject ? 1 : -1;
  const page = {
    enter: { x: `${side * 25}%`, opacity: 0 },
    show: { x: '0%', opacity: 1, transition: { duration: 0.24, ease: [0, 0, 0.2, 1] } },
    leave: (to: number) => ({ x: `${to * -25}%`, opacity: 0, transition: { duration: 0.15, ease: [0.4, 0, 1, 1] } })
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <React.Fragment key="infinity">
          <motion.div
            key="shade"
            initial={{ opacity: instantOpen ? 0.5 : 0 }}
            animate={{ opacity: 0.5 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black z-40"
          />

          <motion.div
            key="panel"
            initial={{ x: instantOpen ? 0 : '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className="fixed inset-y-0 right-0 w-full max-w-md bg-white dark:bg-slate-950 z-50 shadow-2xl h-[100dvh] overflow-hidden transition-colors duration-300"
            style={FONT}
          >
            <AnimatePresence mode="wait" initial={false} custom={side}>
              <motion.div
                key={selectedSubject || 'subjects'}
                custom={side}
                variants={page}
                initial="enter"
                animate="show"
                exit="leave"
                className="h-full flex flex-col"
              >
                <div className="flex-1 min-h-0 overflow-y-auto hide-scrollbar">
                  <InfinityHeader
                    title={selectedSubject ? subjectData?.name || selectedSubject : 'Infinity'}
                    subtitle={selectedSubject ? 'Chapters' : 'Subjects'}
                    subject={subjectData}
                    onBack={handleAppBack}
                  />

                  {!selectedSubject ? (
                    <div className="relative -mt-0.5 bg-white dark:bg-slate-950 grid grid-cols-2 gap-3 px-4 pt-3 pb-[calc(2rem+env(safe-area-inset-bottom))]" style={CARD_FONT}>
                      {SUBJECTS_DATA.map(subj => (
                        <button
                          type="button"
                          key={subj.id}
                          onClick={() => onUpdateSubject(subj.id)}
                          className={`relative overflow-hidden h-32 p-4 rounded-3xl flex flex-col items-start text-left bg-white dark:bg-slate-900 active:scale-[0.97] transition-transform ${FOCUS}`}
                        >
                          <span className="absolute inset-0 opacity-[0.11] dark:opacity-[0.16]" style={{ backgroundColor: subj.color }} />
                          <span className={`relative w-full ${CARD_TITLE}`}>{subj.name}</span>
                          <span className={`relative ${CARD_NOTE}`}><ChapterCount subject={subj.id} /></span>
                          <svg className="absolute right-4 bottom-4 w-11 h-11 overflow-visible dark:brightness-125" viewBox="-2 -2 64 66" aria-hidden="true">
                            <SubjectArt id={subj.id} color={subj.color} light={subj.light} />
                          </svg>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="relative -mt-0.5 bg-white dark:bg-slate-950 space-y-3 px-4 pt-3 pb-6" style={CARD_FONT}>
                      {loading ? (
                        Array.from({ length: 7 }).map((_, idx) => (
                          <div key={idx} className={`${CHAPTER_CARD} border-[#dde8e8] dark:border-slate-800 animate-pulse`}>
                            <span className="w-6 h-6 rounded-full bg-[#e2eded] dark:bg-slate-800"></span>
                            <span className="h-4 w-1/2 rounded bg-[#e2eded] dark:bg-slate-800"></span>
                          </div>
                        ))
                      ) : chapters.length > 0 ? (
                        chapters.map((chapter, idx) => {
                          const isSelected = selectedChapters.includes(chapter.en);
                          return (
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={isSelected}
                              key={chapter.en}
                              onClick={() => toggleChapter(chapter.en)}
                              className={`${CHAPTER_CARD} transition-colors ${FOCUS} ${isSelected
                                ? 'border-[#12a594] bg-[#e6f7f3] dark:border-[#2dd4bf]/60 dark:bg-[#0b2f33]'
                                : 'border-[#dde8e8] bg-white dark:border-slate-800 dark:bg-slate-950'}`}
                            >
                              <ChapterIcon subject={selectedSubject} name={chapter.en} index={idx} />
                              <span className="flex-1 min-w-0">
                                <ChapterName name={chapter.en} hindi={chapter.hi} className={CARD_TITLE}>
                                  {english => (
                                    <span className={`block truncate ${CARD_NOTE}`}>
                                      {chapter.count} Qs{english || (chapter.hi && chapter.hi !== chapter.en) ? ` · ${english || chapter.hi}` : ''}
                                    </span>
                                  )}
                                </ChapterName>
                              </span>
                              <span className={`shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-[#0b7d74] border-[#0b7d74] text-white' : 'border-[#b4c6c7] dark:border-slate-600'}`}>
                                {isSelected && <Check size={14} strokeWidth={3.2} />}
                              </span>
                            </button>
                          );
                        })
                      ) : (
                        <p className="py-12 text-center text-base text-[#4d5163] dark:text-slate-300">This subject has no chapters yet.</p>
                      )}
                    </div>
                  )}
                </div>

                {selectedSubject && (
                  <div className="shrink-0 flex items-center gap-4 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-[#dde8e8] dark:border-slate-800" style={CARD_FONT}>
                    <span className="flex-1 min-w-0" aria-live="polite">
                      <span className={CARD_TITLE}>{selectedChapters.length} selected</span>
                      <span className={`block ${CARD_NOTE}`}>{loading || canStart ? `of ${chapters.length} chapters` : `Choose at least ${MIN_CHAPTERS}`}</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleStart}
                      disabled={!canStart || creating}
                      className={`h-12 px-10 rounded-full text-sm font-semibold text-white bg-[#0b7d74] active:bg-[#096a62] disabled:opacity-40 transition-colors ${FOCUS}`}
                    >
                      {creating ? 'Starting...' : 'Start'}
                    </button>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </React.Fragment>
      )}
    </AnimatePresence>
  );
};
