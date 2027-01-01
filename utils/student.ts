import { useSyncExternalStore } from 'react';

/**
 * Class and medium of the student, as chosen in the form or changed in the profile.
 * They live in the account (profiles.class_level, profiles.exam_language). The copy here only serves until the profile has come.
 * Students from before the form have no class: for them everything stays as it was.
 */
export type Language = 'hi' | 'en';
interface Student { id: string; classLevel: string | null; medium: Language }

const COPY = 'learnix-student';
const OLD_LANGUAGE = 'raftaar-language'; // one for the whole phone, from before the form
const languageKey = (id: string) => `learnix-language-${id}`;
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch {}
};

let student: Student | null = (() => { try { return JSON.parse(read(COPY) || 'null'); } catch { return null; } })();
let seesClass12 = false; // chosen on the page that says the own class has no tests yet; until the app is closed
const listeners = new Set<() => void>();
const changed = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

const onNewStudy: (() => void)[] = [];
/** Runs when the same student has another class or medium than before: Home and search are made anew. */
export const whenStudyChanges = (run: () => void) => { onNewStudy.push(run); };

export const setStudent = (profile: { id: string; class_level?: string | null; exam_language?: string } | null) => {
  const before = student;
  student = profile && { id: profile.id, classLevel: profile.class_level || null, medium: profile.exam_language === 'Hindi' ? 'hi' : 'en' };
  const isSame = before?.id === student?.id && before?.classLevel === student?.classLevel && before?.medium === student?.medium;
  if (isSame) return;
  seesClass12 = false;
  write(COPY, student && JSON.stringify(student));
  if (before && student && before.id === student.id) onNewStudy.forEach(run => run());
  changed();
};

const languageNow = (): Language => {
  if (student?.classLevel) {
    // What the student switched to counts as long as the medium is the same: a new medium in the profile starts anew
    const [medium, chosen] = (read(languageKey(student.id)) || '').split(':');
    return medium === student.medium && (chosen === 'hi' || chosen === 'en') ? chosen : student.medium;
  }
  const saved = read(OLD_LANGUAGE);
  return saved ? (['Hindi', 'hi'].includes(saved) ? 'hi' : 'en') : student?.medium || 'en';
};

const keepLanguage = (language: Language) => {
  if (student?.classLevel) write(languageKey(student.id), `${student.medium}:${language}`);
  else write(OLD_LANGUAGE, language === 'hi' ? 'Hindi' : 'English');
  changed();
};

/** Language of questions, options and solutions, the same on every test page. */
export const useTestLanguage = (): [Language, () => void] => {
  const language = useSyncExternalStore(subscribe, languageNow);
  return [language, () => keepLanguage(language === 'hi' ? 'en' : 'hi')];
};

/** Hindi was chosen as the medium: chapter names stand in Hindi above and in English below. */
export const useHindiNames = () => useSyncExternalStore(subscribe, () => Boolean(student?.classLevel && student.medium === 'hi'));

/** The class of the form; null for students from before it. */
export const useFormClass = () => useSyncExternalStore(subscribe, () => student?.classLevel || null);

/** There are questions for class 12 only. */
export const useHasNoTests = () => useSyncExternalStore(subscribe, () => Boolean(student?.classLevel && student.classLevel !== '12' && !seesClass12));
export const showClass12 = () => { seesClass12 = true; changed(); };
