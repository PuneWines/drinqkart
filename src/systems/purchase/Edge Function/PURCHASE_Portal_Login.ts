import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type PortalType = "vendor" | "receiver" | "transporter";

const PORTAL_TABLES: Record<PortalType, string> = {
  vendor: "purchase_vendors",
  receiver: "purchase_receivers",
  transporter: "purchase_transporters",
};

function normalizeLast10(input: string): string {
  return String(input || "").replace(/\D/g, "").slice(-10);
}

function base64UrlEncode(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signJwtHS256(payload: Record<string, unknown>, secret: string): Promise<string> {
  const header = { alg: "HS256", typ: "JWT" };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signingInput)
  );

  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

function rowMatchesPhone(row: Record<string, unknown>, last10: string): boolean {
  const candidates = [
    row.contact_number,
    row.phone,
    row.mobile,
    row.contact,
  ];
  for (const val of candidates) {
    if (val && normalizeLast10(String(val)) === last10) {
      return true;
    }
  }

  // Check nested district_contacts array if present (used by purchase_vendors)
  if (Array.isArray(row.district_contacts)) {
    for (const c of row.district_contacts) {
      if (c && typeof c === "object") {
        const contactObj = c as Record<string, unknown>;
        const cPhone = contactObj.phone || contactObj.contact || contactObj.contact_number;
        if (cPhone && normalizeLast10(String(cPhone)) === last10) {
          return true;
        }
      }
    }
  }

  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const jwtSecret = Deno.env.get("JWT_SECRET") || Deno.env.get("PORTAL_JWT_SECRET") || Deno.env.get("SUPABASE_JWT_SECRET");

    if (!supabaseUrl || !serviceRoleKey || !jwtSecret) {
      return new Response(
        JSON.stringify({ error: "Server configuration missing (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or SUPABASE_JWT_SECRET)" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body = await req.json();
    const portalType = body?.portal_type as PortalType;
    const last10 = normalizeLast10(body?.phone);

    if (!portalType || !PORTAL_TABLES[portalType]) {
      return new Response(
        JSON.stringify({ error: "Invalid portal_type. Must be 'vendor', 'receiver', or 'transporter'." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (last10.length !== 10) {
      return new Response(
        JSON.stringify({ error: "Please provide a valid 10-digit phone number." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Internal service_role client so RLS stays enabled on the portal tables
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const tableName = PORTAL_TABLES[portalType];
    const { data: rows, error } = await supabaseAdmin
      .from(tableName)
      .select("*");

    if (error) {
      return new Response(
        JSON.stringify({ error: `Database lookup failed: ${error.message}` }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const matched = (rows || []).find((row: Record<string, unknown>) =>
      rowMatchesPhone(row, last10)
    );

    if (!matched) {
      return new Response(
        JSON.stringify({ error: "Unauthorized: phone number not registered for this portal." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const ttlSeconds = 12 * 60 * 60; // 12 hours

    const tokenPayload = {
      role: "authenticated",
      aud: "authenticated",
      sub: String(matched.id),
      scope: "purchase_portal",
      portal_role: portalType,
      entity_id: String(matched.id),
      phone: last10,
      iat: now,
      exp: now + ttlSeconds,
    };

    const purchaseToken = await signJwtHS256(tokenPayload, jwtSecret);

    return new Response(
      JSON.stringify({
        purchase_token: purchaseToken,
        expires_in: ttlSeconds,
        portal_type: portalType,
        entity_id: matched.id,
        user: {
          id: matched.id,
          name: matched.name || matched.vendor_name || matched.transporter_name || matched.receiver_name || null,
          phone: last10,
          portal_role: portalType,
        },
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Unexpected error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
