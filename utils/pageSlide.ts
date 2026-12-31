/**
 * App-style page slide built on the browser's View Transitions API.
 * forward: the old page fades out to the left, then the new one fades in from the right.
 * back: the reverse. Browsers without support just switch pages at once.
 * The animation itself is in index.css.
 */
export type SlideDirection = 'forward' | 'back';

let currentSlide = 0;
let browserAlreadyAnimated = false;
let slideEnd: Promise<void> = Promise.resolve();

/**
 * Resolves when no page is sliding. Wait for it before showing loaded data: redrawing
 * the page in the middle of a slide makes the slide stutter.
 */
export const afterSlide = () => slideEnd;

// Safari plays its own animation for a swipe back; do not add a second one.
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', (event) => {
    if (!(event as any).hasUAVisualTransition) return;
    browserAlreadyAnimated = true;
    setTimeout(() => { browserAlreadyAnimated = false; }, 300);
  }, true);
}

/**
 * `update` must change the page synchronously (wrap state changes in flushSync).
 * `area` 'results': only what is below the search bar slides; 'tests': only what is below the buttons of the Dashboard.
 */
export const slidePage = (direction: SlideDirection, update: () => void, area: 'page' | 'results' | 'tests' = 'page') => {
  const doc = document as any;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!doc.startViewTransition || reduceMotion || browserAlreadyAnimated) {
    // Leave the current event handler first, so navigation order is the same in every browser
    setTimeout(update, 0);
    return;
  }

  const id = ++currentSlide;
  const root = document.documentElement;
  root.dataset.pageSlide = direction;
  root.dataset.slideArea = area;

  const transition = doc.startViewTransition(update);
  transition.ready.catch(() => {}); // skipped, e.g. the tab is hidden; the page still changes
  slideEnd = transition.finished.catch(() => {}).then(() => {
    if (id === currentSlide) delete root.dataset.pageSlide;
  });
};
