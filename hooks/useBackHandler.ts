import { useEffect, useRef } from 'react';
import { addBackHandler, BackHandler } from '../utils/backStack';

/**
 * Handles the phone's back button while `active`.
 * Return true when the press was used, false to pass it on.
 * Screens without a handler go back to the previous screen, see App.tsx.
 */
export const useBackHandler = (handler: BackHandler, active: boolean = true) => {
  // The latest handler, so it can read current state without registering again
  const handlerRef = useRef(handler);

  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (active) return addBackHandler(handlerRef);
  }, [active]);
};
