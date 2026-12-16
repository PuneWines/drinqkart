import React, { useEffect, useState, useCallback, useMemo } from 'react';
import EmployeeOverviewModal from '../components/EmployeeOverviewModal';
import { Search, Download, Calendar, Loader2, CheckCircle, X, Clock, Pencil, Filter, Users, User, Clock as ClockIcon, TrendingUp, Database, RefreshCw, ChevronLeft, ChevronRight, ChevronRight as ChevronRightIcon, Plus, ChevronDown, FileText } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '../lib/supabase';
import useShopStore from '../../purchase/store/useShopStore';
import { useAuth } from '../../../context/AuthContext';
import { getPagePermission, getUserAssignedShops, isUserSuperadmin } from '../../../utils/permissionUtils';
import { isLeavePayable } from '../utils/leavePayable';
import { isValidPunchAfter6AM } from '../utils/punchFilter';
const ALL_DEVICES_OPTION = { name: 'ALL DEVICES', serial: 'ALL', apiName: 'ALL' };

// Module-level shared formatter and helpers to eliminate allocation churn
const kolkataTimeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: 'numeric',
  hour12: false
});

const parseToMinutes = (tStr) => {
  if (!tStr) return 0;
  try {
    const clean = tStr.trim().toUpperCase();
    const isPM = clean.endsWith('PM');
    const isAM = clean.endsWith('AM');
    let timePart = clean;
    if (isPM || isAM) {
      timePart = clean.slice(0, -2).trim();
    }
    const [hStr, mStr] = timePart.split(':');
    let h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10) || 0;
    if (isPM && h < 12) h += 12;
    if (isAM && h === 12) h = 0;
    return h * 60 + m;
  } catch (e) {
    return 0;
  }
};


// Resolve store location from punch attendance log device serial or device_id
const resolvePunchedStore = (attendance, deviceMapping = [], devices = []) => {
  if (!attendance) return null;
  const serial = (attendance.serial_number || attendance.serialNo || '').toString().trim();

  if (serial && serial !== '-' && serial !== 'ALL') {
    const matchedDevice = devices.find(d => d.serial && d.serial.toString().trim().toLowerCase() === serial.toLowerCase());
    if (matchedDevice && matchedDevice.name !== 'ALL DEVICES') {
      return matchedDevice.name;
    }
    if (deviceMapping && deviceMapping.length > 0) {
      const matchedMapping = deviceMapping.find(m => m.serialNo && m.serialNo.toString().trim().toLowerCase() === serial.toLowerCase());
      if (matchedMapping && matchedMapping.storeName && matchedMapping.storeName.toUpperCase() !== 'MUMBAI') {
        return matchedMapping.storeName;
      }
    }
  }

  if (attendance.store_name && attendance.store_name !== '-' && attendance.store_name.toUpperCase() !== 'MUMBAI') {
    return attendance.store_name.toString().trim();
  }

  return null;
};

const parseDojToYYYYMMDD = (rawDoj) => {
  if (!rawDoj) return null;
  const str = String(rawDoj).trim();
  if (!str || str === '-' || str === 'null' || str === 'undefined') return null;

  if (str.match(/^\d{4}-\d{2}-\d{2}/)) {
    return str.substring(0, 10);
  }

  const ddmmyyyy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (ddmmyyyy) {
    const d = String(ddmmyyyy[1]).padStart(2, '0');
    const m = String(ddmmyyyy[2]).padStart(2, '0');
    const y = ddmmyyyy[3];
    return `${y}-${m}-${d}`;
  }

  try {
    const dObj = new Date(str);
    if (!isNaN(dObj.getTime())) {
      const y = dObj.getFullYear();
      const m = String(dObj.getMonth() + 1).padStart(2, '0');
      const d = String(dObj.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  } catch (e) {}

  return null;
};


// IST Timezone offset (UTC+5:30)
const IST_OFFSET = 5.5 * 60 * 60 * 1000;

// Robust helper to resolve matching employee profile from hr_management_employees cache, with fallback to master setting users account
const resolveEmployeeProfile = (emp, employeesData = [], masterUsers = []) => {
  if (!emp) return null;
  const targetId = String(emp.employee_id || emp.id || emp.code || emp.employeeCode || '').trim().toLowerCase();
  const targetIdClean = targetId.replace(/^0+/, '');
  const targetName = String(emp.name || emp.user_name || emp.name_as_per_aadhar || emp.employeeName || '').trim().toLowerCase();

  // 1. If an employee ID exists, strictly match by employee ID in hr_management_employees
  if (targetId && targetIdClean) {
    const hrMatch = (employeesData || []).find(e => {
      const eEmpId = String(e.employee_id || e.employee_code || e.code || '').trim().toLowerCase();
      const eEmpIdClean = eEmpId.replace(/^0+/, '');
      const eId = String(e.id || '').trim().toLowerCase();
      return (targetId === eEmpId || targetIdClean === eEmpIdClean || targetId === eId);
    });
    if (hrMatch) return hrMatch;

    // Fallback: check master setting users account (users table) by employee_id or id
    const userMatch = (masterUsers || []).find(u => {
      const uEmpId = String(u.employee_id || '').trim().toLowerCase();
      const uEmpIdClean = uEmpId.replace(/^0+/, '');
      const uId = String(u.id || '').trim().toLowerCase();
      return (targetId === uEmpId || targetIdClean === uEmpIdClean || targetId === uId);
    });
    if (userMatch) {
      return {
        id: userMatch.employee_id || userMatch.id,
        employee_id: userMatch.employee_id || userMatch.id,
        name: userMatch.user_name,
        user_name: userMatch.user_name,
        name_as_per_aadhar: userMatch.user_name,
        joining_place: userMatch.shop_name,
        shop_name: userMatch.shop_name,
        designation: userMatch.role || userMatch.Designation || 'User',
        candidate_photo: userMatch.profile_image || userMatch.HR_SYSTEM_employee_details?.candidate_photo,
        photo_url: userMatch.profile_image,
        isFromMasterUsers: true
      };
    }
    return null;
  }

  // 2. Only if NO employee ID is present, match by exact name or whole word tokens
  if (targetName) {
    const hrMatch = (employeesData || []).find(e => {
      const eName = String(e.name_as_per_aadhar || e.user_name || e.name || '').trim().toLowerCase();
      if (!eName) return false;
      if (targetName === eName) return true;
      const eTokens = eName.split(/\s+/);
      const targetTokens = targetName.split(/\s+/);
      if (targetTokens.length === 1 && eTokens.includes(targetTokens[0])) return true;
      return false;
    });
    if (hrMatch) return hrMatch;

    const userMatch = (masterUsers || []).find(u => {
      const uName = String(u.user_name || '').trim().toLowerCase();
      return uName === targetName;
    });
    if (userMatch) {
      return {
        id: userMatch.employee_id || userMatch.id,
        employee_id: userMatch.employee_id || userMatch.id,
        name: userMatch.user_name,
        user_name: userMatch.user_name,
        name_as_per_aadhar: userMatch.user_name,
        joining_place: userMatch.shop_name,
        shop_name: userMatch.shop_name,
        designation: userMatch.role || userMatch.Designation || 'User',
        candidate_photo: userMatch.profile_image || userMatch.HR_SYSTEM_employee_details?.candidate_photo,
        photo_url: userMatch.profile_image,
        isFromMasterUsers: true
      };
    }
    return null;
  }

  return null;
};

// Robust helper to resolve employee photo / candidate_photo from all possible properties
const getEmployeePhoto = (emp, employeesData = [], masterUsers = []) => {
  if (!emp) return null;
  const directPhoto = emp.candidate_photo || emp.candidatePhoto || emp.photo_url || emp.photo || emp.avatar_url || emp.avatar || emp.profile_photo || emp.image_url || emp.image || emp.HR_SYSTEM_employee_data?.candidate_photo || emp.HR_SYSTEM_employee_data?.candidatePhoto || emp.details?.candidate_photo || emp.details?.photo_url;
  if (directPhoto && typeof directPhoto === 'string' && directPhoto.trim().length > 0) {
    return directPhoto.trim();
  }

  const profile = resolveEmployeeProfile(emp, employeesData, masterUsers);
  if (profile) {
    const details = profile.HR_SYSTEM_employee_data || profile.details || {};
    const p = profile.candidate_photo || profile.candidatePhoto || profile.photo_url || profile.photo || profile.avatar_url || profile.avatar || profile.profile_photo || profile.image_url || profile.image || details.candidate_photo || details.candidatePhoto || details.photo_url || details.photo;
    if (p && typeof p === 'string' && p.trim().length > 0) {
      return p.trim();
    }
  }

  return null;
};

// Format to ISO string in its original timezone (no offset)
const formatToISTISOString = (timeStr) => {
  if (!timeStr || timeStr === '-') return null;
  if (timeStr instanceof Date) {
    const tzoffset = timeStr.getTimezoneOffset() * 60000;
    const localISOTime = (new Date(timeStr.getTime() - tzoffset)).toISOString().slice(0, -1);
    return localISOTime;
  }

  let formatted = timeStr.trim().replace(' ', 'T');
  if (formatted.includes('+')) {
    formatted = formatted.split('+')[0];
  } else if (formatted.endsWith('Z')) {
    formatted = formatted.slice(0, -1);
  }

  const timeParts = formatted.split('T')[1] || '';
  if (timeParts.split(':').length === 2) {
    formatted = formatted + ':00';
  }
  return formatted;
};

// Parse a date-time string assuming it represents a time in IST
const parseISTToDate = (dateStr) => {
  if (!dateStr || dateStr === '-') return null;
  try {
    let cleanStr = dateStr;
    if (cleanStr.includes('+')) {
      cleanStr = cleanStr.split('+')[0];
    } else if (cleanStr.endsWith('Z')) {
      cleanStr = cleanStr.slice(0, -1);
    }

    let formatted = cleanStr.trim().replace(' ', 'T');
    const timeParts = formatted.split('T')[1] || '';
    if (timeParts.split(':').length === 2) {
      formatted = formatted + ':00';
    }
    formatted = formatted + '+05:30';
    const d = new Date(formatted);
    if (!isNaN(d.getTime())) return d;
    return null;
  } catch (e) {
    return null;
  }
};

// Convert UTC to IST
const convertUTCToIST = (utcDateStr) => {
  if (!utcDateStr || utcDateStr === '-') return '-';
  const d = parseISTToDate(utcDateStr);
  return d || utcDateStr;
};

// Format time in IST
const formatTimeIST = (utcDateStr) => {
  if (!utcDateStr || utcDateStr === '-') return '-';
  try {
    const d = parseISTToDate(utcDateStr);
    if (!d) return utcDateStr;
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    }).format(d);
  } catch (e) {
    return utcDateStr;
  }
};

// Convert 12h time string (e.g., '10:00 AM') to 24h format (e.g., '10:00')
const convert12hTo24h = (time12h) => {
  if (!time12h || time12h === '-') return "";
  try {
    const cleanStr = time12h.trim().replace(/\u202f|\u00a0/g, ' ').replace(/\s+/g, ' ');
    const parts = cleanStr.split(' ');
    if (parts.length < 2) return "";
    const timeParts = parts[0].split(':');
    let hour = parseInt(timeParts[0], 10);
    const minute = parseInt(timeParts[1], 10);
    const ampm = parts[1].toUpperCase();

    if (ampm === 'PM' && hour < 12) {
      hour += 12;
    } else if (ampm === 'AM' && hour === 12) {
      hour = 0;
    }

    const hh = hour.toString().padStart(2, '0');
    const mm = minute.toString().padStart(2, '0');
    return `${hh}:${mm}`;
  } catch (e) {
    return "";
  }
};

// Convert 24h time string (e.g., '14:00') to 12h AM/PM format (e.g., '2:00 PM')
const convert24hTo12h = (time24) => {
  if (!time24 || time24 === '-') return "";
  try {
    const trimmed = time24.trim();
    if (trimmed.toLowerCase().includes('am') || trimmed.toLowerCase().includes('pm')) {
      return trimmed.replace(/\s+/g, ' ');
    }
    const parts = trimmed.split(':');
    if (parts.length < 2) return trimmed;
    let hour = parseInt(parts[0], 10);
    const minute = parseInt(parts[1], 10);
    if (isNaN(hour) || isNaN(minute)) return trimmed;
    const ampm = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12;
    if (hour === 0) hour = 12;
    const mm = minute.toString().padStart(2, '0');
    return `${hour}:${mm} ${ampm}`;
  } catch (e) {
    return time24;
  }
};

// Format full date-time in IST
const formatDateTimeIST = (utcDateStr) => {
  if (!utcDateStr || utcDateStr === '-') return '-';
  try {
    const d = parseISTToDate(utcDateStr);
    if (!d) return utcDateStr;

    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(d);

    const getVal = (type) => parts.find(p => p.type === type).value;
    return `${getVal('year')}-${getVal('month')}-${getVal('day')} ${getVal('hour')}:${getVal('minute')}:${getVal('second')}`;
  } catch (e) {
    return utcDateStr;
  }
};

// Format date for display (without time)
const formatDateIST = (utcDateStr) => {
  if (!utcDateStr || utcDateStr === '-') return '-';
  try {
    const d = parseISTToDate(utcDateStr);
    if (!d) return utcDateStr;

    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(d);

    const getVal = (type) => parts.find(p => p.type === type).value;
    return `${getVal('year')}-${getVal('month')}-${getVal('day')}`;
  } catch (e) {
    return utcDateStr;
  }
};

// Status colors and labels - compact version
const STATUS_CONFIG = {
  'Present': { color: 'bg-green-100 text-green-700', label: 'P', fullLabel: 'Present', bgColor: 'bg-green-200/60' },
  'Late': { color: 'bg-orange-100 text-orange-700', label: 'L', fullLabel: 'Late', bgColor: 'bg-orange-200/60' },
  'Absent': { color: 'bg-red-100 text-red-700', label: 'A', fullLabel: 'Absent', bgColor: 'bg-red-200/40' },
  'Half Day': { color: 'bg-yellow-100 text-yellow-700', label: 'H', fullLabel: 'Half Day', bgColor: 'bg-yellow-200/60' },
  'Weekly Off': { color: 'bg-indigo-100 text-indigo-700', label: 'WO', fullLabel: 'Weekly Off', bgColor: 'bg-indigo-100/60' },
  'Holiday': { color: 'bg-purple-100 text-purple-700', label: 'HD', fullLabel: 'Holiday', bgColor: 'bg-purple-200/60' },
  'Day Off': { color: 'bg-gray-100 text-gray-700', label: 'DO', fullLabel: 'Day Off', bgColor: 'bg-gray-200' },
  'Future': { color: 'bg-transparent text-gray-300 font-normal', label: '-', fullLabel: 'Future', bgColor: 'bg-transparent' },
};

// Cell look for On Leave days: payable leave is blue, loss of pay / non payable is red
const LEAVE_CELL_CONFIG = {
  payable: { color: 'bg-sky-100 text-sky-700', label: 'PL', fullLabel: 'Paid Leave' },
  unpaid: { color: 'bg-red-100 text-red-700', label: 'LP', fullLabel: 'Loss of Pay' },
};

const AttendanceDaily = () => {
  const { user: authUser } = useAuth();
  const canModify = getPagePermission(authUser, 'hr', 'Daily Attendance').canModify;
  const getLocalDateString = (date = new Date()) => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };
  const todayDate = getLocalDateString();
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [searchTerm, setSearchTerm] = useState('');
  const [biometricDevices, setBiometricDevices] = useState([ALL_DEVICES_OPTION]);
  const [selectedDevice, setSelectedDevice] = useState(ALL_DEVICES_OPTION);
  useEffect(() => {
    const loadDevices = async () => {
      const { data } = await supabase
        .from('shop')
        .select('shop_name, device_serial, api_name')
        .not('device_serial', 'is', null)
        .neq('device_serial', '');
      if (data && data.length > 0) {
        setBiometricDevices([
          ALL_DEVICES_OPTION,
          ...data.map(s => ({
            name: s.shop_name,
            serial: s.device_serial.trim(),
            apiName: s.api_name ? s.api_name.trim() : s.shop_name
          }))
        ]);
      }
    };
    loadDevices();
  }, []);
  const [selectedStore, setSelectedStore] = useState('ALL');
  const [attendanceData, setAttendanceData] = useState([]);
  const [holidaysData, setHolidaysData] = useState([]); // Store holidays from public.holidays table
  const [viewMode, setViewMode] = useState('daily');
  const [selectedDate, setSelectedDate] = useState(todayDate);
  const [employeesData, setEmployeesData] = useState([]); // Store employees table data
  const [masterUsers, setMasterUsers] = useState([]); // Store master setting users account
  const [matchFilter, setMatchFilter] = useState('ALL'); // 'ALL', 'MATCHED', 'UNMATCHED'
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL', 'Present', 'Late', 'Absent', 'Half Day'
  const [currentPage, setCurrentPage] = useState(1);
  const [rosterData, setRosterData] = useState([]); // Store shift_roster data
  const [hoveredCell, setHoveredCell] = useState(null); // Track hovered { empId, idx } for precise per-employee hover

  // Reset page to 1 on filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedStore, matchFilter, statusFilter, selectedDate]);

  const handleDateChange = (dateStr) => {
    if (!dateStr) return;
    setSelectedDate(dateStr);
    const newDateObj = new Date(dateStr);
    if (!isNaN(newDateObj.getTime())) {
      if (newDateObj.getMonth() !== currentMonth.getMonth() || newDateObj.getFullYear() !== currentMonth.getFullYear()) {
        setCurrentMonth(newDateObj);
      }
    }
  };
  const [employees, setEmployees] = useState([]);
  const [rawLogs, setRawLogs] = useState([]);
  const [joiningData, setJoiningData] = useState([]);
  const [deviceMapping, setDeviceMapping] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState(0);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [editingCell, setEditingCell] = useState(null);
  const [tempStatus, setTempStatus] = useState('');
  const [tempInTime, setTempInTime] = useState('');
  const [tempOutTime, setTempOutTime] = useState('');
  const [tempManualPunches, setTempManualPunches] = useState({ "1": "", "2": "", "3": "", "4": "", "5": "", "6": "" });
  const [newPunchTime, setNewPunchTime] = useState('');
  const [isSlidePanelOpen, setIsSlidePanelOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  // Preview Window State (Profile Avatar Click Overview Modal)
  const [previewModal, setPreviewModal] = useState({
    isOpen: false,
    employee: null,
    month: new Date(),
    tab: 'timecard', // 'timecard' or 'timeline'
    loading: false
  });

  const openPreviewWindow = (employee) => {
    const empProfile = resolveEmployeeProfile(employee, employeesData, masterUsers);
    const details = empProfile?.HR_SYSTEM_employee_data || empProfile?.details || {};
    const photo = getEmployeePhoto(employee, employeesData, masterUsers);
    const resolvedEmpId = employee.employee_id || employee.id || empProfile?.employee_id || empProfile?.id;
    const resolvedName = employee.name || empProfile?.name_as_per_aadhar || empProfile?.user_name || empProfile?.name;

    const enrichedEmp = {
      ...(empProfile || {}),
      ...(details || {}),
      ...employee,
      id: resolvedEmpId,
      employee_id: resolvedEmpId,
      name: resolvedName,
      candidate_photo: photo,
      photo_url: photo,
      db_id: empProfile?.id || employee.db_id || employee.id,
      date_of_joining: empProfile?.date_of_joining || empProfile?.doj || employee?.date_of_joining || employee?.doj
    };
    setPreviewModal({
      isOpen: true,
      employee: enrichedEmp,
      month: new Date(currentMonth),
      tab: 'timecard',
      loading: false
    });
    fetchEmployeePayroll(enrichedEmp);
  };

  // Employee Payroll History state
  const [payrollRecords, setPayrollRecords] = useState([]);
  const [payrollLoading, setPayrollLoading] = useState(false);

  // Employee Learning Progress state
  const [learningSubmission, setLearningSubmission] = useState(null);
  const [learningLoading, setLearningLoading] = useState(false);

  const fetchEmployeeLearning = async (emp) => {
    if (!emp) return;
    setLearningLoading(true);
    try {
      const empIdStr = String(emp.employee_id || emp.id || emp.code || '').trim().toLowerCase();
      const empNameStr = String(emp.name || emp.user_name || '').trim().toLowerCase();

      const { data, error } = await supabase
        .from('hr_learning_submissions')
        .select('*')
        .order('id', { ascending: false });

      if (error) throw error;

      const matched = (data || []).find(s => {
        const subEmpId = String(s.employee_id || '').trim().toLowerCase();
        const subEmpName = String(s.employee_name || '').trim().toLowerCase();
        if (empIdStr) {
          return subEmpId === empIdStr || subEmpId.replace(/^0+/, '') === empIdStr.replace(/^0+/, '');
        }
        return Boolean(empNameStr && subEmpName && empNameStr === subEmpName);
      });

      if (matched) {
        let tasksArr = [];
        if (typeof matched.tasks_data === 'string') {
          try { tasksArr = JSON.parse(matched.tasks_data); } catch (e) { tasksArr = []; }
        } else if (Array.isArray(matched.tasks_data)) {
          tasksArr = matched.tasks_data;
        }
        setLearningSubmission({ ...matched, tasks: tasksArr });
      } else {
        setLearningSubmission(null);
      }
    } catch (e) {
      console.error("Failed to fetch employee learning submission:", e);
      setLearningSubmission(null);
    } finally {
      setLearningLoading(false);
    }
  };

  const fetchEmployeePayroll = async (emp) => {
    if (!emp) return;
    setPayrollLoading(true);
    try {
      const empIdStr = String(emp.employee_id || emp.id || emp.code || '').trim().toLowerCase();
      const { data, error } = await supabase
        .from('hr_management_payroll')
        .select('*');

      if (error) throw error;

      const filtered = (data || []).filter(r => {
        const idCol = String(r.employee_id || r.employee_code || '').trim().toLowerCase();
        if (empIdStr) {
          return idCol === empIdStr || idCol.replace(/^0+/, '') === empIdStr.replace(/^0+/, '');
        }
        return false;
      });
      setPayrollRecords(filtered);
    } catch (e) {
      console.error("Failed to fetch employee payroll records:", e);
      setPayrollRecords([]);
    } finally {
      setPayrollLoading(false);
    }
  };

  // Manual attendance marking state
  const [isMarkModalOpen, setIsMarkModalOpen] = useState(false);
  const [allEmployees, setAllEmployees] = useState([]);
  const [markEmployeeId, setMarkEmployeeId] = useState('');
  const [markStatus, setMarkStatus] = useState('Present');
  const [markInTime, setMarkInTime] = useState('');
  const [markOutTime, setMarkOutTime] = useState('');
  const [markEmployeeSearch, setMarkEmployeeSearch] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [leavesData, setLeavesData] = useState([]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!event.target.closest('.employee-select-container')) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleRefresh = async () => {
    try {
      setLoading(true);
      await Promise.all([
        fetchEmployeesTable(),
        fetchRosterData(null, selectedDate),
        fetchLeavesData(),
        fetchHolidaysData(selectedDate),
        syncDeviceLogs()
      ]);
    } catch (err) {
      console.error('Error refreshing data:', err);
    } finally {
      setLoading(false);
    }
  };

  const [inactiveEmpIds, setInactiveEmpIds] = useState(new Set());
  const [inactiveEmpNames, setInactiveEmpNames] = useState(new Set());

  // Fetch employees from hr_management_employees table & active status from users table
  const fetchEmployeesTable = async () => {
    try {
      let allEmployeesData = [];
      let page = 0;
      const pageSize = 1000;
      let hasMore = true;

      while (hasMore) {
        const { data, error } = await supabase
          .from('hr_management_employees')
          .select('*')
          .order('id', { ascending: true })
          .range(page * pageSize, (page + 1) * pageSize - 1);

        if (error) throw error;

        if (data && data.length > 0) {
          allEmployeesData = [...allEmployeesData, ...data];
          if (data.length < pageSize) {
            hasMore = false;
          } else {
            page++;
          }
        } else {
          hasMore = false;
        }
      }

      setEmployeesData(allEmployeesData);

      // Fetch users table to build inactive sets and masterUsers
      const { data: usersData } = await supabase.from('users').select('*');
      setMasterUsers(usersData || []);
      const inactIds = new Set();
      const inactNames = new Set();
      (usersData || []).forEach(u => {
        const rawStatus = u.status ?? u.is_active ?? 'active';
        const isInactive =
          rawStatus === false ||
          rawStatus === 0 ||
          ['inactive', 'resigned', 'terminated', 'left', 'disabled', 'false', '0'].includes(String(rawStatus).toLowerCase().trim());

        if (isInactive) {
          const empId = (u.employee_id || '').toString().trim().toLowerCase();
          const uname = (u.user_name || u.username || u.emp_name || '').toString().trim().toLowerCase();
          if (empId) inactIds.add(empId);
          if (uname) inactNames.add(uname);
        }
      });
      setInactiveEmpIds(inactIds);
      setInactiveEmpNames(inactNames);

      return allEmployeesData;
    } catch (error) {
      console.error('Error fetching hr_management_employees table:', error);
      return [];
    }
  };

  // Precomputed Profile Map and Matched Employees Set for O(1) instantaneous lookups
  const { empProfileMap, matchedEmployeeIdsSet } = useMemo(() => {
    const profileMap = new Map();
    const matchedSet = new Set();

    (employeesData || []).forEach(e => {
      const id = String(e.id || '').trim().toLowerCase();
      const empId = String(e.employee_id || e.employee_code || e.code || '').trim().toLowerCase();
      const numId = empId ? empId.replace(/^0+/, '') : (id ? id.replace(/^0+/, '') : '');

      if (id) {
        profileMap.set(id, e);
        matchedSet.add(id);
      }
      if (empId) {
        profileMap.set(empId, e);
        matchedSet.add(empId);
      }
      if (numId) {
        profileMap.set(numId, e);
        matchedSet.add(numId);
      }
    });

    (masterUsers || []).forEach(u => {
      const id = String(u.id || '').trim().toLowerCase();
      const empId = String(u.employee_id || '').trim().toLowerCase();
      const numId = empId ? empId.replace(/^0+/, '') : (id ? id.replace(/^0+/, '') : '');

      const userProfile = {
        id: u.employee_id || u.id,
        employee_id: u.employee_id || u.id,
        name: u.user_name,
        user_name: u.user_name,
        name_as_per_aadhar: u.user_name,
        joining_place: u.shop_name,
        shop_name: u.shop_name,
        designation: u.role || u.Designation || 'User',
        candidate_photo: u.profile_image || u.HR_SYSTEM_employee_details?.candidate_photo,
        photo_url: u.profile_image,
        isFromMasterUsers: true
      };

      if (id) {
        if (!profileMap.has(id)) profileMap.set(id, userProfile);
        matchedSet.add(id);
      }
      if (empId) {
        if (!profileMap.has(empId)) profileMap.set(empId, userProfile);
        matchedSet.add(empId);
      }
      if (numId) {
        if (!profileMap.has(numId)) profileMap.set(numId, userProfile);
        matchedSet.add(numId);
      }
    });

    return { empProfileMap: profileMap, matchedEmployeeIdsSet: matchedSet };
  }, [employeesData, masterUsers]);

  // Check if employee exists in employees table or master users (O(1))
  const isEmployeeInTable = useCallback((employeeId) => {
    if (!employeeId) return false;
    const cleanId = String(employeeId).trim().toLowerCase();
    const numCleanId = cleanId.replace(/^0+/, '');
    return matchedEmployeeIdsSet.has(cleanId) || (Boolean(numCleanId) && matchedEmployeeIdsSet.has(numCleanId));
  }, [matchedEmployeeIdsSet]);

  // Fetch roster data from shift_roster table
  const fetchRosterData = async (employeeId, dateStr) => {
    try {
      const parsedDate = dateStr ? new Date(dateStr) : currentMonth;
      const year = parsedDate.getFullYear();
      const month = String(parsedDate.getMonth() + 1).padStart(2, '0');
      const startDayStr = `${year}-${month}-01`;
      const lastDay = new Date(year, parsedDate.getMonth() + 1, 0).getDate();
      const endDayStr = `${year}-${month}-${String(lastDay).padStart(2, '0')}`;

      const { data, error } = await supabase
        .from('hr_management_shift_roster')
        .select('*')
        .gte('date', startDayStr)
        .lte('date', endDayStr)
        .order('id', { ascending: true });

      if (error) throw error;
      setRosterData(data || []);
    } catch (error) {
      console.error('Error fetching roster data:', error);
    }
  };

  const rosterMap = useMemo(() => {
    const map = new Map();
    (rosterData || []).forEach(r => {
      if (!r.date) return;
      const cleanEmpId = String(r.employee_id || '').trim().toLowerCase();
      const numEmpId = cleanEmpId.replace(/^0+/, '');
      map.set(`${cleanEmpId}_${r.date}`, r);
      if (numEmpId && numEmpId !== cleanEmpId) {
        map.set(`${numEmpId}_${r.date}`, r);
      }
    });
    return map;
  }, [rosterData]);

  // Get roster for an employee on a specific date (O(1))
  const getEmployeeRoster = useCallback((employeeId, date) => {
    if (!employeeId || !date) return null;
    const cleanId = String(employeeId).trim().toLowerCase();
    const numId = cleanId.replace(/^0+/, '');
    return rosterMap.get(`${cleanId}_${date}`) || (numId ? rosterMap.get(`${numId}_${date}`) : null) || null;
  }, [rosterMap]);

  // Fetch leaves from hr_management_leaves
  const fetchLeavesData = async () => {
    try {
      const { data, error } = await supabase
        .from('hr_management_leaves')
        .select('*');
      if (!error && data) {
        setLeavesData(data);
      }
    } catch (e) {
      console.warn('Could not fetch leaves data:', e);
    }
  };

  const leavesMap = useMemo(() => {
    const map = new Map();
    (leavesData || []).forEach(l => {
      const lEmpId = (l.employee_id || l.employeeId || '').toString().trim().toLowerCase();
      const numId = lEmpId.replace(/^0+/, '');
      const st = (l.status || '').trim().toLowerCase();
      const isApproved = !st || st === 'approved';
      if (!isApproved) return;
      if (!map.has(lEmpId)) map.set(lEmpId, []);
      map.get(lEmpId).push(l);
      if (numId && numId !== lEmpId) {
        if (!map.has(numId)) map.set(numId, []);
        map.get(numId).push(l);
      }
    });
    return map;
  }, [leavesData]);

  const getLeaveForEmployeeAndDate = useCallback((empIdClean, date) => {
    if (!empIdClean || !date) return null;
    const numId = empIdClean.replace(/^0+/, '');
    const userLeaves = leavesMap.get(empIdClean) || (numId ? leavesMap.get(numId) : null) || [];
    return userLeaves.find(l => {
      const from = l.from_date || l.fromDate;
      const to = l.to_date || l.toDate;
      return from && to && from <= date && to >= date;
    }) || null;
  }, [leavesMap]);

  // Fetch holidays from public.holidays table
  const fetchHolidaysData = async (dateStr) => {
    try {
      const parsedDate = dateStr ? new Date(dateStr) : currentMonth;
      const year = parsedDate.getFullYear();
      const month = String(parsedDate.getMonth() + 1).padStart(2, '0');
      const startDayStr = `${year}-${month}-01`;
      const lastDay = new Date(year, parsedDate.getMonth() + 1, 0).getDate();
      const endDayStr = `${year}-${month}-${String(lastDay).padStart(2, '0')}`;

      const { data, error } = await supabase
        .from('holidays')
        .select('*')
        .gte('holiday_date', startDayStr)
        .lte('holiday_date', endDayStr)
        .order('holiday_date', { ascending: true });

      if (!error && data) {
        setHolidaysData(data);
      }
    } catch (e) {
      console.warn('Could not fetch holidays data:', e);
    }
  };

  const holidaysMap = useMemo(() => {
    const map = new Map();
    (holidaysData || []).forEach(h => {
      const d = (h.holiday_date || '').trim();
      if (d) map.set(d, h);
    });
    return map;
  }, [holidaysData]);

  // Helper to check if a specific date is a global company holiday (O(1))
  const getHolidayForDate = useCallback((date) => {
    if (!date) return null;
    return holidaysMap.get(date.trim()) || null;
  }, [holidaysMap]);

  // Helper to find leave info or reason for an absent streak
  const getLeaveInfoForStreak = (employeeId, startFullDate, endFullDate, streak = []) => {
    // 1. Check leave applications from hr_management_leaves table
    if (leavesData && leavesData.length > 0) {
      const cleanId = employeeId?.toString().trim().toLowerCase();

      const matched = leavesData.find(l => {
        const lEmpId = (l.employee_id || l.employeeId)?.toString().trim().toLowerCase();
        if (lEmpId !== cleanId) return false;
        const from = l.from_date || l.fromDate;
        const to = l.to_date || l.toDate;
        if (!from || !to) return false;
        return from <= endFullDate && to >= startFullDate;
      });

      if (matched && (matched.reason || matched.remarks || matched.leave_type || matched.leaveType)) {
        return {
          reason: matched.reason || matched.remarks || null,
          leaveType: matched.leave_type || matched.leaveType || null
        };
      }
    }

    // 2. Check individual attendance records within the streak for reasons or remarks
    if (streak && streak.length > 0) {
      for (const item of streak) {
        const att = item.attendance;
        if (att) {
          const reason = att.reason || att.remarks || att.notes || att.note || att.punchMissReason;
          if (reason) {
            return {
              reason: reason,
              leaveType: att.leave_type || att.status || null
            };
          }
        }
      }
    }

    return { reason: null, leaveType: null };
  };

  // Format short date (e.g. "5 Jun")
  const formatDateRangeDisplay = (dateStr) => {
    if (!dateStr) return '';
    try {
      const [y, m, d] = dateStr.split('-');
      const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthShort = shortMonths[parseInt(m, 10) - 1] || '';
      return `${parseInt(d, 10)} ${monthShort}`;
    } catch (e) {
      return dateStr;
    }
  };

  const formatTime12h = (dateStr) => {
    if (!dateStr || dateStr === '-') return '-';
    try {
      if (dateStr.includes('AM') || dateStr.includes('PM')) {
        return dateStr;
      }
      return formatTimeIST(dateStr);
    } catch (e) {
      return dateStr;
    }
  };

  const formatDateDisplay = (dateStr) => {
    if (!dateStr) return '-';
    try {
      const istDate = convertUTCToIST(dateStr);
      if (istDate === '-' || typeof istDate === 'string') return dateStr;
      return istDate.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    } catch (e) {
      return dateStr;
    }
  };

  const calculateHoursMins = (diffMs) => {
    if (!diffMs || isNaN(diffMs) || diffMs <= 0) return '00:00:00';
    const totalSecs = Math.floor(diffMs / 1000);
    const hrs = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Helper to check if a time is before 9:00 AM (09:00 IST)
  const isBefore9AM = (timeStr) => {
    if (!timeStr || timeStr === '-') return false;
    try {
      const d = parseISTToDate(timeStr);
      if (!d) {
        // Fallback for simple time strings like "08:30 AM"
        const clean = timeStr.trim().toUpperCase();
        const isAM = clean.endsWith('AM');
        const isPM = clean.endsWith('PM');
        let timePart = clean;
        if (isAM || isPM) timePart = clean.slice(0, -2).trim();
        const [hStr] = timePart.split(':');
        let h = parseInt(hStr, 10);
        if (isAM && h === 12) h = 0;
        if (isPM && h < 12) h += 12;
        return h < 9;
      }
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(d);
      const getVal = (type) => parts.find(p => p.type === type)?.value;
      const h = parseInt(getVal('hour'), 10);
      return h < 9;
    } catch (e) {
      return false;
    }
  };

  // Clamps In-Time: No longer force-clamping to 10:00 AM; returns as-is if after 9:00 AM
  const clampInTimeTo10AM = (timeStr, dateContext = '') => {
    if (!timeStr || timeStr === '-') return timeStr;
    if (isBefore9AM(timeStr)) return '-';
    return timeStr;
  };

  // Helper to map any log between 11:30 PM and 11:59 PM to 11:00 PM
  const map1130PMTo11PM = (timeStr) => {
    if (!timeStr || timeStr === '-') return timeStr;
    try {
      const d = parseISTToDate(timeStr);
      if (!d) {
        const clean = timeStr.trim().toUpperCase();
        const isPM = clean.endsWith('PM');
        let timePart = clean;
        if (isPM || clean.endsWith('AM')) timePart = clean.slice(0, -2).trim();
        const [hStr, mStr] = timePart.split(':');
        let h = parseInt(hStr, 10);
        const m = parseInt(mStr, 10) || 0;
        if (isPM && h < 12) h += 12;
        if (h === 23 && m >= 30) {
          return '11:00 PM';
        }
        return timeStr;
      }
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).formatToParts(d);
      const getVal = (type) => parts.find(p => p.type === type)?.value;
      const h = parseInt(getVal('hour'), 10);
      const m = parseInt(getVal('minute'), 10);
      if (h === 23 && m >= 30) {
        return `${getVal('year')}-${getVal('month')}-${getVal('day')}T23:00:00`;
      }
      return timeStr;
    } catch (e) {
      return timeStr;
    }
  };

  // Clamps Out-Time to 11:00 PM (23:00) if it is between 11:30 PM and 11:59 PM or after
  const clampOutTimeTo11PM = (timeStr, dateContext = '') => {
    if (!timeStr || timeStr === '-') return timeStr;
    return map1130PMTo11PM(timeStr);
  };

  // Normalizes attendance record: Filters pre-9 AM punches and assigns first valid punch (>= 9 AM) as 1st Punch In
  const normalizeAttendanceRecord = (record) => {
    if (!record) return record;
    let modified = { ...record };

    const isManualRecord = Boolean(
      modified.manual_punches?.is_manual === true ||
      modified.manual_punches?.manual_override === true ||
      modified.manual_punches?.absent === true ||
      modified.manual_punches?.manual?.is_manual === true ||
      modified.manual_punches?.manual?.absent === true
    );

    // If marked absent explicitly (or manual punches has absent: true)
    // Weekly Off / Day Off / On Leave / Half Day / Holiday also store absent:true but keep their own status
    const keepsOwnStatus = ['Half Day', 'Weekly Off', 'Day Off', 'On Leave', 'Holiday', 'HOLIDAY'].includes(modified.status);
    if (modified.manual_punches?.absent === true || modified.manual_punches?.manual?.absent === true || (isManualRecord && modified.status === 'Absent')) {
      modified.status = keepsOwnStatus ? modified.status : 'Absent';
      modified.in_time = '-';
      modified.out_time = '-';
      modified.working_hour = '00:00:00';
      modified.late_minute = 0;
      return modified;
    }

    // Parse punch log if present
    let punchList = [];
    if (modified.punch_log && modified.punch_log !== '-') {
      punchList = modified.punch_log
        .split(/\s*\|\s*/)
        .filter(Boolean)
        .map(p => map1130PMTo11PM(p));
    }

    // Filter valid day punches (>= 6:00 AM) - logs between 12 AM to 6 AM are invalid
    const validDayPunches = punchList.filter(p => isValidPunchAfter6AM(p));

    // When punch between 12 AM and 9 AM is invalid, assign the first valid punch (>= 9 AM) as 1st Punch In
    if (validDayPunches.length > 0) {
      const firstDayPunch = validDayPunches[0];
      if (modified.attendance_date) {
        const clean = firstDayPunch.trim().toUpperCase();
        const isPM = clean.endsWith('PM');
        const isAM = clean.endsWith('AM');
        let timePart = clean;
        if (isPM || isAM) timePart = clean.slice(0, -2).trim();
        const [hStr, mStr] = timePart.split(':');
        let h = parseInt(hStr, 10);
        const m = parseInt(mStr, 10) || 0;
        if (isPM && h < 12) h += 12;
        if (isAM && h === 12) h = 0;
        const formattedH = String(h).padStart(2, '0');
        const formattedM = String(m).padStart(2, '0');
        modified.in_time = `${modified.attendance_date}T${formattedH}:${formattedM}:00`;
      }
    } else if (modified.in_time && modified.in_time !== '-') {
      if (isBefore9AM(modified.in_time)) {
        modified.in_time = '-';
        if (!isManualRecord) modified.status = 'Absent';
      }
    }

    // Calculate late minutes if in_time exists
    if (modified.in_time && modified.in_time !== '-') {
      const computedLate = calculateLateMinutes(modified.in_time, modified.attendance_date);
      if (modified.late_minute === undefined || modified.late_minute === null || !isManualRecord) {
        modified.late_minute = computedLate;
      }
    } else {
      modified.late_minute = 0;
    }

    // Set status for worked records (preserving custom/manual statuses like Half Day, Weekly Off, Day Off, On Leave, Holiday)
    const customStatuses = ['Half Day', 'Weekly Off', 'Day Off', 'On Leave', 'Holiday', 'HOLIDAY'];
    if (!isManualRecord) {
      if (!customStatuses.includes(modified.status)) {
        if (modified.in_time && modified.in_time !== '-') {
          modified.status = (modified.late_minute > 0) ? 'Late' : 'Present';
        } else {
          modified.status = modified.status || 'Absent';
        }
      }
    } else if (modified.status === 'Present' || modified.status === 'Late') {
      if (modified.late_minute > 0 && modified.status !== 'Present') {
        modified.status = 'Late';
      }
    }

    // If employee forgot to punch out (missing out_time or odd punches):
    // Wait until 11:30 PM of that date. If past 11:30 PM or past date and employee did not punch out,
    // set punch out time to their last valid punch (or in_time if only 1 punch existed).
    const now = new Date();
    const todayStr = getLocalDateString(now);
    const currentMins = now.getHours() * 60 + now.getMinutes();
    const isPast1130PM = currentMins >= (23 * 60 + 30);
    const isPastDate = modified.attendance_date && modified.attendance_date < todayStr;
    const isTodayPastCutoff = modified.attendance_date === todayStr && isPast1130PM;

    if (!modified.out_time || modified.out_time === '-' || modified.out_time === modified.in_time || validDayPunches.length % 2 === 1) {
      if (modified.in_time && modified.in_time !== '-') {
        if (isPastDate || isTodayPastCutoff) {
          // If multiple punches exist for the day, use the last valid punch as out_time; otherwise fallback to in_time
          if (validDayPunches.length > 1 && modified.attendance_date) {
            const lastPunch = validDayPunches[validDayPunches.length - 1];
            const clean = lastPunch.trim().toUpperCase();
            const isPM = clean.endsWith('PM');
            const isAM = clean.endsWith('AM');
            let timePart = clean;
            if (isPM || isAM) timePart = clean.slice(0, -2).trim();
            const [hStr, mStr] = timePart.split(':');
            let h = parseInt(hStr, 10);
            const m = parseInt(mStr, 10) || 0;
            if (isPM && h < 12) h += 12;
            if (isAM && h === 12) h = 0;
            const formattedH = String(h).padStart(2, '0');
            const formattedM = String(m).padStart(2, '0');
            modified.out_time = `${modified.attendance_date}T${formattedH}:${formattedM}:00`;
          } else {
            modified.out_time = modified.in_time;
          }
          modified.punch_miss = 'No';
        } else {
          // Still waiting before 11:30 PM today: keep out_time pending (-)
          modified.out_time = '-';
        }
      }
    }

    // 3. Clamp out_time to 11:00 PM if after 11:00 PM
    if (modified.out_time && modified.out_time !== '-') {
      const clampedOut = clampOutTimeTo11PM(modified.out_time);
      if (clampedOut !== modified.out_time) {
        modified.out_time = clampedOut;
      }
    }

    // Compute lunch and waste time from validDayPunches if 3 or more punches exist
    let actualLunchMs = 0;
    if (validDayPunches.length >= 3) {
      for (let i = 1; i < validDayPunches.length - 1; i += 2) {
        const pOut = parseISTToDate(validDayPunches[i]);
        const pIn = parseISTToDate(validDayPunches[i + 1]);
        if (pOut && pIn && pIn > pOut) {
          actualLunchMs += (pIn - pOut);
        }
      }
    }

    const standardLunchMs = 2.5 * 3600 * 1000;
    const wasteTimeMs = Math.max(0, actualLunchMs - standardLunchMs);
    const displayLunchMs = Math.min(actualLunchMs, standardLunchMs);

    if (actualLunchMs > 0) {
      modified.standard_lunch = calculateHoursMins(displayLunchMs);
      modified.waste_time = wasteTimeMs > 0 ? calculateHoursMins(wasteTimeMs) : '-';
    }

    // Recompute working hours with exact punch times (deducting lunch duration if present)
    if (modified.in_time && modified.out_time && modified.in_time !== '-' && modified.out_time !== '-') {
      modified.working_hour = calculateWorkHours(modified.in_time, modified.out_time, modified.attendance_date, modified.standard_lunch);
    }

    return modified;
  };

  const parseDurationMs = (durStr) => {
    if (!durStr || durStr === '-') return 0;
    try {
      const parts = durStr.trim().split(':').map(Number);
      if (parts.length === 3) {
        return ((parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0)) * 1000;
      } else if (parts.length === 2) {
        return ((parts[0] || 0) * 3600 + (parts[1] || 0) * 60) * 1000;
      }
      return 0;
    } catch (e) {
      return 0;
    }
  };

  const calculateWorkHours = (inStr, outStr, dateContext = '', lunchStr = '-') => {
    if (!inStr || !outStr || inStr === '-' || outStr === '-' || inStr === outStr) return '00:00:00';
    if (isBefore9AM(inStr)) return '00:00:00';
    try {
      const clampedOut = clampOutTimeTo11PM(outStr, dateContext);
      const inDate = parseISTToDate(inStr);
      const outDate = parseISTToDate(clampedOut);
      if (!inDate || !outDate || outDate <= inDate) return '00:00:00';

      let totalMs = outDate - inDate;
      const lunchMs = parseDurationMs(lunchStr);
      const netWorkMs = Math.max(0, totalMs - lunchMs);
      return calculateHoursMins(netWorkMs);
    } catch (e) {
      return '00:00:00';
    }
  };

  const calculateLateMinutes = (inStr, dateContext = '', shift = null) => {
    if (!inStr || inStr === '-') return 0;
    try {
      const inDate = parseISTToDate(inStr);
      if (!inDate) return 0;

      const parts = kolkataTimeFormatter.formatToParts(inDate);

      const hour = parseInt(parts.find(p => p.type === 'hour').value, 10);
      const minute = parseInt(parts.find(p => p.type === 'minute').value, 10);
      const totalMinutes = hour * 60 + minute;

      let officialStartTime = 10 * 60 + 0;
      let graceTimeThreshold = 10 * 60 + 10;

      if (shift?.start_time) {
        const [shiftH, shiftM] = shift.start_time.split(':').map(Number);
        officialStartTime = shiftH * 60 + shiftM;
        graceTimeThreshold = officialStartTime + 10;
      }

      if (totalMinutes >= graceTimeThreshold) {
        return totalMinutes - officialStartTime;
      }
      return 0;
    } catch (e) {
      return 0;
    }
  };

  // Save attendance to Supabase using UPSERT
  const saveAttendanceToDB = async (aggregatedData) => {
    if (!aggregatedData || aggregatedData.length === 0) return [];

    try {
      const dates = [...new Set(aggregatedData.map(item => item.Date))];

      // Fetch existing logs for these dates to preserve manual_punches
      const { data: existingLogs } = await supabase
        .from('hr_attendance')
        .select('*')
        .in('attendance_date', dates);

      const rows = aggregatedData.map(item => {
        const existing = existingLogs?.find(
          r => String(r.employee_id).trim().toLowerCase() === String(item.EmployeeID).trim().toLowerCase() && r.attendance_date === item.Date
        );

        const isExistingManual = existing && existing.manual_punches && (
          existing.manual_punches.is_manual === true ||
          existing.manual_punches.manual_override === true ||
          existing.manual_punches.absent === true ||
          existing.manual_punches.manual?.is_manual === true ||
          existing.manual_punches.manual?.absent === true ||
          ['Absent', 'Half Day', 'Weekly Off', 'Day Off', 'On Leave'].includes(existing.status)
        );

        if (isExistingManual) {
          return {
            employee_id: existing.employee_id,
            employee_name: existing.employee_name,
            attendance_date: existing.attendance_date,
            day: existing.day,
            designation: existing.designation,
            store_name: existing.store_name,
            device_id: existing.device_id,
            serial_number: existing.serial_number,
            in_time: existing.in_time,
            out_time: existing.out_time,
            working_hour: existing.working_hour,
            overtime: existing.overtime,
            late_minute: existing.late_minute,
            status: existing.status,
            standard_lunch: existing.standard_lunch,
            waste_time: existing.waste_time,
            punch_log: existing.punch_log || item.PunchLog,
            punch_log_status: existing.punch_log_status || item.PunchLogStatus,
            punch_miss: existing.punch_miss,
            punch_miss_msg: existing.punch_miss_msg,
            manual_punches: existing.manual_punches,
            updated_at: new Date()
          };
        }

        const apiManualPunches = {
          "1": "",
          "2": "",
          "3": "",
          "4": "",
          "5": ""
        };
        if (item.RawLogs) {
          item.RawLogs.forEach((logStr, idx) => {
            if (idx < 5) {
              try {
                const timePart = logStr.split(' ')[1] || '';
                apiManualPunches[(idx + 1).toString()] = timePart.substring(0, 5);
              } catch (e) {
                // ignore
              }
            }
          });
        }

        const computedLate = item.LateMinute !== undefined ? item.LateMinute : calculateLateMinutes(item.InTime, item.Date);
        const derivedStatus = item.Status || (computedLate > 0 ? 'Late' : 'Present');

        return {
          employee_id: item.EmployeeID,
          employee_name: item.EmployeeName,
          attendance_date: item.Date,
          day: item.Day,
          designation: item.Designation,
          store_name: item.StoreName,
          device_id: item.DeviceID,
          serial_number: item.AssignedSerial || item.SerialNumber,
          in_time: formatToISTISOString(item.InTime),
          out_time: formatToISTISOString(item.OutTime),
          working_hour: item.WorkingHour,
          overtime: item.Overtime,
          late_minute: computedLate,
          status: derivedStatus,
          standard_lunch: item.StandardLunch,
          waste_time: item.WasteTime,
          punch_log: item.PunchLog,
          punch_log_status: item.PunchLogStatus,
          punch_miss: item.PunchMiss,
          punch_miss_msg: item.PunchMissMsg,
          manual_punches: apiManualPunches,
          updated_at: new Date()
        };
      });

      const { data, error } = await supabase
        .from('hr_attendance')
        .upsert(rows, {
          onConflict: 'employee_id,attendance_date',
          ignoreDuplicates: false
        })
        .select();

      if (error) throw error;

      // console.log(`UPSERT complete: ${data?.length || 0} rows affected`);
      return data || [];
    } catch (err) {
      console.error('Error saving to Supabase:', err);
      throw err;
    }
  };

  // Sync only changed rows to Google Sheet
  const syncToMachineDataSheet = async (changedRows) => {
    if (!changedRows || changedRows.length === 0) return;

    setSyncing(true);
    setSyncProgress(0);
    const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbz009j6fH3ADRbVJYJGt2QnXu6si3isPR3CHvtv06W7DOEret6CEiJWc_PbDcKY5SSs/exec';
    const SPECIFIED_SPREADSHEET_ID = '1lg8cvRaYHpnR75bWxHoh-a30-gGL94-_WAnE7Zue6r8';

    let successCount = 0;
    let failCount = 0;
    const batchSize = 5;

    for (let i = 0; i < changedRows.length; i += batchSize) {
      const batch = changedRows.slice(i, i + batchSize);

      await Promise.all(batch.map(async (item) => {
        const formatTimeForSheet = (time) => {
          if (!time) return '-';
          return formatTimeIST(time);
        };

        const rowData = [
          item.employee_id || item.EmployeeID || '-',
          item.employee_name || item.EmployeeName || '-',
          item.attendance_date || item.Date || '-',
          formatTimeForSheet(item.in_time || item.InTime),
          formatTimeForSheet(item.out_time || item.OutTime),
          item.working_hour || item.WorkingHour || '-',
          item.store_name || item.StoreName || '-'
        ];

        try {
          const response = await fetch(SCRIPT_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              sheetName: 'Formatted_Attendance',
              spreadsheetId: SPECIFIED_SPREADSHEET_ID,
              action: 'insert',
              rowData: JSON.stringify(rowData)
            })
          });
          const text = await response.text();
          let result = {};
          try {
            result = JSON.parse(text);
          } catch (jsonErr) {
            console.warn('Google Apps Script returned non-JSON response:', text.substring(0, 100));
          }
          if (result.success) successCount++;
          else failCount++;
        } catch (err) {
          console.error('Sync failed for row:', item, err);
          failCount++;
        }
      }));

      setSyncProgress(Math.round((Math.min(i + batchSize, changedRows.length) / changedRows.length) * 100));
    }

    setSyncing(false);
    if (successCount > 0) {
      // console.log(`Synced ${successCount} changed records to Formatted_Attendance Sheet. ${failCount} failed.`);
    }
  };

  // Fetch attendance from Supabase
  const fetchAttendanceFromDB = async (targetMonth = currentMonth) => {
    setLoading(true);
    try {
      const startOfMonth = new Date(targetMonth.getFullYear(), targetMonth.getMonth(), 1);
      const endOfMonth = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0);

      const startDateStr = getLocalDateString(startOfMonth);
      const endDateStr = getLocalDateString(endOfMonth);

      // In Daily view, only fetch the single selectedDate instead of the entire month
      if (viewMode === 'daily' && selectedDate) {
        const { data: dayDataRaw, error: dayError } = await supabase
          .from('hr_attendance')
          .select('id, employee_id, store_id, attendance_date, punch_log, manual_punches, working_hour, standard_lunch, late_minute, status, shop(shop_name, device_serial)')
          .eq('attendance_date', selectedDate)
          .order('employee_id', { ascending: true });

        if (dayError) throw dayError;
        const normalized = (dayDataRaw || []).map(normalizeAttendanceRecord);
        setAttendanceData(normalized);
        setLoading(false);
        return normalized;
      }

      // Paginated fetch for month data to bypass server-side 1000 row limits
      let monthData = [];
      let page = 0;
      const pageSize = 1000;
      let hasMore = true;

      while (hasMore) {
        const { data, error } = await supabase
          .from('hr_attendance')
          .select('id, employee_id, store_id, attendance_date, punch_log, manual_punches, working_hour, standard_lunch, late_minute, status, shop(shop_name, device_serial)')
          .gte('attendance_date', startDateStr)
          .lte('attendance_date', endDateStr)
          .order('attendance_date', { ascending: true })
          .order('id', { ascending: true })
          .range(page * pageSize, (page + 1) * pageSize - 1);

        if (error) throw error;

        if (data && data.length > 0) {
          monthData = [...monthData, ...data];
          if (data.length < pageSize) {
            hasMore = false;
          } else {
            page++;
          }
        } else {
          hasMore = false;
        }
      }

      // Fetch today's data
      const { data: todayDataRaw, error: todayError } = await supabase
        .from('hr_attendance')
        .select('id, employee_id, store_id, attendance_date, punch_log, manual_punches, working_hour, standard_lunch, late_minute, status, shop(shop_name, device_serial)')
        .eq('attendance_date', todayDate)
        .order('employee_id', { ascending: true });

      if (todayError) throw todayError;
      const todayData = todayDataRaw || [];

      const withoutToday = monthData.filter(r => r.attendance_date !== todayDate);
      const mergedRaw = [...withoutToday, ...todayData];
      const merged = mergedRaw.map(normalizeAttendanceRecord);

      // console.log('🔍 [fetchAttendanceFromDB] Debugging Info:', {
        // todayDate,
        // startDateStr,
        // endDateStr,
        // monthDataLength: monthData.length,
        // todayDataLength: todayData.length,
        // withoutTodayLength: withoutToday.length,
        // mergedLength: merged.length,
        // recordsOnJune28: merged.filter(r => r.attendance_date === '2026-06-28')
      // });

      setAttendanceData(merged);

      const uniqueEmployees = [
        ...new Map(
          merged.map(item => {
            const cleanId = String(item.employee_id || '').trim();
            const numCleanId = cleanId.replace(/^0+/, '');
            const matchedProfile = employeesData.find(e =>
              (e.employee_id && String(e.employee_id).trim().toLowerCase() === cleanId.toLowerCase()) ||
              (e.id && String(e.id).trim().toLowerCase() === cleanId.toLowerCase()) ||
              Boolean(numCleanId && e.employee_id && String(e.employee_id).trim().toLowerCase().replace(/^0+/, '') === numCleanId)
            );
            const resolvedName = matchedProfile ? (matchedProfile.name_as_per_aadhar || matchedProfile.user_name || matchedProfile.name || item.employee_name) : item.employee_name;
            return [
              cleanId.toLowerCase(),
              {
                id: cleanId,
                name: (resolvedName && resolvedName !== 'Unknown') ? resolvedName : (item.employee_name || 'Employee'),
                designation: item.designation || matchedProfile?.designation || matchedProfile?.Designation || '-',
                store_name: item.store_name || matchedProfile?.joining_place || matchedProfile?.shop_name || '-'
              }
            ];
          }).filter(([k]) => Boolean(k))
        ).values()
      ];

      setEmployees(uniqueEmployees);

      // Fetch roster data for the selected month
      await fetchRosterData(null, startDateStr);
      await fetchLeavesData();
      await fetchHolidaysData(startDateStr);

      // console.log(`Loaded ${merged.length} records (month: ${withoutToday.length} + today: ${todayData.length})`);
    } catch (err) {
      console.error('Error fetching from Supabase:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchAllEmployees = async () => {
    try {
      // 1. Fetch all employees from the 'hr_management_employees' table (matched employees)
      let dbEmployees = [];
      let page = 0;
      const pageSize = 1000;
      let hasMore = true;

      while (hasMore) {
        const { data, error } = await supabase
          .from('hr_management_employees')
          .select('employee_id, name_as_per_aadhar, designation, joining_company_name, joining_place')
          .order('id', { ascending: true })
          .range(page * pageSize, (page + 1) * pageSize - 1);

        if (error) throw error;

        if (data && data.length > 0) {
          dbEmployees = [...dbEmployees, ...data];
          if (data.length < pageSize) {
            hasMore = false;
          } else {
            page++;
          }
        } else {
          hasMore = false;
        }
      }

      const verifiedIds = new Set(dbEmployees.map(emp => emp.employee_id?.toString().trim().toLowerCase()).filter(Boolean));

      // 2. Fetch unique employees from the 'attendance_logs' table (for unmatched employees)
      let allLogs = [];
      page = 0;
      hasMore = true;

      while (hasMore) {
        const { data, error } = await supabase
          .from('hr_management_attendance_logs')
          .select('employee_id, employee_name, designation, store_name')
          .not('employee_id', 'is', null)
          .order('id', { ascending: true })
          .range(page * pageSize, (page + 1) * pageSize - 1);

        if (error) throw error;

        if (data && data.length > 0) {
          allLogs = [...allLogs, ...data];
          if (data.length < pageSize) {
            hasMore = false;
          } else {
            page++;
          }
        } else {
          hasMore = false;
        }
      }

      const logEmployeesMap = new Map();
      allLogs.forEach(log => {
        const empId = log.employee_id?.toString().trim();
        if (empId) {
          logEmployeesMap.set(empId.toLowerCase(), {
            employee_id: empId,
            employee_name: log.employee_name,
            designation: log.designation,
            store_name: log.store_name
          });
        }
      });

      const unmatchedEmployees = [];
      for (const [key, logEmp] of logEmployeesMap.entries()) {
        if (!verifiedIds.has(key)) {
          unmatchedEmployees.push({
            employee_id: logEmp.employee_id,
            employee_name: logEmp.employee_name || 'Unmatched Employee',
            designation: logEmp.designation || '-',
            store_name: logEmp.store_name || '-',
            is_matched: false
          });
        }
      }

      const matchedEmployees = dbEmployees.map(emp => ({
        employee_id: emp.employee_id,
        employee_name: emp.user_name || emp.name_as_per_aadhar || 'No Name',
        designation: emp.Designation || emp.designation || '-',
        store_name: emp.shop_name || emp.joining_place || '-',
        is_matched: true
      }));

      const combinedEmployees = [...matchedEmployees, ...unmatchedEmployees];
      setAllEmployees(combinedEmployees);

    } catch (err) {
      console.error('Error fetching attendance employees:', err);
    }
  };

  useEffect(() => {
    if (isMarkModalOpen) {
      fetchAllEmployees();
    }
  }, [isMarkModalOpen]);

  useEffect(() => {
    if (isMarkModalOpen) {
      setMarkEmployeeId('');
      setMarkStatus('Present');
      setMarkInTime(`${selectedDate}T10:00`);
      setMarkOutTime(`${selectedDate}T18:00`);
      setMarkEmployeeSearch('');
      setIsDropdownOpen(false);
    }
  }, [isMarkModalOpen, selectedDate]);

  const handleMarkSubmit = async (e) => {
    e.preventDefault();
    if (!markEmployeeId) {
      alert('Please select an employee');
      return;
    }

    try {
      let manualPunches = null;
      if (markStatus !== 'Absent') {
        const getHM = (timeStr) => {
          if (!timeStr) return '';
          const parts = timeStr.split('T');
          const timePart = parts[1] || parts[0];
          return timePart.substring(0, 5); // Ensure HH:MM format
        };
        manualPunches = {
          "1": getHM(markInTime) ? convert24hTo12h(getHM(markInTime)) : "",
          "2": getHM(markOutTime) ? convert24hTo12h(getHM(markOutTime)) : "",
          "3": "",
          "4": "",
          "5": "",
          "6": ""
        };
      } else {
        manualPunches = {
          "absent": true
        };
      }

      await updateAttendanceStatus(
        markEmployeeId,
        selectedDate,
        markStatus,
        markStatus === 'Absent' ? null : markInTime,
        markStatus === 'Absent' ? null : markOutTime,
        manualPunches
      );
      setIsMarkModalOpen(false);
    } catch (err) {
      console.error('Error marking attendance:', err);
    }
  };

  // Sync device logs helper for custom date range via Edge Function
  const syncLogsForRange = async (queryStart, queryEnd, targetMonth = currentMonth) => {
    setLoading(true);
    setError(null);

    try {
      // Ensure device mapping from shop table is populated
      const currentMapping = biometricDevices
        .filter(d => d.serial && d.serial !== 'ALL')
        .map(d => ({ serialNo: d.serial, storeName: d.name }));
      setDeviceMapping(currentMapping);

      const deviceFilter = selectedDevice.name === 'ALL DEVICES'
        ? 'ALL'
        : (selectedDevice.serial || selectedDevice.name);

      const { data, error: fnError } = await supabase.functions.invoke('HR_SYSTEM_Sync_Daily_Attendance', {
        body: {
          fromDate: queryStart,
          toDate: queryEnd,
          device: deviceFilter
        }
      });

      if (fnError) {
        console.error('Edge function attendance sync error:', fnError);
        throw new Error(fnError.message || 'Biometric sync failed');
      }

      await fetchAttendanceFromDB(targetMonth);
    } catch (error) {
      console.error('Error syncing device logs:', error);
      setError(error.message);
    } finally {
      setLoading(false);
    }
  };

  // Sync device logs
  const syncDeviceLogs = async () => {
    const startOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1);
    const endOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0);
    const startDateStr = getLocalDateString(startOfMonth);
    const endDateStr = getLocalDateString(endOfMonth);
    await syncLogsForRange(startDateStr, endDateStr, currentMonth);
  };

  // Sync only today's logs
  const syncTodayLogs = async () => {
    const today = new Date();
    if (today.getMonth() !== currentMonth.getMonth() || today.getFullYear() !== currentMonth.getFullYear()) {
      setCurrentMonth(today);
    }
    setSelectedDate(todayDate);
    await fetchAttendanceFromDB(today);
  };

  // Helper to compute metrics from manual punches
  // shift: optional shift_roster entry { start_time, end_time, shift_type }
  const calculateMetricsFromManualPunches = (punches, dateStr, shift = null) => {
    const convertTo24h = (v) => {
      if (!v) return "";
      const s = v.toString().trim();
      if (s.toLowerCase().includes('am') || s.toLowerCase().includes('pm')) {
        return convert12hTo24h(s);
      }
      return s;
    };

    const time1 = convertTo24h(punches["1"]);
    const time2 = convertTo24h(punches["2"]);
    const time3 = convertTo24h(punches["3"]);
    const time4 = convertTo24h(punches["4"]);
    const time5 = convertTo24h(punches["5"]);
    const time6 = convertTo24h(punches["6"]);

    let activeTimes = [time1, time2, time3, time4, time5, time6].filter(Boolean);

    if (activeTimes.length === 0) {
      return {
        in_time: null,
        out_time: null,
        punch_log: "-",
        punch_log_status: "Bahar",
        punch_miss: "No",
        punch_miss_msg: "",
        working_hour: "00:00:00",
        late_minute: 0,
        status: null
      };
    }

    // Sort chronologically
    activeTimes.sort();

    // ── RULE 1: If user punches before shift start_time (or default 10:00 AM), clamp to official shift start ──
    let officialStartHHMM = "10:00";
    if (shift?.start_time) {
      const parts = shift.start_time.split(':');
      officialStartHHMM = `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
    }

    if (activeTimes[0] < officialStartHHMM) {
      activeTimes[0] = officialStartHHMM;
    }

    // ── RULE 3: After 5th punch, assume 6th OUT punch is 11:00 PM (23:00) ──
    if (activeTimes.length === 5) {
      activeTimes.push("23:00");
    }

    // ── RULE 2: Set last punch (Out-Time) to 11:00 PM (23:00) even if punched after 11 PM ──
    if (activeTimes.length > 1) {
      const lastIdx = activeTimes.length - 1;
      if (activeTimes[lastIdx] > "23:00") {
        activeTimes[lastIdx] = "23:00";
      }
    }

    const formatDateTime = (timeVal) => {
      return `${dateStr}T${timeVal}:00`;
    };

    const in_time = formatDateTime(activeTimes[0]);
    const out_time = activeTimes.length > 1 ? formatDateTime(activeTimes[activeTimes.length - 1]) : null;

    const formatTime12hLocal = (timeVal) => {
      try {
        const [hStr, mStr] = timeVal.split(":");
        const h = parseInt(hStr, 10);
        const m = parseInt(mStr, 10);
        const ampm = h >= 12 ? "PM" : "AM";
        const displayH = h % 12 === 0 ? 12 : h % 12;
        const displayM = m.toString().padStart(2, "0");
        return `${displayH}:${displayM} ${ampm}`;
      } catch (e) {
        return timeVal;
      }
    };

    const punch_log = activeTimes.map(formatTime12hLocal).join(" | ");

    // ── Late calculation ──────────────────────────────────────────────────
    // If a shift is assigned for this employee on this date, use the shift
    // start_time + 10-minute grace window. Otherwise fall back to 10:10 default.
    let late_minute = 0;
    try {
      const inDate = parseISTToDate(in_time);
      if (inDate) {
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'Asia/Kolkata',
          hour: 'numeric',
          minute: 'numeric',
          hour12: false
        }).formatToParts(inDate);
        const hour = parseInt(parts.find(p => p.type === 'hour').value, 10);
        const minute = parseInt(parts.find(p => p.type === 'minute').value, 10);
        const totalMinutes = hour * 60 + minute;

        let officialStart = 10 * 60;       // 10:00 default
        let graceThreshold = 10 * 60 + 10;  // 10:10 default

        if (shift?.start_time) {
          const [shiftH, shiftM] = shift.start_time.split(':').map(Number);
          officialStart = shiftH * 60 + shiftM;
          graceThreshold = officialStart + 10;
        }

        late_minute = totalMinutes >= graceThreshold ? totalMinutes - officialStart : 0;
      }
    } catch (e) {
      late_minute = 0;
    }

    // ── Lunch & Waste Time Calculation ──────────────────────────────────
    // When employee has 3 or more punches:
    // Punches: [In, Lunch Out, Lunch In, Out] or additional mid-day breaks
    let actualLunchMs = 0;
    if (activeTimes.length >= 3) {
      for (let i = 1; i < activeTimes.length - 1; i += 2) {
        const [hOut, mOut] = activeTimes[i].split(':').map(Number);
        const [hIn, mIn] = activeTimes[i + 1].split(':').map(Number);
        const outMinutes = (hOut || 0) * 60 + (mOut || 0);
        const inMinutes = (hIn || 0) * 60 + (mIn || 0);
        if (inMinutes > outMinutes) {
          actualLunchMs += (inMinutes - outMinutes) * 60 * 1000;
        }
      }
    }

    const standardLunchMs = 2.5 * 3600 * 1000;
    const wasteTimeMs = Math.max(0, actualLunchMs - standardLunchMs);
    const displayLunchMs = Math.min(actualLunchMs, standardLunchMs);

    const standard_lunch = actualLunchMs > 0 ? calculateHoursMins(displayLunchMs) : "-";
    const waste_time = wasteTimeMs > 0 ? calculateHoursMins(wasteTimeMs) : "-";

    // Working hours = (Total Duration between 1st & Last Punch) - (Total Lunch Duration)
    let working_hour = "00:00:00";
    if (out_time && in_time) {
      try {
        const inDate = parseISTToDate(in_time);
        const outDate = parseISTToDate(out_time);
        if (inDate && outDate && outDate > inDate) {
          const totalSpanMs = outDate - inDate;
          const netWorkMs = Math.max(0, totalSpanMs - actualLunchMs);
          working_hour = calculateHoursMins(netWorkMs);
        }
      } catch (e) {
        working_hour = "00:00:00";
      }
    }

    const punch_miss = activeTimes.length === 1 ? "Yes" : "No";
    let punch_miss_msg = "";
    if (activeTimes.length === 1) {
      const hours = parseInt(activeTimes[0].split(":")[0], 10);
      punch_miss_msg = hours >= 15 ? "Morning Punch Miss" : "Evening Punch Miss";
    }

    const punch_log_status = activeTimes.length % 2 === 1 ? "Andar" : "Bahar";

    // At least one punch → status is Present or Late (never Absent)
    const status = late_minute > 0 ? "Late" : "Present";

    return {
      in_time,
      out_time,
      punch_log,
      punch_log_status,
      punch_miss,
      punch_miss_msg,
      working_hour,
      late_minute,
      standard_lunch,
      waste_time,
      status
    };
  };

  // Update attendance status
  const updateAttendanceStatus = async (employeeId, date, newStatus, inTime, outTime, manualPunches) => {
    try {
      const cleanEmpId = String(employeeId).trim();
      const existingRecord = attendanceData.find(
        a => String(a.employee_id).trim().toLowerCase() === cleanEmpId.toLowerCase() && a.attendance_date === date
      );

      const updateData = {
        status: newStatus,
        updated_at: new Date()
      };

      const isOffOrLeave = newStatus === 'Absent' || newStatus === 'On Leave' || newStatus === 'Weekly Off' || newStatus === 'Day Off';

      if (isOffOrLeave || manualPunches?.absent) {
        updateData.status = (newStatus === 'On Leave' || newStatus === 'Weekly Off' || newStatus === 'Day Off') ? newStatus : 'Absent';
        updateData.in_time = null;
        updateData.out_time = null;
        updateData.working_hour = "00:00:00";
        updateData.late_minute = 0;
        updateData.is_late = false;
        updateData.punch_miss = false;
        updateData.punch_miss_msg = null;
        updateData.punch_log = "-";
        updateData.manual_punches = { manual: {}, is_manual: true, manual_override: true, absent: true };
      } else if (manualPunches) {
        let existingApi = {};
        if (existingRecord?.manual_punches?.api && typeof existingRecord.manual_punches.api === 'object') {
          existingApi = existingRecord.manual_punches.api;
        }

        const finalManualPunches = {
          api: existingApi,
          manual: {
            is_manual: true,
            manual_override: true
          },
          is_manual: true,
          manual_override: true
        };

        const manualKeys = Object.keys(manualPunches).filter(k =>
          k !== 'is_manual' &&
          k !== 'manual_override' &&
          k !== 'absent' &&
          k !== 'api' &&
          k !== 'manual'
        );

        manualKeys.forEach(key => {
          const val = manualPunches[key];
          if (val !== undefined && val !== null && val !== '') {
            finalManualPunches.manual[key] = val;
          }
        });

        // ── Fetch shift roster for this employee on this date ─────────────
        let shiftEntry = null;
        try {
          const { data: shiftRows } = await supabase
            .from('hr_management_shift_roster')
            .select('*')
            .eq('employee_id', employeeId)
            .eq('date', date)
            .order('id', { ascending: false })
            .limit(1);
          shiftEntry = shiftRows && shiftRows.length > 0 ? shiftRows[0] : null;
        } catch (shiftErr) {
          console.warn('Could not fetch shift roster for manual punch calculation:', shiftErr);
        }

        let metrics = calculateMetricsFromManualPunches(finalManualPunches.manual, date, shiftEntry);

        updateData.manual_punches = finalManualPunches;
        updateData.in_time = metrics.in_time;
        updateData.out_time = metrics.out_time;
        updateData.punch_miss = metrics.punch_miss;
        updateData.punch_miss_msg = metrics.punch_miss_msg;
        updateData.working_hour = metrics.working_hour;
        updateData.late_minute = metrics.late_minute;
        updateData.standard_lunch = metrics.standard_lunch;
        updateData.waste_time = metrics.waste_time;
        updateData.is_late = metrics.late_minute > 0;
        
        // Respect the selected status from the modal
        updateData.status = newStatus;
        if (newStatus === 'Present' && metrics.late_minute > 0) {
          updateData.status = 'Present';
        } else if (newStatus === 'Late' || (!newStatus && metrics.late_minute > 0)) {
          updateData.status = 'Late';
        }

        if (!existingRecord) {
          updateData.punch_log = "-";
          updateData.punch_log_status = "Bahar";
        }
      } else {
        const clampedIn = inTime && inTime !== '-' ? (isBefore9AM(inTime) ? null : inTime) : null;
        const clampedOut = outTime ? clampOutTimeTo11PM(outTime, date) : null;
        if (inTime !== undefined) {
          updateData.in_time = clampedIn ? formatToISTISOString(clampedIn) : null;
        }
        if (outTime !== undefined) {
          updateData.out_time = clampedOut ? formatToISTISOString(clampedOut) : null;
        }

        if (clampedIn || clampedOut) {
          if (clampedIn && clampedOut && clampedIn !== '-' && clampedOut !== '-') {
            updateData.working_hour = calculateWorkHours(clampedIn, clampedOut, date);
            updateData.late_minute = calculateLateMinutes(clampedIn, date);
          }
        }
        updateData.status = newStatus;
      }

      let result;
      if (existingRecord) {
        const { data, error } = await supabase
          .from('hr_attendance')
          .update(updateData)
          .eq('employee_id', employeeId)
          .eq('attendance_date', date)
          .select();

        if (error) throw error;
        result = data;
      } else {
        const employee = allEmployees.find(
          e => String(e.employee_id).trim().toLowerCase() === cleanEmpId.toLowerCase()
        );
        const matchedDevice = biometricDevices.find(
          d => d.name.toUpperCase() === (employee?.store_name || '').toUpperCase()
        );
        const serialNo = matchedDevice ? matchedDevice.serial : '-';
        const deviceId = matchedDevice ? matchedDevice.name : '-';

        const { data, error } = await supabase
          .from('hr_attendance')
          .insert({
            employee_id: employeeId,
            attendance_date: date,
            status: newStatus,
            ...updateData
          })
          .select();

        if (error) throw error;
        result = data;
      }

      // 1. Fire Google Sheet sync in background without blocking UI
      const changedRow = result?.map(r => ({
        employee_id: r.employee_id,
        employee_name: r.employee_name,
        attendance_date: r.attendance_date,
        in_time: r.in_time,
        out_time: r.out_time,
        working_hour: r.working_hour,
        store_name: r.store_name
      }));

      if (changedRow && changedRow.length > 0) {
        syncToMachineDataSheet(changedRow).catch(sheetErr => {
          console.warn('Google Sheet background sync notice:', sheetErr);
        });
      }

      // 2. Update local attendance state directly
      if (result && result.length > 0) {
        const updatedRec = normalizeAttendanceRecord(result[0]);
        setAttendanceData(prev => {
          const cleanId = String(updatedRec.employee_id).trim().toLowerCase();
          const idx = prev.findIndex(a => a.employee_id && String(a.employee_id).trim().toLowerCase() === cleanId && a.attendance_date === updatedRec.attendance_date);
          if (idx !== -1) {
            const copy = [...prev];
            copy[idx] = { ...copy[idx], ...updatedRec };
            return copy;
          } else {
            return [...prev, updatedRec];
          }
        });
      }

      setEditingCell(null);
      setSelectedEmployee(null);
      setIsSlidePanelOpen(false);
    } catch (err) {
      console.error('Update failed:', err);
      alert('Error updating attendance: ' + err.message);
    }
  };

  // Handle employee selection for slide panel
  const handleEmployeeSelect = (employee, date, status, inTime, outTime) => {
    if (!canModify) return;
    const fullRecord = attendanceData.find(
      a => a.employee_id === employee.id && a.attendance_date === date
    );

    // Get roster data for this employee on this date
    const roster = getEmployeeRoster(employee.id, date);

    setSelectedEmployee({
      ...employee,
      date: date,
      attendance: {
        status: status,
        in_time: inTime,
        out_time: outTime,
        ...fullRecord
      },
      roster: roster
    });

    setTempStatus((status === 'Holiday' || status === 'HOLIDAY') ? 'Present' : status);

    const formatInputVal = (t) => {
      if (!t || t === '-') return '';
      try {
        const d = parseISTToDate(t);
        if (!d) return '';

        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'Asia/Kolkata',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        }).formatToParts(d);

        const getVal = (type) => parts.find(p => p.type === type).value;
        let hour = getVal('hour');
        if (hour === '24') hour = '00';
        return `${getVal('year')}-${getVal('month')}-${getVal('day')}T${hour}:${getVal('minute')}`;
      } catch (e) {
        return '';
      }
    };

    const formattedIn = formatInputVal(inTime);
    const formattedOut = formatInputVal(outTime);

    const isOffOrLeaveStatus = status === 'Absent' || status === 'On Leave' || status === 'Weekly Off' || status === 'Day Off';

    // Populate manual punches state:
    // 1. If user-saved manual punches exist, use them
    // 2. Else if punch_log has entries, parse all punches into the editable list
    // 3. Otherwise derive from valid In/Out times
    let punchesObj = {};
    if (!isOffOrLeaveStatus) {
      if (fullRecord?.manual_punches && (fullRecord.manual_punches.is_manual || fullRecord.manual_punches.manual_override)) {
        if (fullRecord.manual_punches.manual && typeof fullRecord.manual_punches.manual === 'object') {
          punchesObj = { ...fullRecord.manual_punches.manual };
        } else {
          punchesObj = { ...fullRecord.manual_punches };
        }
      } else if (fullRecord?.punch_log && fullRecord.punch_log !== '-') {
        const rawPunches = fullRecord.punch_log
          .split(/\s*\|\s*/)
          .filter(Boolean)
          .map(p => convert12hTo24h(p))
          .filter(Boolean)
          .sort();

        rawPunches.forEach((pTime, idx) => {
          if (idx < 6) {
            punchesObj[(idx + 1).toString()] = pTime;
          }
        });
      } else {
        const inTimePart = formattedIn ? formattedIn.split('T')[1]?.substring(0, 5) : '';
        const outTimePart = formattedOut ? formattedOut.split('T')[1]?.substring(0, 5) : '';
        if (inTimePart) punchesObj["1"] = inTimePart;
        if (outTimePart && outTimePart !== inTimePart) punchesObj["2"] = outTimePart;
      }
    }

    const parsePunchTo24h = (val) => {
      if (!val) return "";
      const s = val.toString().trim();
      if (s.toLowerCase().includes('am') || s.toLowerCase().includes('pm')) {
        return convert12hTo24h(s);
      }
      return s;
    };

    const finalPunchesObj = isOffOrLeaveStatus ? { "1": "", "2": "", "3": "", "4": "", "5": "", "6": "" } : {
      "1": parsePunchTo24h(punchesObj["1"]),
      "2": parsePunchTo24h(punchesObj["2"]),
      "3": parsePunchTo24h(punchesObj["3"]),
      "4": parsePunchTo24h(punchesObj["4"]),
      "5": parsePunchTo24h(punchesObj["5"]),
      "6": parsePunchTo24h(punchesObj["6"])
    };

    setTempManualPunches(finalPunchesObj);

    const sortedActivePunches = Object.values(finalPunchesObj).filter(Boolean).sort();

    if (isOffOrLeaveStatus || sortedActivePunches.length === 0) {
      setTempInTime(isOffOrLeaveStatus ? '' : formattedIn);
      setTempOutTime(isOffOrLeaveStatus ? '' : formattedOut);
    } else {
      setTempInTime(formattedIn || `${date}T${sortedActivePunches[0]}`);
      setTempOutTime(formattedOut || (sortedActivePunches.length > 1 ? `${date}T${sortedActivePunches[sortedActivePunches.length - 1]}` : ''));
    }

    setNewPunchTime('');
    setIsSlidePanelOpen(true);
  };

  // Add a manual punch, sort it chronologically, and sync in/out times
  const handleAddPunch = () => {
    if (tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off') {
      alert(`Manual punches cannot be added when employee status is ${tempStatus}!`);
      return;
    }
    if (!newPunchTime) return;

    const existing = Object.values(tempManualPunches).filter(Boolean);
    if (existing.includes(newPunchTime)) {
      alert('This punch time already exists!');
      return;
    }

    const updatedList = [...existing, newPunchTime].sort();
    const newPunchesObj = {
      "1": updatedList[0] || "",
      "2": updatedList[1] || "",
      "3": updatedList[2] || "",
      "4": updatedList[3] || "",
      "5": updatedList[4] || "",
      "6": updatedList[5] || ""
    };

    setTempManualPunches(newPunchesObj);
    setNewPunchTime('');

    if (updatedList.length > 0) {
      setTempInTime(`${selectedEmployee.date}T${updatedList[0]}`);
      if (updatedList.length > 1) {
        setTempOutTime(`${selectedEmployee.date}T${updatedList[updatedList.length - 1]}`);
      } else {
        setTempOutTime('');
      }
    }
  };

  // Remove a manual punch, re-sort remaining chronologically, and sync in/out times
  const handleDeletePunch = (timeToDelete) => {
    const remainingList = Object.values(tempManualPunches)
      .filter(Boolean)
      .filter(t => t !== timeToDelete)
      .sort();

    const newPunchesObj = {
      "1": remainingList[0] || "",
      "2": remainingList[1] || "",
      "3": remainingList[2] || "",
      "4": remainingList[3] || "",
      "5": remainingList[4] || "",
      "6": remainingList[5] || ""
    };

    setTempManualPunches(newPunchesObj);

    if (remainingList.length > 0) {
      setTempInTime(`${selectedEmployee.date}T${remainingList[0]}`);
      if (remainingList.length > 1) {
        setTempOutTime(`${selectedEmployee.date}T${remainingList[remainingList.length - 1]}`);
      } else {
        setTempOutTime('');
      }
    } else {
      setTempInTime('');
      setTempOutTime('');
    }
  };

  // Sync Clock In input change to manual punch logs list (replaces earliest punch)
  const handleClockInChange = (val) => {
    setTempInTime(val);
    if (!val) return;
    const timePart = val.split('T')[1]?.substring(0, 5);
    if (!timePart) return;

    const existing = Object.values(tempManualPunches).filter(Boolean).sort();
    let updatedList = [];
    if (existing.length === 0) {
      updatedList = [timePart];
    } else {
      updatedList = [timePart, ...existing.slice(1)].sort();
    }

    const newPunchesObj = {
      "1": updatedList[0] || "",
      "2": updatedList[1] || "",
      "3": updatedList[2] || "",
      "4": updatedList[3] || "",
      "5": updatedList[4] || "",
      "6": updatedList[5] || ""
    };
    setTempManualPunches(newPunchesObj);
  };

  // Sync Clock Out input change to manual punch logs list (replaces latest punch)
  const handleClockOutChange = (val) => {
    setTempOutTime(val);
    if (!val) return;
    const timePart = val.split('T')[1]?.substring(0, 5);
    if (!timePart) return;

    const existing = Object.values(tempManualPunches).filter(Boolean).sort();
    let updatedList = [];
    if (existing.length <= 1) {
      updatedList = [...existing, timePart].sort();
    } else {
      updatedList = [...existing.slice(0, existing.length - 1), timePart].sort();
    }

    const newPunchesObj = {
      "1": updatedList[0] || "",
      "2": updatedList[1] || "",
      "3": updatedList[2] || "",
      "4": updatedList[3] || "",
      "5": updatedList[4] || "",
      "6": updatedList[5] || ""
    };
    setTempManualPunches(newPunchesObj);
  };

  // Handle save from slide panel
  const handleSaveFromSlidePanel = async () => {
    if (!selectedEmployee) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      if (tempStatus === 'Holiday' || tempStatus === 'HOLIDAY') {
        setSaveError('Holidays cannot be assigned individually per employee. Please use the Holiday section to configure holidays globally for all employees.');
        setIsSaving(false);
        return;
      }

      const isOffOrLeave = tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off';

      // ── Validation: Block saving Present/Late/Half Day without at least 1 punch ──
      if (!isOffOrLeave) {
        const activePunchCount = Object.values(tempManualPunches).filter(Boolean).length;
        const hasClockIn = tempInTime && tempInTime.trim() !== '';
        if (activePunchCount === 0 && !hasClockIn) {
          setSaveError('At least 1 manual punch or Clock In time is required to mark attendance as Present, Late, or Half Day.');
          setIsSaving(false);
          return;
        }
      }

      const formattedPunches = isOffOrLeave ? { manual: {}, is_manual: true, absent: true } : {
        "1": tempManualPunches["1"] ? convert24hTo12h(tempManualPunches["1"]) : "",
        "2": tempManualPunches["2"] ? convert24hTo12h(tempManualPunches["2"]) : "",
        "3": tempManualPunches["3"] ? convert24hTo12h(tempManualPunches["3"]) : "",
        "4": tempManualPunches["4"] ? convert24hTo12h(tempManualPunches["4"]) : "",
        "5": tempManualPunches["5"] ? convert24hTo12h(tempManualPunches["5"]) : "",
        "6": tempManualPunches["6"] ? convert24hTo12h(tempManualPunches["6"]) : "",
        is_manual: true
      };

      await updateAttendanceStatus(
        selectedEmployee.id,
        selectedEmployee.date,
        tempStatus,
        isOffOrLeave ? null : tempInTime,
        isOffOrLeave ? null : tempOutTime,
        formattedPunches
      );
    } catch (err) {
      setSaveError(err?.message || 'Failed to save attendance. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  // Get days in month
  const getDaysInMonth = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const days = [];

    for (let i = 1; i <= lastDay.getDate(); i++) {
      const currentDate = new Date(year, month, i);
      days.push({
        date: i,
        dayOfWeek: currentDate.getDay(),
        fullDate: getLocalDateString(currentDate),
        isWeekend: currentDate.getDay() === 0 || currentDate.getDay() === 6
      });
    }

    return days;
  };

  // Precomputed Attendance Map for O(1) instantaneous lookup
  const attendanceMap = useMemo(() => {
    const map = new Map();
    (attendanceData || []).forEach(a => {
      if (!a.employee_id || !a.attendance_date) return;
      const cleanEmpId = String(a.employee_id).trim().toLowerCase();
      const numEmpId = cleanEmpId.replace(/^0+/, '');
      map.set(`${cleanEmpId}_${a.attendance_date}`, a);
      if (numEmpId && numEmpId !== cleanEmpId) {
        map.set(`${numEmpId}_${a.attendance_date}`, a);
      }
    });
    return map;
  }, [attendanceData]);

  // Get attendance status for an employee on a specific date (O(1))
  const getAttendanceForDate = useCallback((employeeId, date) => {
    if (!employeeId || !date) return { status: 'Absent', in_time: '-', out_time: '-' };
    const empIdClean = String(employeeId).trim().toLowerCase();
    const numEmpId = empIdClean.replace(/^0+/, '');

    // Check if date is before employee's date of joining
    const empProfile = empProfileMap.get(empIdClean) || (numEmpId ? empProfileMap.get(numEmpId) : null);
    const rawDoj = empProfile?.date_of_joining || empProfile?.doj || empProfile?.joining_date;
    const empDojStr = rawDoj ? (rawDoj.includes('T') ? rawDoj.split('T')[0] : rawDoj.substring(0, 10)) : null;

    // 1. Check if an explicit attendance record exists
    const record = attendanceMap.get(`${empIdClean}_${date}`) || (numEmpId ? attendanceMap.get(`${numEmpId}_${date}`) : null);

    if (record) {
      const keepsOwnStatus = ['Half Day', 'Weekly Off', 'Day Off', 'On Leave', 'Holiday', 'HOLIDAY'].includes(record.status);
      const isManualAbsent = !keepsOwnStatus && (
        record.manual_punches?.absent === true ||
        record.manual_punches?.manual?.absent === true ||
        (record.manual_punches?.is_manual === true && record.status === 'Absent') ||
        record.status === 'Absent');

      if (isManualAbsent) {
        // An approved leave or roster weekly/day off overrides a stored Absent row that has no punches
        const absentHasPunches = Boolean(
          (record.in_time && record.in_time !== '-') ||
          (record.out_time && record.out_time !== '-')
        );
        if (!absentHasPunches) {
          const overrideLeave = getLeaveForEmployeeAndDate(empIdClean, date);
          if (overrideLeave) {
            return {
              ...record,
              status: 'On Leave',
              in_time: '-',
              out_time: '-',
              leave_payable: isLeavePayable(overrideLeave),
              leave_type: overrideLeave.leave_type || overrideLeave.leaveType || 'Approved Leave',
              reason: overrideLeave.reason || overrideLeave.remarks || 'Approved Leave Application'
            };
          }
          const overrideRoster = getEmployeeRoster(employeeId, date);
          const oType = (overrideRoster?.shift_type || '').trim().toLowerCase();
          if (oType === 'day off' || oType === 'do') {
            return { ...record, status: 'Day Off', in_time: '-', out_time: '-' };
          }
          if (oType === 'weekly off' || oType === 'wo' || oType === 'off') {
            return { ...record, status: 'Weekly Off', in_time: '-', out_time: '-' };
          }
        }
        return {
          ...record,
          status: 'Absent',
          in_time: '-',
          out_time: '-'
        };
      }

      // If it is Half Day, Weekly Off, Day Off, On Leave, Holiday - return as is
      if (['Half Day', 'Weekly Off', 'Day Off', 'On Leave', 'Holiday', 'HOLIDAY'].includes(record.status)) {
        if (record.status === 'On Leave') {
          const recLeave = getLeaveForEmployeeAndDate(empIdClean, date);
          if (recLeave) {
            return { ...record, leave_payable: isLeavePayable(recLeave), leave_type: record.leave_type || recLeave.leave_type || recLeave.leaveType };
          }
          // Stored On Leave but no approved leave covers this date (e.g. leave was rejected):
          // fall back to punches, then roster off, then Absent
          const staleHasPunches = Boolean(
            (record.in_time && record.in_time !== '-') ||
            (record.out_time && record.out_time !== '-') ||
            (record.punch_log && record.punch_log !== '-')
          );
          if (staleHasPunches) {
            const staleRoster = getEmployeeRoster(employeeId, date);
            const staleLate = record.in_time ? calculateLateMinutes(record.in_time, date, staleRoster) : (record.late_minute || 0);
            return { ...record, late_minute: staleLate, status: staleLate > 0 ? 'Late' : 'Present' };
          }
          const staleRosterType = (getEmployeeRoster(employeeId, date)?.shift_type || '').trim().toLowerCase();
          if (staleRosterType === 'day off' || staleRosterType === 'do') {
            return { ...record, status: 'Day Off', in_time: '-', out_time: '-' };
          }
          if (staleRosterType === 'weekly off' || staleRosterType === 'wo' || staleRosterType === 'off') {
            return { ...record, status: 'Weekly Off', in_time: '-', out_time: '-' };
          }
          return { ...record, status: 'Absent', in_time: '-', out_time: '-' };
        }
        return record;
      }

      const hasPunches = Boolean(
        (record.in_time && record.in_time !== '-') || 
        (record.out_time && record.out_time !== '-') || 
        (record.punch_log && record.punch_log !== '-')
      );

      if (hasPunches) {
        // Recalculate late minutes against shift if available
        const empRoster = getEmployeeRoster(employeeId, date);
        const liveLate = record.in_time ? calculateLateMinutes(record.in_time, date, empRoster) : (record.late_minute || 0);
        const derivedStatus = record.status === 'Present' && liveLate > 0 ? 'Late' : (record.status || (liveLate > 0 ? 'Late' : 'Present'));
        return {
          ...record,
          late_minute: liveLate,
          status: derivedStatus
        };
      }
    }

    if (empDojStr && date < empDojStr) {
      return { status: '—', in_time: '-', out_time: '-' };
    }

    // 2. Global Company Holiday: check holidays table
    const holidayEntry = getHolidayForDate(date);
    if (holidayEntry) {
      return {
        ...(record || {}),
        employee_id: employeeId,
        attendance_date: date,
        status: 'Holiday',
        in_time: '-',
        out_time: '-',
        shift_type: holidayEntry.holiday_name || 'Holiday',
        holiday_name: holidayEntry.holiday_name || 'Company Holiday',
        is_holiday: true
      };
    }

    // 3. Check approved leave applications from hr_management_leaves
    const approvedLeave = getLeaveForEmployeeAndDate(empIdClean, date);
    if (approvedLeave) {
      return {
        status: 'On Leave',
        in_time: '-',
        out_time: '-',
        leave_payable: isLeavePayable(approvedLeave),
        leave_type: approvedLeave.leave_type || approvedLeave.leaveType || 'Approved Leave',
        reason: approvedLeave.reason || approvedLeave.remarks || 'Approved Leave Application'
      };
    }

    // 4. Check roster shift for weekly off / day off
    const empRoster = getEmployeeRoster(employeeId, date);
    if (empRoster && empRoster.shift_type) {
      const sType = empRoster.shift_type.trim().toLowerCase();
      if (sType === 'day off' || sType === 'do') {
        return { status: 'Day Off', in_time: '-', out_time: '-' };
      }
      if (sType === 'weekly off' || sType === 'wo' || sType === 'off') {
        return { status: 'Weekly Off', in_time: '-', out_time: '-' };
      }
    }

    if (record) {
      return record;
    }

    const todayStr = getLocalDateString(new Date());
    if (date > todayStr) {
      return { status: 'Future', in_time: '-', out_time: '-' };
    }
    return { status: 'Absent', in_time: '-', out_time: '-' };
  }, [empProfileMap, attendanceMap, getEmployeeRoster, getHolidayForDate, getLeaveForEmployeeAndDate]);

  // Change month
  const changeMonth = (delta) => {
    const nextMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + delta, 1);
    setCurrentMonth(nextMonth);

    const currentSelected = new Date(selectedDate);
    const day = currentSelected.getDate();
    const lastDayOfNext = new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate();
    const targetDay = Math.min(day, lastDayOfNext);
    const nextDate = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), targetDay);

    const yyyy = nextDate.getFullYear();
    const mm = String(nextDate.getMonth() + 1).padStart(2, '0');
    const dd = String(nextDate.getDate()).padStart(2, '0');
    setSelectedDate(`${yyyy}-${mm}-${dd}`);
  };

  const { shops: storeMasterList, shopsDetails } = useShopStore();
  const shops = (storeMasterList && storeMasterList.length > 0) ? storeMasterList : [];

  const locationToShopMap = useMemo(() => {
    const map = new Map();
    const LEGACY_MAP = {
      'BAVDHAN': 'MADHURA',
      'BAWDHAN': 'MADHURA',
      'HINJEWADI': 'TLS',
      'HINJHWADI': 'TLS',
      'VISHAL': 'TLS',
      'WAGHOLI': 'FRIENDS',
      'AKOLE': 'BALAJI',
      'MUMBAI': 'KUNAL ULWE',
      'ULWE': 'KUNAL ULWE',
      'MUMBAI ULWE': 'KUNAL ULWE',
      'KHARGHAR': 'KUNAL KHARGHAR'
    };
    Object.entries(LEGACY_MAP).forEach(([k, v]) => map.set(k, v));

    (shopsDetails || []).forEach(d => {
      const sName = (d.shop_name || d.name || '').trim().toUpperCase();
      if (!sName) return;
      map.set(sName, sName);
      if (d.location) map.set(d.location.trim().toUpperCase(), sName);
      if (d.full_name) map.set(d.full_name.trim().toUpperCase(), sName);
      if (d.address) map.set(d.address.trim().toUpperCase(), sName);
    });

    return map;
  }, [shopsDetails]);

  const resolveLocationToShop = useCallback((locStr) => {
    if (!locStr) return '';
    const clean = String(locStr).trim().toUpperCase();
    if (!clean) return '';
    if (locationToShopMap.has(clean)) return locationToShopMap.get(clean);

    const normalized = clean.replace(/BAWDHAN/g, 'BAVDHAN').replace(/HINJHWADI/g, 'HINJEWADI').replace(/WAGOLI/g, 'WAGHOLI');
    if (locationToShopMap.has(normalized)) return locationToShopMap.get(normalized);

    const matched = (shopsDetails || []).find(d => {
      const full = (d.full_name || '').toUpperCase();
      const addr = (d.address || '').toUpperCase();
      const loc = (d.location || '').toUpperCase();
      const sName = (d.shop_name || '').toUpperCase();
      return full.includes(normalized) || addr.includes(normalized) || loc.includes(normalized) || (normalized.length > 3 && sName.includes(normalized));
    });
    return matched?.shop_name || clean;
  }, [locationToShopMap, shopsDetails]);

  // Helper to map shop name to location dynamically
  const getMappedLocation = (shopName) => {
    if (!shopName) return '';
    const cleanName = shopName.trim().toUpperCase();
    const detail = shopsDetails?.find(
      (s) => (s.shop_name || s.name || '').trim().toUpperCase() === cleanName
    );
    return detail?.location || detail?.address || cleanName;
  };

  // Filter employees (memoized for instantaneous scrolling & search)
  const filteredEmployees = useMemo(() => {
    // Helper to check if employee/user is inactive
    const isEmpInactive = (id, name) => {
      const cleanId = (id || '').toString().trim().toLowerCase();
      const numId = cleanId.replace(/^0+/, '');
      if (cleanId && inactiveEmpIds.has(cleanId)) return true;
      if (numId && inactiveEmpIds.has(numId)) return true;
      return false;
    };

    const employeesWithLogsSet = new Set(
      employees.map(e => String(e.id || '').trim().toLowerCase())
    );

    // 1. Get employees with logs (matched or unmatched)
    const baseList = employees
      .map(emp => {
        const cleanEmpId = String(emp.id || '').trim().toLowerCase();
        const numEmpId = cleanEmpId.replace(/^0+/, '');
        const empProfile = empProfileMap.get(cleanEmpId) || (numEmpId ? empProfileMap.get(numEmpId) : null);
        const resolvedName = empProfile ? (empProfile.name_as_per_aadhar || empProfile.user_name || empProfile.name || emp.name) : emp.name;
        return {
          ...emp,
          id: String(emp.id || '').trim(),
          name: (resolvedName && resolvedName !== 'Unknown') ? resolvedName : (emp.name || 'Employee'),
          date_of_joining: empProfile ? (empProfile.date_of_joining || empProfile.doj) : emp.date_of_joining,
          designation: empProfile ? (empProfile.designation || empProfile.Designation || emp.designation) : emp.designation,
          store_name: empProfile ? (empProfile.joining_place || empProfile.shop_name || emp.store_name) : emp.store_name
        };
      })
      .filter(emp => {
        // Exclude inactive employees
        if (isEmpInactive(emp.id, emp.name)) return false;

        const cleanEmpId = String(emp.id || '').trim().toLowerCase();
        const numEmpId = cleanEmpId.replace(/^0+/, '');

        const matchesSearch = !searchTerm ||
          emp.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          cleanEmpId.includes(searchTerm.toLowerCase());
        if (!matchesSearch) return false;

        const punchedLoc = (resolvePunchedStore(emp, deviceMapping, biometricDevices) || '').trim().toUpperCase();
        const rawAssigned = (emp.store_name || emp.joining_place || '').trim().toUpperCase();
        const mappedShopName = resolveLocationToShop(rawAssigned) || rawAssigned;

        const assignedShopsList = isUserSuperadmin(authUser) ? [] : getUserAssignedShops(authUser).map(s => String(s).trim().toUpperCase());
        const matchesStore = selectedStore === 'ALL'
          ? (assignedShopsList.length === 0 ||
             assignedShopsList.includes(mappedShopName) ||
             assignedShopsList.includes(rawAssigned) ||
             assignedShopsList.includes(punchedLoc))
          : (selectedStore === mappedShopName ||
             selectedStore === rawAssigned ||
             selectedStore === punchedLoc);
        if (!matchesStore) return false;

        const isMatched = isEmployeeInTable(emp.id);

        if (matchFilter === 'MATCHED' && !isMatched) return false;
        if (matchFilter === 'UNMATCHED' && isMatched) return false;

        // Status filter: check today's attendance status for daily view
        if (statusFilter !== 'ALL') {
          const att = getAttendanceForDate(emp.id, selectedDate);
          const empStatus = att?.status || 'Absent';
          if (statusFilter === 'Present') {
            if (empStatus !== 'Present' && empStatus !== 'Late') return false;
          } else if (empStatus !== statusFilter) {
            return false;
          }
        }

        return true;
      });

    // 2. If showing verified or all (matchFilter is not UNMATCHED), append remaining employees from users table
    let combined = baseList;
    if (matchFilter !== 'UNMATCHED') {
      const remaining = employeesData
        .filter(emp => {
          const empId = emp.employee_id || emp.id;
          const cleanEmpId = String(empId || '').trim().toLowerCase();
          const numEmpId = cleanEmpId.replace(/^0+/, '');
          const name = emp.name_as_per_aadhar || emp.user_name || '';

          // Exclude inactive employees
          if (isEmpInactive(cleanEmpId, name)) return false;

          // Exclude if date of joining is in future relative to selectedDate in daily view
          if (viewMode === 'daily' && selectedDate) {
            const rawDoj = emp.date_of_joining || emp.doj || emp.joining_date;
            if (rawDoj) {
              const dojStr = rawDoj.includes('T') ? rawDoj.split('T')[0] : rawDoj.substring(0, 10);
              if (selectedDate < dojStr) return false;
            }
          }

          // Exclude if already in employees list (meaning they have logs)
          if (employeesWithLogsSet.has(cleanEmpId) || (numEmpId && employeesWithLogsSet.has(numEmpId))) return false;

          // Remaining employees (no log) are always 'Absent'
          if (statusFilter !== 'ALL' && statusFilter !== 'Absent') return false;

          // Apply search term and store filters
          const matchesSearch = !searchTerm ||
            name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            cleanEmpId.includes(searchTerm.toLowerCase());
          if (!matchesSearch) return false;

          const rawAssigned = (emp.shop_name || emp.joining_place || '').trim().toUpperCase();
          const mappedShopName = resolveLocationToShop(rawAssigned) || rawAssigned;
          const assignedShopsList = isUserSuperadmin(authUser) ? [] : getUserAssignedShops(authUser).map(s => String(s).trim().toUpperCase());
          const matchesStore = selectedStore === 'ALL'
            ? (assignedShopsList.length === 0 ||
               assignedShopsList.includes(mappedShopName) ||
               assignedShopsList.includes(rawAssigned))
            : (selectedStore === mappedShopName ||
               selectedStore === rawAssigned);

          return matchesStore;
        })
        .map(emp => ({
          id: String(emp.employee_id || emp.id || '').trim(),
          name: emp.name_as_per_aadhar || emp.user_name || 'No Name',
          designation: emp.Designation || emp.designation || '-',
          store_name: emp.shop_name || emp.joining_place || '-',
          date_of_joining: emp.date_of_joining || emp.doj,
          isRemaining: true
        }));

      combined = [...baseList, ...remaining];
    }

    // Deduplicate strictly by normalized ID so an employee ID can never appear twice
    const seenIds = new Set();
    const uniqueFiltered = [];
    for (const emp of combined) {
      const cleanId = String(emp.id || '').trim().toLowerCase();
      if (cleanId && !seenIds.has(cleanId)) {
        seenIds.add(cleanId);
        uniqueFiltered.push(emp);
      }
    }

    return uniqueFiltered;
  }, [
    employees,
    employeesData,
    searchTerm,
    selectedStore,
    matchFilter,
    statusFilter,
    selectedDate,
    empProfileMap,
    matchedEmployeeIdsSet,
    attendanceMap,
    inactiveEmpIds,
    inactiveEmpNames,
    resolveLocationToShop,
    isEmployeeInTable,
    getAttendanceForDate,
    deviceMapping,
    biometricDevices,
    viewMode
  ]);

  const pageSize = 15;
  const totalPages = Math.ceil(filteredEmployees.length / pageSize);
  const activePage = Math.min(currentPage, Math.max(1, totalPages));
  const paginatedEmployees = filteredEmployees.slice((activePage - 1) * pageSize, activePage * pageSize);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedStore, currentMonth]);

  const renderPagination = () => {
    if (totalPages <= 1) return null;
    return (
      <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-t border-gray-100 text-xs">
        <div className="text-gray-500">
          Showing <span className="font-semibold">{(activePage - 1) * pageSize + 1}</span> to <span className="font-semibold">{Math.min(activePage * pageSize, filteredEmployees.length)}</span> of <span className="font-semibold">{filteredEmployees.length}</span> employees
        </div>
        <div className="flex items-center gap-1.5">
          <button
            disabled={activePage === 1}
            onClick={() => setCurrentPage(activePage - 1)}
            className="px-2.5 py-1.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium rounded shadow-sm"
          >
            Previous
          </button>
          <div className="flex items-center gap-1">
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter(page => page === 1 || page === totalPages || Math.abs(page - activePage) <= 1)
              .map((page, index, arr) => {
                const showEllipsis = index > 0 && page - arr[index - 1] > 1;
                return (
                  <React.Fragment key={page}>
                    {showEllipsis && <span className="text-gray-400 px-1">...</span>}
                    <button
                      onClick={() => setCurrentPage(page)}
                      className={`w-7 h-7 flex items-center justify-center font-medium rounded transition-colors ${activePage === page
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white border border-gray-300 hover:bg-gray-50 text-gray-700'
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
            className="px-2.5 py-1.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium rounded shadow-sm"
          >
            Next
          </button>
        </div>
      </div>
    );
  };

  const days = getDaysInMonth(currentMonth);
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  useEffect(() => {
    fetchEmployeesTable(); // Fetch employees table on component mount
  }, []);

  useEffect(() => {
    fetchRosterData(null, selectedDate);
    fetchHolidaysData(selectedDate);
  }, [selectedDate, currentMonth, viewMode]);

  useEffect(() => {
    const todayIST = getLocalDateString(new Date());
    supabase.functions
      .invoke('sync_hr_attendance', {
        body: { fromDate: todayIST, toDate: todayIST, device: 'ALL' }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchAttendanceFromDB(currentMonth);
    // syncDeviceLogs is handled via background cron or manual refresh button
  }, [currentMonth, viewMode, selectedDate]);

  // Keep month synchronized if selected date belongs to a different month
  useEffect(() => {
    if (selectedDate) {
      const [y, m] = selectedDate.split('-').map(Number);
      if (y && m && (y !== currentMonth.getFullYear() || (m - 1) !== currentMonth.getMonth())) {
        const nextMonth = new Date(y, m - 1, 1);
        setCurrentMonth(nextMonth);
      }
    }
  }, [selectedDate]);

  // Download Excel
  const downloadExcel = () => {
    const exportData = [];

    if (viewMode === 'daily') {
      filteredEmployees.forEach(employee => {
        const attendance = getAttendanceForDate(employee.id, selectedDate);
        const roster = getEmployeeRoster(employee.id, selectedDate);
        const empProfile = employeesData.find(e => e.employee_id === employee.id || e.id === employee.id);
        const assignedStore = empProfile?.joining_place || employee.store_name || '-';
        const punchedStore = resolvePunchedStore(attendance, deviceMapping, biometricDevices) || '-';
        const dateObj = new Date(selectedDate);
        exportData.push({
          'Employee ID': employee.id,
          'Employee Name': employee.name,
          'Designation': employee.designation,
          'Assigned Store': assignedStore,
          'Punched Store': punchedStore,
          'Date': selectedDate,
          'Day': dateObj.toLocaleDateString('en-US', { weekday: 'long' }),
          'Status': attendance.status === 'Future' ? '' : attendance.status,
          'IN Time': formatTimeIST(attendance.in_time),
          'OUT Time': formatTimeIST(attendance.out_time),
          'Working Hours': attendance.working_hour || '-',
          'Late Minutes': attendance.late_minute || 0,
          'Standard Lunch': attendance.standard_lunch || '-',
          'Waste Time': attendance.waste_time || '-',
          'Punch Log': attendance.punch_log || '-',
          'Roster Shift': roster?.shift_type || 'Not Assigned',
          'Roster Start Time': roster?.start_time || '-',
          'Roster End Time': roster?.end_time || '-'
        });
      });
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, `Daily_Attendance_${selectedDate}`);
      XLSX.writeFile(workbook, `attendance_daily_${selectedDate}.xlsx`);
    } else {
      filteredEmployees.forEach(employee => {
        days.forEach(day => {
          const attendance = getAttendanceForDate(employee.id, day.fullDate);
          const roster = getEmployeeRoster(employee.id, day.fullDate);
          const empProfile = employeesData.find(e => e.employee_id === employee.id || e.id === employee.id);
          const assignedStore = empProfile?.joining_place || employee.store_name || '-';
          const punchedStore = resolvePunchedStore(attendance, deviceMapping, biometricDevices) || '-';
          exportData.push({
            'Employee ID': employee.id,
            'Employee Name': employee.name,
            'Designation': employee.designation,
            'Assigned Store': assignedStore,
            'Punched Store': punchedStore,
            'Date': day.fullDate,
            'Day': new Date(day.fullDate).toLocaleDateString('en-US', { weekday: 'long' }),
            'Status': attendance.status === 'Future' ? '' : attendance.status,
            'IN Time': formatTimeIST(attendance.in_time),
            'OUT Time': formatTimeIST(attendance.out_time),
            'Working Hours': attendance.working_hour || '-',
            'Late Minutes': attendance.late_minute || 0,
            'Roster Shift': roster?.shift_type || 'Not Assigned',
            'Roster Start Time': roster?.start_time || '-',
            'Roster End Time': roster?.end_time || '-'
          });
        });
      });
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, `Attendance_${monthNames[currentMonth.getMonth()]}_${currentMonth.getFullYear()}`);
      XLSX.writeFile(workbook, `attendance_${currentMonth.getFullYear()}_${currentMonth.getMonth() + 1}.xlsx`);
    }
  };

  return (
    <div className="p-3">
      {/* Header - Compact */}
      <div className="flex justify-between items-center mb-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-1.5">
            <Calendar size={18} />
            {viewMode === 'calendar' ? 'Daily Attendance Calendar' : 'Daily Attendance Sheet'}
          </h1>

        </div>
        <div className="flex gap-2">
          {syncing && (
            <div className="flex items-center gap-1.5 px-2 py-1.5 bg-indigo-50 border border-indigo-200 rounded-md">
              <Loader2 size={10} className="text-indigo-600 animate-spin" />
              <span className="text-[10px] text-indigo-600 font-medium">
                {syncProgress}%
              </span>
            </div>
          )}
          <button
            onClick={downloadExcel}
            disabled={filteredEmployees.length === 0}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-white font-medium text-xs transition-colors ${filteredEmployees.length === 0
              ? 'bg-gray-400 cursor-not-allowed'
              : 'bg-green-600 hover:bg-green-700'
              }`}
          >
            <Download size={12} />
            Export
          </button>
        </div>
      </div>

      {/* View Toggle - Compact */}
      <div className="flex flex-wrap justify-between items-center gap-2 mb-3 border-gray-200">
        <div className="flex items-center gap-2">
          <div className="flex bg-gray-100 p-0.5 rounded-md">
            <button
              onClick={() => setViewMode('daily')}
              className={`flex items-center gap-1.5 px-4 py-1 text-xs font-medium rounded transition-all ${viewMode === 'daily'
                ? 'bg-white text-indigo-600 '
                : 'text-gray-600 hover:text-gray-900'
                }`}
            >
              <Clock size={12} />
              Daily
            </button>
            <button
              onClick={() => setViewMode('calendar')}
              className={`flex items-center gap-1.5 px-3 h-10 py-1 text-xs font-medium rounded transition-all ${viewMode === 'calendar'
                ? 'bg-white text-indigo-600 '
                : 'text-gray-600 hover:text-gray-900'
                }`}
            >
              <Calendar size={12} />
              Monthly
            </button>
          </div>

          {canModify && (
          <button
            onClick={() => setIsMarkModalOpen(true)}
            className="flex h-10 items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-xs transition-colors shadow-sm"
          >
            <Plus size={12} />
            Mark Attendance
          </button>
          )}

          <div className="relative">
            <select
              value={matchFilter}
              onChange={(e) => setMatchFilter(e.target.value)}
              className={`flex h-10 appearance-none items-center gap-1.5 pl-3 pr-8 py-1.5 font-semibold text-xs border rounded-md cursor-pointer transition-all focus:outline-none ${matchFilter === 'ALL'
                ? 'bg-gray-50 hover:bg-gray-100 text-gray-700 border-gray-200'
                : matchFilter === 'MATCHED'
                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200'
                }`}
            >
              <option value="ALL">All Employees</option>
              <option value="MATCHED">Matched Only</option>
              <option value="UNMATCHED">Unmatched Only</option>
            </select>
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-gray-500">
              <ChevronDown size={12} className={
                matchFilter === 'ALL'
                  ? 'text-gray-700'
                  : matchFilter === 'MATCHED'
                    ? 'text-emerald-700'
                    : 'text-amber-700'
              } />
            </div>
          </div>
        </div>

        {viewMode === 'daily' && (
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleRefresh}
              disabled={loading}
              type="button"
              className="flex items-center gap-1.5 px-2.5 py-1 bg-white text-gray-700 hover:bg-gray-50 transition-all active:scale-95 text-xs font-semibold rounded border border-gray-200 mr-2 disabled:opacity-50"
              title="Refresh Data"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
            <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">Date:</span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="px-2 py-1 border border-gray-200 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs"
            />
          </div>
        )}
      </div>



      {/* Filter Section - Compact */}
      <div className="bg-white rounded-md p-2 mb-3">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Search Employee</label>
            <div className="relative">
              <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search..."
                className="w-full pl-7 pr-2 py-1 border border-gray-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="min-w-[150px]">
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Filter by Location</label>
            <div className="relative">
              <select
                value={(() => {
                  const assigned = isUserSuperadmin(authUser) ? [] : getUserAssignedShops(authUser);
                  const visibleShops = assigned.length > 0
                    ? shops.filter(s => assigned.some(a => a.toLowerCase() === String(s).toLowerCase()))
                    : shops;
                  if (visibleShops.length === 1 && selectedStore === 'ALL') {
                    return visibleShops[0];
                  }
                  return selectedStore;
                })()}
                onChange={(e) => setSelectedStore(e.target.value)}
                className="w-full appearance-none pl-2 pr-6 py-1 border border-gray-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs bg-white font-medium text-gray-700"
              >
                {(() => {
                  const assigned = isUserSuperadmin(authUser) ? [] : getUserAssignedShops(authUser);
                  const visibleShops = assigned.length > 0
                    ? shops.filter(s => assigned.some(a => a.toLowerCase() === String(s).toLowerCase()))
                    : shops;
                  return (
                    <>
                      {(assigned.length === 0 || visibleShops.length > 1) && (
                        <option value="ALL">All Locations</option>
                      )}
                      {visibleShops.map(shop => (
                        <option key={shop} value={shop}>{shop}</option>
                      ))}
                    </>
                  );
                })()}
              </select>
              <Filter size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            </div>
          </div>

          {/* Status Filter Dropdown */}
          <div className="min-w-[140px]">
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Filter by Status</label>
            <div className="relative">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full appearance-none pl-2 pr-6 py-1 border border-gray-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 text-xs bg-white font-medium text-gray-700"
              >
                <option value="ALL">All Statuses</option>
                <option value="Present">✓ Present</option>
                <option value="Late">⏱ Late</option>
                <option value="Absent">✗ Absent</option>
                <option value="Half Day">◑ Half Day</option>
              </select>
              <Filter size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-medium text-gray-500 mb-0.5">Month</label>
            <div className="flex items-center gap-1">
              <button
                onClick={() => changeMonth(-1)}
                className="p-1 hover:bg-gray-100 rounded transition-colors"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="text-xs font-semibold text-gray-800 min-w-[140px] text-center">
                {monthNames[currentMonth.getMonth()]} {currentMonth.getFullYear()}
              </span>
              <button
                onClick={() => changeMonth(1)}
                className="p-1 hover:bg-gray-100 rounded transition-colors"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {viewMode === 'calendar' ? (
        /* Calendar View - Compact */
        <div className="bg-white rounded-md border border-gray-200 overflow-hidden flex flex-col shadow-sm">
          <div className="overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
            <table className="w-full text-xs border-collapse min-w-[1200px]">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="bg-gray-50 px-2 py-1.5 font-medium text-gray-600 text-[10px] min-w-[80px] border-r">
                    Employee
                  </th>
                  {days.map((day, idx) => {
                    const isHovered = hoveredCell && hoveredCell.idx === idx;
                    return (
                      <th
                        key={idx}
                        className={`px-0.5 py-1.5 font-medium text-center text-[10px] min-w-[32px] transition-colors ${isHovered
                            ? 'bg-indigo-100 text-indigo-950 font-bold ring-1 ring-indigo-400 z-30'
                            : day.isWeekend
                              ? 'bg-red-50 text-gray-700'
                              : 'bg-gray-50 text-gray-700'
                          }`}
                      >
                        <div className="font-semibold">{day.date}</div>
                        <div className={`text-[8px] mt-0.5 ${isHovered ? 'text-indigo-700 font-semibold' : 'text-gray-400'}`}>
                          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day.dayOfWeek]}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading ? (
                  <tr>
                    <td colSpan={days.length + 2} className="text-center py-6">
                      <div className="flex items-center justify-center gap-1 text-gray-500 text-xs">
                        <div className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                        Loading...
                      </div>
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan={days.length + 2} className="text-center py-6">
                      <p className="text-red-600 text-xs mb-2">{error}</p>
                      <button
                        onClick={syncDeviceLogs}
                        className="px-3 py-1 bg-indigo-600 text-white rounded text-xs"
                      >
                        Retry
                      </button>
                    </td>
                  </tr>
                ) : paginatedEmployees.length > 0 ? (
                  paginatedEmployees.map((employee, empIdx) => {
                    let presentCount = 0, lateCount = 0, absentCount = 0, halfDayCount = 0;
                    const isInEmployeesTable = isEmployeeInTable(employee.id);
                    const employeeProfile = resolveEmployeeProfile(employee, employeesData, masterUsers);
                    const candidatePhoto = getEmployeePhoto(employee, employeesData, masterUsers);
                    const employeeRoster = getEmployeeRoster(employee.id, selectedDate);
                    const empDojStr = parseDojToYYYYMMDD(employeeProfile?.date_of_joining || employeeProfile?.doj || employeeProfile?.joining_date || employee.date_of_joining || employee.doj);

                    return (
                      <tr
                        key={employee.id}
                        className="transition-colors hover:bg-gray-50 bg-white"
                      >
                        <td className="sticky left-0 px-2 py-1.5 border-r z-10 bg-white">
                          <div className="flex items-center gap-1.5">
                            <div
                              className="relative flex-shrink-0 cursor-pointer group"
                              onClick={(e) => {
                                e.stopPropagation();
                                openPreviewWindow(employee);
                              }}
                              title="Click to view employee overview, timecard & timeline"
                            >
                              {candidatePhoto ? (
                                <img
                                  src={candidatePhoto}
                                  alt={employee.name}
                                  className="w-6 h-6 rounded-full object-cover border border-gray-200 flex-shrink-0 group-hover:ring-2 group-hover:ring-indigo-500 transition-all shadow-sm"
                                />
                              ) : (
                                <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-semibold flex-shrink-0 bg-indigo-50 text-indigo-600 group-hover:ring-2 group-hover:ring-indigo-500 transition-all shadow-sm">
                                  {employee.name ? employee.name.charAt(0).toUpperCase() : '?'}
                                </div>
                              )}
                              {employeeRoster && (
                                <span
                                  className="absolute -top-1 -left-1 w-3 h-3 bg-indigo-600 rounded-full border border-white flex items-center justify-center text-[7px] text-white font-bold leading-none select-none shadow-sm cursor-help animate-pulse"
                                  title={(() => {
                                    const sType = employeeRoster.shift_type?.trim().toLowerCase();
                                    const isOff = sType === 'weekly off' || sType === 'day off' || sType === 'wo' || sType === 'do';
                                    return isOff ? `Shift Assigned: ${employeeRoster.shift_type}` : `Shift Assigned: ${employeeRoster.shift_type} (${employeeRoster.start_time?.substring(0, 5)} - ${employeeRoster.end_time?.substring(0, 5)})`;
                                  })()}
                                >
                                  S
                                </span>
                              )}
                            </div>
                            <div
                              className="cursor-pointer group flex flex-col"
                              onClick={(e) => {
                                e.stopPropagation();
                                openPreviewWindow(employee);
                              }}
                              title="Click to view employee overview, timecard & timeline"
                            >
                              <p className="text-xs font-medium text-gray-900 group-hover:text-indigo-600 transition-colors">{employee.name}</p>
                              <div className="flex items-center gap-1">
                                <p className="text-[9px] text-gray-500">{employee.id}</p>
                                {employeeRoster && employeeRoster.shift_type ? (
                                  <span
                                    className="inline-flex items-center px-1 rounded bg-indigo-50 border border-indigo-100 text-[8px] font-semibold text-indigo-700 leading-none py-0.5 cursor-help"
                                    title={(() => {
                                      const sType = employeeRoster.shift_type?.trim().toLowerCase();
                                      const isOff = sType === 'weekly off' || sType === 'day off' || sType === 'wo' || sType === 'do';
                                      return isOff ? `Shift Assigned: ${employeeRoster.shift_type}` : `Shift Assigned: ${employeeRoster.shift_type} (${employeeRoster.start_time?.substring(0, 5) || '10:00'} - ${employeeRoster.end_time?.substring(0, 5) || '19:30'})`;
                                    })()}
                                  >
                                    📅 {employeeRoster.shift_type?.substring(0, 12)}
                                  </span>
                                ) : (
                                  <span
                                    className="inline-flex items-center px-1 rounded bg-gray-50 border border-gray-200 text-[8px] font-medium text-gray-500 leading-none py-0.5"
                                    title="No roster assigned. Fallback schedule 10:00 AM - 7:30 PM applied."
                                  >
                                    Roster Not Available
                                  </span>
                                )}
                              </div>
                              {isInEmployeesTable ? (
                                <span className="text-[8px] text-blue-600 font-medium block">✓ Matched</span>
                              ) : (
                                <span className="text-[8px] text-amber-600 font-medium block">⚠️ Unmatched</span>
                              )}
                            </div>
                          </div>
                        </td>
                        {(() => {
                          // Segment days into single cells or merged streaks (for Approved Leaves, Pre-joining & 3+ consecutive absent days)
                          const segments = [];
                          let i = 0;
                          while (i < days.length) {
                            const d = days[i];
                            const att = getAttendanceForDate(employee.id, d.fullDate);
                            let dayRoster = rosterData.find(r =>
                              String(r.employee_id).trim() === String(employee.id).trim() &&
                              r.date === d.fullDate
                            );
                            let rawStatus = att.status;
                            let isFuture = d.fullDate > getLocalDateString(new Date());

                            if (isFuture && (!rawStatus || rawStatus === 'Absent')) {
                              rawStatus = 'Future';
                            } else if ((!rawStatus || rawStatus === 'Absent') && dayRoster) {
                              const sType = dayRoster.shift_type?.trim().toLowerCase();
                              if (sType === 'day off' || sType === 'do') {
                                rawStatus = 'Day Off';
                              } else if (sType === 'weekly off' || sType === 'wo' || sType === 'off') {
                                rawStatus = 'Weekly Off';
                              }
                            }
                            const st = rawStatus || 'Absent';

                            const isPreJoining = Boolean(empDojStr && d.fullDate < empDojStr);

                            if (isPreJoining) {
                              let j = i;
                              const streak = [];
                              while (j < days.length && empDojStr && days[j].fullDate < empDojStr) {
                                const nextAtt = getAttendanceForDate(employee.id, days[j].fullDate);
                                streak.push({ day: days[j], idx: j, attendance: nextAtt, status: 'Pre-Joining' });
                                j++;
                              }
                              segments.push({
                                type: 'merged_span',
                                spanKind: 'pre_joining',
                                colSpan: streak.length,
                                startIndex: i,
                                streak: streak,
                                startDay: streak[0].day,
                                endDay: streak[streak.length - 1].day,
                                doj: empDojStr
                              });
                              i = j;
                            } else if (st === 'On Leave') {
                              let j = i;
                              const streak = [];
                              while (j < days.length) {
                                const nextAtt = getAttendanceForDate(employee.id, days[j].fullDate);
                                const nextSt = nextAtt.status || 'Absent';
                                // Stop the streak when payable status changes so paid and loss-of-pay leave stay separate
                                if (nextSt === 'On Leave' && (nextAtt.leave_payable !== false) === (att.leave_payable !== false)) {
                                  streak.push({ day: days[j], idx: j, attendance: nextAtt, status: nextSt });
                                  j++;
                                } else {
                                  break;
                                }
                              }

                              if (streak.length === 1) {
                                // Single leave day renders as a normal cell (like P / WO / DO)
                                segments.push({
                                  type: 'single',
                                  colSpan: 1,
                                  day: d,
                                  idx: i,
                                  attendance: att,
                                  status: st
                                });
                              } else {
                                segments.push({
                                  type: 'merged_span',
                                  spanKind: 'leave',
                                  colSpan: streak.length,
                                  startIndex: i,
                                  streak: streak,
                                  startDay: streak[0].day,
                                  endDay: streak[streak.length - 1].day,
                                  leaveUnpaid: att.leave_payable === false
                                });
                              }
                              i = j;
                            } else if (st === 'Absent') {
                              let j = i;
                              const streak = [];
                              while (j < days.length) {
                                const nextAtt = getAttendanceForDate(employee.id, days[j].fullDate);
                                let nextDayRoster = rosterData.find(r =>
                                  String(r.employee_id).trim() === String(employee.id).trim() &&
                                  r.date === days[j].fullDate
                                );
                                let nextRawStatus = nextAtt.status;
                                let isNextFuture = days[j].fullDate > getLocalDateString(new Date());

                                if (isNextFuture && (!nextRawStatus || nextRawStatus === 'Absent')) {
                                  nextRawStatus = 'Future';
                                } else if ((!nextRawStatus || nextRawStatus === 'Absent') && nextDayRoster) {
                                  const sType = nextDayRoster.shift_type?.trim().toLowerCase();
                                  if (sType === 'day off' || sType === 'do') {
                                    nextRawStatus = 'Day Off';
                                  } else if (sType === 'weekly off' || sType === 'wo' || sType === 'off') {
                                    nextRawStatus = 'Weekly Off';
                                  }
                                }
                                const nextSt = nextRawStatus || 'Absent';

                                if (nextSt === 'Absent') {
                                  streak.push({ day: days[j], idx: j, attendance: nextAtt, status: nextSt });
                                  j++;
                                } else {
                                  break;
                                }
                              }

                              if (streak.length >= 3) {
                                segments.push({
                                  type: 'merged_span',
                                  spanKind: 'absent',
                                  colSpan: streak.length,
                                  startIndex: i,
                                  streak: streak,
                                  startDay: streak[0].day,
                                  endDay: streak[streak.length - 1].day
                                });
                                i = j;
                              } else {
                                streak.forEach(item => {
                                  segments.push({
                                    type: 'single',
                                    colSpan: 1,
                                    day: item.day,
                                    idx: item.idx,
                                    attendance: item.attendance,
                                    status: item.status
                                  });
                                });
                                i = j;
                              }
                            } else {
                              segments.push({
                                type: 'single',
                                colSpan: 1,
                                day: d,
                                idx: i,
                                attendance: att,
                                status: st
                              });
                              i++;
                            }
                          }

                          return segments.map((seg, sIdx) => {
                            if (seg.type === 'merged_span') {
                              const kind = seg.spanKind; // 'present' | 'late' | 'leave' | 'absent'
                              const leaveInfo = kind === 'leave' ? getLeaveInfoForStreak(employee.id, seg.startDay.fullDate, seg.endDay.fullDate, seg.streak) : {};

                              if (kind === 'present') presentCount += seg.colSpan;
                              else if (kind === 'late') lateCount += seg.colSpan;
                              else if (kind === 'absent' || (kind === 'leave' && seg.leaveUnpaid)) absentCount += seg.colSpan;

                              const isTopRow = empIdx < 2;
                              const isLeftCol = seg.startIndex <= 2;
                              const isRightCol = (seg.startIndex + seg.colSpan) >= (days.length - 2);

                              const horizontalPosClass = isLeftCol
                                ? 'left-0'
                                : isRightCol
                                  ? 'right-0'
                                  : 'left-1/2 -translate-x-1/2';

                              const verticalPosClass = isTopRow
                                ? 'top-full mt-2 origin-top'
                                : 'bottom-full mb-2 origin-bottom';

                              const arrowClass = isTopRow
                                ? `bottom-full ${isLeftCol ? 'left-4' : isRightCol ? 'right-4' : 'left-1/2 -translate-x-1/2'} -mb-1 border-4 border-transparent border-b-slate-900/95`
                                : `top-full ${isLeftCol ? 'left-4' : isRightCol ? 'right-4' : 'left-1/2 -translate-x-1/2'} -mt-1 border-4 border-transparent border-t-slate-900/95`;

                              let themeContainer = '';
                              let themeBubbleGradient = '';
                              let themeBubbleBorder = '';
                              let themePulseDot = '';
                              let themeNodeHovered = '';
                              let themeNodeDefault = '';
                              let labelText = '';
                              let popoverTitle = '';
                              let badgeClass = '';

                              if (kind === 'leave' && seg.leaveUnpaid) {
                                themeContainer = 'bg-gradient-to-r from-red-100 via-red-50 to-red-100 border-red-300 text-red-800 hover:bg-red-200 hover:border-red-400';
                                themeBubbleGradient = 'from-red-600 to-red-700';
                                themeBubbleBorder = 'border-t-red-700';
                                themePulseDot = 'bg-red-500';
                                themeNodeHovered = 'bg-red-600 text-white shadow-md scale-110 ring-2 ring-white z-20';
                                themeNodeDefault = 'text-red-800 font-bold';
                                labelText = `Loss of Pay (${seg.colSpan}d)`;
                                popoverTitle = 'Loss of Pay Leave';
                                badgeClass = 'bg-red-500/20 text-red-300 border-red-500/30';
                              } else if (kind === 'leave') {
                                themeContainer = 'bg-gradient-to-r from-blue-100 via-sky-50 to-blue-100 border-blue-300 text-blue-900 hover:bg-blue-200 hover:border-blue-400';
                                themeBubbleGradient = 'from-blue-600 to-indigo-700';
                                themeBubbleBorder = 'border-t-indigo-700';
                                themePulseDot = 'bg-blue-500';
                                themeNodeHovered = 'bg-blue-600 text-white shadow-md scale-110 ring-2 ring-white z-20';
                                themeNodeDefault = 'text-blue-900 font-bold';
                                labelText = `Leave (${seg.colSpan}d)`;
                                popoverTitle = 'Approved Leave';
                                badgeClass = 'bg-sky-500/20 text-sky-300 border-sky-500/30';
                              } else if (kind === 'pre_joining') {
                                themeContainer = 'bg-gradient-to-r from-slate-100 via-slate-50 to-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200 hover:border-slate-400';
                                themeBubbleGradient = 'from-slate-600 to-slate-700';
                                themeBubbleBorder = 'border-t-slate-700';
                                themePulseDot = 'bg-slate-400';
                                themeNodeHovered = 'bg-slate-600 text-white shadow-md scale-110 ring-2 ring-white z-20';
                                themeNodeDefault = 'text-slate-500 font-medium';
                                labelText = `Joined ${seg.doj || '16 Sep'}`;
                                popoverTitle = 'Pre-Joining Period';
                                badgeClass = 'bg-slate-500/20 text-slate-300 border-slate-500/30';
                              } else {
                                themeContainer = 'bg-gradient-to-r from-rose-100 via-rose-50 to-rose-100 border-rose-300 text-rose-700 hover:bg-rose-200 hover:border-rose-400';
                                themeBubbleGradient = 'from-rose-600 to-rose-700';
                                themeBubbleBorder = 'border-t-rose-700';
                                themePulseDot = 'bg-rose-500';
                                themeNodeHovered = 'bg-rose-600 text-white shadow-md scale-110 ring-2 ring-white z-20';
                                themeNodeDefault = 'text-rose-700 font-bold';
                                labelText = `Absent (${seg.colSpan}d)`;
                                popoverTitle = 'Continuous Absence';
                                badgeClass = 'bg-rose-500/20 text-rose-300 border-rose-500/30';
                              }

                              return (
                                <td
                                  key={`seg-${employee.id}-${seg.startDay.fullDate}`}
                                  colSpan={seg.colSpan}
                                  className="px-0.5 py-1 text-center relative"
                                >
                                  <div className="relative group/leave mx-auto w-full flex items-center justify-center">
                                    {(() => {
                                      const activeItemIdx = seg.streak.findIndex(item => hoveredCell && hoveredCell.empId === employee.id && hoveredCell.idx === item.idx);
                                      const activeItem = activeItemIdx !== -1 ? seg.streak[activeItemIdx] : null;
                                      const bubbleLeftPct = activeItemIdx !== -1 ? ((activeItemIdx + 0.5) / seg.colSpan) * 100 : 50;

                                      return (
                                        <div
                                          className={`w-full h-6 rounded-md border shadow-xs flex items-center cursor-pointer transition-all duration-150 hover:shadow-sm overflow-visible relative ${themeContainer}`}
                                          onMouseLeave={() => setHoveredCell(null)}
                                        >
                                          {/* Smooth Sliding Spring Bubble Badge */}
                                          <div
                                            style={{
                                              left: `${bubbleLeftPct}%`,
                                              transition: 'left 280ms cubic-bezier(0.34, 1.56, 0.64, 1), transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity 180ms ease'
                                            }}
                                            className={`absolute -top-7 -translate-x-1/2 px-2.5 py-0.5 bg-gradient-to-r ${themeBubbleGradient} text-white text-[9px] font-black rounded-full shadow-xl border border-white whitespace-nowrap z-40 flex items-center gap-1 pointer-events-none ${activeItem ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-75 translate-y-1'
                                              }`}
                                          >
                                            {activeItem && (
                                              <>
                                                <span className="font-black text-[10px]">{activeItem.day.date}</span>
                                                <span className="text-[7.5px] opacity-90 uppercase font-bold tracking-wider">
                                                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][activeItem.day.dayOfWeek]}
                                                </span>
                                                <div className={`absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent ${themeBubbleBorder}`}></div>
                                              </>
                                            )}
                                          </div>

                                          {seg.streak.map((item, itemIdx) => {
                                            const isHovered = hoveredCell && hoveredCell.empId === employee.id && hoveredCell.idx === item.idx;
                                            return (
                                              <div
                                                key={`sub-${item.day.fullDate}`}
                                                className="h-full flex-1 flex items-center justify-center relative cursor-pointer"
                                                title={`Click to edit attendance for ${item.day.fullDate}`}
                                                onMouseEnter={() => setHoveredCell({ empId: employee.id, idx: item.idx })}
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleEmployeeSelect(
                                                    employee,
                                                    item.day.fullDate,
                                                    item.status,
                                                    item.attendance?.in_time || item.attendance?.firstPunch,
                                                    item.attendance?.out_time || item.attendance?.lastPunch
                                                  );
                                                }}
                                              >
                                                {/* Inner Day Content / Animated Bubble Node */}
                                                <div
                                                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black transition-all duration-200 relative ${isHovered ? themeNodeHovered : themeNodeDefault
                                                    }`}
                                                >
                                                  {isHovered ? item.day.date : (
                                                    itemIdx === 0 ? (
                                                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 animate-pulse ${themePulseDot}`}></span>
                                                    ) : (
                                                      itemIdx === Math.floor(seg.colSpan / 2) ? (
                                                        <span className="text-[8px] sm:text-[9px] font-bold tracking-tight whitespace-nowrap pointer-events-none">
                                                          {labelText}
                                                        </span>
                                                      ) : null
                                                    )
                                                  )}
                                                  {(() => {
                                                    const dayRoster = rosterData.find(r =>
                                                      String(r.employee_id).trim() === String(employee.id).trim() &&
                                                      r.date === item.day.fullDate
                                                    ) || getEmployeeRoster(employee.id, item.day.fullDate);
                                                    return dayRoster ? (
                                                      <span
                                                        className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 bg-indigo-600 rounded-full border border-white z-20 cursor-help"
                                                        title={`Shift: ${dayRoster.shift_type}`}
                                                      />
                                                    ) : null;
                                                  })()}
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      );
                                    })()}

                                    {/* Hover Tooltip Popover */}
                                    <div className={`absolute ${verticalPosClass} ${horizontalPosClass} w-64 p-2.5 bg-slate-900/95 backdrop-blur-md text-white rounded-xl shadow-2xl border border-slate-700/80 opacity-0 invisible group-hover/leave:opacity-100 group-hover/leave:visible transition-all duration-200 pointer-events-none z-50 text-left scale-95 group-hover/leave:scale-100`}>
                                      <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-slate-700/80">
                                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-200">
                                          <span className={`w-1.5 h-1.5 rounded-full ${themePulseDot}`}></span>
                                          {popoverTitle}
                                        </div>
                                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border font-mono ${badgeClass}`}>
                                          {seg.colSpan} Days
                                        </span>
                                      </div>

                                      <div className="space-y-1 text-xs">
                                        <div className="flex items-center gap-1.5 text-slate-200">
                                          <Calendar size={12} className="text-slate-400 shrink-0" />
                                          <span className="font-semibold text-slate-100 text-[11px]">
                                            Period: {formatDateRangeDisplay(seg.startDay.fullDate)} to {formatDateRangeDisplay(seg.endDay.fullDate)}
                                          </span>
                                        </div>

                                        <div className="flex items-center justify-between text-[11px] text-slate-300">
                                          <span className="text-slate-400">Total Duration:</span>
                                          <span className="font-semibold text-slate-100">{seg.colSpan} Days</span>
                                        </div>

                                        {kind === 'leave' && (
                                          <div className="pt-1 border-t border-slate-800 text-[11px]">
                                            <span className="text-slate-400 font-medium">Reason: </span>
                                            <span className={`font-medium ${leaveInfo.reason ? 'text-amber-200' : 'text-slate-400 italic'}`}>
                                              {leaveInfo.reason || 'Approved Leave Application'}
                                            </span>
                                            {leaveInfo.leaveType && (
                                              <div className="mt-1 inline-block px-1.5 py-0.5 rounded text-[8px] bg-slate-800 text-indigo-300 border border-slate-700 font-medium">
                                                {leaveInfo.leaveType}
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </div>

                                      {/* Tooltip arrow */}
                                      <div className={`absolute ${arrowClass}`}></div>
                                    </div>
                                  </div>
                                </td>
                              );
                            }

                            // Single cell rendering
                            const { day, idx, attendance, status } = seg;
                            const isLeaveCell = status === 'On Leave';
                            const config = isLeaveCell
                              ? (attendance?.leave_payable === false ? LEAVE_CELL_CONFIG.unpaid : LEAVE_CELL_CONFIG.payable)
                              : (STATUS_CONFIG[status] || STATUS_CONFIG['Absent']);

                            if (status === 'Present') presentCount++;
                            else if (status === 'Late') lateCount++;
                            else if (status === 'Absent' || (isLeaveCell && attendance?.leave_payable === false)) absentCount++;
                            else if (status === 'Half Day') halfDayCount++;

                            const isFuture = status === 'Future';
                            const isCellHovered = hoveredCell && hoveredCell.empId === employee.id && hoveredCell.idx === idx;

                            return (
                              <td
                                key={idx}
                                onMouseEnter={() => !isFuture && setHoveredCell({ empId: employee.id, idx })}
                                onMouseLeave={() => setHoveredCell(null)}
                                className={`px-0.5 py-1 text-center transition-all relative ${isFuture ? 'cursor-default opacity-40' : 'cursor-pointer hover:opacity-80'
                                  } ${isCellHovered ? 'bg-indigo-50/80 ring-1 ring-indigo-300/80 z-10' : day.isWeekend ? 'bg-gray-50/60' : ''
                                  }`}
                                onClick={() => !isFuture && handleEmployeeSelect(employee, day.fullDate, status, attendance.in_time, attendance.out_time)}
                              >
                                <div className="relative inline-block">
                                  <div
                                    title={isLeaveCell ? (attendance?.leave_unlinked ? 'On Leave - no approved leave record (unpaid)' : `${config.fullLabel}${attendance?.leave_type ? ` - ${attendance.leave_type}` : ''}`) : undefined}
                                    className={`inline-flex items-center justify-center ${isLeaveCell && config.label.length > 1 ? 'min-w-5 px-1 h-5 rounded-full' : 'w-5 h-5 rounded-full'} ${config.color} font-medium text-[10px] transition-transform ${!isFuture ? 'hover:scale-105' : ''}`}>
                                    {config.label}
                                  </div>
                                  {(() => {
                                    if (isFuture || !attendance?.manual_punches) return null;
                                    const punches = attendance.manual_punches.manual && typeof attendance.manual_punches.manual === 'object'
                                      ? attendance.manual_punches.manual
                                      : attendance.manual_punches;
                                    const hasManual = Object.values(punches).some(v => v && v !== '' && typeof v === 'string');
                                    return hasManual ? (
                                      <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 bg-purple-500 rounded-full border border-white" title="Manual punch log" />
                                    ) : null;
                                  })()}
                                  {(() => {
                                    if (isFuture) return null;
                                    const dayRoster = rosterData.find(r =>
                                      String(r.employee_id).trim() === String(employee.id).trim() &&
                                      r.date === day.fullDate
                                    ) || getEmployeeRoster(employee.id, day.fullDate);
                                    return dayRoster ? (
                                      <span
                                        className="absolute -bottom-0.5 -left-0.5 w-2 h-2 bg-indigo-600 rounded-full border border-white cursor-help shadow-xs"
                                        title={(() => {
                                          const sType = dayRoster.shift_type?.trim().toLowerCase();
                                          const isOff = sType === 'weekly off' || sType === 'day off' || sType === 'wo' || sType === 'do';
                                          return isOff ? `Shift: ${dayRoster.shift_type}` : `Shift: ${dayRoster.shift_type} ${dayRoster.start_time ? `(${dayRoster.start_time?.substring(0, 5)} - ${dayRoster.end_time?.substring(0, 5)})` : ''}`;
                                        })()}
                                      />
                                    ) : null;
                                  })()}
                                </div>
                                {!isFuture && attendance.late_minute > 0 && (
                                  <div className="text-[8px] text-gray-400 mt-0.5">
                                    {attendance.late_minute}m
                                  </div>
                                )}
                              </td>
                            );
                          });
                        })()}
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={days.length + 2} className="text-center py-8">
                      <div className="flex flex-col items-center justify-center text-gray-400">
                        <Users size={32} className="mb-2" />
                        <p className="text-xs font-medium">No employees found</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {renderPagination()}
        </div>
      ) : (
        /* Daily List View - Compact */
        <>
          <div className="bg-white rounded-md shadow-sm border border-gray-200">
            <div className="w-full">
              <table className="w-full text-xs border-collapse">
                <thead className="border-b border-gray-200 bg-gray-50">
                  <tr>
                    <th className="bg-gray-50 text-left px-2 py-2 font-medium text-gray-600 text-[10px] w-[40px]">#</th>
                    <th className="bg-gray-50 text-left px-2 py-2 font-medium text-gray-600 text-[10px] w-[10vw]">Employee</th>
                    <th className="bg-gray-50 text-left px-2 py-2 font-medium text-gray-600 text-[10px] w-[100px]">Location</th>
                    <th className="bg-gray-50 text-center px-2 py-2 font-medium text-gray-600 text-[10px] w-[80px]">Status</th>
                    <th className="bg-gray-50 text-center px-2 py-2 font-medium text-gray-600 text-[10px] w-[90px]">In Time (IST)</th>
                    <th className="bg-gray-50 text-center px-2 py-2 font-medium text-gray-600 text-[10px] w-[90px]">Out Time (IST)</th>
                    <th className="bg-gray-50 text-center px-2 py-2 font-medium text-gray-600 text-[10px] w-[180px]">Manual Log & Punch Log</th>
                    <th className="bg-gray-50 text-center px-2 py-2 font-medium text-gray-600 text-[10px] w-[120px]">Lunch Hours</th>
                    <th className="bg-gray-50 text-center px-2 py-2 font-medium text-gray-600 text-[10px] w-[70px]">Hours</th>
                    <th className="bg-gray-50 text-center px-2 py-2 font-medium text-gray-600 text-[10px] w-[60px]">Late</th>
                    <th className="bg-gray-50 text-center px-2 py-2 font-medium text-gray-600 text-[10px] w-[50px]">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {loading ? (
                    <tr>
                      <td colSpan={11} className="text-center py-6">
                        <div className="flex items-center justify-center gap-1 text-gray-500 text-xs">
                          <div className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                          Loading...
                        </div>
                      </td>
                    </tr>
                  ) : error ? (
                    <tr>
                      <td colSpan={11} className="text-center py-6">
                        <p className="text-red-600 text-xs mb-2">{error}</p>
                        <button onClick={syncDeviceLogs} className="px-3 py-1 bg-indigo-600 text-white rounded text-xs">Retry</button>
                      </td>
                    </tr>
                  ) : paginatedEmployees.length > 0 ? (
                    paginatedEmployees.map((employee, idx) => {
                      const attendance = getAttendanceForDate(employee.id, selectedDate);
                      let status = attendance.status || 'Absent';
                      const config = STATUS_CONFIG[status] || STATUS_CONFIG['Absent'];
                      const isInEmployeesTable = isEmployeeInTable(employee.id);

                      // Get punch_log as it is from database - DO NOT modify or append manual punches
                      let punchLogText = attendance.punch_log || '-';

                      // Format manual and api punches
                      let manualPunchesDisplay = '-';
                      let apiPunchesDisplay = '-';

                      if (attendance?.manual_punches) {
                        const punchesObj = attendance.manual_punches;

                        if (punchesObj.manual || punchesObj.api) {
                          // New structure
                          if (punchesObj.manual && typeof punchesObj.manual === 'object') {
                            const rawManual = Object.values(punchesObj.manual)
                              .filter(value => value && value !== '' && typeof value === 'string');
                            if (rawManual.length > 0) {
                              const sortedManual = [...rawManual]
                                .sort((a, b) => parseToMinutes(a) - parseToMinutes(b))
                                .map(t => convert24hTo12h(t));
                              manualPunchesDisplay = sortedManual.join(' | ');
                            }
                          }

                          if (punchesObj.api && typeof punchesObj.api === 'object') {
                            const rawApi = Object.values(punchesObj.api)
                              .filter(value => value && value !== '' && typeof value === 'string');
                            if (rawApi.length > 0) {
                              const sortedApi = [...rawApi]
                                .sort((a, b) => parseToMinutes(a) - parseToMinutes(b))
                                .map(t => convert24hTo12h(t));
                              apiPunchesDisplay = sortedApi.join(' | ');
                            }
                          }
                        } else {
                          // Old structure: direct keys
                          const rawManual = ["1", "2", "3", "4", "5", "6"]
                            .map(key => punchesObj[key])
                            .filter(value => value && value !== '' && typeof value === 'string');
                          if (rawManual.length > 0) {
                            const sortedManual = [...rawManual]
                              .sort((a, b) => parseToMinutes(a) - parseToMinutes(b))
                              .map(t => convert24hTo12h(t));
                            manualPunchesDisplay = sortedManual.join(' | ');
                          }
                        }
                      }

                      // Fallback: If apiPunchesDisplay is still '-', populate from biometric punch_log
                      if (apiPunchesDisplay === '-' && attendance?.punch_log && attendance.punch_log !== '-') {
                        apiPunchesDisplay = attendance.punch_log;
                      }

                      // Function to render colored punch logs (pre-9 AM invalid punches are filtered out completely)
                      const renderColoredPunches = (punchLogStr) => {
                        if (!punchLogStr || punchLogStr === '-') {
                          return <span className="text-gray-500 font-medium">-</span>;
                        }

                        // Split by ' | ' or '|' separator and filter out pre-9 AM punches completely
                        const punches = punchLogStr
                          .split(/\s*\|\s*/)
                          .map(p => p.trim())
                          .filter(p => Boolean(p) && !isBefore9AM(p));

                        if (punches.length === 0) {
                          return <span className="text-gray-500 font-medium">-</span>;
                        }

                        return (
                          <div className="flex flex-wrap items-center justify-center gap-0.5">
                            {punches.map((punch, index) => {
                              const isEven = index % 2 === 0;
                              const colorClass = isEven ? 'text-green-600' : 'text-red-600';
                              const titleText = isEven ? 'Check-In Punch' : 'Check-Out Punch';

                              return (
                                <span
                                  key={index}
                                  className={`${colorClass} bg-gray-50 px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold`}
                                  title={titleText}
                                >
                                  {punch}
                                  {index < punches.length - 1 && (
                                    <span className="text-gray-400 mx-0.5 font-normal inline-block">|</span>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        );
                      };

                      const employeeProfile = empProfileMap.get(employee.id) || resolveEmployeeProfile(employee, employeesData, masterUsers);
                      const candidatePhoto = employeeProfile?.candidate_photo || getEmployeePhoto(employee, employeesData, masterUsers);
                      const employeeRoster = getEmployeeRoster(employee.id, selectedDate);

                      // Calculate valid punch count (filtering out pre-9 AM punches)
                      let totalValidPunches = 0;
                      if (attendance?.manual_punches) {
                        const punchesObj = attendance.manual_punches;
                        if (punchesObj.manual || punchesObj.api) {
                          const manualCount = punchesObj.manual ? Object.values(punchesObj.manual).filter(v => v && v !== '' && typeof v === 'string' && !isBefore9AM(v)).length : 0;
                          const apiCount = punchesObj.api ? Object.values(punchesObj.api).filter(v => v && v !== '' && typeof v === 'string' && !isBefore9AM(v)).length : 0;
                          totalValidPunches = manualCount + apiCount;
                        } else {
                          totalValidPunches = ["1", "2", "3", "4", "5", "6"]
                            .map(key => punchesObj[key])
                            .filter(v => v && v !== '' && typeof v === 'string' && !isBefore9AM(v)).length;
                        }
                      } else if (attendance?.punch_log && attendance.punch_log !== '-') {
                        totalValidPunches = attendance.punch_log
                          .split(/\s*\|\s*/)
                          .map(p => p.trim())
                          .filter(p => Boolean(p) && !isBefore9AM(p)).length;
                      }

                      const rawPunchedShop = resolvePunchedStore(attendance, deviceMapping, biometricDevices) || '';
                      const punchedShopName = rawPunchedShop.toString().trim();

                      return (
                        <tr
                          key={employee.id}
                          className="transition-colors hover:bg-gray-50 bg-white"
                        >
                          <td className="px-2 py-1.5 text-[10px] text-gray-500 font-medium">{(activePage - 1) * pageSize + idx + 1}</td>
                          <td className="px-2 py-1.5 pl-0">
                            <div className="flex items-center justify-between w-full gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <div
                                  className="relative flex-shrink-0 cursor-pointer group"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPreviewWindow(employee);
                                  }}
                                  title="Click to view employee overview, timecard & timeline"
                                >
                                  {candidatePhoto ? (
                                    <img
                                      src={candidatePhoto}
                                      alt={employee.name}
                                      className="w-7 h-7 rounded-full object-cover border border-gray-200 flex-shrink-0 group-hover:ring-2 group-hover:ring-indigo-500 transition-all shadow-sm"
                                    />
                                  ) : (
                                    <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-semibold flex-shrink-0 bg-indigo-50 text-indigo-600 group-hover:ring-2 group-hover:ring-indigo-500 transition-all shadow-sm">
                                      {employee.name ? employee.name.charAt(0).toUpperCase() : '?'}
                                    </div>
                                  )}
                                  {employeeRoster && (
                                    <span
                                      className="absolute -top-1 -left-1 w-3 h-3 bg-indigo-600 rounded-full border border-white flex items-center justify-center text-[7px] text-white font-bold leading-none select-none shadow-sm cursor-help"
                                      title={`Shift Assigned: ${employeeRoster.shift_type} (${employeeRoster.start_time?.substring(0, 5)} - ${employeeRoster.end_time?.substring(0, 5)})`}
                                    >
                                      S
                                    </span>
                                  )}
                                </div>
                                <div
                                  className="cursor-pointer group flex flex-col"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPreviewWindow(employee);
                                  }}
                                  title="Click to view employee overview, timecard & timeline"
                                >
                                  <p className="text-xs font-semibold text-gray-900 group-hover:text-indigo-600 transition-colors">{employee.name}</p>
                                  <div className="flex items-center gap-1">
                                    <p className="text-[9px] text-gray-500">{employee.id}</p>
                                    {employeeRoster && employeeRoster.shift_type ? (
                                      <span
                                        className="inline-flex items-center px-1 rounded bg-indigo-50 border border-indigo-100 text-[8px] font-semibold text-indigo-700 leading-none py-0.5 cursor-help"
                                        title={(() => {
                                          const sType = employeeRoster.shift_type?.trim().toLowerCase();
                                          const isOff = sType === 'weekly off' || sType === 'day off' || sType === 'wo' || sType === 'do';
                                          return isOff ? `Shift Assigned: ${employeeRoster.shift_type}` : `Shift Assigned: ${employeeRoster.shift_type} (${employeeRoster.start_time?.substring(0, 5) || '10:00'} - ${employeeRoster.end_time?.substring(0, 5) || '19:30'})`;
                                        })()}
                                      >
                                        📅 {employeeRoster.shift_type}
                                      </span>
                                    ) : (
                                      <span
                                        className="inline-flex items-center px-1 rounded bg-gray-50 border border-gray-200 text-[8px] font-medium text-gray-500 leading-none py-0.5"
                                        title="No roster assigned. Fallback schedule 10:00 AM - 7:30 PM applied."
                                      >
                                        Roster Not Available
                                      </span>
                                    )}
                                  </div>
                                  {isInEmployeesTable ? (
                                    <span className="text-[8px] text-emerald-600 font-medium block">✓ Matched</span>
                                  ) : (
                                    <span className="text-[8px] text-amber-600 font-medium block">⚠️ Unmatched</span>
                                  )}
                                </div>
                              </div>
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 mr-1 ${totalValidPunches % 2 === 1 ? 'bg-green-500' : 'bg-red-500'}`}
                                title={`${totalValidPunches} valid punch(es)`}
                              />
                            </div>
                          </td>
                          <td className="px-2 py-1.5 text-[10px] text-gray-600">
                            {(() => {
                              const rawAssigned = employeeProfile?.joining_place || employee.store_name || '-';
                              const cleanAssigned = rawAssigned.toString().trim().toUpperCase();
                              const assignedStore = resolveLocationToShop(cleanAssigned, shopsDetails) || (cleanAssigned !== '-' ? rawAssigned.toString().trim() : '-');
                              return (
                                <div className="flex flex-col gap-0.5">
                                  <span className="font-semibold text-gray-900">
                                    {assignedStore}
                                  </span>
                                  {punchedShopName ? (
                                    <span className="inline-flex items-center gap-0.5 text-[9px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1 py-0.5 rounded leading-none w-fit" title={`Punched from biometric device at ${punchedShopName} (Serial: ${attendance.serial_number || 'N/A'})`}>
                                      📍 Punched: {punchedShopName}
                                    </span>
                                  ) : null}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <span className={`inline-flex px-1.5 py-0.5 rounded-full text-[9px] font-medium ${config.color} ${config.bgColor}`}>
                              {config.fullLabel}
                            </span>
                          </td>
                          <td className="px-2 py-1.5 text-center text-[10px] font-mono">
                            {attendance.in_time ? formatTimeIST(attendance.in_time) : '-'}
                          </td>
                          <td className="px-2 py-1.5 text-center text-[10px] font-mono">
                            {attendance.out_time ? formatTimeIST(attendance.out_time) : '-'}
                          </td>
                          <td className="px-2 py-1.5 text-center max-w-[200px]">
                            {apiPunchesDisplay === '-' && manualPunchesDisplay === '-' ? (
                              <span className="text-gray-400">-</span>
                            ) : (
                              <div className="flex flex-col gap-1 items-center justify-center">
                                {apiPunchesDisplay !== '-' && (
                                  <div className="flex items-center gap-1">
                                    <span className="text-[8px] font-bold text-gray-500 bg-gray-100 px-1 py-0.5 rounded leading-none">API</span>
                                    {renderColoredPunches(apiPunchesDisplay)}
                                  </div>
                                )}
                                {manualPunchesDisplay !== '-' && (
                                  <div className="flex items-center gap-1">
                                    <span className="text-[8px] font-bold text-purple-700 bg-purple-50 px-1 py-0.5 rounded leading-none">MNL</span>
                                    {renderColoredPunches(manualPunchesDisplay)}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-center text-[10px] font-mono">
                            {attendance.standard_lunch || '-'}
                          </td>
                          <td className="px-2 py-1.5 text-center text-[10px] font-semibold">{attendance.working_hour || '-'}</td>
                          <td className="px-2 py-1.5 text-center text-[10px]">
                            {(() => {
                              const liveLate = attendance.in_time ? calculateLateMinutes(attendance.in_time, selectedDate, employeeRoster) : (attendance.late_minute || 0);
                              return liveLate > 0 ? (
                                <span className="text-orange-600 font-semibold">{liveLate}m</span>
                              ) : '-';
                            })()}
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            {canModify && (
                            <button
                              onClick={() => handleEmployeeSelect(employee, selectedDate, status, attendance.in_time, attendance.out_time)}
                              className="p-1 hover:bg-indigo-50 text-indigo-600 rounded transition-colors"
                            >
                              <Pencil size={10} />
                            </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={11} className="text-center py-8">
                        <div className="flex flex-col items-center justify-center text-gray-400">
                          <Users size={32} className="mb-2" />
                          <p className="text-xs font-medium">No employees found</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {renderPagination()}
          </div>

        </>
      )}

      {/* Slide Panel - Right to Left */}
      <div className={`fixed inset-0 overflow-hidden z-50 ${isSlidePanelOpen ? 'pointer-events-auto' : 'pointer-events-none'}`}>
        {/* Overlay */}
        <div
          className={`absolute inset-0 bg-black transition-opacity duration-300 ${isSlidePanelOpen ? 'opacity-50' : 'opacity-0'}`}
          onClick={() => {
            setIsSlidePanelOpen(false);
            setSelectedEmployee(null);
          }}
        />

        {/* Slide Panel */}
        <div className={`absolute inset-y-0 right-0 max-w-6xl w-full bg-white shadow-2xl transform transition-transform duration-300 ease-in-out ${isSlidePanelOpen ? 'translate-x-0' : 'translate-x-full'}`}>
          {selectedEmployee && (
            <div className="h-full flex flex-col">
              {/* Header */}
              <div className="flex items-center justify-between p-4 border-b bg-gray-50 text-gray-900">
                <div className="flex items-center gap-3">
                  {getEmployeePhoto(selectedEmployee, employeesData) ? (
                    <img
                      src={getEmployeePhoto(selectedEmployee, employeesData)}
                      alt={selectedEmployee.name}
                      className="w-10 h-10 rounded-full object-cover border border-gray-200 shadow-sm flex-shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-sm flex-shrink-0">
                      {selectedEmployee.name?.charAt(0).toUpperCase() || '?'}
                    </div>
                  )}
                  <div>
                    <h3 className="font-semibold text-base text-gray-900">{selectedEmployee.name}</h3>
                    <p className="text-xs text-gray-500">ID: {selectedEmployee.id}</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setIsSlidePanelOpen(false);
                    setSelectedEmployee(null);
                  }}
                  className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto bg-slate-50/50">
                <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-6 space-y-6">
                  <div>
                    <h3 className="text-lg font-medium text-gray-900 mb-4 pb-2 border-b border-gray-100">
                      Attendance Details
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {/* Department */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Department</label>
                        <select className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-gray-50 text-gray-500 cursor-not-allowed" disabled>
                          <option>{selectedEmployee.designation || '--'}</option>
                        </select>
                      </div>

                      {/* Employees */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Employee <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          value={selectedEmployee.name}
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-gray-50 text-gray-500 cursor-not-allowed"
                          disabled
                        />
                      </div>

                      {/* Location */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Location</label>
                        <select className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-gray-50 text-gray-500 cursor-not-allowed" disabled>
                          <option>{selectedEmployee.attendance?.store_name || selectedEmployee.store_name || 'Worksuite'}</option>
                        </select>
                      </div>


                      {/* Year */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Year <span className="text-red-500">*</span></label>
                        <select className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-gray-50 text-gray-500 cursor-not-allowed" disabled>
                          <option>{new Date(selectedEmployee.date).getFullYear()}</option>
                        </select>
                      </div>

                      {/* Month */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Month <span className="text-red-500">*</span></label>
                        <select className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-gray-50 text-gray-500 cursor-not-allowed" disabled>
                          <option>{new Intl.DateTimeFormat('en-US', { month: 'long' }).format(new Date(selectedEmployee.date))}</option>
                        </select>
                      </div>

                      {/* Status select - custom editable field */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Attendance Status <span className="text-red-500">*</span></label>
                        <select
                          value={tempStatus === 'HOLIDAY' ? 'Holiday' : tempStatus}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTempStatus(val);
                            if (val === 'Absent' || val === 'On Leave' || val === 'Weekly Off' || val === 'Day Off') {
                              setTempInTime('');
                              setTempOutTime('');
                              setTempManualPunches({ "1": "", "2": "", "3": "", "4": "", "5": "", "6": "" });
                            }
                          }}
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white text-gray-800 font-medium"
                        >
                          {Object.entries(STATUS_CONFIG).filter(([key]) => key !== 'Future' && key !== 'HOLIDAY' && key !== 'Holiday').map(([key, config]) => (
                            <option key={key} value={key}>{config.fullLabel}</option>
                          ))}
                        </select>
                        {Boolean(getHolidayForDate(selectedEmployee?.date) || selectedEmployee?.attendance?.status === 'Holiday' || selectedEmployee?.attendance?.status === 'HOLIDAY') && (
                          <div className="p-2.5 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900 flex items-start gap-2 mt-2">
                            <span className="text-base leading-none">🎉</span>
                            <div>
                              <span className="font-bold">Official Holiday:</span> This date is marked as a company holiday ({getHolidayForDate(selectedEmployee?.date)?.holiday_name || 'Holiday'}). Holidays apply globally to all employees via the Holiday section and cannot be assigned individually.
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Clock In */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Clock In (IST) <span className="text-red-500">{(tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off') ? '' : '*'}</span></label>
                        <input
                          type="datetime-local"
                          value={(tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off') ? '' : tempInTime}
                          disabled={tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off'}
                          onChange={(e) => handleClockInChange(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
                        />
                      </div>

                      {/* Clock Out */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Clock Out (IST)</label>
                        <input
                          type="datetime-local"
                          value={(tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off') ? '' : tempOutTime}
                          disabled={tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off'}
                          onChange={(e) => handleClockOutChange(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
                        />
                      </div>

                      {/* Manual Attendance Logs */}
                      <div className="md:col-span-2 lg:col-span-3 border-t border-gray-100 pt-4 mt-2">
                        <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider mb-3">
                          Add Manual Punch Logs (HH:MM)
                        </h4>
                        {/* List of current sorted punches as tags */}
                        <div className="flex flex-wrap gap-2 mb-4">
                          {Object.values(tempManualPunches).filter(Boolean).length === 0 ? (
                            <p className="text-xs text-gray-400 italic">No manual punches added yet.</p>
                          ) : (
                            Object.values(tempManualPunches).filter(Boolean).map((time, idx) => (
                              <div key={idx} className="flex items-center gap-1.5 px-2.5 py-1.5 bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-md text-xs font-semibold font-mono">
                                <span>{time}</span>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePunch(time)}
                                  className="text-indigo-400 hover:text-indigo-600 focus:outline-none transition-colors"
                                  title="Remove Punch"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            ))
                          )}
                        </div>

                        {/* Single input & Add button */}
                        <div className="flex items-center gap-2 max-w-[240px]">
                          <input
                            type="time"
                            value={newPunchTime}
                            disabled={tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off'}
                            onChange={(e) => setNewPunchTime(e.target.value)}
                            className="px-3 py-1.5 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white w-full disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
                          />
                          <button
                            type="button"
                            onClick={handleAddPunch}
                            disabled={tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off'}
                            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white rounded text-xs font-medium transition-all whitespace-nowrap active:scale-95 shadow-sm"
                          >
                            Add Punch
                          </button>
                        </div>
                        {(tempStatus === 'Absent' || tempStatus === 'On Leave' || tempStatus === 'Weekly Off' || tempStatus === 'Day Off') ? (
                          <p className="text-[10px] text-amber-600 font-semibold mt-2 flex items-center gap-1">
                            ⚠️ Manual punches cannot be added when status is set to {tempStatus}.
                          </p>
                        ) : (
                          <p className="text-[10px] text-gray-400 mt-2">
                            💡 Tip: Added punches are automatically sorted. The earliest punch will be the Clock In and the latest will be the Clock Out.
                          </p>
                        )}
                      </div>


                      {/* Half Day (Yes/No radio) */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Half Day</label>
                        <div className="flex items-center gap-4 mt-2">
                          <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                            <input
                              type="radio"
                              name="halfDayRadio"
                              checked={tempStatus === 'Half Day'}
                              onChange={() => setTempStatus('Half Day')}
                              className="w-4 h-4 text-indigo-600 focus:ring-indigo-500 border-gray-300"
                            />
                            <span>Yes</span>
                          </label>
                          <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                            <input
                              type="radio"
                              name="halfDayRadio"
                              checked={tempStatus !== 'Half Day'}
                              onChange={() => {
                                if (tempStatus === 'Half Day') setTempStatus('Present');
                              }}
                              className="w-4 h-4 text-indigo-600 focus:ring-indigo-500 border-gray-300"
                            />
                            <span>No</span>
                          </label>
                        </div>
                      </div>

                      {/* Working From */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Working From <span className="text-red-500">*</span></label>
                        <select className="w-full px-3 py-2 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white">
                          <option>Office</option>
                          <option>Home</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Punch Details and Raw Logs */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-gray-100">
                    <div className="bg-slate-50 rounded-lg p-4 border border-slate-100">
                      <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">Calculated Metrics</h4>
                      {(() => {
                        const activeManualList = Object.values(tempManualPunches).filter(Boolean);
                        let liveMetrics = null;

                        if (activeManualList.length > 0) {
                          const shift = getEmployeeRoster(selectedEmployee.id, selectedEmployee.date);
                          liveMetrics = calculateMetricsFromManualPunches(tempManualPunches, selectedEmployee.date, shift);
                        } else if (tempInTime && tempOutTime) {
                          const shift = getEmployeeRoster(selectedEmployee.id, selectedEmployee.date);
                          const workHrs = calculateWorkHours(tempInTime, tempOutTime, selectedEmployee.date);
                          const lateMins = calculateLateMinutes(tempInTime, selectedEmployee.date, shift);
                          liveMetrics = {
                            working_hour: workHrs,
                            late_minute: lateMins,
                            standard_lunch: selectedEmployee.attendance?.standard_lunch || '-',
                            waste_time: selectedEmployee.attendance?.waste_time || '-'
                          };
                        }

                        const workingHourDisplay = liveMetrics?.working_hour || selectedEmployee.attendance?.working_hour || '-';
                        const lateMinuteDisplay = liveMetrics?.late_minute !== undefined ? liveMetrics.late_minute : (selectedEmployee.attendance?.late_minute || 0);
                        const standardLunchDisplay = liveMetrics?.standard_lunch || selectedEmployee.attendance?.standard_lunch || '-';
                        const wasteTimeDisplay = liveMetrics?.waste_time || selectedEmployee.attendance?.waste_time || '-';

                        return (
                          <div className="space-y-2 text-sm">
                            <div className="flex justify-between py-1 border-b border-dashed border-gray-200">
                              <span className="text-gray-500">Working Hours</span>
                              <span className="font-semibold text-gray-800 font-mono">{workingHourDisplay}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-dashed border-gray-200">
                              <span className="text-gray-500">Late Minutes</span>
                              <span className="font-semibold text-orange-600 font-mono">{lateMinuteDisplay}m</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-dashed border-gray-200">
                              <span className="text-gray-500">Standard Lunch</span>
                              <span className="font-semibold text-gray-800 font-mono">{standardLunchDisplay}</span>
                            </div>
                            <div className="flex justify-between py-1 border-b border-dashed border-gray-200">
                              <span className="text-gray-500">Waste Time</span>
                              <span className="font-semibold text-gray-800 font-mono">{wasteTimeDisplay}</span>
                            </div>
                            <div className="flex justify-between py-1">
                              <span className="text-gray-500">Device Serial</span>
                              <span className="font-mono text-xs text-gray-800 font-semibold">
                                {(() => {
                                  const att = selectedEmployee.attendance;
                                  const sn = att?.serial_number || att?.serialNo || att?.device_id || att?.device_serial || null;
                                  if (!sn || sn === '-') return '-';
                                  const matchedDev = biometricDevices.find(d => d.serial && d.serial.toString().trim().toLowerCase() === sn.toString().trim().toLowerCase());
                                  return matchedDev ? `${sn} (${matchedDev.name})` : sn;
                                })()}
                              </span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    <div className="bg-slate-50 rounded-lg p-4 border border-slate-100 space-y-4">
                      {/* Punch Logs Section */}
                      <div>
                        <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Punch Logs (IST)</h4>
                        {selectedEmployee.attendance?.punch_log ? (
                          <div className="bg-white rounded p-3 border border-gray-200 h-[120px] overflow-y-auto">
                            <p className="text-xs font-mono text-gray-700 whitespace-pre-line leading-relaxed">
                              {selectedEmployee.attendance.punch_log}
                            </p>
                          </div>
                        ) : (
                          <div className="bg-white rounded p-3 border border-gray-200 h-[120px] flex items-center justify-center text-gray-400 text-xs">
                            No punch logs recorded
                          </div>
                        )}
                      </div>

                      {/* Manual Punches Section */}
                      <div>
                        <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">Manual Punches (Database)</h4>
                        {(() => {
                          const punchesObj = selectedEmployee.attendance?.manual_punches;
                          // Only display if there are explicitly saved manual punches
                          const isManualRecord = punchesObj?.is_manual === true || punchesObj?.manual_override === true || (punchesObj?.manual && punchesObj.manual.is_manual === true);

                          if (!punchesObj || !isManualRecord) {
                            return (
                              <div className="bg-white rounded p-3 border border-gray-200 flex items-center justify-center text-gray-400 text-xs h-[80px]">
                                No manual punches saved yet
                              </div>
                            );
                          }

                          // Extract actual punches
                          const punches = punchesObj.manual && typeof punchesObj.manual === 'object'
                            ? punchesObj.manual
                            : punchesObj;

                          const parseTimeToMinutes = (tStr) => {
                            if (!tStr) return 0;
                            try {
                              const clean = tStr.trim().toUpperCase();
                              const isPM = clean.endsWith('PM');
                              const isAM = clean.endsWith('AM');
                              let timePart = clean;
                              if (isPM || isAM) timePart = clean.slice(0, -2).trim();
                              const [hStr, mStr] = timePart.split(':');
                              let h = parseInt(hStr, 10) || 0;
                              const m = parseInt(mStr, 10) || 0;
                              if (isPM && h < 12) h += 12;
                              if (isAM && h === 12) h = 0;
                              return h * 60 + m;
                            } catch (e) {
                              return 0;
                            }
                          };

                          const activePunches = Object.entries(punches)
                            .filter(([key, val]) => val && val !== '' && typeof val === 'string' && key !== 'is_manual' && key !== 'manual_override' && key !== 'absent')
                            .sort((a, b) => parseTimeToMinutes(a[1]) - parseTimeToMinutes(b[1]));

                          if (activePunches.length === 0) {
                            return (
                              <div className="bg-white rounded p-3 border border-gray-200 flex items-center justify-center text-gray-400 text-xs h-[80px]">
                                No manual punches saved yet
                              </div>
                            );
                          }

                          return (
                            <div className="bg-white rounded p-3 border border-gray-200 overflow-y-auto max-h-[120px] flex flex-wrap gap-2">
                              {activePunches.map(([key, time], pIdx) => (
                                <span key={key} className="inline-flex items-center px-2 py-1 bg-purple-50 border border-purple-200 text-purple-700 rounded-md text-xs font-mono font-medium">
                                  Punch {pIdx + 1}: {time}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="border-t bg-gray-50">
                {/* Inline save error */}
                {saveError && (
                  <div className="flex items-start gap-2 px-4 pt-3 pb-0">
                    <X size={14} className="text-red-500 mt-0.5 shrink-0" />
                    <p className="text-xs text-red-600 font-medium leading-snug">{saveError}</p>
                  </div>
                )}
                <div className="flex items-center justify-end gap-2 p-4">
                  <button
                    onClick={() => {
                      setIsSlidePanelOpen(false);
                      setSelectedEmployee(null);
                      setSaveError(null);
                    }}
                    disabled={isSaving}
                    className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded transition-colors font-medium disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveFromSlidePanel}
                    disabled={isSaving}
                    className="px-4 py-2 text-sm bg-red-600 hover:bg-red-700 disabled:bg-red-400 text-white rounded font-semibold flex items-center gap-1.5 transition-colors shadow-sm min-w-[80px] justify-center"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        Saving…
                      </>
                    ) : (
                      <>
                        <CheckCircle size={16} />
                        Save
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Raw Punches Section - Compact */}
      {rawLogs.length > 0 && (
        <div className="mt-3">
          <details className="bg-white rounded-md border border-gray-200">
            <summary className="px-2 py-1.5 cursor-pointer hover:bg-gray-50 text-xs font-medium text-gray-700">
              Raw Punch Logs (IST) ({rawLogs.length})
            </summary>
            <div className="overflow-x-auto p-2 border-t">
              <table className="w-full text-xs">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left px-2 py-1 text-[10px] text-gray-600">Date</th>
                    <th className="text-left px-2 py-1 text-[10px] text-gray-600">Day</th>
                    <th className="text-left px-2 py-1 text-[10px] text-gray-600">Time (IST)</th>
                    <th className="text-left px-2 py-1 text-[10px] text-gray-600">Employee</th>
                    <th className="text-left px-2 py-1 text-[10px] text-gray-600">Store</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rawLogs.slice(0, 50).map((log, idx) => (
                    <tr key={idx} className="hover:bg-gray-50">
                      <td className="px-2 py-1 text-[10px] text-gray-700">{log.date}</td>
                      <td className="px-2 py-1 text-[10px] text-gray-500">{log.day}</td>
                      <td className="px-2 py-1 text-[10px] font-mono font-medium text-indigo-600">{log.time}</td>
                      <td className="px-2 py-1 text-[10px] text-gray-900">{log.employeeName}</td>
                      <td className="px-2 py-1 text-[10px] text-gray-600">{log.storeName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}

      {/* Mark Attendance Modal Popup */}
      {isMarkModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setIsMarkModalOpen(false)}>
          <div className="bg-white max-w-md w-full shadow-2xl overflow-hidden border border-slate-100 animate-fade-in text-gray-900 " onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="flex justify-between items-center p-4 border-b bg-gray-50">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                <ClockIcon size={16} className="text-indigo-600" />
                Mark Attendance Manually
              </h3>
              <button
                onClick={() => setIsMarkModalOpen(false)}
                className="p-1 hover:bg-gray-200 text-gray-400 hover:text-gray-600 rounded transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleMarkSubmit} className="p-5 space-y-4">
              {/* Date */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wider">Date</label>
                <input
                  type="text"
                  value={selectedDate}
                  className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg bg-gray-50 font-bold text-slate-600 cursor-not-allowed font-mono"
                  readOnly
                />
              </div>

              {/* Employee Selection */}
              <div className="employee-select-container relative">
                <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wider">Employee <span className="text-red-500">*</span></label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Type to search by name or ID..."
                    value={markEmployeeSearch}
                    onChange={(e) => {
                      setMarkEmployeeSearch(e.target.value);
                      setIsDropdownOpen(true);
                      if (markEmployeeId) {
                        setMarkEmployeeId('');
                      }
                    }}
                    onFocus={() => setIsDropdownOpen(true)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 bg-white text-gray-900 pr-8"
                    required={!markEmployeeId}
                  />
                  {markEmployeeSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setMarkEmployeeSearch('');
                        setMarkEmployeeId('');
                        setIsDropdownOpen(true);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <input
                  type="hidden"
                  value={markEmployeeId}
                  required
                />

                {isDropdownOpen && (
                  <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                    {(() => {
                      const filtered = allEmployees.filter(emp => {
                        const q = markEmployeeSearch.toLowerCase().trim();
                        if (!q) return true;
                        return (
                          emp.employee_id?.toString().toLowerCase().includes(q) ||
                          emp.employee_name?.toString().toLowerCase().includes(q)
                        );
                      });

                      if (filtered.length === 0) {
                        return (
                          <div className="px-3 py-2 text-xs text-gray-500 italic text-center">
                            No matching employees found
                          </div>
                        );
                      }

                      return filtered.map(emp => (
                        <button
                          key={emp.employee_id}
                          type="button"
                          onClick={() => {
                            setMarkEmployeeId(emp.employee_id);
                            setMarkEmployeeSearch(`(${emp.employee_id}) ${emp.employee_name}`);
                            setIsDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs hover:bg-indigo-50 transition-colors flex flex-col ${markEmployeeId === emp.employee_id ? 'bg-indigo-50 font-semibold' : ''
                            }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="text-gray-900 font-medium">{emp.employee_name}</span>
                            <span className={`text-[9px] px-1 rounded font-semibold ${emp.is_matched ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-amber-50 text-amber-600 border border-amber-100'
                              }`}>
                              {emp.is_matched ? 'Matched' : 'Unmatched'}
                            </span>
                          </div>
                          <span className="text-[10px] text-gray-500">ID: {emp.employee_id}</span>
                        </button>
                      ));
                    })()}
                  </div>
                )}
              </div>

              {/* Status Selection */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wider">Status</label>
                <div className="flex gap-4 mt-2">
                  {['Present', 'Late', 'Absent', 'Half Day'].map((st) => (
                    <label key={st} className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="radio"
                        name="markStatus"
                        value={st}
                        checked={markStatus === st}
                        onChange={() => setMarkStatus(st)}
                        className="w-3.5 h-3.5 text-indigo-600 focus:ring-indigo-500 border-gray-300"
                      />
                      <span>{st}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* In & Out Times */}
              {markStatus !== 'Absent' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wider">In Time (IST)</label>
                    <input
                      type="datetime-local"
                      value={markInTime}
                      onChange={(e) => setMarkInTime(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-gray-300 rounded-lg focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 font-mono text-gray-900"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wider">Out Time (IST)</label>
                    <input
                      type="datetime-local"
                      value={markOutTime}
                      onChange={(e) => setMarkOutTime(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs border border-gray-300 rounded-lg focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 font-mono text-gray-900"
                      required
                    />
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100 pt-10">
                <button
                  type="button"
                  onClick={() => setIsMarkModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-gray-300 hover:bg-gray-50 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors shadow-sm"
                >
                  Save Attendance
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Employee Attendance Overview Preview Window Modal */}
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

export default AttendanceDaily;