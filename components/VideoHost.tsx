import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pause, Play, X } from 'lucide-react';
import { CustomVideoPlayer, CustomVideoPlayerRef } from './CustomVideoPlayer';
import { useLandscapeFill } from '../hooks/useLandscapeFill';
import { keepInside, miniSize, player, usePlayer } from '../utils/player';
import { nativeApp, turnsFullscreen } from '../utils/nativeApp';
import { markDead } from '../utils/deadVideos';
import { decodeHtml } from '../utils/videoTitle';

const DRAG_FROM = 6; // px; less is a tap
const MOVE = 'transform 280ms cubic-bezier(0.2, 0, 0, 1)';
const MOVE_MS = 300;
// The corner the small player was left in, never in between. Kept while the app is open.
let place = { isLeft: false, isTop: false };
const THROWN_MS = 220; // let go while moving: it goes on in that direction

// The Android app keeps the screen upright and tells how the phone is held: 90 or -90 turns only the video, 0 upright
type Turn = 0 | 90 | -90;
const TURN = 'transform 300ms cubic-bezier(0.35, 0, 0.15, 1)';
const TURN_LOST_MS = 900; // by then it is looked up whether the turn is over, should the phone not tell

/** YouTube's full screen is open, or the page still has its size */
const isFullNow = () => Boolean(document.fullscreenElement) || window.innerWidth > window.innerHeight;

interface Spot { x: number; y: number; scale: number }

/**
 * The only place that holds the video. It is never moved in the page and keeps its size there: small is only a
 * scaled picture of it. So the video is not loaded again, and the phone can draw the move without a stutter.
 * `isAway`: a test or Shorts is open. The video waits, paused and out of sight.
 */
export const VideoHost: React.FC<{ isAway: boolean; path: string; onExpand: () => void }> = ({ isAway, path, onExpand }) => {
  const { video, mode, isCovered } = usePlayer();
  const isMini = mode === 'mini';
  const isFill = useLandscapeFill() && !isMini && !isCovered;
  const hostRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null); // the buttons of the small player, not scaled
  const edgesRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<CustomVideoPlayerRef>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const isMenuShown = useRef(true);
  const [turn, setTurn] = useState<Turn>(0);
  const [isOverAll, setIsOverAll] = useState(false); // turned, or still on its way back
  const fullHeight = useRef(0); // of the whole screen, told by the app; 0: that of the page
  const heightBefore = useRef(0);
  const canTurn = Boolean(video) && !isMini && !isCovered && !isAway;

  const limits = () => {
    const edges = getComputedStyle(edgesRef.current!);
    const menu = isMenuShown.current ? document.querySelector<HTMLElement>('.bottom-nav')?.offsetHeight : 0;
    return {
      width: document.documentElement.clientWidth,
      height: window.innerHeight,
      top: parseFloat(edges.paddingTop) || 0,
      bottom: menu || parseFloat(edges.paddingBottom) || 0
    };
  };

  const put = ({ x, y, scale }: Spot) => {
    hostRef.current!.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    if (coverRef.current) coverRef.current.style.transform = `translate(${x}px, ${y}px)`;
  };
  /** Small: the corner it was left in */
  const corner = (): Spot => {
    const screen = limits();
    const box = miniSize(screen.width);
    const at = keepInside({ x: place.isLeft ? 0 : screen.width, y: place.isTop ? 0 : screen.height }, box, screen);
    return { ...at, scale: box.width / hostRef.current!.offsetWidth };
  };

  // The next moves glide, until they have arrived. Otherwise it follows the page and the finger at once.
  const glideEnd = useRef(0);
  const glide = () => {
    const parts = [hostRef.current, coverRef.current];
    parts.forEach(part => { if (part) part.style.transition = MOVE; });
    clearTimeout(glideEnd.current);
    glideEnd.current = window.setTimeout(() => parts.forEach(part => { if (part) part.style.transition = ''; }), MOVE_MS);
  };
  useEffect(() => () => clearTimeout(glideEnd.current), []);

  const arrange = useCallback(() => {
    const host = hostRef.current;
    if (!host || drag.current?.isMoving) return;
    const { style } = host;
    if (isOverAll) { putTurned(turn || null); return; }
    style.transformOrigin = '';
    if (isFill) {
      style.transform = style.transition = '';
      style.width = '100dvw';
      style.height = '100dvh';
      return;
    }
    style.height = '';
    if (isMini) {
      if (!style.width || style.width === '100dvw') style.width = `${document.documentElement.clientWidth}px`;
      const spot = corner();
      const { width, height } = miniSize(document.documentElement.clientWidth);
      style.borderRadius = `${12 / spot.scale}px`;
      if (coverRef.current) Object.assign(coverRef.current.style, { width: `${width}px`, height: `${height}px` });
      put(spot);
      return;
    }
    style.borderRadius = '';
    const { slot } = player;
    if (!slot) return;
    if (turnsFullscreen() && isFullNow()) return; // the page is wide now and not seen
    const { left, top, width } = slot.getBoundingClientRect();
    nativeApp()?.videoPlace?.(left, top, width);
    style.width = `${width}px`;
    slot.style.height = `${host.offsetHeight}px`; // also with the "Tap to unmute" line
    put({ x: left, y: top, scale: 1 });
  }, [isFill, isMini, isOverAll, turn]);

  /** Where the video lies when it is turned. It keeps the size it has on the page and is only drawn larger, so YouTube has nothing to lay out anew. */
  const turnedSpot = () => {
    const across = document.documentElement.clientWidth;
    const down = fullHeight.current || window.innerHeight;
    return { across, down, width: Math.min(across * 16 / 9, down) };
  };
  /** `angle` null: in its place on the page. Always the same steps, so the phone can go from one to the other at any moment. */
  const putTurned = (angle: Turn | null) => {
    const { style, offsetWidth } = hostRef.current!;
    let x: number, y: number, scale = 1;
    if (angle === null && player.slot) {
      const slot = player.slot.getBoundingClientRect();
      if (Math.abs(offsetWidth - slot.width) > 0.5) style.width = `${slot.width}px`;
      x = slot.left + slot.width / 2;
      y = slot.top + slot.width * 9 / 32;
    } else {
      const { across, down, width } = turnedSpot();
      x = across / 2;
      y = down / 2;
      scale = width / offsetWidth;
    }
    style.transformOrigin = '0 0';
    style.transform = `translate(${x}px, ${y}px) rotate(${angle || 0}deg) scale(${scale}) translate(${-offsetWidth / 2}px, ${-offsetWidth * 9 / 32}px)`;
  };
  const turnEnd = useRef<(() => void) | null>(null);
  /** From where it is now, also in the middle of another turn. `onArrived` is not called when the next one begins before. */
  const turnTo = (angle: Turn, onArrived: () => void) => {
    const host = hostRef.current!;
    turnEnd.current?.();
    clearTimeout(glideEnd.current);
    host.style.transition = TURN;
    putTurned(angle || null);
    const stop = () => {
      clearTimeout(lost);
      host.removeEventListener('transitionend', ended);
      turnEnd.current = null;
    };
    const arrived = () => { stop(); host.style.transition = ''; onArrived(); };
    const ended = (e: TransitionEvent) => { if (e.target === host && e.propertyName === 'transform') arrived(); };
    const isMoving = () => Boolean(host.getAnimations?.().length);
    // A slow phone may begin late: then it is waited for
    const look = () => { if (isMoving()) lost = window.setTimeout(look, TURN_LOST_MS); else arrived(); };
    let lost = window.setTimeout(look, isMoving() || !host.getAnimations ? TURN_LOST_MS : 0);
    host.addEventListener('transitionend', ended);
    turnEnd.current = stop;
  };
  /** Back on the page: the black goes only when the app has its room below again, so the page is not seen moving. */
  const waitForPage = (since = performance.now()) => {
    if (!hostRef.current || lastTurn.current) return;
    if (Math.abs(window.innerHeight - heightBefore.current) > 1 && performance.now() - since < 400) requestAnimationFrame(() => waitForPage(since));
    else { heightBefore.current = 0; setIsOverAll(false); }
  };
  useEffect(() => {
    // `isHidden`: the app lies over the page with its photo and turns that
    (window as any).learnixTurn = (angle: Turn, screenHeight = 0, isHidden = false) => {
      if (angle && !canTurn) return false;
      fullHeight.current = screenHeight;
      setTurn(angle);
      if (angle) setIsOverAll(true);
      else if (isHidden) {
        turnEnd.current?.();
        hostRef.current!.style.transition = '';
        heightBefore.current = 0;
        setIsOverAll(false);
      }
      return true;
    };
    if (!canTurn) { turnEnd.current?.(); heightBefore.current = 0; setTurn(0); setIsOverAll(false); }
    return () => { delete (window as any).learnixTurn; };
  }, [canTurn]);
  const lastTurn = useRef<Turn>(0);
  useLayoutEffect(() => {
    const before = lastTurn.current;
    lastTurn.current = turn;
    if (before === turn || !isOverAll) return;
    const host = hostRef.current!;
    if (!before && !turnEnd.current) { // it lies on the page: the same place, written in the steps of the turn
      heightBefore.current ||= window.innerHeight; // turned again while the app is still giving the room back: not the height of now
      host.style.transition = '';
      putTurned(null);
      host.getBoundingClientRect();
    }
    turnTo(turn, () => {
      if (turn) return;
      nativeApp()?.videoInPlace?.();
      waitForPage();
    });
  }, [turn, isOverAll]);

  // YouTube's full screen in the app: the page gets that size behind it. It is told when the page is ready, so that
  // nothing half laid out is ever seen, and the lists are afterwards where they were.
  const settle = useRef(() => {});
  useEffect(() => {
    if (!turnsFullscreen()) return;
    let height = window.innerHeight;
    let asked = 0;
    const scrolled = new Map<Element, number>();
    const onScroll = (e: Event) => { if (!isFullNow() && e.target instanceof Element) scrolled.set(e.target, e.target.scrollTop); };
    settle.current = () => {
      const mine = ++asked;
      const since = performance.now();
      const look = (isSecond: boolean) => {
        if (mine !== asked) return;
        const isFull = Boolean(document.fullscreenElement);
        const isLate = performance.now() - since > 400;
        const isReady = isFull === innerWidth > innerHeight && (isFull || (!overAll.current && (Math.abs(innerHeight - height) < 2 || isLate)));
        if (!isReady) { if (performance.now() - since < 2000) requestAnimationFrame(() => look(false)); return; }
        if (!isSecond) {
          if (!isFull) {
            scrolled.forEach((top, element) => { if (!element.isConnected) scrolled.delete(element); else if (Math.abs(element.scrollTop - top) > 1) element.scrollTop = top; });
            arrangeNow.current();
          }
          requestAnimationFrame(() => look(true));
          return;
        }
        if (!isFull) height = innerHeight;
        nativeApp()?.pageSettled?.(isFull);
      };
      requestAnimationFrame(() => look(false));
    };
    const onSize = () => settle.current();
    document.addEventListener('fullscreenchange', onSize);
    window.addEventListener('resize', onSize);
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('fullscreenchange', onSize);
      window.removeEventListener('resize', onSize);
      document.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, []);
  const overAll = useRef(false);
  overAll.current = isOverAll;
  const arrangeNow = useRef(arrange);
  arrangeNow.current = arrange;
  useEffect(() => { if (!isOverAll) settle.current(); }, [isOverAll]);

  const lastMode = useRef(mode);
  useLayoutEffect(() => {
    if (lastMode.current !== mode) { lastMode.current = mode; if (!isFill) glide(); }
    arrange();
  }, [arrange, mode, video, isAway]);
  useLayoutEffect(() => { isMenuShown.current = true; arrange(); }, [path]);

  useEffect(() => {
    player.seekTo = seconds => playerRef.current?.seekTo(seconds);
    return () => { player.seekTo = null; };
  }, []);

  // The title pulled down: with the finger towards the corner
  useEffect(() => {
    player.pull = (px, isBack) => {
      const { slot } = player;
      if (!hostRef.current || !slot) return;
      const { left, top: slotTop } = slot.getBoundingClientRect();
      if (isBack) { glide(); put({ x: left, y: slotTop - px, scale: 1 }); return; } // the page is still on its way back
      hostRef.current.style.transition = '';
      const end = corner();
      const part = Math.min(1, px / (window.innerHeight * 0.6));
      const scale = 1 + (end.scale - 1) * part;
      const top = slotTop - px; // the page itself moves with the finger
      put({ x: left + (end.x - left) * part, y: top + (end.y - top) * part, scale });
    };
    return () => { player.pull = null; };
  }, [arrange]);

  useEffect(() => {
    if (!hostRef.current) return;
    const sizes = new ResizeObserver(arrange);
    sizes.observe(hostRef.current);
    if (!isMini && player.slot) sizes.observe(player.slot);
    window.addEventListener('resize', arrange);
    const onMenu = (e: Event) => {
      const { visible } = (e as CustomEvent).detail;
      if (visible === isMenuShown.current) return;
      isMenuShown.current = visible;
      if (isMini && !drag.current?.isMoving) { glide(); arrange(); }
    };
    window.addEventListener('app:nav-visible', onMenu);
    if (!isMini) document.addEventListener('scroll', arrange, { capture: true, passive: true });
    return () => {
      sizes.disconnect();
      window.removeEventListener('resize', arrange);
      window.removeEventListener('app:nav-visible', onMenu);
      document.removeEventListener('scroll', arrange, { capture: true });
    };
  }, [arrange, isMini]);

  const drag = useRef<{ id: number; fromX: number; fromY: number; start: Spot; now: Spot; isMoving: boolean; path: { x: number; y: number; at: number }[] } | null>(null);
  const wasDragged = useRef(false);
  const onPointerDown = (e: React.PointerEvent) => {
    if (drag.current) return;
    const start = corner();
    drag.current = { id: e.pointerId, fromX: e.clientX, fromY: e.clientY, start, now: start, isMoving: false, path: [{ x: e.clientX, y: e.clientY, at: e.timeStamp }] };
    wasDragged.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const now = drag.current;
    if (!now || now.id !== e.pointerId) return;
    const dx = e.clientX - now.fromX;
    const dy = e.clientY - now.fromY;
    if (!now.isMoving) {
      if (Math.hypot(dx, dy) < DRAG_FROM) return;
      now.isMoving = wasDragged.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      hostRef.current!.style.transition = coverRef.current!.style.transition = '';
    }
    now.path = [...now.path.filter(({ at }) => e.timeStamp - at < 80), { x: e.clientX, y: e.clientY, at: e.timeStamp }];
    const screen = limits();
    now.now = { ...keepInside({ x: now.start.x + dx, y: now.start.y + dy }, miniSize(screen.width), screen), scale: now.start.scale };
    put(now.now);
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    const now = drag.current;
    if (!now || now.id !== e.pointerId) return;
    drag.current = null;
    if (!now.isMoving) return;
    const screen = limits();
    const box = miniSize(screen.width);
    const [first, last] = [now.path[0], now.path[now.path.length - 1]];
    const isThrown = last && e.timeStamp - last.at < 60 && last.at > first.at;
    const ahead = isThrown ? THROWN_MS / (last.at - first.at) : 0;
    const x = now.now.x + box.width / 2 + ahead * (isThrown ? last.x - first.x : 0);
    const y = now.now.y + box.height / 2 + ahead * (isThrown ? last.y - first.y : 0);
    place = { isLeft: x < screen.width / 2, isTop: y < (screen.top + screen.height - screen.bottom) / 2 };
    glide();
    arrange();
  };
  const onClickCapture = (e: React.MouseEvent) => {
    if (!wasDragged.current) return;
    wasDragged.current = false;
    e.stopPropagation(); // the finger moved the player, it did not press it
  };

  const onDead = (id: string) => {
    markDead(id); // leaves every list
    if (player.get().mode === 'page') { player.dead?.(id); return; }
    player.close();
    window.dispatchEvent(new CustomEvent('raftaar:toast', { detail: { message: 'This video is no longer available.' } }));
  };

  if (!video) return null;

  const button = 'absolute top-0 p-1.5';
  const circle = 'w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center';
  const press = (run: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); run(); };
  return (
    <>
      {isOverAll && <div aria-hidden="true" className="fixed inset-0 z-[9998] bg-black" />}
      <div
        ref={hostRef}
        data-player={isMini ? 'mini' : 'page'}
        data-fills={!isMini && !isCovered && !turnsFullscreen() || undefined}
        className={`video-host fixed left-0 top-0 origin-top-left bg-black ${
          isFill || isOverAll ? 'z-[9999]' : isMini ? 'z-[60] overflow-hidden' : isCovered ? 'z-0' : 'z-20'
        } ${isAway ? 'invisible pointer-events-none' : ''}`}
      >
        <div ref={edgesRef} aria-hidden="true" className="absolute invisible w-0 h-0 pt-[var(--sat)] pb-[var(--sab)]" />
        <CustomVideoPlayer
          ref={playerRef}
          videoId={video.id}
          title={video.title}
          totalDurationStr={video.duration}
          isLandscapeFill={isFill}
          isTurned={isOverAll}
          isMini={isMini}
          isHeld={isAway}
          onPlaying={now => { player.isPlaying = now; setIsPlaying(now); }}
          onDead={onDead}
          onPlayNext={isMini ? undefined : () => player.next?.()}
        />
      </div>
      {isMini && (
        <div
          ref={coverRef}
          role="button"
          aria-label={`Open video: ${decodeHtml(video.title)}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClickCapture={onClickCapture}
          onClick={onExpand}
          className={`video-mini fixed left-0 top-0 z-[61] touch-none select-none cursor-pointer rounded-xl shadow-[0_6px_24px_rgba(0,0,0,0.45)] ${isAway ? 'invisible pointer-events-none' : ''}`}
        >
          <button type="button" aria-label={isPlaying ? 'Pause' : 'Play'} onClick={press(() => playerRef.current?.[isPlaying ? 'pause' : 'play']())} className={`${button} left-0`}>
            <span className={circle}>{isPlaying ? <Pause size={18} fill="currentColor" strokeWidth={1} /> : <Play size={18} fill="currentColor" strokeWidth={1} />}</span>
          </button>
          <button type="button" aria-label="Close video" onClick={press(player.close)} className={`${button} right-0`}>
            <span className={circle}><X size={20} /></span>
          </button>
        </div>
      )}
    </>
  );
};
