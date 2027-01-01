import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, ChevronDown, Loader2 } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';
import { answerClass } from '../services/feedService';
import {
  BOARD, checkForm, CLASSES, districtOf, dropDraft, findDistricts, FormErrors, formFrom, keepDraft, PRIVACY_URL, ProfileForm as Form, readDraft, saveProfile, tenDigits
} from '../services/profileService';
import { Profile } from '../types';
import { CHOSEN, FIELD, FOCUS, LINE, MAIN, MUTED, PAGE, START_FONT } from '../utils/startLook';
import { RIGHT, WRONG } from '../utils/testLook';
import { isBigText } from '../utils/textSize';
import { LegalLinks } from './LegalLinks';
import { LxMark } from './LxMark';

const STEPS: (keyof Form)[][] = [['full_name', 'mobile_number'], ['district', 'board', 'class_level'], ['exam_language', 'marketing_consent', 'guardian_confirmed']];
const ALL = STEPS.flat();
const TITLES = ['What’s your name and number?', 'Where do you study?', 'How will you write your exam?'];
const NOT_SAVED = 'Could not save. Check your internet and try again. What you typed is still here.';
const LABEL = 'block mb-2 text-sm font-medium';
const BOX = `w-full h-14 big:h-16 rounded-2xl border ${FIELD} text-[17px] outline-none transition-colors placeholder:text-[#77858d] dark:placeholder:text-[#7c8896] focus:border-[#04734f] focus:ring-1 focus:ring-[#04734f] dark:focus:border-[#45c49a] dark:focus:ring-[#45c49a]`;
const BUTTON = `w-full min-h-[54px] py-2 rounded-full text-[17px] font-bold flex items-center justify-center active:opacity-80 disabled:opacity-60 ${MAIN} ${FOCUS}`;
const ROUND = `-ml-2.5 w-11 h-11 flex items-center justify-center rounded-full active:bg-black/5 dark:active:bg-white/10 ${FOCUS}`;
const edge = (error?: string) => (error ? 'border-[#bf352c] dark:border-[#ff9a91]' : LINE);

type Change = (field: keyof Form, value: any) => void;
interface Part { form: Form; errors: FormErrors; change: Change }

const Message: React.FC<{ id: string; error?: string }> = ({ id, error }) =>
  error ? <p id={id} className={`mt-1.5 text-[13px] leading-snug ${WRONG}`}>{error}</p> : null;

const NameAndNumber: React.FC<Part> = ({ form, errors, change }) => {
  const id = useId();
  return (
    <>
      <div data-field="full_name">
        <label htmlFor={`${id}-name`} className={LABEL}>Full name</label>
        <input
          id={`${id}-name`} value={form.full_name} autoComplete="name" autoCapitalize="words" maxLength={60} placeholder="Your name"
          aria-invalid={Boolean(errors.full_name)} aria-describedby={`${id}-name-error`}
          onChange={event => change('full_name', event.target.value)} className={`${BOX} px-4 ${edge(errors.full_name)}`}
        />
        <Message id={`${id}-name-error`} error={errors.full_name} />
      </div>
      <div data-field="mobile_number">
        <label htmlFor={`${id}-mobile`} className={LABEL}>Mobile number</label>
        <div className="relative">
          <span className={`absolute left-4 top-0 h-14 big:h-16 flex items-center text-[17px] ${MUTED}`} aria-hidden="true">+91</span>
          <input
            id={`${id}-mobile`} value={form.mobile_number.replace(/^(\d{5})(\d+)$/, '$1 $2')} type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98765 43210"
            aria-invalid={Boolean(errors.mobile_number)} aria-describedby={`${id}-mobile-error`}
            onChange={event => change('mobile_number', tenDigits(event.target.value))} className={`${BOX} pl-[58px] pr-4 tabular-nums big:pl-[88px] big:pr-1 big:text-[length:calc(26px/var(--tz))] ${edge(errors.mobile_number)}`}
          />
        </div>
        <Message id={`${id}-mobile-error`} error={errors.mobile_number} />
      </div>
    </>
  );
};

/** Only the districts of Bihar. What is typed is a search; the answer changes when one is chosen. */
const District: React.FC<Part> = ({ form, errors, change }) => {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState<string | null>(null); // null: the list is closed
  const open = typed !== null;
  const found = findDistricts(typed || '');
  useEffect(() => { if (open) box.current?.scrollIntoView({ block: isBigText() ? 'center' : 'start', behavior: 'smooth' }); }, [open]);
  const pick = (name: string) => { change('district', name); setTyped(null); };
  const leave = () => {
    const name = typed && districtOf(typed);
    if (name) pick(name); else setTyped(null);
  };
  return (
    <div ref={box} data-field="district" className="scroll-mt-2">
      <label htmlFor={id} className={LABEL}>District</label>
      <div className="relative">
        <input
          id={id} value={typed ?? form.district} autoComplete="off" placeholder={open && form.district ? form.district : 'Search your district or city'} maxLength={60}
          role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-invalid={Boolean(errors.district)} aria-describedby={`${id}-error`}
          onChange={event => setTyped(event.target.value)}
          onFocus={() => setTyped('')}
          onClick={() => setTyped(old => old ?? '')}
          onBlur={leave}
          onKeyDown={event => {
            if (event.key === 'Escape') setTyped(null);
            if (event.key === 'Enter' && open) { event.preventDefault(); if (typed && found[0]) pick(found[0]); }
          }}
          className={`${BOX} pl-4 pr-11 text-ellipsis ${edge(errors.district)}`}
        />
        <ChevronDown size={18} className={`absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none transition-transform ${open ? 'rotate-180' : ''} ${MUTED}`} />
      </div>
      {/* Pressing a name must not take the focus from the box first */}
      {open && (
        <ul id={`${id}-list`} role="listbox" onMouseDown={event => event.preventDefault()} className={`mt-2 max-h-[212px] overflow-y-auto rounded-2xl border ${FIELD} ${LINE}`}>
          {found.map(name => (
            <li key={name} role="option" aria-selected={name === form.district} onClick={() => pick(name)} className="px-4 min-h-12 py-1 flex items-center justify-between text-base cursor-pointer active:bg-[#e9f5f0] dark:active:bg-[#12302a]">
              {name}{name === form.district && <Check size={18} />}
            </li>
          ))}
          {!found.length && <li className={`px-4 py-3.5 text-sm leading-snug ${MUTED}`}>No district in Bihar with this name. Check the spelling.</li>}
        </ul>
      )}
      <Message id={`${id}-error`} error={errors.district} />
    </div>
  );
};

const Choice: React.FC<Part & { field: 'class_level' | 'exam_language'; label: React.ReactNode; note?: string; tall?: boolean; options: { value: string; text: React.ReactNode }[] }> = ({ form, errors, change, field, label, note, tall, options }) => {
  const id = useId();
  return (
    <div data-field={field}>
      <div id={id} className={`${LABEL} flex items-center gap-2`}>{label}</div>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-2 gap-3">
        {options.map(({ value, text }) => {
          const chosen = form[field] === value;
          return (
            <button
              key={value} type="button" role="radio" aria-checked={chosen} onClick={() => change(field, value)}
              className={`relative px-2 rounded-2xl border font-bold transition-[background-color,border-color,transform] duration-150 active:scale-[0.98] ${FOCUS} ${tall ? 'min-h-[112px] text-2xl big:text-[length:calc(34px/var(--tz))]' : 'min-h-[72px] text-xl'} ${chosen ? CHOSEN : `${FIELD} ${edge(errors[field])}`}`}
            >
              {text}
              {chosen && <Check size={16} strokeWidth={3} className="absolute right-3 top-3" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {note && <p className={`mt-2.5 text-[13px] leading-snug ${MUTED}`}>{note}</p>}
      <Message id={`${id}-error`} error={errors[field]} />
    </div>
  );
};

const ClassChoice: React.FC<Part> = part => (
  <Choice
    {...part} field="class_level" options={CLASSES.map(value => ({ value, text: `${value}th` }))}
    label={<>Class{part.form.board === BOARD && <span className={`px-1.5 py-px rounded-md border text-[11px] leading-4 font-bold tracking-wide ${LINE} ${MUTED}`}>BSEB</span>}</>}
  />
);
const Medium: React.FC<Part> = part => (
  <Choice
    {...part} field="exam_language" label="Exam medium" note="Baad mein badal sakte ho" tall
    options={[{ value: 'Hindi', text: <span lang="hi">हिन्दी</span> }, { value: 'English', text: 'English' }]}
  />
);

const Tick: React.FC<{ field: keyof Form; checked: boolean; error?: string; onChange: (on: boolean) => void; children: React.ReactNode }> = ({ field, checked, error, onChange, children }) => (
  <div data-field={field}>
    <label className="min-h-11 py-1 flex items-center gap-3 cursor-pointer">
      <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} className="peer sr-only" />
      <span className={`w-[18px] h-[18px] shrink-0 rounded-[5px] border flex items-center justify-center peer-focus-visible:ring-2 peer-focus-visible:ring-[#04734f] dark:peer-focus-visible:ring-[#45c49a] ${checked ? `${MAIN} border-transparent` : `${FIELD} ${error ? edge(error) : 'border-[#8b9a9f] dark:border-[#5c6a7a]'}`}`}>{checked && <Check size={13} strokeWidth={3.5} />}</span>
      <span className="text-xs leading-[17px]">{children}</span>
    </label>
    {error && <p className={`pl-[30px] text-xs leading-snug ${WRONG}`}>{error}</p>}
  </div>
);
const Age: React.FC<Part> = ({ form, errors, change }) => (
  <Tick field="guardian_confirmed" checked={form.guardian_confirmed} error={errors.guardian_confirmed} onChange={on => change('guardian_confirmed', on)}>I am 18, or my parent/guardian allows this</Tick>
);
const Updates: React.FC<Part> = ({ form, change }) => (
  <Tick field="marketing_consent" checked={form.marketing_consent} onChange={on => change('marketing_consent', on)}>Send me study updates on WhatsApp, SMS or call <span className={MUTED}>(optional)</span></Tick>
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

const SLIDE = { enter: (to: number) => ({ x: `${to * 100}%` }), here: { x: '0%' }, leave: (to: number) => ({ x: `${to * -100}%` }) };

/** After the first Google login: three short steps. Home opens when the database says everything is there. */
export const FirstForm: React.FC<{ userId: string; name: string; profile: Profile | null; onDone: (profile: Profile) => void; onLogout: () => void }> = ({ userId, name, profile, onDone, onLogout }) => {
  const [start] = useState(() => {
    const draft = readDraft(userId);
    const saved = formFrom(profile, name);
    const form: Form = { ...saved, ...draft?.form, board: saved.board };
    form.district = districtOf(form.district);
    // Where it was left, but never past a step with something missing (also for a form kept by the older two-step version)
    const missing = STEPS.findIndex(fields => Object.keys(checkForm(form, fields)).length);
    const last = draft?.step ?? (profile?.mobile_number ? 2 : 0);
    return { form, step: Math.min(last, missing < 0 ? 2 : missing, 2) };
  });
  const { form, errors, problem, busy, page, change, save } = useForm(start.form);
  const [[step, to], setStep] = useState([start.step, 1]); // `to`: 1 forward, -1 back
  const [isDone, setIsDone] = useState(false);

  useEffect(() => keepDraft(userId, form, step), [userId, form, step]);
  useEffect(() => { page.current?.parentElement?.scrollTo(0, 0); }, [step]); // the whole form moves with very big letters
  const back = () => { setStep(([now]) => [Math.max(0, now - 1), -1]); return true; };
  useBackHandler(back, step > 0 && !isDone);

  const next = async () => {
    if (busy) return;
    // The earlier steps go along again: they may have been changed while this phone was offline
    const saved = await save(STEPS.slice(0, step + 1).flat());
    if (!saved) return;
    if (step < 2) setStep([step + 1, 1]);
    else if (saved.onboarding_done) {
      setIsDone(true);
      dropDraft(userId);
      // Home starts with this class and does not ask for it again
      await Promise.all([answerClass(form.class_level), new Promise(done => setTimeout(done, 900))]);
      onDone(saved);
    }
  };

  if (isDone) return (
    <div role="status" className={`h-[100dvh] px-6 flex flex-col items-center justify-center gap-5 text-center ${PAGE}`} style={START_FONT}>
      <LxMark className="w-16 animate-pulse" />
      <p className="text-lg font-bold">Aapka home taiyar ho raha hai</p>
    </div>
  );

  const part = { form, errors, change };
  return (
    <div className={`h-[100dvh] ${PAGE}`} style={START_FONT}>
      <form noValidate onSubmit={event => { event.preventDefault(); next(); }} className="h-full max-w-md mx-auto flex flex-col big:block big:overflow-y-auto hide-scrollbar">
        <header className={`shrink-0 px-6 pt-safe-header big:sticky big:top-0 big:z-10 ${PAGE}`}>
          <div className="min-h-14 flex items-center justify-between">
            {step ? <button type="button" onClick={back} aria-label="Back" className={ROUND}><ArrowLeft size={24} /></button> : <LxMark className="w-8" />}
            <span aria-label={`Step ${step + 1} of 3`} className={`text-sm font-medium tabular-nums ${MUTED}`}>{step + 1} / 3</span>
          </div>
        </header>
        <div ref={page} className="relative flex-1 min-h-0 overflow-hidden big:overflow-x-clip">
          <AnimatePresence initial={false} custom={to} mode="popLayout">
            <motion.div
              key={step} custom={to} variants={SLIDE} initial="enter" animate="here" exit="leave" transition={{ duration: 0.25, ease: [0.2, 0.7, 0.2, 1] }}
              className="w-full h-full big:h-auto overflow-y-auto hide-scrollbar px-6 pt-3 pb-6"
            >
              <h1 className="mb-7 text-[28px] leading-[1.18] font-bold tracking-[-0.02em] [text-wrap:balance]">{TITLES[step]}</h1>
              <div className="space-y-6">
                {step === 0 && (
                  <>
                    <NameAndNumber {...part} />
                    <p className={`text-[13px] leading-relaxed ${MUTED}`}>We ask this to show you the right videos and tests. <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">Privacy Policy</a></p>
                  </>
                )}
                {step === 1 && <><District {...part} /><ClassChoice {...part} /></>}
                {step === 2 && <><Medium {...part} /><div><Age {...part} /><Updates {...part} /></div></>}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
        <footer className="shrink-0 px-6 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          {problem && <p role="alert" className={`mb-3 text-sm leading-snug ${WRONG}`}>{problem}</p>}
          <button type="submit" disabled={busy} className={BUTTON}>
            {busy ? <Loader2 size={20} className="animate-spin" aria-label="Saving" /> : step === 2 ? 'Start learning' : 'Next'}
          </button>
          {!step && <button type="button" onClick={onLogout} className={`w-full mt-1 -mb-2 min-h-11 text-[13px] ${MUTED}`}>Use another account</button>}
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
    const done = await save(ALL);
    if (!done) return;
    setSaved(true);
    onSaved(done);
  };
  return (
    <div ref={page} className={`min-h-full ${PAGE}`} style={START_FONT}>
      <header className={`sticky top-0 z-20 px-4 pt-safe-header border-b ${PAGE} ${LINE}`}>
        <div className="max-w-md mx-auto min-h-12 flex items-center gap-2">
          <button type="button" onClick={onBack} aria-label="Back" className={ROUND}><ArrowLeft size={22} /></button>
          <h1 className="text-lg font-semibold">Profile</h1>
        </div>
      </header>
      <form noValidate onSubmit={event => { event.preventDefault(); submit(); }} className="max-w-md mx-auto px-6 py-6 space-y-6">
        {email && <p className={`text-sm break-all ${MUTED}`}>Logged in as {email}</p>}
        <NameAndNumber {...part} />
        <District {...part} />
        <ClassChoice {...part} />
        <Medium {...part} />
        <div className={`pt-4 border-t ${LINE}`}>
          {!confirmed && <Age {...part} />}
          <Updates {...part} />
        </div>
        {problem && <p role="alert" className={`text-sm leading-snug ${WRONG}`}>{problem}</p>}
        <button type="submit" disabled={busy} className={BUTTON}>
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
