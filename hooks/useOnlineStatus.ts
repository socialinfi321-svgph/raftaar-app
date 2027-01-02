
import { useState, useEffect } from 'react';

/** Runs once, when the internet is back; with a slow one after a few seconds. For pictures that did not come. */
export const whenBack = (run: () => void) => {
  if (navigator.onLine) window.setTimeout(run, 5000);
  else window.addEventListener('online', run, { once: true });
};

export const useOnlineStatus = () => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
};
