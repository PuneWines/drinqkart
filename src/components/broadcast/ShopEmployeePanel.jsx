import React, { useState, useMemo, useRef, useEffect } from 'react'
import { useChatStore } from '../../store/useChatStore'
import { Search, X, Check, Building2, Users, ChevronDown } from 'lucide-react'

export default function ShopEmployeePanel() {
  const [shopDropdownOpen, setShopDropdownOpen] = useState(false)
  const dropdownRef = useRef(null)

  const {
    shops,
    selectedShopIds,
    selectedEmployeeIds,
    roleFilter,
    statusFilter,
    shopSearchQuery,
    setShopSearchQuery,
    setRoleFilter,
    setStatusFilter,
    toggleShopSelection,
    toggleEmployeeSelection,
    toggleAllEmployees,
    selectAllShops,
    clearAllShops,
  } = useChatStore()

  // Close multi-shop popover when clicking outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShopDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Base pool of employees from selected shops
  const basePool = useMemo(() => {
    return shops
      .filter((shop) => selectedShopIds.includes(shop.id))
      .flatMap((shop) => shop.employees)
  }, [shops, selectedShopIds])

  // Count by role category and master setting active/inactive status for live filter badges
  const roleCounts = useMemo(() => {
    return {
      all: basePool.length,
      Employees: basePool.filter((e) => e.roleCategory === 'employee').length,
      Managers: basePool.filter((e) => e.roleCategory === 'manager').length,
      Admins: basePool.filter((e) => e.roleCategory === 'admin').length,
      active: basePool.filter((e) => e.isActive !== false && e.masterStatus !== 'Inactive').length,
      inactive: basePool.filter((e) => e.isActive === false || e.masterStatus === 'Inactive').length,
    }
  }, [basePool])

  // Filtered employees according to single roleFilter, statusFilter, and search query
  const activeEmployees = useMemo(() => {
    return basePool
      .filter((emp) => {
        const isEmpInactive = emp.isActive === false || emp.masterStatus === 'Inactive';

        // Master Setting Status Filter: 'active' (default) | 'inactive' | 'all'
        const curStatusFilter = statusFilter || 'active';
        if (curStatusFilter === 'active' && isEmpInactive) return false;
        if (curStatusFilter === 'inactive' && !isEmpInactive) return false;

        // Role Filter: single role based filter
        if (roleFilter === 'Employees' && emp.roleCategory !== 'employee') return false;
        if (roleFilter === 'Managers' && emp.roleCategory !== 'manager') return false;
        if (roleFilter === 'Admins' && emp.roleCategory !== 'admin') return false;

        if (shopSearchQuery.trim()) {
          const q = shopSearchQuery.toLowerCase().trim();
          const matchesName = (emp.name || '').toLowerCase().includes(q);
          const matchesRole = (emp.role || '').toLowerCase().includes(q);
          const matchesPhone = (emp.phone || '').includes(q);
          const matchesStatus = (emp.masterStatus || '').toLowerCase().includes(q);
          return matchesName || matchesRole || matchesPhone || matchesStatus;
        }
        return true;
      })
      .sort((a, b) => {
        if (!shopSearchQuery.trim()) return 0;
        const q = shopSearchQuery.toLowerCase().trim();
        const aStarts = (a.name || '').toLowerCase().startsWith(q);
        const bStarts = (b.name || '').toLowerCase().startsWith(q);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
        return 0;
      });
  }, [basePool, roleFilter, statusFilter, shopSearchQuery])

  const allActiveEmpIds = useMemo(() => activeEmployees.map((e) => e.id), [activeEmployees])
  const isAllEmpSelected =
    allActiveEmpIds.length > 0 && allActiveEmpIds.every((id) => selectedEmployeeIds.includes(id))

  const totalActiveStaffInAllShops = useMemo(() => {
    return shops.reduce((acc, s) => acc + (s.totalEmployees || 0), 0)
  }, [shops])

  // Shop selection display value for the dropdown
  const selectedShopValue = useMemo(() => {
    if (shops.length === 0) return '';
    if (selectedShopIds.length === shops.length) return 'all';
    if (selectedShopIds.length === 1) return selectedShopIds[0];
    if (selectedShopIds.length === 0) return '';
    return 'multiple';
  }, [selectedShopIds, shops]);

  const handleShopSelectChange = (e) => {
    const val = e.target.value;
    if (val === 'all') {
      selectAllShops();
    } else if (val === '') {
      clearAllShops();
    } else if (val === 'multiple') {
      setShopDropdownOpen(true);
    } else {
      const targetShop = shops.find((s) => s.id === val);
      const activeIds = targetShop ? targetShop.employees.filter((emp) => emp.isActive).map((emp) => emp.id) : [];
      useChatStore.setState({
        selectedShopIds: [val],
        selectedStoreIds: [val],
        selectedEmployeeIds: activeIds,
      });
    }
  };

  const getRoleBadge = (roleCat, displayRole) => {
    if (roleCat === 'admin') {
      return (
        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
          {displayRole || 'Admin'}
        </span>
      )
    }
    if (roleCat === 'manager') {
      return (
        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
          {displayRole || 'Manager'}
        </span>
      )
    }
    return (
      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
        {displayRole || 'Employee'}
      </span>
    )
  }

  const getStatusBadge = (emp) => {
    const isInactive = emp.isActive === false || emp.masterStatus === 'Inactive';
    if (isInactive) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-full border border-rose-200">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
          Inactive
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full border border-emerald-200">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
        Active
      </span>
    );
  };

  return (
    <div className="bg-white rounded-2xl sm:rounded-3xl p-3 sm:p-3.5 shadow-sm border border-gray-100 flex flex-col gap-2.5 overflow-hidden h-full min-h-0">
      {/* Top Search Bar */}
      <div className="relative">
        <input
          type="text"
          value={shopSearchQuery}
          onChange={(e) => setShopSearchQuery(e.target.value)}
          placeholder="Search staff, phone, or shop..."
          className="w-full pl-8 pr-7 py-1.5 bg-[#f9fafb] border border-gray-200 rounded-xl text-xs placeholder:text-[11px] focus:outline-none focus:border-[#25D366] transition-colors font-medium placeholder-gray-400"
        />
        <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
        {shopSearchQuery && (
          <button
            onClick={() => setShopSearchQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-gray-600 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Shop Selection Dropdown & Multi-Shop Popover */}
      <div className="relative" ref={dropdownRef}>
        <div className="flex items-center justify-between mb-1">
          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1">
            <Building2 className="w-3 h-3 text-emerald-600" />
            <span>Shop Selection ({shops.length})</span>
          </label>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold">
            <button
              type="button"
              onClick={selectAllShops}
              className="text-emerald-600 hover:text-emerald-700 hover:underline cursor-pointer"
            >
              All
            </button>
            <span className="text-gray-300">•</span>
            <button
              type="button"
              onClick={clearAllShops}
              className="text-gray-400 hover:text-rose-600 hover:underline cursor-pointer"
            >
              Clear
            </button>
            <span className="text-gray-300">•</span>
            <button
              type="button"
              onClick={() => setShopDropdownOpen((prev) => !prev)}
              className="text-indigo-600 hover:text-indigo-700 hover:underline cursor-pointer font-bold"
              title="Select multiple shops with checkboxes"
            >
              Multi
            </button>
          </div>
        </div>

        <div className="relative">
          <select
            value={selectedShopValue}
            onChange={handleShopSelectChange}
            className="w-full pl-2.5 pr-7 py-1.5 text-xs bg-gray-50/80 hover:bg-white border border-gray-200 rounded-xl text-gray-800 font-semibold focus:outline-none focus:border-[#25D366] appearance-none cursor-pointer transition-colors truncate"
          >
            <option value="all">All Shops ({shops.length} • {totalActiveStaffInAllShops} Staff)</option>
            {selectedShopValue === 'multiple' && (
              <option value="multiple">{selectedShopIds.length} Shops Selected</option>
            )}
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.totalEmployees} Active Staff)
              </option>
            ))}
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        {/* Multi-Shop Checkbox Popover */}
        {shopDropdownOpen && (
          <div className="absolute top-full left-0 right-0 mt-1 z-30 bg-white rounded-xl shadow-xl border border-gray-200 p-2.5 flex flex-col gap-1.5 max-h-[220px] overflow-y-auto animate-in fade-in zoom-in-95 duration-100">
            <div className="flex items-center justify-between pb-1 border-b border-gray-100 text-[11px] font-bold text-gray-700">
              <span>Select Multiple Shops</span>
              <button
                type="button"
                onClick={() => setShopDropdownOpen(false)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {shops.map((shop) => {
              const isChecked = selectedShopIds.includes(shop.id)
              return (
                <label
                  key={shop.id}
                  className="flex items-center justify-between p-1.5 rounded-lg hover:bg-gray-50 cursor-pointer text-xs select-none"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleShopSelection(shop.id)}
                      className="accent-[#25D366] w-3.5 h-3.5 rounded cursor-pointer"
                    />
                    <span className="font-semibold text-gray-800">{shop.name}</span>
                  </div>
                  <span className="text-[10px] text-gray-400 font-mono">
                    {shop.totalEmployees} Staff
                  </span>
                </label>
              )
            })}
          </div>
        )}
      </div>

      {/* Single Role-Based Filter & Master Setting Status Filter Row */}
      <div className="grid grid-cols-2 gap-2">
        {/* Single Role Filter Dropdown */}
        <div className="relative">
          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1 flex items-center gap-1">
            <Users className="w-3 h-3 text-emerald-600" />
            <span>Role Filter</span>
          </label>
          <div className="relative">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="w-full pl-2.5 pr-7 py-1.5 text-xs bg-gray-50/80 hover:bg-white border border-gray-200 rounded-xl text-gray-800 font-semibold focus:outline-none focus:border-[#25D366] appearance-none cursor-pointer transition-colors truncate"
            >
              <option value="all">All Roles ({roleCounts.all})</option>
              <option value="Employees">Employees ({roleCounts.Employees})</option>
              <option value="Managers">Managers ({roleCounts.Managers})</option>
              <option value="Admins">Admins ({roleCounts.Admins})</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        {/* Master Setting Status Filter Dropdown */}
        <div className="relative">
          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1 flex items-center gap-1">
            <Check className="w-3 h-3 text-emerald-600" />
            <span>Status</span>
          </label>
          <div className="relative">
            <select
              value={statusFilter || 'active'}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full pl-2.5 pr-7 py-1.5 text-xs bg-gray-50/80 hover:bg-white border border-gray-200 rounded-xl text-gray-800 font-semibold focus:outline-none focus:border-[#25D366] appearance-none cursor-pointer transition-colors truncate"
            >
              <option value="active">Active ({roleCounts.active})</option>
              <option value="inactive">Inactive ({roleCounts.inactive})</option>
              <option value="all">All Status ({roleCounts.all})</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Employees Table (Full Vertical Height) */}
      <div className="flex flex-col flex-1 min-h-0 gap-1.5 mt-0.5">
        <div className="flex justify-between items-center">
          <h2 className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-emerald-600" />
            <span>Staff ({activeEmployees.length})</span>
          </h2>
          <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 font-mono">
            {activeEmployees.filter((e) => selectedEmployeeIds.includes(e.id)).length} selected
          </span>
        </div>

        <div className="border border-gray-200 rounded-xl overflow-hidden flex-1 overflow-y-auto bg-white shadow-2xs">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="bg-emerald-50/80 text-emerald-900 font-bold border-b border-emerald-100 sticky top-0 z-10 backdrop-blur-xs">
                <th className="p-2 w-8 text-center">
                  <input
                    type="checkbox"
                    checked={isAllEmpSelected}
                    onChange={() => toggleAllEmployees(allActiveEmpIds)}
                    className="accent-[#25D366] w-3.5 h-3.5 cursor-pointer rounded"
                  />
                </th>
                <th className="p-2">Name</th>
                <th className="p-2">Role</th>
                <th className="p-2 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {activeEmployees.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-gray-400 text-xs">
                    {selectedShopIds.length === 0
                      ? 'No shops selected. Please select a shop above.'
                      : 'No staff found matching filters'}
                  </td>
                </tr>
              ) : (
                activeEmployees.map((emp) => {
                  const isEmpSelected = selectedEmployeeIds.includes(emp.id)
                  return (
                    <tr
                      key={emp.id}
                      onClick={() => toggleEmployeeSelection(emp.id)}
                      className={`hover:bg-gray-50 cursor-pointer transition-colors ${
                        isEmpSelected ? 'bg-emerald-50/40' : ''
                      }`}
                    >
                      <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isEmpSelected}
                          onChange={() => toggleEmployeeSelection(emp.id)}
                          className="accent-[#25D366] w-3.5 h-3.5 cursor-pointer rounded"
                        />
                      </td>
                      <td className="p-2 font-semibold text-gray-800">
                        <div className="leading-tight">{emp.name}</div>
                        {emp.phone && (
                          <div className="text-[10px] text-gray-400 font-mono font-normal">
                            {emp.phone}
                          </div>
                        )}
                      </td>
                      <td className="p-2">{getRoleBadge(emp.roleCategory, emp.role)}</td>
                      <td className="p-2 text-center">
                        {getStatusBadge(emp)}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
