import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useHindiNames } from '../utils/student';
import { MUTED } from '../utils/testLook';

let names = new Map<string, string>(); // English name in small letters -> Hindi name

/** The name as this student reads it. `below` only for the Hindi medium. */
export const useChapterName = (name: string, hindi?: string | null): { title: string; below?: string } => {
  const isHindi = useHindiNames();
  const key = name.trim().toLowerCase();
  const [, redraw] = useState(0);
  const known = hindi || names.get(key);
  useEffect(() => {
    if (!isHindi || known || names.size) return;
    let isMounted = true;
    api.getHindiNames().then(found => { names = found; if (isMounted) redraw(n => n + 1); }, () => {});
    return () => { isMounted = false; };
  }, [isHindi, known]);
  return isHindi && known && known.trim().toLowerCase() !== key ? { title: known, below: name } : { title: name };
};

/** Every chapter name in the app is drawn here. Hindi medium: Hindi above, English small below. English medium: English. */
export const ChapterName: React.FC<{
  name: string;
  hindi?: string | null;
  className: string;
  small?: string;     // look of the English name below
  children?: (below?: string) => React.ReactNode; // a page with a line of its own below the name puts the English name into it
}> = ({ name, hindi, className, small = `block truncate big:whitespace-normal text-xs leading-5 ${MUTED}`, children }) => {
  const { title, below } = useChapterName(name, hindi);
  return (
    <>
      <span className={className} lang={below ? 'hi' : undefined}>{title}</span>
      {children ? children(below) : below && <span className={small}>{below}</span>}
    </>
  );
};
