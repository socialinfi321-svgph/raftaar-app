import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize2, Pause, Play, X } from 'lucide-react';
import { CustomVideoPlayer, CustomVideoPlayerRef } from './CustomVideoPlayer';
import { useLandscapeFill } from '../hooks/useLandscapeFill';
import { keepInside, player, usePlayer } from '../utils/player';
import { decodeHtml } from '../utils/videoTitle';

const DRAG_FROM = 6; // px; less is a tap
// Where the small player was left. Kept while the app is open.
let place = { side: 'right' as 'left' | 'right', y: Infinity };

/**
 * The only place that holds the video. It is never moved in the page, only its position and size change:
 * moving an iframe would load the video again.
 * `isAway`: a test or Shorts is open. The video waits, paused and out of sight.
 */
export const VideoHost: React.FC<{ isAway: boolean; path: string; onExpand: () => void }> = ({ isAway, path, onExpand }) => {
  const { video, mode, isCovered } = usePlayer();
  const isMini = mode === 'mini';
  const isFill = useLandscapeFill() && !isMini && !isCovered;
  const hostRef = useRef<HTMLDivElement>(null);
  const edgesRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<CustomVideoPlayerRef>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const limits = () => {
    const edges = getComputedStyle(edgesRef.current!);
    const menu = document.querySelector<HTMLElement>('.bottom-nav');
    return {
      width: document.documentElement.clientWidth,
      height: window.innerHeight,
      top: parseFloat(edges.paddingTop) || 0,
      bottom: menu?.offsetHeight || parseFloat(edges.paddingBottom) || 0 // also while the menu is hidden: it comes back
    };
  };

  const arrange = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;
    const { style } = host;
    if (isFill) {
      style.left = style.top = '0px';
      style.width = '100dvw';
      style.height = '100dvh';
      return;
    }
    style.height = '';
    if (!isMini) {
      const { slot } = player;
      if (!slot) return;
      const { left, top, width } = slot.getBoundingClientRect();
      style.left = `${left}px`;
      style.top = `${top}px`;
      style.width = `${width}px`;
      slot.style.height = `${host.offsetHeight}px`; // also with the "Tap to unmute" line
      return;
    }
    style.width = '';
    const screen = limits();
    const box = { width: host.offsetWidth, height: host.offsetHeight };
    const at = keepInside({ x: place.side === 'left' ? 0 : screen.width, y: place.y }, box, screen);
    style.left = `${at.x}px`;
    style.top = `${at.y}px`;
  }, [isFill, isMini]);

  useLayoutEffect(arrange, [arrange, video, path, isAway]);

  useEffect(() => {
    player.seekTo = seconds => playerRef.current?.seekTo(seconds);
    return () => { player.seekTo = null; };
  }, []);

  useEffect(() => {
    if (!hostRef.current) return;
    const sizes = new ResizeObserver(arrange);
    sizes.observe(hostRef.current);
    if (!isMini && player.slot) sizes.observe(player.slot);
    window.addEventListener('resize', arrange);
    if (!isMini) document.addEventListener('scroll', arrange, { capture: true, passive: true });
    return () => {
      sizes.disconnect();
      window.removeEventListener('resize', arrange);
      document.removeEventListener('scroll', arrange, { capture: true });
    };
  }, [arrange, isMini]);

  // Taken by the bar below the video
  const drag = useRef<{ id: number; fromX: number; fromY: number; x: number; y: number; isMoving: boolean } | null>(null);
  const wasDragged = useRef(false);
  const onPointerDown = (e: React.PointerEvent) => {
    if (drag.current) return;
    const { left, top } = hostRef.current!.getBoundingClientRect();
    drag.current = { id: e.pointerId, fromX: e.clientX, fromY: e.clientY, x: left, y: top, isMoving: false };
    wasDragged.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const now = drag.current;
    const host = hostRef.current!;
    if (!now || now.id !== e.pointerId) return;
    const dx = e.clientX - now.fromX;
    const dy = e.clientY - now.fromY;
    if (!now.isMoving) {
      if (Math.hypot(dx, dy) < DRAG_FROM) return;
      now.isMoving = wasDragged.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      host.classList.add('is-dragged');
    }
    const at = keepInside({ x: now.x + dx, y: now.y + dy }, { width: host.offsetWidth, height: host.offsetHeight }, limits());
    host.style.left = `${at.x}px`;
    host.style.top = `${at.y}px`;
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    const now = drag.current;
    if (!now || now.id !== e.pointerId) return;
    drag.current = null;
    if (!now.isMoving) return;
    const host = hostRef.current!;
    const { left, top, width } = host.getBoundingClientRect();
    place = { side: left + width / 2 < document.documentElement.clientWidth / 2 ? 'left' : 'right', y: top };
    host.classList.remove('is-dragged');
    arrange();
  };
  const onClickCapture = (e: React.MouseEvent) => {
    if (!wasDragged.current) return;
    wasDragged.current = false;
    e.stopPropagation(); // the finger moved the player, it did not press the button under it
  };

  if (!video) return null;

  const button = 'flex-1 h-10 flex items-center justify-center active:opacity-60';
  return (
    <div
      ref={hostRef}
      data-player={isMini ? 'mini' : 'page'}
      className={`video-host fixed bg-black ${
        isFill ? 'z-[9999]' : isMini ? 'z-[60] w-[200px] sm:w-[356px] shadow-2xl rounded-b-xl' : isCovered ? 'z-0' : 'z-20'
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
        onPlaying={setIsPlaying}
        onPlayNext={isMini ? undefined : () => player.next?.()}
      />
      {isMini && (
        <div
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClickCapture={onClickCapture}
          className="touch-none select-none cursor-grab rounded-b-xl bg-white dark:bg-[#1c2126] text-[#0f0f0f] dark:text-white border border-t-0 border-neutral-200 dark:border-neutral-700"
        >
          <p className="text-cap px-2.5 pt-1.5 text-[12px] leading-4 font-semibold truncate">{decodeHtml(video.title)}</p>
          <div className="flex">
            <button type="button" aria-label={isPlaying ? 'Pause' : 'Play'} onClick={() => playerRef.current?.[isPlaying ? 'pause' : 'play']()} className={button}>
              {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
            </button>
            <button type="button" aria-label="Open video page" onClick={onExpand} className={button}><Maximize2 size={18} /></button>
            <button type="button" aria-label="Close video" onClick={player.close} className={button}><X size={21} /></button>
          </div>
        </div>
      )}
    </div>
  );
};
