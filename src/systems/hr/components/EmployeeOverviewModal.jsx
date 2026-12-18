import React, { useState, useEffect } from 'react';
import { X, ChevronLeft, ChevronRight, Loader2, Download } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { isLeavePayable } from '../utils/leavePayable';
import { filterValidPunchesAfter6AM, isValidPunchAfter6AM } from '../utils/punchFilter';

const parseDateTimeHelper = (str, dateStr = '') => {
  if (!str || str === '-') return null;
  if (str.includes('T')) return new Date(str);
  const match = str.match(/(\d+):(\d+)(?::(\d+))?\s*(AM|PM)?/i);
  if (!match) return null;
  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const s = match[3] ? parseInt(match[3], 10) : 0;
  const ampm = match[4];
  if (ampm) {
    if (ampm.toUpperCase() === 'PM' && h < 12) h += 12;
    if (ampm.toUpperCase() === 'AM' && h === 12) h = 0;
  }
  const dateParts = dateStr ? dateStr.split('-').map(Number) : [];
  const year = dateParts[0] || new Date().getFullYear();
  const month = dateParts[1] ? dateParts[1] - 1 : new Date().getMonth();
  const day = dateParts[2] || new Date().getDate();
  return new Date(year, month, day, h, m, s);
};

// Helper to calculate work hours between two 12h/24h strings
const calculateWorkHours = (inTimeStr, outTimeStr, dateStr, lunchStr = '00:00:00') => {
  if (!inTimeStr || !outTimeStr || inTimeStr === '-' || outTimeStr === '-') return '00:00:00';
  try {
    const inDate = parseDateTimeHelper(inTimeStr, dateStr);
    let outDate = parseDateTimeHelper(outTimeStr, dateStr);
    if (!inDate || !outDate) return '00:00:00';
    if (outDate < inDate) outDate = new Date(outDate.getTime() + 24 * 3600 * 1000);

    let diffMs = outDate.getTime() - inDate.getTime();
    if (lunchStr && lunchStr !== '-') {
      const [lh, lm, ls] = lunchStr.split(':').map(Number);
      const lunchMs = ((lh || 0) * 3600 + (lm || 0) * 60 + (ls || 0)) * 1000;
      diffMs = Math.max(0, diffMs - lunchMs);
    }

    const totalSeconds = Math.floor(diffMs / 1000);
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  } catch (e) {
    return '00:00:00';
  }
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

const formatTimeIST = (timeStr) => {
  if (!timeStr || timeStr === '-') return null;
  try {
    if (timeStr.includes('AM') || timeStr.includes('PM') || timeStr.includes('am') || timeStr.includes('pm')) {
      return timeStr;
    }
    let dateObj;
    if (timeStr.includes('T')) {
      dateObj = new Date(timeStr);
    } else {
      const parts = timeStr.split(':');
      dateObj = new Date();
      dateObj.setHours(parseInt(parts[0], 10), parseInt(parts[1], 10), 0);
    }
    return dateObj.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch (e) {
    return timeStr;
  }
};

const HARDWARE_DEVICES = [
  { name: 'MADHURA', serial: 'C26238441B1E342D' },
  { name: 'TLS', serial: 'AMDB25061400335' },
  { name: 'FRIENDS', serial: 'AMDB25061400343' },
  { name: 'BALAJI', serial: 'C262CC13CF202038' },
  { name: 'KUNAL ULWE', serial: 'C2630450C32A2327' },
  { name: 'KUNAL KHARGHAR', serial: 'AMDB25120600859' }
];

const resolvePunchedStore = (att, shopMap = {}) => {
  if (!att) return null;

  // 1. Check explicit punch_location or punched_location
  if (att.punch_location && att.punch_location !== '-' && att.punch_location.toUpperCase() !== 'MUMBAI') {
    return att.punch_location;
  }
  if (att.punched_location && att.punched_location !== '-' && att.punched_location.toUpperCase() !== 'MUMBAI') {
    return att.punched_location;
  }

  // 2. Check biometric device serial number
  const serial = (att.serial_number || att.serialNo || '').toString().trim();
  if (serial && serial !== '-' && serial !== 'ALL') {
    const matchedDevice = HARDWARE_DEVICES.find(d => d.serial.toLowerCase() === serial.toLowerCase());
    if (matchedDevice) return matchedDevice.name;
  }

  // 3. Check explicit store_name, shop_name, or location on punch attendance log
  const fallbackLoc = att.store_name || att.shop_name || att.location;
  if (fallbackLoc && fallbackLoc !== '-' && String(fallbackLoc).trim() !== '' && String(fallbackLoc).toUpperCase() !== 'MUMBAI' && String(fallbackLoc).toUpperCase() !== 'ALL') {
    return String(fallbackLoc).trim();
  }

  // 4. Map store_id foreign key via shop table
  if (att.store_id != null && shopMap[att.store_id]) {
    return shopMap[att.store_id];
  }

  return null;
};

const monthNames = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

export default function EmployeeOverviewModal({
  isOpen,
  onClose,
  employee,
  initialMonth = new Date(),
  initialTab = 'timecard',
  inline = false
}) {
  const [modalMonth, setModalMonth] = useState(initialMonth);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [empScores, setEmpScores] = useState([]);
  const [loading, setLoading] = useState(false);

  const [attendanceLogs, setAttendanceLogs] = useState([]);
  const [rosterLogs, setRosterLogs] = useState([]);
  const [leaveLogs, setLeaveLogs] = useState([]);
  const [holidayLogs, setHolidayLogs] = useState([]);
  const [learningSubmission, setLearningSubmission] = useState(null);
  const [learningLoading, setLearningLoading] = useState(false);
  const [payrollRecords, setPayrollRecords] = useState([]);
  const [payrollLoading, setPayrollLoading] = useState(false);

  const [employeeProfile, setEmployeeProfile] = useState(null);
  const [expandedTimecardDay, setExpandedTimecardDay] = useState(null);
  const [shopMap, setShopMap] = useState({});

  useEffect(() => {
    supabase
      .from('shop')
      .select('id, shop_name, full_name')
      .then(({ data }) => {
        if (data) {
          const map = {};
          data.forEach((s) => {
            if (s.id != null) {
              map[s.id] = s.shop_name || s.full_name || '';
            }
          });
          setShopMap(map);
        }
      });
  }, []);

  useEffect(() => {
    if (isOpen) {
      setModalMonth(initialMonth || new Date());
      setActiveTab(initialTab || 'timecard');
    }
  }, [isOpen, initialMonth, initialTab]);

  useEffect(() => {
    const isUUID = (str) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(str || '').trim());

    const fetchEmployeeDetails = async () => {
      if (!employee) return;
      const empIdStr = String(employee.employee_id || employee.id || employee.code || '').trim();
      const rawDbId = employee.db_id ? String(employee.db_id).trim() : '';
      const empNameStr = String(employee.name || employee.user_name || employee.name_as_per_aadhar || '').trim();

      try {
        let query = supabase.from('hr_management_employees').select('*');
        const orConditions = [];
        if (empIdStr) {
          orConditions.push(`employee_id.eq.${empIdStr}`);
          const stripped = empIdStr.replace(/^0+/, '');
          if (stripped && stripped !== empIdStr) {
            orConditions.push(`employee_id.eq.${stripped}`);
          }
          if (isUUID(empIdStr)) {
            orConditions.push(`id.eq.${empIdStr}`);
          }
        }
        if (rawDbId) {
          if (isUUID(rawDbId)) {
            orConditions.push(`id.eq.${rawDbId}`);
          }
          orConditions.push(`employee_id.eq.${rawDbId}`);
        }
        // ONLY if NO ID was provided at all, search by exact name.
        // Never put name in the same OR with employee_id, as that hijacks unmatched employees.
        if (orConditions.length === 0 && empNameStr) {
          orConditions.push(`name_as_per_aadhar.eq.${empNameStr}`);
          orConditions.push(`user_name.eq.${empNameStr}`);
        }

        if (orConditions.length > 0) {
          query = query.or(orConditions.join(','));
        } else {
          setEmployeeProfile(employee);
          return;
        }
        const { data, error } = await query.limit(1);
        if (error) {
          console.warn('Error fetching employee details:', error);
        }
        if (data && data.length > 0) {
          const empRec = data[0];
          const details = empRec.HR_SYSTEM_employee_data || empRec.details || {};
          const photo = empRec.candidate_photo || empRec.candidatePhoto || empRec.photo_url || empRec.photo || empRec.avatar_url || empRec.avatar || empRec.profile_photo || empRec.image_url || empRec.image || details.candidate_photo || details.candidatePhoto || details.photo_url || details.photo || employee.candidate_photo || employee.candidatePhoto || employee.photo_url;
          setEmployeeProfile({
            ...(empRec || {}),
            ...(details || {}),
            ...employee,
            candidate_photo: photo,
            photo_url: photo
          });
        } else {
          // Fallback: check master setting users account ('users' table)
          try {
            let userQuery = supabase.from('users').select('*');
            const userOr = [];
            if (empIdStr) {
              userOr.push(`employee_id.eq.${empIdStr}`);
              const stripped = empIdStr.replace(/^0+/, '');
              if (stripped && stripped !== empIdStr) userOr.push(`employee_id.eq.${stripped}`);
            }
            if (rawDbId) {
              userOr.push(`employee_id.eq.${rawDbId}`);
            }
            if (userOr.length > 0) {
              const { data: uData } = await userQuery.or(userOr.join(',')).limit(1);
              if (uData && uData.length > 0) {
                const u = uData[0];
                const hrDetails = u.HR_SYSTEM_employee_details || {};
                const photo = u.profile_image || hrDetails.candidate_photo || employee.candidate_photo;
                setEmployeeProfile({
                  ...employee,
                  ...hrDetails,
                  ...u,
                  id: u.employee_id || u.id || employee.id,
                  employee_id: u.employee_id || u.id || employee.employee_id,
                  name: u.user_name || employee.name,
                  user_name: u.user_name || employee.name,
                  name_as_per_aadhar: u.user_name || employee.name,
                  joining_place: u.shop_name || employee.store_name,
                  shop_name: u.shop_name || employee.store_name,
                  designation: u.role || u.Designation || 'User',
                  candidate_photo: photo,
                  photo_url: photo
                });
                return;
              }
            }
          } catch (ue) {
            console.warn('Error querying master setting users account:', ue);
          }
          setEmployeeProfile(employee);
        }
      } catch (e) {
        setEmployeeProfile(employee);
      }
    };

    if (isOpen && employee) {
      fetchEmployeeDetails();
    }
  }, [isOpen, employee?.employee_id, employee?.id]);

  const lastFetchedAttKeyRef = React.useRef('');

  useEffect(() => {
    if (isOpen && employee) {
      const empKey = String(employee?.employee_id || employee?.id || '');
      const monthKey = `${modalMonth.getFullYear()}-${modalMonth.getMonth()}`;
      const fullKey = `${empKey}|${monthKey}`;
      if (lastFetchedAttKeyRef.current !== fullKey) {
        lastFetchedAttKeyRef.current = fullKey;
        fetchAttendanceData();
      }
    } else if (!isOpen) {
      lastFetchedAttKeyRef.current = '';
    }
  }, [isOpen, employee?.employee_id, employee?.id, modalMonth]);

  useEffect(() => {
    if (isOpen && employee && activeTab === 'learning') {
      fetchLearningData();
    }
    if (isOpen && employee && activeTab === 'payslip') {
      fetchPayrollData();
    }
  }, [isOpen, employee?.employee_id, employee?.id, activeTab]);

  const fetchAttendanceData = async () => {
    if (!employee) return;
    setLoading(true);
    try {
      const candidateIds = [
        employee.employee_id,
        employee.id,
        employee.code,
        employee.db_id,
        employeeProfile?.employee_id,
        employeeProfile?.id,
        employeeProfile?.code
      ].filter(Boolean).map(v => String(v).trim());

      const uniqueIds = Array.from(new Set(candidateIds));
      const empNameStr = String(employeeProfile?.user_name || employeeProfile?.name_as_per_aadhar || employee.name || employee.user_name || '').trim();

      const year = modalMonth.getFullYear();
      const monthNum = modalMonth.getMonth() + 1;
      const startDate = `${year}-${String(monthNum).padStart(2, '0')}-01`;
      const lastDay = new Date(year, monthNum, 0).getDate();
      const endDate = `${year}-${String(monthNum).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

      // 1. Fetch attendance & holidays
      let logsQuery = supabase
        .from('hr_attendance')
        .select('*')
        .gte('attendance_date', startDate)
        .lte('attendance_date', endDate)
        .limit(5000);

      const orClauses = [];
      uniqueIds.forEach(id => {
        orClauses.push(`employee_id.eq.${id}`);
        const stripped = id.replace(/^0+/, '');
        if (stripped && stripped !== id) {
          orClauses.push(`employee_id.eq.${stripped}`);
        }
      });
      // CRITICAL: Only search by employee_name if uniqueIds is EMPTY!
      // If employee has a specific ID (e.g. 112), querying by name with OR causes logs from other employees
      // with the same name (e.g. Jitendra Yadav 3053 at Kunal Ulwe) to be fetched and shown under 112!
      if (uniqueIds.length === 0 && empNameStr) {
        orClauses.push(`employee_name.eq.${empNameStr}`);
      }

      if (orClauses.length > 0) {
        logsQuery = logsQuery.or(orClauses.join(','));
      }

      // Fetch everything in parallel and commit all state together, so the totals
      // (e.g. Payable Days) never render from partial data
      const [{ data: logsData }, { data: dbHolidays }, { data: rosterData }, { data: leaveData }] = await Promise.all([
        logsQuery,
        supabase
          .from('holidays')
          .select('*')
          .gte('holiday_date', startDate)
          .lte('holiday_date', endDate),
        supabase
          .from('hr_management_shift_roster')
          .select('*')
          .gte('date', startDate)
          .lte('date', endDate),
        supabase
          .from('hr_management_leaves')
          .select('*')
          .lte('from_date', endDate)
          .gte('to_date', startDate)
      ]);

      const combinedLogs = (logsData || []).map(l => ({ ...l, date: l.date || l.attendance_date }));

      const filteredAtt = combinedLogs.filter(a => {
        const idCol = String(a.employee_id || a.emp_id || '').trim().toLowerCase();
        const idColClean = idCol.replace(/^0+/, '');
        const nameCol = String(a.employee_name || a.name || a.emp_name || '').trim().toLowerCase();
        const eName = empNameStr.toLowerCase();

        if (uniqueIds.length > 0) {
          return uniqueIds.some(candId => {
            const cLower = candId.toLowerCase();
            const cClean = cLower.replace(/^0+/, '');
            return idCol === cLower || (idColClean && cClean && idColClean === cClean);
          });
        }

        return Boolean(eName && nameCol && nameCol === eName);
      });

      let nextRosterLogs = [];
      if (rosterData) {
        nextRosterLogs = rosterData.filter(r => {
          const idCol = String(r.employee_id || r.emp_id || '').trim().toLowerCase();
          const idColClean = idCol.replace(/^0+/, '');
          const nameCol = String(r.employee_name || r.name || '').trim().toLowerCase();
          const eName = empNameStr.toLowerCase();

          if (uniqueIds.length > 0) {
            return uniqueIds.some(candId => {
              const cLower = candId.toLowerCase();
              const cClean = cLower.replace(/^0+/, '');
              return idCol === cLower || (idColClean && cClean && idColClean === cClean);
            });
          }

          return Boolean(eName && nameCol && nameCol === eName);
        });
      }

      const nextLeaveLogs = (leaveData || []).filter(l => {
        if (String(l.status || '').trim().toLowerCase() !== 'approved') return false;
        const lid = String(l.employee_id || '').trim().toLowerCase();
        const lidClean = lid.replace(/^0+/, '');
        return uniqueIds.some(candId => {
          const c = candId.toLowerCase();
          return lid === c || (lidClean && lidClean === c.replace(/^0+/, ''));
        });
      });

      setAttendanceLogs(filteredAtt);
      setHolidayLogs(dbHolidays || []);
      setRosterLogs(nextRosterLogs);
      setLeaveLogs(nextLeaveLogs);
    } catch (err) {
      console.error('Error fetching attendance in Overview modal:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchLearningData = async () => {
    if (!employee) return;
    setLearningLoading(true);
    try {
      const candidateIds = [
        employee.employee_id,
        employee.id,
        employee.code,
        employeeProfile?.employee_id,
        employeeProfile?.id
      ].filter(Boolean).map(v => String(v).trim());

      const empNameStr = String(employeeProfile?.user_name || employeeProfile?.name_as_per_aadhar || employee.name || employee.user_name || '').trim().toLowerCase();

      // Query both potential Supabase table names for learning submissions
      const [{ data: data1 }, { data: data2 }] = await Promise.all([
        supabase.from('hr_learning_submissions').select('*').order('created_at', { ascending: false }),
        supabase.from('hr_employee_learning_submissions').select('*').order('submission_date', { ascending: false })
      ]);

      const allSubmissions = [
        ...(data1 || []).map(s => {
          let tasksArr = [];
          if (typeof s.tasks_data === 'string') {
            try { tasksArr = JSON.parse(s.tasks_data); } catch (e) { tasksArr = []; }
          } else if (Array.isArray(s.tasks_data)) {
            tasksArr = s.tasks_data;
          } else if (Array.isArray(s.tasks)) {
            tasksArr = s.tasks;
          }
          return {
            ...s,
            employee_name: s.employee_name || s.employee,
            tasks: tasksArr
          };
        }),
        ...(data2 || []).map(s => {
          let tasksArr = [];
          if (typeof s.tasks === 'string') {
            try { tasksArr = JSON.parse(s.tasks); } catch (e) { tasksArr = []; }
          } else if (Array.isArray(s.tasks)) {
            tasksArr = s.tasks;
          }
          return {
            ...s,
            tasks: tasksArr
          };
        })
      ];

      if (allSubmissions.length > 0) {
        const found = allSubmissions.find(s => {
          const sId = String(s.employee_id || s.employee_code || '').trim().toLowerCase();
          const normSId = sId.replace(/^0+/, '');
          const sName = String(s.employee_name || s.employee || '').trim().toLowerCase();

          if (candidateIds.length > 0) {
            return candidateIds.some(candId => {
              const normCandId = candId.replace(/^0+/, '');
              return candId === sId || (normCandId && normSId && normCandId === normSId);
            });
          }

          return Boolean(empNameStr && sName && empNameStr === sName);
        });

        setLearningSubmission(found || null);
      } else {
        setLearningSubmission(null);
      }
    } catch (err) {
      console.error('Error fetching learning report in modal:', err);
    } finally {
      setLearningLoading(false);
    }
  };

  const fetchPayrollData = async () => {
    if (!employee) return;
    setPayrollLoading(true);
    try {
      const candidateIds = [
        employee.employee_id,
        employee.id,
        employee.code,
        employeeProfile?.employee_id,
        employeeProfile?.id
      ].filter(Boolean).map(v => String(v).trim().toLowerCase());

      const empNameStr = String(employeeProfile?.user_name || employeeProfile?.name_as_per_aadhar || employee.name || employee.user_name || '').trim().toLowerCase();

      const { data } = await supabase
        .from('hr_management_payroll')
        .select('*')
        .order('id', { ascending: false });

      if (data) {
        const filtered = data.filter(r => {
          const idCol = String(r.employee_id || r.employee_code || '').trim().toLowerCase();
          const idColClean = idCol.replace(/^0+/, '');
          const nameCol = String(r.employee_name || r.name || '').trim().toLowerCase();

          if (candidateIds.length > 0) {
            return candidateIds.some(candId => {
              const cClean = candId.replace(/^0+/, '');
              return idCol === candId || (idColClean && cClean && idColClean === cClean);
            });
          }

          return Boolean(empNameStr && nameCol && nameCol === empNameStr);
        });
        setPayrollRecords(filtered);
      } else {
        setPayrollRecords([]);
      }
    } catch (err) {
      console.error('Error fetching payroll records:', err);
    } finally {
      setPayrollLoading(false);
    }
  };

  if (!isOpen || !employee) return null;

  const activeEmp = employeeProfile || employee;
  const empName = activeEmp?.user_name || activeEmp?.name_as_per_aadhar || activeEmp?.name || activeEmp?.candidate_name || 'Employee';
  const empId = activeEmp?.employee_id || activeEmp?.id || activeEmp?.code || 'N/A';
  const avatar = activeEmp?.candidate_photo || activeEmp?.candidatePhoto || activeEmp?.photo_url || activeEmp?.photo || activeEmp?.avatar_url || activeEmp?.avatar || activeEmp?.profile_photo || activeEmp?.image_url || activeEmp?.image || activeEmp?.HR_SYSTEM_employee_data?.candidate_photo || activeEmp?.HR_SYSTEM_employee_data?.candidatePhoto || activeEmp?.details?.candidate_photo || activeEmp?.details?.photo_url;
  const empDesignation = activeEmp?.designation || activeEmp?.Designation || 'Staff';
  const empStore = activeEmp?.joining_place || activeEmp?.shop_name || activeEmp?.store_name || 'MUMBAI';
  const rawDoj = activeEmp?.date_of_joining || activeEmp?.doj || activeEmp?.joining_date;
  const empDojStr = parseDojToYYYYMMDD(rawDoj);

  // Export the Timecard tab (stat cards + day table) as a PDF
  async function handleExportTimecardPdf() {
    const { jsPDF } = await import('jspdf');
    const autoTable = (await import('jspdf-autotable')).default;

    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const margin = 28;
    const monthLabel = `${monthNames[modalMonth.getMonth()]} ${modalMonth.getFullYear()}`;

    // Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(30, 27, 75);
    doc.text(String(empName), margin, 34);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`ID: ${empId}  |  ${empDesignation}  |  ${empStore}`, margin, 48);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 27, 75);
    doc.text(`Timecard - ${monthLabel}`, pageW - margin, 34, { align: 'right' });

    // Stat cards (8 across)
    const stats = [
      ['Working Days', workingDaysCount, [241, 245, 249], [51, 65, 85]],
      ['Payable Days', totalPayableDays, [207, 250, 254], [14, 116, 144]],
      ['Present', totalPresent, [209, 250, 229], [4, 120, 87]],
      ['Half Day', totalHalfDay, [254, 249, 195], [161, 98, 7]],
      ['Absent', totalAbsent, [254, 226, 226], [185, 28, 28]],
      ['Late Days', totalLate, [254, 243, 199], [180, 83, 9]],
      ['Total Work Hours', totalWorkFormatted, [224, 231, 255], [67, 56, 202]],
      ['Avg Daily Hours', `${avgWorkHrsDec}h`, [243, 232, 255], [126, 34, 206]],
    ];
    const gap = 6;
    const cardW = (pageW - margin * 2 - gap * (stats.length - 1)) / stats.length;
    const cardY = 60;
    const cardH = 38;
    stats.forEach(([label, value, bg, fg], i) => {
      const x = margin + i * (cardW + gap);
      doc.setFillColor(...bg);
      doc.roundedRect(x, cardY, cardW, cardH, 5, 5, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...fg);
      doc.text(label.toUpperCase(), x + cardW / 2, cardY + 14, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text(String(value), x + cardW / 2, cardY + 30, { align: 'center' });
    });

    // Table rows (mirrors the on-screen Timecard table, emoji stripped for PDF fonts)
    const statusCode = (row) => {
      const s = row.status;
      if (row.isBeforeJoining) return 'Not Joined';
      if (s === 'HOLIDAY' || s === 'Holiday') return 'HOLIDAY';
      if (s === 'Present') return 'P';
      if (s === 'Late') return 'L';
      if (['Half Day', 'HD', 'H'].includes(s)) return 'HD';
      if (s === 'Weekly Off' || s === 'WO') return 'WO';
      if (s === 'Day Off' || s === 'DO') return 'DO';
      if (s === 'On Leave' || s === 'Leave') return row.leaveUnpaid ? 'LP' : 'Leave';
      return 'A';
    };
    const statusColors = {
      P: [4, 120, 87], L: [180, 83, 9], HD: [161, 98, 7], WO: [67, 56, 202], DO: [75, 85, 99],
      Leave: [3, 105, 161], LP: [185, 28, 28], A: [185, 28, 28], HOLIDAY: [126, 34, 206], 'Not Joined': [148, 163, 184],
    };

    const body = dayRows.map((row) => {
      const date = `${String(row.dayNum).padStart(2, '0')} ${monthNames[pMonthIdx].substring(0, 3)}`;
      if (row.isBeforeJoining) {
        return [date, row.dayName, { content: 'Employee not yet joined', colSpan: 7, styles: { halign: 'center', textColor: [148, 163, 184] } }, '-', 'Not Joined'];
      }
      const hasPunch = row.hasValidWorkingPunch;
      const isHoliday = row.status === 'HOLIDAY' || row.status === 'Holiday';
      const isWO = row.status === 'Weekly Off' || row.status === 'WO';
      const isDO = row.status === 'Day Off' || row.status === 'DO';
      let inOutLunch;
      if (isHoliday && !hasPunch) inOutLunch = [{ content: row.holidayName || 'Holiday', colSpan: 3, styles: { halign: 'center', fontStyle: 'bold' } }];
      else if (isWO && !hasPunch) inOutLunch = [{ content: 'Weekly Off', colSpan: 3, styles: { halign: 'center', fontStyle: 'bold' } }];
      else if (isDO && !hasPunch) inOutLunch = [{ content: 'Day Off', colSpan: 3, styles: { halign: 'center', fontStyle: 'bold' } }];
      else inOutLunch = [row.inTimeFormatted || '-', row.outTimeFormatted || '-', row.lunchStr || '-'];
      return [
        date,
        row.dayName,
        row.hasRoster ? row.shiftName : 'Roster Not Available',
        resolvePunchedStore(row.attendance, shopMap) || '-',
        `${row.scheduledStartStr} - ${row.scheduledEndStr}`,
        ...inOutLunch,
        row.workHrsStr,
        row.lateMins > 0 ? `${row.lateMins}m` : '-',
        statusCode(row),
      ];
    });

    autoTable(doc, {
      startY: cardY + cardH + 14,
      head: [['Date', 'Day', 'Roster / Shift', 'Punched Location', 'Scheduled', 'In Time', 'Out Time', 'Lunch', 'Work Hours', 'Late', 'Status']],
      body,
      theme: 'grid',
      margin: { left: margin, right: margin, bottom: 30 },
      styles: { fontSize: 7.5, cellPadding: 3, lineColor: [226, 232, 240], lineWidth: 0.4, textColor: [30, 41, 59], valign: 'middle' },
      headStyles: { fillColor: [30, 27, 75], textColor: 255, fontSize: 7.5, halign: 'center' },
      columnStyles: {
        0: { fontStyle: 'bold' }, 2: { halign: 'left' }, 3: { halign: 'left' },
        4: { halign: 'center' }, 5: { halign: 'center' }, 6: { halign: 'center' }, 7: { halign: 'center' },
        8: { halign: 'center', fontStyle: 'bold' }, 9: { halign: 'center' }, 10: { halign: 'center', fontStyle: 'bold' },
      },
      didParseCell: (data) => {
        if (data.section !== 'body') return;
        if (data.column.index === 10) {
          const c = statusColors[data.cell.raw];
          if (c) data.cell.styles.textColor = c;
        }
      },
      didDrawPage: () => {
        const h = doc.internal.pageSize.getHeight();
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(148, 163, 184);
        doc.text(`Generated on ${new Date().toLocaleString()}`, margin, h - 14);
        doc.text(`Page ${doc.internal.getCurrentPageInfo().pageNumber}`, pageW - margin, h - 14, { align: 'right' });
      },
    });

    const safeName = String(empName).replace(/[^\w\-]+/g, '_');
    doc.save(`${safeName}_${monthNames[modalMonth.getMonth()]}-${modalMonth.getFullYear()}.pdf`);
  }

  // Build month day rows
  const pYear = modalMonth.getFullYear();
  const pMonthIdx = modalMonth.getMonth();
  const daysInPMonth = new Date(pYear, pMonthIdx + 1, 0).getDate();

  const todayObj = new Date();
  const isCurrentMonth = pYear === todayObj.getFullYear() && pMonthIdx === todayObj.getMonth();
  const maxDay = isCurrentMonth ? Math.min(todayObj.getDate(), daysInPMonth) : daysInPMonth;

  const dayRows = [];
  let totalPresent = 0;
  let totalAbsent = 0;
  let totalHalfDay = 0;
  let totalLate = 0;
  let totalWeeklyOff = 0;
  let totalDayOff = 0;
  let totalHoliday = 0;
  let totalUnpunchedHoliday = 0;
  let totalPayableLeave = 0;
  let totalLateMins = 0;
  let totalWorkMs = 0;
  let workingDaysCount = 0;

  for (let d = 1; d <= maxDay; d++) {
    const dateStr = `${pYear}-${String(pMonthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dateObj = new Date(pYear, pMonthIdx, d);
    const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dateObj.getDay()];

    const isBeforeJoining = Boolean(empDojStr && dateStr < empDojStr);

    const hEntry = holidayLogs.find(h => (h.holiday_date || '').trim() === dateStr);
    const isHoliday = !!hEntry;
    const holidayName = hEntry ? hEntry.holiday_name : null;

    const rEntry = rosterLogs.find(r => r.date === dateStr);
    const fallbackRoster = rosterLogs.find(r => r.start_time);
    const hasRoster = !!(rEntry && rEntry.shift_type);
    const shiftName = isHoliday ? (holidayName || 'Holiday') : hasRoster ? rEntry.shift_type : 'Roster Not Available';
    const rawSchedStart = (rEntry && rEntry.start_time) || (fallbackRoster && fallbackRoster.start_time) || '10:00';
    const scheduledStartStr = String(rawSchedStart).substring(0, 5);
    const scheduledEndStr = hasRoster && rEntry.end_time ? rEntry.end_time.substring(0, 5) : '19:30';

    const att = attendanceLogs.find(a => {
      const dVal = (a.date || a.attendance_date || '').toString().trim();
      const dKey = dVal.includes('T') ? dVal.split('T')[0] : dVal.substring(0, 10);
      return dKey === dateStr;
    }) || {};

    let inTime = att.in_time || att.check_in || att.clock_in || att.in_time_ist;
    let outTime = att.out_time || att.check_out || att.clock_out || att.out_time_ist;
    if (inTime && !isValidPunchAfter6AM(inTime)) inTime = null;
    if (outTime && !isValidPunchAfter6AM(outTime)) outTime = null;

    // If punch_log has actual logs, use exact first and last valid punch (>= 6:00 AM IST)
    if (att.punch_log && att.punch_log !== '-') {
      const rawList = filterValidPunchesAfter6AM(
        att.punch_log
          .split(/\s*\|\s*/)
          .filter(Boolean)
          .map(p => p.trim())
      );
      if (rawList.length > 0) {
        inTime = rawList[0];
        outTime = rawList.length > 1 ? rawList[rawList.length - 1] : null;
      } else {
        inTime = null;
        outTime = null;
      }
    } else if (att.manual_punches && (att.manual_punches.is_manual || att.manual_punches.manual_override)) {
      const mPunches = att.manual_punches.manual || att.manual_punches;
      const mList = Object.entries(mPunches)
        .filter(([k, v]) => v && typeof v === 'string' && k !== 'is_manual' && k !== 'manual_override' && k !== 'absent')
        .map(([k, v]) => v.trim());
      if (mList.length > 0) {
        inTime = mList[0];
        if (mList.length > 1) {
          outTime = mList[mList.length - 1];
        }
      }
    }

    const rShiftLower = String(rEntry?.shift_type || '').toLowerCase();
    const isRosterWeeklyOff = hasRoster && (
      rShiftLower.includes('weekly off') || 
      rShiftLower === 'wo' ||
      rShiftLower === 'weeklyoff'
    );
    const isRosterDayOff = hasRoster && (
      rShiftLower.includes('day off') || 
      rShiftLower === 'do' ||
      rShiftLower === 'dayoff'
    );
    const isRosterHoliday = hasRoster && (
      rShiftLower.includes('holiday')
    );
    const isRosterHalfDay = hasRoster && (
      rShiftLower.includes('half day') ||
      rShiftLower.includes('half-day') ||
      rShiftLower.includes('halfday') ||
      rShiftLower === 'hd' ||
      rShiftLower === 'h'
    );

    // Compute lunch break duration dynamically from raw punch_log or manual_punches if not stored
    let computedLunchStr = att.standard_lunch || att.lunch_time || att.lunch_duration || att.lunch_hours || att.lunch || '-';
    let rawPunchList = [];
    if (att.punch_log && att.punch_log !== '-') {
      rawPunchList = filterValidPunchesAfter6AM(
        att.punch_log.split(/\s*\|\s*/).filter(Boolean).map(p => p.trim())
      );
    } else if (att.manual_punches && (att.manual_punches.is_manual || att.manual_punches.manual_override)) {
      const mPunches = att.manual_punches.manual || att.manual_punches;
      rawPunchList = filterValidPunchesAfter6AM(
        Object.entries(mPunches)
          .filter(([k, v]) => v && typeof v === 'string' && k !== 'is_manual' && k !== 'manual_override' && k !== 'absent')
          .map(([k, v]) => v.trim())
      );
    }

    if (!computedLunchStr || computedLunchStr === '-' || computedLunchStr === '00:00:00') {
      if (rawPunchList.length >= 3) {
        let actualLunchMs = 0;
        for (let i = 1; i < rawPunchList.length - 1; i += 2) {
          const pOut = parseDateTimeHelper(rawPunchList[i], dateStr);
          const pIn = parseDateTimeHelper(rawPunchList[i + 1], dateStr);
          if (pOut && pIn && pIn > pOut) {
            actualLunchMs += (pIn.getTime() - pOut.getTime());
          }
        }
        if (actualLunchMs > 0) {
          const totalSecs = Math.floor(actualLunchMs / 1000);
          const hrs = Math.floor(totalSecs / 3600);
          const mins = Math.floor((totalSecs % 3600) / 60);
          const secs = totalSecs % 60;
          computedLunchStr = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }
      }
    }

    const lunchStr = (computedLunchStr && computedLunchStr !== '00:00:00') ? computedLunchStr : '-';

    let workHrsStr = att.working_hour && att.working_hour !== '-' ? att.working_hour : '00:00:00';
    if (inTime && outTime && inTime !== '-' && outTime !== '-') {
      workHrsStr = calculateWorkHours(inTime, outTime, dateStr, lunchStr);
    }

    const [wh, wm, ws] = (workHrsStr || '00:00:00').split(':').map(Number);
    const dayWorkMs = ((wh || 0) * 3600 + (wm || 0) * 60 + (ws || 0)) * 1000;

    // Check if punch is invalid: e.g. single punch around midnight (00:xx) with no work hours and no other logs
    const isSingleMidnightPunch = (rawPunchList.length <= 1 && !outTime && inTime && (inTime.includes('12:') || inTime.includes('00:')) && dayWorkMs === 0);
    const hasValidWorkingPunch = Boolean(
      (inTime && outTime && inTime !== '-' && outTime !== '-' && dayWorkMs > 0) ||
      (rawPunchList.length >= 2 && dayWorkMs > 0) ||
      (att.status && att.status !== 'Absent' && att.status !== 'absent' && !isSingleMidnightPunch && (dayWorkMs > 0 || (inTime && !isSingleMidnightPunch)))
    );

    let status = att.status;
    const parseTimeToMins = (tStr) => {
      if (!tStr || tStr === '-') return null;
      const s = String(tStr).trim();
      const ampm = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)/i);
      if (ampm) {
        let h = parseInt(ampm[1], 10);
        const m = parseInt(ampm[2], 10);
        const mer = ampm[3].toUpperCase();
        if (mer === 'PM' && h < 12) h += 12;
        if (mer === 'AM' && h === 12) h = 0;
        return h * 60 + m;
      }
      const hm = s.match(/(\d{1,2}):(\d{2})/);
      return hm ? parseInt(hm[1], 10) * 60 + parseInt(hm[2], 10) : null;
    };
    const inMins = (inTime && !isSingleMidnightPunch) ? parseTimeToMins(inTime) : null;
    const schedMins = parseTimeToMins(scheduledStartStr);
    const lateMinsVal = (inMins !== null && schedMins !== null) ? Math.max(0, inMins - schedMins) : 0;
    const isLate = Boolean(lateMinsVal > 0);

    const statusLower = String(status || '').toLowerCase().trim();
    const isExplicitWeeklyOff = statusLower === 'weekly off' || statusLower === 'wo' || statusLower === 'weeklyoff' || isRosterWeeklyOff;
    const isExplicitDayOff = statusLower === 'day off' || statusLower === 'do' || statusLower === 'dayoff' || isRosterDayOff;
    const matchedLeave = leaveLogs.find(l => l.from_date <= dateStr && l.to_date >= dateStr) || null;
    // Leave only counts when an approved leave covers the day; a stale stored "On Leave" status is ignored
    const isExplicitOnLeave = !!matchedLeave;
    const isExplicitHalfDay = (
      statusLower === 'half day' || 
      statusLower === 'hd' || 
      statusLower === 'h' || 
      statusLower === 'half-day' || 
      statusLower === 'half_day' || 
      statusLower.includes('half') ||
      isRosterHalfDay ||
      Boolean(att.half_day)
    );
    const isExplicitHoliday = isHoliday || isRosterHoliday || statusLower === 'holiday';

    if (isBeforeJoining) {
      status = '—'; // Employee not joined yet
    } else {
      workingDaysCount++;
      if (isExplicitHoliday) {
        totalHoliday++;
        if (hasValidWorkingPunch && !isSingleMidnightPunch) {
          status = isExplicitHalfDay ? 'Half Day' : (isLate ? 'Late' : 'Present');
        } else {
          status = 'HOLIDAY';
          totalUnpunchedHoliday++;
        }
      } else if (isExplicitHalfDay) {
        status = 'Half Day';
      } else if (hasValidWorkingPunch && !isSingleMidnightPunch) {
        status = isLate ? 'Late' : (status || 'Present');
      } else if (isExplicitWeeklyOff) {
        status = 'Weekly Off';
      } else if (isExplicitDayOff) {
        status = 'Day Off';
      } else if (isExplicitOnLeave) {
        status = 'On Leave';
      } else {
        status = 'Absent';
      }

      const lateMins = isBeforeJoining ? 0 : lateMinsVal;

      if (status === 'Half Day' || status === 'HD' || status === 'H') {
        totalHalfDay++;
      } else if (status === 'Present' || status === 'Late') {
        totalPresent++;
        if (lateMins > 0 || status === 'Late') {
          totalLate++;
          totalLateMins += lateMins;
        }
      } else if (status === 'Weekly Off' || status === 'WO') {
        totalWeeklyOff++;
      } else if (status === 'Day Off' || status === 'DO') {
        totalDayOff++;
      } else if (status === 'Absent') {
        totalAbsent++;
      } else if (status === 'On Leave' && matchedLeave && isLeavePayable(matchedLeave)) {
        totalPayableLeave++;
      }

      totalWorkMs += dayWorkMs;
    }

    const lateMins = isBeforeJoining ? 0 : lateMinsVal;

    // Build timeline shift segments dynamically
    let shiftSegments = [];
    if (!isBeforeJoining) {
      if (rawPunchList.length >= 4) {
        // 4 punches: in1 -> out1 (morning), out1 -> in2 (lunch), in2 -> out2 (evening)
        const pIn1 = rawPunchList[0];
        const pOut1 = rawPunchList[1];
        const pIn2 = rawPunchList[2];
        const pOut2 = rawPunchList[3];
        const mHrs = calculateWorkHours(pIn1, pOut1, dateStr, '00:00:00');
        const eHrs = calculateWorkHours(pIn2, pOut2, dateStr, '00:00:00');
        shiftSegments = [
          { label: 'Morning Shift', time: `${formatTimeIST(pIn1)} – ${formatTimeIST(pOut1)}`, duration: mHrs, type: 'morning' },
          { label: 'Lunch Break', time: `${formatTimeIST(pOut1)} – ${formatTimeIST(pIn2)}`, duration: lunchStr, type: 'lunch' },
          { label: 'Evening Shift', time: `${formatTimeIST(pIn2)} – ${formatTimeIST(pOut2)}`, duration: eHrs, type: 'evening' }
        ];
      } else if (rawPunchList.length === 2 || (inTime && outTime && inTime !== '-' && outTime !== '-')) {
        const pIn = rawPunchList[0] || inTime;
        const pOut = rawPunchList[rawPunchList.length - 1] || outTime;
        if (lunchStr && lunchStr !== '-') {
          // Split with lunch
          shiftSegments = [
            { label: 'Work Shift (In)', time: `${formatTimeIST(pIn)}`, duration: '', type: 'morning' },
            { label: 'Lunch', time: lunchStr, duration: lunchStr, type: 'lunch' },
            { label: 'Work Shift (Out)', time: `${formatTimeIST(pOut)}`, duration: workHrsStr, type: 'evening' }
          ];
        } else {
          shiftSegments = [
            { label: 'Full Shift', time: `${formatTimeIST(pIn)} – ${formatTimeIST(pOut)}`, duration: workHrsStr, type: 'full' }
          ];
        }
      } else if (inTime && inTime !== '-' && !isSingleMidnightPunch) {
        shiftSegments = [
          { label: 'Punch In', time: `${formatTimeIST(inTime)}`, duration: 'Pending Out', type: 'pending' }
        ];
      }
    }

    dayRows.push({
      dayNum: d,
      dateStr,
      dayName,
      shiftName: isBeforeJoining ? '—' : shiftName,
      hasRoster,
      scheduledStartStr,
      scheduledEndStr,
      inTimeFormatted: isBeforeJoining ? '-' : formatTimeIST(inTime),
      outTimeFormatted: isBeforeJoining ? '-' : formatTimeIST(outTime),
      lunchStr: isBeforeJoining ? '-' : lunchStr,
      workHrsStr: isBeforeJoining ? '00:00:00' : workHrsStr,
      lateMins: isBeforeJoining ? 0 : Number(att?.late_minute ?? lateMins),
      status,
      isBeforeJoining,
      holidayName: holidayName || (isRosterHoliday ? rEntry?.shift_type : null) || 'Company Holiday',
      isHoliday: isBeforeJoining ? false : isExplicitHoliday,
      isWeeklyOff: isBeforeJoining ? false : isExplicitWeeklyOff,
      isDayOff: isBeforeJoining ? false : isExplicitDayOff,
      leaveUnpaid: !matchedLeave || !isLeavePayable(matchedLeave),
      leaveUnlinked: !matchedLeave,
      leaveType: matchedLeave?.leave_type || null,
      shiftSegments,
      rawPunchList,
      hasValidWorkingPunch: isBeforeJoining ? false : (hasValidWorkingPunch && !isSingleMidnightPunch),
      attendance: att
    });
  }

  const totalWorkedDaysCount = totalPresent + totalHalfDay;
  const totalWorkHrsDec = totalWorkMs / (3600 * 1000);
  const avgWorkHrsDec = totalWorkedDaysCount > 0 ? (totalWorkHrsDec / totalWorkedDaysCount).toFixed(1) : '0.0';
  const totalWorkHrsInt = Math.floor(totalWorkHrsDec);
  const totalWorkMinsInt = Math.round((totalWorkHrsDec - totalWorkHrsInt) * 60);
  const totalWorkFormatted = `${totalWorkHrsInt}h ${totalWorkMinsInt}m`;
  const totalLateAfterGrace = (dayRows || []).reduce((sum, r) => sum + Number(r.lateMins || 0), 0);
  const lateDeductionDays = Math.floor(totalLateAfterGrace / 240) * 0.5;
  const weekendDeductionDays = (dayRows || []).filter((r) => {
    const st = String(r.status || '').trim().toUpperCase();
    const dy = String(r.day || r.dayName || '').trim().slice(0, 3);
    return (st === 'A' || st === 'ABSENT') && ['Fri', 'Sat', 'Sun'].includes(dy);
  }).length * 4;
  const totalPayableDays = Math.max(0, totalPresent + (totalHalfDay * 0.5) + totalUnpunchedHoliday + totalWeeklyOff + totalDayOff + totalPayableLeave);

  return (
    <div
      className={inline ? 'w-full' : 'fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4'}
      onClick={inline ? undefined : onClose}
    >
      <div
        className={
          inline
            ? 'bg-white w-full rounded-2xl shadow-sm border border-slate-200 flex flex-col overflow-hidden'
            : 'bg-white max-w-5xl w-full rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150'
        }
        onClick={inline ? undefined : (e) => e.stopPropagation()}
      >
        {/* Header & Banner */}
        <div className={`bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-5 ${inline ? '' : 'pr-14'} relative`}>
          {!inline && (
            <button
              onClick={onClose}
              className="absolute top-4 right-4 z-20 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-all border border-white/10 shadow-sm active:scale-95 cursor-pointer"
              title="Close modal"
            >
              <X size={18} />
            </button>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4">
            {!inline && (
            <div className="flex items-center gap-4">
              <div className="relative">
                {avatar ? (
                  <img
                    src={avatar}
                    alt={empName}
                    className="w-14 h-14 rounded-2xl object-cover border-2 border-white/20 shadow-md"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-indigo-500/30 border border-indigo-400/30 flex items-center justify-center text-xl font-bold text-white shadow-md">
                    {empName ? empName.charAt(0).toUpperCase() : '?'}
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-white tracking-tight">{empName}</h2>
                  <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-mono text-indigo-200 border border-white/10">
                    ID: {empId}
                  </span>
                  {empDojStr && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-400/20 text-[10px] font-medium text-amber-200 border border-amber-400/30 flex items-center gap-1">
                      <span>🗓️ Joined:</span>
                      <span>{(() => {
                        const [y, m, d] = empDojStr.split('-');
                        return `${d} ${monthNames[parseInt(m, 10) - 1]?.substring(0, 3)} ${y}`;
                      })()}</span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-indigo-200 mt-0.5 font-medium">
                  {empDesignation} • {empStore}
                </p>
              </div>
            </div>
            )}

            {/* Month Picker & View Tabs */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 bg-white/10 border border-white/10 rounded-xl px-1.5 py-1">
                <button
                  onClick={() => setModalMonth(new Date(modalMonth.getFullYear(), modalMonth.getMonth() - 1, 1))}
                  className="p-1 hover:bg-white/10 text-white rounded-lg transition-colors cursor-pointer"
                  title="Previous Month"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="text-xs font-semibold text-white px-2 min-w-[110px] text-center flex items-center justify-center gap-1">
                  {loading && <Loader2 size={12} className="animate-spin text-indigo-300" />}
                  {monthNames[modalMonth.getMonth()]} {modalMonth.getFullYear()}
                </span>
                <button
                  onClick={() => setModalMonth(new Date(modalMonth.getFullYear(), modalMonth.getMonth() + 1, 1))}
                  className="p-1 hover:bg-white/10 text-white rounded-lg transition-colors cursor-pointer"
                  title="Next Month"
                >
                  <ChevronRight size={14} />
                </button>
              </div>

              {activeTab === 'timecard' && (
                <button
                  onClick={handleExportTimecardPdf}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Export Timecard as PDF"
                >
                  <Download size={14} /> Export PDF
                </button>
              )}

              <div className="grid grid-cols-3 sm:flex sm:w-auto w-full gap-1 bg-white/10 p-1 rounded-xl border border-white/10">
                <button
                  onClick={() => setActiveTab('timecard')}
                  className={`shrink-0 whitespace-nowrap px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    activeTab === 'timecard' ? 'bg-white text-indigo-950 shadow-md font-bold' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  📊 Timecard
                </button>
                <button
                  onClick={() => setActiveTab('timeline')}
                  className={`shrink-0 whitespace-nowrap px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    activeTab === 'timeline' ? 'bg-white text-indigo-950 shadow-md font-bold' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  📈 Timeline
                </button>
                <button
                  onClick={() => setActiveTab('deduction')}
                  className={`shrink-0 whitespace-nowrap px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    activeTab === 'deduction' ? 'bg-white text-indigo-950 shadow-md font-bold' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  📉 Deduction
                </button>
                <button
                  onClick={() => {
                    setActiveTab('score');
                    if (empScores.length === 0) {
                      supabase
                        .from('hr_scoring')
                        .select('*')
                        .eq('employee_id', String(employee?.employee_id || employee?.empId || employee?.employeeId || employee?.id || '').trim())
                        .order('created_at', { ascending: false })
                        .then(({ data }) => {
                          if (data) setEmpScores(data);
                        });
                    }
                  }}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    activeTab === 'score' ? 'bg-white text-indigo-950 shadow-md font-bold' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  🏆 Score
                </button>
                <button
                  onClick={() => setActiveTab('payslip')}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    activeTab === 'payslip' ? 'bg-white text-indigo-950 shadow-md font-bold' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  💳 Payslip
                </button>
                <button
                  onClick={() => setActiveTab('learning')}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    activeTab === 'learning' ? 'bg-white text-indigo-950 shadow-md font-bold' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  🎓 Learning
                </button>
              </div>
            </div>
          </div>

          {/* Stat Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 mt-4 pt-4 border-t border-white/10">
            <div className="bg-white/5 rounded-xl p-2 border border-white/5 text-center">
              <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wider">Working Days</p>
              <p className="text-base font-bold text-white mt-0.5">{workingDaysCount}</p>
            </div>
            <div className="bg-cyan-500/10 rounded-xl p-2 border border-cyan-500/20 text-center">
              <p className="text-[10px] font-medium text-cyan-300 uppercase tracking-wider">Payable Days</p>
              <p className="text-base font-bold text-cyan-300 mt-0.5">{loading ? '…' : totalPayableDays}</p>
            </div>
            <div className="bg-emerald-500/10 rounded-xl p-2 border border-emerald-500/20 text-center">
              <p className="text-[10px] font-medium text-emerald-300 uppercase tracking-wider">Present</p>
              <p className="text-base font-bold text-emerald-400 mt-0.5">{totalPresent}</p>
            </div>
            <div className="bg-yellow-500/10 rounded-xl p-2 border border-yellow-500/20 text-center">
              <p className="text-[10px] font-medium text-yellow-300 uppercase tracking-wider">Half Day</p>
              <p className="text-base font-bold text-yellow-400 mt-0.5">{totalHalfDay}</p>
            </div>
            <div className="bg-red-500/10 rounded-xl p-2 border border-red-500/20 text-center">
              <p className="text-[10px] font-medium text-red-300 uppercase tracking-wider">Absent</p>
              <p className="text-base font-bold text-red-400 mt-0.5">{totalAbsent}</p>
            </div>
            <div className="bg-amber-500/10 rounded-xl p-2 border border-amber-500/20 text-center">
              <p className="text-[10px] font-medium text-amber-300 uppercase tracking-wider">Late Days</p>
              <p className="text-base font-bold text-amber-400 mt-0.5">{totalLate}</p>
            </div>
            <div className="bg-indigo-500/10 rounded-xl p-2 border border-indigo-500/20 text-center">
              <p className="text-[10px] font-medium text-indigo-300 uppercase tracking-wider">Total Work Hours</p>
              <p className="text-base font-bold text-indigo-300 mt-0.5">{totalWorkFormatted}</p>
            </div>
            <div className="bg-purple-500/10 rounded-xl p-2 border border-purple-500/20 text-center">
              <p className="text-[10px] font-medium text-purple-300 uppercase tracking-wider">Avg Daily Hours</p>
              <p className="text-base font-bold text-purple-300 mt-0.5">{avgWorkHrsDec}h</p>
            </div>
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-5 bg-slate-50 min-h-0">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-500">
              <Loader2 size={32} className="animate-spin text-indigo-600 mb-3" />
              <p className="text-sm font-semibold text-slate-700">Loading attendance data...</p>
            </div>
          ) : activeTab === 'timecard' ? (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden space-y-2.5">
                {dayRows.map((row) => {
                  const punchedShopName = resolvePunchedStore(row.attendance, shopMap);
                  const isExpanded = expandedTimecardDay === row.dayNum;
                  const statusStr = String(row.status || '').trim();
                  const statusCode = statusStr === 'Present' || statusStr === 'P'
                    ? 'P'
                    : statusStr === 'Late' || statusStr === 'L'
                    ? 'L'
                    : statusStr === 'Absent' || statusStr === 'A'
                    ? 'A'
                    : statusStr === 'Half Day' || statusStr === 'HD' || statusStr === 'H'
                    ? 'H'
                    : statusStr === 'On Leave'
                    ? 'L'
                    : statusStr === 'HOLIDAY' || statusStr === 'Holiday'
                    ? 'HO'
                    : statusStr === 'Weekly Off' || statusStr === 'WO' || statusStr === 'Day Off' || statusStr === 'DO'
                    ? 'WO'
                    : statusStr.slice(0, 2).toUpperCase() || '-';

                  const badgeColor = statusCode === 'P'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : statusCode === 'A'
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : statusCode === 'H'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200';

                  const inTimeVal = row.inTimeFormatted && row.inTimeFormatted !== '-' ? row.inTimeFormatted : null;
                  const outTimeVal = row.outTimeFormatted && row.outTimeFormatted !== '-' ? row.outTimeFormatted : null;
                  const inOutText = row.isBeforeJoining
                    ? 'Before Joining'
                    : inTimeVal && outTimeVal
                    ? `${inTimeVal} → ${outTimeVal}`
                    : inTimeVal
                    ? `${inTimeVal} → --`
                    : row.status || 'No Punch';
                  const workHrsVal = row.workHoursStr || row.workHours || '--';
                  const scheduledVal = row.scheduledStartStr && row.scheduledEndStr
                    ? `${row.scheduledStartStr} - ${row.scheduledEndStr}`
                    : '-';
                  const lunchVal = row.lunchStr || '-';
                  const lateVal = row.lateMins > 0 ? `${row.lateMins}m` : '-';

                  return (
                    <div
                      key={row.dayNum}
                      className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedTimecardDay(isExpanded ? null : row.dayNum)}
                        className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-xl bg-slate-100 flex flex-col items-center justify-center shrink-0">
                            <span className="text-sm font-black text-slate-900 leading-none">
                              {String(row.dayNum).padStart(2, '0')}
                            </span>
                            <span className="text-[10px] font-bold text-slate-500 uppercase mt-0.5">
                              {String(row.dayName || '').slice(0, 3)}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {inOutText}
                            </div>
                            <div className={`text-xs font-bold mt-0.5 ${
                              workHrsVal !== '--' && String(workHrsVal).startsWith('0') && Number(String(workHrsVal).slice(0, 2)) < 8
                                ? 'text-amber-600'
                                : 'text-indigo-600'
                            }`}>
                              {workHrsVal}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`w-7 h-7 rounded-lg border text-xs font-black flex items-center justify-center ${badgeColor}`}>
                            {statusCode}
                          </span>
                          <span className={`text-slate-400 text-xs transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}>
                            ▾
                          </span>
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs bg-slate-50/40">
                          <div>
                            <div className="text-[11px] text-slate-400 font-medium">Location</div>
                            <div className="font-bold text-amber-700 mt-0.5">{punchedShopName || '-'}</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400 font-medium">Scheduled</div>
                            <div className="font-mono font-semibold text-slate-800 mt-0.5">{scheduledVal}</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400 font-medium">Lunch Duration</div>
                            <div className="font-mono font-semibold text-slate-800 mt-0.5">{lunchVal}</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400 font-medium">Late</div>
                            <div className="font-semibold text-slate-800 mt-0.5">{lateVal}</div>
                          </div>
                          <div className="col-span-2">
                            <div className="text-[11px] text-slate-400 font-medium">Roster</div>
                            <div className="font-medium text-slate-700 mt-0.5">{row.rosterName || 'Roster Not Available'}</div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5 font-bold text-left uppercase text-[10px]">Date</th>
                      <th className="px-3 py-2.5 font-bold text-left uppercase text-[10px]">Day</th>
                      <th className="px-3 py-2.5 font-bold text-left uppercase text-[10px]">Roster / Shift</th>
                      <th className="px-3 py-2.5 font-bold text-left uppercase text-[10px]">Punched Location</th>
                      <th className="px-3 py-2.5 font-bold text-center uppercase text-[10px]">Scheduled</th>
                      <th className="px-3 py-2.5 font-bold text-center uppercase text-[10px]">In Time</th>
                      <th className="px-3 py-2.5 font-bold text-center uppercase text-[10px]">Out Time</th>
                      <th className="px-3 py-2.5 font-bold text-center uppercase text-[10px]">Lunch</th>
                      <th className="px-3 py-2.5 font-bold text-center uppercase text-[10px]">Work Hours</th>
                      <th className="px-3 py-2.5 font-bold text-center uppercase text-[10px]">Late</th>
                      <th className="px-3 py-2.5 font-bold text-center uppercase text-[10px]">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {dayRows.map((row) => {
                      const punchedShopName = resolvePunchedStore(row.attendance, shopMap);
                      const isWeekendDay = ['Fri', 'Sat', 'Sun'].includes(row.dayName);
                      const isHoliday = row.status === 'HOLIDAY' || row.status === 'Holiday';
                      const hasValidPunches = row.hasValidWorkingPunch;
                      const isAbsentOrLeave = 
                        !row.isBeforeJoining && 
                        !['Half Day', 'HD', 'H'].includes(row.status) && (
                          !hasValidPunches ||
                          row.status === 'Absent' ||
                          String(row.status || '').toLowerCase() === 'absent' ||
                          row.status === 'On Leave' ||
                          String(row.status || '').toLowerCase().includes('leave') ||
                          row.status === 'Weekly Off' ||
                          row.status === 'WO' ||
                          row.status === 'Day Off' ||
                          row.status === 'DO'
                        );

                      const isWeekendAbsent = !isHoliday && isWeekendDay && isAbsentOrLeave;
                      return (
                        <tr 
                          key={row.dayNum} 
                          className={`transition-colors ${
                            row.isBeforeJoining
                              ? 'bg-slate-50/70 text-slate-400'
                              : isWeekendAbsent 
                              ? 'bg-red-100/70 hover:bg-red-100 border-l-4 border-l-red-500' 
                              : row.status === 'On Leave'
                              ? (row.leaveUnpaid
                                ? 'bg-red-100/80 hover:bg-red-100 border-l-4 border-l-red-500'
                                : 'bg-sky-50/80 hover:bg-sky-100/80 border-l-4 border-l-sky-400')
                              : row.status === 'Absent'
                              ? 'bg-red-50/40 hover:bg-red-50/80'
                              : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className={`px-3 py-2 font-mono ${row.isBeforeJoining ? 'text-slate-400 font-medium' : 'text-slate-900 font-bold'}`}>
                            {String(row.dayNum).padStart(2, '0')} {monthNames[pMonthIdx].substring(0, 3)}
                          </td>
                          <td className={`px-3 py-2 ${row.isBeforeJoining ? 'text-slate-400' : isWeekendAbsent ? 'text-red-700 font-bold' : row.status === 'Absent' ? 'text-red-900 font-semibold' : 'text-slate-500'}`}>
                            {row.dayName}
                          </td>
                          {row.isBeforeJoining ? (
                            <>
                              <td colSpan={7} className="px-3 py-2 text-center">
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-50/80 border border-amber-200/70 text-amber-800 text-[11px] font-medium">
                                  <span>👤</span>
                                  <span>Employee Joined on <strong>{empDojStr ? (() => {
                                    const [y, m, d] = empDojStr.split('-');
                                    return `${d} ${monthNames[parseInt(m, 10) - 1]?.substring(0, 3)} ${y}`;
                                  })() : 'Later Date'}</strong></span>
                                </span>
                              </td>
                              <td className="px-3 py-2 text-center font-mono text-slate-400">-</td>
                              <td className="px-3 py-2 text-center">
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-400 text-[10px] font-medium">Not Joined</span>
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-3 py-2">
                                {row.hasRoster ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-100 text-indigo-700 font-semibold text-[10px]">
                                    📅 {row.shiftName}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-500 font-medium text-[10px]">
                                    Roster Not Available
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                {punchedShopName ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold text-[10px]">
                                    📍 {punchedShopName}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-[10px]">-</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-center text-slate-600 font-mono">
                                {`${row.scheduledStartStr} – ${row.scheduledEndStr}`}
                              </td>
                              {isHoliday && !hasValidPunches ? (
                                <td colSpan={3} className="px-3 py-2 text-center">
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-purple-100/90 text-purple-900 border border-purple-200 font-bold text-[11px] shadow-2xs">
                                    🏖️ {row.holidayName}
                                  </span>
                                </td>
                              ) : (row.status === 'Weekly Off' || row.status === 'WO') && !hasValidPunches ? (
                                <td colSpan={3} className="px-3 py-2 text-center">
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-100/90 text-indigo-900 border border-indigo-200 font-bold text-[11px] shadow-2xs">
                                    🌴 Weekly Off
                                  </span>
                                </td>
                              ) : (row.status === 'Day Off' || row.status === 'DO') && !hasValidPunches ? (
                                <td colSpan={3} className="px-3 py-2 text-center">
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-200 text-slate-800 border border-slate-300 font-bold text-[11px] shadow-2xs">
                                    📅 Day Off
                                  </span>
                                </td>
                              ) : (
                                <>
                                  <td className="px-3 py-2 text-center font-mono font-semibold text-slate-800">
                                    {row.inTimeFormatted || '-'}
                                  </td>
                                  <td className="px-3 py-2 text-center font-mono font-semibold text-slate-800">
                                    {row.outTimeFormatted || '-'}
                                  </td>
                                  <td className="px-3 py-2 text-center font-mono text-slate-500">{row.lunchStr}</td>
                                </>
                              )}
                              <td className="px-3 py-2 text-center font-mono font-bold text-slate-800">
                                {row.workHrsStr}
                              </td>
                              <td className="px-3 py-2 text-center font-mono">
                                {row.lateMins > 0 ? (
                                  <span className="text-orange-600 font-bold">{row.lateMins}m</span>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-center">
                                {(() => {
                                  if (isHoliday) return <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold">HOLIDAY</span>;
                                  if (row.status === 'Present') return <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">P</span>;
                                  if (row.status === 'Late') return <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">L</span>;
                                  if (row.status === 'Half Day' || row.status === 'HD' || row.status === 'H') return <span className="px-2 py-0.5 rounded bg-yellow-100 text-yellow-800 text-[10px] font-bold">HD</span>;
                                  if (row.status === 'Weekly Off' || row.status === 'WO') return <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold">WO</span>;
                                  if (row.status === 'Day Off' || row.status === 'DO') return <span className="px-2 py-0.5 rounded bg-gray-200 text-gray-700 text-[10px] font-bold">DO</span>;
                                  if (row.status === 'On Leave' || row.status === 'Leave') return row.leaveUnpaid
                                    ? <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 border border-red-300 text-[10px] font-bold">LP</span>
                                    : <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-200 text-[10px] font-bold">Leave</span>;
                                  return <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">A</span>;
                                })()}
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            </>
          ) : activeTab === 'score' ? (
            <div className="p-6 space-y-4">
              <div>
                <h3 className="text-base font-black text-slate-800">Employee Performance Scores</h3>
                <p className="text-xs text-slate-500">Scores and remarks recorded in hr_scoring</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Shop</th>
                      <th className="py-2.5 px-3">Score Down</th>
                      <th className="py-2.5 px-3">Remark</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {empScores.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-400">
                          No scores recorded yet.
                        </td>
                      </tr>
                    ) : (
                      empScores.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-mono text-slate-700">{s.created_at ? s.created_at.slice(0, 10) : '-'}</td>
                          <td className="py-2.5 px-3 text-slate-700">{s.shop_name}</td>
                          <td className="py-2.5 px-3 font-bold text-red-600">-{s.score_down ?? s.percentage}%</td>
                          <td className="py-2.5 px-3 text-slate-600">{s.remark || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : activeTab === 'deduction' ? (
            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-black text-slate-800">Monthly Deductions Breakdown</h3>
                  <p className="text-xs text-slate-500">Late-minute penalties (0.5 day per 240 min) and weekend uninformed absences</p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                    Total Late: {totalLateAfterGrace} min
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-bold">
                    Late Deduction: {lateDeductionDays} Days
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-orange-50 border border-orange-200 text-orange-700 font-bold">
                    Weekend Deduction: {weekendDeductionDays} Days
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 font-bold">
                    Total Deduction: {lateDeductionDays + weekendDeductionDays} Days
                  </div>
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Category / Type</th>
                      <th className="py-2.5 px-3">Deduction / Value</th>
                      <th className="py-2.5 px-3">Reason / Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(() => {
                      let runningLate = 0;
                      return (dayRows || [])
                        .filter((r) => {
                          const st = String(r.status || '').trim().toUpperCase();
                          const dy = String(r.day || r.dayName || '').trim().slice(0, 3);
                          return (r.lateMins || 0) > 0 || ((st === 'A' || st === 'ABSENT') && ['Fri', 'Sat', 'Sun'].includes(dy));
                        })
                        .map((r, idx) => {
                          const st = String(r.status || '').trim().toUpperCase();
                          const dy = String(r.day || r.dayName || '').trim().slice(0, 3);
                          const isWeekendAbs = (st === 'A' || st === 'ABSENT') && ['Fri', 'Sat', 'Sun'].includes(dy);
                          const lateAfterGrace = Number(r.lateMins || 0);
                          let slabsCrossed = 0;
                          if (!isWeekendAbs && lateAfterGrace > 0) {
                            const prevSlabs = Math.floor(runningLate / 240);
                            runningLate += lateAfterGrace;
                            const newSlabs = Math.floor(runningLate / 240);
                            slabsCrossed = newSlabs - prevSlabs;
                          }
                          return (
                            <tr key={`att-${idx}`} className={slabsCrossed > 0 ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-slate-50'}>
                              <td className="py-2.5 px-3 font-mono text-slate-700">{r.dateStr || r.displayDate || r.date || r.dateLabel || '-'}</td>
                              <td className="py-2.5 px-3 font-semibold text-slate-800">
                                {isWeekendAbs ? 'Weekend Uninformed Absence' : 'Late Arrival (>10m grace)'}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-rose-600">
                                {isWeekendAbs ? '4 Days' : (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span>{lateAfterGrace} min</span>
                                    {slabsCrossed > 0 && (
                                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-extrabold">
                                        +{slabsCrossed * 0.5}d (240m: {runningLate}m)
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">
                                {isWeekendAbs
                                  ? `Absent on ${dy} without approved leave or Weekly Off`
                                  : `In: ${r.inTimeFormatted || r.inTime || '-'} (Scheduled: ${r.scheduledStartStr || r.scheduled || '-'}) • Running: ${runningLate} min`}
                              </td>
                            </tr>
                          );
                        });
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          ) : activeTab === 'timeline' ? (
            <div className="space-y-3">
              {dayRows.map((row) => {
                const isWeekendDay = ['Fri', 'Sat', 'Sun'].includes(row.dayName);
                const isHoliday = row.status === 'HOLIDAY' || row.status === 'Holiday';
                const hasValidPunches = row.hasValidWorkingPunch;
                const isAbsentOrLeave = 
                  !row.isBeforeJoining && 
                  !['Half Day', 'HD', 'H'].includes(row.status) && (
                    !hasValidPunches ||
                    row.status === 'Absent' ||
                    String(row.status || '').toLowerCase() === 'absent' ||
                    row.status === 'On Leave' ||
                    String(row.status || '').toLowerCase().includes('leave') ||
                    row.status === 'Weekly Off' ||
                    row.status === 'WO' ||
                    row.status === 'Day Off' ||
                    row.status === 'DO'
                  );

                const isWeekendAbsent = !isHoliday && isWeekendDay && isAbsentOrLeave;
                return (
                  <div 
                    key={row.dayNum} 
                    className={`rounded-2xl p-3.5 border transition-colors flex flex-col gap-2.5 ${
                      row.isBeforeJoining
                        ? 'bg-slate-50 border-slate-200 opacity-60'
                        : row.isHoliday || row.status === 'HOLIDAY'
                        ? 'bg-purple-50/70 border-purple-200 shadow-xs'
                        : row.status === 'Weekly Off' || row.status === 'WO'
                        ? 'bg-indigo-50/60 border-indigo-200 shadow-xs'
                        : row.status === 'Day Off' || row.status === 'DO'
                        ? 'bg-slate-50 border-slate-200 shadow-xs'
                        : row.status === 'Half Day' || row.status === 'HD' || row.status === 'H'
                        ? 'bg-yellow-50/70 border-yellow-200 shadow-xs'
                        : isWeekendAbsent 
                        ? 'bg-red-50/90 border-red-300 ring-1 ring-red-400/30 shadow-sm' 
                        : row.status === 'Absent'
                        ? 'bg-red-50/50 border-red-200'
                        : 'bg-white border-slate-200 shadow-sm'
                    }`}
                  >
                    <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-bold font-mono ${row.isBeforeJoining ? 'text-slate-400' : isWeekendAbsent ? 'text-red-700 font-bold' : 'text-slate-900'}`}>
                          {String(row.dayNum).padStart(2, '0')} {monthNames[pMonthIdx].substring(0, 3)} ({row.dayName})
                        </span>
                        {row.isBeforeJoining ? (
                          <span className="px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200/80 text-amber-800 font-medium text-[10px]">
                            👤 Employee Joined on {empDojStr ? (() => {
                              const [y, m, d] = empDojStr.split('-');
                              return `${d} ${monthNames[parseInt(m, 10) - 1]?.substring(0, 3)} ${y}`;
                            })() : 'Later Date'}
                          </span>
                        ) : row.isHoliday || row.status === 'HOLIDAY' ? (
                          <span className="px-2 py-0.5 rounded bg-purple-100 border border-purple-200 text-purple-800 font-bold text-[10px]">
                            🏖️ {row.holidayName}
                          </span>
                        ) : row.status === 'Weekly Off' || row.status === 'WO' ? (
                          <span className="px-2 py-0.5 rounded bg-indigo-100 border border-indigo-200 text-indigo-800 font-bold text-[10px]">
                            🌴 Weekly Off
                          </span>
                        ) : row.status === 'Day Off' || row.status === 'DO' ? (
                          <span className="px-2 py-0.5 rounded bg-slate-200 border border-slate-300 text-slate-700 font-bold text-[10px]">
                            📅 Day Off
                          </span>
                        ) : row.status === 'Half Day' || row.status === 'HD' || row.status === 'H' ? (
                          <span className="px-2 py-0.5 rounded bg-yellow-100 border border-yellow-200 text-yellow-800 font-bold text-[10px]">
                            🌗 Half Day
                          </span>
                        ) : row.hasRoster ? (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-100 text-indigo-700 font-semibold text-[10px]">
                            📅 {row.shiftName} ({row.scheduledStartStr} – {row.scheduledEndStr})
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-500 font-medium text-[10px]">
                            Roster N/A ({row.scheduledStartStr} – {row.scheduledEndStr})
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-xs font-mono">
                        {row.inTimeFormatted && row.inTimeFormatted !== '-' && <span className="text-emerald-700 font-semibold">In: {row.inTimeFormatted}</span>}
                        {row.outTimeFormatted && row.outTimeFormatted !== '-' && <span className="text-slate-700 font-semibold">Out: {row.outTimeFormatted}</span>}
                        <span className="font-bold text-slate-900">Total: {row.workHrsStr}</span>
                        {row.lateMins > 0 && <span className="text-orange-600 font-bold bg-orange-50 px-2 py-0.5 rounded">Late: {row.lateMins}m</span>}
                      </div>
                    </div>

                    {hasValidPunches && row.shiftSegments && row.shiftSegments.length > 0 ? (
                      <div className="space-y-1.5">
                        <div className="h-7 w-full bg-slate-100 rounded-xl overflow-hidden flex relative border border-slate-200 shadow-xs">
                          {row.shiftSegments.map((seg, sIdx) => {
                            if (seg.type === 'lunch') {
                              return (
                                <div key={sIdx} className="bg-amber-400 px-3 flex items-center justify-center text-slate-900 text-[10px] font-bold border-x border-amber-300 shadow-inner">
                                  <span>🥪 {seg.label} ({seg.duration || seg.time})</span>
                                </div>
                              );
                            }
                            if (seg.type === 'morning') {
                              return (
                                <div key={sIdx} className="bg-emerald-600 flex-1 flex items-center justify-center text-white text-[10px] font-bold px-2 truncate">
                                  <span>🌅 {seg.label}: {seg.time} {seg.duration ? `(${seg.duration})` : ''}</span>
                                </div>
                              );
                            }
                            if (seg.type === 'evening') {
                              return (
                                <div key={sIdx} className="bg-indigo-600 flex-1 flex items-center justify-center text-white text-[10px] font-bold px-2 truncate">
                                  <span>🌆 {seg.label}: {seg.time} {seg.duration ? `(${seg.duration})` : ''}</span>
                                </div>
                              );
                            }
                            return (
                              <div key={sIdx} className="bg-emerald-600 flex-1 flex items-center justify-center text-white text-[10px] font-bold px-2 truncate">
                                <span>⏱ {seg.label}: {seg.time} {seg.duration ? `(${seg.duration})` : ''}</span>
                              </div>
                            );
                          })}
                        </div>
                        {row.rawPunchList && row.rawPunchList.length > 0 && (
                          <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono overflow-x-auto">
                            <span className="font-semibold text-slate-600">Punch Logs:</span>
                            {row.rawPunchList.map((p, pIdx) => (
                              <span key={pIdx} className="bg-slate-200/70 text-slate-700 px-1.5 py-0.5 rounded font-medium">
                                {formatTimeIST(p)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : row.isBeforeJoining ? (
                      <div className="py-2.5 px-4 text-center rounded-xl bg-amber-50/80 border border-amber-200 flex items-center justify-center gap-2">
                        <span className="text-xs font-semibold text-amber-800">👤 Employee Not Joined Yet</span>
                      </div>
                    ) : row.isHoliday || row.status === 'HOLIDAY' ? (
                      <div className="py-2.5 px-4 text-center rounded-xl bg-purple-100/70 border border-purple-300 flex items-center justify-center gap-2">
                        <span className="text-xs font-bold text-purple-900">🏖️ Holiday: {row.holidayName} (Payable Holiday)</span>
                      </div>
                    ) : row.status === 'Weekly Off' || row.status === 'WO' ? (
                      <div className="py-2.5 px-4 text-center rounded-xl bg-indigo-100/70 border border-indigo-300 flex items-center justify-center gap-2">
                        <span className="text-xs font-bold text-indigo-900">🌴 Weekly Off (Payable Day Off)</span>
                      </div>
                    ) : row.status === 'Day Off' || row.status === 'DO' ? (
                      <div className="py-2.5 px-4 text-center rounded-xl bg-slate-100 border border-slate-300 flex items-center justify-center gap-2">
                        <span className="text-xs font-bold text-slate-800">📅 Day Off (Payable Day Off)</span>
                      </div>
                    ) : row.status === 'On Leave' ? (
                      <div className={`py-2.5 px-4 text-center rounded-xl border flex items-center justify-center gap-2 ${row.leaveUnpaid ? 'bg-red-100/80 border-red-300' : 'bg-sky-100/80 border-sky-300'}`}>
                        <span className={`text-xs font-bold ${row.leaveUnpaid ? 'text-red-900' : 'text-sky-900'}`}>
                          {row.leaveUnlinked ? '✈️ On Leave - no approved leave record (unpaid)' : row.leaveUnpaid ? '✈️ Loss of Pay Leave' : '✈️ Approved Leave (Payable)'}{row.leaveType ? ` · ${row.leaveType}` : ''}
                        </span>
                      </div>
                    ) : row.status === 'Half Day' || row.status === 'HD' || row.status === 'H' ? (
                      <div className="py-2.5 px-4 text-center rounded-xl bg-yellow-100/70 border border-yellow-300 flex items-center justify-center gap-2">
                        <span className="text-xs font-bold text-yellow-900">🌗 Half Day</span>
                      </div>
                    ) : (
                      <div className={`py-2 text-center rounded-xl border border-dashed ${isWeekendAbsent ? 'bg-red-100/70 border-red-300' : 'bg-slate-50 border-slate-200'}`}>
                        <span className="text-xs font-semibold text-red-600">Absent — No Punch Recorded</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : activeTab === 'learning' ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              {learningLoading ? (
                <div className="py-12 text-center text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 size={18} className="animate-spin text-indigo-600" />
                  <span className="text-xs font-semibold">Loading learning progress report...</span>
                </div>
              ) : learningSubmission ? (
                (() => {
                  const tasksList = learningSubmission.tasks || [];
                  const totalTasks = tasksList.length || 0;
                  const totalChecked = tasksList.filter(t => t.checked).length;
                  const totalNotOk = tasksList.filter(t => t.checked === false || t.status === 'Not OK' || t.status === 'bad').length;
                  const totalMissing = tasksList.filter(t => t.status === 'Missing' || t.status === 'miss').length;
                  const totalIssues = totalNotOk + totalMissing;
                  const deptList = ['EXCISE', 'RETAIL', 'SANCKS', 'STOCKS', 'WHOLESALE', 'TECHNICAL', 'IMP RETAIL/RETAIL /SANCKS'];

                  return (
                    <div className="space-y-4">
                      {/* Summary Banner with Badges */}
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div>
                          <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">Learning Task Checklist Submission</span>
                          <span className="text-sm font-bold text-slate-900 block mt-0.5">
                            {learningSubmission.shop_name || 'Shop Location'} • Submission Date: {learningSubmission.submission_date || '—'}
                          </span>
                        </div>

                        {/* Badges Format */}
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="bg-emerald-50 text-emerald-700 border border-emerald-500/30 rounded-lg px-2.5 py-1 text-xs font-bold flex items-center gap-1">
                            ✅ {totalChecked}/{totalTasks || 53} Checked
                          </span>
                          {totalNotOk > 0 && (
                            <span className="bg-red-50 text-red-600 border border-red-500/30 rounded-lg px-2.5 py-1 text-xs font-bold flex items-center gap-1">
                              ❌ {totalNotOk} Not OK
                            </span>
                          )}
                          {totalMissing > 0 && (
                            <span className="bg-amber-50 text-amber-700 border border-amber-500/30 rounded-lg px-2.5 py-1 text-xs font-bold flex items-center gap-1">
                              ⚠️ {totalMissing} Missing
                            </span>
                          )}
                          <span className={`text-xs font-extrabold px-2.5 py-1 rounded-lg border ${
                            totalIssues === 0 
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300' 
                              : 'bg-red-100 text-red-800 border-red-300'
                          }`}>
                            {totalIssues === 0 ? 'All Clear ✓' : `⚠️ ${totalIssues} Issue(s)`}
                          </span>
                        </div>
                      </div>

                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-[#1C120C] text-[#d4b457] text-[10px] uppercase font-serif tracking-wider">
                              <th className="py-2.5 px-2">DEPT</th>
                              <th className="py-2.5 px-2 font-bold">LEVEL 1</th>
                              <th className="py-2.5 px-1 w-8 text-center">✓</th>
                              <th className="py-2.5 px-2 font-bold">LEVEL 2</th>
                              <th className="py-2.5 px-1 w-8 text-center">✓</th>
                              <th className="py-2.5 px-2 font-bold">LEVEL 3</th>
                              <th className="py-2.5 px-1 w-8 text-center">✓</th>
                              <th className="py-2.5 px-2 font-bold">LEVEL 4</th>
                              <th className="py-2.5 px-1 w-8 text-center">✓</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-800">
                            {deptList.map((dept) => {
                              const tasksByLevel = {
                                1: tasksList.filter((t) => t.dept === dept && t.level === 1),
                                2: tasksList.filter((t) => t.dept === dept && t.level === 2),
                                3: tasksList.filter((t) => t.dept === dept && t.level === 3),
                                4: tasksList.filter((t) => t.dept === dept && t.level === 4),
                              };
                              const maxRows = Math.max(
                                tasksByLevel[1].length,
                                tasksByLevel[2].length,
                                tasksByLevel[3].length,
                                tasksByLevel[4].length,
                                1
                              );

                              return Array.from({ length: maxRows }).map((_, rowIdx) => (
                                <tr key={`${dept}-${rowIdx}`} className={rowIdx === 0 ? 'border-t-2 border-slate-200 bg-slate-50/50' : 'hover:bg-slate-50'}>
                                  <td className="py-2 px-2 text-emerald-700 font-bold text-[11px] whitespace-nowrap align-top">
                                    {rowIdx === 0 ? dept : ''}
                                  </td>
                                  {[1, 2, 3, 4].map((lvl) => {
                                    const task = tasksByLevel[lvl][rowIdx];
                                    if (!task) return <React.Fragment key={lvl}><td/><td/></React.Fragment>;
                                    const isChecked = !!task.checked;
                                    return (
                                      <React.Fragment key={lvl}>
                                        <td className={`py-2 px-2 align-top max-w-[180px] ${isChecked ? 'bg-emerald-50/70 border border-emerald-200/80 rounded-sm' : ''}`}>
                                          <p className={`text-xs font-semibold leading-tight ${isChecked ? 'text-emerald-950 font-bold' : 'text-slate-800'}`}>
                                            {task.en}
                                          </p>
                                        </td>
                                        <td className="py-2 px-1 text-center align-top">
                                          <div className={`w-5 h-5 rounded flex items-center justify-center font-bold text-xs mx-auto ${isChecked ? 'bg-emerald-600 text-white' : 'bg-red-50 text-red-500 border border-red-200'}`}>
                                            {isChecked ? '✓' : '✕'}
                                          </div>
                                        </td>
                                      </React.Fragment>
                                    );
                                  })}
                                </tr>
                              ));
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="py-12 text-center text-slate-400">
                  <p className="text-xs font-bold text-slate-700">No Learning Checklist Submitted Yet</p>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                  💳 Employee Payslip & Payroll History
                </h3>
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                    <tr>
                      <th className="px-3.5 py-2.5">Month / Year</th>
                      <th className="px-3.5 py-2.5">Base Salary</th>
                      <th className="px-3.5 py-2.5">Present Days</th>
                      <th className="px-3.5 py-2.5">Advances / Deductions</th>
                      <th className="px-3.5 py-2.5">Way Off</th>
                      <th className="px-3.5 py-2.5">Net Payable</th>
                      <th className="px-3.5 py-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {payrollLoading ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                          Loading payslip history...
                        </td>
                      </tr>
                    ) : payrollRecords && payrollRecords.length > 0 ? (
                      payrollRecords.map((payRecord) => {
                        const wayOffAmt = Number(payRecord.way_off || payRecord.way_off_deduction || 0);
                        const totalDeductions = (Number(payRecord.advance_deduction || payRecord.deduction || 0) + Number(payRecord.breakage_deduction || 0) + Number(payRecord.medical_deduction || 0) + Number(payRecord.rto_deduction || 0));
                        const proratedVal = Number(payRecord.prorated_salary || payRecord.base_salary || payRecord.salary || 0);
                        const seasonalVal = Number(payRecord.seasonal_bonus || 0);
                        const referralVal = Number(payRecord.referral_bonus || 0);
                        const netPayable = Math.max(0, Math.round(proratedVal - totalDeductions + seasonalVal + referralVal + wayOffAmt));
                        return (
                          <tr key={payRecord.id || `${payRecord.year}-${payRecord.month}`} className="hover:bg-slate-50">
                            <td className="px-3.5 py-2.5 font-bold text-slate-900">{payRecord.month} {payRecord.year}</td>
                            <td className="px-3.5 py-2.5">₹{Number(payRecord.base_salary || payRecord.salary || 0).toLocaleString()}</td>
                            <td className="px-3.5 py-2.5">{payRecord.total_present || payRecord.present_days || payRecord.working_days || 0} Days</td>
                            <td className="px-3.5 py-2.5 text-rose-600">-₹{totalDeductions.toLocaleString()}</td>
                            <td className="px-3.5 py-2.5 text-emerald-600 font-semibold">{wayOffAmt > 0 ? `+₹${wayOffAmt.toLocaleString()}` : '-'}</td>
                            <td className="px-3.5 py-2.5 font-bold text-emerald-600">₹{netPayable.toLocaleString()}</td>
                            <td className="px-3.5 py-2.5 text-center">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${(payRecord.payout_status || payRecord.status)?.toLowerCase() === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                {payRecord.payout_status || payRecord.status || 'Pending'}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                          No payroll history records found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
