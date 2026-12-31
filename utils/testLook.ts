import { CSSProperties } from 'react';

/** Letters and colours of the test pages (All Tests, the test itself, its report). Both fonts also have Hindi letters. */
export const TITLE_FONT: CSSProperties = { fontFamily: "'Baloo 2', 'Noto Sans Devanagari', sans-serif" };
export const TEXT_FONT: CSSProperties = { fontFamily: "'Poppins', 'Noto Sans Devanagari', sans-serif" };

// deep to main: behind white letters. bright: letters on a dark page. soft: a light surface.
const COLORS: Record<string, [deep: string, main: string, bright: string, soft: string]> = {
  physics: ['#17307f', '#2a63cf', '#8db4ff', '#e9f0ff'],
  chemistry: ['#7c2d06', '#c04a0c', '#ffab7a', '#fff0e6'],
  maths: ['#3b1f8c', '#6a3fd0', '#bba3ff', '#f0ebff'],
  biology: ['#0b4d2c', '#15794a', '#7fdca9', '#e5f6ec'],
  hindi: ['#7d0f3f', '#bd1c5e', '#ff9cc2', '#ffeaf2'],
  english: ['#084852', '#0c7484', '#7fd8e6', '#e4f6f8']
};

export const subjectLook = (subject: string): CSSProperties => {
  const [deep, main, bright, soft] = COLORS[subject.toLowerCase()] || ['#082f49', '#0369a1', '#7dd3fc', '#e6f4fd'];
  return { '--deep': deep, '--main': main, '--bright': bright, '--soft': soft } as CSSProperties;
};

export const HERO = 'bg-gradient-to-br from-[var(--deep)] to-[var(--main)] text-white';
export const ACCENT_TEXT = 'text-[var(--main)] dark:text-[var(--bright)]';
export const PAGE = 'bg-[#f3f4f9] text-[#12141c] dark:bg-[#0b0e16] dark:text-[#eef0f6]';
export const CARD = 'bg-white dark:bg-[#161b27]';
export const MUTED = 'text-[#5a6072] dark:text-[#a3abbd]';
