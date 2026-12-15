/**
 * Shared utility to filter out invalid early-morning punches (00:00 - 05:59 IST).
 * Raw punches remain stored in the database; this only filters logs when fetched/processed.
 */

/**
 * Extracts the IST hour (0-23) from a punch timestamp or time string.
 * Returns null if the time cannot be parsed.
 */
export function getPunchHourIST(punch) {
  const raw = typeof punch === 'string'
    ? punch
    : (punch?.punch_time || punch?.timestamp || punch?.time || punch?.log_time || punch?.in_time || '');

  const str = String(raw || '').trim();
  if (!str || str === '-') return null;

  // Handle ISO / datetime strings (e.g. "2026-12-15T00:13:00Z" or "2026-12-15 05:30:00")
  if (str.includes('T') || /^\d{4}-\d{2}-\d{2}/.test(str)) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) {
      const istStr = d.toLocaleString('en-US', {
        timeZone: 'Asia/Kolkata',
        hour12: false,
        hour: '2-digit',
      });
      const hr = parseInt(istStr, 10);
      if (!Number.isNaN(hr)) return hr === 24 ? 0 : hr;
    }
  }

  // Handle 12-hour or 24-hour time strings (e.g. "12:13 AM", "05:30:00", "6:30 PM")
  const match = str.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (match) {
    let hr = parseInt(match[1], 10);
    const ampm = match[3] ? match[3].toUpperCase() : null;
    if (ampm === 'PM' && hr < 12) hr += 12;
    if (ampm === 'AM' && hr === 12) hr = 0;
    return hr;
  }

  return null;
}

/**
 * Returns true if the punch is valid (i.e. NOT between 00:00 and 05:59 IST).
 */
export function isValidPunchAfter6AM(punch) {
  const hr = getPunchHourIST(punch);
  if (hr === null) return true; // Keep unparseable/empty values untouched
  return hr >= 6;
}

/**
 * Filters a list of punches, excluding any punch between 00:00 and 05:59 IST.
 */
export function filterValidPunchesAfter6AM(punches) {
  if (!Array.isArray(punches)) return [];
  return punches.filter(isValidPunchAfter6AM);
}
