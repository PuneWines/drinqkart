import "dotenv/config";
import express from "express";
import axios from "axios";
import cors from "cors";
import crypto from "crypto";
import { startDailyRemindersCron, runDailyReminders } from "./cron/dailyReminderJob.js";

const app = express();
app.use(cors({ origin: true, credentials: true }));

const SESSION_COOKIE_NAME = "drinqkart_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

const getSessionSecret = () =>
  process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "drinqkart-dev-secret";

const signSessionToken = (payload) => {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
};

const verifySessionToken = (token) => {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed?.uid || !parsed?.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
};

const parseCookies = (req) => {
  const header = req.headers?.cookie || "";
  const out = {};
  header.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  });
  return out;
};

const buildCookieAttrs = (req, maxAgeSeconds) => {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const attrs = [
    `Path=/`,
    `HttpOnly`,
    `SameSite=Lax`,
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
};

// Issue HttpOnly session cookie after verified login
app.post("/api/auth/session", express.json(), async (req, res) => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const { userId } = req.body || {};
  if (!userId) return res.status(400).json({ error: "userId is required" });
  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ error: "Supabase service key is not configured" });
  }
  try {
    const upstream = await fetch(
      `${supabaseUrl}/rest/v1/users?id=eq.${encodeURIComponent(userId)}&select=id,role,status&limit=1`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    );
    if (!upstream.ok) return res.status(502).json({ error: "Failed to verify user" });
    const rows = await upstream.json();
    const user = rows?.[0];
    if (!user) return res.status(401).json({ error: "User not found" });
    const status = String(user.status || "active").trim().toLowerCase();
    if (status === "inactive" || status === "disabled") {
      return res.status(403).json({ error: "Account is inactive" });
    }
    const token = signSessionToken({
      uid: user.id,
      role: user.role || "user",
      exp: Date.now() + SESSION_TTL_SECONDS * 1000,
    });
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${buildCookieAttrs(req, SESSION_TTL_SECONDS)}`
    );
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Validate HttpOnly session cookie and return sanitized user profile
app.get("/api/auth/me", async (req, res) => {
  const cookies = parseCookies(req);
  const session = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  if (!session) return res.status(401).json({ authenticated: false });

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ error: "Supabase service key is not configured" });
  }
  try {
    const upstream = await fetch(
      `${supabaseUrl}/rest/v1/users?id=eq.${encodeURIComponent(session.uid)}&select=*&limit=1`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    );
    if (!upstream.ok) return res.status(502).json({ authenticated: false });
    const rows = await upstream.json();
    const user = rows?.[0];
    if (!user) return res.status(401).json({ authenticated: false });
    const status = String(user.status || "active").trim().toLowerCase();
    if (status === "inactive" || status === "disabled") {
      return res.status(401).json({ authenticated: false });
    }
    const { password: _pwd, ...safeUser } = user;
    return res.json({ authenticated: true, user: safeUser });
  } catch (err) {
    return res.status(500).json({ authenticated: false, error: err.message });
  }
});

// Clear HttpOnly session cookie on logout
app.post("/api/auth/logout", (req, res) => {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=; ${buildCookieAttrs(req, 0)}`
  );
  return res.json({ ok: true });
});

const PRELOGIN_USERS_SAFE_COLS = new Set([
  "id",
  "user_name",
  "email_id",
  "number",
  "status",
  "role",
  "employee_id",
]);

const PORTAL_PUBLIC_READ_TABLES = new Set([
  "/rest/v1/purchase_vendors",
  "/rest/v1/purchase_transporters",
  "/rest/v1/purchase_receivers",
  "/rest/v1/shop",
  "/rest/v1/purchase_company_settings",
]);

const isAllowedPreLoginSupabaseRequest = (req, subPath) => {
  if (req.method === "OPTIONS") return true;
  const qIdx = subPath.indexOf("?");
  const pathOnly = qIdx === -1 ? subPath : subPath.slice(0, qIdx);
  const queryStr = qIdx === -1 ? "" : subPath.slice(qIdx + 1);
  const params = new URLSearchParams(queryStr);

  if (req.method === "POST" && (pathOnly === "/rest/v1/rpc/secure_login" || pathOnly === "/functions/v1/auth-login")) {
    return true;
  }

  if (req.method === "GET" && pathOnly === "/rest/v1/users") {
    const selectParam = params.get("select") || "";
    const cols = selectParam.split(",").map((c) => c.trim()).filter(Boolean);
    const hasFilter = params.has("or") || params.has("user_name") || params.has("email_id") || params.has("employee_id");
    if (cols.length > 0 && hasFilter && cols.every((c) => PRELOGIN_USERS_SAFE_COLS.has(c))) {
      return true;
    }
  }

  // Public vendor / transporter / receiver actor tables & shop lookup
  if (req.method === "GET" && PORTAL_PUBLIC_READ_TABLES.has(pathOnly)) {
    return true;
  }
  if (
    req.method === "PATCH" &&
    (pathOnly === "/rest/v1/purchase_vendors" ||
      pathOnly === "/rest/v1/purchase_transporters" ||
      pathOnly === "/rest/v1/purchase_receivers") &&
    params.has("id")
  ) {
    return true;
  }

  // Scoped PO & line-item reads/confirmation updates for vendor/transporter/receiver portals
  if (req.method === "GET" && pathOnly === "/rest/v1/purchase_purchase_orders") {
    if (
      params.has("id") ||
      params.has("po_number") ||
      params.has("vendor_name") ||
      params.has("transporter_name") ||
      params.has("transporter_number") ||
      params.has("receiver_name") ||
      params.has("receiver_number") ||
      params.has("or")
    ) {
      return true;
    }
  }
  if (req.method === "PATCH" && pathOnly === "/rest/v1/purchase_purchase_orders" && params.has("id")) {
    return true;
  }

  if (
    req.method === "GET" &&
    (pathOnly === "/rest/v1/purchase_approved_indent_items" || pathOnly === "/rest/v1/purchase_indent_items") &&
    (params.has("po_id") || params.has("unique_indent_id") || params.has("indent_id") || params.has("or"))
  ) {
    return true;
  }
  if (
    req.method === "GET" &&
    pathOnly === "/rest/v1/purchase_indents" &&
    (params.has("id") || (params.has("shop_name") && (params.get("select") || "").trim() === "id"))
  ) {
    return true;
  }

  // Portal status sync & superseded cleanup during PO confirmation/rejection
  if (req.method === "PATCH" && pathOnly === "/rest/v1/purchase_dashboard" && params.has("po_id")) {
    return true;
  }
  if (
    req.method === "DELETE" &&
    pathOnly === "/rest/v1/purchase_indent_items" &&
    params.get("already_in_lifecycle") === "eq.true" &&
    params.has("id")
  ) {
    return true;
  }

  // PO PDF upload from VendorPortal & public storage bucket reads (e.g. Maytapi media fetch)
  if (req.method === "POST" && pathOnly.startsWith("/storage/v1/object/purchase_PO/")) {
    return true;
  }
  if (req.method === "GET" && pathOnly.startsWith("/storage/v1/object/public/")) {
    return true;
  }

  return false;
};

// Supabase REST/Functions/Storage proxy using server-side SUPABASE_SERVICE_ROLE_KEY
app.post("/api/auth/set-token", express.json(), (req, res) => {
  const token = req.body?.token;
  if (!token) return res.status(400).json({ error: "token required" });
  const isProd = process.env.NODE_ENV === "production";
  res.setHeader(
    "Set-Cookie",
    `drinqkart_jwt=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${isProd ? "; Secure" : ""}`
  );
  return res.json({ success: true });
});

// Placed before express.json() with express.raw() so multipart/form-data and binary uploads pass through untouched
app.all("/api/supabase/*", express.raw({ type: "*/*", limit: "50mb" }), async (req, res) => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const cookies = parseCookies(req);
  const jwtCookie = cookies.drinqkart_jwt ? decodeURIComponent(cookies.drinqkart_jwt) : null;

  if (!supabaseUrl || (!jwtCookie && !serviceKey)) {
    return res.status(500).json({ error: "SUPABASE_SERVICE_ROLE_KEY is not configured in .env" });
  }

  const subPath = req.originalUrl.replace(/^\/api\/supabase/, "");
  if (!isAllowedPreLoginSupabaseRequest(req, subPath)) {
    const session = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
    if (!session && !jwtCookie) {
      return res.status(401).json({ error: "Unauthorized: valid session cookie required" });
    }
  }
  try {
    const targetUrl = `${supabaseUrl}${subPath}`;
    const forwardHeaders = jwtCookie && anonKey
      ? {
          apikey: anonKey,
          Authorization: `Bearer ${jwtCookie}`,
        }
      : {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        };
    if (req.headers["content-type"]) forwardHeaders["content-type"] = req.headers["content-type"];
    if (req.headers["accept"]) forwardHeaders["accept"] = req.headers["accept"];
    if (req.headers["prefer"]) forwardHeaders["prefer"] = req.headers["prefer"];
    if (req.headers["range"]) forwardHeaders["range"] = req.headers["range"];
    if (req.headers["x-upsert"]) forwardHeaders["x-upsert"] = req.headers["x-upsert"];

    const fetchOpts = {
      method: req.method,
      headers: forwardHeaders,
    };
    if (req.method !== "GET" && req.method !== "HEAD" && req.body !== undefined) {
      if (Buffer.isBuffer(req.body) || typeof req.body === "string") {
        if (req.body.length > 0) fetchOpts.body = req.body;
      } else if (typeof req.body === "object" && Object.keys(req.body).length > 0) {
        fetchOpts.body = JSON.stringify(req.body);
      }
    }

    const upstream = await fetch(targetUrl, fetchOpts);
    res.status(upstream.status);
    const ct = upstream.headers.get("content-type");
    const cr = upstream.headers.get("content-range");
    if (ct) res.setHeader("content-type", ct);
    if (cr) res.setHeader("content-range", cr);

    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.send(buf);
  } catch (err) {
    return res.status(502).json({ error: err.message });
  }
});

app.use(express.json());

app.get("/proxy", async (req, res) => {
  try {
    const response = await axios.get("https://script.google.com/a/macros/botivate.in/s/AKfycbxjYYdBHyeK1n65Er6c76ymzKvBvZr8ixit2_OUTRA/dev");
    res.json(response.data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/test-reminders", async (req, res) => {
  try {
    await runDailyReminders();
    res.json({ success: true, message: "Daily reminders executed successfully." });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Start background cron jobs & local listener only outside Vercel serverless
if (!process.env.VERCEL) {
  startDailyRemindersCron();
  app.listen(5000, () => console.log("Server running on port 5000"));
}

export default app;
