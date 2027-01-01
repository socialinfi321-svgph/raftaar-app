import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import './start.css';
import { LxMark } from './LxMark';
import { updateBars } from '../utils/nativeApp';
import { nearPosters, wallFor } from '../utils/posters';
import { useScene } from '../utils/scene';

const page = document.documentElement;
const KEYBOARD = 120; // px: less than this is an address bar

/**
 * How much of the screen the keyboard leaves, as CSS variables for the questions and the fade above them.
 * Chrome lays the keyboard over the page, the Android app makes the page smaller; both end up here.
 */
const useRoom = (isOn: boolean) => {
  useLayoutEffect(() => {
    if (!isOn) return;
    const view = window.visualViewport;
    let width = 0, full = 0;
    const measure = () => {
      if (view && view.scale > 1.01) return; // zoomed in by hand
      const height = view?.height ?? window.innerHeight;
      const top = view?.offsetTop ?? 0;
      if (window.innerWidth !== width) { width = window.innerWidth; full = 0; }
      full = Math.max(full, height, window.innerHeight);
      page.style.setProperty('--lx-top', `${top}px`);
      page.style.setProperty('--lx-h', `${height}px`);
      page.style.setProperty('--lx-under', `${Math.max(0, window.innerHeight - height - top)}px`);
      page.classList.toggle('lx-typing', full - height > KEYBOARD);
    };
    measure();
    view?.addEventListener('resize', measure);
    view?.addEventListener('scroll', measure);
    window.addEventListener('resize', measure);
    return () => {
      view?.removeEventListener('resize', measure);
      view?.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      ['--lx-top', '--lx-h', '--lx-under', '--lx-pane'].forEach(name => page.style.removeProperty(name));
      page.classList.remove('lx-typing', 'lx-tall', 'lx-full');
    };
  }, [isOn]);
};

/** Tells the fade how high the words at the bottom are: they never stand on the posters, also with an error or very big letters. */
export const usePaneHeight = (pane: React.RefObject<HTMLElement | null>, key?: unknown) => {
  useLayoutEffect(() => {
    const element = pane.current;
    if (!element) return;
    const measure = () => {
      const height = element.offsetHeight;
      const screen = window.visualViewport?.height ?? window.innerHeight;
      page.style.setProperty('--lx-pane', `${height}px`);
      page.classList.toggle('lx-tall', height > screen * (screen <= 640 ? 0.5 : 0.42));
      page.classList.toggle('lx-full', height + 80 > screen);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    window.visualViewport?.addEventListener('resize', measure);
    return () => { watch.disconnect(); window.visualViewport?.removeEventListener('resize', measure); };
  }, [key]);
};

const Posters: React.FC = () => {
  const [screen, setScreen] = useState(window.innerWidth);
  useEffect(() => {
    const look = () => setScreen(window.innerWidth); // the keyboard changes only the height: the wall stays as it is
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
  }, []);
  const wall = useMemo(() => wallFor(screen), [screen]);
  return (
    <>
      <div className="lx-wall" style={{ width: wall.width, marginLeft: wall.left }} dangerouslySetInnerHTML={{ __html: wall.html }} />
      <div className="lx-near" dangerouslySetInnerHTML={{ __html: nearPosters }} />
    </>
  );
};
const StillPosters = React.memo(Posters);

/** One wall behind the login and all steps of the first form. It lives beside them in index.tsx, so a new step never starts it again. */
export const PosterWall: React.FC = () => {
  const scene = useScene();
  useRoom(Boolean(scene));
  useEffect(updateBars, [scene]);
  if (!scene) return null;
  return (
    <div className={`lx-scene ${scene === 'ask' ? 'lx-ask' : ''}`}>
      <div aria-hidden="true"><StillPosters /></div>
      <div className="lx-fade" />
      <div className="lx-fade2" />
      <div className="lx-brand"><div className="lx-in"><LxMark className="w-7" />Learnix</div></div>
    </div>
  );
};
