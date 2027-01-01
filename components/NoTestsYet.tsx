import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';
import { showClass12, useHasNoTests } from '../utils/student';
import { INK, PAGE, TEXT_FONT } from '../utils/testLook';

/** Instead of a page with tests, for the classes that have no questions yet. */
export const NoTestsYet: React.FC<{ title: string; isSheet?: boolean; onBack: () => void }> = ({ title, isSheet, onBack }) => {
  useBackHandler(() => { onBack(); return true; });
  return (
    <div className={`${isSheet ? 'fixed inset-0 z-50' : 'min-h-full h-full'} flex flex-col overflow-y-auto ${PAGE}`} style={TEXT_FONT}>
      <header className="pt-safe-header px-2 flex items-center gap-1">
        <button type="button" onClick={onBack} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center"><ArrowLeft size={22} /></button>
        <h1 className="text-lg font-semibold">{title}</h1>
      </header>
      <div className="flex-1 w-full max-w-md mx-auto px-6 pb-24 flex flex-col justify-center">
        <p className="text-[26px] leading-10 font-semibold tracking-tight">Aapki class ke test jaldi aa rahe hain</p>
        <button type="button" onClick={showClass12} className={`mt-8 min-h-[52px] w-full px-6 py-2 rounded-2xl text-[15px] font-medium active:scale-[0.98] transition-transform ${INK}`}>Class 12 dekhein</button>
      </div>
    </div>
  );
};

export const TestsOfClass: React.FC<{ title: string; onBack: () => void; children: React.ReactNode }> = ({ title, onBack, children }) =>
  useHasNoTests() ? <NoTestsYet title={title} onBack={onBack} /> : <>{children}</>;
