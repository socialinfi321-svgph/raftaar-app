import React, { useEffect, useState } from 'react';
import './feedCurtain.css';
import { LxMark } from './LxMark';

const FEED_READY = 'learnix:feed-ready';
const AT_LEAST_MS = 1200, AT_MOST_MS = 6000, FADE_MS = 500;

/** Home calls this when its first videos (or its message that there are none) are on the page. */
export const feedIsReady = () => window.dispatchEvent(new Event(FEED_READY));

/** Over the real Home, once: after the first form is filled in, until the feed for this student is there. */
export const FeedCurtain: React.FC<{ classLevel: string; medium: string; onGone: () => void }> = ({ classLevel, medium, onGone }) => {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    const from = Date.now();
    const timers: number[] = [];
    const open = () => { setIsOpen(true); timers.push(window.setTimeout(onGone, FADE_MS)); };
    const ready = () => timers.push(window.setTimeout(open, Math.max(0, AT_LEAST_MS - (Date.now() - from))));
    window.addEventListener(FEED_READY, ready, { once: true });
    timers.push(window.setTimeout(open, AT_MOST_MS));
    return () => { window.removeEventListener(FEED_READY, ready); timers.forEach(clearTimeout); };
  }, []);
  return (
    <div role="status" className={`lx-curtain ${isOpen ? 'lx-gone' : ''}`}>
      <div className="lx-card">
        <div className="lx-ring">
          <svg viewBox="0 0 54 54" fill="none" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><circle cx="27" cy="27" r="25" stroke="#04734f26" /><path d="M27 2a25 25 0 0 1 25 25" stroke="#04734f" /></svg>
          <LxMark className="w-[26px]" />
        </div>
        <p>Your feed is getting ready</p>
        <small>Class {classLevel}th • {medium === 'Hindi' ? 'हिन्दी' : medium} medium</small>
      </div>
    </div>
  );
};
