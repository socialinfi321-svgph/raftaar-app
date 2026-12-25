/**
 * One place for the phone's back button.
 *
 * Browsers skip history entries that a page adds without a tap, so adding a fresh
 * entry after every back press runs out and the app closes. Instead, the first tap
 * adds two spare entries under the current one. Each back press lands on a spare,
 * we step forward again and tell the app to go back. No new entries are needed.
 *
 *   [spare 0] [spare 1] [app]  <- the user is always here
 */
import './pageSlide'; // its popstate listener has to run before the one below

export type BackHandler = () => boolean;

interface AppBack {
  /** Go to the previous screen. Return false on the first screen, where back leaves the app. */
  goBack: () => boolean;
  /** Show or hide the "Press back again to exit" message. */
  onLeaving: (leaving: boolean) => void;
}

const SPARE = 'raftaarSpare';
const EXIT_WINDOW_MS = 2000;

const handlers: { current: BackHandler }[] = [];
let app: AppBack = { goBack: () => false, onLeaving: () => {} };

let armed = false;
let returning = false; // stepping forward to the app entry
let presses = 0; // back presses to handle once we are there
let leaving = false; // on spare 0, so the next back press closes the app
let leaveTimer = 0;
let stepsBelow = -1; // entries below spare 0, left over from before a page reload; -1 until we reach it

export const setAppBack = (next: AppBack) => { app = next; };

/** Later registrations are asked first, so a sheet closes before its screen. */
export const addBackHandler = (handler: { current: BackHandler }) => {
  handlers.push(handler);
  return () => { handlers.splice(handlers.indexOf(handler), 1); };
};

const arm = () => {
  if (armed) return;
  armed = true;
  const state = window.history.state;
  window.history.replaceState({ [SPARE]: 0 }, '');
  window.history.pushState({ [SPARE]: 1 }, '');
  window.history.pushState(state, '');
};

const stay = () => {
  if (!leaving) return;
  leaving = false;
  clearTimeout(leaveTimer);
  app.onLeaving(false);
  returning = true;
  window.history.go(2 + Math.max(stepsBelow, 0));
};

const handlePress = () => {
  for (const handler of [...handlers].reverse()) {
    if (handler.current()) return;
  }
  if (app.goBack()) return;

  leaving = true;
  stepsBelow = -1;
  app.onLeaving(true);
  leaveTimer = window.setTimeout(stay, EXIT_WINDOW_MS);
  window.history.go(-2);
};

if (typeof window !== 'undefined') {
  // The tap itself must add the entries, otherwise the browser skips them
  window.addEventListener('click', arm, true);
  window.addEventListener('pointerdown', stay, true);

  // Runs before the router, which must not see the spare entries
  window.addEventListener('popstate', (event) => {
    const spare = event.state?.[SPARE];

    if (spare === undefined) {
      if (!returning) return;
      event.stopImmediatePropagation();
      returning = false;
      const count = presses;
      presses = 0;
      for (let i = 0; i < count && !leaving; i++) handlePress();
      return;
    }

    event.stopImmediatePropagation();
    armed = true;
    if (leaving) {
      stepsBelow++;
      if (spare > 0) window.history.back();
      return;
    }
    presses++;
    returning = true;
    window.history.go(2 - spare);
  }, true);
}
