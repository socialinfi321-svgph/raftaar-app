import React from 'react';

/** The Learnix "LX" logo. It takes the text colour; set the width with className. */
export const LxMark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="195 288 856 716" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden="true">
    <path d="M195 380Q195 288 285 288H335Q367 288 367 321V818H601L743 649H693L637 721L386 394H545Q573 394 600 427L719 572L835 424Q858 394 889 394H1019C1048 394 1060 417 1046 434L825 708L1034 963C1050 985 1036 1004 1009 1004H880Q848 1004 828 977L724 843L616 977Q595 1004 562 1004H278Q195 1004 195 915Z" />
  </svg>
);
