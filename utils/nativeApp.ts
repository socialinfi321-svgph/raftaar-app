/**
 * Link to the Android app (MainActivity.kt), which draws this site under the phone's
 * status bar. In a normal browser, and in older versions of the app, this does nothing.
 */
interface NativeApp {
  getTopInset?: () => number;
  /** Called from index.html when the start screen goes. */
  appReady?: () => void;
  /** Newer apps ask window.learnixBack() at every back press, see backStack.ts. */
  asksBack?: () => boolean;
  setBars?: (lightTopIcons: boolean, darkTheme: boolean) => void;
  setTheme?: (dark: boolean) => void;
  /** App 2.6 on: YouTube's own full screen, turned by the app under a photo of the video. The screen itself stays upright. */
  turnsFullscreen?: () => boolean;
  /** Where the video lies on its page, in px. The photo flies from there and back. */
  videoPlace?: (left: number, top: number, width: number) => void;
  /** The page has the size for full screen, or is laid out upright again. */
  pageSettled?: (isFull: boolean) => void;
  /** The video is back on its page: the app takes its room below for the phone's buttons again. */
  videoInPlace?: () => void;
}

export const nativeApp = (): NativeApp | undefined => (window as any).RaftaarNative;

/** The page is wide while the app shows YouTube's full screen, but nobody sees it: it must not change its look. */
export const turnsFullscreen = () => Boolean(nativeApp()?.turnsFullscreen);

/** Status bar height for index.css. The app updates the same variable when it changes. */
export const applyTopInset = () => {
  const top = nativeApp()?.getTopInset?.();
  if (top) document.documentElement.style.setProperty('--native-top', `${top}px`);
};

/** The app keeps the chosen theme, so its logo at the next start has the same colour. */
export const keepTheme = (dark: boolean) => nativeApp()?.setTheme?.(dark);

/** Whether the page is dark behind the status bar, whatever is open on top. */
const isTopDark = () => {
  let red = 0, green = 0, blue = 0, left = 1; // `left`: how much still shows through
  for (const element of document.elementsFromPoint(window.innerWidth / 2, 6)) {
    if (/^(VIDEO|IFRAME)$/.test(element.tagName)) return true;
    const style = getComputedStyle(element);
    // A gradient has no background colour, its first colour is close enough
    const paint = style.backgroundImage.includes('gradient') ? style.backgroundImage : style.backgroundColor;
    const [r, g, b, alpha = 1] = (paint.match(/rgba?\(([^)]+)\)/)?.[1] || '0,0,0,0').split(',').map(Number);
    const share = left * alpha * Number(style.opacity);
    red += r * share; green += g * share; blue += b * share;
    left -= share;
    if (left < 0.05) break;
  }
  return red * 0.299 + green * 0.587 + blue * 0.114 < 128;
};

let timers: number[] = [];

/** Picks dark or light status bar icons now, and again once animations have settled. */
export const updateBars = () => {
  const native = nativeApp();
  if (!native?.setBars) return;
  timers.forEach(clearTimeout);
  timers = [50, 400, 900].map(delay => window.setTimeout(() => {
    // The login and the first form are light in the dark theme too
    native.setBars!(isTopDark(), document.documentElement.classList.contains('dark') && !document.querySelector('.lx-scene'));
  }, delay));
};
