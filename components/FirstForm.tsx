import React, { useEffect, useId, useRef, useState } from 'react';
import './firstForm.css';
import { Loader2 } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';
import { Part, useProfileForm } from '../hooks/useProfileForm';
import { answerClass } from '../services/feedService';
import {
  BOARD, checkForm, CLASSES, districtOf, dropDraft, findDistricts, formFrom, keepDraft, ProfileForm as Form, readDraft, tenDigits
} from '../services/profileService';
import { Profile } from '../types';
import { usePaneHeight } from './PosterWall';

const STEPS: (keyof Form)[][] = [['full_name', 'mobile_number'], ['district', 'board', 'class_level'], ['exam_language', 'marketing_consent', 'guardian_confirmed']];
const TITLES = ['Chaliye, pehle jaan-pehchaan', 'Kahan se ho, kis class mein?', 'Kis bhasha mein padhna hai?'];
const MEDIUMS = [
  { value: 'Hindi', text: 'हिन्दी', letter: 'अ', look: { background: '#ffe6ef', color: '#b3175a' } },
  { value: 'English', text: 'English', letter: 'A', look: { background: '#def3f6', color: '#0a6271' } }
];

const Message: React.FC<{ id: string; error?: string }> = ({ id, error }) => (error ? <p id={id} className="lx-err">{error}</p> : null);

const NameAndNumber: React.FC<Part & { check: (field: keyof Form) => void }> = ({ form, errors, change, check }) => {
  const id = useId();
  return (
    <>
      <div data-field="full_name">
        <label className={`lx-f ${form.full_name ? 'lx-on' : ''} ${errors.full_name ? 'lx-bad' : ''}`}>
          <span>Full name</span>
          <input
            value={form.full_name} autoComplete="name" autoCapitalize="words" maxLength={60} aria-invalid={Boolean(errors.full_name)} aria-describedby={`${id}-name`}
            onChange={event => change('full_name', event.target.value)} onBlur={() => form.full_name && check('full_name')}
          />
        </label>
        <Message id={`${id}-name`} error={errors.full_name} />
      </div>
      <div data-field="mobile_number">
        <label className={`lx-f lx-tel ${form.mobile_number ? 'lx-on' : ''} ${errors.mobile_number ? 'lx-bad' : ''}`}>
          <span>Mobile number</span><em aria-hidden="true">+91</em>
          <input
            value={form.mobile_number.replace(/^(\d{5})(\d+)$/, '$1 $2')} type="tel" inputMode="numeric" autoComplete="tel-national" aria-invalid={Boolean(errors.mobile_number)} aria-describedby={`${id}-mobile`}
            onChange={event => change('mobile_number', tenDigits(event.target.value))} onBlur={() => form.mobile_number && check('mobile_number')}
          />
        </label>
        <Message id={`${id}-mobile`} error={errors.mobile_number} />
      </div>
    </>
  );
};

/** All 38 districts of Bihar, or those for the district or town that is typed. */
const DistrictSheet: React.FC<{ isOpen: boolean; chosen: string; onPick: (name: string) => void; onClose: () => void }> = ({ isOpen, chosen, onPick, onClose }) => {
  const [typed, setTyped] = useState('');
  const sheet = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const found = findDistricts(typed);
  useEffect(() => {
    if (!isOpen) return;
    setTyped('');
    list.current?.scrollTo(0, 0);
    sheet.current?.focus({ preventScroll: true });
  }, [isOpen]);
  useBackHandler(() => { onClose(); return true; }, isOpen);
  return (
    <div ref={sheet} role="dialog" aria-modal="true" aria-label="Apna zila chuno" tabIndex={-1} className={`lx-sheet ${isOpen ? 'lx-open' : ''}`} onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
      <div className="lx-in">
        <div className="lx-bar"><b>Apna zila chuno</b><button type="button" className="lx-back lx-close" aria-label="Close" onClick={onClose}>✕</button></div>
        <label className={`lx-f ${typed ? 'lx-on' : ''}`}>
          <span>Zila ya shahar likho</span>
          <input
            value={typed} autoComplete="off" maxLength={60} onChange={event => { setTyped(event.target.value); list.current?.scrollTo(0, 0); }}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (typed.trim() && found[0]) onPick(found[0]); } }}
          />
        </label>
        <ul ref={list}>
          {found.map(name => <li key={name}><button type="button" aria-pressed={name === chosen} onClick={() => onPick(name)}>{name}</button></li>)}
          {!found.length && <li className="lx-none" role="status">Bihar mein is naam ka zila nahi mila</li>}
        </ul>
      </div>
    </div>
  );
};

const Tick: React.FC<{ field: keyof Form; checked: boolean; error?: string; onChange: (on: boolean) => void; children: React.ReactNode }> = ({ field, checked, error, onChange, children }) => (
  <div data-field={field}>
    <button type="button" role="checkbox" aria-checked={checked} className={`lx-tick ${checked ? 'lx-on' : ''} ${error ? 'lx-bad' : ''}`} onClick={() => onChange(!checked)}><s aria-hidden="true">✓</s><span>{children}</span></button>
    <Message id={`${field}-error`} error={error} />
  </div>
);

/** One step: its title, its questions and its button, in the same place as the words of the login page. */
const Step: React.FC<{ number: number; now: number; problem: string; busy: boolean; isReady: boolean; onBack: () => void; onNext: () => void; children: React.ReactNode }> = ({ number, now, problem, busy, isReady, onBack, onNext, children }) => {
  const pane = useRef<HTMLFormElement>(null);
  const isHere = number === now;
  usePaneHeight(isHere ? pane : { current: null }, isHere);
  return (
    <div className={`lx-step ${number < now ? 'lx-past' : number > now ? 'lx-next' : ''}`} aria-hidden={!isHere}>
      <form ref={pane} noValidate className="lx-pane" onSubmit={event => { event.preventDefault(); onNext(); }}>
        <div className="lx-scroll">
          <div className="lx-in">
            <div className="lx-bar">
              <button type="button" className="lx-back" aria-label="Back" onClick={onBack}>
                <svg width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 13H4M12 5l-8 8 8 8" /></svg>
              </button>
              <h2>{TITLES[number]}</h2><span className="lx-num" aria-label={`Step ${number + 1} of 3`}>{number + 1} / 3</span>
            </div>
            <div className="lx-body">{children}</div>
          </div>
        </div>
        <div className="lx-foot"><div className="lx-in">
          {problem && <p role="alert" className="lx-err">{problem}</p>}
          <button type="submit" className="lx-go" aria-disabled={!isReady}>
            {busy ? <Loader2 size={20} className="animate-spin" aria-label="Saving" /> : number === 2 ? 'Start learning' : 'Next'}
          </button>
        </div></div>
      </form>
    </div>
  );
};

/** After the first Google login: three short steps over the posters. Home opens when the database says everything is there. */
export const FirstForm: React.FC<{ userId: string; name: string; profile: Profile | null; onDone: (profile: Profile) => void; onLogout: () => void }> = ({ userId, name, profile, onDone, onLogout }) => {
  const [start] = useState(() => {
    const draft = readDraft(userId);
    const saved = formFrom(profile, name);
    const form: Form = { ...saved, ...draft?.form, board: saved.board };
    form.district = districtOf(form.district);
    // An older form filled in Arwal by itself when nothing was chosen: ask again
    if (form.district === 'Arwal' && !draft?.isChosen) form.district = '';
    // Where it was left, but never past a step with something missing
    const missing = STEPS.findIndex(fields => Object.keys(checkForm(form, fields)).length);
    const last = draft?.step ?? (profile?.mobile_number ? 2 : 0);
    return { form, step: Math.min(last, missing < 0 ? 2 : missing, 2) };
  });
  const screens = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(start.step);
  const [now, setNow] = useState(-1); // the step on the screen; the first one slides in after the login
  const [isOpen, setIsOpen] = useState(false); // the districts
  const [isLeaving, setIsLeaving] = useState(false);
  const { form, errors, problem, busy, change, check, save } = useProfileForm(start.form, found => {
    const first = STEPS.findIndex(fields => fields.some(field => found[field]));
    if (first < 0) return;
    setStep(first);
    const field = STEPS[first].find(each => found[each]);
    const box = screens.current?.querySelector<HTMLElement>(`[data-field="${field}"]`);
    // The messages have to be on the page first
    requestAnimationFrame(() => {
      box?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
      show(box);
    });
  });

  useEffect(() => {
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setNow(step)); });
    return () => cancelAnimationFrame(frame);
  }, [step]);
  useEffect(() => keepDraft(userId, form, step), [userId, form, step]);

  // The box that is typed in stays above the keyboard
  useEffect(() => {
    const view = window.visualViewport;
    const look = () => { if (document.activeElement?.tagName === 'INPUT') show(document.activeElement.closest<HTMLElement>('[data-field]')); };
    view?.addEventListener('resize', look);
    return () => view?.removeEventListener('resize', look);
  }, []);

  const back = () => {
    if (busy || isLeaving) return true;
    (document.activeElement as HTMLElement | null)?.blur();
    if (step) setStep(step - 1); else onLogout(); // the page before the first step is the login
    return true;
  };
  useBackHandler(back, step > 0);

  const next = async () => {
    if (busy || isLeaving) return;
    // The earlier steps go along again: they may have been changed while this phone was offline
    const saved = await save(STEPS.slice(0, step + 1).flat());
    if (!saved) return;
    (document.activeElement as HTMLElement | null)?.blur();
    if (step < 2) { setStep(step + 1); return; }
    if (!saved.onboarding_done) return;
    setIsLeaving(true);
    await answerClass(form.class_level); // Home starts with this class and does not ask for it again
    dropDraft(userId);
    onDone(saved);
  };

  const part = { form, errors, change };
  const stepProps = (number: number) => ({
    number, now, problem: number === step ? problem : '', busy: number === step && (busy || isLeaving), onBack: back, onNext: next,
    isReady: !Object.keys(checkForm(form, STEPS[number])).length
  });
  const closeSheet = () => { setIsOpen(false); screens.current?.querySelector<HTMLElement>('[data-field=district] button')?.focus({ preventScroll: true }); };
  return (
    <div ref={screens} className="lx-screens">
      <Step {...stepProps(0)}><NameAndNumber {...part} check={check} /></Step>
      <Step {...stepProps(1)}>
        <div data-field="district">
          <button type="button" aria-haspopup="dialog" aria-describedby="lx-district" className={`lx-f ${form.district ? 'lx-on' : ''} ${errors.district ? 'lx-bad' : ''}`} onClick={() => setIsOpen(true)}>
            <span>{form.district ? 'Zila' : 'Apna zila chuno'}</span>{form.district && <span className="lx-v">{form.district}</span>}
            <svg className="lx-d" width="20" height="20" fill="none" stroke="#66716d" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M5 8l5 5 5-5" /></svg>
          </button>
          <Message id="lx-district" error={errors.district} />
        </div>
        <div data-field="class_level">
          <p id="lx-class" className="lx-lab">Class {form.board === BOARD && <span className="lx-tag">BSEB</span>}</p>
          <div role="radiogroup" aria-labelledby="lx-class" className="lx-tiles lx-cls">
            {CLASSES.map(value => <button key={value} type="button" role="radio" aria-checked={form.class_level === value} className={`lx-t ${form.class_level === value ? 'lx-on' : ''}`} onClick={() => change('class_level', value)}>{value}<sup>th</sup></button>)}
          </div>
          <Message id="lx-class-error" error={errors.class_level} />
        </div>
      </Step>
      <Step {...stepProps(2)}>
        <div data-field="exam_language">
          <div role="radiogroup" aria-label="Exam medium" className="lx-tiles lx-lang">
            {MEDIUMS.map(({ value, text, letter, look }) => <button key={value} type="button" role="radio" aria-checked={form.exam_language === value} className={`lx-t ${form.exam_language === value ? 'lx-on' : ''}`} onClick={() => change('exam_language', value)}><u style={look} aria-hidden="true">{letter}</u>{text}</button>)}
          </div>
          <Message id="lx-medium-error" error={errors.exam_language} />
        </div>
        <div>
          <Tick field="guardian_confirmed" checked={form.guardian_confirmed} error={errors.guardian_confirmed} onChange={on => change('guardian_confirmed', on)}>I am 18, or my parent/guardian allows this</Tick>
          <Tick field="marketing_consent" checked={form.marketing_consent} onChange={on => change('marketing_consent', on)}>Send me study updates on WhatsApp, SMS or call (optional)</Tick>
        </div>
      </Step>
      <DistrictSheet isOpen={isOpen} chosen={form.district} onPick={name => { change('district', name); closeSheet(); }} onClose={closeSheet} />
    </div>
  );
};

/** Scrolls only the questions. scrollIntoView() would move the page with the posters too. */
function show(box?: HTMLElement | null) {
  const scroller = box?.closest('.lx-scroll');
  if (!box || !scroller) return;
  const at = box.getBoundingClientRect(), room = scroller.getBoundingClientRect();
  if (at.bottom > room.bottom - 8) scroller.scrollTop += at.bottom - room.bottom + 8;
  if (at.top < room.top + 8) scroller.scrollTop -= room.top + 8 - at.top;
}
