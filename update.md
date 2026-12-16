# HR FMS Update & Verification Checklist (`hr_attendance` Migration)

This document defines the exact behavior and verification checklist for migrating from `hr_management_attendance_logs` to `hr_attendance`.

---

## 1. Biometric Sync vs. Manual Punch Overrides (`sync-hr-attendance`)

* **Rule:** Biometric sync must **never** overwrite manual punch edits or manual/leave statuses.
* **How it works:**
  * `manual_punches` JSONB has two keys: `api` (biometric device punches) and `manual` (admin overrides).
  * When `sync-hr-attendance` runs:
    1. It fetches existing `hr_attendance` rows for the target dates.
    2. It updates `manual_punches.api` and `punch_log` with fresh biometric punches.
    3. It **preserves** `manual_punches.manual` untouched.
    4. It **preserves** `status` if `existing.status` is already set to something other than `'Absent'` (e.g., `'Sick'`, `'Half Day'`, `'Loss of Pay'`).
  * In PostgreSQL (`fn_calculate_hr_attendance`), `manual_punches.manual` **always** takes priority over `manual_punches.api` for each punch slot (`"1"`..`"4"`).
* **Verification:**
  - [ ] Edit punch `"1"` manually in `AttendanceDaily` (e.g., `09:25`) when `api` has `10:15`.
  - [ ] Re-run `sync-hr-attendance` for that date.
  - [ ] Confirm `manual_punches.manual["1"]` is still `09:25` and `late_minute` is calculated from `09:25`, not `10:15`.

---

## 2. Roster & Late Calculation (`hr_management_shift_roster` → `hr_attendance`)

* **Rule:** `late_minute` must always reflect the 1st valid punch vs. the employee's roster `start_time` (or `10:00:00` if no roster exists).
* **How it works:**
  * `trg_hr_attendance_calc` (`BEFORE INSERT OR UPDATE` on `hr_attendance`) computes `late_minute`.
  * `trg_roster_update_attendance` (`AFTER INSERT OR UPDATE OR DELETE` on `hr_management_shift_roster`, `SECURITY DEFINER`) touches `hr_attendance.updated_at` so `late_minute` recalculates automatically whenever a shift is added, edited, or deleted from the frontend.
* **Verification:**
  - [ ] Sync attendance for a date with **no** roster → confirm `late_minute` uses `10:00:00` default.
  - [ ] Assign a `09:30:00` shift in `Roaster.jsx` → confirm `hr_attendance.late_minute` updates automatically without re-syncing.
  - [ ] Delete the shift in `Roaster.jsx` → confirm `hr_attendance.late_minute` reverts to `10:00:00` calculation.

---

## 3. Working Hours & Lunch Calculation

* **Rule:** Calculated in PostgreSQL from valid punches (`manual` overriding `api`):
  * `working_hour` = `(punch_2 - punch_1) + (punch_4 - punch_3)`
  * `standard_lunch` = `(punch_3 - punch_2)`
* **Verification:**
  - [ ] Row with 1 punch (`10:18`) → `working_hour = 00:00:00`, `standard_lunch = 00:00:00`.
  - [ ] Row with 4 punches (`09:30`, `13:00`, `13:30`, `18:30`) → `working_hour = 08:30:00`, `standard_lunch = 00:30:00`.
  - [ ] UI formats `INTERVAL` (`HH:MM:SS`) cleanly as `HH:MM` (e.g., `.slice(0, 5)`).

---

## 4. Leave Management & Holidays

* **Rule:** `LeaveManagement.jsx` continues writing to `hr_management_leaves` and `Holiday.jsx` continues managing holidays.
* **How it works:**
  * `AttendanceDaily`, `AttendanceMonthly`, and `Payroll` query `hr_management_leaves` (approved leaves) and holidays, overlaying them on top of `hr_attendance` at read/calculation time.
  * `leavePayable.js` (`isLeavePayable`) continues classifying leaves as **payable** vs. **non-payable** (`Loss of Pay`, `Unpaid`, `Non-Payable`).
* **Verification:**
  - [ ] Approve a paid leave (`Sick` / `Casual`) → confirm `AttendanceMonthly` and `Payroll` count it as payable.
  - [ ] Approve a `Loss of Pay` leave → confirm `Payroll` deducts it as non-payable.
  - [ ] Confirm holidays are not marked as `Absent` in `AttendanceMonthly`, `ProfilePage`, or `Payroll`.

---

## 5. UI-Derived Fields (Replacing Removed Columns)

* **Verification:**
  - [ ] `employee_name` & `designation` mapped from `hr_management_employees`.
  - [ ] `store_name` joined/mapped from `shop` via `store_id`.
  - [ ] `in_time` & `out_time` derived from 1st and last valid punch in `manual_punches`.
  - [ ] `is_late` derived from `late_minute > 0`.
  - [ ] `punch_log_status` derived from odd (`"Andar"`) vs. even (`"Bahar"`) valid punch count.
  - [ ] `day` derived from `attendance_date`.
