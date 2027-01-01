import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { HashRouter } from 'react-router-dom';
import './utils/backStack'; // its listeners have to be there before the router's
import { supabase, storedSession } from './services/supabase';
import { WelcomeScreen } from './components/WelcomeScreen';
import { NoInternetScreen } from './components/NoInternetScreen';
import { later } from './components/Later';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useStatusBar } from './hooks/useStatusBar';
import { appReady, applyTopInset } from './utils/nativeApp';
import { bootDone } from './utils/boot';
import { applyTextSize } from './utils/textSize';

applyTopInset();
applyTextSize();

const App = later(() => import('./App').then(m => m.default), 'first');

/** The login screen on its own, so a new student does not wait for the code of the whole app. After a login App.tsx takes over for good. */
const Login: React.FC<{ onLogin: () => void }> = ({ onLogin }) => {
  const [isLooking, setIsLooking] = useState(true); // a login that just came back from Google
  const isOnline = useOnlineStatus();
  useStatusBar(document.documentElement.classList.contains('dark') ? 'dark' : 'light');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => (data.session ? onLogin() : setIsLooking(false)), () => setIsLooking(false));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => { if (session) onLogin(); });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (isLooking) return;
    appReady();
    bootDone();
  }, [isLooking]);

  const [isReady, setIsReady] = useState(false); // the button is there
  useEffect(() => {
    if (!isReady) return;
    const timer = window.setTimeout(() => App.load().catch(() => {}), 2500); // while the student reads and taps
    return () => clearTimeout(timer);
  }, [isReady]);

  if (isLooking) return null;
  return isOnline ? <WelcomeScreen onLoginSuccess={onLogin} onReady={() => setIsReady(true)} /> : <NoInternetScreen />;
};

const Start: React.FC = () => {
  const [isIn, setIsIn] = useState(() => Boolean(storedSession()));
  return isIn ? <App /> : <Login onLogin={() => setIsIn(true)} />;
};

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element not found');

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <HashRouter>
      <Start />
    </HashRouter>
  </React.StrictMode>
);
