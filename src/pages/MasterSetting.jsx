import React, { useEffect, useState, useMemo, useRef } from "react";
import { useLocation, Navigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Search,
  Eye,
  EyeOff,
  Edit3,
  Save,
  X,
  ShieldCheck,
  RefreshCw,
  Code,
  Key,
  UserCheck,
  Plus,
  Trash2,
  UserPlus,
  Building,
  AlertCircle,
  CheckCircle2,
  Lock,
  Columns,
  ChevronDown,
  Check,
  ShieldAlert,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { showConfirm } from "../context/DialogContext";
import { fetchPlaceForShop } from "../utils/shopLocation";
import { useAuth } from "../context/AuthContext";
import JoiningCompany from "../systems/hr/pages/JoiningCompany";
import CounterManagement from "./CounterManagement";
import ExpensesManagement from "./ExpensesManagement";
import ShopVisitSettings from "./ShopVisitSettings";
import SchemeMasterSettings from "./SchemeMasterSettings";

// Systems and standard page modules in Drinqkart Master App
const AVAILABLE_SYSTEMS = [
  {
    id: "checklist",
    name: "Checklist Delegation",
    sections: [
      {
        title: "CHECKLIST DELEGATION MODULES",
        pages: [
          "Dashboard",
          "Announcements",
          "Quick Task",
          "Master Work",
          "Assign Task",
          "Work Records",
          "Delegation",
          "Task",
          "Calendar",
          "Working Day Calendar",
          "MIS Report",
          "Admin Approval",
          "Users Management",
          "Settings",
        ],
      },
    ],
  },
  {
    id: "hr",
    name: "HR System",
    sections: [
      {
        title: "HR SYSTEM MODULES",
        pages: [
          "Dashboard",
          "Employee Learning",
          "Employees",
          "Joining shop",
          "Leave Management",
          "Holiday",
          "Daily Attendance",
          "Payroll",
          "Roster",
          "Admin advanced",
        ],
      },
    ],
  },
  {
    id: "inventory",
    name: "SNACKS INVENTRY",
    sections: [
      {
        title: "DAILY ENTRY DASHBOARD & FORMS",
        pages: [
          "Daily Entry Dashboard Logs",
          "Purchase Form Entry",
          "Closing Stock Form Entry",
          "Cash Tally Form Entry",
        ],
      },
      {
        title: "STOCK LEDGER & AUDITS",
        pages: [
          "Table View",
          "Reports & Charts",
          "Purchase Items",
          "Sales History",
          "Current Stock Details",
          "Manager Report",
          "Required Snacks",
        ],
      },
      {
        title: "MASTER CATALOG DIRECTORY",
        pages: ["Master Items", "Vendors Directory"],
      },
      {
        title: "USER MANAGEMENT",
        pages: ["Users Management"],
      },
    ],
  },
  {
    id: "petty-cash",
    name: "Petty Cash",
    sections: [
      {
        title: "PETTY CASH MODULES",
        pages: [
          "Form Entry",
          "Cash Tally Counter",
          "Financial Reports",
          "Bank Audit",
        ],
      },
    ],
  },
  {
    id: "purchase",
    name: "Purchase System",
    sections: [
      {
        title: "OVERVIEW",
        pages: ["Dashboard", "Purchase Report"],
      },
      {
        title: "PROCUREMENT",
        pages: ["Indent", "Approval", "PO", "PO History", "Orders Pipeline"],
      },
      {
        title: "VERIFICATION",
        pages: ["Trader", "Transporter", "Receiving"],
      },
      {
        title: "ADMIN",
        pages: ["Settings"],
      },
    ],
  },
  {
    id: "whatsapp",
    name: "WhatsApp Broadcast",
  },
  {
    id: "business-overview",
    name: "Business overview",
    sections: [
      {
        title: "BUSINESS OVERVIEW MODULES",
        pages: ["Scheme Discussions", "Trader Invoices", "Shop Visit", "Margin Report", "Master Margin"],
      },
      {
        title: "FEEDBACK MODULE",
        pages: [
          "Customer Feedback",
          "Assigned Complaints",
          "Complaint Resolution",
        ],
      },
      {
        title: "HELP CENTER MODULE",
        pages: ["All Tickets", "Follow-Up", "Completed"],
      },
      {
        title: "GIFT STOCK MODULE",
        pages: [
          "Dashboard",
          "Stock In",
          "Stock Out",
          "Current Stock",
          "Item Master",
          "Trader Master",
        ],
      },
      {
        title: "DOCUMENT MANAGER MODULE",
        pages: [
          "Dashboard",
          "All Documents",
          "Add Document",
          "Renewal Tracker",
          "Shared History",
          "Masters & Setup",
          "Document Manager",
        ],
      },
    ],
  },
  {
    id: "master-setting",
    name: "Master settings",
    sections: [
      {
        title: "MASTER SETTINGS ACCESS",
        pages: [
          "User & System Access",
          "Shop",
          "Counter",
          "Expenses",
          "Shop Visit Checklist",
          "Scheme Master",
        ],
      },
    ],
  },
  {
    id: "sale-analytics",
    name: "Sale Analytics",
    sections: [
      {
        title: "SALES & STOCK ANALYTICS",
        pages: ["Dashboard"],
      },
    ],
  },
  {
    id: "stock-report",
    name: "IMS Liquor",
    sections: [
      {
        title: "STOCK BALANCE MANAGEMENT",
        pages: ["Stock Balance Sheet", "Valuation Report", "Current Stock", "Stock Report", "Stock Report 2", "Not Sold Stock", "Req Stock Report", "BIO order dashboard"],
      },
    ],
  },
  {
    id: "system-training",
    name: "System Training Videos",
    sections: [
      {
        title: "SYSTEM TRAINING PAGES ACCESS",
        pages: [
          "Checklist Delegation",
          "HR System",
          "SNACKS INVENTRY",
          "Petty Cash",
          "Purchase System",
          "Master Setting",
          "WhatsApp Broadcast",
          "Business overview",
          "IMS Liquor",
          "Sale Analytics",
        ],
      },
    ],
  },
];

// Helper to generate full modify permissions for all systems and pages
const getAllModifyPermissions = () => {
  const perms = {};
  AVAILABLE_SYSTEMS.forEach((sys) => {
    if (sys.id === "whatsapp") {
      perms["whatsapp"] = "whatsapp";
      return;
    }
    const pages = sys.sections
      ? sys.sections.flatMap((s) => s.pages)
      : sys.pages || [];
    if (pages.length > 0) {
      pages.forEach((p) => {
        const k = `${sys.id}.${p}.modify`;
        perms[k] = k;
      });
    } else {
      const k = `${sys.id}.modify`;
      perms[k] = k;
    }
  });
  return perms;
};

export default function MasterSetting() {
  const { user: currentUserObj, refreshUser } = useAuth();
  const [users, setUsers] = useState([]);

  const currentRole = (currentUserObj?.role || "").toLowerCase().trim();
  const currentUserName = (
    currentUserObj?.user_name ||
    currentUserObj?.username ||
    ""
  )
    .toLowerCase()
    .trim();

  // Superadmin check: role is superadmin or masteradmin
  const isSuperadmin =
    currentRole === "superadmin" ||
    currentRole === "masteradmin";

  const isHod = currentRole === "hod";
  const isShopAdmin = currentRole === "admin" && !isSuperadmin;

  // Determine if logged-in user has modify access vs view-only access on Master Settings
  const isMasterSettingModifyAllowed = useMemo(() => {
    if (!currentUserObj) return false;
    if (isSuperadmin) return true;

    let masterAccess = [];
    const rawVal =
      currentUserObj.master_user_system_page_access ||
      localStorage.getItem("master_user_system_page_access");
    let parsed = rawVal;
    if (typeof rawVal === "string") {
      try {
        parsed = JSON.parse(rawVal);
      } catch (e) {
        parsed = [];
      }
    }
    if (Array.isArray(parsed)) {
      masterAccess = parsed;
    } else if (parsed && typeof parsed === "object") {
      masterAccess = Object.keys(parsed);
    }

    if (masterAccess.length > 0) {
      return masterAccess.some((item) => {
        if (typeof item !== "string") return false;
        const itemLower = item.toLowerCase().trim();
        return (
          itemLower === "master-setting.user & system access.modify" ||
          itemLower === "master-setting.master setting.modify" ||
          itemLower === "master_setting.user & system access.modify" ||
          itemLower === "master_setting.master setting.modify" ||
          itemLower === "master-setting.modify" ||
          itemLower === "master_setting.modify"
        );
      });
    }

    // Default when no custom masterAccess is configured: HOD and Shop Admin have modify access
    return isHod || isShopAdmin;
  }, [currentUserObj, isSuperadmin, isHod, isShopAdmin]);

  // Assigned shops for shop-scoped admin
  const userAssignedShops = useMemo(() => {
    if (isSuperadmin || isHod) return [];
    const rawSources = [
      currentUserObj?.shop_name,
      currentUserObj?.user_access,
      currentUserObj?.shops,
      currentUserObj?.shop,
      currentUserObj?.assigned_shops,
      localStorage.getItem("shop_name"),
      localStorage.getItem("user_access"),
      localStorage.getItem("shop"),
      localStorage.getItem("assigned_shops"),
    ];
    const assigned = [];
    rawSources.forEach((raw) => {
      if (!raw) return;
      let val = raw;
      if (
        typeof raw === "string" &&
        (raw.trim().startsWith("[") || raw.trim().startsWith("{"))
      ) {
        try {
          val = JSON.parse(raw);
        } catch (e) {
          val = raw;
        }
      }
      if (Array.isArray(val)) {
        val.forEach((s) => {
          if (
            typeof s === "string" &&
            s.trim() &&
            s.trim().toLowerCase() !== "all" &&
            s.trim().toLowerCase() !== "n/a"
          ) {
            assigned.push(s.trim());
          }
        });
      } else if (typeof val === "string") {
        val.split(",").forEach((s) => {
          const trimmed = s.trim();
          if (
            trimmed &&
            trimmed.toLowerCase() !== "all" &&
            trimmed.toLowerCase() !== "n/a"
          ) {
            assigned.push(trimmed);
          }
        });
      }
    });
    return [...new Set(assigned)];
  }, [currentUserObj, isSuperadmin, isHod]);

  // Active Superadmin account across the entire system (Dynamic Singleton Rule)
  const activeSuperadminUser = useMemo(() => {
    return users.find((u) => {
      const r = (u.role || "").toLowerCase().trim();
      return r === "superadmin" || r === "masteradmin";
    });
  }, [users]);

  // Role hierarchy numeric ranking (Level 1 User to Level 5 Superadmin)
  const getRoleRank = (role, userName = "") => {
    const r = (role || "").toLowerCase().trim();
    const u = (userName || "").toLowerCase().trim();
    if (r === "superadmin" || r === "masteradmin" || u === "masteradmin") return 5;
    if (r === "hod") return 4;
    if (r === "admin" || u === "admin") return 3;
    if (r === "manager") return 2;
    return 1;
  };

  // Determine whether current user can edit a specific account
  const canEditThisUser = (targetUser) => {
    if (!isMasterSettingModifyAllowed) return false;
    if (isSuperadmin) return true;

    const targetRank = getRoleRank(
      targetUser?.role,
      targetUser?.user_name || targetUser?.username
    );

    // Active Superadmin cannot be edited or demoted by anyone except Superadmin
    if (targetRank === 5) return false;

    // HOD can edit Admin, Manager, User across all shops
    if (isHod) return targetRank < 4;

    // Shop Admin can only edit Manager and User in their assigned shop(s)
    if (isShopAdmin) {
      if (targetRank >= 3) return false;
      if (userAssignedShops.length === 0) return false;

      const targetShopSources = [
        targetUser?.shop_name,
        targetUser?.user_access,
        targetUser?.shop,
        targetUser?.shops,
        targetUser?.assigned_shops,
      ];
      const targetShops = [];
      targetShopSources.forEach((raw) => {
        if (!raw) return;
        let val = raw;
        if (
          typeof raw === "string" &&
          (raw.trim().startsWith("[") || raw.trim().startsWith("{"))
        ) {
          try {
            val = JSON.parse(raw);
          } catch (e) {
            val = raw;
          }
        }
        if (Array.isArray(val)) {
          val.forEach((s) => {
            if (typeof s === "string" && s.trim()) {
              targetShops.push(s.trim().toLowerCase());
            }
          });
        } else if (typeof val === "string") {
          val.split(",").forEach((s) => {
            if (s.trim()) {
              targetShops.push(s.trim().toLowerCase());
            }
          });
        }
      });

      return userAssignedShops.some((as) => {
        const asLower = as.toLowerCase().trim();
        return targetShops.some(
          (ts) => ts === asLower || ts.includes(asLower) || asLower.includes(ts)
        );
      });
    }

    return false;
  };

  // Determine whether current user can delete a specific account
  const canDeleteThisUser = (targetUser) => {
    if (!isMasterSettingModifyAllowed) return false;

    const targetRank = getRoleRank(
      targetUser?.role,
      targetUser?.user_name || targetUser?.username
    );

    // Active Superadmin CAN NEVER be deleted by anyone!
    if (targetRank === 5) return false;

    if (isSuperadmin) return true;

    // HOD can delete Admin, Manager, User across all shops
    if (isHod) return targetRank < 4;

    // Shop Admin can only delete Manager and User in their assigned shop(s)
    if (isShopAdmin) {
      if (targetRank >= 3) return false;
      if (userAssignedShops.length === 0) return false;

      const targetShopSources = [
        targetUser?.shop_name,
        targetUser?.user_access,
        targetUser?.shop,
        targetUser?.shops,
        targetUser?.assigned_shops,
      ];
      const targetShops = [];
      targetShopSources.forEach((raw) => {
        if (!raw) return;
        let val = raw;
        if (
          typeof raw === "string" &&
          (raw.trim().startsWith("[") || raw.trim().startsWith("{"))
        ) {
          try {
            val = JSON.parse(raw);
          } catch (e) {
            val = raw;
          }
        }
        if (Array.isArray(val)) {
          val.forEach((s) => {
            if (typeof s === "string" && s.trim()) {
              targetShops.push(s.trim().toLowerCase());
            }
          });
        } else if (typeof val === "string") {
          val.split(",").forEach((s) => {
            if (s.trim()) {
              targetShops.push(s.trim().toLowerCase());
            }
          });
        }
      });

      return userAssignedShops.some((as) => {
        const asLower = as.toLowerCase().trim();
        return targetShops.some(
          (ts) => ts === asLower || ts.includes(asLower) || asLower.includes(ts)
        );
      });
    }

    return false;
  };
  const COLUMN_DEFINITIONS = [
    { key: "employee_id", label: "Employee ID" },
    { key: "emp_name", label: "Emp Name" },
    { key: "user_name", label: "User Name" },
    { key: "role", label: "Role" },
    { key: "shop_name", label: "Shop Name" },
    { key: "number", label: "Mobile Number" },
    { key: "password", label: "Password" },
    { key: "page_access", label: "Master System Page Access" },
    { key: "counter_access", label: "Master System Counter Access" },
  ];

  const [showColumnDropdown, setShowColumnDropdown] = useState(false);
  const columnDropdownRef = useRef(null);

  const [visibleColumns, setVisibleColumns] = useState([
    "employee_id",
    "emp_name",
    "user_name",
    "role",
    "shop_name",
    "number",
  ]);

  // Click outside listener for column selection dropdown
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        columnDropdownRef.current &&
        !columnDropdownRef.current.contains(event.target)
      ) {
        setShowColumnDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [shopFilter, setShopFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showPassword, setShowPassword] = useState({});
  const [toastMessage, setToastMessage] = useState(null);
  const [availableShops, setAvailableShops] = useState([]);
  const [availableCounters, setAvailableCounters] = useState([]);

  // Modal / Editing state
  const [editingUser, setEditingUser] = useState(null);
  const [userStatusInput, setUserStatusInput] = useState("active");
  const [usernameInput, setUsernameInput] = useState("");
  const [mobileInput, setMobileInput] = useState("");
  const [roleInput, setRoleInput] = useState("User");
  const [passwordInput, setPasswordInput] = useState("");
  const [primaryShopInput, setPrimaryShopInput] = useState(""); // Primary assigned shop (single shop)
  const [shopNameInput, setShopNameInput] = useState(""); // Multi-shop permissions access list (comma-separated)
  const [showShopAccessReminder, setShowShopAccessReminder] = useState(false);
  const [reminderShopName, setReminderShopName] = useState("");
  const [counterAccessInput, setCounterAccessInput] = useState([]);
  const [accessPermissions, setAccessPermissions] = useState({});
  const [collapsedSystemIds, setCollapsedSystemIds] = useState({}); // Auto-close OFF: all permission divs open by default
  const toggleSystemExpand = (sysId) => {
    setCollapsedSystemIds((prev) => ({
      ...prev,
      [sysId]: !prev[sysId],
    }));
  };

  // Set all pages in a single system to a specific permission level ('modify', 'view', 'none')
  const setSystemAllPagesLevel = (systemId, level) => {
    const sys = AVAILABLE_SYSTEMS.find((s) => s.id === systemId);
    if (!sys) return;

    const updated = { ...accessPermissions };
    const pagesToUpdate = [];

    if (sys.pages) pagesToUpdate.push(...sys.pages);
    if (sys.sections) {
      sys.sections.forEach((sec) => {
        if (sec.pages) pagesToUpdate.push(...sec.pages);
      });
    }

    if (systemId === "whatsapp") {
      if (level === "modify" || level === "view") {
        updated["whatsapp"] = "whatsapp";
      } else {
        delete updated["whatsapp"];
      }
    } else {
      pagesToUpdate.forEach((pg) => {
        const sysDash = systemId.toLowerCase();
        const sysUnder = sysDash.replace("-", "_");
        const pgLower = pg.toLowerCase().trim();

        // Remove existing keys for this page
        Object.keys(updated).forEach((k) => {
          const kLower = k.toLowerCase().trim();
          if (
            kLower === `${sysDash}.${pgLower}.modify` ||
            kLower === `${sysUnder}.${pgLower}.modify` ||
            kLower === `${sysDash}.${pgLower}.view` ||
            kLower === `${sysUnder}.${pgLower}.view` ||
            kLower === `${sysDash}.${pgLower}` ||
            kLower === `${sysUnder}.${pgLower}`
          ) {
            delete updated[k];
          }
        });

        if (level === "modify") {
          updated[`${sysDash}.${pgLower}.modify`] = `${sysDash}.${pgLower}.modify`;
        } else if (level === "view") {
          updated[`${sysDash}.${pgLower}.view`] = `${sysDash}.${pgLower}.view`;
        }
      });
    }

    setAccessPermissions(updated);
    setRawJsonText(JSON.stringify(Object.keys(updated), null, 2));
  };
  const [jsonMode, setJsonMode] = useState(false);
  const [rawJsonText, setRawJsonText] = useState("[]");
  const [jsonError, setJsonError] = useState("");
  const [saving, setSaving] = useState(false);

  // Quick Shop Edit State
  const [editingShopUser, setEditingShopUser] = useState(null);
  const [quickShopInput, setQuickShopInput] = useState("");
  const [savingShop, setSavingShop] = useState(false);

  const handleOpenQuickShopEdit = (user) => {
    if (!canEditThisUser(user)) {
      showToast("Action restricted: You cannot edit this user's shop.", "error");
      return;
    }
    setEditingShopUser(user);
    setQuickShopInput(user.shop_name || "");
  };

  // Dynamic roles available when editing a user
  const availableEditRoles = useMemo(() => {
    if (isShopAdmin) {
      return ["User", "Manager"];
    }
    const roles = ["User", "Manager", "Admin", "HOD"];
    const isTargetActiveSuperadmin =
      activeSuperadminUser &&
      editingUser &&
      (String(activeSuperadminUser.id) === String(editingUser.id) ||
        (activeSuperadminUser.user_name || activeSuperadminUser.username) ===
          (editingUser.user_name || editingUser.username));

    // Superadmin is assignable ONLY IF:
    // 1) The role is vacant (!activeSuperadminUser), OR
    // 2) The account currently being edited IS the active Superadmin
    if (!activeSuperadminUser || isTargetActiveSuperadmin) {
      roles.push("Superadmin");
    }
    return roles;
  }, [isShopAdmin, activeSuperadminUser, editingUser]);

  // Dynamic roles available when creating a new user
  const availableAddRoles = useMemo(() => {
    if (isShopAdmin) {
      return ["User", "Manager"];
    }
    const roles = ["User", "Manager", "Admin", "HOD"];
    if (!activeSuperadminUser) {
      roles.push("Superadmin");
    }
    return roles;
  }, [isShopAdmin, activeSuperadminUser]);

  // Selectable shops constrained to assigned shops for shop admins
  const selectableShops = useMemo(() => {
    if (isShopAdmin && userAssignedShops.length > 0) {
      const filtered = availableShops.filter((s) =>
        userAssignedShops.some((as) => as.toLowerCase() === s.toLowerCase())
      );
      return filtered.length > 0 ? filtered : userAssignedShops;
    }
    return availableShops;
  }, [availableShops, isShopAdmin, userAssignedShops]);

  const handleSaveQuickShop = async () => {
    if (!editingShopUser) return;
    setSavingShop(true);
    const shopVal = quickShopInput.trim() || null;
    try {
      const { error } = await supabase
        .from("users")
        .update({
          shop_name: shopVal,
        })
        .eq("id", editingShopUser.id);

      if (error) {
        showToast(`Failed to update shop name: ${error.message}`, "error");
      } else {
        // Sync to hr_management_employees by employee_id or name matching
        if (shopVal) {
          const empIdStr = (editingShopUser.employee_id || "")
            .toString()
            .trim();
          const userNameStr = (
            editingShopUser.user_name ||
            editingShopUser.username ||
            ""
          )
            .toString()
            .trim();
          let targetEmpId = null;

          if (empIdStr) {
            const { data } = await supabase
              .from("hr_management_employees")
              .select("employee_id")
              .eq("employee_id", empIdStr)
              .maybeSingle();
            if (data) targetEmpId = data.employee_id;
          }

          if (!targetEmpId && userNameStr) {
            const { data: allEmps } = await supabase
              .from("hr_management_employees")
              .select("employee_id, name_as_per_aadhar");
            if (allEmps && allEmps.length > 0) {
              const uClean = userNameStr
                .toLowerCase()
                .replace(/[^a-z0-9]/g, "");
              const matched = allEmps.find((e) => {
                const eNameClean = (e.name_as_per_aadhar || "")
                  .toLowerCase()
                  .replace(/[^a-z0-9]/g, "");
                return (
                  eNameClean &&
                  uClean &&
                  (eNameClean === uClean ||
                    eNameClean.startsWith(uClean) ||
                    uClean.startsWith(eNameClean))
                );
              });
              if (matched) targetEmpId = matched.employee_id;
            }
          }

          if (targetEmpId) {
            await supabase
              .from("hr_management_employees")
              .update({
                joining_company_name: shopVal,
                joining_place: await fetchPlaceForShop(supabase, shopVal),
              })
              .eq("employee_id", targetEmpId);
          }
        }

        showToast(
          `Shop name updated for ${editingShopUser.user_name || editingShopUser.username}!`,
          "success",
        );
        setEditingShopUser(null);
        fetchUsers();
      }
    } catch (err) {
      console.error("Shop update error:", err);
      showToast("Unexpected error updating shop name", "error");
    } finally {
      setSavingShop(false);
    }
  };

  // Add User State
  const [showAddModal, setShowAddModal] = useState(false);
  const [employeesList, setEmployeesList] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [empSearchInput, setEmpSearchInput] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [empStatus, setEmpStatus] = useState(null); // null | 'already_user' | 'not_found' | 'ready'
  const [existingUserInfo, setExistingUserInfo] = useState(null);

  const [newUserForm, setNewUserForm] = useState({
    employee_id: "",
    username: "",
    password: "",
    role: "user",
    email: "",
    shopName: "",
    can_self_assign: false,
    systemPreset: "purchase", // 'all', 'purchase', 'checklist', 'hr', 'inventory', 'petty-cash'
    counterAccess: [],
  });

  // Filter employees from hr_management_employees who are NOT present in the users table
  const unassignedEmployees = useMemo(() => {
    const existingUserEmpIds = new Set(
      users
        .map((u) => u.employee_id?.toString().trim().toLowerCase())
        .filter(Boolean),
    );

    return employeesList.filter((emp) => {
      const empId = emp.employee_id?.toString().trim().toLowerCase();
      if (!empId || existingUserEmpIds.has(empId)) return false;

      // If shop admin, only show employees of their assigned shop
      if (isShopAdmin && userAssignedShops.length > 0) {
        const empShop = (emp.joining_company_name || "").toLowerCase().trim();
        return userAssignedShops.some(
          (as) => as.toLowerCase().trim() === empShop,
        );
      }
      return true;
    });
  }, [employeesList, users, isShopAdmin, userAssignedShops]);

  const showToast = (msg, type = "info") => {
    setToastMessage({ msg, type });
    setTimeout(() => setToastMessage(null), 3000);
  };

  // Fetch employees list from hr_management_employees table
  const fetchEmployeesList = async () => {
    setLoadingEmployees(true);
    try {
      let q = supabase
        .from("hr_management_employees")
        .select("*")
        .order("name_as_per_aadhar", { ascending: true });

      if (isShopAdmin && userAssignedShops.length > 0) {
        q = q.in("joining_company_name", userAssignedShops);
      }

      const { data, error } = await q;

      if (!error && data) {
        setEmployeesList(data);
      }
    } catch (err) {
      console.error("Error fetching hr_management_employees:", err);
    } finally {
      setLoadingEmployees(false);
    }
  };

  // Open Add User Modal and load employee directory
  const openAddUserModal = () => {
    setEmpSearchInput("");
    setSelectedEmployee(null);
    setEmpStatus(null);
    setExistingUserInfo(null);
    const defaultShop =
      isShopAdmin && userAssignedShops.length > 0 ? userAssignedShops[0] : "";
    setNewUserForm({
      employee_id: "",
      username: "",
      password: "",
      role: "User",
      email: "",
      shopName: defaultShop,
      can_self_assign: false,
      systemPreset: "purchase",
      counterAccess: [],
    });
    setShowAddModal(true);
    fetchEmployeesList();
  };

  // Verify entered Employee ID against users table and hr_management_employees table
  const handleVerifyEmployeeId = (targetEmpId) => {
    const idToTest = (targetEmpId || empSearchInput).toString().trim();
    if (!idToTest) {
      setEmpStatus(null);
      setSelectedEmployee(null);
      setExistingUserInfo(null);
      return;
    }

    const cleanId = idToTest.toLowerCase();

    // 1. Check if employee_id already exists in users table
    const existingUser = users.find(
      (u) =>
        u.employee_id &&
        u.employee_id.toString().trim().toLowerCase() === cleanId,
    );

    if (existingUser) {
      setEmpStatus("already_user");
      setExistingUserInfo(existingUser);
      setSelectedEmployee(null);
      return;
    }

    // 2. Check if employee_id exists in hr_management_employees table
    const foundEmp = employeesList.find(
      (e) =>
        e.employee_id &&
        e.employee_id.toString().trim().toLowerCase() === cleanId,
    );

    if (foundEmp) {
      setEmpStatus("ready");
      setSelectedEmployee(foundEmp);
      setExistingUserInfo(null);
      setNewUserForm((prev) => ({
        ...prev,
        employee_id: foundEmp.employee_id,
        username: foundEmp.name_as_per_aadhar || foundEmp.employee_id,
        email: foundEmp.candidate_email || "",
        shopName: foundEmp.joining_company_name || "",
      }));
    } else {
      setEmpStatus("ready_manual");
      setSelectedEmployee(null);
      setExistingUserInfo(null);
      setNewUserForm((prev) => ({
        ...prev,
        employee_id: idToTest,
        username: prev.username || idToTest,
      }));
    }
  };

  const handleCreateUser = async (e) => {
    if (e) e.preventDefault();

    if (empStatus === "already_user") {
      showToast(
        `User already exists for Employee ID: ${newUserForm.employee_id || empSearchInput}`,
        "error",
      );
      return;
    }

    const targetEmpId =
      newUserForm.employee_id || selectedEmployee?.employee_id;
    if (!targetEmpId) {
      showToast("Please search and verify a valid Employee ID first", "error");
      return;
    }

    if (!newUserForm.username.trim() || !newUserForm.password.trim()) {
      showToast("Username and password are required", "error");
      return;
    }

    // Guard: Dynamic Singleton Check for Superadmin
    if (newUserForm.role === "Superadmin") {
      if (activeSuperadminUser) {
        showToast(
          `Conflict: User "${activeSuperadminUser.user_name || activeSuperadminUser.username}" is already assigned as the Superadmin. The system strictly permits only ONE Superadmin.`,
          "error",
        );
        return;
      }
    }

    // Guard: Shop Admin role restriction
    if (isShopAdmin) {
      if (newUserForm.role !== "User" && newUserForm.role !== "Manager") {
        showToast(
          "Action restricted: Shop Admins can only create User or Manager accounts.",
          "error",
        );
        return;
      }
    }

    setSaving(true);

    let initialPerms = [];
    const createdRoleLower = (newUserForm.role || "").toLowerCase().trim();
    if (
      newUserForm.systemPreset === "all" ||
      createdRoleLower === "superadmin" ||
      createdRoleLower === "hod"
    ) {
      initialPerms = Object.keys(getAllModifyPermissions());
    } else if (newUserForm.systemPreset) {
      const sys = AVAILABLE_SYSTEMS.find(
        (s) => s.id === newUserForm.systemPreset,
      );
      if (sys) {
        const pages = sys.sections
          ? sys.sections.flatMap((s) => s.pages)
          : sys.pages || [];
        pages.forEach((p) => initialPerms.push(`${sys.id}.${p}.modify`));
      }
    }

    try {
      const targetShop =
        newUserForm.shopName.trim() ||
        selectedEmployee?.joining_company_name ||
        null;
      const payload = {
        employee_id: targetEmpId,
        user_name: newUserForm.username.trim(),
        password: newUserForm.password.trim(),
        role: newUserForm.role || "user",
        email_id:
          newUserForm.email.trim() || selectedEmployee?.candidate_email || null,
        shop_name: targetShop,
        user_access: targetShop,
        can_self_assign: Boolean(newUserForm.can_self_assign),
        status: "active",
        master_user_system_page_access: initialPerms,
        counter_access: newUserForm.counterAccess || [],
      };

      if (selectedEmployee?.mobile_no) {
        const mobStr = String(selectedEmployee.mobile_no).trim();
        if (mobStr) {
          payload.number = mobStr;
        }
      }

      // console.log("Inserting user with payload:", payload);

      const { data, error } = await supabase
        .from("users")
        .insert([payload])
        .select();

      if (error) {
        console.error("Supabase user creation error details:", error);
        showToast(
          `Failed to create user: ${error.message}${error.details ? ` - ${error.details}` : ""}`,
          "error",
        );
      } else {
        showToast(
          `User ${newUserForm.username} created successfully!`,
          "success",
        );
        setShowAddModal(false);
        fetchUsers();
      }
    } catch (err) {
      console.error("Create user exception:", err);
      showToast(
        `Unexpected error during user creation: ${err.message || err}`,
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUser = async (userObj) => {
    if (!canDeleteThisUser(userObj)) {
      showToast(
        "Action restricted: You do not have permission to delete this user.",
        "error",
      );
      return;
    }

    const userId = userObj?.id;
    const username = userObj?.user_name || userObj?.username || "user";

    const confirmed = await showConfirm({
      title: "Delete User",
      message: `Are you sure you want to permanently delete user "${username}"?`,
      confirmText: "Delete User",
      type: "danger"
    });
    if (!confirmed) return;
    try {
      const { error } = await supabase.from("users").delete().eq("id", userId);

      if (error) {
        showToast(`Failed to delete user: ${error.message}`, "error");
      } else {
        showToast(`User ${username} deleted successfully`, "success");
        fetchUsers();
      }
    } catch (err) {
      console.error("Delete error:", err);
      showToast("Unexpected error during deletion", "error");
    }
  };

  // Fetch users on load and enrich missing mobile numbers from hr_management_employees
  const fetchUsers = async () => {
    setLoading(true);
    try {
      let usersQuery = supabase
        .from("users")
        .select("*")
        .order("user_name", { ascending: true });

      let empQuery = supabase.from("hr_management_employees").select("*");

      if (isShopAdmin && userAssignedShops.length > 0) {
        usersQuery = usersQuery.or(
          userAssignedShops
            .map((s) => `shop_name.ilike.%${s}%,user_access.ilike.%${s}%`)
            .join(",")
        );
        empQuery = empQuery.in("joining_company_name", userAssignedShops);
      }

      const [
        { data: usersData, error: usersErr },
        { data: empData, error: empErr },
      ] = await Promise.all([usersQuery, empQuery]);

      if (usersErr) {
        console.error("Error fetching users:", usersErr);
        showToast(`Error fetching users: ${usersErr.message}`, "error");
      } else {
        const empMapByEmpId = new Map();
        const empMapByName = new Map();
        const empNameMapByEmpId = new Map();
        const empNameMapByName = new Map();

        if (empData && empData.length > 0) {
          empData.forEach((emp) => {
            const details = emp.HR_SYSTEM_employee_data || {};
            const mobile = (
              emp.candidate_mobile ||
              emp.mobile_no ||
              emp.mobile ||
              emp.phone ||
              details.candidate_mobile ||
              details.mobile_no ||
              details.mobile ||
              details.phone ||
              ""
            )
              .toString()
              .trim();

            const fullName = (
              emp.name_as_per_aadhar ||
              emp.candidate_name ||
              details.name_as_per_aadhar ||
              details.candidate_name ||
              ""
            )
              .toString()
              .trim();

            const empId = emp.employee_id || details.employee_id;
            if (empId) {
              const cleanEmpId = empId.toString().trim().toLowerCase();
              if (mobile && mobile !== "-" && mobile !== "—")
                empMapByEmpId.set(cleanEmpId, mobile);
              if (fullName) empNameMapByEmpId.set(cleanEmpId, fullName);
            }

            const cleanAadharName = (
              emp.name_as_per_aadhar ||
              details.name_as_per_aadhar ||
              ""
            )
              .toLowerCase()
              .replace(/[^a-z0-9]/g, "");
            const cleanCandName = (
              emp.candidate_name ||
              details.candidate_name ||
              ""
            )
              .toLowerCase()
              .replace(/[^a-z0-9]/g, "");
            if (cleanAadharName) {
              if (mobile && mobile !== "-" && mobile !== "—")
                empMapByName.set(cleanAadharName, mobile);
              if (fullName) empNameMapByName.set(cleanAadharName, fullName);
            }
            if (cleanCandName) {
              if (mobile && mobile !== "-" && mobile !== "—")
                empMapByName.set(cleanCandName, mobile);
              if (fullName) empNameMapByName.set(cleanCandName, fullName);
            }
          });
        }

        const enrichedUsers = (usersData || []).map((u) => {
          let mobileNum = (
            u.number ||
            u.mobile ||
            u.mobile_number ||
            u.phone ||
            ""
          )
            .toString()
            .trim();
          let hrEmpName = "";
          const uEmpId = u.employee_id
            ? u.employee_id.toString().trim().toLowerCase()
            : "";
          const uName = (u.user_name || u.username || "")
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");

          if (!mobileNum) {
            if (uEmpId && empMapByEmpId.has(uEmpId)) {
              mobileNum = empMapByEmpId.get(uEmpId);
            } else if (uName && empMapByName.has(uName)) {
              mobileNum = empMapByName.get(uName);
            } else {
              for (const [empNameClean, mobile] of empMapByName.entries()) {
                if (
                  empNameClean &&
                  uName &&
                  (empNameClean.includes(uName) || uName.includes(empNameClean))
                ) {
                  mobileNum = mobile;
                  break;
                }
              }
            }
          }

          if (uEmpId && empNameMapByEmpId.has(uEmpId)) {
            hrEmpName = empNameMapByEmpId.get(uEmpId);
          } else if (uName && empNameMapByName.has(uName)) {
            hrEmpName = empNameMapByName.get(uName);
          } else {
            for (const [empNameClean, fName] of empNameMapByName.entries()) {
              if (
                empNameClean &&
                uName &&
                (empNameClean.includes(uName) || uName.includes(empNameClean))
              ) {
                hrEmpName = fName;
                break;
              }
            }
          }

          return {
            ...u,
            emp_name: hrEmpName || u.user_name || u.username || "—",
            number: mobileNum || null,
          };
        });

        setUsers(enrichedUsers);
      }
    } catch (err) {
      console.error("Exception fetching users:", err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch shops from database table
  const fetchShops = async () => {
    try {
      const { data, error } = await supabase
        .from("shop")
        .select("shop_name")
        .order("shop_name", { ascending: true });
      if (!error && data) {
        const names = data.map((s) => s.shop_name).filter(Boolean);
        setAvailableShops(names);
      }
    } catch (err) {
      console.error("Exception fetching shops:", err);
    }
  };

  const fetchCounters = async () => {
    try {
      const { data, error } = await supabase
        .from("master_counter")
        .select("name")
        .order("name", { ascending: true });
      if (!error && data) {
        setAvailableCounters(data.map((c) => c.name));
      }
    } catch (err) {
      console.error("Exception fetching counters:", err);
    }
  };

  useEffect(() => {
    fetchUsers();
    fetchShops();
    fetchCounters();
  }, []);

  const selectedShopsList = shopNameInput
    ? shopNameInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const handleToggleShop = (shopName) => {
    let updated;
    if (selectedShopsList.includes(shopName)) {
      updated = selectedShopsList.filter((s) => s !== shopName);
    } else {
      updated = [...selectedShopsList, shopName];
    }
    setShopNameInput(updated.join(", "));
  };

  const handleSelectAllShops = () => {
    if (selectedShopsList.length === availableShops.length) {
      setShopNameInput("");
    } else {
      setShopNameInput(availableShops.join(", "));
    }
  };

  const selectedNewUserShopsList = newUserForm.shopName
    ? newUserForm.shopName
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const handleToggleNewUserShop = (shopName) => {
    let updated;
    if (selectedNewUserShopsList.includes(shopName)) {
      updated = selectedNewUserShopsList.filter((s) => s !== shopName);
    } else {
      updated = [...selectedNewUserShopsList, shopName];
    }
    setNewUserForm({ ...newUserForm, shopName: updated.join(", ") });
  };

  const togglePasswordVisibility = (userId) => {
    setShowPassword((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  // Open Edit User Modal
  const handleOpenEdit = (user) => {
    setEditingUser({
      ...user,
      can_self_assign: Boolean(user.can_self_assign),
    });
    setUserStatusInput(
      (user.status || "active").toLowerCase() === "inactive"
        ? "inactive"
        : "active",
    );
    setUsernameInput(user.user_name || user.username || "");
    setMobileInput(user.number || user.mobile || user.phone || "");

    let normalizedRole = "User";
    const rLower = (user.role || "").toLowerCase().trim();
    if (rLower === "manager") normalizedRole = "Manager";
    else if (rLower === "hod") normalizedRole = "HOD";
    else if (rLower === "admin") normalizedRole = "Admin";
    else if (rLower === "superadmin" || rLower === "masteradmin")
      normalizedRole = "Superadmin";
    else if (rLower === "employee" || rLower === "user")
      normalizedRole = "User";
    else if (user.role) normalizedRole = user.role;
    setRoleInput(normalizedRole);

    setPasswordInput(user.password || "");
    setPrimaryShopInput(user.shop_name || "");
    const isSuper = normalizedRole === "Superadmin";
    if (isSuper && availableShops.length > 0) {
      setShopNameInput(availableShops.join(", "));
    } else {
      setShopNameInput(user.user_access || user.shop_name || "");
    }
    setCounterAccessInput(user.counter_access || []);

    // Parse master_user_system_page_access
    let permObj = {};
    const rawVal = user.master_user_system_page_access;
    let parsed = rawVal;

    if (typeof rawVal === "string") {
      try {
        parsed = JSON.parse(rawVal);
      } catch (e) {
        parsed = [];
      }
    }

    if (Array.isArray(parsed)) {
      parsed.forEach((item) => {
        if (typeof item === "string") {
          let normalizedItem = item.replace(/^petty_cash\./, "petty-cash.");
          if (normalizedItem.includes(".bank audit.")) {
            normalizedItem = normalizedItem.replace(
              ".bank audit.",
              ".Bank Audit.",
            );
          }
          permObj[normalizedItem] = normalizedItem;
        }
      });
    } else if (parsed && typeof parsed === "object") {
      Object.keys(parsed).forEach((item) => {
        let normalizedItem = item.replace(/^petty_cash\./, "petty-cash.");
        if (normalizedItem.includes(".bank audit.")) {
          normalizedItem = normalizedItem.replace(
            ".bank audit.",
            ".Bank Audit.",
          );
        }
        permObj[normalizedItem] = normalizedItem;
      });
    } else if (Array.isArray(user.page_access)) {
      user.page_access.forEach((p) => {
        const key = `checklist.${p}.modify`;
        permObj[key] = key;
      });
    }

    // If an HOD or Superadmin has no explicit granular permissions configured yet, default to all modify
    if (Object.keys(permObj).length === 0 && (rLower === "hod" || rLower === "superadmin" || rLower === "masteradmin")) {
      permObj = getAllModifyPermissions();
    }

    setAccessPermissions(permObj);
    const initialArray = Object.keys(permObj);
    setRawJsonText(JSON.stringify(initialArray, null, 2));
    setJsonMode(false);
    setJsonError("");
    setCollapsedSystemIds({}); // Auto-close OFF: all permission divs open by default
  };

  // Permission Key Helpers
  const getPageLevel = (systemId, pageName) => {
    const sysIdLower = systemId.toLowerCase();
    const pageLower = pageName.toLowerCase();
    const keys = Object.keys(accessPermissions);

    const aliases = [pageLower];
    if (pageLower === "shop") aliases.push("shops", "joining shop");
    if (pageLower === "counter") aliases.push("counters");
    if (pageLower === "expenses") aliases.push("expense categories");
    if (pageLower === "user & system access")
      aliases.push("master setting", "user access");

    let level = "none";
    keys.forEach((key) => {
      if (typeof key !== "string") return;
      const kLower = key.toLowerCase().trim();
      aliases.forEach((alias) => {
        const sysDash = sysIdLower;
        const sysUnder = sysIdLower.replace("-", "_");
        if (
          kLower === `${sysDash}.${alias}.modify` ||
          kLower === `${sysUnder}.${alias}.modify` ||
          kLower === `${sysDash}.${alias}` ||
          kLower === `${sysUnder}.${alias}`
        ) {
          level = "modify";
        } else if (
          (kLower === `${sysDash}.${alias}.view` ||
            kLower === `${sysUnder}.${alias}.view`) &&
          level !== "modify"
        ) {
          level = "view";
        }
      });
    });

    return level;
  };

  const setPageLevel = (systemId, pageName, level) => {
    const sysIdLower = systemId.toLowerCase();
    const pageLower = pageName.toLowerCase();

    const aliases = [pageName];
    if (pageLower === "shop") aliases.push("Shops", "Joining shop");
    if (pageLower === "counter") aliases.push("Counters");
    if (pageLower === "expenses") aliases.push("Expense Categories");
    if (pageLower === "user & system access")
      aliases.push("User Access", "Master Setting");

    const updated = { ...accessPermissions };

    Object.keys(updated).forEach((key) => {
      const kLower = key.toLowerCase().trim();
      aliases.forEach((alias) => {
        const aLower = alias.toLowerCase();
        const sysDash = sysIdLower;
        const sysUnder = sysIdLower.replace("-", "_");
        if (
          kLower === `${sysDash}.${aLower}.view` ||
          kLower === `${sysDash}.${aLower}.modify` ||
          kLower === `${sysDash}.${aLower}` ||
          kLower === `${sysUnder}.${aLower}.view` ||
          kLower === `${sysUnder}.${aLower}.modify` ||
          kLower === `${sysUnder}.${aLower}`
        ) {
          delete updated[key];
        }
      });
    });

    const targetKey = `${systemId}.${pageName}`;
    if (level === "view") {
      updated[`${targetKey}.view`] = `${targetKey}.view`;
    } else if (level === "modify") {
      updated[`${targetKey}.modify`] = `${targetKey}.modify`;
    }

    setAccessPermissions(updated);
    setRawJsonText(JSON.stringify(Object.keys(updated), null, 2));
  };

  const setSystemLevel = (system, level) => {
    const allPages = [];
    if (system.sections) {
      system.sections.forEach((sec) => allPages.push(...sec.pages));
    } else if (system.pages) {
      allPages.push(...system.pages);
    }
    const updated = { ...accessPermissions };
    allPages.forEach((pg) => {
      const viewKey = `${system.id}.${pg}.view`;
      const modifyKey = `${system.id}.${pg}.modify`;
      delete updated[viewKey];
      delete updated[modifyKey];
      if (level === "view") {
        updated[viewKey] = viewKey;
      } else if (level === "modify") {
        updated[modifyKey] = modifyKey;
      }
    });
    setAccessPermissions(updated);
    setRawJsonText(JSON.stringify(Object.keys(updated), null, 2));
  };

  const handleJsonChange = (val) => {
    setRawJsonText(val);
    try {
      const parsed = JSON.parse(val);
      let updated = {};
      if (Array.isArray(parsed)) {
        parsed.forEach((k) => {
          updated[k] = k;
        });
      } else if (parsed && typeof parsed === "object") {
        updated = { ...parsed };
      }
      setAccessPermissions(updated);
      setJsonError("");
    } catch (err) {
      setJsonError("Invalid JSON format");
    }
  };

  // Save changes to database
  const handleSaveUser = async () => {
    if (!editingUser) return;

    // Guard: Dynamic Singleton Check
    if (roleInput === "Superadmin") {
      const otherSuperadmin = users.find((u) => {
        const r = (u.role || "").toLowerCase().trim();
        const isSuper = r === "superadmin" || r === "masteradmin";
        const isSameUser = String(u.id) === String(editingUser.id);
        return isSuper && !isSameUser;
      });
      if (otherSuperadmin) {
        showToast(
          `Conflict: User "${otherSuperadmin.user_name || otherSuperadmin.username}" is already assigned as the Superadmin. The system strictly permits only ONE Superadmin.`,
          "error",
        );
        return;
      }
    }

    // Guard: Prevent non-Superadmin from demoting the active Superadmin
    const targetIsActiveSuperadmin =
      activeSuperadminUser &&
      String(activeSuperadminUser.id) === String(editingUser.id);
    if (targetIsActiveSuperadmin && !isSuperadmin && roleInput !== "Superadmin") {
      showToast(
        "Action restricted: Demoting the active Superadmin can only be performed by Superadmin.",
        "error",
      );
      return;
    }

    // Guard: Shop Admin role restriction
    if (isShopAdmin) {
      const targetRank = getRoleRank(
        editingUser?.role,
        editingUser?.user_name || editingUser?.username
      );
      if (targetRank >= 3) {
        showToast(
          "Action restricted: Shop Admins cannot edit Admin, HOD, or Superadmin accounts.",
          "error",
        );
        return;
      }
      if (roleInput !== "User" && roleInput !== "Manager") {
        showToast(
          "Action restricted: Shop Admins can only assign User or Manager roles.",
          "error",
        );
        return;
      }
    }

    setSaving(true);

    const finalAccess = Object.keys(accessPermissions);
    const primaryShopVal = primaryShopInput.trim() || null;
    let shopAccessList = shopNameInput
      ? shopNameInput.split(",").map((s) => s.trim()).filter(Boolean)
      : [];
    if (primaryShopVal && !shopAccessList.some((s) => s.toLowerCase() === primaryShopVal.toLowerCase())) {
      shopAccessList.unshift(primaryShopVal);
    }
    const shopAccessVal = shopAccessList.length > 0 ? shopAccessList.join(", ") : primaryShopVal || null;
    const finalUserName =
      usernameInput.trim() || editingUser.user_name || editingUser.username;
    const finalMobile = mobileInput.trim() || null;

    try {
      const { error } = await supabase
        .from("users")
        .update({
          user_name: finalUserName,
          role: roleInput,
          number: finalMobile,
          status: userStatusInput,
          password: passwordInput,
          shop_name: primaryShopVal,
          user_access: shopAccessVal,
          can_self_assign: Boolean(editingUser.can_self_assign),
          master_user_system_page_access: finalAccess,
          counter_access: counterAccessInput,
        })
        .eq("id", editingUser.id);

      if (error) {
        showToast(`Failed to update user: ${error.message}`, "error");
      } else {
        // Sync status, assigned primary shop, name and mobile number to hr_management_employees table
        const hrStatusVal =
          userStatusInput === "active" ? "Active" : "Inactive";
        const empIdStr = (editingUser.employee_id || "").toString().trim();
        const userNameStr = finalUserName;
        const oldMobile = (editingUser.number || editingUser.mobile || "")
          .toString()
          .trim();

        let targetEmpId = null;
        let targetEmpRow = null;
        let hrSyncFailed = false;

        // Query all employees to perform multi-stage matching
        const { data: allEmps, error: allEmpsErr } = await supabase
          .from("hr_management_employees")
          .select(
            "id, employee_id, name_as_per_aadhar, mobile_no, HR_SYSTEM_employee_data",
          );

        if (allEmpsErr) {
          hrSyncFailed = true;
          console.error("Could not load employees for HR sync:", allEmpsErr);
          showToast(
            `User saved, but HR sync failed: ${allEmpsErr.message}`,
            "error",
          );
        }

        if (allEmps && allEmps.length > 0) {
          // 1. Try matching by employee_id (string comparison)
          if (empIdStr) {
            const matched = allEmps.find(
              (e) =>
                e.employee_id &&
                String(e.employee_id).trim().toLowerCase() ===
                  empIdStr.toLowerCase(),
            );
            if (matched) {
              targetEmpId = matched.employee_id;
              targetEmpRow = matched;
            }
          }

          // 2. Try matching by old or new mobile number
          if (!targetEmpId && (oldMobile || finalMobile)) {
            const cleanOld = oldMobile.replace(/[^0-9]/g, "");
            const cleanNew = (finalMobile || "").replace(/[^0-9]/g, "");
            const matched = allEmps.find((e) => {
              const eMob = String(
                e.mobile_no || "",
              ).replace(/[^0-9]/g, "");
              return (
                eMob &&
                ((cleanOld && eMob === cleanOld) ||
                  (cleanNew && eMob === cleanNew))
              );
            });
            if (matched) {
              targetEmpId = matched.employee_id;
              targetEmpRow = matched;
            }
          }

          // 3. Try matching by name
          if (!targetEmpId && userNameStr) {
            const uClean = userNameStr.toLowerCase().replace(/[^a-z0-9]/g, "");
            const matched = allEmps.find((e) => {
              const eNameClean = (e.name_as_per_aadhar || "")
                .toLowerCase()
                .replace(/[^a-z0-9]/g, "");
              return (
                eNameClean &&
                uClean &&
                (eNameClean === uClean ||
                  eNameClean.includes(uClean) ||
                  uClean.includes(eNameClean))
              );
            });
            if (matched) {
              targetEmpId = matched.employee_id;
              targetEmpRow = matched;
            }
          }
        }

        if (targetEmpId) {
          // Link employee_id back to users table if missing
          if (!empIdStr) {
            await supabase
              .from("users")
              .update({ employee_id: targetEmpId })
              .eq("id", editingUser.id);
          }

          const hrUpdatePayload = {
            status: hrStatusVal,
            joining_company_name: primaryShopVal,
            designation: roleInput,
          };
          if (primaryShopVal) {
            hrUpdatePayload.joining_place = await fetchPlaceForShop(
              supabase,
              primaryShopVal,
            );
          }
          if (targetEmpRow?.HR_SYSTEM_employee_data && typeof targetEmpRow.HR_SYSTEM_employee_data === "object") {
            hrUpdatePayload.HR_SYSTEM_employee_data = {
              ...targetEmpRow.HR_SYSTEM_employee_data,
              joining_company_name: primaryShopVal,
              joining_shop_name: primaryShopVal,
              ...(hrUpdatePayload.joining_place ? { joining_place: hrUpdatePayload.joining_place } : {}),
            };
          }
          if (finalMobile) {
            hrUpdatePayload.mobile_no = finalMobile;
          }

          const { data: hrUpdated, error: hrErr } = await supabase
            .from("hr_management_employees")
            .update(hrUpdatePayload)
            .eq("employee_id", targetEmpId)
            .select("employee_id");

          if (hrErr) {
            hrSyncFailed = true;
            console.error(
              "Could not sync status/shop/designation to hr_management_employees:",
              hrErr,
            );
            showToast(
              `User saved, but HR sync failed: ${hrErr.message}`,
              "error",
            );
          } else if (!hrUpdated || hrUpdated.length === 0) {
            hrSyncFailed = true;
            showToast(
              "User saved, but no HR employee record was updated.",
              "error",
            );
          }
        }

        if (!hrSyncFailed) {
          showToast(
            `User ${editingUser.user_name || editingUser.username} updated successfully!`,
            "success",
          );
        }

        const isCurrentLoggedIn =
          currentUserObj &&
          (String(currentUserObj.id) === String(editingUser.id) ||
            (currentUserObj.user_name || currentUserObj.username) ===
              (editingUser.user_name || editingUser.username));
        if (isCurrentLoggedIn) {
          localStorage.setItem(
            "master_user_system_page_access",
            JSON.stringify(finalAccess),
          );
          ["user", "drinqkart_user", "currentUser"].forEach((key) => {
            const raw = localStorage.getItem(key);
            if (raw) {
              try {
                const obj = JSON.parse(raw);
                obj.master_user_system_page_access = finalAccess;
                if (finalMobile) {
                  obj.number = finalMobile;
                  obj.phone = finalMobile;
                  obj.mobile_no = finalMobile;
                  localStorage.setItem(key, JSON.stringify(obj));
                }
              } catch (e) {}
            }
          });
          if (refreshUser) await refreshUser();
        }

        setEditingUser(null);
        fetchUsers();
      }
    } catch (err) {
      console.error("Update error:", err);
      showToast("Unexpected error during update", "error");
    } finally {
      setSaving(false);
    }
  };

  // Users matching scope, search and shop filter (before the status filter) - used for status counts
  const baseFilteredUsers = users.filter((u) => {
    // If shop-scoped Admin, only show users belonging to their assigned shop(s)
    if (isShopAdmin && userAssignedShops.length > 0) {
      const targetShopSources = [
        u?.shop_name,
        u?.user_access,
        u?.shop,
        u?.shops,
        u?.assigned_shops,
      ];
      const targetShops = [];
      targetShopSources.forEach((raw) => {
        if (!raw) return;
        let val = raw;
        if (
          typeof raw === "string" &&
          (raw.trim().startsWith("[") || raw.trim().startsWith("{"))
        ) {
          try {
            val = JSON.parse(raw);
          } catch (e) {
            val = raw;
          }
        }
        if (Array.isArray(val)) {
          val.forEach((s) => {
            if (typeof s === "string" && s.trim()) {
              targetShops.push(s.trim().toLowerCase());
            }
          });
        } else if (typeof val === "string") {
          val.split(",").forEach((s) => {
            if (s.trim()) {
              targetShops.push(s.trim().toLowerCase());
            }
          });
        }
      });

      const belongsToAssignedShop = userAssignedShops.some((as) => {
        const asLower = as.toLowerCase().trim();
        return targetShops.some(
          (ts) => ts === asLower || ts.includes(asLower) || asLower.includes(ts)
        );
      });
      if (!belongsToAssignedShop) return false;
    }

    const termLower = searchTerm.toLowerCase().trim();
    const uName = (u.user_name || u.username || "").toLowerCase();
    const eName = (u.emp_name || "").toLowerCase();
    const empId = (u.employee_id || "").toLowerCase();

    const matchesSearch =
      !termLower ||
      uName.includes(termLower) ||
      eName.includes(termLower) ||
      empId.includes(termLower);
    if (!matchesSearch) return false;

    if (shopFilter) {
      const uShop = (u.shop_name || "").toLowerCase();
      const uAccess = (u.user_access || "").toLowerCase();
      const filterLower = shopFilter.toLowerCase();
      if (!uShop.includes(filterLower) && !uAccess.includes(filterLower)) {
        return false;
      }
    }

    return true;
  });

  const filteredUsers = baseFilteredUsers.filter((u) => {
    if (statusFilter === "all") return true;
    return (u.status || "active").toLowerCase().trim() === statusFilter;
  });

  const activeUsersCount = baseFilteredUsers.filter(
    (u) => (u.status || "active").toLowerCase().trim() === "active"
  ).length;

  const inactiveUsersCount = baseFilteredUsers.filter(
    (u) => (u.status || "active").toLowerCase().trim() === "inactive"
  ).length;

  // Helper to check permission level for a given Master Setting module: returns 'modify' | 'view' | 'none'
  const getMasterSettingPagePermission = (pageLabel) => {
    if (!currentUserObj) return "none";
    const userName = (currentUserObj.user_name || currentUserObj.username || "")
      .toLowerCase()
      .trim();
    const role = (currentUserObj.role || "").toLowerCase().trim();

    if (
      role === "superadmin" ||
      role === "masteradmin"
    ) {
      return "modify";
    }

    let masterAccess = [];
    const rawVal =
      currentUserObj.master_user_system_page_access ||
      localStorage.getItem("master_user_system_page_access");
    let parsed = rawVal;
    if (typeof rawVal === "string") {
      try {
        parsed = JSON.parse(rawVal);
      } catch (e) {
        parsed = [];
      }
    }
    if (Array.isArray(parsed)) {
      masterAccess = parsed;
    } else if (parsed && typeof parsed === "object") {
      masterAccess = Object.keys(parsed);
    }

    if (masterAccess.length > 0) {
      const labelsToCheck = [pageLabel];
      if (pageLabel.toLowerCase() === "shop")
        labelsToCheck.push("shops", "joining shop");
      if (pageLabel.toLowerCase() === "counter") labelsToCheck.push("counters");
      if (pageLabel.toLowerCase() === "expenses")
        labelsToCheck.push("expense categories");
      if (pageLabel.toLowerCase() === "user & system access")
        labelsToCheck.push("master setting", "user access");

      let hasModify = false;
      let hasView = false;

      masterAccess.forEach((item) => {
        if (typeof item !== "string") return;
        const itemLower = item.toLowerCase().trim();
        labelsToCheck.forEach((lbl) => {
          const lblLower = lbl.toLowerCase().trim();
          if (
            itemLower === `master-setting.${lblLower}.modify` ||
            itemLower === `master_setting.${lblLower}.modify` ||
            itemLower === `master-setting.${lblLower}` ||
            itemLower === `master_setting.${lblLower}`
          ) {
            hasModify = true;
          } else if (
            itemLower === `master-setting.${lblLower}.view` ||
            itemLower === `master_setting.${lblLower}.view`
          ) {
            hasView = true;
          }
        });
      });

      if (hasModify) return "modify";
      if (hasView) return "view";
      // Explicit configuration exists but this page wasn't granted modify or view
      return "none";
    }

    // Default when no custom masterAccess is configured: HOD and Admin have modify access
    if (role === "hod" || role === "admin") return "modify";
    return "none";
  };

  const location = useLocation();

  const userAccessPerm = getMasterSettingPagePermission("User & System Access");
  const shopPerm = getMasterSettingPagePermission("Shop");
  const counterPerm = getMasterSettingPagePermission("Counter");
  const expensesPerm = getMasterSettingPagePermission("Expenses");
  const shopVisitChecklistPerm = getMasterSettingPagePermission("Shop Visit Checklist");
  const schemeMasterPerm = getMasterSettingPagePermission("Scheme Master");

  // Global Master Setting access check
  const hasAnyMasterSettingAccess = [
    userAccessPerm,
    shopPerm,
    counterPerm,
    expensesPerm,
    shopVisitChecklistPerm,
    schemeMasterPerm,
  ].some((p) => p !== "none");

  if (!hasAnyMasterSettingAccess && !isSuperadmin) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center bg-[#FAFAFA]">
        <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
          <ShieldAlert size={32} />
        </div>
        <h2 className="text-xl font-serif font-bold text-slate-800 mb-2">Access Restricted</h2>
        <p className="text-sm text-slate-600 max-w-md">
          You do not have permission to access Master Settings. Please contact your system administrator.
        </p>
      </div>
    );
  }

  // Sub-route: Shop Visit Checklist Settings
  if (
    location.pathname.includes("/shop-visit-checklist") ||
    location.pathname.includes("/shop-visit-settings") ||
    location.pathname.toLowerCase().includes("/shop-visit")
  ) {
    if (shopVisitChecklistPerm === "none" && !isSuperadmin) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center bg-[#FAFAFA]">
          <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
            <ShieldAlert size={32} />
          </div>
          <h2 className="text-xl font-serif font-bold text-slate-800 mb-2">Access Restricted</h2>
          <p className="text-sm text-slate-600 max-w-md">
            You do not have permission to access Shop Visit Checklist Settings.
          </p>
        </div>
      );
    }
    return <ShopVisitSettings readOnly={shopVisitChecklistPerm === "view"} />;
  }

  // Sub-route: Scheme Master (Traders, Companies, Brands)
  if (
    location.pathname.includes("/scheme-master") ||
    location.pathname.includes("/scheme-parties") ||
    location.pathname.includes("/scheme-setting")
  ) {
    if (schemeMasterPerm === "none" && !isSuperadmin) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center bg-[#FAFAFA]">
          <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
            <ShieldAlert size={32} />
          </div>
          <h2 className="text-xl font-serif font-bold text-slate-800 mb-2">Access Restricted</h2>
          <p className="text-sm text-slate-600 max-w-md">
            You do not have permission to access Scheme Master Settings.
          </p>
        </div>
      );
    }
    return <SchemeMasterSettings readOnly={schemeMasterPerm === "view"} />;
  }

  // Redirect legacy purchase-settings link to Purchase system
  if (
    location.pathname.includes("/purchase-settings") ||
    location.pathname.includes("/purchase-setting")
  ) {
    return <Navigate to="/systems/purchase/settings" replace />;
  }

  // Sub-route: Shop (Joining Company)
  if (
    location.pathname.includes("/Shop") ||
    location.pathname.toLowerCase().includes("/shop")
  ) {
    if (shopPerm === "none" && !isSuperadmin) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center bg-[#FAFAFA]">
          <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
            <ShieldAlert size={32} />
          </div>
          <h2 className="text-xl font-serif font-bold text-slate-800 mb-2">Access Restricted</h2>
          <p className="text-sm text-slate-600 max-w-md">
            You do not have permission to access Shop Management.
          </p>
        </div>
      );
    }
    return <JoiningCompany readOnly={shopPerm === "view"} />;
  }

  // Sub-route: Counter
  if (
    location.pathname.includes("/Counter") ||
    location.pathname.toLowerCase().includes("/counter")
  ) {
    if (counterPerm === "none" && !isSuperadmin) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center bg-[#FAFAFA]">
          <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
            <ShieldAlert size={32} />
          </div>
          <h2 className="text-xl font-serif font-bold text-slate-800 mb-2">Access Restricted</h2>
          <p className="text-sm text-slate-600 max-w-md">
            You do not have permission to access Counter Management.
          </p>
        </div>
      );
    }
    return <CounterManagement readOnly={counterPerm === "view"} />;
  }

  // Sub-route: Expenses
  if (
    location.pathname.includes("/Expenses") ||
    location.pathname.toLowerCase().includes("/expenses")
  ) {
    if (expensesPerm === "none" && !isSuperadmin) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center bg-[#FAFAFA]">
          <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
            <ShieldAlert size={32} />
          </div>
          <h2 className="text-xl font-serif font-bold text-slate-800 mb-2">Access Restricted</h2>
          <p className="text-sm text-slate-600 max-w-md">
            You do not have permission to access Expenses Management.
          </p>
        </div>
      );
    }
    return <ExpensesManagement readOnly={expensesPerm === "view"} />;
  }

  // Fallback check for root User & System Access tab
  if (userAccessPerm === "none" && !isSuperadmin) {
    if (shopPerm !== "none") return <Navigate to="/systems/master-setting/shop" replace />;
    if (counterPerm !== "none") return <Navigate to="/systems/master-setting/counter" replace />;
    if (expensesPerm !== "none") return <Navigate to="/systems/master-setting/expenses" replace />;
    if (shopVisitChecklistPerm !== "none") return <Navigate to="/systems/master-setting/shop-visit-checklist" replace />;
    if (schemeMasterPerm !== "none") return <Navigate to="/systems/master-setting/scheme-master" replace />;

    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center bg-[#FAFAFA]">
        <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
          <ShieldAlert size={32} />
        </div>
        <h2 className="text-xl font-serif font-bold text-slate-800 mb-2">Access Restricted</h2>
        <p className="text-sm text-slate-600 max-w-md">
          You do not have permission to access the User &amp; System Access directory.
        </p>
      </div>
    );
  }

  return (
    <div className="p-3 bg-[#FAFAFA] min-h-screen text-[#1A1A1A] font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-5 right-5 z-50 px-5 py-3 rounded border text-xs font-bold uppercase tracking-wider shadow-xl transition-all ${
            toastMessage.type === "error"
              ? "bg-red-950 text-red-100 border-red-800"
              : "bg-[#1A1A1A] text-[#C9A84C] border-[#C9A84C]"
          }`}
        >
          {toastMessage.msg}
        </div>
      )}

      {/* Header Banner - Drinqkart Home Styling */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4 bg-white p-4 rounded-none border-[0.5px] border-[#1A1A1A]/10 shadow-sm relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-[#C9A84C]/5 rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-serif text-[#1A1A1A] font-bold tracking-wide">
            Master Settings & System Access
          </h1>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#1A1A1A] text-[#C9A84C] text-xs font-bold font-mono rounded-full border border-[#C9A84C]/30 shadow-sm">
            Total Users: {users.length}
          </span>
        </div>

        <div className="flex items-center gap-3">
          {isMasterSettingModifyAllowed ? (
            <button
              onClick={openAddUserModal}
              className="flex items-center gap-2 px-4 py-2.5 bg-[#C9A84C] hover:bg-[#b8973b] text-[#1A1A1A] rounded-none text-xs font-bold uppercase tracking-widest transition-colors shadow-sm cursor-pointer"
            >
              <UserPlus size={14} />
              <span>Add User</span>
            </button>
          ) : (
            <span className="px-3.5 py-2 bg-amber-50 text-amber-800 border border-amber-300 rounded text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-2xs">
              <ShieldCheck size={14} className="text-amber-600" /> View Only
              Mode
            </span>
          )}

          <button
            onClick={fetchUsers}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#1A1A1A] hover:bg-[#2A2A2A] text-[#C9A84C] rounded-none text-xs font-bold uppercase tracking-widest transition-colors border border-[#C9A84C]/30 shadow-sm cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Search Filter & Column Selector */}
      <div className="mb-3 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-1 max-w-xl min-w-[280px]">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#1A1A1A]/40"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by username, emp name, or ID..."
              className="w-full pl-10 pr-4 py-3 bg-white border-[0.5px] border-[#1A1A1A]/20 text-xs text-[#1A1A1A] placeholder-[#1A1A1A]/40 focus:outline-none focus:border-[#C9A84C] transition-colors shadow-inner font-medium"
            />
          </div>

          {/* Shop Name Filter Dropdown */}
          <div className="relative shrink-0 min-w-[170px]">
            <select
              value={shopFilter}
              onChange={(e) => setShopFilter(e.target.value)}
              className="w-full appearance-none pl-3.5 pr-8 py-3 bg-white border-[0.5px] border-[#1A1A1A]/20 text-xs font-bold uppercase tracking-wider text-[#1A1A1A] focus:outline-none focus:border-[#C9A84C] cursor-pointer shadow-xs"
            >
              <option value="">All Shops</option>
              {availableShops.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <ChevronDown
              size={14}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1A1A1A]/50 pointer-events-none"
            />
          </div>

          {/* Active / Inactive Status Filter Dropdown */}
          <div className="relative shrink-0 min-w-[150px]">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full appearance-none pl-3.5 pr-8 py-3 bg-white border-[0.5px] border-[#1A1A1A]/20 text-xs font-bold uppercase tracking-wider text-[#1A1A1A] focus:outline-none focus:border-[#C9A84C] cursor-pointer shadow-xs"
            >
              <option value="all">All Status ({baseFilteredUsers.length})</option>
              <option value="active">Active ({activeUsersCount})</option>
              <option value="inactive">Inactive ({inactiveUsersCount})</option>
            </select>
            <ChevronDown
              size={14}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1A1A1A]/50 pointer-events-none"
            />
          </div>

          {/* Select Columns Dropdown */}
          <div ref={columnDropdownRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowColumnDropdown(!showColumnDropdown)}
              className="flex items-center gap-2 px-3.5 py-3 bg-white border-[0.5px] border-[#1A1A1A]/20 text-xs font-bold uppercase tracking-wider text-[#1A1A1A] hover:bg-[#FAFAFA] transition-colors cursor-pointer shadow-xs"
            >
              <Columns size={15} className="text-[#C9A84C]" />
              <span>Select Columns</span>
              <ChevronDown
                size={14}
                className={`text-slate-400 transition-transform ${showColumnDropdown ? "rotate-180" : ""}`}
              />
            </button>

            {showColumnDropdown && (
              <div className="absolute right-0 mt-1 w-64 bg-white border border-[#1A1A1A]/20 shadow-2xl z-30 p-2.5 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/50 px-2 py-1 border-b border-[#1A1A1A]/10 mb-1">
                  Toggle Visible Columns
                </div>
                {COLUMN_DEFINITIONS.map((col) => {
                  const isChecked = visibleColumns.includes(col.key);
                  return (
                    <label
                      key={col.key}
                      className="flex items-center gap-2.5 px-2 py-1.5 hover:bg-slate-50 cursor-pointer rounded text-xs font-medium text-[#1A1A1A]"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          setVisibleColumns((prev) =>
                            prev.includes(col.key)
                              ? prev.filter((k) => k !== col.key)
                              : [...prev, col.key],
                          );
                        }}
                        className="w-4 h-4 text-[#C9A84C] accent-[#C9A84C] rounded"
                      />
                      <span>{col.label}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="text-xs font-bold text-[#1A1A1A]/70 px-1 font-mono">
          Showing{" "}
          <span className="text-[#C9A84C] font-extrabold">
            {filteredUsers.length}
          </span>{" "}
          of{" "}
          <span className="text-[#1A1A1A] font-extrabold">{users.length}</span>{" "}
          users
        </div>
      </div>

      {/* Users Table with Actions in Column 1 */}
      <div className="bg-white border-[0.5px] border-[#1A1A1A]/10 shadow-sm overflow-hidden">
        <div className="overflow-auto max-h-[75vh] custom-scrollbar">
          <table className="w-full text-left border-collapse text-xs relative">
            <thead className="sticky top-0 z-10 bg-[#1A1A1A]">
              <tr className="bg-[#1A1A1A] border-b border-[#1A1A1A] uppercase font-serif text-[#C9A84C] tracking-[0.15em] text-[10.5px]">
                <th className="py-2.5 px-3 w-20">Actions</th>
                {visibleColumns.includes("employee_id") && (
                  <th className="py-2.5 px-3">Emp ID</th>
                )}
                {visibleColumns.includes("emp_name") && (
                  <th className="py-2.5 px-3">Emp Name</th>
                )}
                {visibleColumns.includes("user_name") && (
                  <th className="py-2.5 px-3">User Name</th>
                )}
                {visibleColumns.includes("role") && (
                  <th className="py-2.5 px-3">Role</th>
                )}
                {visibleColumns.includes("shop_name") && (
                  <th className="py-2.5 px-3">Shop Name</th>
                )}
                {visibleColumns.includes("number") && (
                  <th className="py-2.5 px-3">Mobile Number</th>
                )}
                {visibleColumns.includes("password") && (
                  <th className="py-2.5 px-3">Password</th>
                )}
                {visibleColumns.includes("page_access") && (
                  <th className="py-2.5 px-3">Master System Page Access</th>
                )}
                {visibleColumns.includes("counter_access") && (
                  <th className="py-2.5 px-3">MASTER SYSTEM COUNTER ACCESS</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1A]/10">
              {loading ? (
                <tr>
                  <td
                    colSpan={1 + visibleColumns.length}
                    className="py-16 text-center text-[#1A1A1A]/50"
                  >
                    <RefreshCw
                      size={24}
                      className="animate-spin mx-auto mb-3 text-[#C9A84C]"
                    />
                    <span className="uppercase tracking-widest text-xs font-bold">
                      Loading User Directory...
                    </span>
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={1 + visibleColumns.length}
                    className="py-16 text-center text-[#1A1A1A]/50 font-serif"
                  >
                    No users found matching your search term.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const name = u.user_name || u.username || "N/A";
                  const empName = u.emp_name || "—";
                  const isPassVisible = !!showPassword[u.id];

                  // Parse master access tags
                  let accessKeys = [];
                  if (u.master_user_system_page_access) {
                    let raw = u.master_user_system_page_access;
                    if (typeof raw === "string") {
                      try {
                        raw = JSON.parse(raw);
                      } catch (e) {
                        raw = [];
                      }
                    }
                    if (Array.isArray(raw)) {
                      accessKeys = raw;
                    } else if (raw && typeof raw === "object") {
                      accessKeys = Object.keys(raw);
                    }
                  }

                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-[#FAFAFA] transition-colors"
                    >
                      {/* Actions (Extreme Left Column) */}
                      <td className="py-2 px-3 whitespace-nowrap">
                        {isMasterSettingModifyAllowed ? (
                          <div className="flex items-center gap-1">
                            {canEditThisUser(u) && (
                              <button
                                onClick={() => handleOpenEdit(u)}
                                className="p-1 bg-[#C9A84C] hover:bg-[#b8973b] text-[#1A1A1A] rounded transition-colors inline-flex items-center justify-center cursor-pointer"
                                title="Edit User"
                              >
                                <Edit3 size={13} />
                              </button>
                            )}
                            {canDeleteThisUser(u) && (
                              <button
                                onClick={() => handleDeleteUser(u)}
                                className="p-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded transition-colors inline-flex items-center justify-center cursor-pointer"
                                title="Delete User"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                            {!canEditThisUser(u) && !canDeleteThisUser(u) && (
                              <span className="text-[10px] font-semibold text-slate-400 italic">
                                Protected
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] font-semibold text-slate-400 italic">
                            View Only
                          </span>
                        )}
                      </td>

                      {/* Employee ID Column */}
                      {visibleColumns.includes("employee_id") && (
                        <td className="py-2 px-3 font-mono font-bold text-[#1A1A1A]/80 text-xs whitespace-nowrap">
                          {u.employee_id || "—"}
                        </td>
                      )}

                      {/* Emp Name Column (from HR FMS) */}
                      {visibleColumns.includes("emp_name") && (
                        <td className="py-2 px-3 font-semibold text-[#1A1A1A] whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="font-serif text-xs">{empName}</span>
                            {(() => {
                              const isActive = (u.status || "active").toLowerCase().trim() === "active";
                              return (
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                    isActive
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      : "bg-rose-50 text-rose-700 border border-rose-200"
                                  }`}
                                  title={`Status: ${isActive ? "Active" : "Inactive"}`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      isActive ? "bg-emerald-500" : "bg-rose-500"
                                    }`}
                                  />
                                  {isActive ? "Active" : "Inactive"}
                                </span>
                              );
                            })()}
                          </div>
                        </td>
                      )}

                      {/* User Name Column */}
                      {visibleColumns.includes("user_name") && (
                        <td className="py-2 px-3 font-semibold text-[#1A1A1A] whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <div className="w-5 h-5 rounded-full bg-[#1A1A1A] text-[#C9A84C] border border-[#C9A84C]/30 flex items-center justify-center font-bold text-[9px] uppercase shrink-0">
                              {name.slice(0, 2)}
                            </div>
                            <span className="font-sans text-xs">{name}</span>
                          </div>
                        </td>
                      )}

                      {/* Role Column */}
                      {visibleColumns.includes("role") && (
                        <td className="py-2 px-3 capitalize font-medium text-[#1A1A1A]/70 whitespace-nowrap">
                          <div className="flex flex-col gap-0.5 items-start">
                            {(() => {
                              const rLower = (u.role || "user").toLowerCase().trim();
                              const isSuper = rLower === "superadmin" || rLower === "masteradmin";
                              const isH = rLower === "hod";
                              const isAdm = rLower === "admin";
                              const isMgr = rLower === "manager";

                              let badgeClasses = "bg-[#FAFAFA] border-[#1A1A1A]/15 text-[#1A1A1A]";
                              if (isSuper) {
                                badgeClasses = "bg-amber-100 border-amber-400 text-amber-950 font-extrabold shadow-2xs";
                              } else if (isH) {
                                badgeClasses = "bg-indigo-50 border-indigo-300 text-indigo-900 font-bold";
                              } else if (isAdm) {
                                badgeClasses = "bg-sky-50 border-sky-300 text-sky-900 font-bold";
                              } else if (isMgr) {
                                badgeClasses = "bg-teal-50 border-teal-300 text-teal-900 font-bold";
                              }

                              const displayRole =
                                rLower === "employee"
                                  ? "User"
                                  : isSuper
                                    ? "Superadmin"
                                    : u.role || "User";

                              return (
                                <span
                                  className={`px-2 py-0.5 border rounded text-[9.5px] uppercase tracking-wider flex items-center gap-1 ${badgeClasses}`}
                                >
                                  {isSuper && <span className="text-amber-600 font-bold">★</span>}
                                  {displayRole}
                                </span>
                              );
                            })()}
                            {u.can_self_assign ? (
                              <span className="px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-300 rounded text-[8.5px] font-bold uppercase tracking-wider">
                                Self Assign: Enabled
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 bg-slate-50 text-slate-400 border border-slate-200 rounded text-[8.5px] font-bold uppercase tracking-wider">
                                Self Assign: Disabled
                              </span>
                            )}
                          </div>
                        </td>
                      )}

                      {/* Shop Name Column */}
                      {visibleColumns.includes("shop_name") && (
                        <td className="py-2 px-3 font-sans text-xs whitespace-nowrap">
                          <div className="flex flex-wrap gap-1 max-w-[200px]">
                            {u.shop_name ? (
                              u.shop_name.split(",").map((s, i) => (
                                <span
                                  key={i}
                                  className="px-1.5 py-0.5 bg-[#1A1A1A]/5 text-[#1A1A1A] border border-[#1A1A1A]/10 rounded text-[9.5px] font-medium font-mono truncate max-w-[120px]"
                                  title={s.trim()}
                                >
                                  {s.trim()}
                                </span>
                              ))
                            ) : (
                              <span className="text-[#1A1A1A]/40 italic text-[11px]">
                                No Shop
                              </span>
                            )}
                          </div>
                        </td>
                      )}

                      {/* Mobile Number Column */}
                      {visibleColumns.includes("number") && (
                        <td className="py-2 px-3 font-mono text-xs text-[#1A1A1A] whitespace-nowrap">
                          {u.number || "—"}
                        </td>
                      )}

                      {/* Password Column */}
                      {visibleColumns.includes("password") && (
                        <td className="py-2 px-3 font-mono whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[#1A1A1A] font-medium text-xs">
                              {isPassVisible ? u.password : "••••••••"}
                            </span>
                            <button
                              onClick={() => togglePasswordVisibility(u.id)}
                              className="text-[#1A1A1A]/40 hover:text-[#C9A84C] p-0.5 transition-colors cursor-pointer"
                              title={
                                isPassVisible
                                  ? "Hide Password"
                                  : "Show Password"
                              }
                            >
                              {isPassVisible ? (
                                <EyeOff size={13} />
                              ) : (
                                <Eye size={13} />
                              )}
                            </button>
                          </div>
                        </td>
                      )}

                      {/* Master System Page Access Column */}
                      {visibleColumns.includes("page_access") && (
                        <td className="py-3.5 px-4 max-w-md">
                          {accessKeys.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto custom-scrollbar">
                              {accessKeys.map((key) => {
                                const isModify = key.endsWith(".modify");
                                return (
                                  <span
                                    key={key}
                                    className={`px-2 py-0.5 border rounded text-[10px] font-mono font-medium ${
                                      isModify
                                        ? "bg-[#C9A84C]/15 text-[#1A1A1A] border-[#C9A84C]/40 font-bold"
                                        : "bg-[#1A1A1A]/5 text-[#1A1A1A] border-[#1A1A1A]/10"
                                    }`}
                                  >
                                    {key}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-[#1A1A1A]/40 italic text-[11px]">
                              No permissions configured
                            </span>
                          )}
                        </td>
                      )}

                      {/* Master System Counter Access Column */}
                      {visibleColumns.includes("counter_access") && (
                        <td className="py-3.5 px-4 font-sans text-xs">
                          <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto custom-scrollbar">
                            {u.counter_access &&
                            Array.isArray(u.counter_access) &&
                            u.counter_access.length > 0 ? (
                              u.counter_access.map((counter, i) => (
                                <span
                                  key={i}
                                  className="px-2 py-0.5 bg-[#C9A84C]/15 text-[#1A1A1A] border border-[#C9A84C]/45 rounded text-[10px] font-semibold tracking-wider font-sans truncate"
                                  title={counter}
                                >
                                  {counter}
                                </span>
                              ))
                            ) : (
                              <span className="text-[#1A1A1A]/40 italic text-[11px]">
                                No Counter Access
                              </span>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* --- Edit User Modal --- */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-[#1A1A1A]/70 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-none border border-[#1A1A1A]/20 shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="p-5 pt-3 pb-2 border-b border-[#1A1A1A]/10 flex items-center justify-between bg-[#FAFAFA]">
              <div>
                <span className="text-[#C9A84C] uppercase tracking-[0.25em] text-[9.5px] font-bold block mb-1">
                  Access Management
                </span>
                <h3 className="text-xl font-serif font-bold text-[#1A1A1A] flex items-center gap-2">
                  <UserCheck size={20} className="text-[#C9A84C]" />
                  Edit User Access:{" "}
                  {editingUser.user_name || editingUser.username}
                </h3>
              </div>

              <button
                onClick={() => setEditingUser(null)}
                className="text-[#1A1A1A]/40 hover:text-[#1A1A1A] p-2 rounded hover:bg-[#1A1A1A]/5 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 custom-scrollbar">
              {/* User Status Toggle */}
              <div className="bg-[#1A1A1A]/5 p-4 border border-[#1A1A1A]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-[#1A1A1A] block">
                    Set User Status
                  </span>
                  <span className="text-[11px] text-slate-500 font-normal">
                    Active users can log in and access assigned modules. Setting
                    to Inactive disables user account and syncs status to HR
                    Employee profile.
                  </span>
                </div>
                <div className="flex items-center gap-1 bg-white p-1 border border-[#1A1A1A]/20 shrink-0">
                  <button
                    type="button"
                    onClick={() => setUserStatusInput("active")}
                    className={`px-4 py-1.5 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                      userStatusInput === "active"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Active
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserStatusInput("inactive")}
                    className={`px-4 py-1.5 text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                      userStatusInput === "inactive"
                        ? "bg-red-600 text-white shadow-xs"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Inactive
                  </button>
                </div>
              </div>

              {/* User Identity Details & Credentials Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#FAFAFA] p-5 rounded-none border border-[#1A1A1A]/10">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/60 mb-1.5">
                    Employee ID
                  </label>
                  <input
                    type="text"
                    disabled
                    value={editingUser.employee_id || "—"}
                    className="w-full bg-[#1A1A1A]/5 border border-[#1A1A1A]/10 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-mono font-bold cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/60 mb-1.5">
                    User Name
                  </label>
                  <input
                    type="text"
                    disabled
                    value={editingUser.user_name || editingUser.username || ""}
                    className="w-full bg-[#1A1A1A]/5 border border-[#1A1A1A]/10 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-semibold cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/60 mb-1.5">
                    Role <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={roleInput}
                    onChange={(e) => {
                      const newRole = e.target.value;
                      setRoleInput(newRole);
                      const rLower = newRole.toLowerCase().trim();
                      if (rLower === "superadmin") {
                        const allModify = getAllModifyPermissions();
                        setAccessPermissions(allModify);
                        setRawJsonText(JSON.stringify(Object.keys(allModify), null, 2));
                        if (availableShops.length > 0) {
                          setShopNameInput(availableShops.join(", "));
                        }
                      } else if (rLower === "hod") {
                        const allModify = getAllModifyPermissions();
                        setAccessPermissions(allModify);
                        setRawJsonText(JSON.stringify(Object.keys(allModify), null, 2));
                      }
                    }}
                    className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-semibold focus:outline-none focus:border-[#C9A84C]"
                  >
                    {availableEditRoles.map((r) => (
                      <option key={r} value={r}>
                        {r === "Superadmin" ? "Superadmin (Apex Authority)" : r}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/60 mb-1.5">
                    Mobile Number
                  </label>
                  <input
                    type="text"
                    value={mobileInput}
                    onChange={(e) => setMobileInput(e.target.value)}
                    placeholder="Enter 10-digit mobile number"
                    className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-mono font-semibold focus:outline-none focus:border-[#C9A84C]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/60 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder="Enter user password"
                      className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-mono font-medium focus:outline-none focus:border-[#C9A84C]"
                    />
                    <Key
                      size={14}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#1A1A1A]/30 pointer-events-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/60 mb-1.5 flex items-center justify-between">
                    <span>Update Assigned Primary Shop</span>
                    {editingUser.shop_name && (
                      <span className="text-[10px] font-mono text-[#8C6D23] font-bold capitalize">
                        Existing: {editingUser.shop_name}
                      </span>
                    )}
                  </label>
                  <select
                    value={primaryShopInput}
                    onChange={(e) => {
                      const newShop = e.target.value;
                      setPrimaryShopInput(newShop);
                      if (newShop && newShop !== primaryShopInput) {
                        setReminderShopName(newShop);
                        setShowShopAccessReminder(true);
                      }
                    }}
                    className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-semibold focus:outline-none focus:border-[#C9A84C]"
                  >
                    <option value="">-- Select Shop --</option>
                    {selectableShops.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-[#1A1A1A]/10 flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="editUserCanSelfAssign"
                    checked={Boolean(editingUser.can_self_assign)}
                    onChange={(e) =>
                      setEditingUser({
                        ...editingUser,
                        can_self_assign: e.target.checked,
                      })
                    }
                    className="w-4 h-4 text-[#C9A84C] accent-[#C9A84C] rounded cursor-pointer"
                  />
                  <label
                    htmlFor="editUserCanSelfAssign"
                    className="text-xs font-bold text-[#1A1A1A] cursor-pointer flex flex-col"
                  >
                    <span>Allow Self Assignment (can_self_assign)</span>
                    <span className="text-[10px] text-slate-500 font-normal">
                      Enables user to self-assign tasks and checklist items in
                      the application.
                    </span>
                  </label>
                </div>
              </div>

              {/* Shop Access (user_access) Section - Multi-shop access across all systems */}
              <div className="p-4 bg-white border border-[#C9A84C]/40 rounded-xl shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#1C120C] font-serif flex items-center gap-2">
                    <Building
                      size={16}
                      className="text-[#C9A84C]"
                    />
                    Shop Access (
                    <code className="font-mono text-[#8C6D23] lowercase">
                      user_access
                    </code>
                    )
                  </label>
                  {availableShops.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSelectAllShops}
                      className="text-[10px] font-bold text-[#C9A84C] hover:underline uppercase tracking-wider cursor-pointer"
                    >
                      {selectedShopsList.length ===
                      availableShops.length
                        ? "Deselect All"
                        : "Select All Shops"}
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-slate-500 font-medium">
                  Select allowed shop locations for
                  multi-shop system access (stored in{" "}
                  <code className="font-mono font-bold text-[#1C120C]">
                    user_access
                  </code>
                  ):
                </p>

                {/* Dynamic Shop Badges / Checkboxes from 'shop' table */}
                {availableShops.length > 0 ? (
                  <div className="flex flex-wrap gap-2 py-1 max-h-36 overflow-y-auto custom-scrollbar bg-slate-50 p-3 rounded-lg border border-slate-200">
                    {availableShops.map((shop) => {
                      const isSelected =
                        selectedShopsList.includes(shop);
                      return (
                        <button
                          key={shop}
                          type="button"
                          onClick={() =>
                            handleToggleShop(shop)
                          }
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer border ${
                            isSelected
                              ? "bg-[#1C120C] text-[#C9A84C] border-[#C9A84C] shadow-xs"
                              : "bg-white text-slate-700 border-slate-300 hover:border-[#C9A84C]/60 hover:bg-slate-100"
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center text-[10px] font-bold ${
                              isSelected
                                ? "bg-[#C9A84C] text-[#1C120C] border-[#C9A84C]"
                                : "border-slate-400 bg-white"
                            }`}
                          >
                            {isSelected && "✓"}
                          </span>
                          <span>{shop}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400 italic">
                    Loading options from shop table...
                  </div>
                )}

                {/* Comma-Separated Text Input */}
                <div className="pt-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Assigned Shop Locations (Comma-separated
                    text)
                  </label>
                  <input
                    type="text"
                    value={shopNameInput}
                    onChange={(e) =>
                      setShopNameInput(e.target.value)
                    }
                    placeholder="e.g. BALAJI, FRIENDS, KUNAL"
                    className="w-full bg-slate-50 border border-slate-300 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-mono font-bold focus:outline-none focus:border-[#C9A84C] focus:bg-white rounded-md transition-colors shadow-inner"
                  />
                </div>
              </div>

              {/* Permission Management */}
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 bg-white p-3.5 border border-slate-200 rounded-xl shadow-2xs">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-widest text-slate-900 flex items-center gap-2">
                      <ShieldCheck size={16} className="text-[#C9A84C]" />
                      master_user_system_page_access
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Configure granular access per page:{" "}
                      <code className="font-mono text-[#8C6D23] font-bold">
                        .view
                      </code>{" "}
                      or{" "}
                      <code className="font-mono text-[#8C6D23] font-bold">
                        .modify
                      </code>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setCollapsedSystemIds({})}
                      className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[10.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                    >
                      Expand All
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const allClosed = {};
                        AVAILABLE_SYSTEMS.forEach((s) => {
                          allClosed[s.id] = true;
                        });
                        setCollapsedSystemIds(allClosed);
                      }}
                      className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[10.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer"
                    >
                      Collapse All
                    </button>
                  </div>
                </div>

                {/* Interactive UI - Distinct System Cards, Section Banners & Page Rows */}
                <div className="space-y-3 bg-transparent rounded-xl">
                  {AVAILABLE_SYSTEMS.map((sys) => {
                    const sectionsToRender = sys.sections || [
                      { title: null, pages: sys.pages || [] },
                    ];

                    // Auto-close OFF: all permission divs open and visible by default
                    const isExpanded = !collapsedSystemIds[sys.id];

                    // Compute count of modify and view for this system
                    let modifyCount = 0;
                    let viewCount = 0;
                    if (sys.id === "whatsapp") {
                      if (accessPermissions["whatsapp"]) modifyCount = 1;
                    } else {
                      sys.pages?.forEach((pg) => {
                        const lvl = getPageLevel(sys.id, pg);
                        if (lvl === "modify") modifyCount++;
                        else if (lvl === "view") viewCount++;
                      });
                      sys.sections?.forEach((sec) => {
                        sec.pages?.forEach((pg) => {
                          const lvl = getPageLevel(sys.id, pg);
                          if (lvl === "modify") modifyCount++;
                          else if (lvl === "view") viewCount++;
                        });
                      });
                    }

                    return (
                      <div
                        key={sys.id}
                        className="bg-white rounded-xl border border-[#C9A84C]/30 shadow-sm overflow-hidden transition-all hover:border-[#C9A84C]/60"
                      >
                        {/* SYSTEM HEADER BAR - Interactive Header with Quick Actions */}
                        <div
                          className="bg-[#FBF6E9] text-[#1C120C] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#C9A84C]/30 select-none"
                        >
                          <div
                            onClick={() => toggleSystemExpand(sys.id)}
                            className="flex items-center gap-3 cursor-pointer flex-1 min-w-0"
                          >
                            <span className="w-2.5 h-2.5 rounded-full bg-[#C9A84C] shrink-0" />
                            <div className="min-w-0">
                              <h4 className="text-sm font-bold tracking-wide text-[#1C120C] uppercase font-serif truncate">
                                {sys.name}
                              </h4>
                              <span className="text-[10px] font-mono text-[#8C6D23] font-semibold tracking-wider">
                                System ID: {sys.id}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
                            {/* System-level Quick Actions */}
                            <div className="flex items-center gap-1 bg-white p-0.5 rounded border border-[#C9A84C]/30 mr-1">
                              <button
                                type="button"
                                onClick={() => setSystemAllPagesLevel(sys.id, "modify")}
                                className="px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#8C6D23] hover:bg-[#C9A84C]/15 rounded transition-colors cursor-pointer"
                                title={`Set all pages in ${sys.name} to modify`}
                              >
                                + All Modify
                              </button>
                              <button
                                type="button"
                                onClick={() => setSystemAllPagesLevel(sys.id, "view")}
                                className="px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-slate-600 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                                title={`Set all pages in ${sys.name} to view`}
                              >
                                + All View
                              </button>
                              <button
                                type="button"
                                onClick={() => setSystemAllPagesLevel(sys.id, "none")}
                                className="px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                title={`Clear all permissions for ${sys.name}`}
                              >
                                Clear
                              </button>
                            </div>

                            {/* Summary Badges */}
                            {modifyCount > 0 && (
                              <span className="px-2 py-0.5 bg-[#C9A84C]/20 text-[#8C6D23] border border-[#C9A84C]/50 text-[10px] font-bold uppercase tracking-wider rounded">
                                {modifyCount} Modify
                              </span>
                            )}
                            {viewCount > 0 && (
                              <span className="px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-300 text-[10px] font-semibold uppercase tracking-wider rounded">
                                {viewCount} View
                              </span>
                            )}
                            {modifyCount === 0 && viewCount === 0 && (
                              <span className="px-2 py-0.5 bg-slate-100 text-slate-500 text-[10px] font-medium tracking-wider rounded">
                                None
                              </span>
                            )}

                            {/* Toggle Accordion Button */}
                            <button
                              type="button"
                              onClick={() => toggleSystemExpand(sys.id)}
                              className="p-1 hover:bg-[#C9A84C]/15 rounded transition-colors cursor-pointer text-[#8C6D23]"
                              title={isExpanded ? "Collapse section" : "Expand section"}
                            >
                              <ChevronDown
                                size={18}
                                className={`transition-transform duration-200 ${
                                  isExpanded ? "rotate-180" : ""
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        {/* SYSTEM CONTENT (SECTIONS & PAGES) - Open by default */}
                        {isExpanded && (
                          <div className="p-5 space-y-6 bg-slate-50/40">
                          {sys.id === "whatsapp" ? (
                            <div className="flex items-center justify-between p-4 bg-white border border-[#C9A84C]/40 rounded-xl shadow-xs">
                              <div className="flex flex-col gap-1 pr-4">
                                <span className="text-xs font-bold text-[#1C120C] uppercase tracking-wider font-serif">
                                  System Access Toggle
                                </span>
                                <span className="text-[11px] text-slate-500 font-medium">
                                  Enable or disable this user's permission to
                                  view the WhatsApp Broadcast system.
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = { ...accessPermissions };
                                  if (updated["whatsapp"]) {
                                    delete updated["whatsapp"];
                                  } else {
                                    updated["whatsapp"] = "whatsapp";
                                  }
                                  setAccessPermissions(updated);
                                  setRawJsonText(
                                    JSON.stringify(
                                      Object.keys(updated),
                                      null,
                                      2,
                                    ),
                                  );
                                }}
                                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                                  accessPermissions["whatsapp"]
                                    ? "bg-[#C9A84C]"
                                    : "bg-slate-200"
                                }`}
                              >
                                <span
                                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                                    accessPermissions["whatsapp"]
                                      ? "translate-x-5"
                                      : "translate-x-0"
                                  }`}
                                />
                              </button>
                            </div>
                          ) : (
                            <>
                              {/* Counter Access Section inside Checklist Delegation */}
                              {sys.id === "checklist" && (
                                <div className="p-4 bg-white border border-[#C9A84C]/40 rounded-xl shadow-xs space-y-3 mb-4">
                                  <div className="flex items-center justify-between">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-[#1C120C] font-serif flex items-center gap-2">
                                      <Lock
                                        size={16}
                                        className="text-[#C9A84C]"
                                      />
                                      Counter Access (
                                      <code className="font-mono text-[#8C6D23] lowercase">
                                        counter_access
                                      </code>
                                      )
                                    </label>
                                    {availableCounters.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (
                                            counterAccessInput.length ===
                                            availableCounters.length
                                          ) {
                                            setCounterAccessInput([]);
                                          } else {
                                            setCounterAccessInput([
                                              ...availableCounters,
                                            ]);
                                          }
                                        }}
                                        className="text-[10px] font-bold text-[#C9A84C] hover:underline uppercase tracking-wider cursor-pointer"
                                      >
                                        {counterAccessInput.length ===
                                        availableCounters.length
                                          ? "Deselect All"
                                          : "Select All Counters"}
                                      </button>
                                    )}
                                  </div>

                                  <p className="text-[11px] text-slate-500 font-medium">
                                    Select assigned counters from the database{" "}
                                    <code className="font-mono font-bold text-[#1C120C]">
                                      master_counter
                                    </code>{" "}
                                    table:
                                  </p>

                                  {/* Dynamic Counter Badges / Checkboxes from 'master_counter' table */}
                                  {availableCounters.length > 0 ? (
                                    <div className="flex flex-wrap gap-2 py-1 max-h-36 overflow-y-auto custom-scrollbar bg-slate-50 p-3 rounded-lg border border-slate-200">
                                      {availableCounters.map((counter) => {
                                        const isSelected =
                                          counterAccessInput.includes(
                                            counter,
                                          );
                                        return (
                                          <button
                                            key={counter}
                                            type="button"
                                            onClick={() => {
                                              if (isSelected) {
                                                setCounterAccessInput(
                                                  counterAccessInput.filter(
                                                    (c) => c !== counter,
                                                  ),
                                                );
                                              } else {
                                                setCounterAccessInput([
                                                  ...counterAccessInput,
                                                  counter,
                                                ]);
                                              }
                                            }}
                                            className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer border ${
                                              isSelected
                                                ? "bg-[#1C120C] text-[#C9A84C] border-[#C9A84C] shadow-xs"
                                                : "bg-white text-slate-700 border-slate-300 hover:border-[#C9A84C]/60 hover:bg-slate-100"
                                            }`}
                                          >
                                            <span
                                              className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center text-[10px] font-bold ${
                                                isSelected
                                                  ? "bg-[#C9A84C] text-[#1C120C] border-[#C9A84C]"
                                                  : "border-slate-400 bg-white"
                                              }`}
                                            >
                                              {isSelected && "✓"}
                                            </span>
                                            <span>{counter}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <div className="text-[11px] text-slate-400 italic">
                                      Loading options from master_counter
                                      table...
                                    </div>
                                  )}
                                </div>
                              )}

                              {sectionsToRender.map((sec, secIdx) => (
                                <div key={secIdx} className="space-y-3">
                                  {/* SECTION HEADER - Highlighted Category Banner */}
                                  {sec.title && (
                                    <div className="flex items-center gap-2 border-l-4 border-[#C9A84C] bg-[#C9A84C]/10 px-3.5 py-2 rounded-r-lg">
                                      <span className="text-xs font-black text-[#1C120C] uppercase tracking-widest font-sans">
                                        {sec.title}
                                      </span>
                                    </div>
                                  )}

                                  {/* PAGE ROWS */}
                                  <div className="space-y-2 pl-0 sm:pl-2">
                                    {sec.pages.map((pg) => {
                                      const currentLevel = getPageLevel(
                                        sys.id,
                                        pg,
                                      );

                                      return (
                                        <div
                                          key={pg}
                                          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2.5 pl-3.5 rounded-lg border transition-all ${
                                            currentLevel === "modify"
                                              ? "bg-[#C9A84C]/5 border-[#C9A84C]/40 shadow-xs"
                                              : currentLevel === "view"
                                                ? "bg-slate-50 border-slate-300"
                                                : "bg-white border-slate-200 hover:border-slate-300"
                                          }`}
                                        >
                                          {/* Page Title & Bullet */}
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <span
                                              className={`w-2 h-2 rounded-full shrink-0 transition-colors ${
                                                currentLevel === "modify"
                                                  ? "bg-[#C9A84C] ring-2 ring-[#C9A84C]/30"
                                                  : currentLevel === "view"
                                                    ? "bg-[#1C120C]"
                                                    : "bg-slate-300"
                                              }`}
                                            />
                                            <span className="text-xs font-bold text-slate-800 tracking-tight font-serif truncate">
                                              {pg}
                                            </span>
                                            {currentLevel === "modify" && (
                                              <span className="px-1.5 py-0.5 bg-[#C9A84C]/20 text-[#8C6D23] font-mono font-bold text-[9px] uppercase tracking-wider rounded">
                                                modify
                                              </span>
                                            )}
                                            {currentLevel === "view" && (
                                              <span className="px-1.5 py-0.5 bg-slate-200 text-slate-700 font-mono font-bold text-[9px] uppercase tracking-wider rounded">
                                                view
                                              </span>
                                            )}
                                          </div>

                                          {/* Page Level Access Toggle Buttons */}
                                          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md border border-slate-200 shrink-0 self-end sm:self-auto">
                                            {/* None Button */}
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setPageLevel(sys.id, pg, "none")
                                              }
                                              className={`px-3 py-1 text-[10px] font-bold uppercase tracking-wider rounded transition-all cursor-pointer ${
                                                currentLevel === "none"
                                                  ? "bg-slate-300 text-slate-800 font-extrabold shadow-xs"
                                                  : "text-slate-500 hover:text-slate-900"
                                              }`}
                                            >
                                              None
                                            </button>

                                            {/* View Button */}
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setPageLevel(sys.id, pg, "view")
                                              }
                                              className={`px-3 py-1 text-[10px] font-mono font-bold rounded transition-all cursor-pointer ${
                                                currentLevel === "view"
                                                  ? "bg-[#1C120C] text-white font-extrabold shadow-sm"
                                                  : "text-[#1A1A1A]/60 hover:text-[#1A1A1A]"
                                              }`}
                                            >
                                              .view
                                            </button>

                                            {/* Modify Button */}
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setPageLevel(
                                                  sys.id,
                                                  pg,
                                                  "modify",
                                                )
                                              }
                                              className={`px-3 py-1 text-[10px] font-mono font-bold rounded transition-all cursor-pointer ${
                                                currentLevel === "modify"
                                                  ? "bg-[#C9A84C] text-[#1C120C] font-black shadow-sm"
                                                  : "text-slate-600 hover:text-slate-900"
                                              }`}
                                            >
                                              .modify
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              ))}
                            </>
                          )}
                        </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-2 border-t border-[#1A1A1A]/10 bg-[#FAFAFA] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-5 py-2.5 bg-white hover:bg-gray-100 text-[#1A1A1A] border border-[#1A1A1A]/20 text-xs font-bold uppercase tracking-wider transition-colors"
              >
                {isMasterSettingModifyAllowed ? "Cancel" : "Close"}
              </button>
              {isMasterSettingModifyAllowed && (
                <button
                  type="button"
                  onClick={handleSaveUser}
                  disabled={saving}
                  className="px-6 py-2.5 bg-[#C9A84C] hover:bg-[#b8973b] text-[#1A1A1A] text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-2 shadow-sm"
                >
                  <Save size={14} />
                  <span>{saving ? "Saving..." : "Save User Access"}</span>
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
      {/* --- Add New User Modal --- */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-[#1A1A1A]/70 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-none border border-[#1A1A1A]/20 shadow-2xl max-w-xl w-full overflow-hidden max-h-[90vh] flex flex-col"
          >
            {/* Modal Header */}
            <div className="p-5 pt-4 pb-3 border-b border-[#1A1A1A]/10 flex items-center justify-between bg-[#FAFAFA] shrink-0">
              <div>
                <span className="text-[#C9A84C] uppercase tracking-[0.25em] text-[9.5px] font-bold block mb-1">
                  Master User Management
                </span>
                <h3 className="text-lg font-serif font-bold text-[#1A1A1A] flex items-center gap-2">
                  <UserPlus size={18} className="text-[#C9A84C]" />
                  Add User from Employee Directory
                </h3>
              </div>

              <button
                onClick={() => setShowAddModal(false)}
                className="text-[#1A1A1A]/40 hover:text-[#1A1A1A] p-2 rounded hover:bg-[#1A1A1A]/5 transition-colors cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Form Body */}
            <form
              onSubmit={handleCreateUser}
              className="p-6 space-y-5 overflow-y-auto custom-scrollbar flex-1"
            >
              {/* Step 1: Employee ID Search & Selection */}
              <div className="bg-slate-50 p-4 border border-slate-200 space-y-3">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#1A1A1A]">
                  1. Select or Enter Employee ID *
                </label>

                {/* Dropdown Select from Employee Table (Unassigned Employees Only) */}
                <div className="flex gap-2">
                  <select
                    value={empSearchInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEmpSearchInput(val);
                      handleVerifyEmployeeId(val);
                    }}
                    className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-semibold focus:outline-none focus:border-[#C9A84C]"
                  >
                    <option value="">
                      {loadingEmployees
                        ? "-- Loading Employees... --"
                        : unassignedEmployees.length > 0
                          ? `-- Choose Employee Not Yet Created as User (${unassignedEmployees.length} Available) --`
                          : "-- All Employees Already Have User Accounts --"}
                    </option>
                    {unassignedEmployees.map((emp) => (
                      <option key={emp.id} value={emp.employee_id}>
                        {emp.employee_id} - {emp.name_as_per_aadhar} (
                        {emp.designation || "No Designation"}) -{" "}
                        {emp.joining_company_name || "No Shop"}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider text-center">
                  - OR TYPE EMPLOYEE ID MANUALLY -
                </div>

                {/* Manual Input Search */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={empSearchInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEmpSearchInput(val);
                      handleVerifyEmployeeId(val);
                    }}
                    placeholder="Enter Employee ID (e.g. EMP-001)"
                    className="flex-1 bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2 text-xs font-mono font-semibold focus:outline-none focus:border-[#C9A84C]"
                  />
                  <button
                    type="button"
                    onClick={() => handleVerifyEmployeeId(empSearchInput)}
                    className="px-3.5 py-2 bg-[#1A1A1A] hover:bg-[#2A2A2A] text-[#C9A84C] text-xs font-bold uppercase tracking-wider transition-colors shrink-0 cursor-pointer"
                  >
                    Verify ID
                  </button>
                </div>
              </div>

              {/* Status Verification Feedback */}
              {empStatus === "already_user" && existingUserInfo && (
                <div className="bg-amber-50 border border-amber-300 p-4 flex items-start gap-3 rounded-none">
                  <AlertCircle
                    size={20}
                    className="text-amber-600 shrink-0 mt-0.5"
                  />
                  <div>
                    <h4 className="text-xs font-bold text-amber-900 uppercase tracking-wider">
                      Already Registered as User!
                    </h4>
                    <p className="text-xs text-amber-800 mt-1">
                      Employee ID{" "}
                      <span className="font-bold">{empSearchInput}</span> is
                      already assigned to active user account{" "}
                      <span className="font-bold text-amber-950">
                        {existingUserInfo.user_name ||
                          existingUserInfo.username}
                      </span>{" "}
                      (Role:{" "}
                      <span className="font-bold">
                        {existingUserInfo.role || "user"}
                      </span>
                      ).
                    </p>
                  </div>
                </div>
              )}

              {empStatus === "not_found" && (
                <div className="bg-red-50 border border-red-300 p-4 flex items-start gap-3 rounded-none">
                  <X size={20} className="text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-bold text-red-900 uppercase tracking-wider">
                      Employee Not Found
                    </h4>
                    <p className="text-xs text-red-800 mt-1">
                      No matching employee found with Employee ID{" "}
                      <span className="font-bold">{empSearchInput}</span> in
                      employee records. Please verify the ID or register the
                      employee first.
                    </p>
                  </div>
                </div>
              )}

              {/* Employee Summary Card */}
              {empStatus === "ready" && selectedEmployee && (
                <div className="bg-emerald-50/80 border border-emerald-300 p-4 rounded-none space-y-3 shadow-sm">
                  <div className="flex items-center justify-between border-b border-emerald-200 pb-2">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 size={15} className="text-emerald-600" />
                      Employee Verified Details
                    </span>
                    <span className="text-[10px] font-mono font-bold bg-emerald-200 text-emerald-900 px-2.5 py-0.5 rounded border border-emerald-300">
                      Employee Log IN: {selectedEmployee.employee_id}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                    {/* Photo */}
                    <div className="shrink-0">
                      {selectedEmployee.candidate_photo ? (
                        <img
                          src={selectedEmployee.candidate_photo}
                          alt={selectedEmployee.name_as_per_aadhar}
                          className="w-16 h-16 object-cover rounded-full border-2 border-emerald-400 shadow-sm"
                        />
                      ) : (
                        <div className="w-16 h-16 bg-emerald-200 text-emerald-800 rounded-full flex items-center justify-center font-bold text-xl border-2 border-emerald-400 shadow-sm">
                          {selectedEmployee.name_as_per_aadhar?.charAt(0) ||
                            "E"}
                        </div>
                      )}
                    </div>

                    {/* Grid of Details */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs flex-1 w-full">
                      <div>
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          Employee Name
                        </span>
                        <span className="font-bold text-slate-900">
                          {selectedEmployee.name_as_per_aadhar}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          Joining Shop Name
                        </span>
                        <span className="font-bold text-slate-900">
                          {selectedEmployee.joining_company_name || "—"}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          Mobile No
                        </span>
                        <span className="font-semibold text-slate-800">
                          {selectedEmployee.mobile_no || "—"}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          Email Address
                        </span>
                        <span className="font-semibold text-slate-800">
                          {selectedEmployee.candidate_email || "—"}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          Designation
                        </span>
                        <span className="font-semibold text-slate-800">
                          {selectedEmployee.designation || "—"}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          Attendance Mode & Status
                        </span>
                        <span className="font-semibold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded text-[11px]">
                          {selectedEmployee.mode_of_attendance || "Biometric"} (
                          {selectedEmployee.status || "Active"})
                        </span>
                      </div>

                      <div className="sm:col-span-2">
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          Checklist Task Details
                        </span>
                        <span className="font-medium text-slate-700 text-[11px] block bg-white/80 p-1.5 rounded border border-emerald-200 mt-0.5">
                          {selectedEmployee.HR_SYSTEM_employee_data
                            ?.checklist_details ||
                            selectedEmployee.HR_SYSTEM_employee_data
                              ?.task_details ||
                            `Active Employee Profile (${selectedEmployee.joining_company_name || "All Shops Access"})`}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Step 2: Set User Password & Credentials */}
              <div
                className={`space-y-4 ${empStatus === "ready" || empStatus === "ready_manual" ? "opacity-100" : "opacity-50 pointer-events-none"}`}
              >
                <div className="border-t border-[#1A1A1A]/10 pt-4">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#1A1A1A] block mb-3">
                    2. User Account & Password Credentials
                  </span>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/70 mb-1.5">
                    User Name / Login ID *
                  </label>
                  <input
                    type="text"
                    required
                    value={newUserForm.username}
                    onChange={(e) =>
                      setNewUserForm({
                        ...newUserForm,
                        username: e.target.value,
                      })
                    }
                    placeholder="e.g. John Doe"
                    className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-semibold focus:outline-none focus:border-[#C9A84C]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/70 mb-1.5 flex items-center justify-between">
                    <span>Set Login Password *</span>
                    <Lock size={12} className="text-[#C9A84C]" />
                  </label>
                  <input
                    type="text"
                    required
                    value={newUserForm.password}
                    onChange={(e) =>
                      setNewUserForm({
                        ...newUserForm,
                        password: e.target.value,
                      })
                    }
                    placeholder="Enter password for user login"
                    className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-mono font-semibold focus:outline-none focus:border-[#C9A84C]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/70 mb-1.5">
                      User Role
                    </label>
                    <select
                      value={newUserForm.role}
                      onChange={(e) => {
                        const val = e.target.value;
                        const rLower = val.toLowerCase().trim();
                        const isFullAccessRole = rLower === "superadmin" || rLower === "hod";
                        setNewUserForm({
                          ...newUserForm,
                          role: val,
                          ...(isFullAccessRole ? { systemPreset: "all" } : {}),
                        });
                      }}
                      className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3 py-2 text-xs font-semibold focus:outline-none focus:border-[#C9A84C]"
                    >
                      {availableAddRoles.map((r) => (
                        <option key={r} value={r}>
                          {r === "Superadmin" ? "Superadmin (Apex Authority)" : r}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/70 mb-1.5">
                      Initial System Access
                    </label>
                    <select
                      value={newUserForm.systemPreset}
                      onChange={(e) =>
                        setNewUserForm({
                          ...newUserForm,
                          systemPreset: e.target.value,
                        })
                      }
                      className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3 py-2 text-xs font-semibold focus:outline-none focus:border-[#C9A84C]"
                    >
                      <option value="purchase">Purchase System Only</option>
                      <option value="checklist">Checklist System Only</option>
                      <option value="hr">HR System Only</option>
                      <option value="inventory">Inventory System Only</option>
                      <option value="petty-cash">Petty Cash Only</option>
                      <option value="business-overview">
                        Business Overview Only
                      </option>
                      <option value="sale-analytics">Sale Analytics Only</option>
                      <option value="stock-report">IMS Liquor Only</option>
                      <option value="all">Full Access (All Systems)</option>
                      <option value="">Custom Access (Configure Later)</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-3 bg-slate-50 p-3 border border-slate-200">
                  <input
                    type="checkbox"
                    id="newUserCanSelfAssign"
                    checked={Boolean(newUserForm.can_self_assign)}
                    onChange={(e) =>
                      setNewUserForm({
                        ...newUserForm,
                        can_self_assign: e.target.checked,
                      })
                    }
                    className="w-4 h-4 text-[#C9A84C] accent-[#C9A84C] rounded cursor-pointer"
                  />
                  <label
                    htmlFor="newUserCanSelfAssign"
                    className="text-xs font-bold text-[#1A1A1A] cursor-pointer flex flex-col"
                  >
                    <span>Allow Self Assignment (can_self_assign)</span>
                    <span className="text-[10px] text-slate-500 font-normal">
                      Enables user to self-assign tasks and checklist items in
                      the application.
                    </span>
                  </label>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/70 mb-1.5">
                    Email Address (Optional)
                  </label>
                  <input
                    type="email"
                    value={newUserForm.email}
                    onChange={(e) =>
                      setNewUserForm({ ...newUserForm, email: e.target.value })
                    }
                    placeholder="user@example.com"
                    className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-medium focus:outline-none focus:border-[#C9A84C]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/70 mb-1.5 flex items-center justify-between">
                    <span>Shop Access (shop_name)</span>
                    {availableShops.length > 0 && (
                      <span className="text-[9px] font-mono text-[#C9A84C] font-bold">
                        {availableShops.length} Shops Loaded
                      </span>
                    )}
                  </label>
                  {availableShops.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2 max-h-28 overflow-y-auto custom-scrollbar bg-slate-50 p-2.5 rounded border border-slate-200">
                      {(isShopAdmin && userAssignedShops.length > 0
                        ? availableShops.filter((s) =>
                            userAssignedShops.some(
                              (as) => as.toLowerCase() === s.toLowerCase(),
                            ),
                          )
                        : availableShops
                      ).map((shop) => {
                        const isSelected =
                          selectedNewUserShopsList.includes(shop);
                        return (
                          <button
                            key={shop}
                            type="button"
                            onClick={() => handleToggleNewUserShop(shop)}
                            className={`px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer border ${
                              isSelected
                                ? "bg-[#1C120C] text-[#C9A84C] border-[#C9A84C]"
                                : "bg-white text-slate-700 border-slate-300 hover:border-[#C9A84C]"
                            }`}
                          >
                            <span
                              className={`w-3 h-3 rounded-xs border flex items-center justify-center text-[9px] font-bold ${
                                isSelected
                                  ? "bg-[#C9A84C] text-[#1C120C] border-[#C9A84C]"
                                  : "border-slate-400 bg-white"
                              }`}
                            >
                              {isSelected && "✓"}
                            </span>
                            <span>{shop}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <input
                    type="text"
                    value={newUserForm.shopName}
                    onChange={(e) =>
                      setNewUserForm({
                        ...newUserForm,
                        shopName: e.target.value,
                      })
                    }
                    placeholder="e.g. BALAJI, FRIENDS, KUNAL ULWE"
                    className="w-full bg-white border border-[#1A1A1A]/20 text-[#1A1A1A] px-3.5 py-2.5 text-xs font-mono font-medium focus:outline-none focus:border-[#C9A84C]"
                  />
                </div>

                {/* Counter Access Section */}
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest text-[#1A1A1A]/70 mb-1.5 flex items-center justify-between">
                    <span>Counter Access (counter_access)</span>
                    {availableCounters.length > 0 && (
                      <span className="text-[9px] font-mono text-[#C9A84C] font-bold">
                        {availableCounters.length} Counters Loaded
                      </span>
                    )}
                  </label>
                  {availableCounters.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 mb-2 max-h-28 overflow-y-auto custom-scrollbar bg-slate-50 p-2.5 rounded border border-slate-200">
                      {availableCounters.map((counter) => {
                        const isSelected = (
                          newUserForm.counterAccess || []
                        ).includes(counter);
                        return (
                          <button
                            key={counter}
                            type="button"
                            onClick={() => {
                              const currentList =
                                newUserForm.counterAccess || [];
                              const updated = currentList.includes(counter)
                                ? currentList.filter((c) => c !== counter)
                                : [...currentList, counter];
                              setNewUserForm({
                                ...newUserForm,
                                counterAccess: updated,
                              });
                            }}
                            className={`px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer border ${
                              isSelected
                                ? "bg-[#1C120C] text-[#C9A84C] border-[#C9A84C]"
                                : "bg-white text-slate-700 border-slate-300 hover:border-[#C9A84C]"
                            }`}
                          >
                            <span
                              className={`w-3 h-3 rounded-xs border flex items-center justify-center text-[9px] font-bold ${
                                isSelected
                                  ? "bg-[#C9A84C] text-[#1C120C] border-[#C9A84C]"
                                  : "border-slate-400 bg-white"
                              }`}
                            >
                              {isSelected && "✓"}
                            </span>
                            <span>{counter}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400 italic">
                      Loading options from master_counter table...
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer Actions */}
              <div className="pt-4 border-t border-[#1A1A1A]/10 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 bg-white hover:bg-gray-100 text-[#1A1A1A] border border-[#1A1A1A]/20 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    saving ||
                    (empStatus !== "ready" && empStatus !== "ready_manual")
                  }
                  className={`px-5 py-2 text-[#1A1A1A] text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-2 shadow-sm ${
                    empStatus === "ready" || empStatus === "ready_manual"
                      ? "bg-[#C9A84C] hover:bg-[#b8973b] cursor-pointer"
                      : "bg-slate-300 opacity-60 cursor-not-allowed text-slate-600"
                  }`}
                >
                  <Plus size={14} />
                  <span>{saving ? "Creating..." : "Create User Account"}</span>
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* --- Quick Edit Shop Name Modal --- */}
      {editingShopUser && (
        <div className="fixed inset-0 z-50 bg-[#1A1A1A]/70 backdrop-blur-sm flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-none border border-[#1A1A1A]/20 shadow-2xl max-w-lg w-full overflow-hidden flex flex-col"
          >
            {/* Modal Header */}
            <div className="p-4 bg-[#FAFAFA] border-b border-[#1A1A1A]/10 flex items-center justify-between">
              <div>
                <span className="text-[#C9A84C] uppercase tracking-[0.2em] text-[9.5px] font-bold block mb-0.5">
                  Shop Name Assignment
                </span>
                <h3 className="text-base font-serif font-bold text-[#1A1A1A] flex items-center gap-2">
                  <Building size={16} className="text-[#C9A84C]" />
                  Edit Shop Name:{" "}
                  {editingShopUser.user_name || editingShopUser.username}
                </h3>
              </div>
              <button
                onClick={() => setEditingShopUser(null)}
                className="text-[#1A1A1A]/40 hover:text-[#1A1A1A] p-1.5 rounded hover:bg-[#1A1A1A]/5 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1A1A]">
                    Select Available Shop Locations
                  </label>
                  {availableShops.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const currentList = quickShopInput
                          ? quickShopInput
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean)
                          : [];
                        if (currentList.length === availableShops.length) {
                          setQuickShopInput("");
                        } else {
                          setQuickShopInput(availableShops.join(", "));
                        }
                      }}
                      className="text-[10px] font-bold text-[#C9A84C] hover:underline uppercase tracking-wider cursor-pointer"
                    >
                      {quickShopInput
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean).length === availableShops.length
                        ? "Deselect All"
                        : "Select All"}
                    </button>
                  )}
                </div>

                {availableShops.length > 0 ? (
                  <div className="flex flex-wrap gap-2 py-2 max-h-44 overflow-y-auto custom-scrollbar bg-slate-50 p-3 rounded border border-slate-200">
                    {availableShops.map((shop) => {
                      const selectedList = quickShopInput
                        ? quickShopInput
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean)
                        : [];
                      const isSelected = selectedList.includes(shop);
                      return (
                        <button
                          key={shop}
                          type="button"
                          onClick={() => {
                            let updated;
                            if (isSelected) {
                              updated = selectedList.filter((s) => s !== shop);
                            } else {
                              updated = [...selectedList, shop];
                            }
                            setQuickShopInput(updated.join(", "));
                          }}
                          className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer border ${
                            isSelected
                              ? "bg-[#1C120C] text-[#C9A84C] border-[#C9A84C] shadow-xs"
                              : "bg-white text-slate-700 border-slate-300 hover:border-[#C9A84C]"
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center text-[10px] font-bold ${isSelected ? "bg-[#C9A84C] text-[#1C120C] border-[#C9A84C]" : "border-slate-400 bg-white"}`}
                          >
                            {isSelected && "✓"}
                          </span>
                          <span>{shop}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs text-slate-400 italic">
                    No shops found in database `shop` table.
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Shop Name (Comma-separated text)
                </label>
                <input
                  type="text"
                  value={quickShopInput}
                  onChange={(e) => setQuickShopInput(e.target.value)}
                  placeholder="e.g. BALAJI, FRIENDS, KUNAL ULWE"
                  className="w-full bg-slate-50 border border-slate-300 text-[#1A1A1A] px-3.5 py-2 text-xs font-mono font-bold focus:outline-none focus:border-[#C9A84C] rounded shadow-inner"
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-3 bg-[#FAFAFA] border-t border-[#1A1A1A]/10 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingShopUser(null)}
                className="px-4 py-2 bg-white hover:bg-gray-100 text-[#1A1A1A] border border-[#1A1A1A]/20 text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveQuickShop}
                disabled={savingShop}
                className="px-5 py-2 bg-[#C9A84C] hover:bg-[#b8973b] text-[#1A1A1A] text-xs font-bold uppercase tracking-wider transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Save size={14} />
                <span>{savingShop ? "Saving..." : "Save Shop Name"}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Reminder Popup Modal for Updating Shop Access */}
      {showShopAccessReminder && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-[#C9A84C]/40 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-[#C9A84C]/15 text-[#C9A84C] mx-auto flex items-center justify-center border border-[#C9A84C]/30">
              <Building size={28} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 font-serif">
                Update Shop Access Required
              </h3>
              <p className="text-sm text-slate-700 mt-2 font-medium">
                Primary shop updated to{" "}
                <span className="font-bold text-[#8C6D23] font-mono">
                  {reminderShopName}
                </span>
                .
              </p>
              <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                Now please update shop access so user can assign his new access
                to shops.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  const currentShops = shopNameInput
                    ? shopNameInput
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean)
                    : [];
                  if (!currentShops.includes(reminderShopName)) {
                    const updated = [...currentShops, reminderShopName].join(
                      ", ",
                    );
                    setShopNameInput(updated);
                  }
                  setShowShopAccessReminder(false);
                }}
                className="flex-1 px-4 py-2.5 bg-[#C9A84C] hover:bg-[#b0913b] text-slate-950 font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer font-semibold"
              >
                Add {reminderShopName} to Shop Access
              </button>
              <button
                type="button"
                onClick={() => setShowShopAccessReminder(false)}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-all cursor-pointer font-semibold"
              >
                Manage Access Manually
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
