import { CSSProperties } from 'react';

/** Letters and colours of the test pages (All Tests, the test itself, its report): black on white, green and red only for right and wrong. */
export const TEXT_FONT: CSSProperties = { fontFamily: "'Poppins', 'Noto Sans Devanagari', sans-serif" }; // Poppins has Hindi letters too

export const PAGE = 'bg-white text-[#14161d] dark:bg-[#0d1017] dark:text-[#eceef3]';
export const LINE = 'border-[#e6e8ee] dark:border-[#252b38]';
export const CARD = `border bg-white dark:bg-[#141922] ${LINE}`;
export const SOFT = 'bg-[#f4f5f8] dark:bg-[#1a202c]';
export const MUTED = 'text-[#626878] dark:text-[#9ea6b7]';
export const INK = 'bg-[#14161d] text-white dark:bg-[#eceef3] dark:text-[#14161d]';
export const RIGHT = 'text-[#0f7a4f] dark:text-[#5fd6a2]';
export const WRONG = 'text-[#bf352c] dark:text-[#ff9a91]';
