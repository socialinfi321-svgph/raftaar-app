import React, { useEffect, useState } from 'react';
import { CirclePlay, FileChartColumn, Languages, Loader2 } from 'lucide-react';
import { LxMark } from './LxMark';
import { LegalLinks } from './LegalLinks';
import { LoginStage } from './LoginStage';
import { later } from './Later';
import { bringLetters } from '../utils/boot';
import { LoginProblem, LoginWay, loginWay, problemFromGoogle, PROBLEMS, signInWithGoogle } from '../services/googleLogin';
import { ACCENT, FOCUS, MAIN, MUTED, PAGE, START_FONT } from '../utils/startLook';
import { WRONG } from '../utils/testLook';

const POINTS = [
  { Icon: CirclePlay, text: 'Free video classes' },
  { Icon: Languages, text: 'Chapter-wise sawal, Hindi aur English mein' },
  { Icon: FileChartColumn, text: 'Test aur report' }
];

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
    <div className={`h-[100dvh] overflow-y-auto hide-scrollbar ${PAGE}`} style={START_FONT}>
      <main className="min-h-full flex flex-col md:flex-row">
        <div className="flex-1 min-h-[228px] big:min-h-0 big:flex-none md:min-h-[100dvh] px-6 pt-safe-header pb-7 flex flex-col overflow-hidden rounded-b-[28px] md:rounded-none bg-[#07523b] dark:bg-[#0b2f26] text-white">
          <div className="h-11 shrink-0 flex items-center gap-2"><LxMark className="w-7" /><span className="text-[19px] font-bold tracking-tight">Learnix</span></div>
          <div className="flex-1 pt-2 flex items-center justify-center big:hidden"><LoginStage /></div>
        </div>
        <div className="md:flex-1 w-full max-w-md mx-auto px-6 pt-6 md:self-center pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <h1 className="text-[28px] max-[340px]:text-[25px] md:text-[36px] leading-[1.16] font-bold tracking-[-0.02em] [text-wrap:balance]">Bihar Board ki taiyari, ek hi app mein</h1>
          <ul className="mt-4 space-y-2.5">
            {POINTS.map(({ Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-[14px] leading-[22px]"><Icon size={20} strokeWidth={2} className={`mt-px shrink-0 ${ACCENT}`} aria-hidden="true" />{text}</li>
            ))}
          </ul>
          <p role="alert" className={`min-h-[20px] mt-3 mb-2 text-center text-sm ${WRONG}`}>
            {problem ? PROBLEMS[problem] : way === 'offline' ? PROBLEMS.offline : way === 'update' ? 'Please update the Learnix app to log in.' : ''}
          </p>
          {way === 'google' && <GoogleButton busy={busy} onClick={start} />}
          {way === 'offline' && <button type="button" onClick={look} className={`w-full min-h-[52px] py-2 rounded-full font-bold active:opacity-80 ${MAIN} ${FOCUS}`}>Try again</button>}
          {way === null && <div className="h-[52px] flex items-center justify-center"><Loader2 size={22} className={`animate-spin ${MUTED}`} aria-label="Loading" /></div>}
          <p className={`mt-4 text-center text-xs leading-relaxed ${MUTED}`}><LegalLinks before="By continuing you agree to our " /></p>
        </div>
      </main>
    </div>
  );
};
