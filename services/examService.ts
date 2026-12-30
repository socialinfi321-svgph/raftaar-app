import { Question } from '../types';
import { api } from './api';
import { newId, toTestAnswers } from './historyService';
import { fetchTestQuestions, ReviewedQuestion } from './libraryService';
import { supabase } from './supabase';

/**
 * A test on a chapter the student has watched, taken like a real exam: nothing says right or wrong before it is handed in.
 * It is kept on the phone with every tap, so a call, a lost connection or a closed app loses nothing. The clock goes on meanwhile.
 */
export type Option = 'A' | 'B' | 'C' | 'D';
export interface ExamPaper {
  sessionId: string; // also of the saved result: handing in twice saves it once
  userId: string;
  chapterId: number;
  subject: string;
  chapter: string;
  minutes: number;
  questions: Question[];
  answers: Record<number, Option>; // place in the test -> answer
  marked: number[];
  seen: number[];
  startedAt: number | null; // null while the rules are read
}
export interface Report {
  id: string;
  chapterId: number | null;
  subject: string;
  chapter: string;
  correct: number;
  wrong: number;
  skipped: number;
  seconds: number;
  at: string;
}

const KEY = 'learnix-exam';

export const keepExam = (paper: ExamPaper) => {
  try { localStorage.setItem(KEY, JSON.stringify(paper)); } catch {}
};
export const dropExam = () => {
  try { localStorage.removeItem(KEY); } catch {}
};
/** The test that is not handed in yet. */
export const openExam = (userId: string | undefined): ExamPaper | null => {
  try {
    const paper = JSON.parse(localStorage.getItem(KEY) || 'null') as ExamPaper | null;
    return paper && paper.userId === userId && paper.questions?.length ? paper : null;
  } catch {
    return null;
  }
};

export const secondsLeft = (paper: ExamPaper) =>
  paper.startedAt === null ? paper.minutes * 60 : Math.max(0, Math.ceil((paper.startedAt + paper.minutes * 60000 - Date.now()) / 1000));

export const newExam = async (userId: string, test: { chapter_id: number; subject: string; chapter: string }): Promise<ExamPaper | null> => {
  const questions = await fetchTestQuestions(test.chapter_id);
  if (!questions.length) return null;
  const paper: ExamPaper = {
    sessionId: newId(), userId, chapterId: test.chapter_id, subject: test.subject, chapter: test.chapter, minutes: questions.length,
    questions, answers: {}, marked: [], seen: [0], startedAt: null
  };
  keepExam(paper);
  return paper;
};

const isRight = (question: Question, option?: string | null) => Boolean(option) && option === (question.correct_option || '').toUpperCase();

export const checkExam = (paper: ExamPaper): { report: Report; questions: ReviewedQuestion[] } => {
  const questions = paper.questions.map((q, i) => {
    const option = paper.answers[i] ?? null;
    return { ...q, chosen_option: option, is_correct: option ? isRight(q, option) : null };
  });
  const correct = questions.filter(q => q.is_correct).length;
  const skipped = questions.filter(q => !q.chosen_option).length;
  return {
    questions,
    report: {
      id: paper.sessionId, chapterId: paper.chapterId, subject: paper.subject, chapter: paper.chapter,
      correct, skipped, wrong: questions.length - correct - skipped,
      seconds: paper.startedAt ? Math.min(paper.minutes * 60, Math.round((Date.now() - paper.startedAt) / 1000)) : 0,
      at: new Date().toISOString()
    }
  };
};

/** False when it could not be saved: the paper stays on the phone and can be handed in again. */
export const saveExam = async (paper: ExamPaper, report: Report): Promise<boolean> => {
  try {
    const { error } = await supabase.from('user_test_sessions').insert({
      id: report.id, user_id: paper.userId, test_type: 'Mock', subject: report.subject, total_questions: paper.questions.length,
      correct_count: report.correct, wrong_count: report.wrong, skipped_count: report.skipped, time_taken_seconds: report.seconds, created_at: report.at
    });
    const isSavedBefore = error?.code === '23505';
    if (error && !isSavedBefore) return false;
    const answers = toTestAnswers(paper.questions, (_, i) => paper.answers[i]);
    if (answers.length) {
      const saved = await supabase.rpc('save_test_answers', { p_session_id: report.id, p_source: 'class_12', p_answers: answers });
      if (saved.error) return false;
    }
    if (!isSavedBefore) api.submitExamAnswers(paper.userId, paper.questions.flatMap((q, i) => (paper.answers[i] ? [{ id: q.id, isCorrect: isRight(q, paper.answers[i]) }] : [])));
    return true;
  } catch {
    return false;
  }
};

let areReportsMissing = false; // until chapter-tests.sql is applied
/** Finished tests, newest first. */
export const fetchReports = async (): Promise<Report[]> => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return [];
  if (!areReportsMissing) {
    const { data, error } = await supabase.rpc('get_my_reports');
    if (!error) return Array.isArray(data) ? data : [];
    if (error.code !== 'PGRST202' && error.code !== '42883') throw error;
    areReportsMissing = true;
  }
  const { data, error } = await supabase.from('user_test_sessions')
    .select('id, subject, correct_count, wrong_count, skipped_count, time_taken_seconds, created_at')
    .eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  return (data || []).map(t => ({
    id: t.id, chapterId: null, subject: t.subject || 'Test', chapter: `${t.subject || ''} test`.trim(),
    correct: t.correct_count, wrong: t.wrong_count, skipped: t.skipped_count, seconds: t.time_taken_seconds || 0, at: t.created_at
  }));
};
