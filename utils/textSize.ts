/**
 * The phone's own text size. The Android app makes letters bigger with it, but not the boxes around them.
 * --tz is how many times bigger the letters are (1 is normal); from BIG on the page also gets `big-text`,
 * which switches on the `big:` classes, see tailwind.config.js. At the normal size nothing changes.
 */
const BIG = 1.45;

/** Before the first screen is drawn. The app starts the page again when the text size is changed. */
export const applyTextSize = () => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font-size:100px;line-height:1';
  probe.textContent = 'x';
  document.body.appendChild(probe);
  const times = probe.offsetHeight / 100;
  probe.remove();
  if (times <= 1) return;
  const page = document.documentElement;
  page.style.setProperty('--tz', String(times));
  page.classList.toggle('big-text', times >= BIG);
};

export const isBigText = () => document.documentElement.classList.contains('big-text');
