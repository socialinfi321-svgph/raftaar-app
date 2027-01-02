import { useEffect } from 'react';

/**
 * Link to the start screen in index.html: the one logo, which stays until the first page of the app is drawn.
 * The Android app has the same logo on top of it and takes it away when the start screen goes.
 */
const boot = (): { done: () => void; failed: () => void; letters: () => void } | undefined => (window as any).boot;

let holds = 0; // parts of the first page that are still on their way
let isWanted = false;

const open = () => {
  requestAnimationFrame(() => requestAnimationFrame(() => { if (isWanted && !holds) boot()?.done(); }));
};

/** The first page is on the page: two frames later it has been drawn, and the start screen goes, unless something holds it. */
export const bootDone = () => { isWanted = true; open(); };

/** The start screen stays while this is on the page (and `isOn`). */
export const useBootHold = (isOn = true) => {
  useEffect(() => {
    if (!isOn) return;
    holds++;
    return () => { holds--; open(); };
  }, [isOn]);
};

/** The first page did not come: says so on the start screen. */
export const bootFailed = () => boot()?.failed();

/** Nothing else is waiting for the internet now: the nicer letters and the icons can come. */
export const bringLetters = () => boot()?.letters();
