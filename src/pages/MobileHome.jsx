import { useNavigate } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getVisibleSystems } from '../layout/systemsConfig';

const PRIMARY_SYSTEM_IDS = ['checklist', 'hr', 'purchase', 'business-overview'];

const getFirstValidRoute = (system) => {
  if (!system?.subtabs) return null;
  const first = system.subtabs.find((st) => st.to && st.type !== 'header');
  return first?.to || null;
};

export default function MobileHome() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const visibleSystems = getVisibleSystems(user);

  const primarySystems = PRIMARY_SYSTEM_IDS
    .map((id) => visibleSystems.find((s) => s.id === id))
    .filter(Boolean);

  const otherSystems = visibleSystems.filter((s) => !PRIMARY_SYSTEM_IDS.includes(s.id));

  const openSystem = (sys) => {
    const target = getFirstValidRoute(sys);
    if (target) navigate(target);
  };

  return (
    <div className="space-y-5 px-2 py-3 sm:px-4">
      {/* Top 4-column row: Primary Systems */}
      {primarySystems.length > 0 && (
        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2.5 px-0.5">
            Core Systems
          </h2>
          <div className="grid grid-cols-4 gap-2.5 sm:gap-3.5">
            {primarySystems.map((sys) => {
              const Icon = sys.icon || LayoutGrid;
              return (
                <button
                  key={sys.id}
                  type="button"
                  onClick={() => openSystem(sys)}
                  className="flex flex-col items-center justify-center gap-2 p-3 sm:p-4 bg-white rounded-2xl border border-gray-200/80 shadow-xs hover:border-indigo-300 hover:shadow-sm active:scale-95 transition-all text-center"
                >
                  <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <Icon className="w-5 h-5 sm:w-6 sm:h-6" />
                  </div>
                  <span className="text-[11px] sm:text-xs font-semibold text-gray-800 leading-tight line-clamp-2">
                    {sys.label || sys.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Second 5-column row: Remaining Accessible Modules */}
      {otherSystems.length > 0 && (
        <section>
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2.5 px-0.5">
            More Modules
          </h2>
          <div className="grid grid-cols-5 gap-2 sm:gap-3">
            {otherSystems.map((sys) => {
              const Icon = sys.icon || LayoutGrid;
              return (
                <button
                  key={sys.id}
                  type="button"
                  onClick={() => openSystem(sys)}
                  className="flex flex-col items-center justify-center gap-1.5 p-2 sm:p-3 bg-white rounded-xl border border-gray-200/80 shadow-xs hover:border-indigo-300 active:scale-95 transition-all text-center"
                >
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] sm:text-[11px] font-medium text-gray-700 leading-tight line-clamp-2">
                    {sys.label || sys.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* User Activity & Quick Actions */}
      <section className="bg-white rounded-2xl border border-gray-200/80 p-4 shadow-xs">
        <div className="flex items-center justify-between mb-2">
          <div>
            <p className="text-xs text-gray-500">Welcome back,</p>
            <h3 className="text-sm font-bold text-gray-900">
              {user?.user_name || user?.username || 'User'}
            </h3>
          </div>
          <span className="px-2.5 py-1 text-[11px] font-semibold rounded-full bg-indigo-50 text-indigo-700 capitalize">
            {user?.role || 'User'}
          </span>
        </div>
        <p className="text-xs text-gray-500">
          You have access to <span className="font-semibold text-gray-800">{visibleSystems.length}</span> systems. Tap any module above or use the bottom bar to jump to All Tasks, Dashboard, or Profile.
        </p>
      </section>
    </div>
  );
}
