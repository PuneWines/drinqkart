# HR FMS (Human Resource Management System) — System Reference & Flow

This document captures the current HR FMS architecture, database tables, business logic, and end-to-end workflows, including the new lean `hr_attendance` design.

---

## 1. Core Database Tables

| Table | Purpose | Key Columns / Notes |
| :--- | :--- | :--- |
| `hr_management_employees` | Master employee registry | `id`, `employee_id`, `name_as_per_aadhar`, `designation`, `joining_company_name`, `joining_place`, `status`, `mode_of_attendance`, `HR_SYSTEM_employee_data` (JSONB) |
| `shop` | Store / branch & biometric device mapping | `id` (PK), `shop_name`, `device_serial`, `api_name` |
| `hr_management_shift_roster` | Daily shift schedule per employee | `employee_id`, `date`, `shift_type`, `start_time`, `end_time`, `remark` (logical key: `employee_id, date`) |
| `hr_attendance` *(New)* | Lean daily attendance logs | `id`, `employee_id`, `store_id` (FK -> `shop.id`), `attendance_date`, `punch_log`, `manual_punches` (JSONB), `working_hour` (`INTERVAL`), `standard_lunch` (`INTERVAL`), `late_minute` (`INTEGER`), `status`, `created_at`, `updated_at` (unique on `employee_id, attendance_date`) |
| `hr_management_attendance_logs` *(Legacy)* | Legacy daily attendance table | Being replaced by `hr_attendance` |
| `hr_management_attendance_monthly` | Aggregated monthly attendance cache | `year`, `month`, `serial_no`, `total_work_hours`, `total_work_secs`, `total_lunch_time`, `total_lunch_secs`, `holidays` |
| `hr_management_leaves` | Leave requests & approvals | `employee_id`, `leave_type`, `is_payable`, approval status, date range |
| `Holiday` | Public / company holidays | Overlaid on attendance & payroll calculations |

---

## 2. End-to-End HR FMS Flows

### A. Employee Onboarding & Registry
* **Pages:** `Employees.jsx`, `JoiningCompany.jsx`, `PublicRegister.jsx`, `EmployeeOverviewModal.jsx`
* **Flow:**
  * Employees are registered via internal onboarding (`Employees.jsx` / `JoiningCompany.jsx`) or public registration (`PublicRegister.jsx`).
  * Stores employee code (`employee_id`), personal details, designation, joining date (`DOJ`), assigned store (`joining_place` / `joining_company_name`), and attendance mode (`Biometric`, etc.).

### B. Shift Roster (`Roaster.jsx`)
* **Flow:**
  * HR/Managers assign single or bulk shifts for employees across date ranges (`hr_management_shift_roster`).
  * Prevents assigning shifts before an employee's Date of Joining (DOJ).
  * **DB Trigger (`trg_roster_update_attendance`):** Whenever a shift is inserted, updated, or deleted in `hr_management_shift_roster`, PostgreSQL automatically touches the matching `(employee_id, attendance_date)` row in `hr_attendance` (using `SECURITY DEFINER`) so `late_minute` recalculates immediately.

### C. Biometric Sync & Daily Attendance (`AttendanceDaily.jsx`, `MyAttendance.jsx`, `attendanceSync.js`)
* **Sync Edge Function (`sync-hr-attendance`):**
  * Triggered on-demand with `fromDate` and `toDate` (and optional `device` filter).
  * Fetches raw logs from the CAMS Biometric API (`GetDeviceLogs`) for all configured `shop` devices.
  * Groups punches by `(employee_id, attendance_date)`, formats `punch_log` (`"HH:MM -> HH:MM ..."`), and populates `manual_punches.api` (`"1"`..`"5"`).
  * Preserves any existing `manual_punches.manual` overrides and non-`'Absent'` `status` values.
  * Upserts into `hr_attendance` on `(employee_id, attendance_date)`.
* **Database Auto-Calculation (`fn_calculate_hr_attendance`):**
  * **Priority:** `manual_punches.manual` overrides `manual_punches.api` per punch slot.
  * **`late_minute`:** Compares 1st valid punch against `hr_management_shift_roster.start_time` (defaults to `10:00:00` if no roster exists).
  * **`working_hour`:** `(punch_2 - punch_1) + (punch_4 - punch_3)`.
  * **`standard_lunch`:** `(punch_3 - punch_2)`.
* **UI Derived Fields (Not Stored in `hr_attendance`):**
  * `employee_name`, `designation` (from `hr_management_employees`), `store_name` (from `shop` via `store_id`), `day` (from `attendance_date`), `in_time` / `out_time` (1st & last valid punch), `is_late` (`late_minute > 0`), `punch_log_status` (odd punches = `"Andar"`, even = `"Bahar"`).

### D. Leave Management (`LeaveManagement.jsx`, `leavePayable.js`)
* **Flow:**
  * Leave requests are created, approved, or rejected in `hr_management_leaves`.
  * `isLeavePayable(leave)` classifies leaves as **payable** (Sick, Casual, Paid) or **non-payable** (Loss of Pay, Unpaid, Non-Payable).
  * Approved leaves are overlaid onto attendance and payroll views at query/calculation time.

### E. Holidays (`Holiday.jsx`)
* **Flow:**
  * Company/store holidays are managed in the holiday table and overlaid onto `AttendanceDaily`, `AttendanceMonthly`, `ProfilePage`, and `Payroll` so employees are not marked absent on holidays.

### F. Monthly Attendance & Payroll (`AttendanceMonthly.jsx`, `Payroll.jsx`, `AdminAdvance.jsx`)
* **Monthly Attendance:** Aggregates daily `hr_attendance` logs, overlaid with `hr_management_shift_roster`, `hr_management_leaves`, and holidays.
* **Payroll:**
  * Computes payable days (`Present` + paid leaves + `0.5` per `Half Day`), LOP/Absent days, late deductions (`late_minute`), working hours, and advances (`AdminAdvance.jsx`) for the selected pay period.

### G. Reporting & Performance (`Dashboard.jsx`, `EmployeeLearning.jsx`, `EmployeeScore.jsx`, `MisReport.jsx`)
* **Dashboard:** Displays daily/monthly attendance summaries, late counts, and workforce status.
* **MIS / Learning / Score:** Tracks employee training/learning, performance scores, and management reports.
