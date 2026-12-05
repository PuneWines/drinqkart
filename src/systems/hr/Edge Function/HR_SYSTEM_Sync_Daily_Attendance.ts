import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ---------------------------------------------------------------------------
// Constants & Endpoints
// ---------------------------------------------------------------------------
const BIOMETRIC_API_KEY = "211616032630"; // Company-wide enterprise master API key
const DEVICE_LOG_API_BASE = "http://103.195.203.77:15167/api/v2/WebAPI/GetDeviceLogs";

// ---------------------------------------------------------------------------
// Data Models
// ---------------------------------------------------------------------------
interface BiometricDevice {
  name: string;
  serial: string;
  apiName: string;
}

interface DBEmployee {
  id: string;
  name: string;
  designation: string;
  store: string;
  dbId?: string;
}

interface ShiftRosterEntry {
  id: number;
  employee_id: string;
  date: string;
  shift_type: string;
  start_time: string | null;
  end_time: string | null;
  remark: string | null;
}

interface RawLog {
  EmployeeCode: string;
  LogDate: string;
  SerialNumber: string;
  _DeviceName: string;
}

interface DeviceFetchResult {
  device: BiometricDevice;
  logs: RawLog[];
  error?: string;
}

interface AggregatedRecord {
  EmployeeID: string;
  EmployeeName: string;
  Date: string;
  Day: string;
  IsWorkingDay: string;
  InTime: string;
  OutTime: string;
  StandardLunch: string;
  WasteTime: string;
  PunchLog: string;
  PunchLogStatus: string;
  StoreName: string;
  DeviceID: string;
  Designation: string;
  SerialNumber: string;
  AssignedSerial: string;
  Status: string;
  WorkingHour: string;
  Overtime: string;
  LateMinute: number;
  PunchMiss: string;
  PunchMissMsg: string;
  RawLogs: string[];
  ShiftType: string | null;
}

// ---------------------------------------------------------------------------
// Date / Time helpers
// ---------------------------------------------------------------------------

function formatToISTISOString(timeStr: string | null | undefined): string | null {
  if (!timeStr || timeStr === "-") return null;

  let formatted = timeStr.trim().replace(" ", "T");
  if (formatted.includes("+")) formatted = formatted.split("+")[0];
  else if (formatted.endsWith("Z")) formatted = formatted.slice(0, -1);

  const timeParts = formatted.split("T")[1] || "";
  if (timeParts.split(":").length === 2) formatted = formatted + ":00";
  return formatted;
}

function parseISTToDate(dateStr: string | null | undefined): Date | null {
  if (!dateStr || dateStr === "-") return null;
  try {
    let clean = dateStr;
    if (clean.includes("+")) clean = clean.split("+")[0];
    else if (clean.endsWith("Z")) clean = clean.slice(0, -1);

    let formatted = clean.trim().replace(" ", "T");
    const timeParts = formatted.split("T")[1] || "";
    if (timeParts.split(":").length === 2) formatted = formatted + ":00";
    formatted = formatted + "+05:30";

    const d = new Date(formatted);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

function formatTimeIST(dateStr: string | null | undefined): string {
  if (!dateStr || dateStr === "-") return "-";
  try {
    const d = parseISTToDate(dateStr);
    if (!d) return dateStr;
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  } catch {
    return dateStr;
  }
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

function convert12hTo24h(time12h: string): string {
  if (!time12h || time12h === "-") return "";
  try {
    const cleanStr = time12h.trim().replace(/\u202f|\u00a0/g, " ").replace(/\s+/g, " ");
    const parts = cleanStr.split(" ");
    if (parts.length < 2) return "";
    const timeParts = parts[0].split(":");
    let hour = parseInt(timeParts[0], 10);
    const minute = parseInt(timeParts[1], 10);
    const ampm = parts[1].toUpperCase();

    if (ampm === "PM" && hour < 12) hour += 12;
    else if (ampm === "AM" && hour === 12) hour = 0;

    const hh = hour.toString().padStart(2, "0");
    const mm = minute.toString().padStart(2, "0");
    return `${hh}:${mm}`;
  } catch {
    return "";
  }
}

function convert24hTo12h(time24: string): string {
  if (!time24 || time24 === "-") return "";
  try {
    const trimmed = time24.trim();
    if (trimmed.toLowerCase().includes("am") || trimmed.toLowerCase().includes("pm")) {
      return trimmed.replace(/\s+/g, " ");
    }
    const parts = trimmed.split(":");
    if (parts.length < 2) return trimmed;
    let hour = parseInt(parts[0], 10);
    const minute = parseInt(parts[1], 10);
    if (isNaN(hour) || isNaN(minute)) return trimmed;
    const ampm = hour >= 12 ? "PM" : "AM";
    hour = hour % 12;
    if (hour === 0) hour = 12;
    const mm = minute.toString().padStart(2, "0");
    return `${hour}:${mm} ${ampm}`;
  } catch {
    return time24;
  }
}

function calculateHoursMins(diffMs: number): string {
  if (!diffMs || isNaN(diffMs) || diffMs <= 0) return "00:00:00";
  const totalSecs = Math.floor(diffMs / 1000);
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function calculateWorkHours(logs: string[]): string {
  if (!logs || logs.length < 2) return "00:00:00";

  let totalMs = 0;
  for (let i = 0; i + 1 < logs.length; i += 2) {
    const inDate = parseISTToDate(logs[i]);
    const outDate = parseISTToDate(logs[i + 1]);
    if (inDate && outDate && outDate.getTime() > inDate.getTime()) {
      totalMs += outDate.getTime() - inDate.getTime();
    }
  }
  return calculateHoursMins(totalMs);
}

function calculateLateMinutes(inStr: string, shift?: ShiftRosterEntry | null): number {
  if (!inStr || inStr === "-") return 0;
  try {
    const inDate = parseISTToDate(inStr);
    if (!inDate) return 0;

    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "numeric",
      hour12: false,
    }).formatToParts(inDate);

    const hour = parseInt(parts.find((p) => p.type === "hour")!.value, 10);
    const minute = parseInt(parts.find((p) => p.type === "minute")!.value, 10);
    const totalMinutes = hour * 60 + minute;

    let officialStart = 10 * 60; // default 10:00 AM
    let graceThreshold = 10 * 60 + 10; // 10:10 AM

    if (shift?.start_time) {
      const [shiftH, shiftM] = shift.start_time.split(":").map(Number);
      officialStart = shiftH * 60 + (shiftM || 0);
      graceThreshold = officialStart + 10;
    }

    return totalMinutes >= graceThreshold ? totalMinutes - officialStart : 0;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Single Punch Classification (Day shifts, Evening shifts, Overnight shifts)
// ---------------------------------------------------------------------------
function classifySinglePunch(
  punchTime: string,
  shift?: ShiftRosterEntry | null
): { inTime: string; outTime: string; punchMissMsg: string } {
  const timePart = punchTime.split(" ")[1] || "";
  const hour = parseInt(timePart.split(":")[0], 10) || 0;
  const minute = parseInt(timePart.split(":")[1], 10) || 0;
  const punchMinutes = hour * 60 + minute;

  if (shift?.start_time && shift?.end_time) {
    const [startH, startM] = shift.start_time.split(":").map(Number);
    let [endH, endM] = shift.end_time.split(":").map(Number);

    const isOvernight = endH <= startH;
    if (isOvernight) {
      endH += 24;
    }

    const startMinutes = startH * 60 + (startM || 0);
    const endMinutes = endH * 60 + (endM || 0);
    const midMinutes = Math.floor((startMinutes + endMinutes) / 2);

    let effectivePunchMinutes = punchMinutes;
    if (isOvernight && punchMinutes < startMinutes - 180) {
      // Punched early morning on next calendar day for overnight shift (e.g. 04:00 AM)
      effectivePunchMinutes += 24 * 60;
    }

    if (effectivePunchMinutes >= midMinutes) {
      return {
        inTime: "-",
        outTime: punchTime,
        punchMissMsg: "Morning Punch Miss",
      };
    } else {
      return {
        inTime: punchTime,
        outTime: "-",
        punchMissMsg: "Evening Punch Miss",
      };
    }
  }

  // Default day shift (10:00 AM - 08:00 PM, midpoint 15:00 = 3:00 PM)
  if (hour >= 15) {
    return {
      inTime: "-",
      outTime: punchTime,
      punchMissMsg: "Morning Punch Miss",
    };
  } else {
    return {
      inTime: punchTime,
      outTime: "-",
      punchMissMsg: "Evening Punch Miss",
    };
  }
}

// ---------------------------------------------------------------------------
// Employee and Shift Lookups (Handles trim and leading zeros)
// ---------------------------------------------------------------------------
function findEmployee(employees: DBEmployee[], code: string): DBEmployee | undefined {
  const cleanCode = (code || "").toString().trim().toLowerCase();
  const numericCode = cleanCode.replace(/^0+/, "");

  return employees.find((e) => {
    const eId = (e.id || "").toString().trim().toLowerCase();
    const eNumeric = eId.replace(/^0+/, "");
    const eName = (e.name || "").toString().trim().toLowerCase();
    const eDbId = (e.dbId || "").toString().trim().toLowerCase();

    return (
      eId === cleanCode ||
      (numericCode && eNumeric === numericCode) ||
      (eDbId && eDbId === cleanCode) ||
      (eName && eName === cleanCode)
    );
  });
}

function findShift(
  rosterList: ShiftRosterEntry[],
  employeeId: string,
  displayCode: string,
  date: string
): ShiftRosterEntry | null {
  const cleanId = (employeeId || "").toString().trim().toLowerCase();
  const cleanDisplay = (displayCode || "").toString().trim().toLowerCase();
  const numId = cleanId.replace(/^0+/, "");
  const numDisplay = cleanDisplay.replace(/^0+/, "");

  return (
    rosterList.find((s) => {
      if (s.date !== date) return false;
      const sId = (s.employee_id || "").toString().trim().toLowerCase();
      const sNum = sId.replace(/^0+/, "");
      return (
        sId === cleanId ||
        sId === cleanDisplay ||
        (numId && sNum === numId) ||
        (numDisplay && sNum === numDisplay)
      );
    }) ?? null
  );
}

// ---------------------------------------------------------------------------
// Raw device log fetching with robust error handling for invalid serial/key
// ---------------------------------------------------------------------------
async function fetchRawLogsForDevice(
  device: BiometricDevice,
  fromDate: string,
  toDate: string
): Promise<DeviceFetchResult> {
  const devName = (device.apiName || device.name).trim();
  const serial = (device.serial || "").trim();
  const url =
    `${DEVICE_LOG_API_BASE}` +
    `?APIKey=${BIOMETRIC_API_KEY}` +
    `&SerialNumber=${serial}` +
    `&DeviceName=${devName}` +
    `&FromDate=${fromDate}` +
    `&ToDate=${toDate}`;

  try {
    const res = await fetch(url);
    if (!res.ok) {
      const msg = `HTTP error ${res.status}`;
      console.error(`[sync-attendance] Device ${device.name} (${device.serial}): ${msg}`);
      return { device, logs: [], error: msg };
    }

    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }

    // Handles error messages from server (e.g. { status: false, message: 'Serial Number does not exist.' })
    if (!Array.isArray(data)) {
      const errorMsg =
        typeof data === "object" && data?.message
          ? data.message
          : typeof data === "string" && data.trim()
          ? data.trim()
          : "Invalid data format from biometric server";
      console.warn(`[sync-attendance] ⚠️ Shop "${device.name}" (${device.serial}): ${errorMsg}`);
      return { device, logs: [], error: errorMsg };
    }

    const logs: RawLog[] = data.map((l: any) => ({
      EmployeeCode: (l.EmployeeCode || "").toString().trim(),
      LogDate: (l.LogDate || "").toString().trim(),
      SerialNumber: (l.SerialNumber || device.serial).toString().trim(),
      _DeviceName: device.name,
    }));

    return { device, logs };
  } catch (err: any) {
    console.error(`[sync-attendance] Fetch exception for ${device.name}:`, err.message || err);
    return { device, logs: [], error: err.message || "Network exception" };
  }
}

// ---------------------------------------------------------------------------
// Aggregation logic (matches Supabase employee records directly)
// ---------------------------------------------------------------------------
function aggregateLogs(
  filteredLogs: RawLog[],
  employees: DBEmployee[],
  rosterList: ShiftRosterEntry[],
  fromDate: string,
  toDate: string,
  configuredDevices: BiometricDevice[]
): AggregatedRecord[] {
  filteredLogs.sort((a, b) => new Date(a.LogDate).getTime() - new Date(b.LogDate).getTime());

  const grouped: Record<
    string,
    { EmployeeCode: string; Date: string; SerialNumber: string; SourceDeviceName: string; logs: string[] }
  > = {};

  for (const log of filteredLogs) {
    if (!log.EmployeeCode || !log.LogDate) continue;
    const dateStr = log.LogDate.split(" ")[0];
    const key = `${log.EmployeeCode}_${dateStr}`;

    if (!grouped[key]) {
      grouped[key] = {
        EmployeeCode: log.EmployeeCode.toString().trim(),
        Date: dateStr,
        SerialNumber: log.SerialNumber,
        SourceDeviceName: log._DeviceName,
        logs: [],
      };
    }
    grouped[key].logs.push(log.LogDate);
  }

  // Inject absent records for rostered employees who didn't punch
  const start = new Date(fromDate + "T00:00:00+05:30");
  const end = new Date(toDate + "T00:00:00+05:30");
  const datesInRange: string[] = [];
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    datesInRange.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    );
  }

  datesInRange.forEach((dateStr) => {
    const shiftsForDate = rosterList.filter((r) => r.date === dateStr);
    shiftsForDate.forEach((shift) => {
      const empId = shift.employee_id.toString().trim();
      const key = `${empId}_${dateStr}`;
      if (!grouped[key]) {
        const empMeta = findEmployee(employees, empId);
        if (!empMeta) return; // Skip if employee profile not found in HR system
        const homeDevice = configuredDevices.find(
          (d) => d.name.toLowerCase() === (empMeta?.store || "").toLowerCase()
        );
        grouped[key] = {
          EmployeeCode: empId,
          Date: dateStr,
          SerialNumber: homeDevice ? homeDevice.serial : "-",
          SourceDeviceName: homeDevice ? homeDevice.name : (empMeta?.store || "-"),
          logs: [],
        };
      }
    });
  });

  return Object.values(grouped).map((group): AggregatedRecord | null => {
    const logs = group.logs;
    const code = group.EmployeeCode.toString().trim();
    const serial = group.SerialNumber ? group.SerialNumber.toString().trim() : "";

    // Match employee against Supabase hr_management_employees
    const empMeta = findEmployee(employees, code);

    // If employee is not registered in HR FMS, skip this attendance record
    if (!empMeta) {
      return null;
    }

    const displayName = empMeta.name || "Employee";
    const displayCode = empMeta.id || code;
    const designation = empMeta.designation || "-";

    // Matches punch machine against dynamic shop devices
    const matchedPunchDevice = configuredDevices.find(
      (d) => d.serial && d.serial.toString().trim().toLowerCase() === serial.toLowerCase()
    );
    const displayStore = matchedPunchDevice
      ? matchedPunchDevice.name
      : (empMeta.store && empMeta.store !== "-"
          ? empMeta.store
          : (group.SourceDeviceName && group.SourceDeviceName !== "ALL DEVICES"
              ? group.SourceDeviceName
              : "-"));

    const displayAssignedSerial = serial || (matchedPunchDevice ? matchedPunchDevice.serial : "-");

    // Find shift for this employee on this date
    const shift = findShift(rosterList, code, displayCode, group.Date);

    let inTime = "-";
    let outTime = "-";
    let punchMiss = "No";
    let punchMissMsg = "";

    if (logs.length === 1) {
      punchMiss = "Yes";
      const classified = classifySinglePunch(logs[0], shift);
      inTime = classified.inTime;
      outTime = classified.outTime;
      punchMissMsg = classified.punchMissMsg;
    } else if (logs.length > 1) {
      inTime = logs[0];
      outTime = logs[logs.length - 1];
    }

    const lateMins = calculateLateMinutes(inTime, shift);
    const workHrs =
      punchMiss === "Yes" || logs.length === 0 ? "00:00:00" : calculateWorkHours(logs);

    let actualLunchMs = 0;
    if (logs.length > 2) {
      for (let i = 1; i < logs.length - 1; i += 2) {
        const lOut = parseISTToDate(logs[i]);
        const lIn = parseISTToDate(logs[i + 1]);
        if (lOut && lIn) actualLunchMs += Math.max(0, lIn.getTime() - lOut.getTime());
      }
    }

    const standardLunchMs = 2.5 * 3600 * 1000;
    const wasteTimeMs = Math.max(0, actualLunchMs - standardLunchMs);
    const displayLunchMs = Math.min(actualLunchMs, standardLunchMs);

    const dateObj = parseISTToDate(group.Date + "T00:00:00");
    const dayName = dateObj
      ? new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "Asia/Kolkata" }).format(dateObj)
      : "";

    let status = "Absent";
    if (logs.length > 0) {
      status = lateMins > 0 ? "Late" : "Present";
    }

    const punchLogStr = logs.map((l) => formatTimeIST(l)).join(" | ");

    let punchLogStatus = "Bahar";
    if (logs.length > 0) {
      if (logs.length % 2 === 1) {
        punchLogStatus = outTime !== "-" ? "Bahar" : "Andar";
      } else {
        punchLogStatus = "Bahar";
      }
    }

    return {
      EmployeeID: displayCode,
      EmployeeName: displayName,
      Date: group.Date,
      Day: dayName,
      IsWorkingDay: "Yes",
      InTime: inTime,
      OutTime: outTime,
      StandardLunch: calculateHoursMins(displayLunchMs),
      WasteTime: calculateHoursMins(wasteTimeMs),
      PunchLog: punchLogStr,
      PunchLogStatus: punchLogStatus,
      StoreName: displayStore,
      DeviceID: "-",
      Designation: designation,
      SerialNumber: serial,
      AssignedSerial: displayAssignedSerial,
      Status: status,
      WorkingHour: workHrs,
      Overtime: "0h 0m",
      LateMinute: lateMins,
      PunchMiss: punchMiss,
      PunchMissMsg: punchMissMsg,
      RawLogs: logs,
      ShiftType: shift?.shift_type ?? null,
    };
  }).filter((record): record is AggregatedRecord => record !== null);
}

// ---------------------------------------------------------------------------
// Supabase upsert (preserves manual overrides)
// ---------------------------------------------------------------------------
async function saveAttendanceToDB(
  supabase: ReturnType<typeof createClient>,
  aggregatedData: AggregatedRecord[],
  rosterList: ShiftRosterEntry[]
): Promise<unknown[]> {
  if (!aggregatedData.length) return [];

  const dates = [...new Set(aggregatedData.map((item) => item.Date))];
  let existingLogs: any[] = [];
  if (dates.length > 0) {
    const { data } = await supabase
      .from("hr_management_attendance_logs")
      .select("*")
      .in("attendance_date", dates);
    existingLogs = data || [];
  }

  const rows = aggregatedData.map((item) => {
    const existing = existingLogs.find(
      (r) => r.employee_id === item.EmployeeID && r.attendance_date === item.Date
    );

    const apiPunches: Record<string, string> = {};
    item.RawLogs.forEach((logStr, idx) => {
      if (idx < 5) {
        try {
          const formatted = formatTimeIST(logStr);
          apiPunches[(idx + 1).toString()] =
            formatted !== "-" ? formatted : logStr.split(" ")[1]?.substring(0, 5) ?? "";
        } catch { /* ignore */ }
      }
    });

    let manualSection: Record<string, any> = {};
    if (existing?.manual_punches) {
      const existingMP = existing.manual_punches;
      if (existingMP.manual && typeof existingMP.manual === "object") {
        manualSection = { ...existingMP.manual };
      } else {
        const isOldManual =
          existingMP.is_manual === true ||
          existingMP.manual_override === true ||
          existingMP.absent === true;
        if (isOldManual) {
          ["1", "2", "3", "4", "5"].forEach((k) => {
            if (existingMP[k]) manualSection[k] = existingMP[k];
          });
          if (existingMP.absent) manualSection.absent = true;
          if (existingMP.is_manual) manualSection.is_manual = existingMP.is_manual;
          if (existingMP.manual_override) manualSection.manual_override = existingMP.manual_override;
        }
      }
    }

    const isManualOverride =
      manualSection.is_manual === true || manualSection.manual_override === true;

    const apiTimes24 = item.RawLogs.map((logStr) => logStr.split(" ")[1]?.substring(0, 5)).filter(Boolean);

    const manualTimes24: string[] = [];
    ["1", "2", "3", "4", "5"].forEach((key) => {
      const val = manualSection[key];
      if (val && val !== "") {
        const t24 = convert12hTo24h(val);
        if (t24) manualTimes24.push(t24);
      }
    });

    const combinedTimes24 = [...new Set([...apiTimes24, ...manualTimes24])];
    combinedTimes24.sort();

    const combinedLogDates = combinedTimes24.map((t) => `${item.Date} ${t}:00`);

    const shift = findShift(rosterList, item.EmployeeID, item.EmployeeID, item.Date);

    let inTime = "-";
    let outTime = "-";
    let punchMiss = "No";
    let punchMissMsg = "";

    if (combinedLogDates.length === 1) {
      punchMiss = "Yes";
      const classified = classifySinglePunch(combinedLogDates[0], shift);
      inTime = classified.inTime;
      outTime = classified.outTime;
      punchMissMsg = classified.punchMissMsg;
    } else if (combinedLogDates.length > 1) {
      inTime = combinedLogDates[0];
      outTime = combinedLogDates[combinedLogDates.length - 1];
    }

    const lateMins = calculateLateMinutes(inTime, shift);
    const workHrs =
      punchMiss === "Yes" || combinedLogDates.length === 0
        ? "00:00:00"
        : calculateWorkHours(combinedLogDates);

    let actualLunchMs = 0;
    if (combinedLogDates.length > 2) {
      for (let i = 1; i < combinedLogDates.length - 1; i += 2) {
        const lOut = parseISTToDate(combinedLogDates[i]);
        const lIn = parseISTToDate(combinedLogDates[i + 1]);
        if (lOut && lIn) actualLunchMs += Math.max(0, lIn.getTime() - lOut.getTime());
      }
    }

    const standardLunchMs = 2.5 * 3600 * 1000;
    const wasteTimeMs = Math.max(0, actualLunchMs - standardLunchMs);
    const displayLunchMs = Math.min(actualLunchMs, standardLunchMs);

    let status = "Absent";
    if (combinedLogDates.length > 0) {
      status = lateMins > 0 ? "Late" : "Present";
    }

    if (manualSection.absent === true || (isManualOverride && existing?.status === "Absent")) {
      status = "Absent";
    } else if (isManualOverride && existing?.status === "Half Day") {
      status = "Half Day";
    }

    const punchLogStr = combinedTimes24.map((t24) => convert24hTo12h(t24)).join(" | ");

    let punchLogStatus = "Bahar";
    if (combinedLogDates.length > 0) {
      if (combinedLogDates.length % 2 === 1) {
        punchLogStatus = outTime !== "-" ? "Bahar" : "Andar";
      } else {
        punchLogStatus = "Bahar";
      }
    }

    const manualPunches: Record<string, any> = {};
    if (Object.keys(manualSection).length > 0) manualPunches.manual = manualSection;
    if (Object.keys(apiPunches).length > 0) manualPunches.api = apiPunches;

    return {
      employee_id: item.EmployeeID,
      employee_name: item.EmployeeName,
      attendance_date: item.Date,
      day: item.Day,
      designation: item.Designation,
      store_name: item.StoreName,
      device_id: item.DeviceID,
      serial_number: item.SerialNumber || item.AssignedSerial,
      in_time: formatToISTISOString(inTime),
      out_time: formatToISTISOString(outTime),
      working_hour: workHrs,
      overtime: item.Overtime,
      late_minute: lateMins,
      status: status,
      standard_lunch: calculateHoursMins(displayLunchMs),
      waste_time: calculateHoursMins(wasteTimeMs),
      punch_log: punchLogStr,
      punch_log_status: punchLogStatus,
      punch_miss: punchMiss,
      punch_miss_msg: punchMissMsg,
      manual_punches: manualPunches,
      is_late: lateMins > 0,
      updated_at: new Date().toISOString(),
    };
  });

  const { data, error } = await supabase
    .from("hr_management_attendance_logs")
    .upsert(rows, { onConflict: "employee_id,attendance_date", ignoreDuplicates: false })
    .select();

  if (error) throw error;

  // console.log(`[sync-attendance] UPSERT complete: ${data?.length ?? 0} rows affected`);
  return data ?? [];
}

// ---------------------------------------------------------------------------
// Edge Function entry point
// ---------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      },
    });
  }

  try {
    let fromDate: string | undefined;
    let toDate: string | undefined;
    let deviceFilter = "ALL";
    let action: string | undefined;
    let verifySerial: string | undefined;
    let verifyApiName: string | undefined;

    if (req.method === "POST") {
      try {
        const body = await req.json();
        fromDate = body.fromDate;
        toDate = body.toDate;
        deviceFilter = body.device ?? "ALL";
        action = body.action;
        verifySerial = body.serial;
        verifyApiName = body.apiName;
      } catch { /* empty body */ }
    } else {
      const url = new URL(req.url);
      fromDate = url.searchParams.get("fromDate") ?? undefined;
      toDate = url.searchParams.get("toDate") ?? undefined;
      deviceFilter = url.searchParams.get("device") ?? "ALL";
      action = url.searchParams.get("action") ?? undefined;
      verifySerial = url.searchParams.get("serial") ?? undefined;
      verifyApiName = url.searchParams.get("apiName") ?? undefined;
    }

    // ── ACTION: VERIFY BIOMETRIC DEVICE CONNECTION (keeps API key server-side) ──
    if (action === "verify") {
      const jsonHeaders = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" };
      if (!verifySerial || !verifySerial.trim()) {
        return new Response(
          JSON.stringify({ success: false, error: "Missing required 'serial' parameter." }),
          { status: 400, headers: jsonHeaders }
        );
      }
      const today = getTodayIST();
      const testDevice: BiometricDevice = {
        name: verifyApiName || "TEST_DEVICE",
        serial: verifySerial.trim(),
        apiName: verifyApiName || "TEST_DEVICE",
      };
      const result = await fetchRawLogsForDevice(testDevice, today, today);
      if (result.error) {
        return new Response(
          JSON.stringify({ success: false, error: result.error }),
          { status: 200, headers: jsonHeaders }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          online: true,
          serial: testDevice.serial,
          logsToday: result.logs.length,
          message: `Device Online & Verified! (${result.logs.length} logs found for today)`,
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    const todayIST = getTodayIST();
    fromDate = fromDate ?? todayIST;
    toDate = toDate ?? todayIST;

    // console.log(`[sync-attendance] Syncing ${fromDate} → ${toDate} (device filter: ${deviceFilter})`);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseClient = createClient(supabaseUrl, supabaseKey);

    // Fetch in parallel: Supabase employees, shift roster, and shops with biometric serials
    const [employeesResult, rosterResult, shopDevicesResult] = await Promise.all([
      supabaseClient
        .from("hr_management_employees")
        .select("id, employee_id, name_as_per_aadhar, designation, joining_company_name, joining_place, HR_SYSTEM_employee_data"),
      supabaseClient
        .from("hr_management_shift_roster")
        .select("*")
        .gte("date", fromDate!)
        .lte("date", toDate!),
      supabaseClient
        .from("shop")
        .select("shop_name, device_serial, api_name")
        .not("device_serial", "is", null)
        .neq("device_serial", ""),
    ]);

    // Format Supabase employees (robust fallback for all employee schemas)
    const employees: DBEmployee[] = (employeesResult.data || [])
      .map((emp: any) => {
        const meta = emp.HR_SYSTEM_employee_data || {};
        const empCode = (emp.employee_id || meta.employee_id || emp.id || "").toString().trim();
        const name = (emp.name_as_per_aadhar || meta.name || meta.employee_name || "").toString().trim();
        const designation = (emp.designation || meta.designation || "-").toString().trim();
        const store = (emp.joining_company_name || emp.joining_place || meta.joining_place || meta.store || "-").toString().trim();
        return { id: empCode, name, designation, store, dbId: emp.id?.toString() };
      })
      .filter((e: DBEmployee) => e.id);

    const rosterList: ShiftRosterEntry[] = rosterResult.data || [];

    // Map shop records to biometric machines
    const configuredDevices: BiometricDevice[] = (shopDevicesResult.data || [])
      .map((s: any) => ({
        name: (s.shop_name || "").toString().trim(),
        serial: (s.device_serial || "").toString().trim(),
        apiName: s.api_name ? s.api_name.toString().trim() : (s.shop_name || "").toString().trim(),
      }))
      .filter((d: BiometricDevice) => d.serial.length > 0);

    // console.log(
      // `[sync-attendance] DB Employees: ${employees.length}, Roster: ${rosterList.length}, Dynamic Devices: ${configuredDevices.length}`
    // );

    if (configuredDevices.length === 0) {
      console.warn("[sync-attendance] Warning: No shops found with device_serial configured.");
    }

    // Filter devices (tolerant matching on name, serial, or apiName)
    const cleanFilter = (deviceFilter || "ALL").toString().trim().toUpperCase();
    let devicesToQuery =
      cleanFilter === "ALL"
        ? configuredDevices
        : configuredDevices.filter((d) => {
            const dName = d.name.trim().toUpperCase();
            const dSerial = d.serial.trim().toUpperCase();
            const dApi = d.apiName.trim().toUpperCase();
            return (
              dName === cleanFilter ||
              dSerial === cleanFilter ||
              dApi === cleanFilter ||
              dName.includes(cleanFilter) ||
              cleanFilter.includes(dName)
            );
          });

    if (devicesToQuery.length === 0 && configuredDevices.length > 0) {
      console.warn(
        `[sync-attendance] Device filter "${deviceFilter}" didn't match any configured shop; querying all ${configuredDevices.length} shops.`
      );
      devicesToQuery = configuredDevices;
    }

    // Fetch logs from biometric hardware
    const rawResponses: DeviceFetchResult[] = await Promise.all(
      devicesToQuery.map((device) => fetchRawLogsForDevice(device, fromDate!, toDate!))
    );

    const rawLogsData: RawLog[] = rawResponses.flatMap((r) => r.logs);
    const deviceErrors = rawResponses
      .filter((r) => r.error)
      .map((r) => ({ shop: r.device.name, serial: r.device.serial, error: r.error }));

    // console.log(`[sync-attendance] Raw logs fetched: ${rawLogsData.length}, Errors: ${deviceErrors.length}`);

    const filteredLogs = rawLogsData.filter((log) => {
      if (!log.LogDate) return false;
      const logDateStr = log.LogDate.split(" ")[0];
      return logDateStr >= fromDate! && logDateStr <= toDate!;
    });

    // Aggregate using native Supabase employee & shop data
    const aggregatedData = aggregateLogs(
      filteredLogs,
      employees,
      rosterList,
      fromDate!,
      toDate!,
      configuredDevices
    );

    if (aggregatedData.length === 0) {
      return new Response(
        JSON.stringify({
          success: true,
          message: "No logs or roster assignments in range.",
          inserted: 0,
          deviceErrors: deviceErrors.length > 0 ? deviceErrors : undefined,
        }),
        { status: 200, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } }
      );
    }

    const upsertedRows = await saveAttendanceToDB(supabaseClient, aggregatedData, rosterList);

    return new Response(
      JSON.stringify({
        success: true,
        fromDate,
        toDate,
        devicesQueried: devicesToQuery.length,
        rawLogs: rawLogsData.length,
        filteredLogs: filteredLogs.length,
        aggregated: aggregatedData.length,
        inserted: upsertedRows.length,
        deviceErrors: deviceErrors.length > 0 ? deviceErrors : undefined,
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      }
    );
  } catch (err) {
    console.error("[sync-attendance] Fatal error:", err);
    return new Response(
      JSON.stringify({ success: false, error: (err as Error).message }),
      {
        status: 500,
        headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
      }
    );
  }
});
