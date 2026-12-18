import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  Trash2,
  RefreshCw,
  Search,
  FileSpreadsheet,
  Lock,
  Unlock,
  Plus,
  Edit2,
  Check,
  X,
  Sliders,
} from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../context/AuthContext';
import { getPagePermission } from '../../../utils/permissionUtils';

export default function MasterMargin() {
  const { user } = useAuth();
  const canModify = getPagePermission(user, 'business-overview', 'Master Margin').canModify;

  const [activeTab, setActiveTab] = useState('ranges'); // 'ranges' | 'sheets'
  const [loading, setLoading] = useState(false);

  // Ranges & Lock state
  const [ranges, setRanges] = useState([]);
  const [rangesLocked, setRangesLocked] = useState(false);
  const [showAddRangeModal, setShowAddRangeModal] = useState(false);
  const [showLockRangeModal, setShowLockRangeModal] = useState(false);
  const [lockSelectedIds, setLockSelectedIds] = useState([]);
  const [modalRangesLocked, setModalRangesLocked] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [newRange, setNewRange] = useState({ label: '', min_val: '', max_val: '' });
  const [editingRangeId, setEditingRangeId] = useState(null);
  const [editingRangeData, setEditingRangeData] = useState({ label: '', min_val: '', max_val: '' });

  // Sheets state
  const [sheets, setSheets] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingSheetId, setEditingSheetId] = useState(null);
  const [editingSheetData, setEditingSheetData] = useState({ sheet_name: '', shop_name: '' });

  const fetchRangesAndConfig = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: rangeData, error: rErr }, { data: cfgData, error: cErr }] = await Promise.all([
        supabase.from('margin_master_ranges').select('*').order('min_val', { ascending: true }),
        supabase.from('margin_master_config').select('*').eq('id', 1).maybeSingle(),
      ]);
      if (rErr) throw rErr;
      if (cErr) throw cErr;
      setRanges(rangeData || []);
      setRangesLocked(Boolean(cfgData?.ranges_locked));
    } catch (err) {
      console.error('Error loading margin master ranges:', err);
      toast.error('Failed to load margin ranges');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchSheets = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('margin_sheet')
        .select('*')
        .order('id', { ascending: false });
      if (error) throw error;
      setSheets(data || []);
    } catch (err) {
      console.error('Error fetching margin sheets:', err);
      toast.error('Failed to load margin sheets');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRangesAndConfig();
    fetchSheets();
  }, [fetchRangesAndConfig, fetchSheets]);

  // Open Lock Range modal
  const openLockRangeModal = () => {
    setLockSelectedIds(ranges.filter((r) => r.is_active !== false).map((r) => r.id));
    setModalRangesLocked(rangesLocked);
    setShowLockRangeModal(true);
  };

  // Save Lock Range selection & toggle state
  const handleSaveLockConfig = async () => {
    if (!canModify || savingConfig) return;
    setSavingConfig(true);
    try {
      const selectedSet = new Set(lockSelectedIds);
      const activeIds = ranges.filter((r) => selectedSet.has(r.id)).map((r) => r.id);
      const inactiveIds = ranges.filter((r) => !selectedSet.has(r.id)).map((r) => r.id);

      if (activeIds.length > 0) {
        const { error: e1 } = await supabase
          .from('margin_master_ranges')
          .update({ is_active: true })
          .in('id', activeIds);
        if (e1) throw e1;
      }
      if (inactiveIds.length > 0) {
        const { error: e2 } = await supabase
          .from('margin_master_ranges')
          .update({ is_active: false })
          .in('id', inactiveIds);
        if (e2) throw e2;
      }

      const { error: cErr } = await supabase.from('margin_master_config').upsert({
        id: 1,
        ranges_locked: modalRangesLocked,
        updated_by: user?.full_name || user?.name || user?.username || user?.email || 'system',
        updated_at: new Date().toISOString(),
      });
      if (cErr) throw cErr;

      setRanges((prev) => prev.map((r) => ({ ...r, is_active: selectedSet.has(r.id) })));
      setRangesLocked(modalRangesLocked);
      setShowLockRangeModal(false);
      toast.success(
        modalRangesLocked
          ? `Saved & locked ${activeIds.length} selected range(s).`
          : `Saved ${activeIds.length} range(s) (Unlocked).`
      );
    } catch (err) {
      console.error('Save lock config error:', err);
      toast.error('Failed to save lock configuration.');
    } finally {
      setSavingConfig(false);
    }
  };

  // Toggle Lock/Unlock
  const handleToggleLock = async () => {
    if (!canModify) return;
    const nextLocked = !rangesLocked;
    try {
      const { error } = await supabase
        .from('margin_master_config')
        .upsert({
          id: 1,
          ranges_locked: nextLocked,
          updated_by: user?.full_name || user?.name || user?.username || user?.email || 'system',
          updated_at: new Date().toISOString(),
        });
      if (error) throw error;
      setRangesLocked(nextLocked);
      toast.success(nextLocked ? 'Margin ranges locked for users.' : 'Margin ranges unlocked for users.');
    } catch (err) {
      console.error('Lock toggle error:', err);
      toast.error('Failed to update lock setting.');
    }
  };

  // Add Range
  const handleAddRange = async (e) => {
    e.preventDefault();
    if (!canModify) return;
    const min = Number(newRange.min_val);
    const max = Number(newRange.max_val);
    if (Number.isNaN(min) || Number.isNaN(max)) {
      toast.error('Enter valid numeric min and max values.');
      return;
    }
    const label = newRange.label.trim() || `${min.toFixed(2)}% – ${max.toFixed(2)}%`;
    try {
      const { data, error } = await supabase
        .from('margin_master_ranges')
        .insert({ label, min_val: min, max_val: max })
        .select()
        .single();
      if (error) throw error;
      setRanges((prev) => [...prev, data].sort((a, b) => a.min_val - b.min_val));
      setNewRange({ label: '', min_val: '', max_val: '' });
      setShowAddRangeModal(false);
      toast.success('Range added.');
    } catch (err) {
      console.error('Add range error:', err);
      toast.error('Failed to add range.');
    }
  };

  // Save Edited Range
  const handleSaveRange = async (id) => {
    if (!canModify) return;
    const min = Number(editingRangeData.min_val);
    const max = Number(editingRangeData.max_val);
    if (Number.isNaN(min) || Number.isNaN(max)) {
      toast.error('Enter valid numeric min and max values.');
      return;
    }
    const label = editingRangeData.label.trim() || `${min.toFixed(2)}% – ${max.toFixed(2)}%`;
    try {
      const { error } = await supabase
        .from('margin_master_ranges')
        .update({ label, min_val: min, max_val: max })
        .eq('id', id);
      if (error) throw error;
      setRanges((prev) =>
        prev
          .map((r) => (r.id === id ? { ...r, label, min_val: min, max_val: max } : r))
          .sort((a, b) => a.min_val - b.min_val)
      );
      setEditingRangeId(null);
      toast.success('Range updated.');
    } catch (err) {
      console.error('Update range error:', err);
      toast.error('Failed to update range.');
    }
  };

  // Delete Range
  const handleDeleteRange = async (id) => {
    if (!canModify) return;
    if (!window.confirm('Delete this margin range?')) return;
    try {
      const { error } = await supabase.from('margin_master_ranges').delete().eq('id', id);
      if (error) throw error;
      setRanges((prev) => prev.filter((r) => r.id !== id));
      toast.success('Range deleted.');
    } catch (err) {
      console.error('Delete range error:', err);
      toast.error('Failed to delete range.');
    }
  };

  // Edit Sheet
  const handleSaveSheet = async (id) => {
    if (!canModify) return;
    if (!editingSheetData.sheet_name.trim() || !editingSheetData.shop_name.trim()) {
      toast.error('Sheet name and Shop name are required.');
      return;
    }
    try {
      const { error } = await supabase
        .from('margin_sheet')
        .update({
          sheet_name: editingSheetData.sheet_name.trim(),
          shop_name: editingSheetData.shop_name.trim(),
        })
        .eq('id', id);
      if (error) throw error;
      setSheets((prev) =>
        prev.map((s) =>
          s.id === id
            ? {
                ...s,
                sheet_name: editingSheetData.sheet_name.trim(),
                shop_name: editingSheetData.shop_name.trim(),
              }
            : s
        )
      );
      setEditingSheetId(null);
      toast.success(`Sheet #${id} updated.`);
    } catch (err) {
      console.error('Update sheet error:', err);
      toast.error('Failed to update sheet.');
    }
  };

  // Delete Sheet (cascades to staging & saved)
  const handleDeleteSheet = async (sheet) => {
    if (!canModify) return;
    if (
      !window.confirm(
        `Delete Sheet #${sheet.id} (${sheet.sheet_name} - ${sheet.shop_name})? This will also delete all staging and saved rows linked to this sheet.`
      )
    ) {
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.from('margin_sheet').delete().eq('id', sheet.id);
      if (error) throw error;
      toast.success(`Deleted Sheet #${sheet.id} and all linked data.`);
      setSheets((prev) => prev.filter((s) => s.id !== sheet.id));
    } catch (err) {
      console.error('Delete sheet error:', err);
      toast.error('Failed to delete sheet.');
    } finally {
      setLoading(false);
    }
  };

  const filteredSheets = sheets.filter((s) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      String(s.id).includes(q) ||
      (s.sheet_name || '').toLowerCase().includes(q) ||
      (s.shop_name || '').toLowerCase().includes(q) ||
      (s.uploaded_by || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-6 max-w-full space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Master Margin</h1>
          <p className="text-sm text-slate-500">
            Configure margin ranges, lock/unlock user range selection, and manage uploaded sheets.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('ranges')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
              activeTab === 'ranges'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Sliders className="w-4 h-4" />
            Range Tab ({ranges.length})
          </button>
          <button
            onClick={() => setActiveTab('sheets')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
              activeTab === 'sheets'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            Master Sheet ({sheets.length})
          </button>
        </div>
      </div>

      {/* RANGE TAB */}
      {activeTab === 'ranges' && (
        <div className="space-y-4">
          {/* Action Buttons */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-end gap-4">

            {canModify && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openLockRangeModal}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-medium flex items-center gap-1.5"
                >
                  <Lock className="w-4 h-4" />
                  Lock Range
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddRangeModal(true)}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Add Range
                </button>
              </div>
            )}
          </div>

          {/* Ranges Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 text-slate-600 uppercase text-xs border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">ID</th>
                  <th className="px-4 py-3 font-semibold">Label</th>
                  <th className="px-4 py-3 font-semibold text-right">Min (%)</th>
                  <th className="px-4 py-3 font-semibold text-right">Max (%)</th>
                  {canModify && <th className="px-4 py-3 font-semibold text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ranges.map((r) => {
                  const isEditing = editingRangeId === r.id;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-slate-500">#{r.id}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingRangeData.label}
                            onChange={(e) =>
                              setEditingRangeData((p) => ({ ...p, label: e.target.value }))
                            }
                            className="px-2 py-1 border border-slate-300 rounded text-sm w-48"
                          />
                        ) : (
                          r.label
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            value={editingRangeData.min_val}
                            onChange={(e) =>
                              setEditingRangeData((p) => ({ ...p, min_val: e.target.value }))
                            }
                            className="px-2 py-1 border border-slate-300 rounded text-sm w-24 text-right"
                          />
                        ) : (
                          r.min_val
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            value={editingRangeData.max_val}
                            onChange={(e) =>
                              setEditingRangeData((p) => ({ ...p, max_val: e.target.value }))
                            }
                            className="px-2 py-1 border border-slate-300 rounded text-sm w-24 text-right"
                          />
                        ) : (
                          r.max_val
                        )}
                      </td>
                      {canModify && (
                        <td className="px-4 py-2.5 text-right space-x-2">
                          {isEditing ? (
                            <>
                              <button
                                onClick={() => handleSaveRange(r.id)}
                                className="p-1.5 bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100"
                                title="Save"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setEditingRangeId(null)}
                                className="p-1.5 bg-slate-100 text-slate-600 rounded hover:bg-slate-200"
                                title="Cancel"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => {
                                  setEditingRangeId(r.id);
                                  setEditingRangeData({
                                    label: r.label,
                                    min_val: r.min_val,
                                    max_val: r.max_val,
                                  });
                                }}
                                className="p-1.5 bg-indigo-50 text-indigo-700 rounded hover:bg-indigo-100"
                                title="Edit"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleDeleteRange(r.id)}
                                className="p-1.5 bg-rose-50 text-rose-700 rounded hover:bg-rose-100"
                                title="Delete"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MASTER SHEET TAB */}
      {activeTab === 'sheets' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search sheet ID, name, shop..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm w-64 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              onClick={fetchSheets}
              className="p-2 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 rounded-lg"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-slate-50 text-slate-600 uppercase text-xs border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Sheet ID</th>
                    <th className="px-4 py-3 font-semibold">Sheet Name</th>
                    <th className="px-4 py-3 font-semibold">Shop Name</th>
                    <th className="px-4 py-3 font-semibold">Uploaded By</th>
                    <th className="px-4 py-3 font-semibold">Uploaded At</th>
                    {canModify && <th className="px-4 py-3 font-semibold text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSheets.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canModify ? 6 : 5}
                        className="px-4 py-10 text-center text-slate-400"
                      >
                        {loading ? 'Loading...' : 'No margin sheets found.'}
                      </td>
                    </tr>
                  ) : (
                    filteredSheets.map((sheet) => {
                      const isEditing = editingSheetId === sheet.id;
                      return (
                        <tr key={sheet.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-mono font-semibold text-indigo-700">
                            #{sheet.id}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editingSheetData.sheet_name}
                                onChange={(e) =>
                                  setEditingSheetData((p) => ({ ...p, sheet_name: e.target.value }))
                                }
                                className="px-2 py-1 border border-slate-300 rounded text-sm w-56"
                              />
                            ) : (
                              <span className="flex items-center gap-2">
                                <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                                {sheet.sheet_name}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {isEditing ? (
                              <input
                                type="text"
                                value={editingSheetData.shop_name}
                                onChange={(e) =>
                                  setEditingSheetData((p) => ({ ...p, shop_name: e.target.value }))
                                }
                                className="px-2 py-1 border border-slate-300 rounded text-sm w-44"
                              />
                            ) : (
                              sheet.shop_name
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600">{sheet.uploaded_by || '-'}</td>
                          <td className="px-4 py-3 text-slate-500">
                            {sheet.created_at ? new Date(sheet.created_at).toLocaleString() : '-'}
                          </td>
                          {canModify && (
                            <td className="px-4 py-3 text-right space-x-2">
                              {isEditing ? (
                                <>
                                  <button
                                    onClick={() => handleSaveSheet(sheet.id)}
                                    className="p-1.5 bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100"
                                    title="Save"
                                  >
                                    <Check className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => setEditingSheetId(null)}
                                    className="p-1.5 bg-slate-100 text-slate-600 rounded hover:bg-slate-200"
                                    title="Cancel"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    onClick={() => {
                                      setEditingSheetId(sheet.id);
                                      setEditingSheetData({
                                        sheet_name: sheet.sheet_name,
                                        shop_name: sheet.shop_name,
                                      });
                                    }}
                                    className="p-1.5 bg-indigo-50 text-indigo-700 rounded hover:bg-indigo-100"
                                    title="Edit Sheet"
                                  >
                                    <Edit2 className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => handleDeleteSheet(sheet)}
                                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    Delete
                                  </button>
                                </>
                              )}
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
        </div>
      )}
      {/* Lock Range Selection Modal */}
      {showLockRangeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Lock className="w-5 h-5 text-amber-600" />
                Lock Range Selection
              </h2>
              <button
                type="button"
                onClick={() => setShowLockRangeModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between bg-slate-50/80 px-4 py-3.5 rounded-2xl border border-slate-200/80 shadow-sm">
              <div>
                <span className="text-xs font-semibold text-slate-800 block">Range Selection Lock</span>
                <span className="text-[11px] text-slate-500">
                  {modalRangesLocked ? 'Locked (Users cannot change)' : 'Unlocked (Users can change)'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={modalRangesLocked}
                onClick={() => setModalRangesLocked((v) => !v)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full p-0.5 border shadow-inner transition-colors duration-300 ease-in-out focus:outline-none focus:ring-2 focus:ring-offset-1 ${
                  modalRangesLocked
                    ? 'bg-amber-500 border-amber-600/30 focus:ring-amber-300'
                    : 'bg-emerald-500 border-emerald-600/30 focus:ring-emerald-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition-transform duration-300 ease-in-out ${
                    modalRangesLocked ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <p className="text-xs text-slate-500">
              Select the ranges that should be shown and locked in Margin Report.
            </p>

            <div className="flex items-center justify-between text-xs text-indigo-600 font-medium">
              <button
                type="button"
                onClick={() => setLockSelectedIds(ranges.map((r) => r.id))}
                className="hover:underline"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => setLockSelectedIds([])}
                className="hover:underline"
              >
                Clear All
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
              {ranges.map((r) => {
                const checked = lockSelectedIds.includes(r.id);
                return (
                  <label
                    key={r.id}
                    className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 cursor-pointer text-sm text-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setLockSelectedIds((prev) =>
                          prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                        )
                      }
                      className="w-4 h-4 text-indigo-600 rounded border-slate-300"
                    />
                    <span>{r.label}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowLockRangeModal(false)}
                className="px-4 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingConfig}
                onClick={handleSaveLockConfig}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {savingConfig ? 'Saving...' : `Save Config (${lockSelectedIds.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Range Modal */}
      {showAddRangeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Add Margin Range</h2>
              <button
                type="button"
                onClick={() => setShowAddRangeModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddRange} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Label (optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 10.00% – 12.80%"
                  value={newRange.label}
                  onChange={(e) => setNewRange((p) => ({ ...p, label: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Min %</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={newRange.min_val}
                    onChange={(e) => setNewRange((p) => ({ ...p, min_val: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Max %</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={newRange.max_val}
                    onChange={(e) => setNewRange((p) => ({ ...p, max_val: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddRangeModal(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium"
                >
                  Submit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
