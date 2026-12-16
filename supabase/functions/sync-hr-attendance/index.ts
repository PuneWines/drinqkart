import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const BIOMETRIC_API_KEY = "211616032630";
const DEVICE_LOG_API_BASE = "http://103.195.203.77:15167/api/v2/WebAPI/GetDeviceLogs";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface BiometricDevice {
  id: number;
  name: string;
  serial: string;
  apiName: string;
}

interface RawLog {
  EmployeeCode: string;
  LogDate: string;
  SerialNumber: string;
}

function formatTimeHHMM(logDateStr: string): string {
  const timePart = logDateStr.split(" ")[1] || "";
  return timePart.substring(0, 5); // HH:MM
}

function getTodayIST(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

async function fetchRawLogsForDevice(
  device: BiometricDevice,
  fromDate: string,
  toDate: string
): Promise<{ device: BiometricDevice; logs: RawLog[]; error?: string }> {
  const url =
    `${DEVICE_LOG_API_BASE}?APIKey=${BIOMETRIC_API_KEY}` +
    `&SerialNumber=${encodeURIComponent(device.serial)}` +
    `&FromDate=${fromDate}&ToDate=${toDate}`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      return { device, logs: [], error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    const logs: RawLog[] = Array.isArray(json) ? json : json?.data || [];
    return { device, logs };
  } catch (err) {
    return { device, logs: [], error: (err as Error).message };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    let fromDate: string | undefined;
    let toDate: string | undefined;
    let deviceFilter = "ALL";
    let force = false;

    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      fromDate = body.fromDate;
      toDate = body.toDate;
      deviceFilter = body.device ?? "ALL";
      force = Boolean(body.force);
    } else {
      const url = new URL(req.url);
      fromDate = url.searchParams.get("fromDate") ?? undefined;
      toDate = url.searchParams.get("toDate") ?? undefined;
      deviceFilter = url.searchParams.get("device") ?? "ALL";
      force = url.searchParams.get("force") === "true";
    }

    const todayIST = getTodayIST();
    fromDate = fromDate ?? todayIST;
    toDate = toDate ?? todayIST;

    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // 1-minute cooldown for today's auto-sync (unless force=true)
    if (!force && fromDate === todayIST && toDate === todayIST) {
      const { data: latestRow } = await supabaseClient
        .from("hr_attendance")
        .select("updated_at")
        .eq("attendance_date", todayIST)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestRow?.updated_at) {
        const diffMs = Date.now() - new Date(latestRow.updated_at).getTime();
        if (diffMs < 60_000) {
          return new Response(
            JSON.stringify({
              success: true,
              skipped: true,
              fromDate,
              toDate,
              message: "Already synced within the last 60 seconds.",
            }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }
    }

    // 1. Fetch employees and shops with biometric devices
    const [employeesRes, shopsRes] = await Promise.all([
      supabaseClient
        .from("hr_management_employees")
        .select("id, employee_id, joining_company_name, joining_place, HR_SYSTEM_employee_data"),
      supabaseClient
        .from("shop")
        .select("id, shop_name, device_serial, api_name")
        .not("device_serial", "is", null)
        .neq("device_serial", ""),
    ]);

    const configuredDevices: BiometricDevice[] = (shopsRes.data || []).map((s: any) => ({
      id: s.id,
      name: (s.shop_name || "").toString().trim(),
      serial: (s.device_serial || "").toString().trim(),
      apiName: (s.api_name || s.shop_name || "").toString().trim(),
    }));

    const storeByName = new Map<string, number>();
    const storeBySerial = new Map<string, number>();
    for (const d of configuredDevices) {
      storeByName.set(d.name.toUpperCase(), d.id);
      storeBySerial.set(d.serial.toUpperCase(), d.id);
    }

    const empStoreMap = new Map<string, number>();
    for (const emp of employeesRes.data || []) {
      const meta = emp.HR_SYSTEM_employee_data || {};
      const empCode = (emp.employee_id || meta.employee_id || emp.id || "").toString().trim();
      const storeName = (emp.joining_company_name || emp.joining_place || meta.joining_place || meta.store || "")
        .toString()
        .trim()
        .toUpperCase();
      if (empCode && storeByName.has(storeName)) {
        empStoreMap.set(empCode, storeByName.get(storeName)!);
      }
    }

    // 2. Filter devices if requested
    const cleanFilter = deviceFilter.trim().toUpperCase();
    const devicesToQuery =
      cleanFilter === "ALL"
        ? configuredDevices
        : configuredDevices.filter(
            (d) =>
              d.name.toUpperCase() === cleanFilter ||
              d.serial.toUpperCase() === cleanFilter ||
              d.apiName.toUpperCase() === cleanFilter
          );

    // 3. Fetch raw biometric logs
    const results = await Promise.all(
      devicesToQuery.map((d) => fetchRawLogsForDevice(d, fromDate!, toDate!))
    );

    const rawLogs = results.flatMap((r) => r.logs);
    const deviceErrors = results
      .filter((r) => r.error)
      .map((r) => ({ shop: r.device.name, serial: r.device.serial, error: r.error }));

    // 4. Group logs by (employee_id, attendance_date)
    const grouped = new Map<string, { employee_id: string; date: string; logs: string[]; serial: string }>();

    for (const log of rawLogs) {
      if (!log.LogDate || !log.EmployeeCode) continue;
      const dateStr = log.LogDate.split(" ")[0];
      if (dateStr < fromDate || dateStr > toDate) continue;

      const empId = log.EmployeeCode.toString().trim();
      const key = `${empId}__${dateStr}`;
      if (!grouped.has(key)) {
        grouped.set(key, { employee_id: empId, date: dateStr, logs: [], serial: log.SerialNumber || "" });
      }
      grouped.get(key)!.logs.push(log.LogDate);
    }

    if (grouped.size === 0) {
      return new Response(
        JSON.stringify({
          success: true,
          fromDate,
          toDate,
          inserted: 0,
          message: "No biometric logs found in this date range.",
          deviceErrors: deviceErrors.length > 0 ? deviceErrors : undefined,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 5. Fetch existing hr_attendance rows to preserve manual_punches.manual
    const dates = [...new Set([...grouped.values()].map((g) => g.date))];
    const { data: existingRows } = await supabaseClient
      .from("hr_attendance")
      .select("employee_id, attendance_date, manual_punches, status")
      .in("attendance_date", dates);

    const existingMap = new Map<string, any>();
    for (const row of existingRows || []) {
      existingMap.set(`${row.employee_id}__${row.attendance_date}`, row);
    }

    // 6. Build upsert payload (DB trigger handles late_minute, working_hour, standard_lunch)
    const rowsToUpsert = [...grouped.values()].map((item) => {
      const sortedLogs = [...new Set(item.logs)].sort();
      const apiPunches: Record<string, string> = {};
      const punchTimes: string[] = [];

      sortedLogs.forEach((logStr, idx) => {
        const hhmm = formatTimeHHMM(logStr);
        if (hhmm) {
          punchTimes.push(hhmm);
          if (idx < 5) {
            apiPunches[(idx + 1).toString()] = hhmm;
          }
        }
      });

      const existing = existingMap.get(`${item.employee_id}__${item.date}`);
      const manualSection = existing?.manual_punches?.manual;

      const manualPunches: Record<string, any> = {};
      if (manualSection && Object.keys(manualSection).length > 0) {
        manualPunches.manual = manualSection;
      }
      if (Object.keys(apiPunches).length > 0) {
        manualPunches.api = apiPunches;
      }

      const storeId =
        storeBySerial.get(item.serial.toUpperCase()) ?? empStoreMap.get(item.employee_id) ?? null;

      return {
        employee_id: item.employee_id,
        store_id: storeId,
        attendance_date: item.date,
        punch_log: punchTimes.join(" -> "),
        manual_punches: manualPunches,
        status: existing?.status && existing.status !== "Absent" ? existing.status : punchTimes.length > 0 ? "Present" : "Absent",
      };
    });

    const { data: upserted, error: upsertError } = await supabaseClient
      .from("hr_attendance")
      .upsert(rowsToUpsert, { onConflict: "employee_id,attendance_date" })
      .select();

    if (upsertError) throw upsertError;

    return new Response(
      JSON.stringify({
        success: true,
        fromDate,
        toDate,
        devicesQueried: devicesToQuery.length,
        rawLogs: rawLogs.length,
        upserted: upserted?.length ?? 0,
        deviceErrors: deviceErrors.length > 0 ? deviceErrors : undefined,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ success: false, error: (err as Error).message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
