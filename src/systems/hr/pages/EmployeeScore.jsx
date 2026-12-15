import React, { useState, useEffect, useMemo } from 'react';
import { Award, Building2, User, Percent, FileText, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { useAuth } from '../../../context/AuthContext';
import { getPagePermission } from '../../../utils/permissionUtils';
import useHrShopScope from '../hooks/useHrShopScope';

const EmployeeScore = () => {
  const { user: authUser } = useAuth();
  const { canView, canModify } = getPagePermission(authUser, 'hr', 'Employee Score');
  const { allowedSet, isShopAllowed, resolveShopName, shopNames } = useHrShopScope();

  const role = String(authUser?.role || authUser?.user_role || '').trim().toLowerCase();
  const isSuperOrHod = role === 'superadmin' || role === 'super admin' || role === 'hod';
  const isAdmin = role === 'admin';
  const isManager = role === 'manager';
  const isUserOnly = !isSuperOrHod && !isAdmin && !isManager;

  const myEmpId = String(authUser?.employee_id || authUser?.emp_id || '').trim();
  const myShop = resolveShopName(authUser?.shop_name || authUser?.joining_company_name || '');

  const [employees, setEmployees] = useState([]);
  const [scores, setScores] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [selectedShop, setSelectedShop] = useState('');
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [percentage, setPercentage] = useState('');
  const [remark, setRemark] = useState('');

  const fetchData = async () => {
    setLoading(true);
    try {
      const [{ data: empData }, { data: usersData }, { data: scoreData, error: scoreErr }] = await Promise.all([
        supabase
          .from('hr_management_employees')
          .select('employee_id, name_as_per_aadhar, joining_company_name')
          .order('name_as_per_aadhar', { ascending: true }),
        supabase
          .from('users')
          .select('employee_id, status'),
        supabase
          .from('hr_scoring')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

      const inactiveEmpIds = new Set();
      (usersData || []).forEach((u) => {
        const rawStatus = (u.status ?? (u.is_active === false ? 'inactive' : 'active')).toString().trim().toLowerCase();
        const isInactive = rawStatus === 'inactive' || rawStatus === 'disabled' || rawStatus === 'false' || rawStatus === '0';
        if (isInactive) {
          const empId = String(u.employee_id || '').trim().toLowerCase();
          if (empId) inactiveEmpIds.add(empId);
        }
      });

      const activeEmps = (empData || []).filter((e) => {
        const id = String(e.employee_id || '').trim().toLowerCase();
        return id && !inactiveEmpIds.has(id);
      });
      setEmployees(activeEmps);

      if (!scoreErr && scoreData) {
        setScores(scoreData);
      }
    } catch (err) {
      console.error('Error loading Employee Score data:', err);
      toast.error('Failed to load Employee Score data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (canView) fetchData();
  }, [canView]);

  // Auto-lock shop/employee for User or Manager
  useEffect(() => {
    if (isUserOnly) {
      if (myShop) setSelectedShop(myShop);
      if (myEmpId) setSelectedEmpId(myEmpId);
    } else if (isManager && myShop) {
      setSelectedShop(myShop);
    }
  }, [isUserOnly, isManager, myShop, myEmpId]);

  const availableShops = useMemo(() => {
    if (isUserOnly || isManager) return myShop ? [myShop] : [];
    const fromEmps = Array.from(
      new Set(employees.map((e) => resolveShopName(e.joining_company_name || '')).filter(Boolean))
    );
    const merged = Array.from(new Set([...(shopNames || []), ...fromEmps])).filter(Boolean).sort();
    return isSuperOrHod ? merged : merged.filter((s) => isShopAllowed(s));
  }, [employees, shopNames, isSuperOrHod, isUserOnly, isManager, myShop, allowedSet]);

  const filteredEmployees = useMemo(() => {
    if (!selectedShop) return [];
    return employees.filter((e) => {
      const empShop = resolveShopName(e.joining_company_name || '');
      if (empShop.toLowerCase() !== selectedShop.toLowerCase()) return false;
      if (isUserOnly && myEmpId) {
        return String(e.employee_id || '').trim().toLowerCase() === myEmpId.toLowerCase();
      }
      return true;
    });
  }, [employees, selectedShop, isUserOnly, myEmpId]);

  const visibleScores = useMemo(() => {
    return scores.filter((s) => {
      if (isUserOnly && myEmpId) {
        return String(s.employee_id || '').trim().toLowerCase() === myEmpId.toLowerCase();
      }
      if (isSuperOrHod) return true;
      return isShopAllowed(s.shop_name);
    });
  }, [scores, isUserOnly, myEmpId, isSuperOrHod, allowedSet]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canModify) {
      toast.error('You do not have permission to submit scores.');
      return;
    }
    const pct = parseFloat(percentage);
    if (!selectedShop || !selectedEmpId || isNaN(pct) || pct < 0 || pct > 100) {
      toast.error('Please select Shop, Employee, and enter a valid Score Down (0–100).');
      return;
    }

    const matchedEmp = employees.find(
      (emp) => String(emp.employee_id || '').trim().toLowerCase() === selectedEmpId.trim().toLowerCase()
    );

    setSubmitting(true);
    try {
      const { error } = await supabase.from('hr_scoring').insert([
        {
          employee_id: selectedEmpId.trim(),
          employee_name: matchedEmp?.name_as_per_aadhar || selectedEmpId.trim(),
          shop_name: selectedShop,
          score_down: pct,
          remark: remark.trim() || null,
          created_by: authUser?.user_name || authUser?.name || myEmpId || 'system',
        },
      ]);
      if (error) throw error;
      toast.success('Employee score saved!');
      setPercentage('');
      setRemark('');
      if (!isUserOnly) setSelectedEmpId('');
      fetchData();
    } catch (err) {
      console.error('Error saving score:', err);
      toast.error(err?.message || 'Failed to save score');
    } finally {
      setSubmitting(false);
    }
  };

  if (!canView) {
    return (
      <div className="p-8 flex flex-col items-center justify-center text-center text-slate-500">
        <ShieldAlert className="w-10 h-10 text-rose-500 mb-2" />
        <h2 className="text-sm font-bold text-slate-800">Access Denied</h2>
        <p className="text-xs">You do not have permission to view Employee Score.</p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-black text-slate-800 flex items-center gap-2">
            <Award className="w-5 h-5 text-indigo-600" />
            Employee Score
          </h1>
          <p className="text-xs text-slate-500">Submit and review employee performance scores</p>
        </div>
        <button
          onClick={fetchData}
          disabled={loading}
          className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {canModify && (
        <form onSubmit={handleSubmit} className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                <Building2 className="w-3 h-3 inline mr-1" />
                Shop Name *
              </label>
              <select
                value={selectedShop}
                onChange={(e) => {
                  setSelectedShop(e.target.value);
                  setSelectedEmpId('');
                }}
                disabled={isUserOnly || isManager}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                required
              >
                <option value="">Select Shop</option>
                {availableShops.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                <User className="w-3 h-3 inline mr-1" />
                Employee *
              </label>
              <select
                value={selectedEmpId}
                onChange={(e) => setSelectedEmpId(e.target.value)}
                disabled={!selectedShop || isUserOnly}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                required
              >
                <option value="">{selectedShop ? 'Select Employee' : 'Select Shop first...'}</option>
                {filteredEmployees.map((emp) => (
                  <option key={emp.employee_id} value={emp.employee_id}>
                    [{emp.employee_id}] {emp.name_as_per_aadhar}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-red-600 mb-1">
                <Percent className="w-3 h-3 inline mr-1" />
                Score Down *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={percentage}
                onChange={(e) => setPercentage(e.target.value)}
                placeholder="e.g. 5.5"
                className="w-full px-3 py-2 text-xs border border-red-300 rounded-lg bg-red-50 text-red-700 font-semibold placeholder:text-red-300 focus:outline-none focus:border-red-500"
                required
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                <FileText className="w-3 h-3 inline mr-1" />
                Remark
              </label>
              <input
                type="text"
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="Enter remark..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Submit Score
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Employee</th>
                <th className="py-2.5 px-3">Shop</th>
                <th className="py-2.5 px-3">Score Down</th>
                <th className="py-2.5 px-3">Remark</th>
                <th className="py-2.5 px-3">Submitted By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleScores.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No scores recorded yet.
                  </td>
                </tr>
              ) : (
                visibleScores.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono text-slate-600">
                      {s.created_at ? s.created_at.slice(0, 10) : '-'}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-800">
                      [{s.employee_id}] {s.employee_name || s.employee_id}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{s.shop_name}</td>
                    <td className="py-2.5 px-3 font-bold text-red-600">-{s.score_down ?? s.percentage}%</td>
                    <td className="py-2.5 px-3 text-slate-600">{s.remark || '—'}</td>
                    <td className="py-2.5 px-3 text-slate-500">{s.created_by || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default EmployeeScore;
