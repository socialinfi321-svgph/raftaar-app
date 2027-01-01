import { Profile } from '../types';
import { supabase } from './supabase';

export const PRIVACY_URL = 'https://learnix-web-ten.vercel.app/privacy';
export const TERMS_URL = 'https://learnix-web-ten.vercel.app/terms';

/** Learnix is for Bihar Board, so nobody is asked. An account that already has another board keeps it. */
export const BOARD = 'Bihar Board';
export const CLASSES = ['9', '10', '11', '12'];

/** The 38 districts of Bihar, with well-known towns that have another name than their district. */
const DISTRICTS: [string, string?][] = [
  ['Araria', 'Forbesganj'], ['Arwal'], ['Aurangabad'], ['Banka'], ['Begusarai', 'Barauni'], ['Bhagalpur'], ['Bhojpur', 'Ara Arrah'], ['Buxar'],
  ['Darbhanga'], ['East Champaran', 'Motihari Raxaul Purvi'], ['Gaya', 'Bodh Gaya'], ['Gopalganj'], ['Jamui'], ['Jehanabad'], ['Kaimur', 'Bhabua'],
  ['Katihar'], ['Khagaria'], ['Kishanganj'], ['Lakhisarai'], ['Madhepura'], ['Madhubani'], ['Munger', 'Jamalpur'], ['Muzaffarpur'],
  ['Nalanda', 'Bihar Sharif Biharsharif'], ['Nawada'], ['Patna', 'Danapur Barh'], ['Purnia', 'Purnea'], ['Rohtas', 'Sasaram Dehri'], ['Saharsa'],
  ['Samastipur'], ['Saran', 'Chapra Chhapra'], ['Sheikhpura'], ['Sheohar'], ['Sitamarhi'], ['Siwan'], ['Supaul'], ['Vaishali', 'Hajipur'],
  ['West Champaran', 'Bettiah Bagaha Paschim']
];

/** Districts for what was typed: first those that start with it, then towns and the rest. */
export const findDistricts = (typed: string): string[] => {
  const text = typed.trim().toLowerCase();
  const all = DISTRICTS.map(([name]) => name);
  if (!text) return all;
  const starts = (names = '') => names.toLowerCase().split(' ').some(word => word.startsWith(text));
  const first = all.filter(name => name.toLowerCase().startsWith(text));
  return [...first, ...DISTRICTS.filter(([name, towns]) => !first.includes(name) && (starts(name) || starts(towns))).map(([name]) => name)];
};

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The district for a name typed in full, also for a town (Hajipur is in Vaishali). Empty when it is none in Bihar, or nothing is typed. */
export const districtOf = (typed: string): string => {
  if (!typed.trim()) return '';
  return DISTRICTS.find(([name, towns]) => sameText(name, typed) || towns?.split(' ').some(town => sameText(town, typed)))?.[0]
    || (sameText(typed, 'Bodh Gaya') ? 'Gaya' : sameText(typed, 'Bihar Sharif') ? 'Nalanda' : '');
};

export interface ProfileForm {
  full_name: string;
  mobile_number: string;
  district: string;
  board: string;
  class_level: string;
  exam_language: string;
  marketing_consent: boolean;
  guardian_confirmed: boolean;
}
export type FormErrors = Partial<Record<keyof ProfileForm, string>>;

export const tenDigits = (typed: string) => {
  const digits = typed.replace(/\D/g, '');
  return (digits.length > 10 ? digits.replace(/^(91|0)(?=\d{10})/, '') : digits).slice(0, 10);
};

const isName = (text: string) => /^[^0-9@<>{}\\/_|]{2,60}$/.test(text.trim()) && /\p{L}/u.test(text);

/** The same rules as save_my_profile() in the database, which has the last word. */
const RULES: Record<keyof ProfileForm, (form: ProfileForm) => string | false> = {
  full_name: form => !isName(form.full_name) && 'Enter your full name, letters only',
  mobile_number: form => (!/^[6-9]\d{9}$/.test(form.mobile_number) || /^(\d)\1{9}$/.test(form.mobile_number)) && 'Enter a correct 10-digit mobile number',
  district: form => !isName(form.district) && 'Choose your district',
  board: () => false,
  class_level: form => !CLASSES.includes(form.class_level) && 'Choose your class',
  exam_language: form => !['Hindi', 'English'].includes(form.exam_language) && 'Choose your medium',
  marketing_consent: () => false,
  guardian_confirmed: form => !form.guardian_confirmed && 'Please tick this to continue'
};
export const checkForm = (form: ProfileForm, fields: (keyof ProfileForm)[]): FormErrors => {
  const errors: FormErrors = {};
  for (const field of fields) {
    const error = RULES[field](form);
    if (error) errors[field] = error;
  }
  return errors;
};

export const formFrom = (profile: Profile | null, name = ''): ProfileForm => ({
  full_name: profile?.full_name || name,
  mobile_number: profile?.mobile_number || '',
  district: profile?.district || '',
  board: profile?.board || BOARD,
  class_level: profile?.class_level || '',
  exam_language: profile?.exam_language || '',
  marketing_consent: Boolean(profile?.marketing_consent),
  guardian_confirmed: Boolean(profile?.guardian_confirmed_at)
});

/** `offline`: nothing was saved, try again. */
export const saveProfile = async (fields: Partial<ProfileForm>): Promise<{ profile?: Profile; errors?: FormErrors; offline?: boolean }> => {
  const { data, error } = await supabase.rpc('save_my_profile', { p: fields }).then(r => r, e => ({ data: null, error: e }));
  if (error || !data) {
    console.warn('[profile]', error?.message);
    return { offline: true };
  }
  return data.saved ? { profile: data.profile } : { errors: data.errors };
};

// ---------- What the old login form asks ----------
export type OldForm = Pick<ProfileForm, 'full_name' | 'mobile_number' | 'district' | 'exam_language'>;
const oldFormKey = (userId: string) => `learnix-old-form-${userId}`;
/**
 * Never keeps a student out: an answer the database refuses (an old account may have a number that is none) is left out,
 * the others are saved. Without internet all of it stays on the phone and goes when the app opens next.
 */
export const saveOldForm = async (userId: string, form: OldForm): Promise<void> => {
  try { localStorage.setItem(oldFormKey(userId), JSON.stringify(form)); } catch {}
  let result = await saveProfile(form);
  if (result.errors) result = await saveProfile(Object.fromEntries(Object.entries(form).filter(([field]) => !(field in result.errors!))));
  if (!result.offline) try { localStorage.removeItem(oldFormKey(userId)); } catch {}
};
export const saveLeftOldForm = async (userId: string): Promise<void> => {
  let left: OldForm | null = null;
  try { left = JSON.parse(localStorage.getItem(oldFormKey(userId)) || 'null'); } catch {}
  if (left) await saveOldForm(userId, left);
};

// ---------- What was typed but not saved yet, on this phone only ----------
const draftKey = (userId: string) => `learnix-form-${userId}`;
/** `isChosen`: the district was really chosen. Forms left in an older version do not have it. */
export const readDraft = (userId: string): { form: ProfileForm; step: number; isChosen?: boolean } | null => {
  try { return JSON.parse(localStorage.getItem(draftKey(userId)) || 'null'); } catch { return null; }
};
export const keepDraft = (userId: string, form: ProfileForm, step: number) => {
  try { localStorage.setItem(draftKey(userId), JSON.stringify({ form, step, isChosen: true })); } catch {}
};
export const dropDraft = (userId: string) => {
  try { localStorage.removeItem(draftKey(userId)); } catch {}
};

// ---------- Is the form complete? Remembered on this phone, so the app opens at once ----------
const doneKey = (userId: string) => `learnix-form-done-${userId}`;
export const isFormDone = (userId: string) => {
  try { return localStorage.getItem(doneKey(userId)) === '1'; } catch { return false; }
};
export const setFormDone = (userId: string) => {
  try { localStorage.setItem(doneKey(userId), '1'); } catch {}
};
