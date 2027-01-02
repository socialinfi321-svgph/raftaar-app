import React, { useEffect, useState } from 'react';
import { bootFailed, useBootHold } from '../utils/boot';
import { useScene } from '../utils/scene';

const SLOW_AFTER_MS = 10_000;

/** Shown while the code of a screen is on its way. At the start of the app the logo stays over it instead. `sheet`: over the page it opens from. */
const Waiting: React.FC<{ failed: boolean; sheet: boolean }> = ({ failed, sheet }) => {
  const [isSlow, setIsSlow] = useState(false);
  const isOnWall = Boolean(useScene()); // after the login the posters go on behind it
  useEffect(() => {
    const timer = window.setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  useBootHold();
  useEffect(() => { if (failed) bootFailed(); }, [failed]);
  return (
    <div className={`${sheet ? 'fixed inset-0 z-[70]' : 'h-full min-h-[60vh]'} px-6 flex flex-col items-center gap-5 text-center ${isOnWall ? 'justify-end pb-16 text-[#101614]' : 'justify-center bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white'}`}>
      {!(failed || isSlow) ? !isOnWall && (
        <div role="progressbar" aria-label="Loading" className="self-stretch flex-1 pt-20 space-y-3 animate-pulse">
          {[1, 2, 3, 4, 5].map(i => <div key={i} className="h-24 rounded-2xl bg-slate-200/70 dark:bg-slate-900" />)}
        </div>
      ) : (
        <>
          <p role="alert" className="font-semibold">Internet slow hai</p>
          <button type="button" onClick={() => window.location.reload()} className="min-h-12 px-7 py-2.5 rounded-full font-semibold bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950">Try again</button>
        </>
      )}
    </div>
  );
};

type Load = () => Promise<unknown>;

/** A download that broke off is asked for again. */
const again = <T,>(load: () => Promise<T>, tries = 3): Promise<T> => load().catch(async error => {
  if (tries < 2) throw error;
  await new Promise(done => setTimeout(done, 1500));
  return again(load, tries - 1);
});

const waiting: Load[] = [];

/**
 * A screen whose code comes from the server on its own, so the first one opens fast on slow internet.
 * Once its code is here it draws at once like any other component, which page slides need (React.lazy always waits).
 * `first`: one of the first screens, which loadTheRest() leaves alone.
 * `sheet`: a component that is always on the page and shows itself when `isOpen` is set.
 */
export function later<P extends object>(load: () => Promise<React.ComponentType<P>>, kind: 'page' | 'sheet' | 'first' = 'page'): React.FC<P> & { load: Load } {
  let Ready: React.ComponentType<P> | undefined;
  let coming: Promise<unknown> | undefined;
  const get: Load = () => coming ||= again(load).then(found => { Ready = found; }, error => { coming = undefined; throw error; });
  if (kind !== 'first') waiting.push(get);

  const Later: React.FC<P> = props => {
    const [, redraw] = useState(0);
    const [failed, setFailed] = useState(false);
    const isNeeded = kind !== 'sheet' || Boolean((props as { isOpen?: boolean }).isOpen);
    useEffect(() => {
      if (Ready || !isNeeded) return;
      let isMounted = true;
      get().then(() => { if (isMounted) redraw(1); }, () => { if (isMounted) setFailed(true); });
      return () => { isMounted = false; };
    }, [isNeeded]);
    if (Ready) return <Ready {...props} />;
    return isNeeded ? <Waiting failed={failed} sheet={kind === 'sheet'} /> : null;
  };
  return Object.assign(Later, { load: get });
}

/** Brings the other screens one by one in the background, so they open at once and also without internet. */
export const loadTheRest = async () => {
  for (const get of waiting) await get().catch(() => {});
};
