import { RefObject, useEffect, useRef, useState } from 'react';

/** 'more': there is more to come, 'failed': no or slow internet, try again, 'end': there is nothing else */
export type Loaded = 'more' | 'failed' | 'end';

const AHEAD = 1200; // px before the end is reached
const LONGEST_WAIT = 8000;

/**
 * Loads the next videos before the end of a list is reached, as often as needed. Without internet it tries again
 * by itself, so a list never stops for good because one answer did not come.
 * `listKey`: another value is another list; null: not now. Gives true when everything was loaded.
 */
export const useEndless = (endRef: RefObject<HTMLElement | null>, rootRef: RefObject<HTMLElement | null>, load: () => Promise<Loaded>, listKey: string | null): boolean => {
  const latest = useRef(load);
  latest.current = load;
  const [ended, setEnded] = useState<string | null>(null);

  useEffect(() => {
    const end = endRef.current;
    if (listKey === null || !end) return;
    setEnded(null);
    let isOver = false;
    let isBusy = false;
    let fails = 0;
    let timer = 0;
    const isNear = () => end.getBoundingClientRect().top < (rootRef.current?.getBoundingClientRect().bottom ?? window.innerHeight) + AHEAD;
    const go = async () => {
      clearTimeout(timer);
      if (isOver || isBusy || !isNear()) return;
      isBusy = true;
      const loaded = await latest.current().catch((): Loaded => 'failed');
      isBusy = false;
      if (isOver) return;
      if (loaded === 'end') { isOver = true; setEnded(listKey); return; }
      fails = loaded === 'failed' ? fails + 1 : 0;
      timer = window.setTimeout(go, fails ? Math.min(1000 * 2 ** (fails - 1), LONGEST_WAIT) : 60); // after drawing: still near the end?
    };
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting) && !fails) go(); }, { root: rootRef.current, rootMargin: `${AHEAD}px 0px` });
    observer.observe(end);
    window.addEventListener('online', go);
    return () => {
      isOver = true;
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener('online', go);
    };
  }, [listKey]);

  return listKey !== null && ended === listKey;
};
