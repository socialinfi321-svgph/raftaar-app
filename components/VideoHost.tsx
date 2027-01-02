import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pause, Play, X } from 'lucide-react';
import { CustomVideoPlayer, CustomVideoPlayerRef } from './CustomVideoPlayer';
import { useLandscapeFill } from '../hooks/useLandscapeFill';
import { keepInside, miniSize, player, usePlayer } from '../utils/player';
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
    const { left, top, width } = slot.getBoundingClientRect();
    style.width = `${width}px`;
    slot.style.height = `${host.offsetHeight}px`; // also with the "Tap to unmute" line
    put({ x: left, y: top, scale: 1 });
  }, [isFill, isMini, isOverAll, turn]);

  /** A box as wide as the screen is high. `angle` null: the same box, but small and where the page has the video. */
  const putTurned = (angle: Turn | null) => {
    const { style } = hostRef.current!;
    const across = document.documentElement.clientWidth;
    const down = window.innerHeight;
    style.transformOrigin = '50% 50%';
    style.width = `${down}px`;
    style.height = `${across}px`;
    let x = across / 2, y = down / 2, scale = 1;
    if (angle === null && player.slot) {
      const { left, top, width, height } = player.slot.getBoundingClientRect();
      x = left + width / 2;
      y = top + height / 2;
      scale = width / Math.min(down, across * 16 / 9);
    }
    style.transform = `translate(${x - down / 2}px, ${y - across / 2}px) rotate(${angle || 0}deg) scale(${scale})`;
  };
  useEffect(() => {
    (window as any).learnixTurn = (angle: Turn) => {
      if (angle && !canTurn) return false;
      setTurn(angle);
      if (angle) setIsOverAll(true);
      return true;
    };
    if (!canTurn) { setTurn(0); setIsOverAll(false); }
    return () => { delete (window as any).learnixTurn; };
  }, [canTurn]);
  const lastTurn = useRef<Turn>(0);
  useLayoutEffect(() => {
    const before = lastTurn.current;
    lastTurn.current = turn;
    if (before === turn || !isOverAll) return;
    if (!before) { hostRef.current!.style.transition = ''; putTurned(null); hostRef.current!.getBoundingClientRect(); }
    glide();
    putTurned(turn || null);
    if (turn) return;
    const timer = window.setTimeout(() => setIsOverAll(false), MOVE_MS);
    return () => clearTimeout(timer);
  }, [turn, isOverAll]);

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
      {isOverAll && <div aria-hidden="true" className={`fixed inset-0 z-[9998] bg-black transition-opacity duration-300 ${turn ? 'animate-fade-in' : 'opacity-0'}`} />}
      <div
        ref={hostRef}
        data-player={isMini ? 'mini' : 'page'}
        data-fills={!isMini && !isCovered || undefined}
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
          isLandscapeFill={isFill || isOverAll}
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
