import { createClient } from "@supabase/supabase-js";
import { supabase } from "../../../lib/supabase";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

const tokenKey = (portalType) => `purchase_token_${portalType}`;

export function getStoredPurchaseToken(portalType) {
  try {
    const token = localStorage.getItem(tokenKey(portalType)) || null;
    if (!token) return null;
    const parts = token.split(".");
    if (parts.length === 3) {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (payload?.exp && payload.exp * 1000 < Date.now()) {
        localStorage.removeItem(tokenKey(portalType));
        return null;
      }
    }
    return token;
  } catch {
    return null;
  }
}

export function clearPurchaseToken(portalType) {
  try {
    localStorage.removeItem(tokenKey(portalType));
  } catch {
    // ignore storage errors
  }
}

/**
 * Authenticates a vendor, receiver, or transporter by phone number via the
 * `purchase-portal-login` Edge Function and stores the scoped `purchase_token`.
 */
export async function loginPurchasePortal({ phone, portalType }) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/purchase-portal-login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({ phone, portal_type: portalType }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.purchase_token) {
    throw new Error(data?.error || `Portal login failed (${res.status})`);
  }

  try {
    localStorage.setItem(tokenKey(portalType), data.purchase_token);
  } catch {
    // ignore storage errors
  }

  return data;
}

/**
 * Returns a Supabase client authenticated with the scoped `purchase_token`
 * so Postgres RLS policies are enforced directly.
 */
export function getPortalSupabaseClient(portalType) {
  const token = getStoredPurchaseToken(portalType);
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return supabase;
  }

  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(token
      ? {
          global: {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        }
      : {}),
  });
}
