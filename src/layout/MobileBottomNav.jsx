import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Home, ListTodo, LayoutGrid, BarChart3, User, X, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { getVisibleSystems, getActiveSystem } from './systemsConfig';

const getFirstValidRoute = (system) => {
  if (!system?.subtabs) return null;
  const first = system.subtabs.find((st) => st.to && st.type !== 'header');
  return first?.to || null;
};

const getDashboardRoute = (system, visibleSystems) => {
  const findDash = (sys) =>
    sys?.subtabs?.find(
      (st) => st.to && st.type !== 'header' && (st.label || '').toLowerCase().includes('dashboard')
    )?.to;

  return findDash(system) || visibleSystems.map(findDash).find(Boolean) || null;
};

export default function MobileBottomNav() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const visibleSystems = getVisibleSystems(user);
  const activeSystem = getActiveSystem(visibleSystems, location.pathname);
  const dashboardRoute = getDashboardRoute(activeSystem, visibleSystems);

  const isHome = location.pathname === '/systems/home';
  const isTasks = location.pathname.startsWith('/dashboard/task');
  const isProfile = location.pathname.startsWith('/systems/profile');
  const isDashboard = Boolean(dashboardRoute && location.pathname === dashboardRoute);

  const handleSystemSelect = (sys) => {
    const target = getFirstValidRoute(sys);
    setIsMenuOpen(false);
    if (target) {
      navigate(target);
    }
  };

  return (
    <>
      {/* Animated Systems Menu Sheet (Mobile & Tablet) */}
      <AnimatePresence>
        {isMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMenuOpen(false)}
              className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="relative z-10 bg-white rounded-t-3xl shadow-2xl border-t border-gray-100 max-h-[75vh] flex flex-col pb-6"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                <div>
                  <h3 className="text-base font-bold text-gray-900">All Systems</h3>
                  <p className="text-xs text-gray-500">Select a module to open</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMenuOpen(false)}
                  className="p-2 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200"
                  aria-label="Close menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-y-auto px-4 py-3 space-y-1.5">
                {visibleSystems.map((sys) => {
                  const Icon = sys.icon || LayoutGrid;
                  const isActive = activeSystem?.id === sys.id;
                  return (
                    <button
                      key={sys.id}
                      type="button"
                      onClick={() => handleSystemSelect(sys)}
                      className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-left transition-colors ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-700 font-semibold'
                          : 'bg-gray-50/70 hover:bg-gray-100 text-gray-800'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive ? 'bg-indigo-600 text-white' : 'bg-white text-indigo-600 shadow-xs'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className="text-sm truncate">{sys.label || sys.name}</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 5-Tab Footer (Mobile & Tablet) */}
      <nav
        aria-label="Mobile and tablet navigation"
        className="lg:hidden shrink-0 w-full z-40 bg-white/95 backdrop-blur-md border-t border-gray-200 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(0,0,0,0.06)]"
      >
        <div className="grid grid-cols-5 items-end h-16 max-w-2xl mx-auto">
          {/* 1. Home */}
          <button
            type="button"
            onClick={() => navigate('/systems/home')}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[11px] font-medium transition-colors ${
              isHome ? 'text-indigo-600' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            <Home className="w-5 h-5" />
            <span>Home</span>
          </button>

          {/* 2. All Tasks */}
          <button
            type="button"
            onClick={() => navigate('/dashboard/task')}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[11px] font-medium transition-colors ${
              isTasks ? 'text-indigo-600' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            <ListTodo className="w-5 h-5" />
            <span>All Tasks</span>
          </button>

          {/* 3. Menu (Center, Larger & Elevated) */}
          <div className="flex flex-col items-center justify-end h-full pb-1.5">
            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              className="flex flex-col items-center justify-center -mt-5 group"
              aria-label="Open systems menu"
            >
              <span
                className={`w-13 h-13 rounded-2xl flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
                  isMenuOpen
                    ? 'bg-indigo-700 text-white ring-4 ring-indigo-100'
                    : 'bg-indigo-600 text-white hover:bg-indigo-700'
                }`}
              >
                <LayoutGrid className="w-6 h-6" />
              </span>
              <span
                className={`text-[11px] font-semibold mt-1 ${
                  isMenuOpen ? 'text-indigo-600' : 'text-gray-700'
                }`}
              >
                Menu
              </span>
            </button>
          </div>

          {/* 4. Dashboard */}
          <button
            type="button"
            disabled={!dashboardRoute}
            onClick={() => dashboardRoute && navigate(dashboardRoute)}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[11px] font-medium transition-colors ${
              !dashboardRoute
                ? 'text-gray-300 cursor-not-allowed'
                : isDashboard
                ? 'text-indigo-600'
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            <BarChart3 className="w-5 h-5" />
            <span>Dashboard</span>
          </button>

          {/* 5. Profile */}
          <button
            type="button"
            onClick={() => navigate('/systems/profile')}
            className={`flex flex-col items-center justify-center h-full gap-1 text-[11px] font-medium transition-colors ${
              isProfile ? 'text-indigo-600' : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            <User className="w-5 h-5" />
            <span>Profile</span>
          </button>
        </div>
      </nav>
    </>
  );
}
