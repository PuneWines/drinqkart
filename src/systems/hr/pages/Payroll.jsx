import React, { useState, useEffect } from 'react';
import EmployeeOverviewModal from '../components/EmployeeOverviewModal';
import {
    Search, Users, Download, Eye, Calendar, DollarSign, ArrowUpRight, ChevronLeft, ChevronRight, Filter, Settings, FileSpreadsheet, Send, HelpCircle, UserX, Clock, Sliders, Play, CheckCircle2, RotateCcw, AlertTriangle, AlertCircle, FileText, Check, ChevronDown, RefreshCw, X, ShieldAlert, CheckCircle, Info, Lock, Columns, Bookmark, TrendingUp, Loader2, Pencil, Save, Edit, Printer, Building2, Wallet, CreditCard, ArrowUpDown, SlidersHorizontal, Sparkles
} from 'lucide-react';
import toast from 'react-hot-toast';
import { showConfirm } from '../../../context/DialogContext';
import * as XLSX from 'xlsx';
import { supabase } from '../lib/supabase';
import { useAuth } from '../../../context/AuthContext';
import { getPagePermission } from '../../../utils/permissionUtils';
import { isLeavePayable } from '../utils/leavePayable';
import { isValidPunchAfter6AM } from '../utils/punchFilter';

const Payroll = () => {
    const { user: authUser } = useAuth();
    const canModify = getPagePermission(authUser, 'hr', 'Payroll').canModify;
    const [activeTab, setActiveTab] = useState('salary');
    const [searchTerm, setSearchTerm] = useState('');
    // Tracks which month/year each dataset was last loaded for, to avoid refetching
    const loadedKeysRef = React.useRef({ payroll: null, history: null });
    const fetchRequestIdRef = React.useRef(0);
    const masterDataCacheRef = React.useRef(null);
    const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());

    // Month/year limits: past is unrestricted, future is capped at current month + MAX_FUTURE_MONTHS
    const MAX_FUTURE_MONTHS = 3;
    const nowForLimits = new Date();
    const realCurrentIdx = nowForLimits.getFullYear() * 12 + (nowForLimits.getMonth() + 1);
    const maxAllowedIdx = realCurrentIdx + MAX_FUTURE_MONTHS;
    const maxAllowedYear = Math.floor((maxAllowedIdx - 1) / 12);
    const yearOptions = Array.from({ length: maxAllowedYear - 2020 + 1 }, (_, i) => 2020 + i);
    const isFutureMonth = selectedYear * 12 + selectedMonth > realCurrentIdx;
    const [salaryData, setSalaryData] = useState({ headers: [], rows: [] });
    const [historyData, setHistoryData] = useState({ headers: [], rows: [] });
    const [holdData, setHoldData] = useState({ headers: [], rows: [] });
    const [hiddenColumns, setHiddenColumns] = useState(new Set(['RTO', 'Refferal Bonus', 'Seasonal Bonus']));
    const [showColumnDropdown, setShowColumnDropdown] = useState(false);
    const [selectedPayslip, setSelectedPayslip] = useState(null);
    const [sortOrder, setSortOrder] = useState('ASC');
    const [currentPage, setCurrentPage] = useState(1);
    const [selectedEmpIds, setSelectedEmpIds] = useState(new Set());

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [isSubmittingPayments, setIsSubmittingPayments] = useState(false);
    const [isSavingToDB, setIsSavingToDB] = useState(false);
    const [showSchemaModal, setShowSchemaModal] = useState(false);
    const [selectedShop, setSelectedShop] = useState('ALL');
    const [shopsList, setShopsList] = useState([]);
    const [shopFullNameMap, setShopFullNameMap] = useState({});
    const [showMarkAsPaidModal, setShowMarkAsPaidModal] = useState(false);
    const [pendingPaidRows, setPendingPaidRows] = useState([]);
    const [modalShopSelection, setModalShopSelection] = useState('');
    const [advanceMapState, setAdvanceMapState] = useState({});
    const [empPhotoMap, setEmpPhotoMap] = useState({});

    // Employee Overview Modal State (Attendance / Timecard / Timeline / Payslip / Learning)
    const [previewModal, setPreviewModal] = useState({
        isOpen: false,
        employee: null,
        month: new Date(),
        tab: 'timecard',
        loading: false
    });
    const [payrollRecordsModal, setPayrollRecordsModal] = useState([]);
    const [learningSubmissionModal, setLearningSubmissionModal] = useState(null);
    const [attendanceLogsModal, setAttendanceLogsModal] = useState([]);

    const fetchAttendanceLogsForModal = async (emp, month) => {
        try {
            const empIdStr = String(emp.id || emp.code || '').trim().toLowerCase();
            const empNameStr = String(emp.name || '').trim().toLowerCase();
            const year = month.getFullYear();
            const monthNum = month.getMonth() + 1;
            const startDate = `${year}-${String(monthNum).padStart(2, '0')}-01`;
            const lastDay = new Date(year, monthNum, 0).getDate();
            const endDate = `${year}-${String(monthNum).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

            const { data, error } = await supabase
                .from('hr_attendance_daily')
                .select('*')
                .gte('date', startDate)
                .lte('date', endDate);

            if (!error && data) {
                const filtered = data.filter(d => {
                    const idCol = String(d.employee_id || d.emp_id || '').trim().toLowerCase();
                    const nameCol = String(d.employee_name || d.name || '').trim().toLowerCase();
                    return (empIdStr && idCol.includes(empIdStr)) || (empNameStr && nameCol.includes(empNameStr));
                });
                setAttendanceLogsModal(filtered);
            } else {
                setAttendanceLogsModal([]);
            }
        } catch (e) {
            console.error('Error fetching attendance logs for modal:', e);
            setAttendanceLogsModal([]);
        }
    };

    const fetchEmployeePayrollForModal = async (emp) => {
        try {
            const empIdStr = String(emp.id || emp.code || '').trim().toLowerCase();
            const empNameStr = String(emp.name || '').trim().toLowerCase();

            const rawEmpId = String(emp.id || emp.code || '').trim();
            if (!rawEmpId) {
                setPayrollRecordsModal([]);
                return;
            }

            const { data, error } = await supabase
                .from('hr_management_payroll')
                .select('*')
                .eq('employee_id', rawEmpId);

            if (!error && data) {
                const filtered = data.filter(r => {
                    const idCol = String(r.employee_id || r.employee_code || '').trim().toLowerCase();
                    const nameCol = String(r.employee_name || r.name || '').trim().toLowerCase();
                    return (empIdStr && idCol.includes(empIdStr)) || (empNameStr && nameCol.includes(empNameStr));
                });
                setPayrollRecordsModal(filtered);
            } else {
                setPayrollRecordsModal([]);
            }
        } catch (e) {
            console.error('Error fetching payroll records for modal:', e);
            setPayrollRecordsModal([]);
        }
    };

    const fetchEmployeeLearningForModal = async (emp) => {
        try {
            const empIdStr = String(emp.id || emp.code || '').trim().toLowerCase();
            const empNameStr = String(emp.name || '').trim().toLowerCase();

            const { data, error } = await supabase
                .from('hr_learning_submissions')
                .select('*')
                .order('id', { ascending: false });

            if (!error && data) {
                const matched = data.find(s => {
                    const subEmpId = String(s.employee_id || '').trim().toLowerCase();
                    const subEmpName = String(s.employee || s.employee_name || '').trim().toLowerCase();
                    const matchId = empIdStr && subEmpId && (empIdStr === subEmpId || subEmpId.includes(empIdStr));
                    const matchName = empNameStr && subEmpName && (empNameStr === subEmpName || empNameStr.includes(subEmpName) || subEmpName.includes(empNameStr));
                    return matchId || matchName;
                });

                if (matched) {
                    let tasksArr = [];
                    if (typeof matched.tasks_data === 'string') {
                        try { tasksArr = JSON.parse(matched.tasks_data); } catch (e) { tasksArr = []; }
                    } else if (Array.isArray(matched.tasks_data)) {
                        tasksArr = matched.tasks_data;
                    } else if (Array.isArray(matched.tasks)) {
                        tasksArr = matched.tasks;
                    }
                    setLearningSubmissionModal({ ...matched, tasks: tasksArr });
                } else {
                    setLearningSubmissionModal(null);
                }
            } else {
                setLearningSubmissionModal(null);
            }
        } catch (e) {
            console.error('Error fetching learning submission for modal:', e);
            setLearningSubmissionModal(null);
        }
    };

    const openPreviewWindow = (row, initialTab = 'timecard') => {
        const empId = row[0]?.toString() || '';
        const empName = row[1]?.toString() || '';
        const empShop = row[24]?.toString() || row[2]?.toString() || '';
        const photo = row[25] || empPhotoMap[empId.toLowerCase()] || empPhotoMap[empName.toLowerCase()] || null;

        const empDoj = row[17] && row[17] !== '-' ? row[17] : null;

        const empObj = {
            id: empId,
            code: empId,
            name: empName,
            candidate_name: empName,
            joining_place: empShop,
            shop_name: empShop,
            designation: 'Staff',
            candidate_photo: photo,
            date_of_joining: empDoj
        };

        const modalMonth = new Date(selectedYear, selectedMonth - 1, 1);

        setPreviewModal({
            isOpen: true,
            employee: empObj,
            month: modalMonth,
            tab: initialTab,
            loading: false
        });
    };

    const PAYROLL_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycby1QHKttecIhZwoyh8-xo_wzqHgxIuFr9Tci8L803T1q0nKkjA1w26soUXSffkMY4E0sQ/exec';
    const SPREADSHEET_ID = '1lg8cvRaYHpnR75bWxHoh-a30-gGL94-_WAnE7Zue6r8';

    const monthNames = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
    ];

    // Helper to parse date strings nicely
    const formatDate = (dateStr) => {
        if (!dateStr) return '-';
        try {
            const d = new Date(dateStr);
            if (isNaN(d.getTime())) return dateStr;
            const day = String(d.getDate()).padStart(2, '0');
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const year = d.getFullYear();
            return `${day}-${month}-${year}`;
        } catch {
            return dateStr;
        }
    };

    // Helper to parse Google Sheets date/timestamps
    const parseTimestampToMonthYear = (ts) => {
        if (!ts) return { month: null, year: null };
        try {
            // First check if it matches YYYY-MM
            if (/^\d{4}-\d{2}$/.test(ts.toString().trim())) {
                const parts = ts.toString().split('-');
                return { month: parseInt(parts[1], 10), year: parseInt(parts[0], 10) };
            }
            // Check if it's a date string
            const d = new Date(ts);
            if (!isNaN(d.getTime())) {
                return { month: d.getMonth() + 1, year: d.getFullYear() };
            }
            // Split by common separators
            const parts = ts.toString().split(/[\/\-\s]/);
            if (parts.length >= 2) {
                let year = parseInt(parts[0], 10);
                let month = parseInt(parts[1], 10);
                if (year < 100) { // e.g. YY-MM-DD
                    year = 2000 + year;
                }
                if (year < 1000 && parts.length >= 3) {
                    year = parseInt(parts[2], 10);
                    month = parseInt(parts[1], 10);
                }
                return { month, year };
            }
        } catch (e) {
            // ignore
        }
        return { month: null, year: null };
    };

    // Helper to calculate advance/fix advance deduction for target period
    const getAdvanceDeductionForPeriod = (adv, targetYear, targetMonth) => {
        const apprAmount = Number(adv.approved_amount) || Number(adv.amount) || 0;
        const apprMonthlyDeduction = Number(adv.approved_monthly_deduction) || Number(adv.monthly_deduction) || 0;
        const currentRemaining = adv.remaining_amount !== null && adv.remaining_amount !== undefined
            ? Number(adv.remaining_amount)
            : apprAmount;

        if (apprAmount <= 0 || apprMonthlyDeduction <= 0 || currentRemaining <= 0) {
            return { remaining: currentRemaining, deduction: 0 };
        }

        const dateSource = adv.starting_month || adv.created_at;
        const dateInfo = parseTimestampToMonthYear(dateSource);
        if (!dateInfo.month || !dateInfo.year) return { remaining: currentRemaining, deduction: 0 };

        // Monthly Advance is locked strictly to its own month - never bleeds into past/future months
        const advType = (adv.type || '').toString().trim().toLowerCase();
        if (advType === 'monthly advance' || advType === 'advance') {
            if (dateInfo.year !== targetYear || dateInfo.month !== targetMonth) {
                return { remaining: currentRemaining, deduction: 0 };
            }
        }

        // Calculate months difference
        const startMonthsSinceEpoch = dateInfo.year * 12 + (dateInfo.month - 1);
        const targetMonthsSinceEpoch = targetYear * 12 + (targetMonth - 1);
        const monthsActive = targetMonthsSinceEpoch - startMonthsSinceEpoch;

        if (monthsActive < 0) {
            // Deduction hasn't started yet
            return { remaining: currentRemaining, deduction: 0 };
        }

        // Deduction for this month is the minimum of monthly deduction and remaining balance
        const currentDeduction = Math.min(apprMonthlyDeduction, currentRemaining);
        return { remaining: currentRemaining, deduction: currentDeduction };
    };

    const fetchShops = async () => {
        try {
            const { data } = await supabase.from('shop').select('shop_name, full_name').order('shop_name', { ascending: true });
            if (data) {
                setShopsList(data.map(s => s.shop_name));
                // Build a map: short name -> full name for payslip display
                const map = {};
                data.forEach(s => {
                    if (s.shop_name) {
                        map[s.shop_name] = s.full_name || s.shop_name;
                    }
                });
                setShopFullNameMap(map);
            }
        } catch (e) {
            console.error("Error fetching shops:", e);
        }
    };

    useEffect(() => {
        fetchShops();
    }, []);

    // Fetch dynamic payroll data from Supabase and Google Sheet advances
    const fetchPayrollData = async (forceRefresh = false) => {
        const reqId = ++fetchRequestIdRef.current;
        // Future months: attendance hasn't occurred, so skip all calculations/queries
        if (isFutureMonth) {
            setSalaryData(prev => ({ headers: prev.headers, rows: [] }));
            setHoldData(prev => ({ headers: prev.headers, rows: [] }));
            loadedKeysRef.current.payroll = `${selectedYear}-${selectedMonth}`;
            setError(null);
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
            const totalDays = 30; // Every employee has fixed monthly Total days = 30
            const startDateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-01`;
            const endDateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
            const monthStr = monthNames[selectedMonth - 1];

            const fetchAllPages = async (buildQuery, pageSize = 1000) => {
                const rows = [];
                let page = 0;
                while (true) {
                    if (reqId !== fetchRequestIdRef.current) return rows;
                    const { data, error } = await buildQuery().range(page * pageSize, (page + 1) * pageSize - 1);
                    if (error) throw error;
                    if (!data || data.length === 0) break;
                    rows.push(...data);
                    if (data.length < pageSize) break;
                    page++;
                }
                return rows;
            };

            const employeesPromise = (!forceRefresh && masterDataCacheRef.current)
                ? Promise.resolve(masterDataCacheRef.current)
                : supabase.from('hr_management_employees').select('*').then(({ data, error }) => {
                    if (error) throw error;
                    const list = data || [];
                    masterDataCacheRef.current = list;
                    return list;
                });

            const usersPromise = supabase
                .from('users')
                .select('employee_id, user_name, status')
                .then(({ data, error }) => {
                    if (error) {
                        console.warn('Could not fetch users in Payroll:', error);
                        return [];
                    }
                    return data || [];
                });

            const logsPromise = fetchAllPages(() =>
                supabase
                    .from('hr_management_attendance_logs')
                    .select('employee_id, employee_name, status, attendance_date')
                    .gte('attendance_date', startDateStr)
                    .lte('attendance_date', endDateStr)
                    .order('attendance_date', { ascending: true })
                    .order('id', { ascending: true })
            );

            const rostersPromise = fetchAllPages(() =>
                supabase
                    .from('hr_management_shift_roster')
                    .select('employee_id, date, shift_type')
                    .gte('date', startDateStr)
                    .lte('date', endDateStr)
                    .order('date', { ascending: true })
                    .order('id', { ascending: true })
            );

            const holidaysPromise = supabase
                .from('holidays')
                .select('holiday_date')
                .gte('holiday_date', startDateStr)
                .lte('holiday_date', endDateStr)
                .then(res => res)
                .catch(err => ({ data: [], error: err }));

            const advancesPromise = supabase
                .from('hr_management_advance_requests')
                .select('id, employee_id, status, type, created_at, starting_month, amount, monthly_deduction, approved_amount, approved_monthly_deduction, remaining_amount')
                .then(res => res)
                .catch(err => ({ data: [], error: err }));

            const leavesPromise = supabase
                .from('hr_management_leaves')
                .select('employee_id, from_date, to_date, leave_type, is_payable, status')
                .eq('status', 'Approved')
                .gte('to_date', startDateStr)
                .lte('from_date', endDateStr)
                .then(res => res)
                .catch(err => ({ data: [], error: err }));

            const payrollPromise = supabase
                .from('hr_management_payroll')
                .select('*')
                .eq('year', selectedYear)
                .eq('month', monthStr)
                .then(res => res)
                .catch(err => ({ data: [], error: err }));

            // Run all independent queries in parallel
            const [
                dbEmployees,
                dbUsers,
                dbLogs,
                dbRosters,
                holidaysRes,
                advancesRes,
                leavesRes,
                payrollRes
            ] = await Promise.all([
                employeesPromise,
                usersPromise,
                logsPromise,
                rostersPromise,
                holidaysPromise,
                advancesPromise,
                leavesPromise,
                payrollPromise
            ]);

            if (reqId !== fetchRequestIdRef.current) return;

            const dbHolidays = (!holidaysRes?.error && holidaysRes?.data) ? holidaysRes.data : [];

            // Build inactive lookups strictly based on Master Settings (users table)
            // Master Settings Active/Inactive control uses the `status` column ('active' / 'inactive')
            const inactiveEmpIds = new Set();
            const inactiveUserNames = new Set();

            (dbUsers || []).forEach(u => {
                const rawStatus = (u.status ?? (u.is_active === false ? 'inactive' : 'active')).toString().trim().toLowerCase();
                const isInactive = rawStatus === 'inactive' || rawStatus === 'disabled' || rawStatus === 'false' || rawStatus === '0';

                if (isInactive) {
                    const empId = (u.employee_id || u.emp_id || '').toString().trim().toLowerCase();
                    const uname = (u.user_name || u.username || '').toString().trim().toLowerCase();
                    if (empId) inactiveEmpIds.add(empId);
                    if (uname) inactiveUserNames.add(uname);
                }
            });

            // Temporary debug log for employee 1015
            const emp1015MasterUser = (dbUsers || []).find(u => String(u.employee_id || '').trim().toLowerCase() === '1015');
            const emp1015IsInactive = emp1015MasterUser
                ? (String(emp1015MasterUser.status || '').trim().toLowerCase() === 'inactive' || emp1015MasterUser.is_active === false)
                : false;
            // console.log({
            // employeeId: '1015',
            // masterUserFound: !!emp1015MasterUser,
            // masterStatus: emp1015MasterUser?.status,
            // isInactive: emp1015IsInactive,
            // excludedFromPayroll: emp1015IsInactive
            // });

            // Exact inactive check: Employee ID matching is primary and authoritative.
            // Fallback to exact normalized name matching ONLY if there is no employee ID.
            const isInactiveRecord = (id, name) => {
                const normId = id ? String(id).trim().toLowerCase() : '';
                if (normId && inactiveEmpIds.has(normId)) return true;

                if (!normId && name) {
                    const normName = String(name).trim().toLowerCase();
                    if (normName && inactiveUserNames.has(normName)) return true;
                }
                return false;
            };

            const photoMap = {};
            (dbEmployees || []).forEach(emp => {
                const details = emp.HR_SYSTEM_employee_data || {};
                const empId = emp.employee_id || details.employee_id;
                const empName = emp.name_as_per_aadhar || details.name_as_per_aadhar;
                if (empId && emp.candidate_photo) {
                    photoMap[String(empId).trim().toLowerCase()] = emp.candidate_photo;
                }
                if (empName && emp.candidate_photo) {
                    photoMap[String(empName).trim().toLowerCase()] = emp.candidate_photo;
                }
            });
            setEmpPhotoMap(photoMap);

            // Filter out inactive employees and employees who joined after the selected month
            const activeEmployees = (dbEmployees || []).filter(emp => {
                const details = emp.HR_SYSTEM_employee_data || {};
                const empId = emp.employee_id || details.employee_id;
                const empName = emp.name_as_per_aadhar || details.name_as_per_aadhar;

                if (isInactiveRecord(empId, empName)) {
                    return false;
                }

                const rawDoj = emp.date_of_joining || emp.doj || emp.joining_date || details.date_of_joining || details.doj || details.joining_date;
                if (rawDoj) {
                    const empDoj = String(rawDoj).slice(0, 10);
                    if (empDoj > endDateStr) {
                        return false;
                    }
                }
                return true;
            });

            const holidayDates = new Set((dbHolidays || []).map(h => (h.holiday_date || '').trim()).filter(Boolean));

            const getLocalDayOfWeek = (dateStr) => {
                if (!dateStr) return -1;
                const parts = dateStr.split('-');
                if (parts.length === 3) {
                    const year = parseInt(parts[0], 10);
                    const month = parseInt(parts[1], 10) - 1;
                    const day = parseInt(parts[2], 10);
                    return new Date(year, month, day).getDay();
                }
                return new Date(dateStr).getDay();
            };

            const parseMins = (t) => {
                if (!t || t === '-') return null;
                const s = String(t).trim();
                const ampm = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)/i);
                if (ampm) {
                    let h = parseInt(ampm[1], 10);
                    const m = parseInt(ampm[2], 10);
                    const mer = ampm[3].toUpperCase();
                    if (mer === 'PM' && h < 12) h += 12;
                    if (mer === 'AM' && h === 12) h = 0;
                    return h * 60 + m;
                }
                const m = s.match(/(\d{1,2}):(\d{2})/);
                return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
            };
            const attendanceMap = {};
            const autoPenaltyMap = {};
            // Compute automatic weekend (Fri/Sat/Sun) uninformed absence + late-minute penalty per employee
            try {
                const logsByEmpDate = new Map();
                (dbLogs || []).forEach(l => {
                    const eId = (l.employee_id || '').toString().trim().toLowerCase();
                    const eName = (l.employee_name || '').toString().trim().toLowerCase();
                    const d = (l.attendance_date || l.log_date || l.date || '').toString().slice(0, 10);
                    if (d) {
                        let rawT = l.punch_time || l.in_time || l.first_in || l.check_in || l.time || '';
                        if (!rawT && l.punch_log && l.punch_log !== '-') {
                            const validPunches = String(l.punch_log)
                                .split(/\s*\|\s*/)
                                .map(p => p.trim())
                                .filter(p => p && isValidPunchAfter6AM(p));
                            if (validPunches.length > 0) {
                                validPunches.sort((a, b) => (parseMins(a) ?? 9999) - (parseMins(b) ?? 9999));
                                rawT = validPunches[0];
                            }
                        }
                        const t = (rawT && isValidPunchAfter6AM(rawT)) ? rawT : '';
                        const dbLate = Number(l.late_minute ?? l.late_minutes ?? 0);
                        const st = String(l.status || '').trim().toUpperCase();
                        const isPresentOrOff = st === 'PRESENT' || st === 'P' || st === 'L' || st === 'LATE' || st === 'HD' || st === 'HALF DAY' || st === 'WO' || st.includes('WEEK') || st.includes('OFF');
                        if ((t || isPresentOrOff) && st !== 'A' && st !== 'ABSENT') {
                            [eId, eName].filter(Boolean).forEach(key => {
                                if (!logsByEmpDate.has(key)) logsByEmpDate.set(key, new Map());
                                const cur = logsByEmpDate.get(key).get(d);
                                const tMins = t ? parseMins(t) : null;
                                const curMins = cur?.punch ? parseMins(cur.punch) : null;
                                if (!cur || (tMins !== null && (curMins === null || tMins < curMins))) {
                                    logsByEmpDate.get(key).set(d, { punch: t || '10:00', lateMins: dbLate });
                                }
                            });
                        }
                    }
                });
                const rosterByEmpDate = new Map();
                (dbRosters || []).forEach(r => {
                    const k = (r.employee_id || '').toString().trim().toLowerCase();
                    const d = (r.date || r.roster_date || '').toString().slice(0, 10);
                    if (k && d) {
                        if (!rosterByEmpDate.has(k)) rosterByEmpDate.set(k, r);
                        rosterByEmpDate.set(`${k}|${d}`, r);
                    }
                });
                const leavesByEmp = new Map();
                ((leavesRes && leavesRes.data) || []).forEach(lv => {
                    const k = (lv.employee_id || '').toString().trim().toLowerCase();
                    if (k) {
                        if (!leavesByEmp.has(k)) leavesByEmp.set(k, []);
                        leavesByEmp.get(k).push(lv);
                    }
                });
                const holidayDates = new Set(
                    (dbHolidays || []).map(h => (h.holiday_date || h.date || '').toString().slice(0, 10)).filter(Boolean)
                );
                const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
                const todayStr = new Date().toISOString().slice(0, 10);
                (dbEmployees || []).forEach(emp => {
                    const k = (emp.employee_id || '').toString().trim().toLowerCase();
                    const n = (emp.name_as_per_aadhar || '').toString().trim().toLowerCase();
                    const empLogs = (k && logsByEmpDate.get(k)?.size ? logsByEmpDate.get(k) : null)
                        || (n && logsByEmpDate.get(n)?.size ? logsByEmpDate.get(n) : null)
                        || new Map();
                    let totalLateMins = 0;
                    let weekendPenalty = 0;
                    const empLeaves = leavesByEmp.get(k) || leavesByEmp.get(n) || [];
                    for (let day = 1; day <= daysInMonth; day++) {
                        const dt = new Date(selectedYear, selectedMonth - 1, day);
                        const dStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                        if (dStr > todayStr) break;
                        const roster = rosterByEmpDate.get(`${k}|${dStr}`);
                        const fallbackRoster = rosterByEmpDate.get(k);
                        const rosterStatus = String(roster?.status || roster?.shift || '').toLowerCase();
                        const isOff = rosterStatus.includes('week') || rosterStatus.includes('off');
                        const logEntry = empLogs.get(dStr);
                        if (logEntry && !isOff) {
                            const pMins = parseMins(logEntry.punch);
                            const schedRaw = roster?.start_time || roster?.in_time || fallbackRoster?.start_time || fallbackRoster?.in_time || '10:00';
                            const rMins = parseMins(schedRaw);
                            if (pMins !== null && rMins !== null && pMins > rMins + 10) {
                                totalLateMins += pMins - (rMins + 10);
                            }
                        } else if (!logEntry && [5, 6, 0].includes(dt.getDay()) && !isOff && !holidayDates.has(dStr)) {
                            const hasLeave = empLeaves.some(lv => dStr >= String(lv.from_date).slice(0, 10) && dStr <= String(lv.to_date).slice(0, 10));
                            if (!hasLeave) weekendPenalty += 4;
                        }
                    }
                    const totalAuto = Math.floor(totalLateMins / 240) * 0.5 + weekendPenalty;
                    if (k) autoPenaltyMap[k] = totalAuto;
                    if (n) autoPenaltyMap[n] = totalAuto;
                });
            } catch (e) {
                console.warn('Auto penalty calculation skipped:', e);
            }
            const unmatchedMap = {};

            // Build matching sets for employee_id and employee_name exclusively for ACTIVE employees
            const verifiedIds = new Set();
            const empIdToKeyMap = {};
            const empDojMap = {};
            (activeEmployees || []).forEach(e => {
                const code = e.employee_id?.toString().trim().toLowerCase();
                const name = e.name_as_per_aadhar?.toString().trim().toLowerCase();
                const rawDoj = e.date_of_joining || e.doj || e.joining_date;
                const dojStr = rawDoj ? (rawDoj.includes('T') ? rawDoj.split('T')[0] : rawDoj.substring(0, 10)) : null;

                if (code) {
                    const cleanCode = code.replace(/^0+/, '');
                    verifiedIds.add(code);
                    if (cleanCode) verifiedIds.add(cleanCode);
                    empIdToKeyMap[code] = code;
                    if (cleanCode) empIdToKeyMap[cleanCode] = code;
                    if (dojStr) {
                        empDojMap[code] = dojStr;
                        if (cleanCode) empDojMap[cleanCode] = dojStr;
                    }
                }
                if (name) {
                    verifiedIds.add(name);
                    if (code) empIdToKeyMap[name] = code;
                    if (dojStr) empDojMap[name] = dojStr;
                }
            });

            // Map all dbEmployees into empIdToKeyMap so any inactive punches match a key and can be skipped
            const allEmpIdToKeyMap = {};
            (dbEmployees || []).forEach(e => {
                const code = e.employee_id?.toString().trim().toLowerCase();
                const name = e.name_as_per_aadhar?.toString().trim().toLowerCase();
                if (code) allEmpIdToKeyMap[code] = code;
                if (name && code) allEmpIdToKeyMap[name] = code;
            });

            // Map roster off-days (Weekly Off / Day Off) per employee key and date
            const rosterOffDaysMap = {};
            (dbRosters || []).forEach(r => {
                const empId = r.employee_id?.toString().trim();
                if (!empId) return;
                const empIdLower = empId.toLowerCase();
                const cleanEmpId = empIdLower.replace(/^0+/, '');
                if (isInactiveRecord(empId) || isInactiveRecord(empIdLower)) return;
                const matchedKey = empIdToKeyMap[empIdLower] || empIdToKeyMap[cleanEmpId] || empIdLower;
                if (isInactiveRecord(matchedKey)) return;

                const empDoj = empDojMap[matchedKey] || empDojMap[empIdLower] || empDojMap[cleanEmpId];
                if (empDoj && r.date < empDoj) return;

                const sType = r.shift_type?.toString().trim().toLowerCase() || '';
                if (sType === 'weekly off' || sType === 'wo' || sType === 'weeklyoff' || sType === 'day off' || sType === 'do' || sType === 'dayoff' || sType === 'off') {
                    if (!rosterOffDaysMap[matchedKey]) rosterOffDaysMap[matchedKey] = new Set();
                    rosterOffDaysMap[matchedKey].add(r.date);
                    if (cleanEmpId) {
                        if (!rosterOffDaysMap[cleanEmpId]) rosterOffDaysMap[cleanEmpId] = new Set();
                        rosterOffDaysMap[cleanEmpId].add(r.date);
                    }
                }
            });

            // Track logged dates per employee key to prevent duplicate roster addition
            const loggedDatesMap = {};

            const empDailyLogs = {};

            (dbLogs || []).forEach(log => {
                const empId = log.employee_id?.toString().trim();
                const empName = log.employee_name?.toString().trim();
                if (!empId && !empName) return;

                const empIdLower = empId ? empId.toLowerCase() : '';
                const empNameLower = empName ? empName.toLowerCase() : '';
                const matchedKey = empIdToKeyMap[empIdLower] || empIdToKeyMap[empNameLower] || empIdLower || empNameLower;

                const empDoj = empDojMap[matchedKey] || empDojMap[empIdLower] || empDojMap[empNameLower];
                const isBeforeJoining = Boolean(empDoj && log.attendance_date < empDoj);

                const allMatchedKey = allEmpIdToKeyMap[empIdLower] || allEmpIdToKeyMap[empNameLower] || empIdLower || empNameLower;
                const isInactiveLog =
                    isInactiveRecord(empId, empName) ||
                    isInactiveRecord(empIdLower, empNameLower) ||
                    isInactiveRecord(matchedKey) ||
                    isInactiveRecord(allMatchedKey);

                if (isInactiveLog || isBeforeJoining) {
                    return;
                }

                const dateStr = (log.attendance_date || '').trim();
                if (!dateStr) return;

                const isVerified = verifiedIds.has(empIdLower) || verifiedIds.has(empNameLower);
                const finalKey = isVerified ? matchedKey : (empId || empName);

                if (!empDailyLogs[finalKey]) {
                    empDailyLogs[finalKey] = {
                        isVerified,
                        empId: empId || finalKey,
                        empName: log.employee_name || empName || 'Unmatched Employee',
                        dates: {}
                    };
                }

                if (!empDailyLogs[finalKey].dates[dateStr]) {
                    empDailyLogs[finalKey].dates[dateStr] = [];
                }
                empDailyLogs[finalKey].dates[dateStr].push(log.status?.toString().trim().toLowerCase() || '');
            });

            Object.keys(empDailyLogs).forEach(empKey => {
                const empInfo = empDailyLogs[empKey];
                const isVerified = empInfo.isVerified;

                if (isVerified) {
                    if (!attendanceMap[empKey]) {
                        attendanceMap[empKey] = { present: 0, absent: 0, hasFriday: false, hasSaturday: false, hasSunday: false };
                    }
                } else {
                    if (!unmatchedMap[empKey]) {
                        unmatchedMap[empKey] = {
                            id: empInfo.empId,
                            name: empInfo.empName,
                            present: 0,
                            absent: 0,
                            hasFriday: false,
                            hasSaturday: false,
                            hasSunday: false
                        };
                    }
                }

                loggedDatesMap[empKey] = loggedDatesMap[empKey] || new Set();

                Object.keys(empInfo.dates).forEach(dateStr => {
                    loggedDatesMap[empKey].add(dateStr);
                    const statuses = empInfo.dates[dateStr];
                    const isHolidayDate = holidayDates.has(dateStr);

                    const isRosterOffDate = Boolean(
                        (rosterOffDaysMap[empKey] && rosterOffDaysMap[empKey].has(dateStr)) ||
                        (rosterOffDaysMap[empKey.replace(/^0+/, '')] && rosterOffDaysMap[empKey.replace(/^0+/, '')].has(dateStr)) ||
                        (empInfo.empId && rosterOffDaysMap[empInfo.empId.toLowerCase()] && rosterOffDaysMap[empInfo.empId.toLowerCase()].has(dateStr)) ||
                        (empInfo.empId && rosterOffDaysMap[empInfo.empId.toLowerCase().replace(/^0+/, '')] && rosterOffDaysMap[empInfo.empId.toLowerCase().replace(/^0+/, '')].has(dateStr))
                    );

                    const isFullPresent = isHolidayDate || isRosterOffDate || statuses.some(s =>
                        s === 'present' || s === 'late' || s === 'weekly off' || s === 'day off' || s === 'wo' || s === 'do' || s === 'holiday'
                    );
                    const isHalfDay = !isFullPresent && statuses.some(s => s === 'half day');
                    const isAbsent = !isFullPresent && !isHalfDay && statuses.some(s => s === 'absent');

                    const dayOfWeek = getLocalDayOfWeek(dateStr);
                    const isFriday = dayOfWeek === 5;
                    const isSaturday = dayOfWeek === 6;
                    const isSunday = dayOfWeek === 0;

                    if (isVerified) {
                        if (isFullPresent) {
                            attendanceMap[empKey].present += 1;
                            if (isFriday && !isHolidayDate) attendanceMap[empKey].hasFriday = true;
                            if (isSaturday && !isHolidayDate) attendanceMap[empKey].hasSaturday = true;
                            if (isSunday && !isHolidayDate) attendanceMap[empKey].hasSunday = true;
                        } else if (isHalfDay) {
                            attendanceMap[empKey].present += 0.5;
                            if (isFriday && !isHolidayDate) attendanceMap[empKey].hasFriday = true;
                            if (isSaturday && !isHolidayDate) attendanceMap[empKey].hasSaturday = true;
                            if (isSunday && !isHolidayDate) attendanceMap[empKey].hasSunday = true;
                        } else if (isAbsent && !isHolidayDate) {
                            attendanceMap[empKey].absent++;
                        }
                    } else {
                        if (isFullPresent) {
                            unmatchedMap[empKey].present += 1;
                            if (isFriday && !isHolidayDate) unmatchedMap[empKey].hasFriday = true;
                            if (isSaturday && !isHolidayDate) unmatchedMap[empKey].hasSaturday = true;
                            if (isSunday && !isHolidayDate) unmatchedMap[empKey].hasSunday = true;
                        } else if (isHalfDay) {
                            unmatchedMap[empKey].present += 0.5;
                            if (isFriday && !isHolidayDate) unmatchedMap[empKey].hasFriday = true;
                            if (isSaturday && !isHolidayDate) unmatchedMap[empKey].hasSaturday = true;
                            if (isSunday && !isHolidayDate) unmatchedMap[empKey].hasSunday = true;
                        } else if (isAbsent && !isHolidayDate) {
                            unmatchedMap[empKey].absent++;
                        }
                    }
                });
            });

            // Process Roster Weekly Off / Day Off for dates where no punch log overrides it
            (dbRosters || []).forEach(r => {
                const empId = r.employee_id?.toString().trim();
                if (!empId) return;
                const empIdLower = empId.toLowerCase();
                if (isInactiveRecord(empId) || isInactiveRecord(empIdLower)) return;
                const matchedKey = empIdToKeyMap[empIdLower] || empIdLower;
                if (isInactiveRecord(matchedKey)) return;

                const empDoj = empDojMap[matchedKey] || empDojMap[empIdLower];
                if (empDoj && r.date < empDoj) return;

                const sType = r.shift_type?.toString().trim().toLowerCase() || '';

                if (sType === 'weekly off' || sType === 'wo' || sType === 'day off' || sType === 'do' || sType === 'off') {
                    // Check if date was already logged in attendance_logs
                    if (!loggedDatesMap[matchedKey]) loggedDatesMap[matchedKey] = new Set();
                    if (!loggedDatesMap[matchedKey].has(r.date)) {
                        loggedDatesMap[matchedKey].add(r.date);
                        const dayOfWeek = getLocalDayOfWeek(r.date);
                        const isFriday = dayOfWeek === 5;
                        const isSaturday = dayOfWeek === 6;
                        const isSunday = dayOfWeek === 0;

                        if (verifiedIds.has(empIdLower)) {
                            if (!attendanceMap[matchedKey]) {
                                attendanceMap[matchedKey] = { present: 0, absent: 0, hasFriday: false, hasSaturday: false, hasSunday: false };
                            }
                            attendanceMap[matchedKey].present++;
                            if (isFriday) attendanceMap[matchedKey].hasFriday = true;
                            if (isSaturday) attendanceMap[matchedKey].hasSaturday = true;
                            if (isSunday) attendanceMap[matchedKey].hasSunday = true;
                        } else {
                            if (!unmatchedMap[empId]) {
                                unmatchedMap[empId] = {
                                    id: empId,
                                    name: 'Unmatched Employee',
                                    present: 0,
                                    absent: 0,
                                    hasFriday: false,
                                    hasSaturday: false,
                                    hasSunday: false
                                };
                            }
                            unmatchedMap[empId].present++;
                            if (isFriday) unmatchedMap[empId].hasFriday = true;
                            if (isSaturday) unmatchedMap[empId].hasSaturday = true;
                            if (isSunday) unmatchedMap[empId].hasSunday = true;
                        }
                    }
                }
            });

            // Process unpunched Holidays for active employees (1.0 day per holiday >= DOJ and <= today)
            const todayIso = new Date().toISOString().split('T')[0];
            activeEmployees.forEach(emp => {
                const empId = emp.employee_id?.toString().trim() || '';
                const empIdLower = empId.toLowerCase();
                const empNameLower = (emp.name_as_per_aadhar || '').toLowerCase();
                const matchedKey = empIdToKeyMap[empIdLower] || empIdToKeyMap[empNameLower] || empIdLower || empNameLower;
                if (!matchedKey || isInactiveRecord(matchedKey)) return;

                const empDoj = empDojMap[matchedKey] || empDojMap[empIdLower] || (emp.date_of_joining ? String(emp.date_of_joining).slice(0, 10) : '');
                if (!loggedDatesMap[matchedKey]) loggedDatesMap[matchedKey] = new Set();

                holidayDates.forEach(hDate => {
                    if (hDate > todayIso) return;
                    if (empDoj && hDate < empDoj) return;
                    if (loggedDatesMap[matchedKey].has(hDate)) return;

                    loggedDatesMap[matchedKey].add(hDate);
                    if (!attendanceMap[matchedKey]) {
                        attendanceMap[matchedKey] = { present: 0, absent: 0, hasFriday: false, hasSaturday: false, hasSunday: false };
                    }
                    attendanceMap[matchedKey].present += 1;
                });
            });

            // Process Company Holidays for dates where no punch log overrides it
            const now = new Date();
            const currentYear = now.getFullYear();
            const currentMonth = now.getMonth() + 1;
            const isCurrentMonth = selectedYear === currentYear && selectedMonth === currentMonth;
            const todayStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

            holidayDates.forEach(hDate => {
                const isElapsed = isCurrentMonth ? hDate <= todayStr : hDate <= endDateStr;
                if (!isElapsed) return;

                (activeEmployees || []).forEach(emp => {
                    const empId = emp.employee_id?.toString().trim();
                    const empName = emp.name_as_per_aadhar?.toString().trim();
                    const empIdLower = empId ? empId.toLowerCase() : '';
                    const empNameLower = empName ? empName.toLowerCase() : '';
                    const matchedKey = empIdToKeyMap[empIdLower] || empIdToKeyMap[empNameLower] || empIdLower || empNameLower;

                    if (isInactiveRecord(empId, empName) || isInactiveRecord(matchedKey)) return;

                    const rawDoj = emp.date_of_joining || emp.doj || emp.joining_date;
                    const empDoj = rawDoj ? (rawDoj.includes('T') ? rawDoj.split('T')[0] : rawDoj.substring(0, 10)) : null;
                    if (empDoj && hDate < empDoj) return;

                    if (!loggedDatesMap[matchedKey]) loggedDatesMap[matchedKey] = new Set();

                    if (!loggedDatesMap[matchedKey].has(hDate)) {
                        loggedDatesMap[matchedKey].add(hDate);

                        if (!attendanceMap[matchedKey]) {
                            attendanceMap[matchedKey] = { present: 0, absent: 0, hasFriday: false, hasSaturday: false, hasSunday: false };
                        }
                        attendanceMap[matchedKey].present += 1;
                    }
                });

                Object.keys(unmatchedMap).forEach(unKey => {
                    if (!loggedDatesMap[unKey]) loggedDatesMap[unKey] = new Set();
                    if (!loggedDatesMap[unKey].has(hDate)) {
                        loggedDatesMap[unKey].add(hDate);
                        unmatchedMap[unKey].present += 1;
                    }
                });
            });

            // Clamp attendance to total calendar days in the month
            Object.keys(attendanceMap).forEach(k => {
                attendanceMap[k].present = Math.min(daysInMonth, attendanceMap[k].present);
            });
            Object.keys(unmatchedMap).forEach(k => {
                unmatchedMap[k].present = Math.min(daysInMonth, unmatchedMap[k].present);
            });

            // 3. Fetch advances from Supabase advance_requests table
            const advanceMap = {};
            try {
                const { data: dbAdvances, error: advError } = advancesRes || {};
                if (advError) throw advError;

                (dbAdvances || []).forEach(adv => {
                    const empId = adv.employee_id?.toString().trim().toLowerCase();
                    const status = adv.status?.toString().trim().toLowerCase();
                    if (!empId || (status !== 'approved' && status !== 'received')) return;

                    const type = adv.type?.toString().trim().toLowerCase();

                    if (!advanceMap[empId]) {
                        advanceMap[empId] = {
                            advanceDeduction: 0,
                            fixedAdvanceAmount: 0,
                            fixedAdvanceDeduction: 0,
                            breakageDeduction: 0,
                            medicalDeduction: 0,
                            advancesList: []
                        };
                    }

                    const { deduction } = getAdvanceDeductionForPeriod(adv, selectedYear, selectedMonth);

                    if (type === 'advance' || type === 'monthly advance') {
                        advanceMap[empId].advanceDeduction += deduction;
                        advanceMap[empId].advancesList.push({ adv, deduction });
                    } else if (type === 'breakage' || type === 'breakage amount') {
                        advanceMap[empId].breakageDeduction += deduction;
                        advanceMap[empId].advancesList.push({ adv, deduction });
                    } else if (type === 'medical' || type === 'medical amount') {
                        advanceMap[empId].medicalDeduction += deduction;
                        advanceMap[empId].advancesList.push({ adv, deduction });
                    } else if (type === 'fix advance' || type === 'fixed advance' || type === 'fixed advanced' || type === 'fixed amount') {
                        const apprAmount = Number(adv.approved_amount) || Number(adv.amount) || 0;
                        advanceMap[empId].fixedAdvanceAmount += apprAmount;
                        advanceMap[empId].fixedAdvanceDeduction += deduction;
                    }
                });
                setAdvanceMapState(advanceMap);
            } catch (e) {
                console.error("Failed to load advances from Supabase:", e);
            }

            // 3a. Fetch approved payable leaves from Supabase hr_management_leaves table
            const payableLeavesMap = {};
            try {
                const { data: dbLeaves, error: leavesError } = leavesRes || {};

                if (!leavesError && dbLeaves) {
                    dbLeaves.forEach(leave => {
                        const empId = leave.employee_id?.toString().trim().toLowerCase();
                        if (!empId) return;

                        // Check payable status: Exclude Non-Payable (Loss of Pay / Unpaid Leave)
                        // Check payable status strictly based on is_payable property:
                        // "Payable" (or "Paid", "Paid Leave", "Sick Leave", "Payable Leave") is included (+1.0 day/day).
                        // "Non Payable", "Unpaid", "Loss of Pay" status is excluded (+0.0 day).
                        const status = leave.status?.toString().trim().toLowerCase();
                        if (status !== 'approved') return;

                        // Shared rule: skip non-payable / unpaid / loss of pay leaves
                        if (!isLeavePayable(leave)) return;

                        // Calculate overlapping days within the selected month
                        const leaveFrom = new Date(leave.from_date);
                        const leaveTo = new Date(leave.to_date);
                        const monthStart = new Date(startDateStr);
                        const monthEnd = new Date(endDateStr);

                        const overlapStart = leaveFrom > monthStart ? leaveFrom : monthStart;
                        const overlapEnd = leaveTo < monthEnd ? leaveTo : monthEnd;

                        if (overlapEnd >= overlapStart) {
                            const diffDays = Math.ceil((overlapEnd - overlapStart) / (1000 * 60 * 60 * 24)) + 1;
                            payableLeavesMap[empId] = (payableLeavesMap[empId] || 0) + diffDays;
                        }
                    });
                }
            } catch (e) {
                console.error("Failed to load approved leaves from Supabase:", e);
            }

            // 3b. Fetch saved payroll overrides from Supabase
            const payrollMap = {};
            try {
                const { data: dbPayroll, error: payrollError } = payrollRes || {};

                if (payrollError) throw payrollError;

                (dbPayroll || []).forEach(record => {
                    const code = record.employee_id?.toString().trim().toLowerCase();
                    if (code) {
                        payrollMap[code] = record;
                    }
                });
            } catch (e) {
                console.error("Failed to load saved payroll records from Supabase:", e);
            }


            // 4. Build data rows
            const headers = [
                'Name',
                'Salary',
                'Total days',
                'Attendance',
                'Extra Days',
                'Deduction',
                'Penalty',
                'Basic salary',
                'Monthly Advance',
                'Fixed Advance',
                'Brakeges',
                'Medical',
                'RTO',
                'Seasonal Bonus',
                'Refferal Bonus',
                'Way Off',
                'Final Salary',
                'Action'
            ];

            const verifiedRows = activeEmployees.map(emp => {
                const empId = emp.employee_id?.toString().trim() || '-';
                const name = emp.name_as_per_aadhar || '-';
                const doj = emp.date_of_joining ? formatDate(emp.date_of_joining) : '-';

                const empIdLower = empId.toLowerCase();
                const empNameLower = name.toLowerCase();
                const matchedKey = empIdToKeyMap[empIdLower] || empIdToKeyMap[empNameLower] || empIdLower || empNameLower;

                const att = attendanceMap[matchedKey] || attendanceMap[empIdLower] || attendanceMap[empNameLower] || { present: 0, absent: 0, hasFriday: false, hasSaturday: false, hasSunday: false };
                const originalPresent = att.present;

                // Load saved overrides from hr_management_payroll if present
                const savedPayroll = payrollMap[matchedKey] || payrollMap[empIdLower] || payrollMap[empNameLower];

                const salary = (savedPayroll && savedPayroll.salary !== null && savedPayroll.salary !== undefined)
                    ? Number(savedPayroll.salary)
                    : (Number(emp.salary) || 0);

                const extraDays = (savedPayroll && savedPayroll.extra_days !== null && savedPayroll.extra_days !== undefined)
                    ? Number(savedPayroll.extra_days)
                    : ((att.hasFriday && att.hasSaturday && att.hasSunday) ? 2 : 0);

                const breakageDeduction = (savedPayroll && Number(savedPayroll.breakage_deduction) > 0) ? Number(savedPayroll.breakage_deduction) : ((advanceMap[empIdLower] || {}).breakageDeduction || 0);
                const medicalDeduction = (savedPayroll && Number(savedPayroll.medical_deduction) > 0) ? Number(savedPayroll.medical_deduction) : ((advanceMap[empIdLower] || {}).medicalDeduction || 0);
                const rtoDeduction = savedPayroll ? (Number(savedPayroll.rto_deduction) || 0) : 0;
                const seasonalBonus = savedPayroll ? (Number(savedPayroll.seasonal_bonus) || 0) : 0;
                const referralBonus = savedPayroll ? (Number(savedPayroll.referral_bonus) || 0) : 0;
                const wayOff = savedPayroll ? (Number(savedPayroll.way_off) || Number(savedPayroll.way_off_deduction) || 0) : 0;

                const leaveDays = (payableLeavesMap[matchedKey] || 0) || (payableLeavesMap[empIdLower] || 0) || (payableLeavesMap[empNameLower] || 0);
                const present = originalPresent + leaveDays;

                const adv = advanceMap[matchedKey] || advanceMap[empIdLower] || advanceMap[empNameLower] || { advanceDeduction: 0, fixedAdvanceAmount: 0, fixedAdvanceDeduction: 0 };
                const isPaidRecord = savedPayroll?.status?.toString().toLowerCase().trim() === 'paid';
                const hasSavedAdvance =
                    savedPayroll &&
                    savedPayroll.advance_deduction !== null &&
                    savedPayroll.advance_deduction !== undefined;
                const advDeduction = isPaidRecord
                    ? (Number(savedPayroll.advance_deduction) || 0)
                    : (hasSavedAdvance
                        ? Number(savedPayroll.advance_deduction)
                        : (adv.advanceDeduction > 0 ? adv.advanceDeduction : 0));

                const fixedAdvBalance = adv.fixedAdvanceAmount || (savedPayroll ? Number(savedPayroll.fixed_advance) || Number(savedPayroll.fixed_advance_amount) || 0 : 0);

                const penaltyDays = (savedPayroll && savedPayroll.penalty_days !== null && savedPayroll.penalty_days !== undefined)
                    ? Number(savedPayroll.penalty_days) || 0
                    : 0;
                const hasSavedDeduction =
                    savedPayroll &&
                    savedPayroll.deduction_days !== null &&
                    savedPayroll.deduction_days !== undefined;
                const deductionDays = isPaidRecord
                    ? (Number(savedPayroll?.deduction_days) || 0)
                    : (hasSavedDeduction
                        ? Number(savedPayroll.deduction_days)
                        : (present > 0 ? (autoPenaltyMap[matchedKey] || autoPenaltyMap[empIdLower] || 0) : 0));

                const dailyRate = totalDays > 0 ? salary / totalDays : 0;
                const calculatedProrated = Math.round(dailyRate * Math.max(0, present + extraDays));
                const deductionPenaltyAmount = Math.round(dailyRate * (deductionDays + penaltyDays));
                const hasAttendanceChanged = Boolean(
                    savedPayroll &&
                    savedPayroll.total_present !== null &&
                    savedPayroll.total_present !== undefined &&
                    Number(savedPayroll.total_present) !== present
                );
                const proratedSalary = (!isPaidRecord && hasAttendanceChanged)
                    ? calculatedProrated
                    : (savedPayroll && savedPayroll.prorated_salary !== null && savedPayroll.prorated_salary !== undefined)
                        ? Number(savedPayroll.prorated_salary)
                        : calculatedProrated;

                const netSalary = Math.round(Math.max(0, proratedSalary - deductionPenaltyAmount - breakageDeduction - medicalDeduction - rtoDeduction + seasonalBonus + referralBonus - advDeduction + wayOff));

                return [
                    empId,                     // 0: Emp ID
                    name,                      // 1: Name
                    salary,                    // 2: Basic salary
                    totalDays,                 // 3: Total days
                    present,                   // 4: Attendance
                    extraDays,                 // 5: Extra Days
                    proratedSalary,            // 6: Basic salary 
                    advDeduction,              // 7: Monthly Advance
                    fixedAdvBalance,           // 8: Fixed Advance (NON-EDITABLE)
                    breakageDeduction,         // 9: Brakeges
                    medicalDeduction,          // 10: Medical
                    rtoDeduction,              // 11: RTO
                    seasonalBonus,             // 12: Seasonal Bonus
                    referralBonus,             // 13: Refferal Bonus
                    wayOff,                    // 14: Way Off
                    netSalary,                 // 15: Final Salary
                    true,                      // 16: isVerified (Verified employee from master table)
                    doj,                       // 17: Date of joining
                    originalPresent,           // 18: originalPresent
                    extraDays,                 // 19: originalExtra
                    emp.mobile_no || '',       // 20: mobile_no
                    emp.current_account_no || '', // 21: current_account_no
                    emp.ifsc_code || '',       // 22: ifsc_code
                    emp.beneficiary_name || '', // 23: beneficiary_name
                    emp.joining_company_name || '', // 24: shop_name
                    emp.candidate_photo || null, // 25: candidate_photo
                    penaltyDays,               // 26: Penalty (days)
                    deductionDays              // 27: Deduction (days)
                ];
            });

            const unmatchedRows = Object.values(unmatchedMap)
                .filter(emp => !isInactiveRecord(emp.id, emp.name))
                .map(emp => {
                    const empIdLower = emp.id.toLowerCase();
                    const savedPayroll = payrollMap[empIdLower];

                    const breakageDeduction = (savedPayroll && Number(savedPayroll.breakage_deduction) > 0) ? Number(savedPayroll.breakage_deduction) : ((advanceMap[empIdLower] || {}).breakageDeduction || 0);
                    const medicalDeduction = (savedPayroll && Number(savedPayroll.medical_deduction) > 0) ? Number(savedPayroll.medical_deduction) : ((advanceMap[empIdLower] || {}).medicalDeduction || 0);
                    const rtoDeduction = savedPayroll ? (Number(savedPayroll.rto_deduction) || 0) : 0;
                    const seasonalBonus = savedPayroll ? (Number(savedPayroll.seasonal_bonus) || 0) : 0;
                    const referralBonus = savedPayroll ? (Number(savedPayroll.referral_bonus) || 0) : 0;
                    const wayOff = savedPayroll ? (Number(savedPayroll.way_off) || Number(savedPayroll.way_off_deduction) || 0) : 0;

                    const present = emp.present + (payableLeavesMap[empIdLower] || 0);
                    const extraDays = (savedPayroll && savedPayroll.extra_days !== null && savedPayroll.extra_days !== undefined)
                        ? Number(savedPayroll.extra_days)
                        : ((emp.hasFriday && emp.hasSaturday && emp.hasSunday) ? 2 : 0);

                    const salary = (savedPayroll && savedPayroll.salary !== null && savedPayroll.salary !== undefined)
                        ? Number(savedPayroll.salary)
                        : 0;

                    const adv = advanceMap[empIdLower] || { advanceDeduction: 0, fixedAdvanceAmount: 0, fixedAdvanceDeduction: 0 };
                    const isPaidRecord = savedPayroll?.status?.toString().toLowerCase().trim() === 'paid';
                    const hasSavedAdvance =
                        savedPayroll &&
                        savedPayroll.advance_deduction !== null &&
                        savedPayroll.advance_deduction !== undefined;
                    const advDeduction = isPaidRecord
                        ? (Number(savedPayroll.advance_deduction) || 0)
                        : (hasSavedAdvance
                            ? Number(savedPayroll.advance_deduction)
                            : (adv.advanceDeduction > 0 ? adv.advanceDeduction : 0));

                    const fixedAdvBalance = adv.fixedAdvanceAmount || (savedPayroll ? Number(savedPayroll.fixed_advance) || Number(savedPayroll.fixed_advance_amount) || 0 : 0);

                    const penaltyDays = (savedPayroll && savedPayroll.penalty_days !== null && savedPayroll.penalty_days !== undefined)
                        ? Number(savedPayroll.penalty_days) || 0
                        : 0;
                    const hasSavedDeduction =
                        savedPayroll &&
                        savedPayroll.deduction_days !== null &&
                        savedPayroll.deduction_days !== undefined;
                    const deductionDays = (isPaidRecord || hasSavedDeduction)
                        ? (Number(savedPayroll?.deduction_days) || 0)
                        : 0;

                    const dailyRate = totalDays > 0 ? salary / totalDays : 0;
                    const calculatedProrated = Math.round(dailyRate * Math.max(0, present + extraDays));
                    const deductionPenaltyAmount = Math.round(dailyRate * (deductionDays + penaltyDays));
                    const hasAttendanceChanged = Boolean(
                        savedPayroll &&
                        savedPayroll.total_present !== null &&
                        savedPayroll.total_present !== undefined &&
                        Number(savedPayroll.total_present) !== present
                    );
                    const savedProrated = savedPayroll ? Number(savedPayroll.prorated_salary) : null;
                    const proratedSalary = (!isPaidRecord && hasAttendanceChanged)
                        ? calculatedProrated
                        : ((savedProrated !== null && savedProrated !== undefined && savedPayroll) ? savedProrated : calculatedProrated);
                    const unmatchedNetSalary = Math.round(Math.max(0, proratedSalary - deductionPenaltyAmount - breakageDeduction - medicalDeduction - rtoDeduction + seasonalBonus + referralBonus - advDeduction + wayOff));

                    return [
                        emp.id,                    // 0: Emp ID
                        emp.name,                  // 1: Name
                        salary,                    // 2: Basic salary
                        totalDays,                 // 3: Total days
                        present,                   // 4: Attendance
                        extraDays,                 // 5: Extra Days
                        proratedSalary,            // 6: Basic salary
                        advDeduction,              // 7: Monthly Advance
                        fixedAdvBalance,           // 8: Fixed Advance (NON-EDITABLE)
                        breakageDeduction,         // 9: Brakeges
                        medicalDeduction,          // 10: Medical
                        rtoDeduction,              // 11: RTO
                        seasonalBonus,             // 12: Seasonal Bonus
                        referralBonus,             // 13: Refferal Bonus
                        wayOff,                    // 14: Way Off
                        unmatchedNetSalary,        // 15: Final Salary
                        false,                     // 16: isVerified (Unmatched/unverified)
                        '-',                       // 17: Date of joining
                        emp.present,               // 18: originalPresent
                        emp.extra,                 // 19: originalExtra
                        '',                        // 20: mobile_no
                        '',                        // 21: current_account_no
                        '',                        // 22: ifsc_code
                        '',                        // 23: beneficiary_name
                        ''                         // 24: shop_name
                    ];
                });

            // Filter active unpaid rows for Salary Sheet and hold rows for Hold Tab
            const activeSalaryVerifiedRows = verifiedRows.filter(r => {
                const rec = payrollMap[r[0]?.toString().toLowerCase().trim()];
                const statusLower = rec?.status?.toString().toLowerCase().trim();
                return !rec || (!rec.is_verified && !rec.is_hold && statusLower !== 'hold');
            });
            const activeSalaryUnmatchedRows = unmatchedRows.filter(r => {
                const rec = payrollMap[r[0]?.toString().toLowerCase().trim()];
                const statusLower = rec?.status?.toString().toLowerCase().trim();
                return !rec || (!rec.is_verified && !rec.is_hold && statusLower !== 'hold');
            });

            const holdVerifiedRows = verifiedRows.filter(r => {
                const rec = payrollMap[r[0]?.toString().toLowerCase().trim()];
                const statusLower = rec?.status?.toString().toLowerCase().trim();
                return rec && !rec.is_verified && (rec.is_hold || statusLower === 'hold');
            });
            const holdUnmatchedRows = unmatchedRows.filter(r => {
                const rec = payrollMap[r[0]?.toString().toLowerCase().trim()];
                const statusLower = rec?.status?.toString().toLowerCase().trim();
                return rec && !rec.is_verified && (rec.is_hold || statusLower === 'hold');
            });

            const allSalaryRows = [...activeSalaryVerifiedRows, ...activeSalaryUnmatchedRows];
            const allHoldRows = [...holdVerifiedRows, ...holdUnmatchedRows];

            if (reqId !== fetchRequestIdRef.current) return;
            const salaryHeaders = headers.filter(h => h !== 'Action');
            setSalaryData({ headers: salaryHeaders, rows: allSalaryRows });
            setHoldData({ headers: salaryHeaders, rows: allHoldRows });
            loadedKeysRef.current.payroll = `${selectedYear}-${selectedMonth}`;
            // Payroll changed -> payout history may be stale; force reload next time it's opened
            loadedKeysRef.current.history = null;
        } catch (err) {
            if (reqId !== fetchRequestIdRef.current) return;
            setError("Failed to fetch payroll: " + err.message);
            console.error(err);
        } finally {
            if (reqId === fetchRequestIdRef.current) {
                setLoading(false);
            }
        }
    };

    // Handler for manual edits to inputs in salary or hold table
    const handleManualInputChange = (empId, colIndex, val) => {
        if (!canModify) return;
        const numVal = val === '' ? '' : Math.max(0, Number(val) || 0);
        const updateRows = (prevRows) => {
            return prevRows.map(row => {
                if (row[0]?.toString() !== empId?.toString()) return row;
                if (row[16] === false) return row; // Do not permit editing unverified employee rows
                if (!selectedEmpIds.has(row[0]?.toString())) return row; // Do not permit editing if checkbox is not selected

                const newRow = [...row];
                newRow[colIndex] = numVal;

                // Index mapping for calculations:
                // 2: Salary (Base)
                // 3: Total Days
                // 4: Attendance (Present)
                // 5: Extra Days
                // 6: Prorated Salary
                // 7: Monthly Advance
                // 8: Fixed Advance
                // 9: Brakeges
                // 10: Medical
                // 11: RTO
                // 12: Seasonal Bonus
                // 13: Referral Bonus
                // 14: Way Off
                // 15: Final Salary

                const baseSalary = Number(newRow[2]) || 0;
                const totalDays = Number(newRow[3]) || 30;
                const attendance = Number(newRow[4]) || 0;
                const extraDays = Number(newRow[5]) || 0;
                if (colIndex === 26) {
                    newRow[26] = Math.max(0, Math.round((Number(newRow[26]) || 0) * 2) / 2);
                }
                if (colIndex === 27) {
                    newRow[27] = Math.max(0, Math.round((Number(newRow[27]) || 0) * 2) / 2);
                }
                const penaltyDays = Number(newRow[26]) || 0;
                const deductionDays = Number(newRow[27]) || 0;
                const origPresent = Number(newRow[18]) || attendance;

                // If Salary (colIndex 2), Extra Days (colIndex 5), Total Days (colIndex 3), Attendance (colIndex 4), or Penalty (colIndex 26) was edited, recompute Basic Salary (colIndex 6)
                const dailyRate = totalDays > 0 ? baseSalary / totalDays : 0;
                if (colIndex === 2 || colIndex === 5 || colIndex === 3 || colIndex === 4 || colIndex === 26) {
                    newRow[6] = Math.round(dailyRate * Math.max(0, attendance + extraDays));
                }

                const prorated = Number(newRow[6]) || 0;
                const deductionPenaltyAmount = Math.round(dailyRate * (deductionDays + penaltyDays));
                const monthlyAdv = Number(newRow[7]) || 0;
                const breakages = Number(newRow[9]) || 0;
                const medical = Number(newRow[10]) || 0;
                const rto = Number(newRow[11]) || 0;
                const seasonal = Number(newRow[12]) || 0;
                const referral = Number(newRow[13]) || 0;
                const wayOff = Number(newRow[14]) || 0;

                // Recalculate Final Salary (colIndex 15) subtracting deduction & penalty amount
                const finalSalary = Math.max(0, Math.round(prorated - deductionPenaltyAmount - breakages - medical - rto + seasonal + referral - monthlyAdv + wayOff));
                newRow[15] = finalSalary;

                return newRow;
            });
        };

        if (activeTab === 'hold') {
            setHoldData(prev => ({ ...prev, rows: updateRows(prev.rows) }));
        } else {
            setSalaryData(prev => ({ ...prev, rows: updateRows(prev.rows) }));
        }
    };

    // Fetch payout history from Supabase hr_management_payroll table
    const fetchHistoryData = async () => {
        const reqId = ++fetchRequestIdRef.current;
        setLoading(true);
        setError(null);
        try {
            const { data: dbPayroll, error: payrollError } = await supabase
                .from('hr_management_payroll')
                .select('*')
                .eq('year', selectedYear)
                .eq('month', monthNames[selectedMonth - 1])
                .eq('is_verified', true)
                .order('created_at', { ascending: false });

            if (payrollError) throw payrollError;

            // Fetch employee names and shop to map employee_id
            const { data: dbEmp } = await supabase
                .from('hr_management_employees')
                .select('employee_id, name_as_per_aadhar, joining_company_name');

            const empNameMap = {};
            const empShopMap = {};
            (dbEmp || []).forEach(e => {
                if (e.employee_id) {
                    const key = e.employee_id.trim().toLowerCase();
                    empNameMap[key] = e.name_as_per_aadhar;
                    empShopMap[key] = e.joining_company_name;
                }
            });

            const headers = [
                'Emp ID',
                'Name',
                'Month',
                'Year',
                'Salary',
                'Total Days',
                'Present',
                'Extra Days',
                'Monthly Advance',
                'Fixed Advance',
                'Breakage',
                'Medical',
                'RTO',
                'Basic salary',
                'Seasonal Bonus',
                'Referral Bonus',
                'Way Off',
                'Net Salary',
                'Saved Date',
                'Action'
            ];

            const rows = (dbPayroll || []).map(r => {
                const empKey = r.employee_id?.trim().toLowerCase();
                const wayOffVal = Number(r.way_off || r.way_off_deduction || 0);
                const proratedVal = (r.prorated_salary !== null && r.prorated_salary !== undefined) ? Number(r.prorated_salary) : Number(r.salary || 0);
                const advVal = Number(r.advance_deduction || 0);
                const breakageVal = Number(r.breakage_deduction || 0);
                const medicalVal = Number(r.medical_deduction || 0);
                const rtoVal = Number(r.rto_deduction || 0);
                const seasonalVal = Number(r.seasonal_bonus || 0);
                const referralVal = Number(r.referral_bonus || 0);
                const computedNetSalary = Math.max(0, Math.round(proratedVal - advVal - breakageVal - medicalVal - rtoVal + seasonalVal + referralVal + wayOffVal));

                return [
                    r.employee_id,
                    empNameMap[empKey] || r.employee_id,
                    r.month,
                    r.year,
                    r.salary,
                    r.total_month_days,
                    r.total_present,
                    r.extra_days,
                    r.advance_deduction,
                    r.fixed_advance || 0,
                    r.breakage_deduction,
                    r.medical_deduction,
                    r.rto_deduction,
                    r.prorated_salary,
                    r.seasonal_bonus,
                    r.referral_bonus,
                    wayOffVal,
                    computedNetSalary,
                    formatDate(r.created_at),
                    {
                        type: 'action',
                        empId: r.employee_id,
                        name: empNameMap[empKey] || r.employee_id,
                        month: r.month,
                        year: r.year,
                        salary: r.salary,
                        totalDays: r.total_month_days,
                        present: r.total_present,
                        extraDays: r.extra_days,
                        advance: r.advance_deduction,
                        fixedAdv: r.fixed_advance || 0,
                        breakage: r.breakage_deduction,
                        medical: r.medical_deduction,
                        rto: r.rto_deduction,
                        prorated: r.prorated_salary,
                        seasonal: r.seasonal_bonus,
                        referral: r.referral_bonus,
                        wayOff: wayOffVal,
                        netSalary: computedNetSalary,
                        shopName: r.shop_name || empShopMap[empKey] || ''
                    },
                    r.shop_name || empShopMap[empKey] || '' // 20: shop_name
                ];
            });

            if (reqId !== fetchRequestIdRef.current) return;
            setHistoryData({ headers, rows });
            loadedKeysRef.current.history = `${selectedYear}-${selectedMonth}`;
        } catch (err) {
            if (reqId !== fetchRequestIdRef.current) return;
            setError("Failed to fetch history records: " + err.message);
            console.error(err);
        } finally {
            if (reqId === fetchRequestIdRef.current) {
                setLoading(false);
            }
        }
    };

    // Fetch only when the month/year changes or a tab's data hasn't been loaded yet.
    // Salary & Hold tabs share one dataset. Search/shop/sort are in-memory only.
    useEffect(() => {
        setCurrentPage(1);
        setSelectedEmpIds(new Set());
        const key = `${selectedYear}-${selectedMonth}`;
        if (activeTab === 'salary' || activeTab === 'hold') {
            if (loadedKeysRef.current.payroll !== key) fetchPayrollData();
        } else if (loadedKeysRef.current.history !== key) {
            fetchHistoryData();
        }
    }, [activeTab, selectedMonth, selectedYear]);

    // Filtering changes just go back to page 1 (no refetch, selection kept)
    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, selectedShop, sortOrder]);



    // 1. Update Employee Records: Only updates values in hr_management_employees & draft payroll without sending to payment history or generating payroll
    const handleSavePayrollToDB = async (singleRow = null) => {
        if (!canModify || isFutureMonth) return;
        const sourceData = activeTab === 'hold' ? holdData : salaryData;
        let rowsToProcess = [];
        if (singleRow) {
            rowsToProcess = [singleRow];
        } else if (selectedEmpIds.size > 0) {
            rowsToProcess = sourceData.rows.filter(row => selectedEmpIds.has(row[0]?.toString()));
        } else {
            toast.error("Please select at least one employee row to update records.");
            return;
        }

        if (!rowsToProcess || rowsToProcess.length === 0) {
            toast.error("No payroll records selected to save.");
            return;
        }

        setIsSavingToDB(true);
        try {
            let updatedCount = 0;
            const monthStr = monthNames[selectedMonth - 1];

            const salaryUpdates = [];
            const draftRecords = [];

            for (const row of rowsToProcess) {
                const empId = row[0]?.toString() || '';
                const basicSalary = Number(row[2]) || 0;
                if (!empId || empId === '-') continue;

                // Queued: update basic salary in hr_management_employees (run in parallel batches below)
                salaryUpdates.push({ empId, basicSalary });

                // Save draft parameters into hr_management_payroll without sending to payment history (is_verified: false)
                const draftRecord = {
                    employee_id: empId,
                    year: Number(selectedYear),
                    month: monthStr,
                    total_month_days: Number(row[3]) || 0,
                    total_present: Number(row[4]) || 0,
                    extra_days: Number(row[5]) || 0,
                    salary: Number(row[2]) || 0,
                    prorated_salary: Number(row[6]) || 0,
                    penalty_days: Number(row[26]) || 0,
                    advance_deduction: Number(row[7]) || 0,
                    fixed_advance_amount: Number(row[8]) || 0,
                    breakage_deduction: Number(row[9]) || 0,
                    medical_deduction: Number(row[10]) || 0,
                    rto_deduction: Number(row[11]) || 0,
                    seasonal_bonus: Number(row[12]) || 0,
                    referral_bonus: Number(row[13]) || 0,
                    way_off: Number(row[14]) || 0,
                    way_off_deduction: Number(row[14]) || 0,
                    net_salary: Number(row[15]) || 0,
                    is_verified: false
                };

                draftRecords.push(draftRecord);
            }

            if (draftRecords.length > 0) {
                // 1) Employee salary updates: each row has a different value, so run in parallel chunks
                //    (instead of one awaited round-trip per employee).
                const SALARY_CHUNK = 15;
                for (let i = 0; i < salaryUpdates.length; i += SALARY_CHUNK) {
                    await Promise.all(
                        salaryUpdates.slice(i, i + SALARY_CHUNK).map(({ empId, basicSalary }) =>
                            supabase
                                .from('hr_management_employees')
                                .update({ salary: basicSalary })
                                .eq('employee_id', empId)
                        )
                    );
                }

                // 2) Payroll drafts: a single batched upsert instead of one upsert per employee.
                let { error: draftErr } = await supabase
                    .from('hr_management_payroll')
                    .upsert(draftRecords, { onConflict: 'employee_id,year,month' });

                if (draftErr && draftErr.message && draftErr.message.toLowerCase().includes('integer')) {
                    const intSafeRecords = draftRecords.map(r => ({
                        ...r,
                        total_month_days: Math.round(r.total_month_days),
                        total_present: Math.round(r.total_present),
                        extra_days: Math.round(r.extra_days)
                    }));
                    const retryRes = await supabase
                        .from('hr_management_payroll')
                        .upsert(intSafeRecords, { onConflict: 'employee_id,year,month' });
                    draftErr = retryRes.error;
                }

                if (draftErr) {
                    console.error('Failed to save payroll drafts:', draftErr);
                    throw draftErr;
                }

                updatedCount = draftRecords.length;
            }

            toast.success(`Successfully saved employee record for ${updatedCount} employee(s)!`);
            setSelectedEmpIds(new Set());
            fetchPayrollData();
        } catch (e) {
            console.error(e);
            toast.error(`Failed to update employee records: ${e.message}`);
        } finally {
            setIsSavingToDB(false);
        }
    };

    // 2. Mark as Paid: Prompts for shop selection in a single modal, then generates payroll with chosen shop_name
    const handleMarkAsPaid = async (singleRow = null) => {
        if (!canModify || isFutureMonth) return;
        const sourceData = activeTab === 'hold' ? holdData : salaryData;
        const rowsToProcess = singleRow
            ? [singleRow]
            : (sourceData.rows.filter(row => selectedEmpIds.has(row[0]?.toString())).length > 0
                ? sourceData.rows.filter(row => selectedEmpIds.has(row[0]?.toString()))
                : sourceData.rows);

        if (!rowsToProcess || rowsToProcess.length === 0) {
            toast.error("No payroll records to mark as paid.");
            return;
        }

        setPendingPaidRows(rowsToProcess);
        setModalShopSelection(shopsList[0] || '');
        setShowMarkAsPaidModal(true);
    };

    const confirmMarkAsPaidWithShop = async () => {
        if (!pendingPaidRows || pendingPaidRows.length === 0) return;
        const chosenShop = modalShopSelection?.trim() || '';

        setIsSavingToDB(true);
        try {
            const monthStr = monthNames[selectedMonth - 1];

            const payrollRecords = pendingPaidRows.map(row => ({
                employee_id: row[0]?.toString() || '',
                year: Number(selectedYear),
                month: monthStr,
                total_month_days: Number(row[3]) || 0,
                total_present: Number(row[4]) || 0,
                extra_days: Number(row[5]) || 0,
                salary: Number(row[2]) || 0,
                prorated_salary: Number(row[6]) || 0,
                penalty_days: Number(row[26]) || 0,
                advance_deduction: Number(row[7]) || 0,
                fixed_advance_amount: Number(row[8]) || 0,
                breakage_deduction: Number(row[9]) || 0,
                medical_deduction: Number(row[10]) || 0,
                rto_deduction: Number(row[11]) || 0,
                seasonal_bonus: Number(row[12]) || 0,
                referral_bonus: Number(row[13]) || 0,
                way_off: Number(row[14]) || 0,
                way_off_deduction: Number(row[14]) || 0,
                net_salary: Number(row[15]) || 0,
                shop_name: chosenShop,
                is_verified: true,
                is_hold: false,
                status: 'paid'
            }));

            let { error } = await supabase
                .from('hr_management_payroll')
                .upsert(payrollRecords, { onConflict: 'employee_id,year,month' });

            if (error && error.message && error.message.toLowerCase().includes('integer')) {
                const intSafeRecords = payrollRecords.map(r => ({
                    ...r,
                    total_month_days: Math.round(r.total_month_days),
                    total_present: Math.round(r.total_present),
                    extra_days: Math.round(r.extra_days)
                }));
                const retryRes = await supabase
                    .from('hr_management_payroll')
                    .upsert(intSafeRecords, { onConflict: 'employee_id,year,month' });
                error = retryRes.error;
            }

            if (error) {
                if (error.code === '42P01' || error.message?.includes('relation') || error.message?.includes('does not exist')) {
                    toast.error("Database table 'hr_management_payroll' does not exist.");
                    setShowSchemaModal(true);
                } else if (error.code === '42703' || error.message?.includes('column') || error.message?.includes('does not exist')) {
                    toast.error("Database table 'hr_management_payroll' is missing some columns.");
                    setShowSchemaModal(true);
                } else {
                    throw error;
                }
            } else {
                // Update remaining_amount in hr_management_advance_requests for deducted advances
                for (const row of pendingPaidRows) {
                    const empIdLower = row[0]?.toString().toLowerCase().trim();
                    const advInfo = advanceMapState[empIdLower];
                    if (advInfo && advInfo.advancesList && advInfo.advancesList.length > 0) {
                        for (const { adv, deduction } of advInfo.advancesList) {
                            if (deduction > 0 && adv.id) {
                                const currentRem = adv.remaining_amount !== null && adv.remaining_amount !== undefined
                                    ? Number(adv.remaining_amount)
                                    : (Number(adv.approved_amount) || Number(adv.amount) || 0);
                                const newRem = Math.max(0, currentRem - deduction);
                                const updatePayload = { remaining_amount: newRem };
                                if (newRem === 0) {
                                    updatePayload.status = 'Received';
                                }
                                await supabase
                                    .from('hr_management_advance_requests')
                                    .update(updatePayload)
                                    .eq('id', adv.id);
                            }
                        }
                    }
                }
                toast.success(`Successfully marked ${payrollRecords.length} record(s) as Paid & generated payroll!`);
                setSelectedEmpIds(new Set());
                fetchPayrollData();
            }
        } catch (e) {
            console.error(e);
            toast.error(`Failed to mark as paid: ${e.message}`);
        } finally {
            setIsSavingToDB(false);
            setShowMarkAsPaidModal(false);
            setPendingPaidRows([]);
        }
    };

    // 3. Mark as Hold: Sends selected employee data row to Hold tab
    const handleMarkAsHold = async (singleRow = null) => {
        if (!canModify || isFutureMonth) return;
        const sourceData = activeTab === 'hold' ? holdData : salaryData;
        const rowsToProcess = singleRow
            ? [singleRow]
            : (sourceData.rows.filter(row => selectedEmpIds.has(row[0]?.toString())).length > 0
                ? sourceData.rows.filter(row => selectedEmpIds.has(row[0]?.toString()))
                : sourceData.rows);

        if (!rowsToProcess || rowsToProcess.length === 0) {
            toast.error("No payroll records selected to mark as hold.");
            return;
        }

        const ok = await showConfirm({
            title: "Hold Payroll Records",
            message: `Mark ${rowsToProcess.length} employee record(s) as Hold?`,
            confirmText: "Hold Records",
            type: "warning"
        });
        if (!ok) return;

        setIsSavingToDB(true);
        try {
            const monthStr = monthNames[selectedMonth - 1];

            const payrollRecords = rowsToProcess.map(row => ({
                employee_id: row[0]?.toString() || '',
                year: Number(selectedYear),
                month: monthStr,
                total_month_days: Number(row[3]) || 0,
                total_present: Number(row[4]) || 0,
                extra_days: Number(row[5]) || 0,
                salary: Number(row[2]) || 0,
                prorated_salary: Number(row[6]) || 0,
                penalty_days: Number(row[26]) || 0,
                advance_deduction: Number(row[7]) || 0,
                fixed_advance: Number(row[8]) || 0,
                fixed_advance_amount: Number(row[8]) || 0,
                breakage_deduction: Number(row[9]) || 0,
                medical_deduction: Number(row[10]) || 0,
                rto_deduction: Number(row[11]) || 0,
                seasonal_bonus: Number(row[12]) || 0,
                referral_bonus: Number(row[13]) || 0,
                way_off: Number(row[14]) || 0,
                way_off_deduction: Number(row[14]) || 0,
                net_salary: Number(row[15]) || 0,
                is_verified: false,
                is_hold: true,
                status: 'hold'
            }));

            let { error } = await supabase
                .from('hr_management_payroll')
                .upsert(payrollRecords, { onConflict: 'employee_id,year,month' });

            if (error && error.message && error.message.toLowerCase().includes('integer')) {
                const intSafeRecords = payrollRecords.map(r => ({
                    ...r,
                    total_month_days: Math.round(r.total_month_days),
                    total_present: Math.round(r.total_present),
                    extra_days: Math.round(r.extra_days)
                }));
                const retryRes = await supabase
                    .from('hr_management_payroll')
                    .upsert(intSafeRecords, { onConflict: 'employee_id,year,month' });
                error = retryRes.error;
            }

            if (error) {
                console.error("Supabase upsert error in hold:", error);
                throw error;
            }

            toast.success(`Successfully marked ${payrollRecords.length} record(s) as Hold!`);
            setSelectedEmpIds(new Set());
            fetchPayrollData();
        } catch (e) {
            console.error(e);
            toast.error(`Failed to mark as hold: ${e.message}`);
        } finally {
            setIsSavingToDB(false);
        }
    };

    // 4. Unhold: Moves held records back to active Salary Sheet
    const handleUnhold = async (singleRow = null) => {
        if (!canModify) return;
        const rowsToProcess = singleRow
            ? [singleRow]
            : (holdData.rows.filter(row => selectedEmpIds.has(row[0]?.toString())).length > 0
                ? holdData.rows.filter(row => selectedEmpIds.has(row[0]?.toString()))
                : holdData.rows);

        if (!rowsToProcess || rowsToProcess.length === 0) {
            toast.error("No payroll records selected to unhold.");
            return;
        }

        setIsSavingToDB(true);
        try {
            const monthStr = monthNames[selectedMonth - 1];

            // Same values for every row -> one UPDATE ... WHERE employee_id IN (...) instead of N round-trips
            const unholdEmpIds = rowsToProcess
                .map(row => row[0]?.toString() || '')
                .filter(id => id && id !== '-');

            if (unholdEmpIds.length > 0) {
                const { error: unholdErr } = await supabase
                    .from('hr_management_payroll')
                    .update({ is_hold: false, status: 'pending' })
                    .in('employee_id', unholdEmpIds)
                    .eq('year', Number(selectedYear))
                    .eq('month', monthStr);
                if (unholdErr) throw unholdErr;
            }

            toast.success(`Successfully un-held ${rowsToProcess.length} record(s) and restored to Salary Sheet!`);
            setSelectedEmpIds(new Set());
            fetchPayrollData();
        } catch (e) {
            console.error(e);
            toast.error(`Failed to unhold record(s): ${e.message}`);
        } finally {
            setIsSavingToDB(false);
        }
    };

    // Export current view table to Excel
    const handleExportExcel = () => {
        const data = activeTab === 'salary' ? salaryData : historyData;
        if (!data || !data.rows.length) {
            toast.error("No data to export.");
            return;
        }

        const selectedRows = data.rows.filter(row => selectedEmpIds.has(row[0]?.toString()));
        const targetRows = selectedRows.length > 0 ? selectedRows : data.rows;

        const cleanRows = activeTab === 'salary'
            ? targetRows.map(row => row.slice(1, data.headers.length + 1))
            : targetRows;

        const ws = XLSX.utils.aoa_to_sheet([data.headers, ...cleanRows]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, activeTab === 'salary' ? 'Salary Sheet' : 'Payout History');

        const fileName = activeTab === 'salary'
            ? `payroll_salary_sheet_${selectedYear}_${selectedMonth}.xlsx`
            : `payroll_history_${new Date().toISOString().split('T')[0]}.xlsx`;

        XLSX.writeFile(wb, fileName);
        toast.success("Excel exported successfully!");
    };

    // Export bank transfer details as CSV matching specified template
    const handleExportBankCSV = () => {
        if (!salaryData?.rows?.length) {
            toast.error("No payroll data to export.");
            return;
        }

        const selectedRows = salaryData.rows.filter(row => selectedEmpIds.has(row[0]?.toString()));
        const targetRows = selectedRows.length > 0 ? selectedRows : salaryData.rows;

        const headers = [
            'Client_Code', 'Product_Code', 'Payment_Type', 'Payment_Ref_No.', 'Payment_Date', 'Instrument Date',
            'Dr_Ac_No', 'Amount', 'Bank_Code_Indicator', 'Beneficiary_Code', 'Beneficiary_Name', 'Beneficiary_Bank',
            'Beneficiary_Branch / IFSC Code', 'Beneficiary_Acc_No', 'Location', 'Print_Location', 'Instrument_Number',
            'Ben_Add1', 'Ben_Add2', 'Ben_Add3', 'Ben_Add4', 'Beneficiary_Email', 'Beneficiary_Mobile',
            'Debit_Narration', 'Credit_Narration', 'Payment Details 1', 'Payment Details 2', 'Payment Details 3',
            'Payment Details 4', 'Enrichment_1', 'Enrichment_2', 'Enrichment_3', 'Enrichment_4', 'Enrichment_5',
            'Enrichment_6', 'Enrichment_7', 'Enrichment_8', 'Enrichment_9', 'Enrichment_10', 'Enrichment_11',
            'Enrichment_12', 'Enrichment_13', 'Enrichment_14', 'Enrichment_15', 'Enrichment_16', 'Enrichment_17',
            'Enrichment_18', 'Enrichment_19', 'Enrichment_20'
        ];

        const csvLines = [headers.join(',')];

        targetRows.forEach(row => {
            const amount = activeTab === 'history' ? (row[17] || 0) : (row[15] || 0);
            const beneficiaryName = row[23] || row[1] || '';
            const ifscCode = row[22] || '';
            const accNo = row[21] || '';
            const mobileNo = row[20] || '';
            const debitNarration = `${beneficiaryName} Salary`;

            // Build output line matching columns array index sequence
            const line = Array(headers.length).fill('');
            line[7] = amount;                                                             // Amount (column 8)
            line[10] = beneficiaryName ? `"${beneficiaryName.replace(/"/g, '""')}"` : ''; // Beneficiary_Name (column 11)
            line[12] = ifscCode ? `"${ifscCode.replace(/"/g, '""')}"` : '';               // Beneficiary_Branch / IFSC Code (column 13)
            line[13] = accNo ? `"${accNo.replace(/"/g, '""')}"` : '';                     // Beneficiary_Acc_No (column 14)
            line[22] = mobileNo ? `"${mobileNo.replace(/"/g, '""')}"` : '';               // Beneficiary_Mobile (column 23)
            line[23] = debitNarration ? `"${debitNarration.replace(/"/g, '""')}"` : '';   // Debit_Narration (column 24)

            csvLines.push(line.join(','));
        });

        // Generate download
        const blob = new Blob([csvLines.join("\r\n")], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `payroll_bank_transfer_${selectedYear}_${selectedMonth}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        toast.success("Bank CSV exported successfully!");
    };

    // Filter and dynamically sort rows based on search input, selected shop, and sortOrder state
    const getSortedAndFilteredRows = (data) => {
        if (!data || !data.rows) return [];

        let filtered = data.rows.filter(row => {
            const matchesSearch = row.some(cell => cell && typeof cell !== 'object' && cell.toString().toLowerCase().includes(searchTerm.toLowerCase()));
            const shopVal = activeTab === 'history' ? (row[20] || '') : (row[24] || '');
            const shopValNorm = shopVal.toString().trim().toLowerCase();
            const selNorm = (selectedShop || '').trim().toLowerCase();
            // Rows may store the Shop Name or the Full Name; accept either for the selected shop
            const matchesShop = selectedShop === 'ALL' || !selectedShop || shopValNorm === selNorm ||
                shopValNorm === (shopFullNameMap[selectedShop] || '').trim().toLowerCase();
            return matchesSearch && matchesShop;
        });

        if (activeTab === 'salary' && sortOrder !== 'DEFAULT') {
            filtered = [...filtered].sort((a, b) => {
                const idA = (a[0] || '').toString().trim();
                const idB = (b[0] || '').toString().trim();
                const comparison = idA.localeCompare(idB, undefined, { numeric: true, sensitivity: 'base' });
                return sortOrder === 'ASC' ? comparison : -comparison;
            });
        }
        return filtered;
    };

    // Calculate Summary Totals based on filtered rows
    const currentDataSet = activeTab === 'salary' ? salaryData : activeTab === 'hold' ? holdData : historyData;
    const filteredRowsForSummary = getSortedAndFilteredRows(currentDataSet);
    const totalEmployeesCount = filteredRowsForSummary.length;
    const totalBaseSalarySum = filteredRowsForSummary.reduce((sum, row) => sum + (Number(activeTab === 'history' ? row[4] : row[2]) || 0), 0);
    const totalNetPayableSum = filteredRowsForSummary.reduce((sum, row) => sum + (Number(activeTab === 'history' ? row[17] : row[15]) || 0), 0);
    const totalDeductionsSum = filteredRowsForSummary.reduce((sum, row) => sum + (Number(activeTab === 'history' ? row[8] : row[7]) || 0), 0);
    const totalProratedSum = filteredRowsForSummary.reduce((sum, row) => sum + (Number(activeTab === 'history' ? row[13] : row[6]) || 0), 0);
    const totalFixedAdvSum = filteredRowsForSummary.reduce((sum, row) => sum + (Number(activeTab === 'history' ? row[9] : row[8]) || 0), 0);

    // Pagination variables
    const pageSize = 15;
    const currentData = currentDataSet;
    const filteredRows = getSortedAndFilteredRows(currentData);
    const totalPages = Math.ceil(filteredRows.length / pageSize);
    const activePage = Math.min(currentPage, Math.max(1, totalPages));
    const paginatedRows = filteredRows.slice((activePage - 1) * pageSize, activePage * pageSize);

    const renderPagination = () => {
        if (totalPages <= 1) return null;
        return (
            <div className="flex flex-col sm:flex-row items-center justify-between px-4 py-2.5 bg-slate-50/90 border-t border-slate-200/80 text-[11px] gap-2.5">
                <div className="text-slate-500 font-medium text-[11px] whitespace-nowrap">
                    Showing <span className="font-bold text-slate-800 font-mono">{(activePage - 1) * pageSize + 1}–{Math.min(activePage * pageSize, filteredRows.length)}</span> of <span className="font-bold text-slate-800 font-mono">{filteredRows.length}</span> records
                </div>
                <div className="flex items-center gap-1">
                    <button
                        disabled={activePage === 1}
                        onClick={() => setCurrentPage(activePage - 1)}
                        className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all font-semibold rounded-lg shadow-2xs cursor-pointer flex items-center gap-1 text-[11px]"
                    >
                        <ChevronLeft size={13} />
                        Previous
                    </button>
                    <div className="flex items-center gap-1">
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                            .filter(page => page === 1 || page === totalPages || Math.abs(page - activePage) <= 1)
                            .map((page, index, arr) => {
                                const showEllipsis = index > 0 && page - arr[index - 1] > 1;
                                return (
                                    <React.Fragment key={page}>
                                        {showEllipsis && <span className="text-slate-400 px-0.5 font-mono text-[10px]">...</span>}
                                        <button
                                            onClick={() => setCurrentPage(page)}
                                            className={`min-w-[28px] h-7 px-1.5 font-mono text-[11px] font-bold rounded-md border transition-all cursor-pointer flex items-center justify-center ${activePage === page
                                                ? 'bg-indigo-600 border-indigo-600 text-white shadow-2xs'
                                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                                }`}
                                        >
                                            {page}
                                        </button>
                                    </React.Fragment>
                                );
                            })}
                    </div>
                    <button
                        disabled={activePage === totalPages}
                        onClick={() => setCurrentPage(activePage + 1)}
                        className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all font-semibold rounded-lg shadow-2xs cursor-pointer flex items-center gap-1 text-[11px]"
                    >
                        Next
                        <ChevronRight size={13} />
                    </button>
                </div>
            </div>
        );
    };

    return (
        <div className="p-3.5 sm:p-4 md:p-5 bg-slate-50/50 min-h-screen w-full max-w-full overflow-x-hidden text-slate-800 font-sans text-xs">
            {/* 1. Executive Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-indigo-500 text-white flex items-center justify-center shadow-md shadow-indigo-500/20 flex-shrink-0">
                        <DollarSign size={18} className="stroke-[2.5]" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h1 className="text-xl font-bold text-slate-900 tracking-tight font-sans">
                                Payroll Management
                            </h1>
                            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/60 font-mono">
                                <Calendar size={10} className="text-indigo-600" />
                                {monthNames[selectedMonth - 1]} {selectedYear}
                            </span>
                        </div>
                        <p className="text-slate-500 text-[11px] mt-0.5">
                            Automated attendance sync, advance deductions, and disbursement management
                        </p>
                    </div>
                </div>

                {/* Primary Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                    {(activeTab === 'salary' || activeTab === 'hold') && (
                        <button
                            onClick={handleExportBankCSV}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white font-semibold text-[11px] !rounded-lg shadow-2xs transition-all cursor-pointer"
                            title="Export verified records into Bank NEFT/RTGS CSV format"
                        >
                            <CreditCard size={13} />
                            Export Bank CSV
                        </button>
                    )}
                    <button
                        onClick={handleExportExcel}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-[11px] border border-slate-200/90 !rounded-lg shadow-2xs transition-all cursor-pointer"
                        title="Download full payroll worksheet in Excel format"
                    >
                        <Download size={13} className="text-emerald-600" />
                        Export Excel
                    </button>
                    {(activeTab === 'salary' || activeTab === 'hold') && (
                        <button
                            onClick={() => fetchPayrollData(true)}
                            disabled={loading}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] !rounded-lg shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                            title="Refresh latest attendance and advance updates"
                        >
                            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
                            {loading ? 'Refreshing...' : 'Refresh'}
                        </button>
                    )}
                </div>
            </div>

            {/* 2. Executive KPI Summary Cards */}
            {(activeTab === 'salary' || activeTab === 'hold') && !loading && currentDataSet.rows?.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4">
                    {/* Card 1: Active Workforce */}
                    <div className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-2xs hover:shadow-xs transition-all">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Active Workforce</span>
                            <div className="w-6 h-6 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                                <Users size={13} />
                            </div>
                        </div>
                        <div className="mt-1.5 flex items-baseline gap-1">
                            <span className="text-xl font-bold text-slate-900 font-mono tabular-nums">{totalEmployeesCount}</span>
                            <span className="text-[10px] font-semibold text-slate-500">enrolled</span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5 font-medium">For {monthNames[selectedMonth - 1]} {selectedYear}</p>
                    </div>

                    {/* Card 2: Base Contracted */}
                    <div className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-2xs hover:shadow-xs transition-all">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Base Contracted</span>
                            <div className="w-6 h-6 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center">
                                <DollarSign size={13} />
                            </div>
                        </div>
                        <div className="mt-1.5">
                            <span className="text-xl font-bold text-slate-900 font-mono tabular-nums">₹{totalBaseSalarySum.toLocaleString()}</span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5 font-medium">Gross contracted base</p>
                    </div>

                    {/* Card 3: Deductions */}
                    <div className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-2xs hover:shadow-xs transition-all">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Advance Deductions</span>
                            <div className="w-6 h-6 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
                                <TrendingUp size={13} />
                            </div>
                        </div>
                        <div className="mt-1.5">
                            <span className="text-xl font-bold text-rose-600 font-mono tabular-nums">₹{totalDeductionsSum.toLocaleString()}</span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5 font-medium">Petty cash & advance deductions</p>
                    </div>

                    {/* Card 4: Net Disbursement */}
                    <div className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-2xs hover:shadow-xs transition-all">
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Net Disbursement</span>
                            <div className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                                <Wallet size={13} />
                            </div>
                        </div>
                        <div className="mt-1.5">
                            <span className="text-xl font-bold text-emerald-600 font-mono tabular-nums">₹{totalNetPayableSum.toLocaleString()}</span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5 font-medium">Estimated take-home payout</p>
                    </div>
                </div>
            )}

            {/* 3. Navigation Tabs & Unified Filter Toolbar */}
            <div className="bg-white rounded-xl border border-slate-200/80 p-3 mb-4 shadow-2xs flex flex-col gap-2.5">
                {/* Top Row: Pill Tabs & Search Input */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 border-b border-slate-100 pb-2.5">
                    {/* Segmented Pill Tabs */}
                    <div className="inline-flex p-0.5 bg-slate-100/90 rounded-lg border border-slate-200/70 self-start">
                        <button
                            onClick={() => setActiveTab('salary')}
                            className={`px-3 py-1 text-[11px] font-bold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'salary'
                                ? 'bg-white text-indigo-700 shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                        >
                            Salary Sheet
                            {salaryData.rows?.length > 0 && (
                                <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono font-bold ${activeTab === 'salary' ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-200 text-slate-600'}`}>
                                    {salaryData.rows.length}
                                </span>
                            )}
                        </button>
                        <button
                            onClick={() => setActiveTab('history')}
                            className={`px-3 py-1 text-[11px] font-bold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'history'
                                ? 'bg-white text-indigo-700 shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                        >
                            Payment History
                        </button>
                        <button
                            onClick={() => setActiveTab('hold')}
                            className={`px-3 py-1 text-[11px] font-bold rounded-md transition-all cursor-pointer flex items-center gap-1.5 ${activeTab === 'hold'
                                ? 'bg-amber-500 text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                        >
                            <Bookmark size={11} className={holdData.rows?.length > 0 ? (activeTab === 'hold' ? "fill-white" : "text-amber-500 fill-amber-500") : ""} />
                            Hold Tab
                            {holdData.rows?.length > 0 && (
                                <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono font-bold ${activeTab === 'hold' ? 'bg-amber-600 text-white' : 'bg-amber-100 text-amber-700'}`}>
                                    {holdData.rows.length}
                                </span>
                            )}
                        </button>
                    </div>

                    {/* Search Input */}
                    <div className="relative min-w-[240px]">
                        <Search size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            placeholder="Search employee, ID, shop..."
                            disabled={loading}
                            className="w-full h-8 pl-8 pr-7 bg-slate-50/80 hover:bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                        {searchTerm && (
                            <button
                                onClick={() => setSearchTerm('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                            >
                                <X size={11} />
                            </button>
                        )}
                    </div>
                </div>

                {/* Bottom Row: Shop Filter, Month/Year Filter, Columns, Sort */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Shop Selector */}
                        <div className="h-8 flex items-center gap-1.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-200 px-2.5 rounded-lg text-[11px] transition-colors relative">
                            <Building2 size={13} className="text-slate-400 shrink-0" />
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0">Shop</span>
                            <select
                                value={selectedShop}
                                onChange={(e) => {
                                    setSelectedShop(e.target.value);
                                    setCurrentPage(1);
                                }}
                                className="bg-transparent focus:outline-none font-bold text-slate-700 cursor-pointer pr-4 max-w-[140px] truncate"
                            >
                                <option value="ALL">All Shops</option>
                                {shopsList.map(s => (
                                    <option key={s} value={s}>{s}</option>
                                ))}
                            </select>
                            <ChevronDown size={11} className="text-slate-400 absolute right-2 pointer-events-none" />
                        </div>

                        {/* Month Selector */}
                        <div className="h-8 flex items-center gap-1.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-200 px-2.5 rounded-lg text-[11px] transition-colors relative">
                            <Calendar size={13} className="text-slate-400 shrink-0" />
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0">Month</span>
                            <select
                                value={selectedMonth}
                                onChange={(e) => setSelectedMonth(parseInt(e.target.value))}
                                className="bg-transparent focus:outline-none font-bold text-slate-700 cursor-pointer pr-4"
                            >
                                {monthNames
                                    .map((m, idx) => ({ name: m, value: idx + 1 }))
                                    .filter(m => selectedYear * 12 + m.value <= maxAllowedIdx)
                                    .map(m => (
                                        <option key={m.name} value={m.value}>{m.name}</option>
                                    ))}
                            </select>
                            <ChevronDown size={11} className="text-slate-400 absolute right-2 pointer-events-none" />
                        </div>

                        {/* Year Selector */}
                        <div className="h-8 flex items-center gap-1.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-200 px-2.5 rounded-lg text-[11px] transition-colors relative">
                            <Clock size={13} className="text-slate-400 shrink-0" />
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0">Year</span>
                            <select
                                value={selectedYear}
                                onChange={(e) => {
                                    const y = parseInt(e.target.value);
                                    setSelectedYear(y);
                                    if (y * 12 + selectedMonth > maxAllowedIdx) {
                                        setSelectedMonth(maxAllowedIdx - y * 12);
                                    }
                                }}
                                className="bg-transparent focus:outline-none font-bold text-slate-700 cursor-pointer pr-4"
                            >
                                {yearOptions.map(y => (
                                    <option key={y} value={y}>{y}</option>
                                ))}
                            </select>
                            <ChevronDown size={11} className="text-slate-400 absolute right-2 pointer-events-none" />
                        </div>

                        {/* Reset Filters Shortcut */}
                        {(selectedShop !== 'ALL' || searchTerm) && (
                            <button
                                onClick={() => {
                                    setSelectedShop('ALL');
                                    setSearchTerm('');
                                    setCurrentPage(1);
                                }}
                                className="h-8 px-2.5 text-[11px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors flex items-center gap-1 cursor-pointer border border-dashed border-slate-200"
                                title="Reset shop and search filters"
                            >
                                <RotateCcw size={11} />
                                Reset
                            </button>
                        )}
                    </div>

                    {/* Right Controls: Column Selector & Sort */}
                    <div className="flex items-center gap-2">
                        {/* Column Checklist Selector */}
                        <div className="relative">
                            <button
                                onClick={() => setShowColumnDropdown(prev => !prev)}
                                className="h-8 flex items-center gap-1.5 px-2.5 bg-slate-50 hover:bg-slate-100/70 text-slate-700 font-semibold text-[11px] border border-slate-200 rounded-lg transition-colors cursor-pointer"
                            >
                                <Columns size={13} className="text-slate-500 shrink-0" />
                                <span>Columns</span>
                                <ChevronDown size={11} className="text-slate-400" />
                            </button>
                            {showColumnDropdown && (
                                <div className="absolute right-0 mt-1.5 w-60 bg-white border border-slate-200 rounded-xl shadow-xl z-50 p-3 flex flex-col gap-2 animate-in fade-in zoom-in-95 duration-150">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                                        <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wider">Display Columns</span>
                                        <button
                                            onClick={() => setHiddenColumns(new Set())}
                                            className="text-[10px] text-indigo-600 font-bold hover:underline cursor-pointer"
                                        >
                                            Reset (Show All)
                                        </button>
                                    </div>
                                    <div className="max-h-60 overflow-y-auto custom-scrollbar flex flex-col gap-1 pr-1">
                                        {(activeTab === 'salary' ? salaryData.headers : activeTab === 'hold' ? holdData.headers : historyData.headers).map(col => {
                                            const isHidden = hiddenColumns.has(col);
                                            return (
                                                <label key={col} className="flex items-center gap-2 text-[11px] font-medium text-slate-700 cursor-pointer hover:bg-slate-50 px-1.5 py-1 rounded transition-colors">
                                                    <input
                                                        type="checkbox"
                                                        checked={!isHidden}
                                                        onChange={(e) => {
                                                            const next = new Set(hiddenColumns);
                                                            if (e.target.checked) next.delete(col);
                                                            else next.add(col);
                                                            setHiddenColumns(next);
                                                        }}
                                                        className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer accent-indigo-600"
                                                    />
                                                    <span className="truncate">{col}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Sort Order */}
                        {(activeTab === 'salary' || activeTab === 'hold') && (
                            <div className="h-8 relative flex items-center bg-slate-50 hover:bg-slate-100/70 border border-slate-200 rounded-lg px-2.5 text-[11px] transition-colors">
                                <ArrowUpDown size={12} className="text-slate-400 shrink-0 mr-1.5" />
                                <select
                                    value={sortOrder}
                                    onChange={(e) => setSortOrder(e.target.value)}
                                    className="bg-transparent focus:outline-none font-semibold text-slate-700 cursor-pointer pr-4"
                                >
                                    <option value="ASC">Sort: ID (Asc)</option>
                                    <option value="DESC">Sort: ID (Desc)</option>
                                    <option value="DEFAULT">Sort: Default</option>
                                </select>
                                <ChevronDown size={11} className="text-slate-400 absolute right-2 pointer-events-none" />
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* 4. Main Data Table or Empty/Loading State */}
            {loading ? (
                <div className="bg-white rounded-xl border border-slate-200/80 p-12 flex flex-col items-center justify-center gap-2.5 shadow-2xs">
                    <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
                    <p className="font-semibold text-slate-700 text-xs">Loading payroll & attendance logs...</p>
                    <p className="text-slate-400 text-[11px]">Synchronizing with employee master, attendance logs, and advance requests</p>
                </div>
            ) : error ? (
                <div className="bg-red-50 border border-red-200 p-6 text-center rounded-xl shadow-2xs">
                    <AlertTriangle className="w-7 h-7 text-red-600 mx-auto mb-1.5" />
                    <p className="text-red-700 font-semibold text-xs mb-1">Failed to load payroll data</p>
                    <p className="text-red-500 text-[11px] mb-3">{error}</p>
                    <button
                        onClick={() => activeTab === 'salary' ? fetchPayrollData(true) : fetchHistoryData()}
                        className="px-3.5 py-1.5 bg-red-600 text-white rounded-lg text-xs hover:bg-red-700 transition-colors font-bold shadow-2xs cursor-pointer"
                    >
                        Retry Query
                    </button>
                </div>
            ) : (
                <div className="bg-white border border-slate-200/80 rounded-xl shadow-2xs overflow-hidden max-w-full">
                    {/* Floating Batch Action Bar (Visible when rows are selected) */}
                    {canModify && (activeTab === 'salary' || activeTab === 'hold') && selectedEmpIds.size > 0 && (
                        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 text-white backdrop-blur-md px-4 py-2 rounded-xl shadow-2xl border border-slate-700/60 flex items-center gap-3 animate-in fade-in slide-in-from-bottom-3 duration-200 max-w-[95vw] overflow-x-auto">
                            <div className="flex items-center gap-2 pr-3 border-r border-slate-700 text-[11px] font-semibold shrink-0">
                                <span className="w-5 h-5 rounded-full bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold text-[10px] border border-indigo-500/30">
                                    {selectedEmpIds.size}
                                </span>
                                <span className="text-slate-200 whitespace-nowrap">
                                    {selectedEmpIds.size === 1 ? '1 selected' : `${selectedEmpIds.size} selected`}
                                </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                {activeTab === 'salary' && (
                                    <button
                                        onClick={() => handleSavePayrollToDB()}
                                        disabled={isSavingToDB || isFutureMonth}
                                        className="flex items-center gap-1.5 px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-[11px] !rounded-lg shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                                        title="Save basic salary changes and update draft payroll"
                                    >
                                        {isSavingToDB ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                                        Update Record
                                    </button>
                                )}
                                {activeTab === 'hold' && (
                                    <button
                                        onClick={() => handleUnhold()}
                                        disabled={isSavingToDB}
                                        className="flex items-center gap-1.5 px-3 py-1 bg-slate-700 hover:bg-slate-600 text-white font-semibold text-[11px] !rounded-lg shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                                        title="Move held records back to active Salary Sheet"
                                    >
                                        {isSavingToDB ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                                        Unhold
                                    </button>
                                )}
                                {activeTab !== 'hold' && (
                                    <button
                                        onClick={() => handleMarkAsHold()}
                                        disabled={isSavingToDB || isFutureMonth}
                                        className="flex items-center gap-1.5 px-3 py-1 bg-amber-600 hover:bg-amber-500 text-white font-semibold text-[11px] !rounded-lg shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                                        title="Hold salary payout for selected employees"
                                    >
                                        {isSavingToDB ? <Loader2 size={12} className="animate-spin" /> : <Bookmark size={12} />}
                                        Mark as Hold
                                    </button>
                                )}
                                <button
                                    onClick={() => handleMarkAsPaid()}
                                    disabled={isSavingToDB || isFutureMonth}
                                    className="flex items-center gap-1.5 px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] !rounded-lg shadow-2xs transition-all cursor-pointer disabled:opacity-50"
                                    title="Mark selected records as Paid & generate payroll disbursement"
                                >
                                    {isSavingToDB ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                                    Mark as Paid
                                </button>
                                <button
                                    onClick={() => setSelectedEmpIds(new Set())}
                                    className="px-2 py-1 text-[11px] font-medium text-slate-400 hover:text-white transition-colors cursor-pointer rounded hover:bg-slate-800 ml-1"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Future Month Banner / Clean Empty State */}
                    {isFutureMonth && (activeTab === 'salary' || activeTab === 'hold') ? (
                        <div className="py-16 px-6 text-center flex flex-col items-center justify-center">
                            <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center mb-3 shadow-2xs">
                                <Clock size={26} />
                            </div>
                            <h3 className="text-sm font-bold text-slate-800 mb-1">
                                Future Period: {monthNames[selectedMonth - 1]} {selectedYear}
                            </h3>
                            <p className="text-slate-500 text-xs max-w-md mb-4 leading-relaxed">
                                Payroll cannot be generated for future months because work shifts, employee punches, and attendance logs have not occurred yet.
                            </p>
                            <button
                                onClick={() => {
                                    setSelectedYear(nowForLimits.getFullYear());
                                    setSelectedMonth(nowForLimits.getMonth() + 1);
                                }}
                                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                                <Calendar size={13} />
                                Return to Current Month ({monthNames[nowForLimits.getMonth()]} {nowForLimits.getFullYear()})
                            </button>
                        </div>
                    ) : (
                        <>
                            {/* Table View */}
                            <div className="overflow-x-auto max-h-[66vh] scrollbar-thin max-w-full">
                                <table className="w-full min-w-[1300px] text-xs text-left border-collapse">
                                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10 text-[11px] shadow-2xs">
                                        <tr>
                                            {(activeTab === 'salary' || activeTab === 'hold') && (
                                                <th className="px-3 py-2.5 font-bold text-slate-600 w-10 text-center bg-slate-50">
                                                    <input
                                                        type="checkbox"
                                                        checked={paginatedRows.filter(r => r[16] === true).length > 0 && paginatedRows.filter(r => r[16] === true).every(row => selectedEmpIds.has(row[0]?.toString()))}
                                                        onChange={(e) => {
                                                            const newSelected = new Set(selectedEmpIds);
                                                            paginatedRows.forEach(row => {
                                                                const isVer = (activeTab === 'salary' || activeTab === 'hold') ? (row[16] === true) : true;
                                                                const id = row[0]?.toString();
                                                                if (id && isVer) {
                                                                    if (e.target.checked) {
                                                                        newSelected.add(id);
                                                                    } else {
                                                                        newSelected.delete(id);
                                                                    }
                                                                }
                                                            });
                                                            setSelectedEmpIds(newSelected);
                                                        }}
                                                        className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer accent-indigo-600"
                                                        title="Select all verified employees"
                                                    />
                                                </th>
                                            )}
                                            {(activeTab === 'salary' ? salaryData.headers : activeTab === 'hold' ? holdData.headers : historyData.headers)
                                                .filter(header => !hiddenColumns.has(header))
                                                .map((header, idx) => {
                                                    const hName = header?.toLowerCase() || '';
                                                    const isDeduction = hName.includes('advance') || hName.includes('brakeges') || hName.includes('breakage') || hName.includes('medical') || hName.includes('rto');
                                                    const isEarning = hName.includes('salary') || hName.includes('bonus') || hName.includes('way off');
                                                    const isAttendance = hName.includes('days') || hName.includes('attendance') || hName.includes('present');
                                                    const isFinal = hName.includes('final') || hName.includes('net');

                                                    let headerColor = "text-slate-600";
                                                    if (isFinal) headerColor = "text-emerald-800 bg-emerald-50/70 font-bold";
                                                    else if (isDeduction) headerColor = "text-rose-800 bg-rose-50/50";
                                                    else if (isEarning) headerColor = "text-emerald-800 bg-emerald-50/30";
                                                    else if (isAttendance) headerColor = "text-indigo-800 bg-indigo-50/30";

                                                    const isAlignRight = isDeduction || isEarning || isFinal;

                                                    return (
                                                        <th
                                                            key={idx}
                                                            className={`px-3 py-2.5 font-bold whitespace-nowrap text-[11px] uppercase tracking-wider ${headerColor} ${isAlignRight ? 'text-right' : hName === 'name' ? 'text-left' : 'text-center'}`}
                                                        >
                                                            {header}
                                                        </th>
                                                    );
                                                })}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-medium text-xs">
                                        {paginatedRows.map((row, idx) => {
                                            const headersList = activeTab === 'salary' ? salaryData.headers : activeTab === 'hold' ? holdData.headers : historyData.headers;
                                            const cleanRow = row.slice(0, headersList.length);
                                            const isVerified = (activeTab === 'salary' || activeTab === 'hold') ? (row[16] === true) : true;
                                            const isRowSelected = (activeTab === 'salary' || activeTab === 'hold') && isVerified && selectedEmpIds.has(row[0]?.toString());
                                            const isEditable = canModify && isRowSelected;
                                            const shopVal = activeTab === 'history' ? (row[20] || '') : (row[24] || '');
                                            const headerRowIdxMap = {
                                                'Name': 1,
                                                'Salary': 2,
                                                'Total days': 3,
                                                'Attendance': 4,
                                                'Extra Days': 5,
                                                'Deduction': 27,
                                                'Penalty': 26,
                                                'Basic salary': 6,
                                                'Monthly Advance': 7,
                                                'Fixed Advance': 8,
                                                'Brakeges': 9,
                                                'Medical': 10,
                                                'RTO': 11,
                                                'Seasonal Bonus': 12,
                                                'Refferal Bonus': 13,
                                                'Way Off': 14,
                                                'Final Salary': 15
                                            };
                                            const cellsToRender = (activeTab === 'salary' || activeTab === 'hold')
                                                ? headersList.map((header, j) => ({
                                                    header,
                                                    cell: headerRowIdxMap[header] !== undefined ? row[headerRowIdxMap[header]] : row[j + 1]
                                                }))
                                                : cleanRow.map((cell, j) => ({ header: headersList[j], cell }));

                                            return (
                                                <tr
                                                    key={idx}
                                                    className={`transition-colors ${isRowSelected
                                                        ? 'bg-indigo-50/40 border-l-4 border-l-indigo-600 hover:bg-indigo-50/60'
                                                        : isVerified
                                                            ? 'hover:bg-slate-50/80 bg-white'
                                                            : 'bg-slate-50/50 hover:bg-slate-100/60 opacity-85'
                                                        }`}
                                                >
                                                    {(activeTab === 'salary' || activeTab === 'hold') && (
                                                        <td className="px-3 py-2 text-center">
                                                            <input
                                                                type="checkbox"
                                                                disabled={!isVerified}
                                                                checked={isVerified && selectedEmpIds.has(row[0]?.toString())}
                                                                onChange={(e) => {
                                                                    if (!isVerified) return;
                                                                    const newSelected = new Set(selectedEmpIds);
                                                                    const id = row[0]?.toString();
                                                                    if (id) {
                                                                        if (e.target.checked) {
                                                                            newSelected.add(id);
                                                                        } else {
                                                                            newSelected.delete(id);
                                                                        }
                                                                    }
                                                                    setSelectedEmpIds(newSelected);
                                                                }}
                                                                className={`w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 accent-indigo-600 ${!isVerified ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'}`}
                                                                title={!isVerified ? "Unverified employee cannot be selected" : "Select employee row to edit numbers or run actions"}
                                                            />
                                                        </td>
                                                    )}
                                                    {cellsToRender
                                                        .filter(({ header }) => !hiddenColumns.has(header))
                                                        .map(({ header, cell }, j) => {
                                                            const headerName = header?.toLowerCase() || '';

                                                            let cellClass = "px-3 py-2 text-slate-700 text-center";
                                                            let content = cell;

                                                            // Column Index Mapping for handleManualInputChange:
                                                            // 2: Salary, 5: Extra Days, 6: Prorated, 7: Monthly Adv, 9: Breakage, 10: Medical, 11: RTO, 12: Seasonal, 13: Referral, 14: Way Off
                                                            const colIndexMap = {
                                                                'salary': 2,
                                                                'basic salary': 2,
                                                                'extra days': 5,
                                                                'extra 2 days': 5,
                                                                'deduction': 27,
                                                                'basic salary': 6,
                                                                'prorated salary': 6,
                                                                'monthly advance': 7,
                                                                'brakeges': 9,
                                                                'breakage': 9,
                                                                'medical': 10,
                                                                'rto': 11,
                                                                'seasonal bonus': 12,
                                                                'refferal bonus': 13,
                                                                'referral bonus': 13,
                                                                'way off': 14,
                                                                'penalty': 26
                                                            };

                                                            if (headerName === 'name') {
                                                                cellClass = "px-3 py-1.5 text-slate-900 text-left";
                                                                const empIdKey = row[0]?.toString()?.trim()?.toLowerCase();
                                                                const empNameKey = String(cell)?.trim()?.toLowerCase();
                                                                const candidatePhoto = row[25] || (empIdKey && empPhotoMap[empIdKey]) || (empNameKey && empPhotoMap[empNameKey]) || null;

                                                                content = (
                                                                    <div className="flex items-center gap-2 min-w-[180px]">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => openPreviewWindow(row, 'timecard')}
                                                                            className="relative flex-shrink-0 cursor-pointer group"
                                                                            title="Click to view employee profile & timecard"
                                                                        >
                                                                            {candidatePhoto ? (
                                                                                <img
                                                                                    src={candidatePhoto}
                                                                                    alt=""
                                                                                    className="w-6.5 h-6.5 rounded-full object-cover border border-slate-200 shadow-2xs group-hover:ring-1 group-hover:ring-indigo-500 transition-all flex-shrink-0"
                                                                                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                                                                />
                                                                            ) : (
                                                                                <div className="w-6.5 h-6.5 rounded-full flex items-center justify-center text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100 group-hover:ring-1 group-hover:ring-indigo-500 transition-all shadow-2xs flex-shrink-0">
                                                                                    {cell ? String(cell).charAt(0).toUpperCase() : '?'}
                                                                                </div>
                                                                            )}
                                                                        </button>
                                                                        <div className="flex flex-col min-w-0">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => openPreviewWindow(row, 'timecard')}
                                                                                className="font-bold text-slate-900 hover:text-indigo-600 text-left transition-colors cursor-pointer text-xs truncate leading-tight"
                                                                                title="Click to view employee overview & timecard"
                                                                            >
                                                                                {cell}
                                                                            </button>
                                                                            <div className="flex items-center gap-1 mt-0.5 leading-none">
                                                                                <span className="font-mono text-[11px] text-slate-400 font-medium">
                                                                                    ID: {row[0]}
                                                                                </span>
                                                                                {shopVal && (
                                                                                    <span className="text-[11px] text-slate-400 font-medium truncate max-w-[80px]">
                                                                                        • {shopVal}
                                                                                    </span>
                                                                                )}
                                                                                {!isVerified && (
                                                                                    <span className="text-[10px] text-amber-700 bg-amber-50 px-1 py-0.2 rounded font-semibold border border-amber-200">
                                                                                        Unverified
                                                                                    </span>
                                                                                )}
                                                                                {isRowSelected && (
                                                                                    <span className="text-[10px] text-indigo-700 bg-indigo-50 px-1 py-0.2 rounded font-bold border border-indigo-200">
                                                                                        Editing
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            } else if (headerName === 'emp id' || headerName.includes('id')) {
                                                                cellClass = "px-3 py-2 font-mono text-slate-500 font-semibold text-center";
                                                                content = cell || '-';
                                                            } else if (headerName === 'total days') {
                                                                cellClass = "px-3 py-2 text-center text-slate-500 font-mono";
                                                                content = cell;
                                                            } else if (headerName === 'attendance' || headerName === 'present') {
                                                                cellClass = "px-3 py-2 text-center";
                                                                content = (
                                                                    <span className="font-mono text-xs font-bold text-indigo-600 bg-indigo-50/70 px-1.5 py-0.2 rounded">
                                                                        {cell}
                                                                    </span>
                                                                );
                                                            } else if (headerName === 'extra days' || headerName === 'extra 2 days') {
                                                                cellClass = "px-3 py-2 text-center";
                                                                content = isEditable ? (
                                                                    <input
                                                                        type="number"
                                                                        value={cell === 0 ? '0' : cell}
                                                                        placeholder="0"
                                                                        onChange={(e) => handleManualInputChange(row[0], 5, e.target.value)}
                                                                        className="w-12 px-1 py-0.5 border border-indigo-300 focus:border-indigo-600 focus:ring-1 focus:ring-indigo-500/20 rounded text-center font-mono text-xs font-bold bg-white text-indigo-600 outline-none shadow-2xs transition-all"
                                                                    />
                                                                ) : (
                                                                    <span className={`font-mono text-xs font-semibold ${Number(cell) > 0 ? 'text-indigo-600 font-bold' : 'text-slate-400'}`}>
                                                                        {Number(cell) > 0 ? `+${cell}` : '0'}
                                                                    </span>
                                                                );
                                                            } else if (headerName === 'fixed advance') {
                                                                cellClass = "px-3 py-2 font-mono text-slate-600 text-right";
                                                                content = Number(cell) > 0 ? `₹${Number(cell).toLocaleString()}` : <span className="text-slate-300 font-normal">—</span>;
                                                            } else if (headerName === 'final salary' || headerName === 'net salary') {
                                                                cellClass = "px-3 py-2 text-right";
                                                                content = (
                                                                    <span className="font-mono text-xs tabular-nums font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/60 inline-block shadow-2xs">
                                                                        ₹{Math.round(Number(cell) || 0).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                                                                    </span>
                                                                );
                                                            } else if (colIndexMap[headerName] !== undefined && (activeTab === 'salary' || activeTab === 'hold')) {
                                                                const targetIndex = colIndexMap[headerName];
                                                                cellClass = "px-3 py-2 text-right";
                                                                content = isEditable ? (
                                                                    <input
                                                                        type="number"
                                                                        value={cell === 0 ? '' : cell}
                                                                        placeholder="0"
                                                                        onChange={(e) => handleManualInputChange(row[0], targetIndex, e.target.value)}
                                                                        className="w-20 px-1.5 py-0.5 border border-indigo-300 focus:border-indigo-600 focus:ring-1 focus:ring-indigo-500/20 rounded text-right font-mono text-xs font-semibold bg-white text-slate-900 outline-none shadow-2xs transition-all"
                                                                    />
                                                                ) : (
                                                                    <span className="font-mono text-xs tabular-nums text-slate-700 font-medium">
                                                                        {(headerName === 'deduction' || headerName === 'penalty')
                                                                            ? (Number(cell) || 0)
                                                                            : (Number(cell) > 0
                                                                                ? `₹${Number(cell).toLocaleString()}`
                                                                                : <span className="text-slate-300 font-normal">—</span>)}
                                                                    </span>
                                                                );
                                                            } else if (headerName === 'action') {
                                                                cellClass = "px-3 py-2 text-center whitespace-nowrap";
                                                                if (typeof cell === 'object' && cell !== null && cell.type === 'action') {
                                                                    content = (
                                                                        <button
                                                                            onClick={() => setSelectedPayslip(cell)}
                                                                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] !rounded-md transition-all flex items-center gap-1 mx-auto cursor-pointer shadow-2xs"
                                                                        >
                                                                            <FileText size={11} />
                                                                            View PDF
                                                                        </button>
                                                                    );
                                                                } else {
                                                                    content = '-';
                                                                }
                                                            } else {
                                                                // Generic fallback for history tab currency/number columns
                                                                const isNum = !isNaN(Number(cell)) && cell !== '' && cell !== null;
                                                                if (isNum && (headerName.includes('salary') || headerName.includes('advance') || headerName.includes('bonus') || headerName.includes('breakage') || headerName.includes('medical') || headerName.includes('rto') || headerName.includes('way off'))) {
                                                                    cellClass = "px-3 py-2 font-mono text-slate-600 text-right tabular-nums text-xs";
                                                                    content = Number(cell) > 0 ? `₹${Number(cell).toLocaleString()}` : <span className="text-slate-300 font-normal">—</span>;
                                                                } else {
                                                                    cellClass = "px-3 py-2 text-slate-700 text-center";
                                                                    content = cell ?? '-';
                                                                }
                                                            }

                                                            return (
                                                                <td key={j} className={cellClass}>
                                                                    {content}
                                                                </td>
                                                            );
                                                        })}
                                                </tr>
                                            );
                                        })}

                                        {filteredRows.length === 0 && (
                                            <tr>
                                                <td colSpan={22} className="text-center py-12 bg-slate-50/30">
                                                    <div className="flex flex-col items-center justify-center text-slate-400 gap-1.5">
                                                        <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
                                                            <HelpCircle size={20} />
                                                        </div>
                                                        <p className="font-bold text-slate-700 text-xs">
                                                            {currentDataSet.rows?.length === 0 && activeTab === 'salary' && !isFutureMonth
                                                                ? 'No unpaid payroll records for this month'
                                                                : 'No payroll records found'}
                                                        </p>
                                                        <p className="text-[11px] text-slate-400">
                                                            {currentDataSet.rows?.length === 0 && activeTab === 'salary' && !isFutureMonth
                                                                ? 'All staff for this month may already be marked paid in Payment History or moved to Hold Tab'
                                                                : 'Try modifying search filters, month selection or verify database records'}
                                                        </p>
                                                        {(searchTerm || selectedShop !== 'ALL') && (
                                                            <button
                                                                type="button"
                                                                onClick={() => { setSearchTerm(''); setSelectedShop('ALL'); setCurrentPage(1); }}
                                                                className="mt-1 px-2.5 py-1 text-[11px] font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-md transition-colors cursor-pointer"
                                                            >
                                                                Clear filters
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>

                                    {/* Summary Totals Footer Row */}
                                    {filteredRows.length > 0 && (
                                        <tfoot className="bg-slate-100/95 border-t-2 border-slate-300 font-bold text-xs sticky bottom-0 z-10 backdrop-blur-sm">
                                            <tr>
                                                {(activeTab === 'salary' || activeTab === 'hold') && (
                                                    <td className="px-3 py-2 text-center text-slate-400 font-mono text-[11px]">
                                                        ∑
                                                    </td>
                                                )}
                                                {(activeTab === 'salary' ? salaryData.headers : activeTab === 'hold' ? holdData.headers : historyData.headers)
                                                    .filter(header => !hiddenColumns.has(header))
                                                    .map((header, idx) => {
                                                        const hName = header?.toLowerCase() || '';
                                                        if (hName === 'name') {
                                                            return (
                                                                <td key={idx} className="px-3 py-2 text-left text-slate-900 font-bold whitespace-nowrap text-xs">
                                                                    Total Summary ({filteredRowsForSummary.length} staff)
                                                                </td>
                                                            );
                                                        }
                                                        if (hName === 'emp id' || hName.includes('id')) {
                                                            return <td key={idx} className="px-3 py-2 text-center text-slate-400 font-mono text-[11px]">—</td>;
                                                        }
                                                        if (hName === 'salary' || hName === 'basic salary') {
                                                            return (
                                                                <td key={idx} className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 font-bold whitespace-nowrap text-xs">
                                                                    ₹{totalBaseSalarySum.toLocaleString()}
                                                                </td>
                                                            );
                                                        }
                                                        if (hName === 'basic salary' || hName === 'prorated salary') {
                                                            return (
                                                                <td key={idx} className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 font-bold whitespace-nowrap text-xs">
                                                                    ₹{totalProratedSum.toLocaleString()}
                                                                </td>
                                                            );
                                                        }
                                                        if (hName === 'monthly advance' || hName === 'advance') {
                                                            return (
                                                                <td key={idx} className="px-3 py-2 text-right font-mono tabular-nums text-rose-700 font-bold whitespace-nowrap text-xs">
                                                                    ₹{totalDeductionsSum.toLocaleString()}
                                                                </td>
                                                            );
                                                        }
                                                        if (hName === 'fixed advance') {
                                                            return (
                                                                <td key={idx} className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 font-bold whitespace-nowrap text-xs">
                                                                    ₹{totalFixedAdvSum.toLocaleString()}
                                                                </td>
                                                            );
                                                        }
                                                        if (hName === 'final salary' || hName === 'net salary') {
                                                            return (
                                                                <td key={idx} className="px-3 py-2 text-right font-mono tabular-nums text-emerald-800 font-extrabold whitespace-nowrap text-xs">
                                                                    ₹{totalNetPayableSum.toLocaleString()}
                                                                </td>
                                                            );
                                                        }
                                                        return (
                                                            <td key={idx} className="px-3 py-2 text-center text-slate-400 font-mono text-[11px]">
                                                                —
                                                            </td>
                                                        );
                                                    })}
                                            </tr>
                                        </tfoot>
                                    )}
                                </table>
                            </div>
                            {renderPagination()}
                        </>
                    )}
                </div>
            )}

            {showSchemaModal && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-xl shadow-2xl border border-gray-100 max-w-lg w-full overflow-hidden transition-all transform scale-100">
                        <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-slate-50">
                            <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                                <Database size={16} className="text-indigo-600" />
                                Database Table Required
                            </h3>
                            <button
                                onClick={() => setShowSchemaModal(false)}
                                className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-full hover:bg-gray-200"
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="p-5">
                            <p className="text-xs text-gray-600 mb-3 leading-relaxed">
                                The <code>payroll</code> table or its columns are missing from your Supabase database. Please copy the SQL code below, open your <strong>Supabase SQL Editor</strong>, paste and run it to create the table or migrate its columns.
                            </p>
                            <div className="relative bg-slate-950 rounded-lg p-3.5 mb-4">
                                <pre className="text-[10px] text-emerald-400 font-mono overflow-x-auto max-h-48 scrollbar-thin whitespace-pre-wrap">
                                    {`CREATE TABLE IF NOT EXISTS hr_management_payroll (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    employee_id VARCHAR(255) NOT NULL,
    year INTEGER NOT NULL,
    month VARCHAR(50) NOT NULL,
    total_month_days INTEGER DEFAULT 0,
    total_present INTEGER DEFAULT 0,
    extra_days INTEGER DEFAULT 0,
    salary NUMERIC DEFAULT 0,
    advance_deduction NUMERIC DEFAULT 0,
    breakage_deduction NUMERIC DEFAULT 0,
    medical_deduction NUMERIC DEFAULT 0,
    rto_deduction NUMERIC DEFAULT 0,
    prorated_salary NUMERIC DEFAULT 0,
    seasonal_bonus NUMERIC DEFAULT 0,
    referral_bonus NUMERIC DEFAULT 0,
    net_salary NUMERIC DEFAULT 0,
    is_verified BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    UNIQUE (employee_id, year, month)
);

-- For existing hr_management_payroll tables without unique constraint:
ALTER TABLE hr_management_payroll 
ADD CONSTRAINT hr_management_payroll_emp_year_month_key 
UNIQUE (employee_id, year, month);`}
                                </pre>
                                <button
                                    onClick={() => {
                                        navigator.clipboard.writeText(`ALTER TABLE hr_management_payroll ADD CONSTRAINT hr_management_payroll_emp_year_month_key UNIQUE (employee_id, year, month);`);
                                        toast.success("SQL copied to clipboard!");
                                    }}
                                    className="absolute top-2 right-2 px-2 py-1 bg-slate-800 hover:bg-slate-700 text-[10px] text-gray-300 rounded font-medium transition-colors cursor-pointer"
                                >
                                    Copy SQL
                                </button>
                            </div>
                            <div className="flex justify-end gap-2">
                                <button
                                    onClick={() => setShowSchemaModal(false)}
                                    className="px-3.5 py-1.5 border border-gray-200 rounded text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Payslip PDF Modal */}
            {selectedPayslip && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
                        {/* Modal Header Actions */}
                        <div className="flex items-center justify-between px-6 py-3 bg-slate-100 border-b border-slate-200 print:hidden shrink-0">
                            <span className="text-xs font-black uppercase tracking-wider text-slate-700">Payslip Preview</span>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => {
                                        const printContent = document.getElementById('printable-payslip');
                                        if (printContent) {
                                            const win = window.open('', '_blank');
                                            win.document.write(`
                                                <!DOCTYPE html>
                                                <html>
                                                    <head>
                                                        <title>Payslip - ${selectedPayslip.name}</title>
                                                        <script src="https://cdn.tailwindcss.com"></script>
                                                        <style>
                                                            @page { size: auto; margin: 15mm; }
                                                            * {
                                                                -webkit-print-color-adjust: exact !important;
                                                                print-color-adjust: exact !important;
                                                                color-adjust: exact !important;
                                                            }
                                                            body { font-family: ui-sans-serif, system-ui, sans-serif; background: white !important; }
                                                        </style>
                                                    </head>
                                                    <body>
                                                        <div className="max-w-3xl mx-auto p-4">
                                                            ${printContent.innerHTML}
                                                        </div>
                                                        <script>
                                                            setTimeout(() => {
                                                                window.print();
                                                                window.close();
                                                            }, 600);
                                                        </script>
                                                    </body>
                                                </html>
                                            `);
                                            win.document.close();
                                        }
                                    }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                >
                                    <Printer size={14} />
                                    Print
                                </button>
                                <button
                                    onClick={() => {
                                        const printContent = document.getElementById('printable-payslip');
                                        if (printContent) {
                                            const win = window.open('', '_blank');
                                            win.document.write(`
                                                <!DOCTYPE html>
                                                <html>
                                                    <head>
                                                        <title>Payslip_${selectedPayslip.name}_${selectedPayslip.month}_${selectedPayslip.year}</title>
                                                        <script src="https://cdn.tailwindcss.com"></script>
                                                        <style>
                                                            @page { size: auto; margin: 15mm; }
                                                            * {
                                                                -webkit-print-color-adjust: exact !important;
                                                                print-color-adjust: exact !important;
                                                                color-adjust: exact !important;
                                                            }
                                                            body { font-family: ui-sans-serif, system-ui, sans-serif; background: white !important; }
                                                        </style>
                                                    </head>
                                                    <body>
                                                        <div className="max-w-3xl mx-auto p-4">
                                                            ${printContent.innerHTML}
                                                        </div>
                                                        <script>
                                                            setTimeout(() => {
                                                                window.print();
                                                                window.close();
                                                            }, 600);
                                                        </script>
                                                    </body>
                                                </html>
                                            `);
                                            win.document.close();
                                        }
                                    }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                >
                                    <Download size={14} />
                                    Download PDF
                                </button>
                                <button
                                    onClick={() => setSelectedPayslip(null)}
                                    className="p-1.5 bg-white border border-slate-200 text-slate-500 hover:text-slate-800 rounded-lg transition-colors cursor-pointer ml-1"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                        </div>

                        {/* Printable Payslip Card with Scroll */}
                        <div className="p-8 font-sans text-slate-800 bg-white overflow-y-auto custom-scrollbar flex-1" id="printable-payslip">
                            {/* 1. Header Banner */}
                            <div className="bg-[#1e3a8a] text-white p-6 rounded-xl flex justify-between items-center mb-6">
                                <div>
                                    <h1 className="text-2xl font-black tracking-tight">{selectedPayslip.shopName ? (shopFullNameMap[selectedPayslip.shopName] || selectedPayslip.shopName) : '—'}</h1>
                                    <p className="text-xs text-blue-200 font-semibold mt-0.5">Employee Payslip — Confidential</p>
                                </div>
                                <div className="text-right">
                                    <span className="text-[10px] font-bold uppercase tracking-widest text-blue-300 block">PAY PERIOD</span>
                                    <span className="text-lg font-black">{selectedPayslip.month} {selectedPayslip.year}</span>
                                </div>
                            </div>

                            {/* 2. Employee Details Card */}
                            <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 flex flex-wrap justify-between items-center gap-4 mb-6">
                                <div>
                                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Employee Name</span>
                                    <span className="text-sm font-black text-slate-900">{selectedPayslip.name}</span>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Employee Code</span>
                                    <span className="text-sm font-mono font-bold text-slate-800">{selectedPayslip.empId}</span>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Status</span>
                                    <span className="text-sm font-black text-emerald-600 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200 uppercase">
                                        PAID
                                    </span>
                                </div>
                            </div>

                            {/* 3. Salary Summary Cards */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                                <div className="p-4 bg-blue-50/50 border border-blue-200/80 rounded-xl">
                                    <span className="text-[11px] font-extrabold text-slate-600 block">Contracted Monthly Salary</span>
                                    <span className="text-2xl font-black text-blue-900 mt-1 block">
                                        ₹{(Number(selectedPayslip.salary) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                    </span>
                                    <span className="text-[10px] text-slate-500 font-medium block mt-1">As per employee record - 30 calendar days</span>
                                </div>
                                <div className="p-4 bg-emerald-50/60 border border-emerald-200/80 rounded-xl">
                                    <span className="text-[11px] font-extrabold text-emerald-800 block">Earned Basic Salary</span>
                                    <span className="text-2xl font-black text-emerald-700 mt-1 block">
                                        ₹{(Number(selectedPayslip.prorated) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                    </span>
                                    <span className="text-[10px] text-emerald-600 font-medium block mt-1">
                                        For {selectedPayslip.present} present days @ ₹{selectedPayslip.salary > 0 ? (selectedPayslip.salary / 30).toFixed(2) : '0.00'}/day
                                    </span>
                                </div>
                            </div>

                            {/* 4. Attendance Summary */}
                            <div className="mb-6">
                                <span className="text-xs font-black uppercase tracking-wider text-slate-600 mb-2 block">
                                    ATTENDANCE SUMMARY — {selectedPayslip.month} {selectedPayslip.year} (30 days)
                                </span>
                                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center">
                                        <span className="text-lg font-black text-slate-900 block">{selectedPayslip.totalDays}</span>
                                        <span className="text-[10px] font-bold text-slate-500 uppercase">Payable Days</span>
                                    </div>
                                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-center">
                                        <span className="text-lg font-black text-emerald-700 block">{selectedPayslip.present}</span>
                                        <span className="text-[10px] font-bold text-emerald-600 uppercase">Present</span>
                                    </div>
                                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-center">
                                        <span className="text-lg font-black text-rose-700 block">{Math.max(0, 30 - selectedPayslip.present)}</span>
                                        <span className="text-[10px] font-bold text-rose-600 uppercase">Absent</span>
                                    </div>
                                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-center">
                                        <span className="text-lg font-black text-amber-700 block">0</span>
                                        <span className="text-[10px] font-bold text-amber-600 uppercase">On Leave</span>
                                    </div>
                                    <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl text-center">
                                        <span className="text-lg font-black text-purple-700 block">{selectedPayslip.extraDays || 0}</span>
                                        <span className="text-[10px] font-bold text-purple-600 uppercase">Extra Days</span>
                                    </div>
                                    <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-center">
                                        <span className="text-lg font-black text-indigo-700 block">0</span>
                                        <span className="text-[10px] font-bold text-indigo-600 uppercase">Holiday</span>
                                    </div>
                                </div>
                            </div>

                            {/* 5. Earnings & Deductions Tables */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                                {/* EARNINGS */}
                                <div className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
                                    <div>
                                        <span className="text-xs font-black uppercase tracking-wider text-slate-500 block border-b pb-2 mb-3">EARNINGS</span>
                                        <div className="flex justify-between items-center py-1 text-xs">
                                            <span className="text-slate-600 font-medium">Earned Basic ({selectedPayslip.present} present days)</span>
                                            <span className="font-bold text-slate-900">₹{(Number(selectedPayslip.prorated) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                        </div>
                                        {Number(selectedPayslip.wayOff) > 0 && (
                                            <div className="flex justify-between items-center py-1 text-xs">
                                                <span className="text-slate-600 font-medium">Way Off</span>
                                                <span className="font-bold text-slate-900">₹{(Number(selectedPayslip.wayOff) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                            </div>
                                        )}
                                        {(Number(selectedPayslip.seasonal) > 0 || Number(selectedPayslip.referral) > 0) && (
                                            <div className="flex justify-between items-center py-1 text-xs">
                                                <span className="text-slate-600 font-medium">Bonuses (Seasonal/Referral)</span>
                                                <span className="font-bold text-slate-900">₹{((Number(selectedPayslip.seasonal) || 0) + (Number(selectedPayslip.referral) || 0)).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex justify-between items-center pt-3 border-t border-slate-200 mt-3 font-bold text-xs">
                                        <span className="text-slate-900 uppercase">Gross Salary</span>
                                        <span className="text-emerald-600 text-sm font-black">
                                            ₹{((Number(selectedPayslip.prorated) || 0) + (Number(selectedPayslip.wayOff) || 0) + (Number(selectedPayslip.seasonal) || 0) + (Number(selectedPayslip.referral) || 0)).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                </div>

                                {/* DEDUCTIONS */}
                                <div className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
                                    <div>
                                        <span className="text-xs font-black uppercase tracking-wider text-slate-500 block border-b pb-2 mb-3">DEDUCTIONS</span>
                                        {Number(selectedPayslip.fixedAdv) > 0 && (
                                            <div className="flex justify-between items-center py-1 text-xs">
                                                <span className="text-slate-600 font-medium">Fixed Advance Balance</span>
                                                <span className="font-mono text-slate-700">₹{(Number(selectedPayslip.fixedAdv) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                            </div>
                                        )}
                                        <div className="flex justify-between items-center py-1 text-xs">
                                            <span className="text-slate-600 font-medium">Monthly Advance Deduction</span>
                                            <span className="font-mono text-rose-600">-₹{(Number(selectedPayslip.advance) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                        </div>
                                        {Number(selectedPayslip.breakage) > 0 && (
                                            <div className="flex justify-between items-center py-1 text-xs">
                                                <span className="text-slate-600 font-medium">Breakage Deduction</span>
                                                <span className="font-mono text-rose-600">-₹{(Number(selectedPayslip.breakage) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                            </div>
                                        )}
                                        {Number(selectedPayslip.medical) > 0 && (
                                            <div className="flex justify-between items-center py-1 text-xs">
                                                <span className="text-slate-600 font-medium">Medical Deduction</span>
                                                <span className="font-mono text-rose-600">-₹{(Number(selectedPayslip.medical) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                            </div>
                                        )}
                                        {Number(selectedPayslip.rto) > 0 && (
                                            <div className="flex justify-between items-center py-1 text-xs">
                                                <span className="text-slate-600 font-medium">RTO Deduction</span>
                                                <span className="font-mono text-rose-600">-₹{(Number(selectedPayslip.rto) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex justify-between items-center pt-3 border-t border-slate-200 mt-3 font-bold text-xs">
                                        <span className="text-slate-900 uppercase">Total Deductions</span>
                                        <span className="text-rose-600 text-sm font-black">
                                            -₹{((Number(selectedPayslip.advance) || 0) + (Number(selectedPayslip.breakage) || 0) + (Number(selectedPayslip.medical) || 0) + (Number(selectedPayslip.rto) || 0)).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* 6. Net Salary Banner */}
                            <div className="bg-[#1e3a8a] text-white p-5 rounded-xl flex justify-between items-center">
                                <div>
                                    <span className="text-sm font-black block">Net Salary (Take Home)</span>
                                    <span className="text-[11px] text-blue-200 block mt-0.5">
                                        Gross ₹{((Number(selectedPayslip.prorated) || 0) + (Number(selectedPayslip.wayOff) || 0) + (Number(selectedPayslip.seasonal) || 0) + (Number(selectedPayslip.referral) || 0)).toLocaleString(undefined, { minimumFractionDigits: 2 })} &nbsp; Deductions ₹{((Number(selectedPayslip.advance) || 0) + (Number(selectedPayslip.breakage) || 0) + (Number(selectedPayslip.medical) || 0) + (Number(selectedPayslip.rto) || 0)).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                    </span>
                                </div>
                                <span className="text-3xl font-black tracking-tight text-white">
                                    ₹{(Number(selectedPayslip.netSalary) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                </span>
                            </div>

                            {/* Footer Notes */}
                            <div className="mt-6 pt-4 border-t border-slate-100 flex justify-between items-center text-[10px] text-slate-400">
                                <span>Generated on: {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                                <span>This is a system-generated payslip. No signature required.</span>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Mark as Paid Shop Selection Modal */}
            {showMarkAsPaidModal && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-in fade-in duration-150">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200">
                        <div className="flex items-center justify-between px-6 py-4 bg-slate-50 border-b border-slate-200">
                            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                                <CheckCircle2 size={18} className="text-emerald-600" />
                                Select Shop for Payment Generation
                            </h3>
                            <button
                                onClick={() => {
                                    setShowMarkAsPaidModal(false);
                                    setPendingPaidRows([]);
                                }}
                                className="p-1 text-slate-400 hover:text-slate-600 rounded transition-colors cursor-pointer"
                            >
                                <X size={16} />
                            </button>
                        </div>
                        <div className="p-6">
                            <p className="text-xs text-slate-600 mb-4 font-medium">
                                You are about to mark <span className="font-bold text-slate-900">{pendingPaidRows.length} employee record(s)</span> as Paid. Select the Shop Name to assign to all selected employees:
                            </p>
                            <label className="block text-xs font-bold uppercase text-slate-500 mb-1.5">Shop Name</label>
                            <select
                                value={modalShopSelection}
                                onChange={(e) => setModalShopSelection(e.target.value)}
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer mb-6"
                            >
                                {shopsList.length === 0 ? (
                                    <option value="" disabled>No shops available</option>
                                ) : (
                                    shopsList.map(s => (
                                        <option key={s} value={s}>{s}</option>
                                    ))
                                )}
                            </select>
                            <div className="flex justify-end items-center gap-3">
                                <button
                                    onClick={() => {
                                        setShowMarkAsPaidModal(false);
                                        setPendingPaidRows([]);
                                    }}
                                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={confirmMarkAsPaidWithShop}
                                    disabled={isSavingToDB}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {isSavingToDB ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                                    Confirm & Generate Paid
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {/* Employee Overview Modal */}
            <EmployeeOverviewModal
                isOpen={previewModal.isOpen}
                onClose={() => setPreviewModal(prev => ({ ...prev, isOpen: false }))}
                employee={previewModal.employee}
                initialMonth={previewModal.month}
                initialTab={previewModal.tab}
            />
        </div>
    );
};

export default Payroll;