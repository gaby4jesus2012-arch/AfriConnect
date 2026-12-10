/// <reference types="vite/client" />
// Supabase client for React (Vite environment)
// -------------------------------------------------
// Vite exposes env variables prefixed with VITE_.
// Ensure you have a .env file with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
// Example:
//   VITE_SUPABASE_URL=https://<project>.supabase.co
//   VITE_SUPABASE_ANON_KEY=your-anon-key
// -------------------------------------------------
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const hasValidConfig =
  supabaseUrl.startsWith('https://') &&
  !supabaseUrl.includes('YOUR_PROJECT_ID') &&
  supabaseAnonKey.length > 20 &&
  !supabaseAnonKey.includes('YOUR_ANON_KEY');

export const googleOAuthConfigured = hasValidConfig;
export const supabase = hasValidConfig ? createClient(supabaseUrl, supabaseAnonKey) : null;
