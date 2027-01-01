import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Loader2 } from 'lucide-react';
import { Change, Part, useProfileForm } from '../hooks/useProfileForm';
import { BOARD, CLASSES, districtOf, findDistricts, formFrom, ProfileForm as Form, tenDigits } from '../services/profileService';
import { Profile } from '../types';
import { CARD, INK, LINE, MUTED, PAGE, RIGHT, TEXT_FONT, WRONG } from '../utils/testLook';
import { isBigText } from '../utils/textSize';
import { LegalLinks } from './LegalLinks';

const ALL: (keyof Form)[] = ['full_name', 'mobile_number', 'district', 'board', 'class_level', 'exam_language', 'marketing_consent', 'guardian_confirmed'];
const BOX = `w-full h-[52px] big:h-16 rounded-xl border bg-white dark:bg-[#141922] text-base outline-none focus:border-[#0284c7] focus:ring-2 focus:ring-[#0284c7]/20 dark:focus:border-[#38bdf8]`;
const edge = (error?: string) => (error ? 'border-[#bf352c] dark:border-[#ff9a91]' : LINE);

const Message: React.FC<{ id: string; error?: string }> = ({ id, error }) =>
  error ? <p id={id} className={`mt-1.5 text-[13px] leading-snug ${WRONG}`}>{error}</p> : null;

/** Only the districts of Bihar. What is typed is a search; the answer changes when one is chosen. */
const District: React.FC<Part> = ({ form, errors, change }) => {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState<string | null>(null); // null: the list is closed
  const open = typed !== null;
  const found = findDistricts(typed || '');
  useEffect(() => { if (open && isBigText()) box.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [open]);
  const pick = (name: string) => { change('district', name); setTyped(null); };
  const leave = () => {
    const name = typed && districtOf(typed);
    if (name) pick(name); else setTyped(null);
  };
  return (
    <div ref={box} data-field="district">
      <label htmlFor={id} className="block mb-1.5 text-sm font-medium">District</label>
      <div className="relative">
        <input
          id={id} value={typed ?? form.district} autoComplete="off" placeholder={(open && form.district) || 'Search your district or city'} maxLength={60}
          role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-invalid={Boolean(errors.district)} aria-describedby={`${id}-error`}
          onChange={event => setTyped(event.target.value)}
          onFocus={() => setTyped('')}
          onClick={() => setTyped(old => old ?? '')}
          onBlur={leave}
          onKeyDown={event => {
            if (event.key === 'Escape') setTyped(null);
            if (event.key === 'Enter' && open) { event.preventDefault(); if (typed?.trim() && found[0]) pick(found[0]); }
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
          {!found.length && <li className={`px-4 py-3 text-sm ${MUTED}`}>No district in Bihar with this name</li>}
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

const Choice: React.FC<Part & { field: 'class_level' | 'exam_language'; label: React.ReactNode; note?: string; options: { value: string; text: string; small?: string }[] }> = ({ form, errors, change, field, label, note, options }) => {
  const id = useId();
  return (
    <div data-field={field}>
      <p id={id} className="flex items-center gap-2 text-sm font-medium">{label}</p>
      {note && <p className={`mt-0.5 text-[13px] leading-snug ${MUTED}`}>{note}</p>}
      <div role="radiogroup" aria-labelledby={id} className={`mt-2 grid gap-2 ${options.length === 4 ? 'grid-cols-4 big:grid-cols-2' : 'grid-cols-2'}`}>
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
    <Choice {...part} field="class_level" label={<>Class{part.form.board === BOARD && <span className={`px-1.5 rounded border text-[11px] leading-4 tracking-wide ${LINE} ${MUTED}`}>BSEB</span>}</>} note="Tests are for Class 12 for now. Videos are for all four." options={CLASSES.map(value => ({ value, text: `${value}th` }))} />
    <Choice {...part} field="exam_language" label="Exam medium" note="The language you will write your exam in." options={[{ value: 'Hindi', text: 'हिन्दी', small: 'Hindi' }, { value: 'English', text: 'English', small: 'अंग्रेज़ी' }]} />
  </div>
);

const Updates: React.FC<Part> = ({ form, change }) => (
  <Tick field="marketing_consent" checked={form.marketing_consent} onChange={on => change('marketing_consent', on)}>Send me study updates on WhatsApp, SMS or call <span className={MUTED}>(optional)</span></Tick>
);
const Age: React.FC<Part> = ({ form, errors, change }) => (
  <Tick field="guardian_confirmed" checked={form.guardian_confirmed} error={errors.guardian_confirmed} onChange={on => change('guardian_confirmed', on)}>I am 18, or my parent/guardian allows this</Tick>
);

/** Everything of the first form (FirstForm.tsx) on one page, later. In the theme of the app. */
export const ProfilePage: React.FC<{ profile: Profile | null; email?: string; onSaved: (profile: Profile) => void; onBack: () => void; onLogout: () => void }> = ({ profile, email, onSaved, onBack, onLogout }) => {
  const page = useRef<HTMLDivElement>(null);
  const { form, errors, problem, busy, change, save } = useProfileForm(formFrom(profile), found => {
    const first = page.current?.querySelector(Object.keys(found).map(field => `[data-field="${field}"]`).join());
    first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    first?.querySelector<HTMLElement>('input:not([type=checkbox], [role=combobox])')?.focus({ preventScroll: true });
  });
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
