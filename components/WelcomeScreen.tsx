import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { LegalLinks } from './LegalLinks';
import { usePaneHeight } from './PosterWall';
import { later } from './Later';
import { bringLetters, useBootHold } from '../utils/boot';
import { LoginProblem, LoginWay, loginWay, problemFromGoogle, PROBLEMS, signInWithGoogle } from '../services/googleLogin';
import { setScene } from '../utils/scene';

/** Only for old versions of the app, see loginWay(). */
const LoginScreen = later(() => import('./LoginScreen').then(m => m.LoginScreen), 'first');

/** Google's branding guidelines for this button: white, its grey line, its letters and its logo. */
const GoogleButton: React.FC<{ busy: boolean; onClick: () => void }> = ({ busy, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={busy}
    className="lx-g"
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

  useBootHold(way === null);
  const look = () => { setWay(null); loginWay().then(setWay); };
  useEffect(look, []);
  useEffect(() => { if (way) { bringLetters(); onReady?.(); } }, [way]);
  useEffect(() => {
    // "Back" from Google's page can show this page again exactly as it was left
    const shown = (event: PageTransitionEvent) => { if (event.persisted) setBusy(false); };
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, []);

  // The posters behind this page; the old form has its own look
  useLayoutEffect(() => setScene(way === 'old' ? null : 'login'), [way]);
  const foot = useRef<HTMLDivElement>(null);
  usePaneHeight(foot, way === 'old');

  if (way === 'old') return <LoginScreen onLoginSuccess={onLoginSuccess} />;

  const start = async () => {
    setProblem(null);
    setBusy(true);
    const result = await signInWithGoogle();
    if (!result) return; // the login arrives in App.tsx
    setProblem(result);
    setBusy(false);
  };

  const message = problem ? PROBLEMS[problem] : way === 'offline' ? PROBLEMS.offline : way === 'update' ? 'Please update the Learnix app to log in.' : '';
  return (
    <main className="lx-screens lx-login">
      <div ref={foot} className="lx-foot1">
        <div className="lx-in">
          <h1>Bihar Board ki poori taiyari</h1>
          <p className="lx-sub">Free video, chapter-wise sawal, PYQ aur test. Hindi aur English, dono mein.</p>
          <div role="alert">{message && <p className="lx-err">{message}</p>}</div>
          {way === 'google' && <GoogleButton busy={busy} onClick={start} />}
          {way === 'offline' && <button type="button" onClick={look} className="lx-go lx-again">Try again</button>}
          {way === null && <div role="status" className="lx-wait">Please wait…</div>}
          <p className="lx-law"><LegalLinks before="By continuing you agree to our " /></p>
        </div>
      </div>
    </main>
  );
};
