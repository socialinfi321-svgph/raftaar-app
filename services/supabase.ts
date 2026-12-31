import { createClient } from '@supabase/supabase-js';

// Configuration for Raftaar Test Series
// Using the credentials provided to ensure direct connection to the live database
export const supabaseUrl = 'https://lmauqnfzcvhtxlznrwni.supabase.co';
export const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxtYXVxbmZ6Y3ZodHhsem5yd25pIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjcwMzgzODIsImV4cCI6MjA4MjYxNDM4Mn0.r6LQUTq9UBj0zK0KoYC6VGkNXF87iTnzIvtSVpjuPhk';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { flowType: 'pkce' } // Google comes back with ?code=, because the part after # belongs to our router
});
export const auth = supabase.auth;

/** The login saved on this phone, so the app can open without waiting for the network. */
export const storedSession = () => {
  try {
    const project = new URL(supabaseUrl).hostname.split('.')[0];
    const saved = JSON.parse(localStorage.getItem(`sb-${project}-auth-token`) || 'null');
    return saved?.user && saved?.access_token ? saved : null;
  } catch {
    return null;
  }
};
