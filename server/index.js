import "dotenv/config";
import express from "express";
import axios from "axios";
import cors from "cors";
import { startDailyRemindersCron, runDailyReminders } from "./cron/dailyReminderJob.js";

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

// Supabase REST/Functions proxy using server-side SUPABASE_SERVICE_ROLE_KEY
app.all("/api/supabase/*", async (req, res) => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ error: "SUPABASE_SERVICE_ROLE_KEY is not configured in .env" });
  }

  const subPath = req.originalUrl.replace(/^\/api\/supabase/, "");
  try {
    const targetUrl = `${supabaseUrl}${subPath}`;
    const forwardHeaders = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    };
    if (req.headers["content-type"]) forwardHeaders["content-type"] = req.headers["content-type"];
    if (req.headers["accept"]) forwardHeaders["accept"] = req.headers["accept"];
    if (req.headers["prefer"]) forwardHeaders["prefer"] = req.headers["prefer"];
    if (req.headers["range"]) forwardHeaders["range"] = req.headers["range"];

    const fetchOpts = {
      method: req.method,
      headers: forwardHeaders,
    };
    if (req.method !== "GET" && req.method !== "HEAD" && req.body !== undefined) {
      fetchOpts.body = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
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
