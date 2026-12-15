import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

interface QueueRecord {
  id: string;
  employee_id: string;
  employee_name: string | null;
  attendance_date: string;
  punch_type: "PRESENT" | "LUNCH_START" | "LUNCH_OVER" | "DAY_OFF";
  punch_time: string | null;
  is_late: boolean;
  late_minute: number;
  working_hour: string | null;
  status: string;
  attempts: number;
}

/**
 * Extracts IST hour (0-23) from punch_time. Returns null if unparseable.
 */
function getPunchHourIST(punchTime: string | null): number | null {
  const str = String(punchTime || "").trim();
  if (!str || str === "-") return null;

  if (str.includes("T") || /^\d{4}-\d{2}-\d{2}/.test(str)) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) {
      const istStr = d.toLocaleString("en-US", {
        timeZone: "Asia/Kolkata",
        hour12: false,
        hour: "2-digit",
      });
      const hr = parseInt(istStr, 10);
      if (!Number.isNaN(hr)) return hr === 24 ? 0 : hr;
    }
  }

  const match = str.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (match) {
    let hr = parseInt(match[1], 10);
    const ampm = match[3] ? match[3].toUpperCase() : null;
    if (ampm === "PM" && hr < 12) hr += 12;
    if (ampm === "AM" && hr === 12) hr = 0;
    return hr;
  }

  return null;
}

/**
 * Punches between 00:00 and 05:59 IST are not valid punches.
 */
function isValidPunchAfter6AM(punchTime: string | null): boolean {
  const hr = getPunchHourIST(punchTime);
  if (hr === null) return true;
  return hr >= 6;
}

function buildWhatsAppMessage(record: QueueRecord): string {
  const name = record.employee_name || record.employee_id;
  const date = record.attendance_date || "-";
  const time = record.punch_time || "-";
  const label =
    record.punch_type === "PRESENT" || record.punch_type === "LUNCH_OVER"
      ? "IN"
      : "OUT";

  return `Dear ${name}, your attendance for ${date} at ${time} is marked as ${label}. Thank you.`;
}

function normalizePhoneNumber(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const maytapiPhoneId = Deno.env.get("MAYTAPI_PHONE_ID") || "102579";

  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    const body = await req.json();
    // Supports Supabase Database Webhook payload ({ type: 'INSERT', record: {...} }) or direct { record: {...} }
    const record: QueueRecord | undefined = body?.record ?? body;

    if (!record || !record.id || !record.employee_id) {
      return new Response(JSON.stringify({ success: false, error: "Invalid queue payload" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (record.status === "sent") {
      return new Response(JSON.stringify({ success: true, skipped: "Already sent" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Skip punches between 12:00 AM and 5:59 AM IST
    if (!isValidPunchAfter6AM(record.punch_time)) {
      await supabase
        .from("whatsapp_queue")
        .update({
          status: "skipped",
          attempts: (record.attempts || 0) + 1,
          last_error: "Skipped: punch between 12:00 AM and 6:00 AM IST",
          updated_at: new Date().toISOString(),
        })
        .eq("id", record.id);

      return new Response(
        JSON.stringify({ success: true, skipped: "Punch between 12:00 AM and 6:00 AM IST" }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    // Look up employee phone number
    const { data: emp, error: empError } = await supabase
      .from("hr_management_employees")
      .select("employee_id, mobile_no, HR_SYSTEM_employee_data")
      .eq("employee_id", record.employee_id)
      .maybeSingle();

    if (empError) throw empError;

    const meta = (emp?.HR_SYSTEM_employee_data as Record<string, any>) || {};
    const rawPhone =
      emp?.mobile_no ||
      meta.mobile_no ||
      meta.whatsapp_number ||
      meta.mobile_number ||
      meta.phone_number ||
      meta.phone ||
      meta.contact_number ||
      "";

    if (!rawPhone) {
      await supabase
        .from("whatsapp_queue")
        .update({
          status: "failed",
          attempts: (record.attempts || 0) + 1,
          last_error: "Employee phone number not found",
          updated_at: new Date().toISOString(),
        })
        .eq("id", record.id);

      return new Response(JSON.stringify({ success: false, error: "Phone number not found" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    const phone = normalizePhoneNumber(String(rawPhone));
    const message = buildWhatsAppMessage(record);

    const waRes = await fetch(`${supabaseUrl}/functions/v1/whatsapp_send_message`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${supabaseKey}`,
      },
      body: JSON.stringify({
        phone_id: maytapiPhoneId,
        to_number: phone,
        message,
        message_type: "text",
      }),
    });

    const waJson = await waRes.json().catch(() => null);
    if (!waRes.ok || waJson?.success === false) {
      const errMsg = waJson?.error || waJson?.message || JSON.stringify(waJson) || `HTTP ${waRes.status}`;
      await supabase
        .from("whatsapp_queue")
        .update({
          status: "failed",
          attempts: (record.attempts || 0) + 1,
          last_error: `whatsapp_send_message error: ${errMsg}`,
          updated_at: new Date().toISOString(),
        })
        .eq("id", record.id);

      throw new Error(`whatsapp_send_message error: ${errMsg}`);
    }

    await supabase
      .from("whatsapp_queue")
      .update({
        status: "sent",
        attempts: (record.attempts || 0) + 1,
        sent_at: new Date().toISOString(),
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", record.id);

    return new Response(JSON.stringify({ success: true, id: record.id, punch_type: record.punch_type }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    const errMsg = (err as Error).message || "Unknown error";
    console.error("[whatsapp-queue-worker] Error:", errMsg);

    return new Response(JSON.stringify({ success: false, error: errMsg }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
