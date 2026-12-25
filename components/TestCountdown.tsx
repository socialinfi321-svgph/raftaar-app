import React, { useEffect, useRef, useState } from 'react';
import { afterSlide } from '../utils/pageSlide';

const STEPS = ['3', '2', '1', 'GO!'];
const STEP_MS = 800;

/** Covers the test with 3, 2, 1, GO! and calls onDone when the test should start. */
export const TestCountdown: React.FC<{ title?: string; onDone: () => void }> = ({ title, onDone }) => {
  const [step, setStep] = useState(0);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    let timer = 0;
    let stopped = false;
    // Start counting once the page has finished sliding in
    afterSlide().then(() => {
      if (stopped) return;
      timer = window.setInterval(() => setStep(current => current + 1), STEP_MS);
    });
    return () => { stopped = true; clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (step === STEPS.length) onDoneRef.current();
  }, [step]);

  const label = STEPS[Math.min(step, STEPS.length - 1)];
  const isGo = step >= STEPS.length - 1;

  return (
    <div className={`absolute inset-0 z-[80] flex flex-col items-center justify-center bg-white dark:bg-slate-950 ${isGo ? 'countdown-leave' : ''}`}>
      {title && <p className="absolute top-[28%] px-6 text-center text-base text-[#4f586b] dark:text-slate-400">{title}</p>}
      <span
        key={label}
        role="status"
        className={`countdown-step font-bold leading-none ${isGo ? 'text-[88px] text-[#1b9a57] dark:text-emerald-400' : 'text-[128px] text-brand-600 dark:text-brand-400'}`}
        style={{ fontFamily: "'Reddit Sans', 'Noto Sans Devanagari', sans-serif" }}
      >
        {label}
      </span>
    </div>
  );
};
