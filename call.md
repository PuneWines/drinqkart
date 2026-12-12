# Network Call Audit & Optimization Plan (`call.md`)

## 1. Why Refreshing Any Page Triggers ~350+ Calls Across All Systems

In `src/App.jsx` (lines 24–48), **every system in the application is synchronously imported at the top level** (`ChecklistDashboard`, `HrApp`, `InventoryApp`, `PettyCashApp`, `PurchaseApp`, `BusinessOverviewApp`, plus all standalone pages).

Because there is no `React.lazy()` code-splitting at the system level:
1. **Every system's module tree executes on every page refresh**, regardless of which URL is active.
2. **Module-level side effects fire immediately**—for example, `useShopStore.getState().fetchShops()` in `src/systems/purchase/store/useShopStore.js:260` runs on module import.
3. **Shared layout & auth wrappers** (`ConsoleRoute`, `AppHeader`, `AppSidebar`, `AuthContext`) mount on every console route and trigger their own user, permission, and notification queries.
4. **Per-page duplication** inside HR (e.g., `useHrShopScope`, `EmployeeOverviewModal` double-fetching, dead modal queries, and uncached `employees`/`users`/`shop` lookups) compounds the total.

---

## 2. Complete HR Network Call Audit (12 Files)

All HR network calls are `supabase.from(...)` queries unless otherwise noted (0 `.rpc()` calls across all 12 files).

| File | Initial Load Calls | Filter / Month / Tab Change | Action Calls | Key Duplicates / Anti-patterns |
|---|---|---|---|---|
| `src/systems/hr/pages/Payroll.jsx` | **9+ calls**: `shop` (1), `hr_management_employees` (1), `users` (1), `hr_management_attendance_logs` (1+ seq), `hr_management_shift_roster` (1+ seq), `holidays` (1), `hr_management_advance_requests` (1), `hr_management_leaves` (1), `hr_management_payroll` (1) | Search/Shop/Sort/Page: **0**. Month change (`salary`/`hold`): **7+** (`employees` cached). `history` tab: **2 seq** (`hr_management_payroll`, `hr_management_employees`). Open modal: **3** (`hr_attendance_daily`, `hr_management_payroll`, `hr_learning_submissions`) + modal's own calls | Refresh: **8+**. Save: `K` (`employees` N+1 chunks) + `1 (+1)` (`payroll`) + **7+**. Paid: `1 (+1)` (`payroll`) + `M` seq (`advance_requests` N+1) + **7+**. Hold: `1 (+1)` + **7+**. Unhold: `1` + **7+** | 3 dead queries in `openPreviewWindow`; `fetchHistoryData` ignores `masterDataCacheRef`; N+1 sequential `hr_management_advance_requests` updates in `confirmMarkAsPaidWithShop`; chunked N+1 `hr_management_employees` updates in `handleSavePayrollToDB`; full-table `hr_management_advance_requests` fetch |
| `src/systems/hr/pages/AdminAdvance.jsx` | **6 calls**: 4 seq (`hr_management_employees`, `hr_management_advance_requests`, `hr_management_advance_payments`, `hr_incentives`) + 2 from `useHrShopScope` (`shop`, `users`) | **0 calls** | Refresh: **4 seq**. Create/Delete/Edit/Approve/Reject: **5 seq** (1 mutation + 4 `fetchData`). Receive: **6 seq** (insert `advance_payments` + update `advance_requests` + 4 `fetchData`) | Every mutation re-fetches all 4 tables sequentially (including unchanged `employees` and `hr_incentives`); `fetchData` uses sequential `await` instead of `Promise.all` |
| `src/systems/hr/components/EmployeeOverviewModal.jsx` | **9–10 calls** (default tab): `hr_management_employees` (1), `users` (0–1 fallback), + **2×4 = 8** (`hr_management_attendance_logs`, `holidays`, `hr_management_shift_roster`, `hr_management_leaves`) | Month change: **4** (`attendance_logs`, `holidays`, `shift_roster`, `leaves`). `score` tab: **1** (`hr_scoring`). `learning` tab: **2** (`hr_learning_submissions`, `hr_employee_learning_submissions`). `payslip` tab: **1** (`hr_management_payroll`) | Export PDF: **0** | `employeeProfile` in `useEffect` deps causes **double-fetch** on every modal open; duplicates parent `Payroll.jsx` fetches; full-table/full-month scans on `shift_roster`, `leaves`, `learning_submissions`, `payroll` without `employee_id` filter |
| `src/systems/hr/pages/Dashboard.jsx` | **6 calls**: `shop` via `useShopStore` (1), `hr_management_employees` count (1), + 4 seq in `fetchDashboardData` (`hr_management_employees`, `users`, `hr_management_attendance_logs`, `shop`) | **0 calls** | Refresh: **4 seq** (`hr_management_employees`, `users`, `hr_management_attendance_logs`, `shop`) | Duplicate `hr_management_employees` query (count vs `select('*')`); duplicate `shop` query (`useShopStore` + line 714); all 4 queries in `fetchDashboardData` are sequential instead of `Promise.all` |
| `src/systems/hr/pages/AttendanceDaily.jsx` | **10+ calls** (11+ with `useShopStore`): `shop` (1+1), `hr_management_employees` (`N_emp`), `users` (1), `hr_management_attendance_logs` (`N_logs` + 1), `hr_management_shift_roster` (2), `holidays` (2), `hr_management_leaves` (1) | Same-month `selectedDate` or `viewMode` toggle: **2** (`shift_roster`, `holidays`). Month change: **6 + `N_logs`**. Search/Store/Match/Status/Page: **0**. Open overview modal: **1** (`hr_management_payroll`) + modal's own calls | Refresh: **9 + `N_emp` + `N_logs`** (incl. `HR_SYSTEM_Sync_Daily_Attendance` edge function). Retry: **5 + `N_logs`**. Open Mark Modal: **`N_emp` + `N_all_logs`** (unfiltered). Save attendance: **2–3** Supabase + **1** `fetch(SCRIPT_URL)` per row | Double-fetch of `shift_roster` & `holidays` on mount/month change; double-fetch of `shift_roster`, `leaves`, `holidays` on Refresh; redundant `todayDate` log query; `fetchAllEmployees` re-scans all employees & all-time logs; full-table reads on `users`, `leaves`, `payroll` |
| `src/systems/hr/pages/AttendanceMonthly.jsx` | **7+ calls** (`5 + N_emp + N_logs`): `shop` (1), `hr_management_employees` (`N_emp` + 1), `users` (1), `hr_management_attendance_logs` (`N_logs`), `hr_management_shift_roster` (1), `holidays` (1) | `selectedMonth`, `selectedYear`, or `selectedDevice`: **3 + `N_logs`**. Search/Match/Status/Page: **0** | Retry: **3 + `N_logs`**. Export Excel: **0** | `hr_management_employees` fetched twice on mount (paginated in `fetchEmployeesTable` + unpaginated in `fetchAttendanceData`); `shift_roster`, `holidays`, `employees` re-fetched when only `selectedDevice` changes |
| `src/systems/hr/pages/MyAttendance.jsx` | **4 calls**: `hr_management_leaves` (1), `hr_management_employees` (1), `shop` (1), `hr_management_attendance_logs` (1) | `selectedMonth` / `selectedYear`: **0** (client-side only) | Retry Sync: **3** (`employees`, `shop`, `attendance_logs`) | Fetches all employees' `leaves`, `employees`, and `attendance_logs` and filters client-side; Retry Sync re-fetches `employees` and `shop` |
| `src/systems/hr/services/attendanceSync.js` | N/A (service module) | N/A | `syncDeviceLogsToSupabase`: **1** (`HR_SYSTEM_Sync_Daily_Attendance`). `syncMonthlyAttendanceFromApi`: **6 + `N_batches`** sequential (up to `6 + 2*N_batches` on upsert fallback). `getMonthlyAttendanceFromSupabase`: **1** (`hr_management_attendance_monthly`) | `syncMonthlyAttendanceFromApi` runs all 6 setup/delete calls + 50-row batch inserts sequentially |
| `src/systems/hr/hooks/useHrShopScope.js` | **2 concurrent calls**: `shop` (1), `users` (1) | **0** | **0** | Runs per consumer page mount, duplicating page-level `users`/`shop` queries in `Roaster.jsx` and `Employees.jsx` |
| `src/systems/hr/pages/Roaster.jsx` | **6–8 calls**: `useHrShopScope` (`shop`, `users`), `fetchEmployees` (`hr_management_employees`, `users`), `fetchCustomShifts` (`hr_management_custom_shift`), `fetchRosterData` (`hr_management_shift_roster` — can fire **1–3×** as `allowedSet` updates) | Search/Shop/Dept/Page: **0**. Week/Date/View/Refresh: **1** (`hr_management_shift_roster`). Open overview modal: **5** dead calls (`hr_management_payroll`, `hr_management_attendance_logs`, `hr_management_shift_roster`, `hr_management_leaves`, `holidays`) + `<EmployeeOverviewModal>`'s own calls | Save/Edit/Bulk/Delete roster: **2–3 seq** (`hr_management_shift_roster`). Open Delete modal: **1**. Custom shift save/delete: **2 seq** (`hr_management_custom_shift`) | `users` queried twice on mount; `hr_management_shift_roster` re-fetched on mount due to `[employees]` dep reacting to `useHrShopScope`; 5 dead queries in `openPreviewWindow` |
| `src/systems/hr/pages/Employees.jsx` | **6 calls**: 4 seq in `fetchEmployees` (`hr_management_employees`, `hr_management_attendance_logs`, `shop`, `users`), `fetchJoiningCompanies` (`shop`), `useEffect` (`users`) | Search/Shop/Status/Tab/Page: **0**. Open Add/Edit modal: **1** (`shop`) | Add: **7–9 seq DB** + **0–6 seq** storage uploads. Update: **6–7 seq DB** + **0–6 seq** uploads. Verify/Unverify: **5–7 seq**. Delete: **1**. Import CSV: **5 seq**. Download QR: **1** `fetch(qrserver)` | `shop` queried twice on mount + re-fetched on every modal open; `users` queried twice on mount; full `fetchEmployees()` (including all `attendance_logs`) re-run on Add/Update/Verify/Import; sequential storage upload loop |
| `src/systems/hr/pages/LeaveManagement.jsx` | **4–7 calls**: `fetchLeaves` (`hr_management_leaves`), `fetchActiveEmployees` (`hr_management_employees`), `updateAllEmployeeStatuses` (`hr_management_employees`, `hr_management_leaves`, + 0–3 conditional updates/refresh) | `statusFilter` / `searchTerm`: **0** | Submit leave: **1**. Approve: **4 seq**. Reject/Pending: **2–4 seq** | Both `hr_management_leaves` and `hr_management_employees` queried twice concurrently on mount (and `employees` a 3rd time if statuses update); `handleStatusChange` re-queries `hr_management_leaves` despite having it in state |

---

## 3. Expected Reduction Summary (Before vs. After)

| HR Page / Flow | Current Calls | Restructured Calls | Reduction |
|---|---|---|---|
| `Payroll.jsx` (initial load) | 9+ | 2–3 | **~70–75%** |
| `AttendanceDaily.jsx` (initial load) | 10–11+ | 3–4 | **~65–70%** |
| `AttendanceMonthly.jsx` (initial load) | 7+ | 2–3 | **~60–70%** |
| `EmployeeOverviewModal.jsx` (open) | 9–10 | 0–2 | **~80–100%** |
| `Dashboard.jsx` (initial load) | 6 | 2–3 | **~50–65%** |
| `AdminAdvance.jsx` (initial load) | 6 | 2–3 | **~50–65%** |
| `Roaster.jsx` (initial load) | 6–8 | 2–3 | **~60–70%** |
| `Employees.jsx` (initial load) | 6 | 2–3 | **~50–65%** |
| `LeaveManagement.jsx` (initial load) | 4–7 | 2 | **~50–70%** |
| `MyAttendance.jsx` (initial load) | 4 | 2 | **~50%** |
| **App-wide refresh (non-HR & HR)** | **350+** | **Only active route's calls** | **~80–90%+** |

---

## 4. Phased Approach to Fix

### Phase 1: Stop App-Wide Eager Loading (Eliminates the 350+ Refresh Spike)
1. **Lazy-load all systems in `src/App.jsx`**:
   - Convert `ChecklistDashboard`, `HrApp`, `InventoryApp`, `PettyCashApp`, `PurchaseApp`, `BusinessOverviewApp`, and standalone portals to `React.lazy(() => import(...))` with a `<Suspense>` fallback.
2. **Remove module-level store fetches**:
   - Remove `useShopStore.getState().fetchShops()` from module top-level in `src/systems/purchase/store/useShopStore.js:260`. Fetch shops lazily when a component actually requests them, with caching.

### Phase 2: Quick-Win HR Bug Fixes (Zero Architecture Risk)
1. **Fix `EmployeeOverviewModal.jsx` double-fetch**:
   - Remove `employeeProfile` from the `useEffect` dependency arrays (lines 288 and 297).
2. **Delete dead modal queries**:
   - Remove the 3 unused queries in `Payroll.jsx` (`openPreviewWindow`: `hr_attendance_daily`, `hr_management_payroll`, `hr_learning_submissions`).
   - Remove the 5 unused queries in `Roaster.jsx` (`openPreviewWindow`: `hr_management_payroll`, `hr_management_attendance_logs`, `hr_management_shift_roster`, `hr_management_leaves`, `holidays`).
3. **Parallelize sequential `await` chains**:
   - Convert `AdminAdvance.jsx` (`fetchData`), `Dashboard.jsx` (`fetchDashboardData`), and `Employees.jsx` (`fetchEmployees` + `uploadEmployeeDocuments`) to `Promise.all`.
4. **Deduplicate `Dashboard.jsx` & `AttendanceDaily.jsx` & `AttendanceMonthly.jsx`**:
   - `Dashboard.jsx`: Derive pending verification count from the already-fetched `hr_management_employees` list; reuse `useShopStore` instead of querying `shop` again.
   - `AttendanceDaily.jsx`: Remove duplicate `fetchRosterData`/`fetchHolidaysData`/`fetchLeavesData` calls between `useEffect` and `fetchAttendanceFromDB`/`handleRefresh`, and remove the redundant `todayDate` log query.
   - `AttendanceMonthly.jsx`: Remove the duplicate `hr_management_employees` fetch inside `fetchAttendanceData`.
   - `LeaveManagement.jsx`: Compute `updateAllEmployeeStatuses` from already-fetched `leaves` and `employees` instead of re-querying both tables on mount.

### Phase 3: Shared HR Data & Cache Layer
1. **Create a shared HR Context / React Query cache** (`HrDataProvider`):
   - Cache `shop`, current user's `users` scope (replacing per-page `useHrShopScope` calls), `hr_management_employees`, `holidays`, and `hr_management_leaves` with a sensible `staleTime` (e.g., 5 minutes).
   - Pass pre-loaded data into `EmployeeOverviewModal` as props so opening an employee overview requires **0–1** calls instead of 9–10.
2. **Fix `Roaster.jsx` `[employees]` dependency**:
   - Stabilize `fetchRosterData` so it does not re-fire 1–3× as `useHrShopScope` resolves.

### Phase 4: Batching & Server-Side Filtering
1. **Server-side filtering**:
   - `MyAttendance.jsx`: Filter `hr_management_leaves`, `hr_management_employees`, and `hr_management_attendance_logs` by `employee_id`.
   - `EmployeeOverviewModal.jsx`: Filter `hr_management_shift_roster`, `hr_management_leaves`, `hr_learning_submissions`, and `hr_management_payroll` by `employee_id`.
   - `Payroll.jsx`: Filter `hr_management_advance_requests` by active/pending status or date range instead of scanning the entire table.
2. **Batch mutations & local state updates**:
   - `Payroll.jsx`: Replace N+1 loops in `confirmMarkAsPaidWithShop` (`hr_management_advance_requests`) and `handleSavePayrollToDB` (`hr_management_employees`) with batched upserts/RPCs.
   - `AdminAdvance.jsx` & `Employees.jsx`: Update local state/cache after create/edit/delete/approve mutations instead of re-fetching all 4 tables.
