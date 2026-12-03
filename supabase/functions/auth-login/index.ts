import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signSupabaseJwt(payload: Record<string, unknown>, secret: string): Promise<string> {
  const header = { alg: "HS256", typ: "JWT" };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(signingInput),
  );

  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { identifier, password } = await req.json();
    const trimmed = String(identifier || "").trim();
    if (!trimmed || !password) {
      return new Response(
        JSON.stringify({ success: false, message: "Identifier and password are required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const jwtSecret = Deno.env.get("JWT_SECRET") || Deno.env.get("SUPABASE_JWT_SECRET");

    if (!jwtSecret) {
      return new Response(
        JSON.stringify({ success: false, message: "JWT_SECRET is not configured in Edge Function secrets" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const admin = createClient(supabaseUrl, serviceKey);

    // Search by user_name, email_id, employee_id, or phone (or @gmail.com fallback)
    const candidates = [trimmed];
    if (!trimmed.includes("@") && !/^\d+$/.test(trimmed) && !/^emp[-_ ]?\d+$/i.test(trimmed) && /[a-zA-Z]/.test(trimmed)) {
      candidates.push(`${trimmed}@gmail.com`);
    }

    let matchedUser: Record<string, any> | null = null;
    for (const candidate of candidates) {
      const { data: users, error } = await admin
        .from("users")
        .select("*")
        .or(`user_name.ilike.${candidate},email_id.ilike.${candidate},employee_id.eq.${candidate}`)
        .limit(5);

      if (error) {
        return new Response(
          JSON.stringify({ success: false, message: error.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      if (users && users.length > 0) {
        for (const u of users) {
          const storedPass = String(u.password || "");
          let valid = false;
          if (storedPass.startsWith("$2a$") || storedPass.startsWith("$2b$") || storedPass.startsWith("$2y$")) {
            valid = bcrypt.compareSync(password, storedPass);
          } else {
            valid = storedPass === password;
          }
          if (valid) {
            matchedUser = u;
            break;
          }
        }
      }
      if (matchedUser) break;
    }

    if (!matchedUser) {
      return new Response(
        JSON.stringify({ success: false, message: "Invalid mobile number or password" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (String(matchedUser.status || "").toLowerCase().trim() === "inactive") {
      return new Response(
        JSON.stringify({
          success: false,
          isInactive: true,
          message: "Account Inactive: Your user account is set to inactive. Access denied. Please contact admin.",
        }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const token = await signSupabaseJwt(
      {
        aud: "authenticated",
        role: "authenticated",
        sub: String(matchedUser.id),
        iat: nowSec,
        exp: nowSec + 7 * 24 * 60 * 60, // 7 days
        app_metadata: {
          role: matchedUser.role || "user",
          shop_name: matchedUser.shop_name || null,
          employee_id: matchedUser.employee_id || null,
        },
      },
      jwtSecret,
    );

    const { password: _removed, ...safeUser } = matchedUser;

    return new Response(
      JSON.stringify({ success: true, token, user: safeUser }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
