import { createClient } from "@supabase/supabase-js";
import { supabase } from "../../../lib/supabase";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

const tokenKey = (portalType) => `purchase_token_${portalType}`;

export function getStoredPurchaseToken(portalType) {
  try {
    return sessionStorage.getItem(tokenKey(portalType)) || null;
  } catch {
    return null;
  }
}

export function clearPurchaseToken(portalType) {
  try {
    sessionStorage.removeItem(tokenKey(portalType));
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
    sessionStorage.setItem(tokenKey(portalType), data.purchase_token);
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
