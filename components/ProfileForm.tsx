import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Loader2 } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';
import { answerClass } from '../services/feedService';
import {
  BOARDS, checkForm, CLASSES, dropDraft, findDistricts, FormErrors, formFrom, keepDraft, PRIVACY_URL, ProfileForm as Form, readDraft, saveProfile, tenDigits
} from '../services/profileService';
import { Profile } from '../types';
import { CARD, INK, LINE, MUTED, PAGE, RIGHT, SOFT, TEXT_FONT, WRONG } from '../utils/testLook';
import { isBigText } from '../utils/textSize';
import { LegalLinks } from './LegalLinks';

const STEPS: (keyof Form)[][] = [['full_name', 'mobile_number', 'district'], ['board', 'class_level', 'exam_language', 'marketing_consent', 'guardian_confirmed']];
const NOT_SAVED = 'Could not save. Check your internet and try again. What you typed is still here.';
const BOX = `w-full h-[52px] big:h-16 rounded-xl border bg-white dark:bg-[#141922] text-base outline-none focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20 dark:focus:border-[#38bdf8]`;
const edge = (error?: string) => (error ? 'border-[#bf352c] dark:border-[#ff9a91]' : LINE);

type Change = (field: keyof Form, value: any) => void;
interface Part { form: Form; errors: FormErrors; change: Change }

const Message: React.FC<{ id: string; error?: string }> = ({ id, error }) =>
  error ? <p id={id} className={`mt-1.5 text-[13px] leading-snug ${WRONG}`}>{error}</p> : null;

const District: React.FC<Part> = ({ form, errors, change }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open && isBigText()) box.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [open]);
  const typed = form.district.trim();
  const found = findDistricts(open ? typed : '');
  const isListed = found.some(name => name.toLowerCase() === typed.toLowerCase());
  const pick = (name: string) => { change('district', name); setOpen(false); };
  return (
    <div ref={box} data-field="district">
      <label htmlFor={id} className="block mb-1.5 text-sm font-medium">City or district</label>
      <div className="relative">
        <input
          id={id} value={form.district} autoComplete="off" placeholder="Search your district" maxLength={60}
          role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-invalid={Boolean(errors.district)} aria-describedby={`${id}-error`}
          onChange={event => { change('district', event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={event => {
            if (event.key === 'Escape') setOpen(false);
            if (event.key === 'Enter' && open) { event.preventDefault(); pick(typed && found[0] ? found[0] : typed); }
          }}
          className={`${BOX} pl-4 pr-11 ${edge(errors.district)}`}
        />
        <ChevronDown size={18} className={`absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none transition-transform ${open ? 'rotate-180' : ''} ${MUTED}`} />
      </div>
      {/* Pressing a name must not take the focus from the box first */}
      {open && (
        <ul id={`${id}-list`} role="listbox" onMouseDown={event => event.preventDefault()} className={`mt-1.5 max-h-[204px] overflow-y-auto rounded-xl ${CARD}`}>
          {found.map(name => (
            <li key={name} role="option" aria-selected={name === form.district} onClick={() => pick(name)} className="px-4 min-h-11 py-1 flex items-center justify-between text-[15px] cursor-pointer active:bg-[#f4f5f8] dark:active:bg-[#1a202c]">
              {name}{name === form.district && <Check size={16} />}
            </li>
          ))}
          {typed && !isListed && (
            <li role="option" aria-selected={false} onClick={() => pick(typed)} className={`px-4 min-h-11 py-2.5 flex items-center text-[15px] cursor-pointer ${found.length ? `border-t ${LINE}` : ''}`}>Use “{typed}”</li>
          )}
        </ul>
      )}
      <Message id={`${id}-error`} error={errors.district} />
    </div>
  );
};

const AboutYou: React.FC<Part> = part => {
  const { form, errors, change } = part;
  const id = useId();
  return (
    <div className="space-y-5">
      <div data-field="full_name">
        <label htmlFor={`${id}-name`} className="block mb-1.5 text-sm font-medium">Full name</label>
        <input
          id={`${id}-name`} value={form.full_name} autoComplete="name" autoCapitalize="words" maxLength={60} placeholder="Your name"
          aria-invalid={Boolean(errors.full_name)} aria-describedby={`${id}-name-error`}
          onChange={event => change('full_name', event.target.value)} className={`${BOX} px-4 ${edge(errors.full_name)}`}
        />
        <Message id={`${id}-name-error`} error={errors.full_name} />
      </div>
      <div data-field="mobile_number">
        <label htmlFor={`${id}-mobile`} className="block mb-1.5 text-sm font-medium">Mobile number</label>
        <div className="relative">
          <span className={`absolute left-4 top-0 h-[52px] big:h-16 flex items-center pr-3 border-r ${LINE} ${MUTED}`} aria-hidden="true">+91</span>
          <input
            id={`${id}-mobile`} value={form.mobile_number.replace(/^(\d{5})(\d+)$/, '$1 $2')} type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98765 43210"
            aria-invalid={Boolean(errors.mobile_number)} aria-describedby={`${id}-mobile-error`}
            onChange={event => change('mobile_number', tenDigits(event.target.value))} className={`${BOX} pl-[76px] pr-4 tabular-nums big:pl-[92px] big:pr-1 big:text-[length:calc(26px/var(--tz))] ${edge(errors.mobile_number)}`}
          />
        </div>
        <Message id={`${id}-mobile-error`} error={errors.mobile_number} />
      </div>
      <District {...part} />
    </div>
  );
};

const Choice: React.FC<Part & { field: 'board' | 'class_level' | 'exam_language'; label: string; note?: string; options: { value: string; text: string; small?: string }[] }> = ({ form, errors, change, field, label, note, options }) => {
  const id = useId();
  return (
    <div data-field={field}>
      <p id={id} className="text-sm font-medium">{label}</p>
      {note && <p className={`mt-0.5 text-[13px] leading-snug ${MUTED}`}>{note}</p>}
      <div role="radiogroup" aria-labelledby={id} className={`mt-2 grid gap-2 ${options.length === 4 ? 'grid-cols-4 big:grid-cols-2' : options.length === 3 ? 'grid-cols-3 big:grid-cols-1' : 'grid-cols-2'}`}>
        {options.map(({ value, text, small }) => {
          const chosen = form[field] === value;
          return (
            <button
              key={value} type="button" role="radio" aria-checked={chosen} onClick={() => change(field, value)}
              className={`min-h-[56px] px-1.5 py-2 rounded-xl border text-[15px] leading-tight font-medium transition-colors active:scale-[0.98] ${chosen ? `${INK} border-transparent` : `bg-white dark:bg-[#141922] ${edge(errors[field])}`}`}
            >
              {text}
              {small && <span className={`block mt-0.5 text-xs font-normal ${chosen ? 'opacity-75' : MUTED}`}>{small}</span>}
            </button>
          );
        })}
      </div>
      <Message id={`${id}-error`} error={errors[field]} />
    </div>
  );
};

const Tick: React.FC<{ field: keyof Form; checked: boolean; error?: string; onChange: (on: boolean) => void; children: React.ReactNode }> = ({ field, checked, error, onChange, children }) => (
  <div data-field={field}>
    <label className="flex items-start gap-3 py-1 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} className="peer sr-only" />
      <span className={`mt-px w-[22px] h-[22px] shrink-0 rounded-md border flex items-center justify-center peer-focus-visible:ring-2 peer-focus-visible:ring-[#0284c7] ${checked ? `${INK} border-transparent` : edge(error) + ' bg-white dark:bg-[#141922]'}`}>{checked && <Check size={15} strokeWidth={3} />}</span>
      <span className="text-sm leading-snug">{children}</span>
    </label>
    <Message id={`${field}-error`} error={error} />
  </div>
);

const YourStudy: React.FC<Part> = part => (
  <div className="space-y-5">
    <Choice {...part} field="board" label="Board" options={BOARDS.map(value => ({ value, text: value }))} />
    <Choice {...part} field="class_level" label="Class" note="Tests are for Class 12 for now. Videos are for all four." options={CLASSES.map(value => ({ value, text: `${value}th` }))} />
    <Choice {...part} field="exam_language" label="Exam medium" note="The language you will write your exam in." options={[{ value: 'Hindi', text: 'हिन्दी', small: 'Hindi' }, { value: 'English', text: 'English', small: 'अंग्रेज़ी' }]} />
  </div>
);

const Updates: React.FC<Part> = ({ form, change }) => (
  <Tick field="marketing_consent" checked={form.marketing_consent} onChange={on => change('marketing_consent', on)}>Send me study updates on WhatsApp, SMS or call <span className={MUTED}>(optional)</span></Tick>
);
const Age: React.FC<Part> = ({ form, errors, change }) => (
  <Tick field="guardian_confirmed" checked={form.guardian_confirmed} error={errors.guardian_confirmed} onChange={on => change('guardian_confirmed', on)}>I am 18, or my parent/guardian allows this</Tick>
);

const useForm = (start: Form) => {
  const [form, setForm] = useState(start);
  const [errors, setErrors] = useState<FormErrors>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const change: Change = (field, value) => {
    setForm(old => ({ ...old, [field]: value }));
    setErrors(({ [field]: _gone, ...rest }) => rest);
    setProblem('');
  };
  const show = (found: FormErrors) => {
    setErrors(found);
    const first = page.current?.querySelector(Object.keys(found).map(field => `[data-field="${field}"]`).join());
    first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    first?.querySelector<HTMLElement>('input:not([type=checkbox])')?.focus({ preventScroll: true });
  };
  /** The saved profile, or null when something is wrong; the messages are on the page then. */
  const save = async (fields: (keyof Form)[]): Promise<Profile | null> => {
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
  return { form, errors, problem, busy, page, change, save };
};

/** After the first Google login: two short steps. Home opens when the database says all six are there. */
export const FirstForm: React.FC<{ userId: string; name: string; profile: Profile | null; onDone: (profile: Profile) => void; onLogout: () => void }> = ({ userId, name, profile, onDone, onLogout }) => {
  const [draft] = useState(() => readDraft(userId));
  const { form, errors, problem, busy, page, change, save } = useForm({ ...formFrom(profile, name), ...draft?.form });
  const [step, setStep] = useState(() => (Object.keys(checkForm({ ...formFrom(profile, name), ...draft?.form }, STEPS[0])).length ? 0 : draft?.step ?? (profile?.mobile_number ? 1 : 0)));

  useEffect(() => keepDraft(userId, form, step), [userId, form, step]);
  useEffect(() => { page.current?.scrollTo(0, 0); page.current?.parentElement?.scrollTo(0, 0); }, [step]); // the whole form moves with very big letters
  const back = () => { setStep(0); return true; };
  useBackHandler(back, step === 1);

  const next = async () => {
    // Step 1 goes along again: it may have been changed while this phone was offline
    const saved = await save(step ? [...STEPS[0], ...STEPS[1]] : STEPS[0]);
    if (!saved) return;
    if (!step) setStep(1);
    else if (saved.onboarding_done) {
      dropDraft(userId);
      await answerClass(form.class_level); // Home starts with this class and does not ask for it again
      onDone(saved);
    }
  };

  return (
    <div className={`h-[100dvh] ${PAGE}`} style={TEXT_FONT}>
      <form noValidate onSubmit={event => { event.preventDefault(); next(); }} className="h-full max-w-md mx-auto flex flex-col big:block big:overflow-y-auto hide-scrollbar">
        <header className={`shrink-0 px-6 pt-safe-header big:sticky big:top-0 big:z-10 ${PAGE}`}>
          <div className="min-h-12 flex items-center justify-between">
            {step ? <button type="button" onClick={back} aria-label="Back" className="-ml-2 w-10 h-10 flex items-center justify-center rounded-full active:bg-black/5 dark:active:bg-white/10"><ArrowLeft size={22} /></button> : <span />}
            <span className={`text-[13px] ${MUTED}`}>Step {step + 1} of 2</span>
          </div>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={2} aria-valuenow={step + 1} aria-label="Your profile" className={`h-1 rounded-full overflow-hidden ${SOFT}`}>
            <div className={`h-full rounded-full transition-[width] duration-300 ${INK}`} style={{ width: step ? '100%' : '50%' }} />
          </div>
        </header>
        <div ref={page} className="flex-1 overflow-y-auto hide-scrollbar px-6 py-6">
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">{step ? 'What are you studying?' : 'Tell us about you'}</h1>
          <p className={`mt-1.5 mb-6 text-sm leading-relaxed ${MUTED}`}>
            We ask this to show you the right videos and tests. <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">Privacy Policy</a>
          </p>
          {step ? (
            <>
              <YourStudy form={form} errors={errors} change={change} />
              <div className={`mt-6 pt-4 border-t space-y-2 ${LINE}`}>
                <Age form={form} errors={errors} change={change} />
                <Updates form={form} errors={errors} change={change} />
              </div>
            </>
          ) : <AboutYou form={form} errors={errors} change={change} />}
        </div>
        <footer className="shrink-0 px-6 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          {problem && <p role="alert" className={`mb-3 text-sm leading-snug ${WRONG}`}>{problem}</p>}
          <button type="submit" disabled={busy} className={`w-full min-h-[52px] py-2 rounded-full font-medium flex items-center justify-center active:opacity-80 disabled:opacity-60 ${INK}`}>
            {busy ? <Loader2 size={20} className="animate-spin" aria-label="Saving" /> : step ? 'Start Learning' : 'Next'}
          </button>
          {!step && <button type="button" onClick={onLogout} className={`w-full mt-1 -mb-2 min-h-10 text-[13px] ${MUTED}`}>Use another account</button>}
        </footer>
      </form>
    </div>
  );
};

/** Everything of the form on one page, later. */
export const ProfilePage: React.FC<{ profile: Profile | null; email?: string; onSaved: (profile: Profile) => void; onBack: () => void; onLogout: () => void }> = ({ profile, email, onSaved, onBack, onLogout }) => {
  const { form, errors, problem, busy, page, change, save } = useForm(formFrom(profile));
  const [saved, setSaved] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const edit: Change = (field, value) => { setSaved(false); change(field, value); };
  const part = { form, errors, change: edit };
  const confirmed = Boolean(profile?.guardian_confirmed_at);
  const submit = async () => {
    const done = await save([...STEPS[0], ...STEPS[1]]);
    if (!done) return;
    setSaved(true);
    onSaved(done);
  };
  return (
    <div ref={page} className={`min-h-full ${PAGE}`} style={TEXT_FONT}>
      <header className={`sticky top-0 z-20 px-4 pt-safe-header border-b ${PAGE} ${LINE}`}>
        <div className="max-w-md mx-auto min-h-12 flex items-center gap-2">
          <button type="button" onClick={onBack} aria-label="Back" className="-ml-2 w-10 h-10 flex items-center justify-center rounded-full active:bg-black/5 dark:active:bg-white/10"><ArrowLeft size={22} /></button>
          <h1 className="text-lg font-semibold">Profile</h1>
        </div>
      </header>
      <form noValidate onSubmit={event => { event.preventDefault(); submit(); }} className="max-w-md mx-auto px-6 py-6 space-y-5">
        {email && <p className={`text-sm break-all ${MUTED}`}>Logged in as {email}</p>}
        <AboutYou {...part} />
        <YourStudy {...part} />
        <div className={`pt-4 border-t space-y-2 ${LINE}`}>
          {!confirmed && <Age {...part} />}
          <Updates {...part} />
        </div>
        {problem && <p role="alert" className={`text-sm leading-snug ${WRONG}`}>{problem}</p>}
        <button type="submit" disabled={busy} className={`w-full min-h-[52px] py-2 rounded-full font-medium flex items-center justify-center active:opacity-80 disabled:opacity-60 ${INK}`}>
          {busy ? <Loader2 size={20} className="animate-spin" aria-label="Saving" /> : 'Save'}
        </button>
        <p role="status" className={`!mt-2 min-h-[20px] text-center text-sm ${RIGHT}`}>{saved ? 'Saved' : ''}</p>
        <div className={`pt-4 border-t text-center ${LINE}`}>
          <button type="button" onClick={() => (leaving ? onLogout() : setLeaving(true))} onBlur={() => setLeaving(false)} className={`min-h-11 px-5 text-sm font-medium ${WRONG}`}>{leaving ? 'Tap again to log out' : 'Log out'}</button>
          <p className={`mt-2 pb-[calc(1rem+env(safe-area-inset-bottom))] text-xs ${MUTED}`}><LegalLinks /></p>
        </div>
      </form>
    </div>
  );
};
