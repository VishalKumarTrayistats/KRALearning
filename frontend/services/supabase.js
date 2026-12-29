import { createClient } from '@supabase/supabase-js';

const env = (import.meta && import.meta.env) || {};

const supabaseUrl = (env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

/**
 * TECHNOLOGY: `@supabase/supabase-js` Client (Browser Auth & Session Management)
 * USE: Connects the React frontend to Supabase using ONLY the public/publishable anon key
 *      (never the secret/service-role key). Persists and auto-refreshes auth tokens safely
 *      while Row Level Security (RLS) in PostgreSQL protects backend tables.
 */
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

/**
 * Normalizes a Supabase Auth user into a clean workspace user shape.
 */
export function mapSupabaseUser(user) {
  if (!user) return null;
  const meta = user.user_metadata || {};
  const email = user.email || '';
  const displayName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (email ? email.split('@')[0] : 'Workspace User');

  return {
    uid: user.id,
    email,
    displayName,
    photoURL: typeof meta.avatar_url === 'string' ? meta.avatar_url : null,
  };
}
