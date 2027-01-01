/** Link to the start screen in index.html, which shows the logo until the first screen of the app is drawn. */
const boot = (): { done: () => void } | undefined => (window as any).boot;

/** The first screen is on the page: two frames later it has been drawn, and the start screen goes. */
export const bootDone = () => {
  requestAnimationFrame(() => requestAnimationFrame(() => boot()?.done()));
};
