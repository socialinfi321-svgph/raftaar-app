/**
 * One place for the phone's back button.
 *
 * Browsers skip history entries that a page adds without a tap, so adding a fresh
 * entry after every back press runs out and the app closes. Instead, the first tap
 * adds two spare entries under the current one. Each back press lands on a spare,
 * we step forward again and tell the app to go back. No new entries are needed.
 *
 * Newer versions of the Android app do not look at the history: they call window.learnixBack() at
 * every back press, and its answer says whether the app stays open. Then no entries are added.
 *
 *   [spare 0] [spare 1] [app]  <- the user is here while there is something to go back to
 *   [app]                      <- and here on Home with nothing open, so one press closes the app
 */
import './pageSlide'; // its popstate listener has to run before the one below
import { nativeApp } from './nativeApp';

export type BackHandler = () => boolean;

interface AppBack {
  /** False on the first screen, where back leaves the app. */
  canGoBack: () => boolean;
  /** Go to the previous screen. */
  goBack: () => void;
}

const SPARE = 'raftaarSpare';
const SETTLE_MS = 400; // time for a tap to open something

const handlers: { current: BackHandler }[] = [];
let app: AppBack = { canGoBack: () => false, goBack: () => {} };

const isAsked = Boolean(nativeApp()?.asksBack);
let armed = false; // the spares are under us
let returning = false; // stepping forward to the app entry
let presses = 0; // back presses to handle once we are there
let sinking = false; // stepping down to the place of spare 0
let atTop: { state: any; url: string } | null = null; // the app entry, which takes the place of spare 0
let settleTimer = 0;

const hasUse = () => handlers.length > 0 || app.canGoBack();

export const setAppBack = (next: AppBack) => { app = next; settle(); };

/** Later registrations are asked first, so a sheet closes before its screen. */
export const addBackHandler = (handler: { current: BackHandler }) => {
  handlers.push(handler);
  armIfTapped();
  return () => {
    handlers.splice(handlers.indexOf(handler), 1);
    settle();
  };
};

const arm = () => {
  if (isAsked || armed) return; // also while sinking, which looks again when it is down
  armed = true;
  const state = window.history.state;
  window.history.replaceState({ [SPARE]: 0 }, '');
  window.history.pushState({ [SPARE]: 1 }, '');
  window.history.pushState(state, '');
};

/** For something that opens by itself some time after the tap. Entries added before any tap would be skipped. */
const armIfTapped = () => {
  if ((navigator as any).userActivation?.hasBeenActive) arm();
};

const sink = () => {
  sinking = true;
  atTop = { state: window.history.state, url: window.location.href };
  window.history.go(-2);
};

/** Puts us on the right entry for the next back press, see the drawing above. */
const settle = () => {
  if (settleTimer) return;
  settleTimer = window.setTimeout(() => {
    settleTimer = 0;
    if (sinking || returning) return;
    if (hasUse()) armIfTapped();
    else if (armed) sink();
  }, SETTLE_MS);
};

/** Closes what is open or goes to the previous screen. False when there is nothing left, so the app may close. */
const goBack = () => {
  for (const handler of [...handlers].reverse()) {
    if (handler.current()) return true;
  }
  if (!app.canGoBack()) return false;
  app.goBack();
  return true;
};

if (typeof window !== 'undefined') {
  (window as any).learnixBack = goBack;

  // The tap itself must add the entries, otherwise the browser skips them
  window.addEventListener('click', () => { arm(); settle(); }, true);

  // Runs before the router, which must not see the spare entries
  window.addEventListener('popstate', (event) => {
    const spare = event.state?.[SPARE];

    if (spare === undefined) {
      if (!returning) return;
      event.stopImmediatePropagation();
      returning = false;
      const count = presses;
      presses = 0;
      for (let i = 0; i < count && !sinking; i++) if (!goBack()) sink();
      settle();
      return;
    }

    event.stopImmediatePropagation();
    if (sinking) {
      if (spare > 0) { window.history.back(); return; } // a back press came in between
      sinking = false;
      if (hasUse()) { // something opened in the meantime
        returning = true;
        window.history.go(2);
      } else {
        armed = false;
        window.history.replaceState(atTop!.state, '', atTop!.url);
      }
      return;
    }
    armed = true;
    presses++;
    returning = true;
    window.history.go(2 - spare);
  }, true);
}
