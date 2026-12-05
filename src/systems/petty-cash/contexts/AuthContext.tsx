// src/contexts/AuthContext.tsx
import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { supabase } from '../supabase';

// ----- Types -----

export interface User {
  username: string;
  name: string;
  role: string;
  pages: string[];
  shops: string[] | 'all';
  initials: string;
  loginTime: string;
  counterAccess?: string[];
  employee_id?: string | number;
  [key: string]: any;
}

interface AuthContextType {
  user: User | null;
  setUser: (user: User | null) => void;
  login: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  isAuthenticated: boolean;
  isAdmin: () => boolean;
  hasPageAccess: (pageName: string) => boolean;
  hasPageModifyAccess: (pageName: string) => boolean;
  hasShopAccess: (shopName: string) => boolean;
  hasCounterAccess: (counter: string | number) => boolean;
  getAllowedCounters: () => string[];
  refreshUserData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// ----- Utilities & Constants -----

const PAGE_ALIASES: Record<string, string[]> = {
  "bankaudit": ["bankaudit", "bank audit", "bank-audit"],
  "bank audit": ["bankaudit", "bank audit", "bank-audit"],
  "pettycashform": ["patecashform", "pettycash", "patecash", "formentry", "pettycashformentry"],
  "pettycashformentry": ["patecashform", "pettycash", "patecash", "formentry", "pettycashform"],
  "cashtallycounter1": ["counter1", "cashtally1"],
  "cashtallycounter2": ["counter2", "cashtally2"],
  "cashtallycounter3": ["counter3", "cashtally3"],
  "counterinformation": ["counter1", "cashtally1", "counter2", "cashtally2", "counter3", "cashtally3", "counterinformation", "cashtallycounter1", "cashtallycounter2", "cashtallycounter3"],
  "cashtallycounter": ["counter1", "cashtally1", "counter2", "cashtally2", "counter3", "cashtally3", "counterinformation", "cashtallycounter1", "cashtallycounter2", "cashtallycounter3", "cashtallycounter"],
  "dashboard": ["home"],
  "reports": ["report", "financialreports"],
  "financialreports": ["reports", "report"]
};

/** Pages parser: handles both array from Supabase and raw strings */
export const parsePages = (raw: any): string[] => {
  if (Array.isArray(raw)) return raw;
  if (!raw) return [];
  const str = raw.toString().replace(/[{}]/g, "").trim();
  if (!str) return [];
  return str.split(",").map((p: string) => p.trim()).filter((p: string) => p.length > 0);
};

export const parseShops = (raw: any): string[] | 'all' => {
  if (!raw) return [];

  let strArr: string[] = [];
  if (Array.isArray(raw)) {
    strArr = raw.map(v => String(v));
  } else {
    strArr = [String(raw)];
  }

  const NON_SHOP_TOKENS = new Set([
    'admin', 'superadmin', 'masteradmin', 'user', 'employee', 'manager',
    'hod', 'operator', 'staff', 'all', 'n/a', 'no shop', 'none', 'null',
    'undefined'
  ]);

  const items = strArr
    .flatMap(item => item.replace(/[{}]/g, "").split(","))
    .map(s => s.trim())
    .filter(s => s && !NON_SHOP_TOKENS.has(s.toLowerCase()));

  return items;
};

export const parseCounterAccess = (raw: any): string[] => {
  if (Array.isArray(raw)) return raw.map(v => String(v).trim());
  if (!raw) return [];
  const str = raw.toString().replace(/[{}]/g, "").trim();
  if (!str) return [];
  return str.split(",").map((p: string) => p.trim()).filter((p: string) => p.length > 0);
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUserState] = useState<User | null>(() => {
    try {
      // 1. Intercept SSO auth parameters if present
      const params = new URLSearchParams(window.location.search);
      const authData = params.get('auth');
      if (authData) {
        const userData = JSON.parse(decodeURIComponent(authData));
        if (userData) {
          const mappedUser: User = {
            username: userData.user_name || userData.username || userData.name || "User",
            name: userData.user_name || userData.username || userData.name || "User",
            role: userData.role || "user",
            pages: userData.page_access || (userData.master_user_system_page_access ? [] : ['Dashboard', 'Petty Cash Form', 'Cash Tally - Counter 1', 'Cash Tally - Counter 2', 'Cash Tally - Counter 3', 'Reports']),
            shops: ['superadmin', 'masteradmin'].includes((userData.role || '').toLowerCase().trim())
              ? 'all'
              : (userData.shop_name ? [userData.shop_name] : parseShops(userData.shops || userData.assigned_shops || userData.user_access)),
            initials: (userData.user_name || userData.username || "U").substring(0, 2).toUpperCase(),
            loginTime: new Date().toISOString()
          };
          localStorage.setItem('currentUser', JSON.stringify(mappedUser));
          localStorage.setItem('currentUserName', mappedUser.name);
          localStorage.setItem('currentUserRole', mappedUser.role);

          // Clear query params to keep URL clean
          const newUrl = window.location.pathname;
          window.history.replaceState({}, document.title, newUrl);
          return mappedUser;
        }
      }
    } catch (e) {
      console.error('[AuthContext] Failed to parse SSO auth details:', e);
    }

    const saved = localStorage.getItem('currentUser');
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as User;
        // Normalize pages to an array instead of discarding valid sessions
        parsed.pages = Array.isArray(parsed.pages) ? parsed.pages : parsePages(parsed.pages);
        return parsed;
      } catch (err) {
        console.error('[AuthContext] Failed to parse saved session:', err);
        localStorage.removeItem('currentUser');
      }
    }

    // Fallback to master drinqkart_user session if currentUser was missing
    const masterRaw = localStorage.getItem('drinqkart_user');
    if (masterRaw) {
      try {
        const u = JSON.parse(masterRaw);
        if (u) {
          const roleLower = (u.role || '').toLowerCase().trim();
          const isSuper = roleLower === 'superadmin' || roleLower === 'masteradmin';
          const parsedPages = parsePages(u.page_access || u.pages);
          return {
            username: u.user_name || u.username || '',
            name: u.user_name || u.username || 'User',
            role: u.role || 'user',
            master_user_system_page_access: u.master_user_system_page_access,
            counter_access: parseCounterAccess(u.counter_access || u.counterAccess),
            counterAccess: parseCounterAccess(u.counter_access || u.counterAccess),
            pages: parsedPages.length > 0
              ? parsedPages
              : (u.master_user_system_page_access
                  ? []
                  : ['Dashboard', 'Petty Cash Form', 'Cash Tally - Counter 1', 'Cash Tally - Counter 2', 'Cash Tally - Counter 3', 'Reports']),
            shops: isSuper ? 'all' : (u.shop_name ? [u.shop_name] : parseShops(u.shops || u.assigned_shops || u.user_access)),
            initials: (u.user_name || u.username || 'U').substring(0, 2).toUpperCase(),
            loginTime: new Date().toISOString()
          };
        }
      } catch (err) {
        console.error('[AuthContext] Failed to hydrate from drinqkart_user:', err);
      }
    }
    return null;
  });

  const [isSyncing, setIsSyncing] = useState(false);

  // Initial Sync Logic: Fetch latest permissions on mount if logged in
  useEffect(() => {
    if (user && !isSyncing) {
      refreshUserData();
    }
  }, []); // Run once on mount

  useEffect(() => {
    if (user) {
      localStorage.setItem('currentUser', JSON.stringify(user));
      localStorage.setItem('currentUserName', user.name);
      localStorage.setItem('currentUserRole', user.role);
    } else {
      localStorage.removeItem('currentUser');
      localStorage.removeItem('currentUserName');
      localStorage.removeItem('currentUserRole');
      localStorage.removeItem('userSession');
    }
  }, [user]);

  const setUser = (newUser: User | null) => {
    setUserState(newUser);
  };

  const isAdmin = (): boolean => {
    const roleLower = (user?.role || (typeof localStorage !== 'undefined' ? localStorage.getItem('role') || localStorage.getItem('currentUserRole') : '') || '').toLowerCase().trim();
    return roleLower === 'admin' || roleLower === 'masteradmin' || roleLower === 'superadmin' || roleLower === 'hod';
  };

  /** 
   * Fetches latest user data from the users table (or petty_cash_user fallback) to sync permissions.
   */
  const refreshUserData = async () => {
    if (!user) return;
    const searchName = user.username || user.name;
    if (!searchName) return;
    setIsSyncing(true);
    // console.log(`[AuthContext] Refreshing data for: ${searchName} via Supabase...`);

    try {
      let data: any = null;
      let { data: usersData } = await supabase
        .from('users')
        .select('*')
        .eq('user_name', searchName)
        .maybeSingle();

      if (usersData) {
        data = usersData;
      } else {
        const { data: pcData } = await supabase
          .from('petty_cash_user')
          .select('*')
          .eq('username', searchName)
          .maybeSingle();
        data = pcData;
      }

      if (data) {
        const name = data.user_name || data.name || data.username || "";
        const role = data.role || "User";
        const pages = parsePages(data.pages || data.master_user_system_page_access);
        const isSuperadminUser = ['superadmin', 'masteradmin'].includes((role || '').toLowerCase().trim());
        const shops = isSuperadminUser ? 'all' : (data.shop_name ? [data.shop_name] : parseShops(data.shops || data.assigned_shops || data.user_access));
        const counterAccess = parseCounterAccess(data.counter_access);

        const initials = name
          .split(' ')
          .map((n: string) => n[0] || '')
          .join('')
          .toUpperCase()
          .slice(0, 2) || 'U';

        setUserState(prev => {
          if (!prev) return null;
          const hasChanged =
            prev.role !== role ||
            JSON.stringify(prev.pages) !== JSON.stringify(pages) ||
            JSON.stringify(prev.shops) !== JSON.stringify(shops) ||
            JSON.stringify(prev.counterAccess) !== JSON.stringify(counterAccess) ||
            prev.name !== name;

          if (hasChanged) {
            // console.log("[AuthContext] User permissions updated from Supabase.");
            return {
              ...prev,
              name,
              role,
              pages,
              shops,
              initials,
              counterAccess
            };
          }
          return prev;
        });
      }
    } catch (err) {
      console.error("[AuthContext] Sync failed:", err);
    } finally {
      setIsSyncing(false);
    }
  };

  const login = async (username: string, password: string): Promise<{ success: boolean; error?: string }> => {
    const inputUser = username.trim().toLowerCase();
    const inputPass = password.trim();

    // console.log(`[AuthContext] Supabase login attempt for: "${inputUser}"`);

    try {
      let data: any = null;
      let { data: usersData, error } = await supabase
        .from('users')
        .select('*')
        .ilike('user_name', inputUser)
        .maybeSingle();

      if (!usersData) {
        const pcRes = await supabase
          .from('petty_cash_user')
          .select('*')
          .eq('username', inputUser)
          .maybeSingle();
        data = pcRes.data;
        if (pcRes.error) error = pcRes.error;
      } else {
        data = usersData;
      }

      if (error && !data) {
        console.error("[AuthContext] Supabase login query error:", error);
        return { success: false, error: "Authentication service unavailable." };
      }

      if (!data) {
        console.warn(`[AuthContext] Login FAILED: No user found matching "${inputUser}"`);
        return { success: false, error: "Invalid User ID or password." };
      }

      if (data.password === inputPass) {
        const name = data.user_name || data.name || data.username || "";
        const role = data.role || "User";
        const pages = parsePages(data.pages || data.master_user_system_page_access);
        const shops = parseShops(data.shops || data.shop_name || data.user_access);
        const counterAccess = parseCounterAccess(data.counter_access);

        const initials = name
          .split(' ')
          .map((n: string) => n[0] || '')
          .join('')
          .toUpperCase()
          .slice(0, 2) || 'U';

        const userData: User = {
          username: inputUser,
          name,
          role,
          pages,
          shops,
          initials,
          loginTime: new Date().toISOString(),
          counterAccess,
        };

        setUserState(userData);
        // console.log(`[AuthContext] Supabase Login SUCCESS for: ${name}`);
        return { success: true };
      }

      console.warn(`[AuthContext] Login FAILED: Password mismatch for "${inputUser}"`);
      return { success: false, error: "Invalid User ID or password." };
    } catch (err) {
      console.error("[AuthContext] Login Error:", err);
      return { success: false, error: "Connection error. Please try again." };
    }
  };

  const logout = () => {
    setUserState(null);
  };

  const getMasterPermissions = (): string[] => {
    try {
      const currentUserStr = localStorage.getItem("currentUser");
      if (currentUserStr) {
        const u = JSON.parse(currentUserStr);
        const rawAccess = u && (u.master_user_system_page_access || u.pages);
        if (rawAccess) {
          if (Array.isArray(rawAccess)) {
            return rawAccess.map(v => String(v));
          }
          if (typeof rawAccess === "string") {
            try {
              const parsed = JSON.parse(rawAccess);
              if (Array.isArray(parsed)) return parsed.map(v => String(v));
            } catch (e) { }
          }
        }
      }
    } catch (e) { }

    try {
      const raw = localStorage.getItem("master_user_system_page_access");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.map(v => String(v));
        }
      }
    } catch (e) { }

    try {
      const hrUserStr = localStorage.getItem("hr_user");
      if (hrUserStr) {
        const hr = JSON.parse(hrUserStr);
        const rawAccess = hr && hr.master_user_system_page_access;
        if (rawAccess) {
          if (Array.isArray(rawAccess)) {
            return rawAccess.map(v => String(v));
          }
          if (typeof rawAccess === "string") {
            return JSON.parse(rawAccess);
          }
        }
      }
    } catch (e) { }

    if (user && Array.isArray(user.pages)) {
      return user.pages;
    }
    return [];
  };

  const isSuperadminUser = (): boolean => {
    const roleLower = (user?.role || (typeof localStorage !== 'undefined' ? localStorage.getItem('role') || localStorage.getItem('currentUserRole') : '') || '').toLowerCase().trim();
    return roleLower === 'superadmin' || roleLower === 'masteradmin' || roleLower === 'hod';
  };

  const hasPageAccess = (pageName: string): boolean => {
    if (!user) return false;
    if (isSuperadminUser()) return true;

    const normalize = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
    const target = normalize(pageName);

    // Enforcement: Reports / Financial Reports only visible to admin & manager
    if (target === "reports" || target === "financialreports") {
      const roleLower = (user.role || '').toLowerCase().trim();
      if (roleLower !== "admin" && roleLower !== "manager" && roleLower !== "masteradmin" && roleLower !== "hod") {
        return false;
      }
    }

    const masterPermissions = getMasterPermissions();

    if (masterPermissions.length > 0) {
      // Parse permission keys if they are structured like "system.page.access"
      const userPages = masterPermissions.map(p => {
        const parts = p.split('.');
        if (parts.length >= 2) {
          return normalize(parts[1]);
        }
        return normalize(p);
      });

      if (userPages.includes(target)) return true;

      const targetAliases = PAGE_ALIASES[target] || [];
      if (userPages.some(up => targetAliases.includes(up))) return true;

      return false;
    }

    return isAdmin() || (user.role || '').toLowerCase() === 'manager';
  };

  const hasPageModifyAccess = (pageName: string): boolean => {
    if (!user) return false;
    // Superadmin has supreme unrestricted modify authority
    if (isSuperadminUser()) return true;

    const masterPermissions = getMasterPermissions();
    const normalize = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
    const target = normalize(pageName);

    // If masterPermissions exist, check for explicit .modify / (Modify) permission
    if (masterPermissions.length > 0) {
      const hasDottedModify = masterPermissions.some(p => {
        const parts = p.split('.');
        if (parts.length >= 3) {
          const pgName = parts[1];
          const action = parts[2];
          const normPgName = normalize(pgName);
          const matchesTarget = normPgName === target ||
            (PAGE_ALIASES[target] && PAGE_ALIASES[target].includes(normPgName)) ||
            (PAGE_ALIASES[normPgName] && PAGE_ALIASES[normPgName].includes(target));
          return matchesTarget && action.toLowerCase() === 'modify';
        }
        const pNorm = normalize(p);
        const matchesTarget = pNorm.includes(target) || (PAGE_ALIASES[target] && PAGE_ALIASES[target].some(alias => pNorm.includes(alias)));
        return matchesTarget && (pNorm.includes('modify') || pNorm.includes('edit'));
      });
      return hasDottedModify;
    }

    // Legacy fallback for systems where masterPermissions are not configured
    const roleLower = (user.role || '').toLowerCase().trim();
    return roleLower === 'admin' || roleLower === 'manager' || roleLower === 'masteradmin' || roleLower === 'hod' || roleLower === 'user' || roleLower === 'employee';
  };

  const hasShopAccess = (shopName: string): boolean => {
    if (!user) return false;
    const roleLower = (user.role || '').toLowerCase().trim();
    if (roleLower === 'superadmin' || roleLower === 'masteradmin' || roleLower === 'hod') return true;
    if (user.shops === 'all') return roleLower === 'superadmin' || roleLower === 'masteradmin' || roleLower === 'hod';
    if (!user.shops) return false;

    const rawList = Array.isArray(user.shops) ? user.shops : [user.shops];
    const shopList = rawList
      .flatMap(item => String(item).replace(/[{}]/g, "").split(","))
      .map(s => s.trim())
      .filter(Boolean);

    if (shopList.length === 0) {
      return false;
    }

    const normShop = shopName?.trim().toLowerCase();
    return shopList.some(
      (s) => s.toLowerCase() === normShop
    );
  };

  const hasCounterAccess = (counter: string | number): boolean => {
    if (!user) return false;
    const cStr = String(counter).trim().toUpperCase();

    let userCounters: string[] = [];
    if (Array.isArray(user.counterAccess)) {
      userCounters = user.counterAccess;
    }

    if (userCounters.length === 0) {
      try {
        const userStr = localStorage.getItem("currentUser");
        const hrUserStr = localStorage.getItem("hr_user");
        let rawAccess = null;

        if (userStr) {
          const u = JSON.parse(userStr);
          rawAccess = u && (u.counter_access || u.counterAccess);
        }
        if (!rawAccess && hrUserStr) {
          const hr = JSON.parse(hrUserStr);
          rawAccess = hr && (hr.counter_access || hr.counterAccess);
        }

        if (rawAccess) {
          if (Array.isArray(rawAccess)) {
            userCounters = rawAccess.map((c: any) => String(c).trim().toUpperCase()).filter(Boolean);
          } else if (typeof rawAccess === "string") {
            userCounters = rawAccess.split(",").map((c: any) => String(c).trim().toUpperCase()).filter(Boolean);
          }
        }
      } catch (e) {
        console.error("[AuthContext] Error parsing counter access fallback:", e);
      }
    }

    if (userCounters.length === 0 || userCounters.some(c => String(c).trim().toLowerCase() === 'all')) {
      return true;
    }

    const normalize = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
    const target = normalize(cStr);

    return userCounters.map(c => normalize(c)).includes(target);
  };

  const getAllowedCounters = (): string[] => {
    const defaultAll = ["COUNTER-1", "COUNTER-2", "COUNTER-3", "COUNTER-4"];

    let userCounters: string[] = [];
    if (user && Array.isArray(user.counterAccess) && user.counterAccess.length > 0) {
      userCounters = user.counterAccess;
    }

    if (userCounters.length === 0) {
      try {
        const userStr = localStorage.getItem("currentUser");
        const hrUserStr = localStorage.getItem("hr_user");
        let rawAccess = null;

        if (userStr) {
          const u = JSON.parse(userStr);
          rawAccess = u && (u.counter_access || u.counterAccess);
        }
        if (!rawAccess && hrUserStr) {
          const hr = JSON.parse(hrUserStr);
          rawAccess = hr && (hr.counter_access || hr.counterAccess);
        }

        if (rawAccess) {
          if (Array.isArray(rawAccess)) {
            userCounters = rawAccess.map((c: any) => String(c).trim().toUpperCase()).filter(Boolean);
          } else if (typeof rawAccess === "string") {
            userCounters = rawAccess.split(",").map((c: any) => String(c).trim().toUpperCase()).filter(Boolean);
          }
        }
      } catch (e) { }
    }

    if (userCounters.length > 0 && !userCounters.some(c => String(c).trim().toLowerCase() === 'all')) {
      const counters: string[] = [];
      userCounters.forEach(c => {
        const normalizedVal = String(c).trim().toUpperCase();
        if (normalizedVal && !counters.includes(normalizedVal)) {
          counters.push(normalizedVal);
        }
      });
      if (counters.length > 0) {
        // console.log('[Counter Access Debug] Frontend allowedCounters state from assigned user permissions:', counters);
        return counters;
      }
    }

    // console.log('[Counter Access Debug] Frontend allowedCounters fallback to defaultAll:', defaultAll);
    return defaultAll;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        login,
        logout,
        isAuthenticated: !!user,
        isAdmin,
        hasPageAccess,
        hasPageModifyAccess,
        hasShopAccess,
        hasCounterAccess,
        getAllowedCounters,
        refreshUserData
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};