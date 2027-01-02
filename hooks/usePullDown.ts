import { RefObject, useEffect, useRef } from 'react';
import { player } from '../utils/player';

const ENOUGH = 90; // px

/**
 * The title below the video pulled down makes the video small. Only with the page at its top: lower down the same
 * move scrolls the page. Native listeners, because React's cannot stop the browser from scrolling.
 */
export const usePullDown = (handleRef: RefObject<HTMLElement | null>, pageRef: RefObject<HTMLElement | null>, scrollRoot: RefObject<HTMLElement | null>, onDone: () => void, active: boolean) => {
  const latest = useRef(onDone);
  latest.current = onDone;

  useEffect(() => {
    const handle = handleRef.current;
    if (!active || !handle) return;
    let from: { x: number; y: number } | null = null;
    let pulled = 0;

    const move = (px: number, isBack = false) => {
      pulled = px;
      const page = pageRef.current;
      if (!page) return;
      page.style.transition = isBack ? 'transform 200ms ease-out, opacity 200ms ease-out' : '';
      page.style.transform = px ? `translateY(${px}px)` : '';
      page.style.opacity = px ? String(Math.max(0, 1 - px / (window.innerHeight * 0.5))) : '';
    };
    const start = (e: TouchEvent) => {
      from = e.touches.length === 1 && (scrollRoot.current?.scrollTop || 0) <= 0 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      if (from) e.stopPropagation(); // not the pull that loads Home again
    };
    const go = (e: TouchEvent) => {
      if (!from) return;
      const dx = e.touches[0].clientX - from.x;
      const dy = e.touches[0].clientY - from.y;
      if (!pulled && (dy < 0 || Math.abs(dx) > dy)) { from = null; return; }
      e.preventDefault();
      e.stopPropagation();
      if (pulled || dy > 6) { move(Math.max(1, dy)); player.pull?.(pulled, false); }
    };
    const end = (e: TouchEvent) => {
      const isDone = from && pulled > ENOUGH && e.type === 'touchend';
      from = null;
      if (!pulled) return;
      e.preventDefault(); // no tap after a pull
      if (isDone) { pulled = 0; latest.current(); return; } // the video goes on from where the finger left it
      const px = pulled;
      move(0, true);
      player.pull?.(px, true);
    };
    handle.addEventListener('touchstart', start, { passive: true });
    handle.addEventListener('touchmove', go, { passive: false });
    handle.addEventListener('touchend', end);
    handle.addEventListener('touchcancel', end);
    return () => {
      if (pulled) move(0);
      handle.removeEventListener('touchstart', start);
      handle.removeEventListener('touchmove', go);
      handle.removeEventListener('touchend', end);
      handle.removeEventListener('touchcancel', end);
    };
  }, [active]);
};
