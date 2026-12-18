import { createClient } from '@supabase/supabase-js'

// Auto-clear any expired Supabase auth tokens from localStorage
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    const now = Date.now();
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        try {
          const parsed = JSON.parse(localStorage.getItem(key) || '{}');
          if (parsed?.expires_at && parsed.expires_at * 1000 < now) {
            localStorage.removeItem(key);
          }
        } catch {
          localStorage.removeItem(key);
        }
      }
    }
  } catch {
    // ignore storage access errors
  }
}

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
  global: {
    fetch: (url, options = {}) => {
      const token =
        typeof window !== 'undefined' && window.localStorage
          ? localStorage.getItem('drinqkart_auth_token')
          : null;
      const headers = new Headers(options.headers || {});
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      return fetch(url, { ...options, headers });
    },
  },
});

if (supabase.realtime) {
  supabase.realtime.connect = () => { };
}

export function handleJwtExpired(error) {
  const msg = (error?.message || '').toLowerCase();
  if (msg.includes('jwt expired') || error?.code === 'PGRST301') {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem('drinqkart_auth_token');
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && ((key.startsWith('sb-') && key.endsWith('-auth-token')) || key.startsWith('purchase_token_'))) {
          localStorage.removeItem(key);
        }
      }
      const p = window.location.pathname;
      if (p.includes('vendor-portal') || p.includes('receiver-portal') || p.includes('transporter-portal')) {
        window.location.reload();
      } else {
        window.location.href = '/login';
      }
    }
    return true;
  }
  return false;
}

export default supabase;
