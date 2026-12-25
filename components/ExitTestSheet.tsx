import React from 'react';
import { LogOut } from 'lucide-react';

interface ExitTestSheetProps {
  open: boolean;
  note: string;
  onExit: () => void;
  onStay: () => void;
}

/** Small "Exit Test?" card that slides up from the bottom. Text matches the chapter cards. */
export const ExitTestSheet: React.FC<ExitTestSheetProps> = ({ open, note, onExit, onStay }) => (
  // Always in the page, so it can slide both in and out
  <div className={`exit-sheet fixed inset-0 z-[70] ${open ? 'is-open' : ''}`}>
    <div className="exit-sheet-shade absolute inset-0 bg-black/40" onClick={onStay} />
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Exit Test?"
      className="exit-sheet-card absolute left-4 right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] mx-auto max-w-[360px] p-4 rounded-2xl bg-white dark:bg-slate-900 shadow-xl"
      style={{ fontFamily: "'Inter', 'Noto Sans Devanagari', sans-serif" }}
    >
      <div className="flex items-center gap-4">
        <LogOut size={24} strokeWidth={1.8} className="shrink-0 text-[#dc2626] dark:text-red-400" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm leading-6 text-[#0b0d12] dark:text-white">Exit Test?</p>
          <p className="text-xs leading-5 text-[#4f586b] dark:text-slate-400">{note}</p>
        </div>
      </div>
      <div className="flex gap-3 mt-4">
        <button type="button" onClick={onExit} className="flex-1 h-11 rounded-xl text-sm bg-[#f2f5fc] dark:bg-slate-800 text-[#dc2626] dark:text-red-400 active:bg-[#e6ebf7] dark:active:bg-slate-700 transition-colors">
          Exit
        </button>
        <button type="button" onClick={onStay} className="flex-1 h-11 rounded-xl text-sm bg-brand-600 active:bg-brand-700 text-white transition-colors">
          Continue
        </button>
      </div>
    </div>
  </div>
);
