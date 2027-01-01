import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { LxMark } from './LxMark';
import { LegalLinks } from './LegalLinks';
import { later } from './Later';
import { bringLetters } from '../utils/boot';
import { LoginProblem, LoginWay, loginWay, problemFromGoogle, PROBLEMS, signInWithGoogle } from '../services/googleLogin';
import { INK, MUTED, PAGE, TEXT_FONT, WRONG } from '../utils/testLook';

/** Only for old versions of the app, see loginWay(). */
const LoginScreen = later(() => import('./LoginScreen').then(m => m.LoginScreen), 'first');

/** Colours, letters and distances from Google's branding guidelines for this button. */
const GoogleButton: React.FC<{ busy: boolean; onClick: () => void }> = ({ busy, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={busy}
    style={{ fontFamily: "'Roboto', Arial, sans-serif" }}
    className="w-full min-h-[52px] px-4 py-2 big:rounded-[28px] flex items-center justify-center gap-3 rounded-full border text-base font-medium bg-white border-[#747775] text-[#1f1f1f] dark:bg-[#131314] dark:border-[#8e918f] dark:text-[#e3e3e3] active:opacity-80 transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284c7]"
  >
    {busy ? <Loader2 size={20} className="animate-spin" aria-hidden="true" /> : (
      <svg viewBox="0 0 48 48" className="w-5 h-5 shrink-0" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
    )}
    <span>{busy ? 'Opening Google…' : 'Continue with Google'}</span>
  </button>
);

/** The first screen without a login. Shows the old form where Google cannot work yet, see loginWay(). */
export const WelcomeScreen: React.FC<{ onLoginSuccess: (session: any) => void; onReady?: () => void }> = ({ onLoginSuccess, onReady }) => {
  const [way, setWay] = useState<LoginWay | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<LoginProblem | null>(problemFromGoogle);

  const look = () => { setWay(null); loginWay().then(setWay); };
  useEffect(look, []);
  useEffect(() => { if (way) { bringLetters(); onReady?.(); } }, [way]);
  useEffect(() => {
    // "Back" from Google's page can show this page again exactly as it was left
    const shown = (event: PageTransitionEvent) => { if (event.persisted) setBusy(false); };
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, []);

  if (way === 'old') return <LoginScreen onLoginSuccess={onLoginSuccess} />;

  const start = async () => {
    setProblem(null);
    setBusy(true);
    const result = await signInWithGoogle();
    if (!result) return; // the login arrives in App.tsx
    setProblem(result);
    setBusy(false);
  };

  return (
    <div className={`relative h-[100dvh] overflow-hidden ${PAGE}`} style={TEXT_FONT}>
      <LxMark className="absolute -right-[22%] top-[6%] w-[105%] max-w-[560px] text-[#0284c7] opacity-[0.05] dark:opacity-[0.09] pointer-events-none" />
      <main className="relative h-full max-w-md mx-auto px-6 pt-safe-header flex flex-col overflow-y-auto hide-scrollbar">
        <div className="flex-1 min-h-[260px] big:min-h-fit flex flex-col justify-center py-8">
          <div className={`w-[72px] h-[72px] shrink-0 rounded-[20px] flex items-center justify-center ${INK}`}><LxMark className="w-12" /></div>
          <h1 className="mt-7 text-[length:min(44px,calc(23vw/var(--tz,1)))] leading-none font-semibold tracking-[-0.035em]">Learnix</h1>
          <p className={`mt-4 text-lg leading-snug ${MUTED}`}>Learn smarter.<br />Achieve more.</p>
        </div>
        <div className="pb-[calc(1.75rem+env(safe-area-inset-bottom))]">
          <p role="alert" className={`min-h-[20px] mb-3 text-center text-sm ${WRONG}`}>
            {problem ? PROBLEMS[problem] : way === 'offline' ? PROBLEMS.offline : way === 'update' ? 'Please update the Learnix app to log in.' : ''}
          </p>
          {way === 'google' && <GoogleButton busy={busy} onClick={start} />}
          {way === 'offline' && <button type="button" onClick={look} className={`w-full min-h-[52px] py-2 rounded-full font-medium active:opacity-80 ${INK}`}>Try again</button>}
          {way === null && <div className="h-[52px] flex items-center justify-center"><Loader2 size={22} className={`animate-spin ${MUTED}`} aria-label="Loading" /></div>}
          <p className={`mt-5 text-center text-xs leading-relaxed ${MUTED}`}><LegalLinks before="By continuing you agree to our " /></p>
        </div>
      </main>
    </div>
  );
};
