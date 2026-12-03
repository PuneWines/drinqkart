import { useState, useEffect, useRef, useCallback, useMemo, Fragment } from "react";
import supabase from "../../SupabaseClient";
import { isUserShopScoped, getUserAssignedShops } from "../../../../utils/permissionUtils";
import {
  Search,
  CheckCircle2,
  X,
  ArrowLeft,
  History,
  Users,
  ChevronDown,
  Filter,
  Camera,
  Loader2,
  Download,
  Clock
} from "lucide-react";
import AudioPlayer from "../../components/AudioPlayer";
import { useMagicToast } from "../../context/MagicToastContext";
import RenderDescription from "../../components/RenderDescription";

const isAudioUrl = (url) => {
  if (!url || typeof url !== 'string') return false;
  return url.startsWith('http') && (
    url.includes('audio-recordings') ||
    url.includes('voice-notes') ||
    url.match(/\.(mp3|wav|ogg|webm|m4a|aac)(\?.*)?$/i)
  );
};

const getWorkTaskTimeBounds = (task) => {
  let startHour = 0;
  let startMin = 0;
  let endHour = 23;
  let endMin = 59;

  const startStr = task.start_time || task.task_assignments?.start_datetime;
  const endStr = task.end_time || task.task_assignments?.end_datetime;

  if (startStr) {
    const timePart = startStr.includes('T') ? startStr.split('T')[1] : startStr;
    const timeParts = timePart.split(':');
    startHour = parseInt(timeParts[0], 10) || 0;
    startMin = parseInt(timeParts[1], 10) || 0;
  }

  if (endStr) {
    const timePart = endStr.includes('T') ? endStr.split('T')[1] : endStr;
    const timeParts = timePart.split(':');
    endHour = parseInt(timeParts[0], 10) || 0;
    endMin = parseInt(timeParts[1], 10) || 0;
  }

  let year, month, day;
  if (task.current_date && typeof task.current_date === 'string' && task.current_date.includes('-')) {
    [year, month, day] = task.current_date.split('-').map(Number);
  } else {
    const today = new Date();
    year = today.getFullYear();
    month = today.getMonth() + 1;
    day = today.getDate();
  }
  const taskStart = new Date(year, month - 1, day, startHour, startMin, 0);

  const estimatedMins = (task.duration || task.estimated_minutes || 0) + (task.extra_time || task.extraTime || 0);
  const baseEnd = new Date(year, month - 1, day, endHour, endMin, 0);
  const taskEnd = new Date(baseEnd.getTime() + estimatedMins * 60 * 1000);
  const endOfDay = new Date(year, month - 1, day, 23, 59, 59, 999);

  return { taskStart, baseEnd, taskEnd, endOfDay };
};

const getWorkTaskDynamicStatus = (task, currentTime = new Date()) => {
  const wStatus = (task.work_status || task.status || "").toUpperCase();
  if (wStatus === "REJECTED") {
    // If the task date has passed (day ended), it is NOT_DONE (expired)
    const taskDateStr = task.current_date ? (task.current_date.includes('T') ? task.current_date.split('T')[0] : task.current_date) : "";
    const today = new Date(currentTime);
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    if (taskDateStr && taskDateStr < todayStr) {
      return "NOT_DONE";
    }
    return "ACTIVE";
  }

  const { taskStart, taskEnd } = getWorkTaskTimeBounds(task);

  if (currentTime < taskStart) {
    return "UPCOMING";
  } else if (currentTime <= taskEnd) {
    return "ACTIVE";
  } else {
    return "NOT_DONE";
  }
};

const formatCountdown = (diffMs) => {
  if (diffMs <= 0) return "0h 00m";
  const totalMinutes = Math.ceil(diffMs / (60 * 1000));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const mins = totalMinutes % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
};

const getWorkTaskRemainingExpiry = (task, currentTime = new Date()) => {
  const { taskEnd } = getWorkTaskTimeBounds(task);
  const diffMs = taskEnd.getTime() - currentTime.getTime();
  return formatCountdown(diffMs);
};

const getWorkTaskTimeUntilStart = (task, currentTime = new Date()) => {
  const { taskStart } = getWorkTaskTimeBounds(task);
  const diffMs = taskStart.getTime() - currentTime.getTime();
  return formatCountdown(diffMs);
};

const renderUserStatus = (task, formatDateWithTime) => {
  const wStatus = (task.work_status || task.status || "").toUpperCase();
  const isDone = !!(task.submission_date || ["SUBMITTED", "MANAGER_APPROVED", "ADMIN_APPROVED", "APPROVED"].includes(wStatus));

  if (isDone) {
    return (
      <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
          Done
        </span>
        {task.submission_date && (
          <span className="text-[11px] text-slate-400 font-mono">
            {formatDateWithTime ? formatDateWithTime(task.submission_date) : task.submission_date}
          </span>
        )}
      </div>
    );
  }
  if (wStatus === "REJECTED") {
    return (
      <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-rose-50 text-rose-700 border border-rose-200/80">
        Rejected
      </span>
    );
  }
  return (
    <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-rose-50 text-rose-700 border border-rose-200/80">
      Not Done
    </span>
  );
};

const renderManagerStatus = (task, formatDateWithTime) => {
  const wStatus = (task.work_status || task.status || "").toUpperCase();
  const isApproved = ["MANAGER_APPROVED", "ADMIN_APPROVED", "APPROVED"].includes(wStatus) || !!task.manager_approval_date;
  const isRejected = wStatus === "REJECTED" && !!task.manager_approved_by;

  if (isApproved) {
    return (
      <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
          Approved
        </span>
        {task.manager_approved_by && (
          <span className="text-[11px] text-slate-600 font-medium">By: {task.manager_approved_by}</span>
        )}
        {task.manager_approval_date && (
          <span className="text-[11px] text-slate-400 font-mono">
            {formatDateWithTime ? formatDateWithTime(task.manager_approval_date) : task.manager_approval_date}
          </span>
        )}
      </div>
    );
  }
  if (isRejected) {
    return (
      <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-rose-50 text-rose-700 border border-rose-200/80" title={task.rejection_reason}>
          Rejected
        </span>
        {task.manager_approved_by && (
          <span className="text-[11px] text-slate-600 font-medium">By: {task.manager_approved_by}</span>
        )}
        {task.manager_approval_date && (
          <span className="text-[11px] text-slate-400 font-mono">
            {formatDateWithTime ? formatDateWithTime(task.manager_approval_date) : task.manager_approval_date}
          </span>
        )}
      </div>
    );
  }
  const isUserSubmitted = !!(task.submission_date || wStatus === "SUBMITTED");
  if (!isUserSubmitted) {
    return <span className="text-slate-400 text-xs">—</span>;
  }
  return (
    <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-amber-50 text-amber-700 border border-amber-200/80">
      Pending
    </span>
  );
};

const renderAdminStatus = (task, formatDateWithTime) => {
  const wStatus = (task.work_status || task.status || "").toUpperCase();
  const isApproved = wStatus === "ADMIN_APPROVED" || wStatus === "APPROVED" || !!task.admin_approval_date;
  const isRejected = wStatus === "REJECTED" && !!task.admin_approved_by;

  if (isApproved) {
    return (
      <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
          Approved
        </span>
        {task.admin_approved_by && (
          <span className="text-[11px] text-slate-600 font-medium">By: {task.admin_approved_by}</span>
        )}
        {task.admin_approval_date && (
          <span className="text-[11px] text-slate-400 font-mono">
            {formatDateWithTime ? formatDateWithTime(task.admin_approval_date) : task.admin_approval_date}
          </span>
        )}
      </div>
    );
  }
  if (isRejected) {
    return (
      <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-rose-50 text-rose-700 border border-rose-200/80" title={task.rejection_reason}>
          Rejected
        </span>
        {task.admin_approved_by && (
          <span className="text-[11px] text-slate-600 font-medium">By: {task.admin_approved_by}</span>
        )}
        {task.admin_approval_date && (
          <span className="text-[11px] text-slate-400 font-mono">
            {formatDateWithTime ? formatDateWithTime(task.admin_approval_date) : task.admin_approval_date}
          </span>
        )}
      </div>
    );
  }
  const isPendingAdmin = !!(task.submission_date || ["SUBMITTED", "MANAGER_APPROVED"].includes(wStatus));
  if (!isPendingAdmin) {
    return <span className="text-gray-400 text-xs">—</span>;
  }
  return (
    <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-orange-100 text-orange-800 w-fit">
      Pending
    </span>
  );
};

const WorkTasksTab = ({
  username,
  userRole,
  holidaysList,
  allUsers,
  formatDate,
  formatTimeOnly,
  formatDateWithTime,
  setLightboxImage,
  searchTerm,
  setSearchTerm,
  showHistory,
  setShowHistory,
  dateFilter,
  setDateFilter,
  workEmployeeFilter,
  setWorkEmployeeFilter,
  selectedItems,
  setSelectedItems,
  startDate,
  setStartDate,
  endDate,
  setEndDate,
  isSubmitting,
  setIsSubmitting,
  registerSubmit,
  isModifyAllowed = true,
  shopFilter = "all",
  setShopFilter,
  departmentFilter = "all",
  setDepartmentFilter,
  onDepartmentsChange,
}) => {
  const { showToast } = useMagicToast();

  const [tasks, setTasks] = useState([]);
  const [historyData, setHistoryData] = useState([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [uploadedImages, setUploadedImages] = useState({});
  const [successMessage, setSuccessMessage] = useState("");
  const [remarksData, setRemarksData] = useState({});
  const [historyShopFilter, setHistoryShopFilter] = useState(() => {
    const role = (userRole || "").toLowerCase();
    if (role === "manager") {
      const userAccess = localStorage.getItem("user_access") || "";
      const firstShop = userAccess.split(',').map(s => s.trim()).filter(Boolean)[0];
      return firstShop || "all";
    }
    return "all";
  });
  const [historyManagerFilter, setHistoryManagerFilter] = useState("all");
  const [availableShops, setAvailableShops] = useState([]);
  const [allManagerUsers, setAllManagerUsers] = useState([]);

  useEffect(() => {
    let isMounted = true;
    const fetchFilterOptions = async () => {
      try {
        const [shopsRes, managersRes, officeAdminsRes] = await Promise.all([
          supabase.from('shop').select('shop_name').order('shop_name', { ascending: true }),
          supabase.from('users').select('user_name, shop_name, user_access').eq('status', 'active').ilike('role', 'manager').order('user_name', { ascending: true }),
          supabase.from('users').select('user_name, shop_name, user_access').eq('status', 'active').ilike('role', 'admin')
        ]);

        if (!isMounted) return;

        if (shopsRes.data) {
          const allShops = shopsRes.data.map(s => s.shop_name).filter(Boolean);
          const currentUsername = (username || localStorage.getItem("user-name") || localStorage.getItem("username") || "").trim();
          const joinShops = (...parts) => {
            const list = parts.flatMap(p => String(p || "").split(',')).map(s => s.trim()).filter(Boolean);
            if (list.some(s => s.toLowerCase() === "all")) return "all";
            return [...new Set(list)].join(',');
          };
          let rawShopStr = joinShops(localStorage.getItem("shop_name"), localStorage.getItem("user_access"));

          if (currentUsername) {
            try {
              const { data: userDb } = await supabase
                .from("users")
                .select("shop_name, user_access")
                .eq("user_name", currentUsername)
                .maybeSingle();
              if (userDb) {
                rawShopStr = joinShops(userDb.shop_name, userDb.user_access) || rawShopStr;
              }
            } catch (e) {
              console.error("Error fetching user shop access in WorkTasksTab:", e);
            }
          }

          let userShopsList = [];
          if (rawShopStr && rawShopStr.toLowerCase() !== "all") {
            userShopsList = rawShopStr.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
          }

          if (userShopsList.length > 0) {
            const matched = allShops.filter(s => userShopsList.includes(s.toLowerCase()));
            setAvailableShops(matched);
            if (matched.length > 0) {
              setHistoryShopFilter(prev => (prev === "all" ? matched[0] : prev));
            }
          } else {
            setAvailableShops(allShops);
          }
        }

        const mgrs = managersRes.data || [];
        const admins = (officeAdminsRes.data || []).filter(u => {
          const shops = ([u.shop_name, u.user_access].filter(Boolean).join(",") || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
          return shops.includes('office');
        });
        setAllManagerUsers([...mgrs, ...admins]);
      } catch (err) {
        console.error("Error fetching history filter options:", err);
      }
    };

    fetchFilterOptions();
    return () => {
      isMounted = false;
    };
  }, []);

  const availableManagers = useMemo(() => {
    const isShopSelected = historyShopFilter && historyShopFilter !== "all";
    const targetShopLower = (historyShopFilter || "").trim().toLowerCase();

    const matchedNames = allManagerUsers
      .filter(u => {
        if (!isShopSelected) return true;
        // Primary shop only (users.shop_name); assigned access in user_access does not count
        const primaryShops = (u.shop_name || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
        return primaryShops.includes(targetShopLower);
      })
      .map(u => u.user_name)
      .filter(Boolean);

    return [...new Set(matchedNames)].sort((a, b) => a.localeCompare(b));
  }, [historyShopFilter, allManagerUsers]);
  const [statusData, setStatusData] = useState({});
  const [imagePreviews, setImagePreviews] = useState({});
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 350);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  useEffect(() => {
    if (shopFilter && shopFilter !== "all") {
      setHistoryShopFilter(shopFilter);
    }
  }, [shopFilter]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dropdownOpen, setDropdownOpen] = useState({ dateFilter: false, workEmployee: false });
  const [currentTime, setCurrentTime] = useState(new Date());

  const loadingRef = useRef(null);

  const getTimeStatus = useCallback((dateString, taskStatus) => {
    if (!dateString) return "—";
    let date;
    if (typeof dateString === 'string' && dateString.includes('-') && !dateString.includes('T') && !dateString.includes(' ')) {
      const parts = dateString.split('-');
      date = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    } else {
      date = new Date(dateString);
    }
    if (isNaN(date.getTime())) return "—";

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const taskDate = new Date(date);
    taskDate.setHours(0, 0, 0, 0);

    const isExtended = taskStatus?.toLowerCase() === "extended" || taskStatus?.toLowerCase() === "extend";

    if (isExtended) {
      if (taskDate < today) return "Not Done";
      return "Today";
    }

    if (taskDate < today) return "Not Done";
    if (taskDate.getTime() === today.getTime()) return "Today";
    return "Upcoming";
  }, []);

  const tableHeaders = useMemo(() => {
    const baseHeaders = [
      { id: "id", label: "ID" },
      { id: "task_description", label: "Description" },
      { id: "manager_name", label: "Manager Name" },
      { id: "shop_name", label: "Shop" },
      { id: "department", label: "Department" },
      { id: "name", label: "Employee" },
      { id: "current_date", label: "Date" },
      { id: "duration", label: "Extra Time" },
    ];

    const role = (userRole || "").toLowerCase().trim();
    const isAdminOrHod = role === "admin" || role === "superadmin" || role === "masteradmin" || role === "hod";

    if (showHistory) {
      if (isAdminOrHod) {
        return [
          ...baseHeaders,
          { id: "user_status", label: "Employee Task" },
          { id: "manager_status", label: "Manager Approval" },
          { id: "admin_status", label: "Admin / HOD Approval" }
        ];
      } else if (role === "manager") {
        return [
          ...baseHeaders,
          { id: "user_status", label: "Employee Task" },
          { id: "manager_status", label: "Manager Approval" },
          { id: "admin_status", label: "Admin / HOD Approval" }
        ];
      } else {
        return [
          ...baseHeaders,
          { id: "user_status", label: "Task Status" },
          { id: "manager_status", label: "Manager Approval" },
          { id: "admin_status", label: "Admin / HOD Approval" }
        ];
      }
    } else {
      return [
        ...baseHeaders,
        { id: "status", label: "Status" },
        { id: "manager_status", label: "Manager Approval" },
        { id: "admin_status", label: "Admin / HOD Approval" }
      ];
    }
  }, [showHistory, userRole]);

  const fetchData = useCallback(async (pageNumber = 0, append = false, isBackground = false) => {
    if (!username) return;

    try {
      if (pageNumber === 0) {
        if (!isBackground) {
          setIsLoading(true);
        }
      } else {
        setIsLoadingMore(true);
      }
      setError(null);

      let currentUsername = (username || localStorage.getItem("user-name") || "").trim();
      let currentUserRole = (userRole || localStorage.getItem("role") || "").toLowerCase().trim();

      try {
        const currentUserRaw = localStorage.getItem("currentUser");
        if (currentUserRaw) {
          const parsed = JSON.parse(currentUserRaw);
          if (parsed.username || parsed.name) currentUsername = (parsed.username || parsed.name).trim();
          if (parsed.role) currentUserRole = parsed.role.toLowerCase().trim();
        }
      } catch (e) {
        console.error("Error parsing currentUser from localStorage:", e);
      }

      const isSuperAdmin = currentUserRole === "superadmin" || currentUserRole === "masteradmin";

      let reportingUsers = [currentUsername];
      let applyNameFilter = true;
      let allowedShops = [];
      let filterByShop = false;

      const isScoped = isUserShopScoped();
      if (isScoped) {
        allowedShops = getUserAssignedShops().map(shop => shop.trim().toLowerCase()).filter(Boolean);
        if (allowedShops.length > 0) {
          filterByShop = true;
        }
      }

      if (isSuperAdmin || currentUserRole === "hod") {
        // HOD & Superadmin have multi-shop enterprise access across ALL tasks and shops
        applyNameFilter = false;
        filterByShop = false;
      } else if (currentUserRole === "admin") {
        applyNameFilter = false;
        // filterByShop is determined above via isScoped & assignedShops
      } else if (currentUserRole === "manager") {
        applyNameFilter = false;
      }

      const tableName = "work_task_new";
      let selectStr = "*, task_assignments:assignment_id(id, manager_name, master_work_tasks:task_id(id, proof_required, department))";
      let query = supabase.from(tableName).select(selectStr);

      if (applyNameFilter && reportingUsers.length > 0) {
        query = query.in("name", reportingUsers);
      }

      const getLocalStyleDate = (d) => {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
      };

      const getLocalStyleTimeStr = (d) => {
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        const ss = String(d.getSeconds()).padStart(2, '0');
        return `${hh}:${mm}:${ss}`;
      };

      const todayStr = getLocalStyleDate(new Date());
      const currentTimeStr = getLocalStyleTimeStr(new Date());

      if (showHistory) {
        query = query.or(`submission_date.not.is.null,current_date.lte.${todayStr}`);
        if (startDate) {
          query = query.gte("current_date", startDate);
        }
        if (endDate) {
          query = query.lte("current_date", endDate);
        }
        query = query.order('current_date', { ascending: false }).order('start_time', { ascending: true });
      } else {
        query = query
          .eq('current_date', todayStr)
          .is('submission_date', null)
          .order('start_time', { ascending: true });
      }

      if (filterByShop && allowedShops.length > 0) {
        const shopOrConds = allowedShops.map(s => `shop_name.ilike.%${s}%`).join(',');
        query = query.or(shopOrConds);
      }

      if (debouncedSearchTerm && debouncedSearchTerm.trim() !== "") {
        const cleanTerm = debouncedSearchTerm.trim();
        const orQueryParts = [
          `task_description.ilike.%${cleanTerm}%`,
          `shop_name.ilike.%${cleanTerm}%`,
          `name.ilike.%${cleanTerm}%`,
          `manager_name.ilike.%${cleanTerm}%`
        ];
        query = query.or(orQueryParts.join(','));
      }

      if (workEmployeeFilter && workEmployeeFilter !== "all") {
        const cleanFilter = workEmployeeFilter.trim();
        query = query.or(`name.ilike.%${cleanFilter}%,manager_name.ilike.%${cleanFilter}%`);
      }

      const effectiveShop = (shopFilter && shopFilter !== "all") ? shopFilter : historyShopFilter;
      if (showHistory && effectiveShop && effectiveShop !== "all") {
        query = query.ilike('shop_name', effectiveShop);
      }

      if (showHistory && historyManagerFilter && historyManagerFilter !== "all") {
        query = query.eq('task_assignments.manager_name', historyManagerFilter);
      }

      // Apply pagination limit/range in database (100 per page for history, 1000 for live tasks today)
      if (showHistory) {
        const limit = 100;
        const from = pageNumber * limit;
        const to = from + limit - 1;
        query = query.range(from, to);
      } else {
        query = query.limit(1000);
      }

      const { data, error: fetchError } = await query;
      if (fetchError) {
        console.error("WorkTasksTab Supabase fetch error:", fetchError);
        throw fetchError;
      }

      const mappedData = (data || []).map(item => {
        const mapped = {
          ...item,
          id: item.id || item.task_id,
          _table: item._table || tableName,
          shop: item.shop || item.shop_name || "-",
          manager_name: item.manager_name || item.task_assignments?.manager_name || item.given_by || "—",
          department: item.department || item.task_assignments?.master_work_tasks?.department || ""
        };

        if ((mapped.work_status || mapped.status || "").toUpperCase() === "REJECTED") {
          const todayStr = getLocalStyleDate(new Date());
          mapped.current_date = todayStr;
          mapped.submission_date = null;
        }

        return mapped;
      });

      let filteredWorkTasks = mappedData;
      if (filterByShop) {
        filteredWorkTasks = mappedData.filter(item => {
          const itemShop = (item.shop || item.shop_name || "").toLowerCase().trim();
          return allowedShops.some(s => itemShop === s || itemShop.includes(s) || s.includes(itemShop));
        });
      }

      if (currentUserRole === "manager") {
        const mgrLower = (currentUsername || "").toLowerCase().trim();
        filteredWorkTasks = filteredWorkTasks.filter(item => {
          const itemDoer = (item.name || "").toLowerCase().trim();
          const rawMgrStr = item.manager_name || item.task_assignments?.manager_name || item.given_by || "";
          const itemMgrList = rawMgrStr
            .toLowerCase()
            .split(',')
            .map(m => m.trim())
            .filter(Boolean);

          const isDirectUserMatch = 
            itemDoer === mgrLower || 
            (itemDoer && mgrLower.includes(itemDoer)) ||
            itemMgrList.some(m => m === mgrLower || mgrLower.includes(m) || m.includes(mgrLower));

          return isDirectUserMatch;
        });
      }

      filteredWorkTasks = filteredWorkTasks.filter(item => {
        const taskDate = item.current_date?.split('T')[0];
        if (!taskDate) return true;
        const isHoliday = holidaysList.includes(taskDate);
        return !isHoliday;
      });

      const hasMoreData = showHistory ? (data && data.length === 100) : false;
      setHasMore(hasMoreData);

      const now = new Date();
      if (showHistory) {
        const historyTasks = filteredWorkTasks.filter(item => {
          const ds = getWorkTaskDynamicStatus(item, now);
          const isPastDate = item.current_date && item.current_date < todayStr;
          return item.submission_date || isPastDate || ds === "NOT_DONE";
        });
        setHistoryData(prev => append ? [...prev, ...historyTasks] : historyTasks);
      } else {
        const liveTasks = filteredWorkTasks.filter(item => {
          const ds = getWorkTaskDynamicStatus(item, now);
          return ds !== "NOT_DONE";
        });
        setTasks(prev => append ? [...prev, ...liveTasks] : liveTasks);
      }
    } catch (err) {
      console.error("Fetch error:", err);
      setError(err.message || "Failed to load data");
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  }, [username, userRole, showHistory, holidaysList, debouncedSearchTerm, workEmployeeFilter, dateFilter, startDate, endDate, historyShopFilter, historyManagerFilter, shopFilter]);

  useEffect(() => {
    setPage(0);
    setHasMore(true);
    fetchData(0, false);
  }, [showHistory, debouncedSearchTerm, dateFilter, workEmployeeFilter, startDate, endDate, username, userRole, historyShopFilter, historyManagerFilter, shopFilter, fetchData]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden) return;
      setCurrentTime(new Date());
      fetchData(0, false, true);
    }, 5 * 60 * 1000); // 5 minutes interval
    return () => clearInterval(timer);
  }, [fetchData]);

  const availableDepartments = useMemo(() => {
    const set = new Set();
    const list = showHistory ? historyData : tasks;
    list.forEach(t => {
      const taskShop = (t.shop || t.shop_name || "").trim().toLowerCase();
      if (shopFilter === "all" || taskShop === shopFilter.trim().toLowerCase()) {
        const d = (t.department || t.task_assignments?.master_work_tasks?.department || "").trim();
        if (d && d !== "-" && d !== "—" && d !== "N/A") {
          set.add(d);
        }
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tasks, historyData, showHistory, shopFilter]);

  useEffect(() => {
    if (onDepartmentsChange) {
      onDepartmentsChange(availableDepartments);
    }
  }, [availableDepartments, onDepartmentsChange]);

  const filteredPendingTasks = useMemo(() => {
    const sortedTasks = [...tasks].sort((a, b) => {
      const dsA = getWorkTaskDynamicStatus(a, currentTime);
      const dsB = getWorkTaskDynamicStatus(b, currentTime);
      const rank = { "ACTIVE": 0, "UPCOMING": 1 };
      const rA = rank[dsA] !== undefined ? rank[dsA] : 2;
      const rB = rank[dsB] !== undefined ? rank[dsB] : 2;
      if (rA !== rB) return rA - rB;

      const timeA = a.start_time || "";
      const timeB = b.start_time || "";
      return timeA.localeCompare(timeB);
    });

    const seen = new Set();

    return sortedTasks.filter((task) => {
      if (shopFilter && shopFilter !== "all") {
        const taskShop = (task.shop || task.shop_name || "").trim().toLowerCase();
        if (taskShop !== shopFilter.trim().toLowerCase()) return false;
      }

      if (departmentFilter && departmentFilter !== "all") {
        const taskDept = (task.department || "").trim().toLowerCase();
        if (taskDept !== departmentFilter.trim().toLowerCase()) return false;
      }

      if (searchTerm && searchTerm.trim() !== "") {
        const term = searchTerm.trim().toLowerCase();
        const matchesSearch = Object.values(task).some(
          (val) => val && typeof val !== 'object' && val.toString().toLowerCase().includes(term)
        );
        if (!matchesSearch) return false;
      }

      const ds = getWorkTaskDynamicStatus(task, currentTime);
      const status = task.current_date ? getTimeStatus(task.current_date, task.status) : null;

      if (ds === "NOT_DONE") return false;

      if (dateFilter === "all") {
        // Keep all live tasks (Active + Upcoming)
      } else if (dateFilter === "today") {
        if (ds !== "ACTIVE") return false;
      } else if (dateFilter === "upcoming") {
        if (ds !== "UPCOMING") return false;
      }

      const nameKey = task.name || "";
      let seriesBase = `${task.assignment_id || ""}_${nameKey}_${task.id || ""}`;

      if (ds === "UPCOMING" || status === "Upcoming") {
        const key = `upcoming::${seriesBase}`;
        if (seen.has(key)) return false;
        seen.add(key);
      } else {
        const taskDate = task.current_date ? new Date(task.current_date).toDateString() : "";
        const key = `${seriesBase}::${taskDate}`;
        if (seen.has(key)) return false;
        seen.add(key);
      }

      return true;
    });
  }, [tasks, dateFilter, getTimeStatus, currentTime, shopFilter, departmentFilter, searchTerm]);

  const filteredHistoryTasks = useMemo(() => {
    const completionField = "submission_date";

    return historyData.filter((task) => {
      let matchesDateRange = true;
      if (startDate || endDate) {
        if (!task.current_date) return false;
        const taskDate = new Date(task.current_date);
        taskDate.setHours(0, 0, 0, 0);

        if (startDate) {
          const start = new Date(startDate);
          start.setHours(0, 0, 0, 0);
          if (taskDate < start) matchesDateRange = false;
        }
        if (endDate) {
          const end = new Date(endDate);
          end.setHours(23, 59, 59, 999);
          if (taskDate > end) matchesDateRange = false;
        }
      }
      let matchesShop = true;
      const effectiveShop = (shopFilter && shopFilter !== "all") ? shopFilter : historyShopFilter;
      if (effectiveShop && effectiveShop !== "all") {
        const taskShop = (task.shop || task.shop_name || "").trim().toLowerCase();
        matchesShop = taskShop === effectiveShop.trim().toLowerCase();
      }

      let matchesDept = true;
      if (departmentFilter && departmentFilter !== "all") {
        const taskDept = (task.department || "").trim().toLowerCase();
        matchesDept = taskDept === departmentFilter.trim().toLowerCase();
      }

      let matchesSearch = true;
      if (searchTerm && searchTerm.trim() !== "") {
        const term = searchTerm.trim().toLowerCase();
        matchesSearch = Object.values(task).some(
          (val) => val && typeof val !== 'object' && val.toString().toLowerCase().includes(term)
        );
      }

      let matchesManager = true;
      if (historyManagerFilter && historyManagerFilter !== "all") {
        const taskManager = (task.manager_name || "").trim().toLowerCase();
        matchesManager = taskManager === historyManagerFilter.trim().toLowerCase();
      }

      return matchesDateRange && matchesShop && matchesDept && matchesSearch && matchesManager;
    });
  }, [historyData, startDate, endDate, historyShopFilter, historyManagerFilter, shopFilter, departmentFilter, searchTerm]);

  const paginatedTasks = useMemo(() => {
    return showHistory ? filteredHistoryTasks : filteredPendingTasks;
  }, [showHistory, filteredHistoryTasks, filteredPendingTasks]);

  const totalItemsRendered = paginatedTasks.length;
  const exactTotalAvailable = paginatedTasks.length;

  const loadMore = useCallback(() => {
    if (!isLoading && !isLoadingMore && hasMore) {
      const nextPage = page + 1;
      setPage(nextPage);
      fetchData(nextPage, true);
    }
  }, [isLoading, isLoadingMore, hasMore, page, fetchData]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !isLoading && !isLoadingMore && hasMore) {
          loadMore();
        }
      },
      { threshold: 0.1, rootMargin: '100px' }
    );

    if (loadingRef.current) {
      observer.observe(loadingRef.current);
    }

    return () => {
      if (loadingRef.current) observer.unobserve(loadingRef.current);
    };
  }, [isLoading, isLoadingMore, hasMore, loadMore]);

  const handleSelectItem = useCallback((id, isChecked) => {
    if (!isModifyAllowed) {
      showToast("You have view-only access. Selecting and submitting tasks is restricted.", "error");
      return;
    }

    setSelectedItems((prev) => {
      const next = new Set(prev);
      if (isChecked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });

    if (!isChecked) {
      setRemarksData((prevR) => {
        const n = { ...prevR };
        delete n[id];
        return n;
      });
      setUploadedImages((prevI) => {
        const n = { ...prevI };
        delete n[id];
        return n;
      });
      setStatusData((prevS) => {
        const n = { ...prevS };
        delete n[id];
        return n;
      });
    }
  }, [setSelectedItems, isModifyAllowed, showToast]);

  const handleSelectAll = useCallback(
    (e) => {
      if (!isModifyAllowed) return;
      if (e.target.checked) {
        const submittableTasks = filteredPendingTasks.filter(t => {
          const role = (userRole || (typeof localStorage !== 'undefined' ? localStorage.getItem('role') || localStorage.getItem('currentUserRole') : '') || "").toLowerCase().trim();
          const isAdmin = role === "admin" || role === "superadmin" || role === "masteradmin" || role === "hod";
          const isAssignedByMe = !isAdmin && role === "manager" && t.manager_name === username && t.name !== username;
          const ds = getWorkTaskDynamicStatus(t, currentTime);
          return ds !== "UPCOMING" && !isAssignedByMe;
        });
        setSelectedItems(new Set(submittableTasks.map((t) => t.id)));
      } else {
        setSelectedItems(new Set());
        setRemarksData({});
        setUploadedImages({});
        setStatusData({});
      }
    }, [filteredPendingTasks, userRole, username, currentTime, isModifyAllowed]);

  const handleImageUpload = useCallback((id, e) => {
    if (!isModifyAllowed) return;
    const file = e.target.files[0];
    if (file) {
      if (imagePreviews[id]) {
        URL.revokeObjectURL(imagePreviews[id]);
      }

      const previewUrl = URL.createObjectURL(file);
      setUploadedImages((prev) => ({ ...prev, [id]: file }));
      setImagePreviews((prev) => ({ ...prev, [id]: previewUrl }));
      setSuccessMessage(`File selected for task ID: ${id}`);
    }
  }, [imagePreviews, isModifyAllowed]);

  useEffect(() => {
    return () => {
      Object.values(imagePreviews).forEach(url => URL.revokeObjectURL(url));
    };
  }, [imagePreviews]);

  const uploadFile = async (id, file) => {
    const bucketName = "work";
    const fileName = `${id}_${Date.now()}_${file.name}`;
    const { data, error: uploadError } = await supabase.storage.from(bucketName).upload(fileName, file);

    if (uploadError) throw uploadError;

    const { data: { publicUrl } } = supabase.storage.from(bucketName).getPublicUrl(fileName);
    return publicUrl;
  };

  const handleSubmit = useCallback(async () => {
    if (!isModifyAllowed) {
      showToast("You have view-only access. Submitting tasks is disabled.", "error");
      return;
    }
    if (selectedItems.size === 0) {
      showToast("Please select at least one task to submit", "error");
      return;
    }

    const selectedArray = Array.from(selectedItems);

    for (const id of selectedArray) {
      const task = tasks.find((t) => t.id === id || t.task_id === id);

      if (task) {
        const isAttachmentRequired =
          task.require_attachment === true ||
          String(task.require_attachment).toLowerCase() === "yes" ||
          String(task.require_attachment).toLowerCase() === "true" ||
          task.attachment === true ||
          task.proof_required === true ||
          task.task_assignments?.master_work_tasks?.proof_required === true ||
          task.master_work_tasks?.proof_required === true;

        const currentStatus = statusData[id] || "Done";
        const isMarkedDone = ["done", "yes", "completed"].includes(currentStatus.toLowerCase());

        if (isAttachmentRequired && isMarkedDone && !uploadedImages[id]) {
          showToast(`Attachment required! Please upload an image/file for Task #${id} before submitting.`, "error");
          return;
        }
      }
    }

    setIsSubmitting(true);
    setSuccessMessage("");

    try {
      const updatePromises = selectedArray.map(async (id) => {
        let imageUrl = null;
        if (uploadedImages[id]) {
          imageUrl = await uploadFile(id, uploadedImages[id]);
        }

        const updates = {
          remark: remarksData[id] || null,
          image: imageUrl,
          work_status: 'SUBMITTED',
          submission_date: new Date(new Date().getTime() + (330 * 60000)).toISOString().replace('Z', '+05:30')
        };
        const { error: updateError } = await supabase.from("work_task_new").update(updates).eq("id", id);
        if (updateError) throw updateError;
      });

      await Promise.all(updatePromises);

      setSuccessMessage(`Successfully submitted ${selectedItems.size} task(s)!`);
      setSelectedItems(new Set());
      setRemarksData({});
      setUploadedImages({});
      setStatusData({});
      fetchData();
    } catch (err) {
      console.error("Submission error:", err);
      alert("Failed to submit tasks: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  }, [selectedItems, tasks, statusData, uploadedImages, remarksData, username, fetchData, showToast, setIsSubmitting, setSelectedItems, isModifyAllowed]);

  useEffect(() => {
    if (registerSubmit) {
      registerSubmit(handleSubmit);
    }
    return () => {
      if (registerSubmit) {
        registerSubmit(null);
      }
    };
  }, [handleSubmit, registerSubmit]);

  const handleExportCSV = useCallback(async () => {
    showToast("Preparing CSV export...", "info");

    try {
      const tableName = "work_task_new";
      
      const currentUsername = (username || "");
      const currentUserRole = (userRole || "").toLowerCase();
      const isSuperAdmin = currentUserRole === "superadmin" || currentUserRole === "masteradmin";

      let reportingUsers = [currentUsername];
      let applyNameFilter = true;
      let allowedShops = [];
      let filterByShop = false;

      if (isSuperAdmin || currentUserRole === "hod") {
        applyNameFilter = false;
        filterByShop = false;
      } else if (currentUserRole === "admin") {
        applyNameFilter = false;
        const isScoped = isUserShopScoped();
        if (isScoped) {
          allowedShops = getUserAssignedShops().map(shop => shop.trim().toLowerCase()).filter(Boolean);
          if (allowedShops.length > 0) {
            filterByShop = true;
          }
        }
      } else if (currentUserRole === "manager") {
        const { data: allDbUsers } = await supabase
          .from("users")
          .select("user_name, shop_name, user_access");
        if (allDbUsers) {
          const userAccess = localStorage.getItem("user_access") || "";
          const managerShops = userAccess.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
          const matchedUsers = allDbUsers.filter(u => {
            const userShop = ([u.shop_name, u.user_access].filter(Boolean).join(",") || "").toLowerCase();
            const userShopsList = userShop.split(',').map(s => s.trim()).filter(Boolean);
            return userShopsList.some(s => managerShops.includes(s));
          }).map(u => u.user_name || "");
          reportingUsers = [...new Set([currentUsername, ...matchedUsers])].filter(Boolean);
        }
      }

      const getLocalStyleDate = (d) => {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
      };

      const todayStr = getLocalStyleDate(new Date());

      // Fetch all records with pagination to prevent Supabase 1000 limit
      let allExportTasks = [];
      let exportPage = 0;
      const exportLimit = 1000;
      let hasMoreExportData = true;

      while (hasMoreExportData) {
        let pageQuery = supabase
          .from(tableName)
          .select("*")
          .range(exportPage * exportLimit, (exportPage + 1) * exportLimit - 1);

        if (applyNameFilter) {
          pageQuery = pageQuery.in("name", reportingUsers);
        }

        pageQuery = pageQuery.or(`submission_date.not.is.null,current_date.lte.${todayStr}`);

        if (startDate) {
          pageQuery = pageQuery.gte("current_date", startDate);
        }
        if (endDate) {
          pageQuery = pageQuery.lte("current_date", endDate);
        }
        pageQuery = pageQuery.order('current_date', { ascending: false });

        if (debouncedSearchTerm && debouncedSearchTerm.trim() !== "") {
          const cleanTerm = debouncedSearchTerm.trim();
          const searchFields = ["task_description", "shop_name", "name"];
          const orQueryParts = searchFields.map(f => `${f}.ilike.%${cleanTerm}%`);
          pageQuery = pageQuery.or(orQueryParts.join(','));
        }

        if (workEmployeeFilter && workEmployeeFilter !== "all") {
          pageQuery = pageQuery.eq('name', workEmployeeFilter);
        }

        const { data: pageData, error: fetchError } = await pageQuery;
        if (fetchError) {
          console.error("Export fetch error:", fetchError);
          throw fetchError;
        }

        if (pageData && pageData.length > 0) {
          allExportTasks = [...allExportTasks, ...pageData];
          if (pageData.length < exportLimit) {
            hasMoreExportData = false;
          } else {
            exportPage++;
          }
        } else {
          hasMoreExportData = false;
        }
      }

      const mappedData = allExportTasks.map(item => {
        const mapped = {
          ...item,
          id: item.id || item.task_id,
          _table: item._table || tableName,
          shop: item.shop || item.shop_name || "-",
          manager_name: item.manager_name || item.task_assignments?.manager_name || "—"
        };

        if (mapped.status === "REJECTED") {
          const todayStr = getLocalStyleDate(new Date());
          mapped.current_date = todayStr;
          mapped.submission_date = null;
        }

        return mapped;
      });

      let filteredWorkTasks = mappedData;
      if (filterByShop) {
        filteredWorkTasks = mappedData.filter(item => {
          const shopName = (item.shop_name || "").toLowerCase();
          return allowedShops.includes(shopName);
        });
      }

      if (currentUserRole === "manager") {
        filteredWorkTasks = filteredWorkTasks.filter(item =>
          item.name === currentUsername || item.manager_name === currentUsername
        );
      }

      const now = new Date();
      const historyTasks = filteredWorkTasks.filter(item => {
        const ds = getWorkTaskDynamicStatus(item, now);
        const isPastDate = item.current_date && item.current_date < todayStr;
        return item.submission_date || isPastDate || ds === "NOT_DONE";
      });

      const finalTasks = historyTasks.filter((task) => {
        let matchesShop = true;
        if (historyShopFilter && historyShopFilter !== "all") {
          const taskShop = (task.shop_name || "").trim().toLowerCase();
          matchesShop = taskShop === historyShopFilter.trim().toLowerCase();
        }

        let matchesManager = true;
        if (historyManagerFilter && historyManagerFilter !== "all") {
          const taskManager = (task.manager_name || "").trim().toLowerCase();
          matchesManager = taskManager === historyManagerFilter.trim().toLowerCase();
        }

        return matchesShop && matchesManager;
      });

      if (finalTasks.length === 0) {
        showToast("No tasks found for the selected filter criteria", "error");
        return;
      }

      const headers = [
        "Task ID",
        "Date",
        "Description",
        "Manager Name",
        "Shop",
        "Department",
        "Employee",
        "Extra Time (Mins)",
        "Employee Status",
        "Submission Date",
        "Manager Status",
        "Manager Approval Date",
        "Admin Status",
        "Admin Approval Date",
        "Remarks"
      ];

      const formatValue = (val) => {
        if (val === null || val === undefined) return '""';
        let str = String(val).replace(/"/g, '""');
        return `"${str}"`;
      };

      const rows = finalTasks.map(task => {
        const userDone = !!(task.submission_date || ["SUBMITTED", "MANAGER_APPROVED", "APPROVED"].includes(task.status));
        const empStatus = userDone ? "Done" : "Not Done";

        const isApproved = task.status === "APPROVED" || task.status === "MANAGER_APPROVED" || !!task.manager_approval_date;
        const isRejected = task.status === "REJECTED" && !!task.manager_approved_by;
        let mgrStatus = "Pending";
        if (isApproved) mgrStatus = "Approved";
        else if (isRejected) mgrStatus = "Rejected";
        else if (!userDone) mgrStatus = "—";

        const isAdminApproved = task.status === "APPROVED" || !!task.admin_approval_date;
        const isAdminRejected = task.status === "REJECTED" && !!task.admin_approved_by;
        let admStatus = "Pending";
        if (isAdminApproved) admStatus = "Approved";
        else if (isAdminRejected) admStatus = "Rejected";
        else if (!userDone) admStatus = "—";

        return [
          task.id || task.task_id || "",
          task.current_date ? formatDate(task.current_date) : "",
          task.task_description || "",
          task.manager_name || "",
          task.shop || task.shop_name || "",
          task.department || "",
          task.name || "",
          task.duration || "0",
          empStatus,
          task.submission_date ? formatDateWithTime(task.submission_date) : "",
          mgrStatus,
          task.manager_approval_date ? formatDateWithTime(task.manager_approval_date) : "",
          admStatus,
          task.admin_approval_date ? formatDateWithTime(task.admin_approval_date) : "",
          task.remark || task.remarks || ""
        ].map(formatValue).join(",");
      });

      const csvContent = [headers.join(","), ...rows].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `work_tasks_history_${new Date().toISOString().slice(0, 10)}.csv`);
      link.style.visibility = "hidden";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast("CSV exported successfully", "success");
    } catch (err) {
      console.error("Export CSV error:", err);
      showToast("Failed to export CSV: " + err.message, "error");
    }
  }, [
    username,
    userRole,
    startDate,
    endDate,
    debouncedSearchTerm,
    workEmployeeFilter,
    historyShopFilter,
    historyManagerFilter,
    holidaysList,
    currentTime,
    formatDate,
    formatDateWithTime,
    showToast
  ]);

  return (
    <>

      {/* Success Message */}
      {successMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 sm:px-4 py-3 rounded-md flex items-center justify-between text-sm sm:text-base animate-in fade-in duration-300 mb-4">
          <div className="flex items-center">
            <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5 mr-2 text-emerald-600 flex-shrink-0" />
            <span className="break-words font-black uppercase tracking-wide">{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage("")} className="text-emerald-600 hover:text-emerald-800 ml-2 flex-shrink-0">
            <X className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
        </div>
      )}

      {/* Table Container */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
        {showHistory && (
          <div className="p-3 sm:p-4 border-b border-slate-200/80 bg-slate-50/70 flex flex-wrap gap-4 items-center">
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-semibold text-slate-700 whitespace-nowrap">Filter by Range:</span>
              <div className="flex items-center gap-1">
                <span className="text-xs text-slate-500">From</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="text-xs sm:text-sm border border-slate-200 rounded-lg p-1.5 focus:ring-1 focus:ring-indigo-500 outline-none bg-white text-slate-800"
                />
              </div>
              <div className="flex items-center gap-1">
                <span className="text-xs text-slate-500">To</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="text-xs sm:text-sm border border-slate-200 rounded-lg p-1.5 focus:ring-1 focus:ring-indigo-500 outline-none bg-white text-slate-800"
                />
              </div>
              {(startDate || endDate) && (
                <button onClick={() => { setStartDate(""); setEndDate(""); }} className="text-xs text-rose-500 hover:underline font-semibold cursor-pointer">Clear</button>
              )}
            </div>

            {/* Shop Filter */}
            <div className="flex items-center gap-2">
              <span className="text-xs sm:text-sm font-semibold text-slate-700 whitespace-nowrap">Shop:</span>
              <select
                value={shopFilter !== "all" ? shopFilter : historyShopFilter}
                onChange={(e) => {
                  setHistoryShopFilter(e.target.value);
                  if (setShopFilter) setShopFilter(e.target.value);
                }}
                disabled={(userRole || "").toLowerCase() === "manager"}
                className="text-xs sm:text-sm border border-slate-200 rounded-lg p-1.5 focus:ring-1 focus:ring-indigo-500 outline-none bg-white font-semibold text-slate-700 disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
              >
                <option value="all">All Shops</option>
                {availableShops.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            {/* Manager Filter (shown for admin role only) */}
            {(userRole || "").toLowerCase() === "admin" && (
              <div className="flex items-center gap-2">
                <span className="text-xs sm:text-sm font-semibold text-slate-700 whitespace-nowrap">Manager:</span>
                <select
                  value={historyManagerFilter}
                  onChange={(e) => setHistoryManagerFilter(e.target.value)}
                  className="text-xs sm:text-sm border border-slate-200 rounded-lg p-1.5 focus:ring-1 focus:ring-indigo-500 outline-none bg-white font-semibold text-slate-700 cursor-pointer"
                >
                  <option value="all">All Managers</option>
                  {availableManagers.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Export CSV Button */}
            <button
              onClick={handleExportCSV}
              className="ml-auto flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold rounded-lg shadow-2xs transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </button>
          </div>
        )}

        <div>
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20">
              <div className="w-8 h-8 border-3 border-indigo-200 border-t-indigo-600 rounded-full animate-spin mb-2"></div>
              <p className="text-slate-600 text-xs font-bold uppercase tracking-wider">Loading tasks...</p>
            </div>
          ) : error ? (
            <div className="py-20 text-center">
              <p className="text-rose-500 mb-2 font-medium text-xs">{error}</p>
              <button onClick={fetchData} className="text-xs text-indigo-600 underline font-semibold">Try again</button>
            </div>
          ) : (
            <>
              {/* Desktop view */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs whitespace-nowrap border-collapse">
                  <thead className="bg-slate-50/95 backdrop-blur-xs text-slate-600 text-[11px] font-bold tracking-wider uppercase border-b border-slate-200 shadow-2xs select-none">
                    <tr>
                      {!showHistory && (
                        <th className="px-3.5 py-3 text-left font-bold text-slate-900 w-10">
                          <input
                            type="checkbox"
                            checked={(() => {
                              const submittableTasks = filteredPendingTasks.filter(t => {
                                const role = (userRole || (typeof localStorage !== 'undefined' ? localStorage.getItem('role') || localStorage.getItem('currentUserRole') : '') || "").toLowerCase().trim();
                                const isAdmin = role === "admin" || role === "superadmin" || role === "masteradmin" || role === "hod";
                                const isAssignedByMe = !isAdmin && role === "manager" && t.manager_name === username && t.name !== username;
                                const tDs = getWorkTaskDynamicStatus(t, currentTime);
                                return tDs !== "UPCOMING" && !isAssignedByMe;
                              });
                              return submittableTasks.length > 0 && submittableTasks.every(t => selectedItems.has(t.id));
                            })()}
                            onChange={handleSelectAll}
                            disabled={!isModifyAllowed}
                            className="h-4 w-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          />
                        </th>
                      )}
                      {tableHeaders.map((header) => (
                        <th key={header.id} className="px-3.5 py-3 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider whitespace-nowrap">
                          {header.label}
                        </th>
                      ))}
                      {!showHistory && (
                        <>
                          <th className="px-3.5 py-3 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider">Remarks</th>
                          <th className="px-3.5 py-3 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider">Image</th>
                        </>
                      )}
                      {showHistory && (
                        <>
                          <th className="px-3.5 py-3 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider">Remarks</th>
                          <th className="px-3.5 py-3 text-left text-[11px] font-bold text-slate-600 uppercase tracking-wider">Attachment</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-slate-100">
                    {paginatedTasks.length > 0 ? (
                      paginatedTasks.map((task, index) => {
                        const ds = getWorkTaskDynamicStatus(task, currentTime);
                        const currentStatus = ds === 'ACTIVE' ? 'Active' : ds === 'UPCOMING' ? 'Upcoming' : getTimeStatus(task.current_date, task.status);
                        const prevStatus = index > 0 ? (() => {
                          const pDs = getWorkTaskDynamicStatus(paginatedTasks[index - 1], currentTime);
                          return pDs === 'ACTIVE' ? 'Active' : pDs === 'UPCOMING' ? 'Upcoming' : getTimeStatus(paginatedTasks[index - 1].current_date, paginatedTasks[index - 1].status);
                        })() : null;
                        const showGroupHeader = currentStatus !== prevStatus;

                        return (
                          <Fragment key={task.id}>
                            {showGroupHeader && !showHistory && (
                              <tr className="bg-slate-100/60 border-y border-slate-200/60">
                                <td colSpan={tableHeaders.length + 6} className="px-3.5 py-2">
                                  <div className="flex items-center gap-2">
                                    <div className={`w-2 h-2 rounded-full ${currentStatus === 'Active' ? 'bg-emerald-500' : currentStatus === 'Upcoming' ? 'bg-sky-500' : 'bg-rose-500'}`}></div>
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                                      {currentStatus} Tasks
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            )}
                            <tr className="hover:bg-slate-50/80 transition-colors align-middle border-b border-slate-100">
                              {!showHistory && (
                                <td className="px-3.5 py-3 whitespace-nowrap">
                                  <input
                                    type="checkbox"
                                    checked={selectedItems.has(task.id)}
                                    onChange={(e) => handleSelectItem(task.id, e.target.checked)}
                                    disabled={!isModifyAllowed || (() => {
                                      const role = (userRole || (typeof localStorage !== 'undefined' ? localStorage.getItem('role') || localStorage.getItem('currentUserRole') : '') || "").toLowerCase().trim();
                                      const isAdmin = role === "admin" || role === "superadmin" || role === "masteradmin" || role === "hod";
                                      const isAssignedByMe = !isAdmin && role === "manager" && task.manager_name === username && task.name !== username;
                                      return ds === "UPCOMING" || isAssignedByMe;
                                    })()}
                                    className="h-4 w-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                  />
                                </td>
                              )}
                              {tableHeaders.map((header) => (
                                <td key={header.id} className={`px-3.5 py-3 text-xs text-slate-700 ${header.id === 'task_description' ? 'min-w-[200px] whitespace-normal' : 'whitespace-nowrap'}`}>
                                  {header.id === "current_date" ? (
                                    <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                                      <span className="font-semibold text-slate-800">{formatDate(task[header.id])}</span>
                                      {(task.start_time || task.task_assignments?.start_datetime) && (
                                        <span className="text-[11px] font-mono text-slate-400">
                                          {task.start_time ? formatTimeOnly(task.start_time) : formatTimeOnly(task.task_assignments.start_datetime)}
                                        </span>
                                      )}
                                    </div>
                                  ) : header.id === "id" ? (
                                    <span className="font-mono font-bold text-slate-900">#{task[header.id]}</span>
                                  ) : header.id === "duration" ? (
                                    <span className="font-mono text-slate-600 font-medium">{task[header.id] ? `${task[header.id]}m` : "—"}</span>
                                  ) : header.id === "submission_date" ? (
                                    formatDateWithTime(task[header.id])
                                  ) : header.id === "user_status" ? (
                                    renderUserStatus(task, formatDateWithTime)
                                  ) : header.id === "manager_status" ? (
                                    renderManagerStatus(task, formatDateWithTime)
                                  ) : header.id === "admin_status" ? (
                                    renderAdminStatus(task, formatDateWithTime)
                                  ) : header.id === "status" ? (
                                    (() => {
                                      const wStatus = (task.work_status || task.status || "").toUpperCase();
                                      if (wStatus === "REJECTED") return <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-rose-50 text-rose-700 border border-rose-200/80">Rejected</span>;
                                      const dynamicSt = getWorkTaskDynamicStatus(task, currentTime);
                                      if (dynamicSt === "APPROVED") return <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">Approved</span>;
                                      if (dynamicSt === "SUBMITTED") return <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-amber-50 text-amber-700 border border-amber-200/80">Pending Approval</span>;
                                      if (dynamicSt === "NOT_DONE") return <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-rose-50 text-rose-700 border border-rose-200/80">Not Done</span>;
                                      if (dynamicSt === "UPCOMING") {
                                        return (
                                          <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                            <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-sky-50 text-sky-700 border border-sky-200/80">Upcoming</span>
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-slate-50 text-slate-600 border border-slate-200/80">
                                              <Clock size={11} className="shrink-0 text-sky-600" />
                                              <span>Starts in {getWorkTaskTimeUntilStart(task, currentTime)}</span>
                                            </span>
                                          </div>
                                        );
                                      }
                                      return (
                                        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                          <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">Active</span>
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-rose-50 text-rose-600 border border-rose-200/80">
                                            <Clock size={11} className="shrink-0 animate-pulse text-rose-500" />
                                            <span>Expires in {getWorkTaskRemainingExpiry(task, currentTime)}</span>
                                          </span>
                                        </div>
                                      );
                                    })()
                                  ) : (header.id === 'name' || header.id === 'manager_name') ? (
                                    <span className="font-semibold text-slate-900">{task[header.id] || "—"}</span>
                                  ) : (header.id === 'shop_name' || header.id === 'department') ? (
                                    <span className="font-medium text-slate-700">{task[header.id] || "—"}</span>
                                  ) : header.id === 'task_description' ? (
                                    <div className="max-w-xs md:max-w-md">
                                      <RenderDescription text={task[header.id]} audioUrl={task.audio_url} instructionUrl={task.instruction_attachment_url} instructionType={task.instruction_attachment_type} />
                                    </div>
                                  ) : isAudioUrl(task[header.id]) ? (
                                    <AudioPlayer url={task[header.id]} />
                                  ) : (
                                    task[header.id] || "—"
                                  )}
                                </td>
                              ))}
                              {!showHistory && (
                                <>
                                  <td className="px-3.5 py-3 whitespace-nowrap">
                                    <input
                                      type="text"
                                      placeholder="Enter remarks"
                                      value={remarksData[task.id] || ""}
                                      onChange={(e) => setRemarksData((prev) => ({ ...prev, [task.id]: e.target.value }))}
                                      className="w-full min-w-[130px] h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none text-xs text-slate-800 disabled:opacity-40 transition-colors"
                                      disabled={!isModifyAllowed || !selectedItems.has(task.id)}
                                    />
                                  </td>
                                  <td className="px-3.5 py-3 whitespace-nowrap">
                                    <div className="flex items-center gap-2">
                                      {imagePreviews[task.id] && (
                                        <div className="relative w-8 h-8 shrink-0 group">
                                          <img
                                            src={imagePreviews[task.id]}
                                            className="w-full h-full object-cover rounded-md border border-slate-200 shadow-2xs"
                                            alt="Preview"
                                          />
                                          <button
                                            onClick={() => {
                                              URL.revokeObjectURL(imagePreviews[task.id]);
                                              setImagePreviews(prev => {
                                                const next = { ...prev };
                                                delete next[task.id];
                                                return next;
                                              });
                                              setUploadedImages(prev => {
                                                const next = { ...prev };
                                                delete next[task.id];
                                                return next;
                                              });
                                            }}
                                            className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                          >
                                            <X size={10} />
                                          </button>
                                        </div>
                                      )}
                                      <label className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${selectedItems.has(task.id) ? "bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100 border-indigo-100" : "bg-slate-50 text-slate-400 border-slate-200/60 cursor-not-allowed"}`}>
                                        <Camera className="h-3.5 w-3.5" />
                                        <span>
                                          {uploadedImages[task.id]
                                            ? "Retake"
                                            : (task.proof_required || task.task_assignments?.master_work_tasks?.proof_required || task.master_work_tasks?.proof_required || task.require_attachment || task.attachment)
                                            ? <span>Photo <span className="text-rose-500 font-bold">*</span></span>
                                            : "Photo"}
                                        </span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          capture="environment"
                                          className="hidden"
                                          onChange={(e) => handleImageUpload(task.id, e)}
                                          disabled={!isModifyAllowed || !selectedItems.has(task.id)}
                                        />
                                      </label>
                                    </div>
                                  </td>
                                </>
                              )}
                              {showHistory && (
                                <>
                                  <td className="px-3 sm:px-6 py-3 sm:py-4 text-sm text-gray-800 max-w-xs truncate">
                                    <RenderDescription text={task.remark || task.remarks} audioUrl={task.audio_url} instructionUrl={task.instruction_attachment_url} instructionType={task.instruction_attachment_type} />
                                  </td>
                                  <td className="px-3 sm:px-6 py-3 sm:py-4 whitespace-nowrap text-sm text-gray-800">
                                    {task.image || task.uploaded_image_url || task.image_url ? (
                                      <a href={task.image || task.uploaded_image_url || task.image_url} target="_blank" rel="noopener noreferrer" className="text-purple-600 hover:underline">View</a>
                                    ) : "—"}
                                  </td>
                                </>
                              )}
                            </tr>
                          </Fragment>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={tableHeaders.length + 6} className="px-6 py-20 text-center">
                          <div className="flex flex-col items-center justify-center max-w-sm mx-auto text-center">
                            <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-2 border border-slate-200/60">
                              <Search size={22} />
                            </div>
                            <h3 className="text-sm font-bold text-slate-800">No {showHistory ? "history records" : "tasks"} found</h3>
                            <p className="text-xs text-slate-500 mt-1">
                              {debouncedSearchTerm
                                ? `No tasks matching "${debouncedSearchTerm}". Try different search terms.`
                                : shopFilter !== "all"
                                ? `No tasks found for ${shopFilter} under current filters.`
                                : "All assigned tasks are up to date."}
                            </p>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile view Toolbar */}
              {!showHistory && (
                <div className="md:hidden sticky top-[header_height] z-30 transition-all duration-300">
                  <div className="bg-white border-b border-gray-100 px-4 py-3 flex items-center justify-between shadow-sm">
                    <div className="flex items-center gap-3">
                      <div className="relative flex items-center">
                        <input
                          type="checkbox"
                          checked={(() => {
                            const submittableTasks = filteredPendingTasks.filter(t => {
                              const role = (userRole || (typeof localStorage !== 'undefined' ? localStorage.getItem('role') || localStorage.getItem('currentUserRole') : '') || "").toLowerCase().trim();
                              const isAdmin = role === "admin" || role === "superadmin" || role === "masteradmin" || role === "hod";
                              const isAssignedByMe = !isAdmin && role === "manager" && t.manager_name === username && t.name !== username;
                              const tDs = getWorkTaskDynamicStatus(t, currentTime);
                              return tDs !== "UPCOMING" && !isAssignedByMe;
                            });
                            return submittableTasks.length > 0 && submittableTasks.every(t => selectedItems.has(t.id));
                          })()}
                          onChange={handleSelectAll}
                          disabled={!isModifyAllowed}
                          className="h-5 w-5 text-purple-600 border-gray-300 rounded focus:ring-purple-500 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        />
                      </div>
                      <span className="text-sm font-black text-gray-700 uppercase tracking-tight">Select All Tasks</span>
                    </div>

                    {selectedItems.size > 0 && (
                      <button
                        onClick={() => { setSelectedItems(new Set()); setRemarksData({}); setUploadedImages({}); setStatusData({}); }}
                        className="text-[10px] font-black text-red-500 uppercase tracking-widest hover:text-red-700 transition-colors"
                      >
                        Clear Selection
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Mobile view Cards */}
              <div className="md:hidden space-y-4 p-4 bg-gray-50/50 pb-24">
                {paginatedTasks.length > 0 ? (
                  paginatedTasks.map((task, index) => {
                    const ds = getWorkTaskDynamicStatus(task, currentTime);
                    const currentStatus = ds === 'ACTIVE' ? 'Active' : ds === 'UPCOMING' ? 'Upcoming' : getTimeStatus(task.current_date, task.status);
                    const prevStatus = index > 0 ? (() => {
                      const pDs = getWorkTaskDynamicStatus(paginatedTasks[index - 1], currentTime);
                      return pDs === 'ACTIVE' ? 'Active' : pDs === 'UPCOMING' ? 'Upcoming' : getTimeStatus(paginatedTasks[index - 1].current_date, paginatedTasks[index - 1].status);
                    })() : null;
                    const showGroupHeader = currentStatus !== prevStatus;

                    return (
                      <Fragment key={task.id}>
                        {showGroupHeader && !showHistory && (
                          <div className="pt-2 pb-1 px-1">
                            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 flex items-center gap-2">
                              <div className={`w-1 h-1 rounded-full ${currentStatus === 'Active' ? 'bg-green-500' : currentStatus === 'Upcoming' ? 'bg-blue-500' : 'bg-red-500'}`}></div>
                              {currentStatus} Tasks
                            </span>
                          </div>
                        )}
                        <div className="bg-white rounded-xl border border-purple-100 shadow-sm overflow-hidden">
                          {/* Card Header */}
                          <div className="bg-purple-50/50 px-4 py-3 border-b border-purple-100 flex justify-between items-center">
                            <div className="flex items-center gap-2">
                              {!showHistory && (
                                <input
                                  type="checkbox"
                                  checked={selectedItems.has(task.id)}
                                  onChange={(e) => handleSelectItem(task.id, e.target.checked)}
                                  disabled={!isModifyAllowed || (() => {
                                    const role = (userRole || (typeof localStorage !== 'undefined' ? localStorage.getItem('role') || localStorage.getItem('currentUserRole') : '') || "").toLowerCase().trim();
                                    const isAdmin = role === "admin" || role === "superadmin" || role === "masteradmin" || role === "hod";
                                    const isAssignedByMe = !isAdmin && role === "manager" && task.manager_name === username && task.name !== username;
                                    return ds === "UPCOMING" || isAssignedByMe;
                                  })()}
                                  className="h-4 w-4 text-purple-600 border-gray-300 rounded focus:ring-purple-500 disabled:opacity-30 disabled:cursor-not-allowed"
                                />
                              )}
                              <span className="text-xs font-bold text-purple-800 uppercase tracking-wider">#{task.id}</span>
                            </div>
                            <span className={`px-2 py-0.5 inline-flex text-[10px] leading-5 font-semibold rounded-full ${ds === 'ACTIVE' ? 'bg-green-100 text-green-800' : ds === 'UPCOMING' ? 'bg-blue-100 text-blue-800' : 'bg-red-100 text-red-800'}`}>
                              {ds === 'ACTIVE' ? 'Active' : ds === 'UPCOMING' ? 'Upcoming' : 'Not Done'}
                            </span>
                          </div>

                          {/* Card Body */}
                          <div className="p-4 space-y-3">
                            <div className="space-y-1">
                              <p className="text-[10px] text-gray-400 uppercase font-semibold">Description</p>
                              <div className="text-sm text-gray-800">
                                <RenderDescription text={task.task_description} audioUrl={task.audio_url} instructionUrl={task.instruction_attachment_url} instructionType={task.instruction_attachment_type} />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                              <div className="space-y-1">
                                <p className="text-[10px] text-gray-400 uppercase font-semibold">Employee</p>
                                <p className="text-sm font-bold text-gray-900">{task.name || "—"}</p>
                              </div>
                              {showHistory ? (
                                <div className="space-y-2 col-span-2 border-t border-gray-100 pt-2">
                                  {(() => {
                                    const role = (userRole || "").toLowerCase();
                                    if (role === "admin") {
                                      return (
                                        <div className="grid grid-cols-3 gap-2">
                                          <div className="space-y-0.5">
                                            <p className="text-[9px] text-gray-400 uppercase font-semibold">Employee Task</p>
                                            <div>{renderUserStatus(task, formatDateWithTime)}</div>
                                          </div>
                                          <div className="space-y-0.5">
                                            <p className="text-[9px] text-gray-400 uppercase font-semibold">Manager Approval</p>
                                            <div>{renderManagerStatus(task, formatDateWithTime)}</div>
                                          </div>
                                          <div className="space-y-0.5">
                                            <p className="text-[9px] text-gray-400 uppercase font-semibold">Admin Approval</p>
                                            <div>{renderAdminStatus(task)}</div>
                                          </div>
                                        </div>
                                      );
                                    } else if (role === "manager") {
                                      return (
                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-0.5">
                                            <p className="text-[9px] text-gray-400 uppercase font-semibold">Employee Task</p>
                                            <div>{renderUserStatus(task, formatDateWithTime)}</div>
                                          </div>
                                          <div className="space-y-0.5">
                                            <p className="text-[9px] text-gray-400 uppercase font-semibold">Manager Approval</p>
                                            <div>{renderManagerStatus(task, formatDateWithTime)}</div>
                                          </div>
                                        </div>
                                      );
                                    } else {
                                      return (
                                        <div className="space-y-0.5">
                                          <p className="text-[9px] text-gray-400 uppercase font-semibold">Task Status</p>
                                          <div>{renderUserStatus(task, formatDateWithTime)}</div>
                                        </div>
                                      );
                                    }
                                  })()}
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  <p className="text-[10px] text-gray-400 uppercase font-semibold">Status</p>
                                  <div className="text-sm">
                                    {(() => {
                                      const wStatus = (task.work_status || task.status || "").toUpperCase();
                                      if (wStatus === "REJECTED") return <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-red-100 text-red-800">Rejected</span>;
                                      const ds = getWorkTaskDynamicStatus(task, currentTime);
                                      if (ds === "APPROVED") return <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800">Approved</span>;
                                      if (ds === "SUBMITTED") return <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-orange-100 text-orange-800">Pending Approval</span>;
                                      if (ds === "NOT_DONE") return <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-red-50 text-red-500">Not Done</span>;
                                      if (ds === "UPCOMING") {
                                        return (
                                          <div className="inline-flex items-center gap-1.5 flex-wrap">
                                            <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-sky-50 text-sky-700 border border-sky-200/80">Upcoming</span>
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-slate-50 text-slate-600 border border-slate-200/80">
                                              <Clock size={11} className="shrink-0 text-sky-600" />
                                              <span>Starts in {getWorkTaskTimeUntilStart(task, currentTime)}</span>
                                            </span>
                                          </div>
                                        );
                                      }
                                      return (
                                        <div className="inline-flex items-center gap-1.5 flex-wrap">
                                          <span className="px-2.5 py-0.5 inline-flex text-[11px] font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">Active</span>
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-rose-50 text-rose-600 border border-rose-200/80">
                                            <Clock size={11} className="shrink-0 animate-pulse text-rose-500" />
                                            <span>Expires in {getWorkTaskRemainingExpiry(task, currentTime)}</span>
                                          </span>
                                        </div>
                                      );
                                    })()}
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="grid grid-cols-2 gap-4 pt-1 border-t border-gray-50">
                              <div className="space-y-1">
                                <p className="text-[10px] text-gray-400 uppercase font-semibold">Planned Date</p>
                                <p className="text-sm font-bold text-purple-700">
                                  {formatDate(task.current_date)}
                                  {task.task_assignments?.start_datetime && (
                                    <span className="text-xs text-gray-500 font-normal block">{formatTimeOnly(task.task_assignments.start_datetime)}</span>
                                  )}
                                </p>
                              </div>
                              {task.manager_name && (
                                <div className="space-y-1">
                                  <p className="text-[10px] text-gray-400 uppercase font-semibold">Manager</p>
                                  <p className="text-sm text-gray-800 text-[11px] font-bold">{task.manager_name}</p>
                                </div>
                              )}
                              {(task.shop || task.shop_name) && (
                                <div className="space-y-1">
                                  <p className="text-[10px] text-gray-400 uppercase font-semibold">Shop</p>
                                  <p className="text-sm text-gray-800 uppercase text-[11px] font-bold">{task.shop || task.shop_name}</p>
                                </div>
                              )}
                              {task.department && (
                                <div className="space-y-1">
                                  <p className="text-[10px] text-gray-400 uppercase font-semibold">Department</p>
                                  <p className="text-sm text-gray-800 uppercase text-[11px] font-bold">{task.department}</p>
                                </div>
                              )}
                            </div>

                            {!showHistory && (
                              <div className="pt-2 space-y-3 border-t border-gray-50">
                                <div className="space-y-1">
                                  <p className="text-[10px] text-gray-400 uppercase font-semibold">Remarks</p>
                                  <input
                                    type="text"
                                    placeholder="Enter remarks"
                                    value={remarksData[task.id] || ""}
                                    onChange={(e) => setRemarksData((prev) => ({ ...prev, [task.id]: e.target.value }))}
                                    disabled={!isModifyAllowed || !selectedItems.has(task.id)}
                                    className="w-full text-xs border-gray-200 rounded-md py-1.5 px-3 focus:outline-none focus:ring-1 focus:ring-purple-400 disabled:opacity-50"
                                  />
                                </div>
                                <div className="flex flex-col gap-3">
                                  {imagePreviews[task.id] && (
                                    <div className="relative w-full h-32 rounded-lg border-2 border-dashed border-purple-200 bg-purple-50/30 flex items-center justify-center overflow-hidden">
                                      <img src={imagePreviews[task.id]} className="w-full h-full object-contain" alt="Preview" />
                                      <button
                                        onClick={() => {
                                          URL.revokeObjectURL(imagePreviews[task.id]);
                                          setImagePreviews(prev => {
                                            const next = { ...prev };
                                            delete next[task.id];
                                            return next;
                                          });
                                          setUploadedImages(prev => {
                                            const next = { ...prev };
                                            delete next[task.id];
                                            return next;
                                          });
                                        }}
                                        className="absolute top-2 right-2 bg-red-500/80 backdrop-blur-sm text-white rounded-full p-1 shadow-lg hover:bg-red-600 transition-colors"
                                      >
                                        <X size={14} />
                                      </button>
                                    </div>
                                  )}
                                  <div className="flex gap-2">
                                    <label className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-md border text-xs font-medium transition-all ${selectedItems.has(task.id) ? "border-cyan-200 bg-cyan-50 text-cyan-500 active:scale-95" : "border-gray-100 bg-gray-50 text-gray-400 grayscale"}`}>
                                      <Camera className="h-3.5 w-3.5" />
                                      <span>
                                         {uploadedImages[task.id]
                                           ? "Retake"
                                           : (task.proof_required || task.task_assignments?.master_work_tasks?.proof_required || task.master_work_tasks?.proof_required || task.require_attachment || task.attachment)
                                           ? <span>Photo <span className="text-red-500 font-bold">*</span></span>
                                           : "Photo"}
                                      </span>
                                      <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => handleImageUpload(task.id, e)} disabled={!isModifyAllowed || !selectedItems.has(task.id)} />
                                    </label>
                                  </div>
                                </div>
                              </div>
                            )}

                            {showHistory && (task.image || task.uploaded_image_url || task.image_url) && (
                              <div className="pt-2 border-t border-gray-50">
                                <p className="text-[10px] text-gray-400 uppercase font-semibold mb-2">Attachments</p>
                                <div className="flex flex-wrap gap-3">
                                  {(task.image || task.uploaded_image_url || task.image_url) && (
                                    <div className="flex flex-col gap-1">
                                      <span className="text-[10px] text-gray-500 font-medium">Work Photo</span>
                                      <img
                                        src={task.image || task.uploaded_image_url || task.image_url}
                                        alt="Work"
                                        className="w-24 h-24 object-cover rounded-lg border-2 border-purple-100 shadow-sm cursor-zoom-in"
                                        onClick={() => setLightboxImage({ url: task.image || task.uploaded_image_url || task.image_url, name: "Work Photo" })}
                                      />
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </Fragment>
                    );
                  })
                ) : (
                  <div className="text-center py-20 bg-white rounded-xl border border-dashed border-gray-200">
                    <Search size={40} className="text-gray-200 mx-auto mb-3" />
                    <p className="text-gray-400 text-sm">No tasks found.</p>
                  </div>
                )}
              </div>

              {/* Mobile Floating Submit Bar */}
              {!showHistory && isModifyAllowed && selectedItems.size > 0 && (
                <div className="md:hidden fixed bottom-6 left-4 right-4 z-40 animate-in slide-in-from-bottom-8 duration-500">
                  <div className="bg-white rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.2)] border border-purple-100 p-2 overflow-hidden">
                    <div className="flex items-center justify-between">
                      <div className="pl-4">
                        <p className="text-[10px] font-black text-purple-600 uppercase tracking-[0.2em] mb-0.5">Ready to Submit</p>
                        <p className="text-xs font-bold text-gray-500">{selectedItems.size} task{selectedItems.size !== 1 ? 's' : ''} selected</p>
                      </div>
                      <button
                        onClick={handleSubmit}
                        disabled={isSubmitting}
                        className="px-8 py-3 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white text-sm font-black rounded-xl shadow-lg shadow-purple-200 transition-all active:scale-95 flex items-center gap-2"
                      >
                        {isSubmitting ? (
                          <><Loader2 className="w-4 h-4 animate-spin" /> Submitting</>
                        ) : (
                          <><CheckCircle2 className="w-4 h-4" /> Submit Now</>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Infinite Scroll Sentinel */}
              {paginatedTasks.length > 0 && (
                <div ref={loadingRef} className="flex flex-col items-center justify-center py-8 text-gray-500 text-sm w-full">
                  {hasMore ? (
                    <div className="flex items-center space-x-3 bg-white px-6 py-3 rounded-full shadow-sm border border-gray-100">
                      <div className="w-5 h-5 border-2 border-purple-600 border-t-transparent rounded-full animate-spin"></div>
                      <span className="font-medium text-gray-600">Loading more tasks...</span>
                    </div>
                  ) : (
                    <span className="bg-gray-50 text-gray-400 px-4 py-2 rounded-full font-medium text-xs">All tasks loaded.</span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
};

export default WorkTasksTab;
