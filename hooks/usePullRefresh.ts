import { RefObject, useEffect, useRef } from 'react';

const HIDDEN = -52; // px: behind the row it comes out of
const REST = 18; // here it turns while loading
const LOWEST = 74;
const ENOUGH = 46; // let go below this: load again
const FULL_TURN = 300; // degrees on the way down

/**
 * Pulling the list down at its top lets a round sign come out from under the header; the list itself stays where it is.
 * Far enough down it goes on turning until `isRefreshing` is over. The root must have `overscroll-y-none`.
 */
export const usePullRefresh = (rootRef: RefObject<HTMLElement | null>, signRef: RefObject<HTMLElement | null>, isRefreshing: boolean, onRefresh: () => void, active: boolean) => {
  const latest = useRef(onRefresh);
  latest.current = onRefresh;
  const isBusy = useRef(isRefreshing);
  isBusy.current = isRefreshing;

  const put = (y: number, glides: boolean, scale = 1) => {
    const sign = signRef.current;
    if (!sign) return;
    sign.style.transition = glides ? 'transform 220ms cubic-bezier(0.2, 0, 0, 1)' : 'none';
    sign.style.transform = `translate3d(0, ${y}px, 0) scale(${scale})`;
    (sign.firstElementChild as HTMLElement).style.transform = `rotate(${((y - HIDDEN) / (LOWEST - HIDDEN)) * FULL_TURN}deg)`;
  };

  useEffect(() => {
    if (!active) return;
    if (isRefreshing) {
      put(REST, true);
      return () => {
        put(REST, true, 0);
        window.setTimeout(() => { if (!isBusy.current) put(HIDDEN, false); }, 230);
      };
    }
  }, [isRefreshing, active]);

  useEffect(() => {
    const root = rootRef.current;
    if (!active || !root) return;
    let from: { x: number; y: number } | null = null;
    let y = HIDDEN;
    const start = (e: TouchEvent) => {
      from = e.touches.length === 1 && root.scrollTop <= 0 && !isBusy.current ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      y = HIDDEN;
    };
    const go = (e: TouchEvent) => {
      if (!from) return;
      const dx = e.touches[0].clientX - from.x;
      const dy = e.touches[0].clientY - from.y;
      if (y === HIDDEN) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (dy <= 0 || Math.abs(dx) > dy) { from = null; return; } // a row moved sideways, or the list scrolls
      }
      y = Math.max(HIDDEN, Math.min(LOWEST, HIDDEN + dy * 0.6));
      put(y, false);
    };
    const end = (e: TouchEvent) => {
      const isPulled = from && y > HIDDEN;
      from = null;
      if (!isPulled) return;
      if (y >= ENOUGH && e.type === 'touchend') latest.current();
      else put(HIDDEN, true);
      y = HIDDEN;
    };
    root.addEventListener('touchstart', start, { passive: true });
    root.addEventListener('touchmove', go, { passive: true });
    root.addEventListener('touchend', end);
    root.addEventListener('touchcancel', end);
    return () => {
      root.removeEventListener('touchstart', start);
      root.removeEventListener('touchmove', go);
      root.removeEventListener('touchend', end);
      root.removeEventListener('touchcancel', end);
    };
  }, [active]);
};
