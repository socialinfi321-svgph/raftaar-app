import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pause, Play, X } from 'lucide-react';
import { CustomVideoPlayer, CustomVideoPlayerRef } from './CustomVideoPlayer';
import { useLandscapeFill } from '../hooks/useLandscapeFill';
import { keepInside, miniSize, player, usePlayer } from '../utils/player';
import { decodeHtml } from '../utils/videoTitle';

const DRAG_FROM = 6; // px; less is a tap
const MOVE = 'transform 280ms cubic-bezier(0.2, 0, 0, 1)';
const MOVE_MS = 300;
// Where the small player was left. Kept while the app is open. Infinity: right above the menu, and down with it.
let place = { side: 'right' as 'left' | 'right', y: Infinity };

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
    const at = keepInside({ x: place.side === 'left' ? 0 : screen.width, y: place.y }, box, screen);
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
  }, [isFill, isMini]);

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

  const drag = useRef<{ id: number; fromX: number; fromY: number; start: Spot; now: Spot; isMoving: boolean } | null>(null);
  const wasDragged = useRef(false);
  const onPointerDown = (e: React.PointerEvent) => {
    if (drag.current) return;
    const start = corner();
    drag.current = { id: e.pointerId, fromX: e.clientX, fromY: e.clientY, start, now: start, isMoving: false };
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
    const lowest = keepInside({ x: 0, y: Infinity }, box, screen).y;
    place = { side: now.now.x + box.width / 2 < screen.width / 2 ? 'left' : 'right', y: now.now.y > lowest - 12 ? Infinity : now.now.y };
    glide();
    arrange();
  };
  const onClickCapture = (e: React.MouseEvent) => {
    if (!wasDragged.current) return;
    wasDragged.current = false;
    e.stopPropagation(); // the finger moved the player, it did not press it
  };

  if (!video) return null;

  const button = 'absolute top-0 p-1.5';
  const circle = 'w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center';
  const press = (run: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); run(); };
  return (
    <>
      <div
        ref={hostRef}
        data-player={isMini ? 'mini' : 'page'}
        className={`video-host fixed left-0 top-0 origin-top-left bg-black ${
          isFill ? 'z-[9999]' : isMini ? 'z-[60] overflow-hidden' : isCovered ? 'z-0' : 'z-20'
        } ${isAway ? 'invisible pointer-events-none' : ''}`}
      >
        <div ref={edgesRef} aria-hidden="true" className="absolute invisible w-0 h-0 pt-[var(--sat)] pb-[var(--sab)]" />
        <CustomVideoPlayer
          ref={playerRef}
          videoId={video.id}
          title={video.title}
          totalDurationStr={video.duration}
          isLandscapeFill={isFill}
          isMini={isMini}
          isHeld={isAway}
          onPlaying={now => { player.isPlaying = now; setIsPlaying(now); }}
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
