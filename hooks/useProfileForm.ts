import { useState } from 'react';
import { checkForm, FormErrors, ProfileForm, saveProfile } from '../services/profileService';
import { Profile } from '../types';

const NOT_SAVED = 'Could not save. Check your internet and try again. What you typed is still here.';

export type Change = (field: keyof ProfileForm, value: any) => void;
export interface Part { form: ProfileForm; errors: FormErrors; change: Change }

/** The answers, their messages and saving them, for the first form and the Profile page. `onErrors` brings the first wrong answer into view. */
export const useProfileForm = (start: ProfileForm, onErrors: (found: FormErrors) => void) => {
  const [form, setForm] = useState(start);
  const [errors, setErrors] = useState<FormErrors>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const change: Change = (field, value) => {
    setForm(old => ({ ...old, [field]: value }));
    setErrors(({ [field]: _gone, ...rest }) => rest);
    setProblem('');
  };
  const check = (field: keyof ProfileForm) => setErrors(({ [field]: _old, ...rest }) => ({ ...rest, ...checkForm(form, [field]) }));
  const show = (found: FormErrors) => { setErrors(found); onErrors(found); };
  /** The saved profile, or null when something is wrong; the messages are on the page then. */
  const save = async (fields: (keyof ProfileForm)[]): Promise<Profile | null> => {
    const found = checkForm(form, fields);
    if (Object.keys(found).length) { show(found); return null; }
    setBusy(true);
    setProblem('');
    const result = await saveProfile(Object.fromEntries(fields.map(field => [field, typeof form[field] === 'string' ? (form[field] as string).trim() : form[field]])));
    setBusy(false);
    if (result.errors) show(result.errors);
    if (result.offline) setProblem(NOT_SAVED);
    return result.profile || null;
  };
  return { form, errors, problem, busy, change, check, save };
};
