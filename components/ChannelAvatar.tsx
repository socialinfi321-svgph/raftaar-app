import React from 'react';

const SIZES = { md: 'w-9 h-9 text-sm', lg: 'w-11 h-11 text-base', xl: 'w-16 h-16 sm:w-20 sm:h-20 text-xl' };

export const ChannelAvatar: React.FC<{ avatar?: string; title?: string; size?: keyof typeof SIZES; className?: string }> = ({ avatar, title = '', size = 'md', className = '' }) =>
  avatar ? (
    <img src={avatar} alt="" className={`${SIZES[size]} rounded-full object-cover shrink-0 bg-[#e3ebe8] dark:bg-[#1c2631] ${className}`} />
  ) : (
    <span className={`${SIZES[size]} rounded-full bg-[#1f8f6b] text-white font-bold flex items-center justify-center shrink-0 uppercase ${className}`}>{title.trim().charAt(0) || 'L'}</span>
  );
