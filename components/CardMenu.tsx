import React, { useEffect, useRef, useState } from 'react';
import { LucideIcon, MoreVertical } from 'lucide-react';
import { useBackHandler } from '../hooks/useBackHandler';

export interface MenuItem {
  label: string;
  icon: LucideIcon;
  onPick: () => void;
}

/** Three dots with a small menu, for cards. */
export const CardMenu: React.FC<{ label: string; items: MenuItem[]; onPicture?: boolean }> = ({ label, items, onPicture }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [opensUp, setOpensUp] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useBackHandler(() => { setIsOpen(false); return true; }, isOpen);
  useEffect(() => {
    if (!isOpen) return;
    const close = (e: Event) => { if (!boxRef.current?.contains(e.target as Node)) setIsOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [isOpen]);

  const toggle = () => {
    const bottom = boxRef.current?.getBoundingClientRect().bottom || 0;
    setOpensUp(window.innerHeight - bottom < items.length * 48 + 90); // 90: the bar at the bottom
    setIsOpen(!isOpen);
  };

  return (
    <div ref={boxRef} className="relative shrink-0">
      <button
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className={`w-11 h-11 flex items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1f8f6b] ${onPicture ? 'text-white' : 'text-[#4b5a63] dark:text-[#9fabb8]'}`}
      >
        <span className={onPicture ? 'w-8 h-8 flex items-center justify-center rounded-full bg-black/60' : ''}><MoreVertical size={onPicture ? 17 : 20} /></span>
      </button>
      {isOpen && (
        <div role="menu" className={`absolute right-1 z-50 w-56 py-1 rounded-xl border shadow-xl bg-white border-[#dbe5e1] text-[#0b1512] dark:bg-[#1c2631] dark:border-[#2f3c4c] dark:text-white ${opensUp ? 'bottom-10' : 'top-10'}`}>
          {items.map(({ label: text, icon: Icon, onPick }) => (
            <button key={text} type="button" role="menuitem" onClick={() => { setIsOpen(false); onPick(); }} className="w-full min-h-12 px-4 flex items-center gap-3 text-left text-sm font-medium active:bg-[#e8efec] dark:active:bg-[#263140]">
              <Icon size={18} className="shrink-0 text-[#4b5a63] dark:text-[#9fabb8]" /> {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
