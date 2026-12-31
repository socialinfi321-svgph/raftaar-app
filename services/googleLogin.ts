import { supabase, supabaseAnonKey, supabaseUrl } from './supabase';

/** Google blocks its login page inside an app's WebView, so the Android app shows the phone's own Google sheet (Credential Manager). */
interface NativeLogin { signInWithGoogle?: (hashedNonce: string) => void }
const nativeApp = (): NativeLogin | undefined => (window as any).RaftaarNative;

/**
 * google: Google is switched on in Supabase, and this is a browser or an app version that can show its sheet.
 * old: the form with the mobile number, for everyone else until it is switched off in Supabase.
 */
export type LoginWay = 'google' | 'old' | 'update' | 'offline';
export const loginWay = async (): Promise<LoginWay> => {
  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey } });
    if (!response.ok) return 'offline';
    const { external } = await response.json();
    const app = nativeApp();
    if (external?.google && (!app || app.signInWithGoogle)) return 'google';
    return external?.email ? 'old' : 'update';
  } catch {
    return 'offline';
  }
};

export type LoginProblem = 'cancelled' | 'offline' | 'no-account' | 'failed';
export const PROBLEMS: Record<LoginProblem, string> = {
  cancelled: 'You closed Google sign-in. Tap the button to try again.',
  offline: 'No internet. Check your connection and try again.',
  'no-account': 'No Google account on this phone. Add one in the phone settings, then try again.',
  failed: 'Google sign-in did not work. Please try again.'
};

/** The browser comes back from Google with ?code= or ?error= in the address. Read before supabase-js cleans it. */
const cameBack = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search);
export const problemFromGoogle = (): LoginProblem | null => {
  if (!cameBack?.has('error') && !cameBack?.has('code')) return null;
  const problem = cameBack.get('error') === 'access_denied' ? 'cancelled' : 'failed';
  const url = new URL(window.location.href);
  ['code', 'error', 'error_code', 'error_description', 'state'].forEach(name => { url.searchParams.delete(name); cameBack.delete(name); });
  window.history.replaceState(window.history.state, '', url);
  return problem;
};

const askPhone = (hashedNonce: string) =>
  new Promise<{ token?: string; error?: LoginProblem }>(resolve => {
    // Called by MainActivity.kt, only on the main page of our own site
    (window as any).learnixGoogleResult = (answer: { token?: string; error?: LoginProblem }) => {
      delete (window as any).learnixGoogleResult;
      resolve(answer);
    };
    nativeApp()!.signInWithGoogle!(hashedNonce);
  });

/** Null when it worked. In a browser the page leaves for Google, so nothing comes back here. */
export const signInWithGoogle = async (): Promise<LoginProblem | null> => {
  try {
    if (!nativeApp()) {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/`, queryParams: { prompt: 'select_account' } }
      });
      return error ? 'failed' : null;
    }
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
    const hashedNonce = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    const { token, error: problem } = await askPhone(hashedNonce);
    if (!token) return problem && problem in PROBLEMS ? problem : 'failed';
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token, nonce });
    if (!error) return null;
    return error.name === 'AuthRetryableFetchError' && !error.status ? 'offline' : 'failed'; // with a status the server did answer
  } catch {
    return navigator.onLine ? 'failed' : 'offline';
  }
};
