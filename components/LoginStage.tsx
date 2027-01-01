import React, { useEffect, useState } from 'react';
import { Check, Play } from 'lucide-react';

const SHOW_MS = 3200;
// In the middle, behind on the right, behind on the left
const PLACES = ['translateX(0) scale(1)', 'translateX(21%) scale(.84)', 'translateX(-21%) scale(.84)'];

const VideoCard = () => (
  <>
    <div className="relative h-[116px] bg-[#0d2233] flex items-center justify-center overflow-hidden">
      {/* Light through a lens */}
      <svg viewBox="0 0 236 116" className="absolute inset-0 w-full h-full" fill="none" aria-hidden="true">
        <path d="M0 58h236" stroke="#35536b" strokeDasharray="4 5" />
        <path d="M118 14c17 26 17 62 0 88c-17-26-17-62 0-88Z" fill="#8fd0ee" fillOpacity=".28" stroke="#a9ddf5" strokeWidth="2" />
        <path d="M0 32h118l118 52M0 84h118l118-52" stroke="#ffc861" strokeWidth="2" />
        <circle cx="177" cy="58" r="3.5" fill="#ffc861" />
      </svg>
      <span className="relative w-11 h-11 rounded-full bg-white text-[#0b1512] flex items-center justify-center"><Play size={18} fill="currentColor" className="ml-0.5" /></span>
      <span className="absolute left-0 bottom-0 h-[3px] w-[42%] bg-[#45c49a]" />
    </div>
    <div className="px-3.5 py-2.5">
      <p className="text-[14px] leading-5 font-bold">Ray Optics: lens aur prism</p>
      <p className="text-[11px] leading-4 text-[#52616a] dark:text-[#9fabb8]">Physics, Class 12</p>
    </div>
  </>
);

const QuestionCard = () => (
  <div className="px-3.5 py-3">
    <p className="text-[13px] leading-[18px] font-bold">विद्युत आवेश का SI मात्रक क्या है?</p>
    <p className="mt-0.5 text-[11px] leading-4 text-[#52616a] dark:text-[#9fabb8]">What is the SI unit of electric charge?</p>
    <div className="mt-2 space-y-1.5">
      {['वोल्ट / Volt', 'कूलॉम / Coulomb', 'ऐम्पियर / Ampere'].map((text, i) => (
        <p key={text} className={`h-[30px] px-2.5 rounded-lg border flex items-center gap-2 text-[12px] ${i === 1 ? 'border-[#0f7a4f] bg-[#e9f5f0] font-medium text-[#04553b] dark:border-[#45c49a] dark:bg-[#12302a] dark:text-[#7fe0bd]' : 'border-[#d5dedb] dark:border-[#2b3746]'}`}>
          <span className="w-3 font-bold">{'ABC'[i]}</span><span className="flex-1">{text}</span>{i === 1 && <Check size={14} strokeWidth={3} />}
        </p>
      ))}
    </div>
  </div>
);

const ReportCard = () => (
  <div className="px-3.5 py-3">
    <p className="text-[14px] leading-5 font-bold">Aapki report</p>
    <div className="mt-2.5 space-y-[11px]">
      {[['Electrostatics', 'Strong', '86%', '#0f9a68'], ['Ray Optics', 'Theek hai', '58%', '#e0a021'], ['Current Electricity', 'Revise karo', '30%', '#d9574c']].map(([name, word, width, color]) => (
        <div key={name}>
          <p className="flex justify-between text-[11.5px] leading-4"><span className="font-medium">{name}</span><span className="text-[#52616a] dark:text-[#9fabb8]">{word}</span></p>
          <span className="mt-1 block h-[6px] rounded-full bg-[#e7edeb] dark:bg-[#26313f]"><span className="block h-full rounded-full" style={{ width, backgroundColor: color }} /></span>
        </div>
      ))}
    </div>
  </div>
);

const CARDS = [VideoCard, QuestionCard, ReportCard];

/** Three screens of the app that take turns in front. Only drawn with code, so it costs no download. */
export const LoginStage: React.FC = () => {
  const [front, setFront] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => { if (!document.hidden) setFront(old => (old + 1) % CARDS.length); }, SHOW_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <div aria-hidden="true" className="relative w-[236px] h-[176px] md:scale-[1.35]">
      {CARDS.map((Card, i) => {
        const place = (i - front + CARDS.length) % CARDS.length;
        return (
          <div
            key={i}
            className="absolute inset-0 rounded-2xl overflow-hidden bg-white text-[#0b1512] dark:bg-[#161e28] dark:text-[#e9eef3] transition-[transform,opacity] duration-700 ease-[cubic-bezier(.3,.7,.2,1)]"
            style={{ transform: PLACES[place], opacity: place ? 0.45 : 1, zIndex: place ? 1 : 2 }}
          >
            <Card />
          </div>
        );
      })}
    </div>
  );
};
