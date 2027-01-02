import { RefObject, useEffect, useRef } from 'react';

const ENOUGH = 90; // px

/**
 * The title below the video pulled down makes the video small. Only with the page at its top: lower down the same
 * move scrolls the page. Native listeners, because React's cannot stop the browser from scrolling.
 */
export const usePullDown = (handleRef: RefObject<HTMLElement | null>, moving: () => (HTMLElement | null)[], scrollRoot: RefObject<HTMLElement | null>, onDone: () => void, active: boolean) => {
  const latest = useRef({ moving, onDone });
  latest.current = { moving, onDone };

  useEffect(() => {
    const handle = handleRef.current;
    if (!active || !handle) return;
    let from: { x: number; y: number } | null = null;
    let pulled = 0;

    const move = (px: number, isBack = false) => {
      pulled = px;
      for (const element of latest.current.moving()) {
        if (!element) continue;
        element.style.transition = isBack ? 'transform 150ms ease-out' : '';
        element.style.transform = px ? `translateY(${px}px)` : '';
      }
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
      if (pulled || dy > 6) move(Math.max(1, dy));
    };
    const end = (e: TouchEvent) => {
      const isDone = from && pulled > ENOUGH && e.type === 'touchend';
      if (pulled) { e.preventDefault(); move(0, !isDone); } // no tap after a pull
      from = null;
      if (isDone) latest.current.onDone();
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
