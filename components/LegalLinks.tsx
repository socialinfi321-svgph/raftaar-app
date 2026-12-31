import React from 'react';
import { PRIVACY_URL, TERMS_URL } from '../services/profileService';

/** They open outside the app. */
export const LegalLinks: React.FC<{ before?: string }> = ({ before }) => (
  <>
    {before}
    <a href={TERMS_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">Terms</a> and{' '}
    <a href={PRIVACY_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">Privacy Policy</a>
  </>
);
