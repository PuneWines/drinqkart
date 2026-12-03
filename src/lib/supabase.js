import { createClient } from '@supabase/supabase-js'

const proxyBaseUrl =
  typeof window !== 'undefined'
    ? `${window.location.origin}/api/supabase`
    : (import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL);

export const supabase = createClient(proxyBaseUrl, 'authenticated-proxy', {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

// Prevent WebSocket retry hangs against HTTP proxy
if (supabase.realtime) {
  supabase.realtime.connect = () => {};
}

export default supabase;
