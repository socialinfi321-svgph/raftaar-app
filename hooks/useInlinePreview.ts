import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { useIsMini } from '../utils/player';

const MIN_VISIBLE = 0.6; // of the picture; below this it stops
const STILL_MS = 120; // no preview starts while the list is moving
const WAIT_MS = 3000; // the picture and title can be read first

const isSlowPhone = () => {
  const nav = navigator as any;
  const connection = nav.connection || nav.mozConnection || nav.webkitConnection;
  return connection?.saveData === true || ['slow-2g', '2g'].includes(connection?.effectiveType);
};

/**
 * Plays the big video that is best visible in a scrolling list, without sound.
 * `list` must change when videos are added, so the new cards are watched too.
 */
export const useInlinePreview = (scrollRoot: RefObject<HTMLDivElement | null>, isPageBlocked: boolean, list: unknown) => {
  const isBlocked = useIsMini() || isPageBlocked; // one video at a time
  const [playingId, setPlayingId] = useState<string | null>(null);
  const playingRef = useRef<string | null>(null);
  playingRef.current = playingId;

  const cards = useRef(new Map<string, HTMLDivElement>());
  const visible = useRef(new Map<string, number>());
  const lastScroll = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const candidate = useRef<string | null>(null);

  const cannotPlay = useCallback(() => isBlocked || document.hidden || isSlowPhone(), [isBlocked]);

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const stop = useCallback(() => {
    cancel();
    candidate.current = null;
    setPlayingId(null);
  }, [cancel]);

  const bestCard = useCallback((): string | null => {
    let bestId: string | null = null;
    let bestRatio = -1;
    let bestTop = Infinity;
    visible.current.forEach((ratio, id) => {
      const card = cards.current.get(id);
      if (ratio < MIN_VISIBLE || !card) return;
      const { top } = card.getBoundingClientRect();
      if (ratio > bestRatio + 0.001 || (Math.abs(ratio - bestRatio) <= 0.001 && top < bestTop)) {
        bestId = id;
        bestRatio = ratio;
        bestTop = top;
      }
    });
    return bestId;
  }, []);

  const schedule = useCallback((id: string | null) => {
    cancel();
    candidate.current = id;
    if (!id || cannotPlay()) return;
    const start = () => {
      if (cannotPlay() || bestCard() !== id) return;
      const still = Date.now() - lastScroll.current;
      if (still < STILL_MS) timer.current = setTimeout(start, STILL_MS - still);
      else setPlayingId(id);
    };
    timer.current = setTimeout(start, WAIT_MS);
  }, [cancel, cannotPlay, bestCard]);

  const check = useCallback(() => {
    if (cannotPlay()) return stop();
    if (playingRef.current) {
      if ((visible.current.get(playingRef.current) ?? 0) >= MIN_VISIBLE) return;
      setPlayingId(null);
    }
    const best = bestCard();
    if (best !== candidate.current || (best && !timer.current)) schedule(best);
  }, [cannotPlay, stop, bestCard, schedule]);

  useEffect(() => {
    if (isBlocked) {
      stop();
      return;
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        const id = entry.target.getAttribute('data-video-id');
        if (id) visible.current.set(id, entry.intersectionRatio);
      });
      check();
    }, { root: scrollRoot.current, threshold: [0, 0.25, 0.5, 0.6, 0.75, 1] });
    cards.current.forEach(card => observer.observe(card));
    return () => {
      observer.disconnect();
      cancel();
    };
  }, [list, isBlocked, check, stop, cancel]);

  useEffect(() => {
    const onVisibility = () => (document.hidden ? stop() : check());
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [stop, check]);

  const onScroll = () => {
    lastScroll.current = Date.now();
    const root = scrollRoot.current?.getBoundingClientRect();
    if (root) {
      cards.current.forEach((card, id) => {
        const { top, bottom, left, right, height, width } = card.getBoundingClientRect();
        const shown = Math.max(0, Math.min(bottom, root.bottom) - Math.max(top, root.top));
        const across = Math.max(0, Math.min(right, root.right) - Math.max(left, root.left)); // rows of big videos also move sideways
        visible.current.set(id, height > 0 && width > 0 ? (shown / height) * (across / width) : 0);
      });
    }
    if (playingRef.current) {
      if ((visible.current.get(playingRef.current) ?? 0) >= MIN_VISIBLE) return;
      setPlayingId(null);
    }
    schedule(bestCard());
  };

  const mediaRef = (id: string) => (card: HTMLDivElement | null) => {
    if (card) cards.current.set(id, card);
    else {
      cards.current.delete(id);
      visible.current.delete(id);
    }
  };

  return { playingId, stop, onScroll, mediaRef };
};
