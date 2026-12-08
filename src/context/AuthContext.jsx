import { createContext, useState, useContext, useEffect } from "react";
import { supabase } from "../lib/supabase";
import { getUserAssignedShops, parseAccessStrings, isUserSuperadmin } from "../utils/permissionUtils";
import { getVisibleSystems } from "../layout/systemsConfig";

const AuthContext = createContext();


export const useAuth = () => useContext(AuthContext);

// Single unified session for Drinqkart Master project. Every logged-in user's
// session is stored under `drinqkart_user` and fanned out into subsystem keys
// (hr_user, vishal_snacks_user, etc.) so legacy subsystem components continue to function.
const STORAGE_KEY = "drinqkart_user";

const issueSessionCookie = async (userId) => {
  if (!userId) return null;
  try {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ userId }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.user || null;
  } catch (e) {
    console.warn("Failed to issue session cookie:", e);
    return null;
  }
};

const clearSessionCookie = async () => {
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    });
  } catch (e) {
    console.warn("Failed to clear session cookie:", e);
  }
};

export const parseChecklistAllowedPages = (userData) => {
  if (!userData) return [];

  const userRole = (userData.role || (typeof localStorage !== "undefined" ? localStorage.getItem("role") || localStorage.getItem("currentUserRole") : "") || "").toLowerCase().trim();
  const isSuper = userRole === "superadmin" || userRole === "masteradmin";
  const isAdmin = userRole === "admin" || userRole === "hod";

  if (isSuper || isAdmin) {
    return [
      "Dashboard",
      "Announcements",
      "Quick Task",
      "Master Work",
      "Assign Task",
      "Work Records",
      "Work Details",
      "Delegation",
      "Task",
      "All Tasks",
      "Calendar",
      "Working Day Calendar",
      "Admin Approval",
      "MIS Report",
      "Settings"
    ];
  }

  const pageSet = new Set(["Dashboard", "Announcements", "Task", "All Tasks"]);

  const mapToRouteLabel = (rawName) => {
    if (!rawName || typeof rawName !== "string") return;
    const name = rawName.trim();
    if (!name) return;

    const lower = name.toLowerCase();
    if (lower === "dashboard") pageSet.add("Dashboard");
    else if (
      lower === "announcements" ||
      lower === "announcement" ||
      lower === "notifications"
    )
      pageSet.add("Announcements");
    else if (
      lower === "quick task" ||
      lower === "quicktask" ||
      lower === "quick_task"
    )
      pageSet.add("Quick Task");
    else if (
      lower === "master work" ||
      lower === "masterwork" ||
      lower === "master_work"
    )
      pageSet.add("Master Work");
    else if (
      lower === "assign task" ||
      lower === "assigntask" ||
      lower === "assign_task"
    )
      pageSet.add("Assign Task");
    else if (
      lower === "work records" ||
      lower === "work details" ||
      lower === "workdetails" ||
      lower === "workrecords" ||
      lower === "work_records" ||
      lower === "work_tasks" ||
      lower === "worktasks"
    ) {
      pageSet.add("Work Records");
      pageSet.add("Work Details");
    } else if (lower === "delegation") pageSet.add("Delegation");
    else if (
      lower === "task" ||
      lower === "all tasks" ||
      lower === "alltasks" ||
      lower === "tasks" ||
      lower === "all_task"
    ) {
      pageSet.add("Task");
      pageSet.add("All Tasks");
    } else if (lower === "calendar") pageSet.add("Calendar");
    else if (
      lower === "holiday list" ||
      lower === "holidaylist" ||
      lower === "holiday" ||
      lower === "holiday_list"
    ) {
      pageSet.add("Holiday List");
      pageSet.add("Holiday");
      pageSet.add("Working Day Calendar");
    } else if (
      lower === "working day calendar" ||
      lower === "workingdaycalendar" ||
      lower === "working_day_calendar"
    ) {
      pageSet.add("Working Day Calendar");
      pageSet.add("Holiday List");
      pageSet.add("Holiday");
    } else if (
      lower === "admin approval" ||
      lower === "adminapproval" ||
      lower === "manager approval" ||
      lower === "admin_approval"
    )
      pageSet.add("Admin Approval");
    else if (
      lower === "mis report" ||
      lower === "misreport" ||
      lower === "mis_report" ||
      lower === "mis_reporting"
    )
      pageSet.add("MIS Report");
    else if (
      lower === "settings" ||
      lower === "setting" ||
      lower === "master setting" ||
      lower === "master_setting" ||
      lower === "mastersettings"
    )
      pageSet.add("Settings");
    else pageSet.add(name);
  };

  const processEntry = (entry) => {
    if (typeof entry !== "string") return;
    const trimmed = entry.trim();
    if (trimmed.startsWith("checklist_delegation.")) {
      const parts = trimmed.split(".");
      if (parts.length >= 2 && parts[1]) {
        mapToRouteLabel(parts[1]);
      }
    } else if (trimmed.startsWith("checklist.")) {
      const parts = trimmed.split(".");
      if (parts.length >= 2 && parts[1]) {
        mapToRouteLabel(parts[1]);
      }
    } else {
      mapToRouteLabel(trimmed);
    }
  };

  let rawMasterAccess = userData.master_user_system_page_access;
  if (typeof rawMasterAccess === "string") {
    try {
      let parsed = JSON.parse(rawMasterAccess);
      while (typeof parsed === "string") parsed = JSON.parse(parsed);
      rawMasterAccess = parsed;
    } catch (e) { }
  }

  if (Array.isArray(rawMasterAccess) && rawMasterAccess.length > 0) {
    rawMasterAccess.forEach(processEntry);
  } else if (
    rawMasterAccess &&
    typeof rawMasterAccess === "object" &&
    Object.keys(rawMasterAccess).length > 0
  ) {
    Object.keys(rawMasterAccess).forEach(processEntry);
  }

  if (pageSet.size === 0) {
    let rawPageAccess = userData.page_access;
    if (typeof rawPageAccess === "string") {
      try {
        let parsed = JSON.parse(rawPageAccess);
        while (typeof parsed === "string") parsed = JSON.parse(parsed);
        rawPageAccess = parsed;
      } catch (e) { }
    }
    if (Array.isArray(rawPageAccess)) {
      rawPageAccess.forEach(processEntry);
    }
  }

  return Array.from(pageSet);
};

const syncSubsystemSessions = (userObj) => {
  if (!userObj) return;
  const accessValue =
    userObj.user_access || userObj.shop_name || userObj.shop || "";
  localStorage.setItem(
    "user-name",
    userObj.user_name || userObj.username || "",
  );
  localStorage.setItem("user-id", userObj.id || "");
  localStorage.setItem("role", userObj.role || "");
  localStorage.setItem("email_id", userObj.email_id || userObj.email || "");
  localStorage.setItem("user_access", accessValue);
  localStorage.setItem("shop_name", userObj.shop_name || userObj.shop || "");
  localStorage.setItem("profile_image", userObj.profile_image || "");
  localStorage.setItem(
    "can_self_assign",
    userObj.can_self_assign === true ? "true" : "false",
  );
  localStorage.setItem(
    "designation",
    userObj.designation || userObj.Designation || "",
  );
  localStorage.setItem("employee_id", userObj.employee_id || "");

  const allowedPages = parseChecklistAllowedPages(userObj);
  localStorage.setItem("page_access", JSON.stringify(allowedPages));
  const masterAccessVal = userObj.master_user_system_page_access;
  localStorage.setItem(
    "master_user_system_page_access",
    typeof masterAccessVal === "string"
      ? masterAccessVal
      : JSON.stringify(masterAccessVal || []),
  );

  // 2. HR System Key (hr_user)
  localStorage.setItem("hr_user", JSON.stringify(userObj));

  const roleLower = (userObj.role || (typeof localStorage !== "undefined" ? localStorage.getItem("role") || localStorage.getItem("currentUserRole") : "") || "").toLowerCase().trim();
  const isSuperadmin = roleLower === "superadmin" || roleLower === "masteradmin";
  const isElevated = isSuperadmin || roleLower === "admin" || roleLower === "hod";
  const assignedShops = isSuperadmin ? [] : getUserAssignedShops(userObj);
  localStorage.setItem("assigned_shops", JSON.stringify(assignedShops));

  // 3. Inventory key (vishal_snacks_user)
  const mappedInventoryUser = {
    id: userObj.id,
    username: userObj.user_name || userObj.username,
    user_name: userObj.user_name || userObj.username,
    role: isSuperadmin ? "superadmin" : (roleLower === "admin" ? "admin" : (userObj.role || "operator")),
    shop_id: isSuperadmin ? null : (userObj.shop_id || null),
    shop_name: isSuperadmin ? null : (userObj.shop_name || userObj.user_access || null),
    user_access: isSuperadmin ? null : (userObj.user_access || userObj.shop_name || null),
    assigned_shops: isSuperadmin ? [] : assignedShops,
    shops: isSuperadmin ? [] : assignedShops,
    master_user_system_page_access: userObj.master_user_system_page_access,
    is_approved: true,
    page_access:
      userObj.page_access ||
      (isElevated
        ? [
          "entry_dashboard",
          "entry_purchases",
          "entry_closing",
          "entry_cashtally",
          "ledger_table",
          "ledger_reports",
          "ledger_purchases",
          "ledger_sales",
          "ledger_closing",
          "manager_report",
          "master_items",
          "master_vendors",
          "users_management",
        ]
        : [
          "entry_dashboard",
          "entry_purchases",
          "entry_closing",
          "entry_cashtally",
        ]),
    created_at: userObj.created_at || new Date().toISOString(),
  };
  localStorage.setItem(
    "vishal_snacks_user",
    JSON.stringify(mappedInventoryUser),
  );

  // 4. Petty Cash Keys
  localStorage.setItem(
    "currentUser",
    JSON.stringify({
      username: userObj.user_name || userObj.username || "",
      name: userObj.user_name || userObj.username || "User",
      role: userObj.role || "user",
      master_user_system_page_access: userObj.master_user_system_page_access,
      counter_access: userObj.counter_access || [],
      counterAccess: userObj.counter_access || [],
      pages: (() => {
        const parsedPages = parseAccessStrings(userObj.page_access);
        if (parsedPages.length > 0) return parsedPages;
        return userObj.master_user_system_page_access
          ? []
          : [
            "Dashboard",
            "Petty Cash Form",
            "Cash Tally - Counter 1",
            "Cash Tally - Counter 2",
            "Cash Tally - Counter 3",
            "Reports",
          ];
      })(),
      shops:
        isSuperadmin
          ? "all"
          : (assignedShops.length > 0 ? assignedShops : (userObj.shop_name ? [userObj.shop_name] : [])),
      initials: (userObj.user_name || userObj.username || "U")
        .substring(0, 2)
        .toUpperCase(),
      loginTime: new Date().toISOString(),
    }),
  );
  localStorage.setItem(
    "currentUserName",
    userObj.user_name || userObj.username || "User",
  );
  localStorage.setItem("currentUserRole", userObj.role || "user");
};

const clearSubsystemSessions = () => {
  localStorage.removeItem("user-name");
  localStorage.removeItem("user-id");
  localStorage.removeItem("role");
  localStorage.removeItem("email_id");
  localStorage.removeItem("user_access");
  localStorage.removeItem("profile_image");
  localStorage.removeItem("can_self_assign");
  localStorage.removeItem("designation");
  localStorage.removeItem("employee_id");
  localStorage.removeItem("page_access");
  localStorage.removeItem("master_user_system_page_access");
  localStorage.removeItem("hr_user");
  localStorage.removeItem("vishal_snacks_user");
  localStorage.removeItem("vishal_snacks_page");
  localStorage.removeItem("currentUser");
  localStorage.removeItem("currentUserName");
  localStorage.removeItem("currentUserRole");
  localStorage.removeItem("userSession");
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      console.error("Auth initialization error:", e);
      return null;
    }
  });

  const refreshUser = async () => {
    if (user?.id) {
      try {
        const { data } = await supabase
          .from("users")
          .select(
            "master_user_system_page_access, shop_name, user_access, counter_access, role, user_name, email_id, employee_id, profile_image",
          )
          .eq("id", user.id)
          .maybeSingle();
        if (data) {
          const updatedUser = {
            ...user,
            ...data,
            profile_image: data.profile_image || user.profile_image || "",
            employee_id: data.employee_id || user.employee_id || null,
            master_user_system_page_access: data.master_user_system_page_access,
            shop_name: data.shop_name,
            user_access: data.user_access,
            counter_access: data.counter_access,
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedUser));
          localStorage.setItem(
            "master_user_system_page_access",
            typeof data.master_user_system_page_access === "string"
              ? data.master_user_system_page_access
              : JSON.stringify(data.master_user_system_page_access),
          );
          syncSubsystemSessions(updatedUser);
          if (data.profile_image) {
            window.dispatchEvent(new Event("profile_image_updated"));
          }
          setUser(updatedUser);
          return updatedUser;
        }
      } catch (e) {
        console.error("Session master access sync error:", e);
      }
    }
  };

  useEffect(() => {
    let active = true;
    const isPublicPortalRoute =
      typeof window !== "undefined" &&
      [
        "/confirm-po/",
        "/transporter-confirmation/",
        "/receiver-confirmation/",
        "/vendor-portal/",
        "/vendor/",
        "/transporter-portal/",
        "/receiver-portal/",
        "/feedback",
        "/trader-invoice-form",
        "/register",
        "/login",
      ].some((prefix) => window.location.pathname.startsWith(prefix));

    const initCookieSession = async () => {
      if (isPublicPortalRoute && !user?.id) return;
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          if (data?.authenticated && data?.user) {
            const cookieUser = { ...(user || {}), ...data.user, system: user?.system || "checklist" };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(cookieUser));
            syncSubsystemSessions(cookieUser);
            setUser(cookieUser);
            return;
          }
        }
      } catch (e) {
        // Backend proxy might not be running in standalone preview; fall back safely
      }
      if (user?.id) {
        await issueSessionCookie(user.id);
        refreshUser();
      }
    };
    initCookieSession();
    return () => { active = false; };
  }, []);

  const tryChecklistLogin = async (trimmedInput, password, selectedRole = null) => {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (supabaseUrl && supabaseAnonKey) {
      try {
        const res = await fetch(`${supabaseUrl}/functions/v1/auth-login`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${supabaseAnonKey}`,
          },
          body: JSON.stringify({ identifier: trimmedInput, password }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.success && data?.token && data?.user) {
          try {
            await fetch("/api/auth/set-token", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ token: data.token }),
            });
          } catch {}
          return { success: true, user: data.user };
        }
        if (res.status === 401 || res.status === 403) {
          return {
            success: false,
            isInactive: Boolean(data?.isInactive),
            message: data?.message || "Invalid mobile number or password",
          };
        }
      } catch (edgeErr) {
        console.warn("auth-login edge function fallback:", edgeErr?.message);
      }
    }

    const cleanDigits = trimmedInput.replace(/\D/g, "");

    // 1. Resolve candidate user accounts by matching entered input against employee_id, user_name, email_id or number
    let candidates = [];
    try {
      const orConditions = [
        `user_name.ilike.${trimmedInput}`,
        `email_id.ilike.${trimmedInput}`,
        `employee_id.eq.${trimmedInput}`,
      ];
      if (cleanDigits) {
        orConditions.push(`employee_id.eq.${cleanDigits}`);
        orConditions.push(`number.eq.${cleanDigits}`);
      }

      const { data: matchedUsers } = await supabase
        .from("users")
        .select("id, user_name, email_id, number, status, role, employee_id")
        .or(orConditions.join(","));

      if (matchedUsers && Array.isArray(matchedUsers) && matchedUsers.length > 0) {
        const activeUsers = matchedUsers.filter(
          (u) => (u.status || "active").toLowerCase().trim() === "active"
        );
        if (activeUsers.length === 0) {
          return { success: false, isInactive: true };
        }

        if (selectedRole) {
          const targetRole = selectedRole.toLowerCase().trim();
          const roleMatched = activeUsers.filter((u) => {
            const uRole = (u.role || "").toLowerCase().trim();
            if (targetRole === "hod") return uRole === "hod";
            if (targetRole === "admin") return uRole === "admin" || uRole === "superadmin" || uRole === "masteradmin";
            if (targetRole === "manager") return uRole === "manager";
            if (targetRole === "user") return uRole === "user" || uRole === "employee";
            return uRole === targetRole;
          });
          const others = activeUsers.filter((u) => !roleMatched.includes(u));
          candidates = [...roleMatched, ...others];
        } else {
          candidates = activeUsers;
        }
      }
    } catch (err) {
      console.error("Error matching user in users table:", err);
    }

    // Build candidate handles to attempt secure_login
    const candidateHandles = [];
    candidates.forEach((u) => {
      if (u.user_name && !candidateHandles.includes(u.user_name)) candidateHandles.push(u.user_name);
      if (u.email_id && !candidateHandles.includes(u.email_id)) candidateHandles.push(u.email_id);
    });
    if (!candidateHandles.includes(trimmedInput)) {
      candidateHandles.push(trimmedInput);
    }

    // Password variations to try:
    // 1. As entered (e.g. "107" or "EMP-107")
    // 2. Without "EMP-" / "emp-" prefix if user entered "EMP-107" -> "107"
    // 3. With "EMP-" prefix if user entered "107" -> "EMP-107"
    const passwordVariations = [password];
    const strippedPass = password.replace(/^emp[-_ ]?/i, "");
    if (strippedPass && strippedPass !== password) {
      passwordVariations.push(strippedPass);
    }
    const empPrefixPass = `EMP-${strippedPass}`;
    if (!passwordVariations.includes(empPrefixPass)) {
      passwordVariations.push(empPrefixPass);
    }

    // 2. Try secure_login for each candidate handle and password variation until one succeeds
    for (const handle of candidateHandles) {
      for (const p of passwordVariations) {
        const { data: rpcData, error: rpcError } = await supabase.rpc(
          "secure_login",
          {
            input_username: handle,
            input_password: p,
          },
        );

        if (
          !rpcError &&
          rpcData &&
          (Array.isArray(rpcData) ? rpcData.length > 0 : rpcData)
        ) {
          let userObj = Array.isArray(rpcData) ? rpcData[0] : rpcData;

          const userStatus = (userObj.status || "active").toLowerCase().trim();
          if (userStatus !== "active") {
            return { success: false, isInactive: true };
          }

          return { success: true, user: userObj };
        }
      }
    }

    return { success: false };
  };

  const login = async (identifier, password, selectedRole = "user") => {
    const trimmedInput = identifier.trim();

    const checklistRes = await tryChecklistLogin(trimmedInput, password, selectedRole);
    if (checklistRes.success) {
      const userObj = { ...checklistRes.user, system: "checklist" };
      const userRole = (userObj.role || "user").toLowerCase().trim();
      const isMaster =
        (userObj.user_name || userObj.username || "").toLowerCase().trim() ===
        "masteradmin";

      // Strict role matching check
      let isRoleValid = false;
      if (selectedRole === "admin") {
        isRoleValid = isMaster || userRole === "admin" || userRole === "superadmin";
      } else if (selectedRole === "HOD") {
        isRoleValid = userRole === "hod";
      } else if (selectedRole === "manager") {
        isRoleValid = userRole === "manager";
      } else if (selectedRole === "user") {
        isRoleValid =
          !isMaster &&
          userRole !== "admin" &&
          userRole !== "manager" &&
          userRole !== "hod" &&
          userRole !== "superadmin";
      }

      if (!isRoleValid) {
        return {
          success: false,
          message: `Access Denied: Your account role (${userObj.role || "user"}) cannot log in as ${selectedRole.toUpperCase()}. Please select ${userRole.toUpperCase()} option.`,
        };
      }

      const serverUser = await issueSessionCookie(userObj.id);
      const mergedUser = { ...userObj, ...(serverUser || {}), system: "checklist" };
      const { password: _pwd, token: _tok, session_token: _stok, ...safeUserObj } = mergedUser;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(safeUserObj));
      syncSubsystemSessions(safeUserObj);
      setUser(safeUserObj);
      const visibleSystems = isUserSuperadmin(safeUserObj) ? null : getVisibleSystems(safeUserObj);
      const redirect = (!visibleSystems || visibleSystems.some((s) => s.id === "checklist"))
        ? "/dashboard/admin"
        : (visibleSystems[0]?.subtabs?.find((st) => st.to && st.type !== "header")?.to || "/systems/profile");
      return { success: true, redirect };
    } else if (checklistRes.isInactive) {
      return {
        success: false,
        message:
          "Account Inactive: Your user account is set to inactive. Access denied. Please contact admin.",
      };
    }

    // Only attempt @gmail.com fallback if input is an alphabetic username (NOT a phone number or employee ID)
    const isDigitsOnly = /^\d+$/.test(trimmedInput);
    const isEmpId = /^emp[-_ ]?\d+$/i.test(trimmedInput);
    const couldBeEmailUsername =
      !trimmedInput.includes("@") &&
      !isDigitsOnly &&
      !isEmpId &&
      /[a-zA-Z]/.test(trimmedInput);

    if (couldBeEmailUsername) {
      const fallbackChecklistRes = await tryChecklistLogin(
        `${trimmedInput}@gmail.com`,
        password,
        selectedRole,
      );
      if (fallbackChecklistRes.success) {
        const userObj = { ...fallbackChecklistRes.user, system: "checklist" };
        const userRole = (userObj.role || "user").toLowerCase().trim();
        const isMaster =
          (userObj.user_name || userObj.username || "").toLowerCase().trim() ===
          "masteradmin";

        let isRoleValid = false;
        if (selectedRole === "admin") {
          isRoleValid = isMaster || userRole === "admin" || userRole === "superadmin";
        } else if (selectedRole === "HOD") {
          isRoleValid = userRole === "hod";
        } else if (selectedRole === "manager") {
          isRoleValid = userRole === "manager";
        } else if (selectedRole === "user") {
          isRoleValid =
            !isMaster &&
            userRole !== "admin" &&
            userRole !== "manager" &&
            userRole !== "hod" &&
            userRole !== "superadmin";
        }

        if (!isRoleValid) {
          return {
            success: false,
            message: `Access Denied: Your account role (${userObj.role || "user"}) cannot log in as ${selectedRole.toUpperCase()}. Please select ${userRole.toUpperCase()} option.`,
          };
        }

        const serverUser = await issueSessionCookie(userObj.id);
        const mergedUser = { ...userObj, ...(serverUser || {}), system: "checklist" };
        const { password: _pwd, token: _tok, session_token: _stok, ...safeUserObj } = mergedUser;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(safeUserObj));
        syncSubsystemSessions(safeUserObj);
        setUser(safeUserObj);
        const visibleSystems = isUserSuperadmin(safeUserObj) ? null : getVisibleSystems(safeUserObj);
        const redirect = (!visibleSystems || visibleSystems.some((s) => s.id === "checklist"))
          ? "/dashboard/admin"
          : (visibleSystems[0]?.subtabs?.find((st) => st.to && st.type !== "header")?.to || "/systems/profile");
        return { success: true, redirect };
      } else if (fallbackChecklistRes && fallbackChecklistRes.isInactive) {
        return {
          success: false,
          message:
            "Account Inactive: Your user account is set to inactive. Access denied. Please contact admin.",
        };
      }
    }

    return { success: false, message: "Invalid mobile number or password" };
  };

  const logout = () => {
    clearSessionCookie();
    localStorage.removeItem(STORAGE_KEY);
    clearSubsystemSessions();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, refreshUser, setUser }}>
      {children}
    </AuthContext.Provider>
  );
};
