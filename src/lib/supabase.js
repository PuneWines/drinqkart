import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

const proxyBaseUrl =
  typeof window !== 'undefined'
    ? `${window.location.origin}/api/supabase`
    : supabaseUrl;

const proxyClient = createClient(proxyBaseUrl, 'authenticated-proxy', {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

if (proxyClient.realtime) {
  proxyClient.realtime.connect = () => {};
}

export const supabase = new Proxy(proxyClient, {
  get(target, prop) {
    if (typeof window !== 'undefined' && supabaseUrl && supabaseAnonKey) {
      const token = localStorage.getItem('drinqkart_auth_token');
      if (token) {
        const directClient = createClient(supabaseUrl, supabaseAnonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { Authorization: `Bearer ${token}` } },
        });
        const val = directClient[prop];
        return typeof val === 'function' ? val.bind(directClient) : val;
      }
    }
    const val = target[prop];
    return typeof val === 'function' ? val.bind(target) : val;
  },
});

export default supabase;
