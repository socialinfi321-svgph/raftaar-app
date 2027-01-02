import React from 'react';

/** A turning ring: something is loading. */
export const Ring: React.FC<{ size?: number; className?: string }> = ({ size = 34, className = 'animate-spin' }) => (
  <svg width={size} height={size} viewBox="0 0 36 36" fill="none" strokeWidth="3.6" strokeLinecap="round" aria-hidden="true" className={`text-[#1f8f6b] dark:text-[#45c49a] ${className}`}>
    <circle cx="18" cy="18" r="14" stroke="currentColor" strokeOpacity="0.18" />
    <path d="M18 4a14 14 0 0 1 14 14" stroke="currentColor" />
  </svg>
);

/** Below the last video of a list that goes on */
export const MoreSpinner: React.FC = () => (
  <div role="status" aria-label="More videos are loading" className="h-24 flex items-center justify-center"><Ring /></div>
);
