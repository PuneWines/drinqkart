import React, { useState, useEffect, useMemo, useCallback } from 'react';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import {
  Upload,
  Trash2,
  Save,
  Filter,
  Search,
  Download,
  RefreshCw,
  CheckSquare,
  Square,
  FileSpreadsheet,
  Database,
} from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../context/AuthContext';
import { getPagePermission } from '../../../utils/permissionUtils';

const MARGIN_RANGES = [
  { id: 'r1', label: '7.77% – 8.69%', min: 7.77, max: 8.69 },
  { id: 'r2', label: '8.70% – 9.00%', min: 8.70, max: 9.00 },
  { id: 'r3', label: '9.01% – 9.65%', min: 9.01, max: 9.65 },
  { id: 'r4', label: '9.78% – 9.82%', min: 9.78, max: 9.82 },
  { id: 'r5', label: '10.00% – 12.80%', min: 10.00, max: 12.80 },
  { id: 'r6', label: '13.19% – 14.97%', min: 13.19, max: 14.97 },
  { id: 'r7', label: '34.38% – 34.40%', min: 34.38, max: 34.40 },
  { id: 'r8', label: '52.59% – 52.60%', min: 52.59, max: 52.60 },
  { id: 'r9', label: '55.75% – 56.81%', min: 55.75, max: 56.81 },
  { id: 'r10', label: '57.03% – 57.04%', min: 57.03, max: 57.04 },
  { id: 'r11', label: '58.28% – 58.31%', min: 58.28, max: 58.31 },
  { id: 'r12', label: '68.00% – 69.69%', min: 68.00, max: 69.69 },
  { id: 'r13', label: '74.00% – 75.15%', min: 74.00, max: 75.15 },
];

const roundTo = (num, decimals) => {
  if (!Number.isFinite(num)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(num * factor) / factor;
};

const computeRates = (purchaseRate, bPc, mrpBottRate) => {
  const pr = Number(purchaseRate) || 0;
  const bpc = Number(bPc) || 0;
  const mrp = Number(mrpBottRate) || 0;
  const caseRatePerB = bpc > 0 ? roundTo(pr / bpc, 4) : 0;
  const margin = caseRatePerB > 0 ? roundTo(((mrp - caseRatePerB) / caseRatePerB) * 100, 2) : 0;
  return { caseRatePerB, margin };
};

export default function MarginReport() {
  const { user } = useAuth();
  const canModify = getPagePermission(user, 'business-overview', 'Margin Report').canModify;

  const [activeTab, setActiveTab] = useState('staging'); // 'staging' | 'saved'
  const [stagingRows, setStagingRows] = useState([]);
  const [savedRows, setSavedRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRangeIds, setSelectedRangeIds] = useState(MARGIN_RANGES.map((r) => r.id));
  const [filterMode, setFilterMode] = useState('exclude'); // 'exclude' (matches PDF ~(...)) | 'include'
  const [showRangeDropdown, setShowRangeDropdown] = useState(false);

  const fetchStaging = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('margin_report_staging')
        .select('*')
        .order('id', { ascending: true });
      if (error) throw error;
      setStagingRows(data || []);
    } catch (err) {
      console.error('Error fetching staging:', err);
      toast.error('Failed to load uploaded sheet data');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchSaved = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('margin_report_saved')
        .select('*')
        .order('saved_at', { ascending: false });
      if (error) throw error;
      setSavedRows(data || []);
    } catch (err) {
      console.error('Error fetching saved:', err);
      toast.error('Failed to load saved margin report');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStaging();
    fetchSaved();
  }, [fetchStaging, fetchSaved]);

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (stagingRows.length > 0) {
      toast.error('Please clear the existing sheet before uploading a new file.');
      e.target.value = '';
      return;
    }

    setUploading(true);
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(ws, { defval: '' });

      if (!rawRows.length) {
        toast.error('Uploaded Excel file is empty.');
        return;
      }

      // Group & aggregate matching the PDF logic
      const groupedMap = new Map();
      for (const row of rawRows) {
        const shopName = String(row['Shop Name'] ?? '').trim();
        const partyName = String(row['PartyName'] ?? '').trim();
        const voucherNo = String(row['VoucherNo'] ?? '').trim();
        const voucherDate = String(row['VoucherDate'] ?? '').trim();
        const itemName = String(row['Item Name'] ?? '').trim();
        const bPc = Number(row['BottlesPerCase'] ?? row['B/PC'] ?? 0) || 0;
        const liquorType = String(row['LiquorType'] ?? '').trim();
        const purchaseRate = Number(row['Purchase Rate'] ?? 0) || 0;
        const mrpBottRate = Number(row['MrpBottRate'] ?? 0) || 0;
        const quantity = Number(row['Quantity'] ?? 0) || 0;
        const cases = Number(row['Cases'] ?? 0) || 0;

        const key = [
          shopName,
          partyName,
          voucherNo,
          voucherDate,
          itemName,
          bPc,
          liquorType,
          purchaseRate,
          mrpBottRate,
        ].join('||');

        if (groupedMap.has(key)) {
          const existing = groupedMap.get(key);
          existing.quantity += quantity;
          existing.cases += cases;
        } else {
          const { caseRatePerB, margin } = computeRates(purchaseRate, bPc, mrpBottRate);
          groupedMap.set(key, {
            shop_name: shopName,
            party_name: partyName,
            voucher_no: voucherNo,
            voucher_date: voucherDate,
            item_name: itemName,
            b_pc: bPc,
            liquor_type: liquorType,
            purchase_rate: purchaseRate,
            mrp_bott_rate: mrpBottRate,
            quantity,
            cases,
            case_rate_per_b: caseRatePerB,
            margin,
            uploaded_by: user?.name || user?.email || 'system',
          });
        }
      }

      const rowsToInsert = Array.from(groupedMap.values());
      const chunkSize = 500;
      for (let i = 0; i < rowsToInsert.length; i += chunkSize) {
        const chunk = rowsToInsert.slice(i, i + chunkSize);
        const { error } = await supabase.from('margin_report_staging').insert(chunk);
        if (error) throw error;
      }

      toast.success(`Uploaded ${rowsToInsert.length} grouped rows to staging.`);
      await fetchStaging();
    } catch (err) {
      console.error('Upload error:', err);
      toast.error(err.message || 'Failed to parse and upload Excel file.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleClearSheet = async () => {
    if (!canModify) return;
    if (!window.confirm('Clear all temporary uploaded sheet data? This will allow uploading a new file.')) {
      return;
    }
    setLoading(true);
    try {
      const { error } = await supabase.from('margin_report_staging').delete().neq('id', 0);
      if (error) throw error;
      setStagingRows([]);
      toast.success('Staging sheet cleared. You can now upload a new file.');
    } catch (err) {
      console.error('Clear error:', err);
      toast.error('Failed to clear staging sheet.');
    } finally {
      setLoading(false);
    }
  };

  const handleRowEdit = (id, field, value) => {
    if (!canModify) return;
    setStagingRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const updated = { ...row, [field]: Number(value) || 0 };
        const { caseRatePerB, margin } = computeRates(
          updated.purchase_rate,
          updated.b_pc,
          updated.mrp_bott_rate
        );
        return { ...updated, case_rate_per_b: caseRatePerB, margin };
      })
    );
  };

  const toggleRange = (id) => {
    setSelectedRangeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const filteredStagingRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const activeRanges = MARGIN_RANGES.filter((r) => selectedRangeIds.includes(r.id));

    return stagingRows.filter((row) => {
      if (q) {
        const match =
          (row.shop_name || '').toLowerCase().includes(q) ||
          (row.party_name || '').toLowerCase().includes(q) ||
          (row.item_name || '').toLowerCase().includes(q) ||
          (row.voucher_no || '').toLowerCase().includes(q);
        if (!match) return false;
      }

      if (activeRanges.length > 0) {
        const m = Number(row.margin);
        const inSelectedRange = activeRanges.some((r) => m >= r.min && m <= r.max);
        if (filterMode === 'exclude' && inSelectedRange) return false;
        if (filterMode === 'include' && !inSelectedRange) return false;
      }

      return true;
    });
  }, [stagingRows, searchQuery, selectedRangeIds, filterMode]);

  const filteredSavedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedRows;
    return savedRows.filter(
      (row) =>
        (row.shop_name || '').toLowerCase().includes(q) ||
        (row.party_name || '').toLowerCase().includes(q) ||
        (row.item_name || '').toLowerCase().includes(q) ||
        (row.voucher_no || '').toLowerCase().includes(q)
    );
  }, [savedRows, searchQuery]);

  const handleSaveFiltered = async () => {
    if (!canModify) return;
    if (filteredStagingRows.length === 0) {
      toast.error('No filtered rows to save.');
      return;
    }

    setSaving(true);
    try {
      const appliedFilters = {
        mode: filterMode,
        ranges: MARGIN_RANGES.filter((r) => selectedRangeIds.includes(r.id)).map((r) => r.label),
      };

      const payload = filteredStagingRows.map((row) => ({
        shop_name: row.shop_name,
        party_name: row.party_name,
        voucher_no: row.voucher_no,
        voucher_date: row.voucher_date,
        item_name: row.item_name,
        b_pc: row.b_pc,
        liquor_type: row.liquor_type,
        purchase_rate: row.purchase_rate,
        mrp_bott_rate: row.mrp_bott_rate,
        quantity: row.quantity,
        cases: row.cases,
        case_rate_per_b: row.case_rate_per_b,
        margin: row.margin,
        applied_filters: appliedFilters,
        saved_by: user?.name || user?.email || 'system',
      }));

      const chunkSize = 500;
      for (let i = 0; i < payload.length; i += chunkSize) {
        const chunk = payload.slice(i, i + chunkSize);
        const { error } = await supabase.from('margin_report_saved').insert(chunk);
        if (error) throw error;
      }

      toast.success(`Saved ${payload.length} filtered rows to Margin Report.`);
      await fetchSaved();
      setActiveTab('saved');
    } catch (err) {
      console.error('Save error:', err);
      toast.error('Failed to save filtered data.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = (rows, filename) => {
    if (!rows.length) {
      toast.error('No data to export.');
      return;
    }
    const exportData = rows.map((r) => ({
      'Shop Name': r.shop_name,
      PartyName: r.party_name,
      VoucherNo: r.voucher_no,
      VoucherDate: r.voucher_date,
      'Item Name': r.item_name,
      'B/PC': r.b_pc,
      LiquorType: r.liquor_type,
      'Purchase Rate': r.purchase_rate,
      MrpBottRate: r.mrp_bott_rate,
      Quantity: r.quantity,
      Cases: r.cases,
      'Case_Rate/B': r.case_rate_per_b,
      margin: r.margin,
    }));
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Margin Report');
    XLSX.writeFile(wb, filename);
  };

  const displayedRows = activeTab === 'staging' ? filteredStagingRows : filteredSavedRows;

  return (
    <div className="p-6 max-w-full space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Margin Report</h1>
          <p className="text-sm text-slate-500">
            Upload purchase Excel sheet, filter by margin ranges, modify rates, and save final report.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('staging')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
              activeTab === 'staging'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            Uploaded Sheet ({stagingRows.length})
          </button>
          <button
            onClick={() => setActiveTab('saved')}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
              activeTab === 'saved'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Database className="w-4 h-4" />
            Saved Report ({savedRows.length})
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search shop, party, item, voucher..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm w-64 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Margin Range Multi-Select (Staging Tab) */}
          {activeTab === 'staging' && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowRangeDropdown((v) => !v)}
                className="px-3 py-2 border border-slate-200 rounded-lg text-sm font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 flex items-center gap-2"
              >
                <Filter className="w-4 h-4 text-indigo-600" />
                Margin Ranges ({selectedRangeIds.length}/{MARGIN_RANGES.length})
              </button>

              {showRangeDropdown && (
                <div className="absolute left-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-lg z-30 p-3 space-y-2">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <span className="text-xs font-semibold text-slate-600 uppercase">Filter Mode</span>
                    <select
                      value={filterMode}
                      onChange={(e) => setFilterMode(e.target.value)}
                      className="text-xs border border-slate-200 rounded px-2 py-1"
                    >
                      <option value="exclude">Exclude Selected</option>
                      <option value="include">Include Only Selected</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between text-xs text-indigo-600 font-medium">
                    <button
                      type="button"
                      onClick={() => setSelectedRangeIds(MARGIN_RANGES.map((r) => r.id))}
                      className="hover:underline"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRangeIds([])}
                      className="hover:underline"
                    >
                      Clear All
                    </button>
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-1">
                    {MARGIN_RANGES.map((range) => {
                      const checked = selectedRangeIds.includes(range.id);
                      return (
                        <button
                          key={range.id}
                          type="button"
                          onClick={() => toggleRange(range.id)}
                          className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-50 text-left text-xs text-slate-700"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span>{range.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'staging' && canModify && (
            <>
              {stagingRows.length === 0 ? (
                <label className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium cursor-pointer flex items-center gap-2">
                  <Upload className="w-4 h-4" />
                  {uploading ? 'Uploading...' : 'Upload Excel (.xlsx)'}
                  <input
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={handleFileUpload}
                    disabled={uploading}
                    className="hidden"
                  />
                </label>
              ) : (
                <>
                  <button
                    onClick={handleClearSheet}
                    disabled={loading}
                    className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-sm font-medium flex items-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" />
                    Clear Sheet
                  </button>
                  <button
                    onClick={handleSaveFiltered}
                    disabled={saving || filteredStagingRows.length === 0}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {saving ? 'Saving...' : `Save Filtered (${filteredStagingRows.length})`}
                  </button>
                </>
              )}
            </>
          )}

          <button
            onClick={() =>
              handleExportExcel(
                displayedRows,
                activeTab === 'staging' ? 'margin_staging.xlsx' : 'margin_report_saved.xlsx'
              )
            }
            className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-sm font-medium flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            Export
          </button>

          <button
            onClick={activeTab === 'staging' ? fetchStaging : fetchSaved}
            className="p-2 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 rounded-lg"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase sticky top-0 z-10 border-b border-slate-200">
              <tr>
                <th className="px-3 py-3 font-semibold">Shop Name</th>
                <th className="px-3 py-3 font-semibold">Party Name</th>
                <th className="px-3 py-3 font-semibold">Voucher No</th>
                <th className="px-3 py-3 font-semibold">Voucher Date</th>
                <th className="px-3 py-3 font-semibold">Item Name</th>
                <th className="px-3 py-3 font-semibold text-right">B/PC</th>
                <th className="px-3 py-3 font-semibold">Liquor Type</th>
                <th className="px-3 py-3 font-semibold text-right">Purchase Rate</th>
                <th className="px-3 py-3 font-semibold text-right">MrpBottRate</th>
                <th className="px-3 py-3 font-semibold text-right">Quantity</th>
                <th className="px-3 py-3 font-semibold text-right">Cases</th>
                <th className="px-3 py-3 font-semibold text-right">Case_Rate/B</th>
                <th className="px-3 py-3 font-semibold text-right">Margin (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedRows.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-10 text-center text-slate-400">
                    {loading
                      ? 'Loading...'
                      : activeTab === 'staging'
                      ? 'No sheet uploaded. Upload an Excel (.xlsx) file to begin.'
                      : 'No saved margin report records found.'}
                  </td>
                </tr>
              ) : (
                displayedRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 text-slate-800">{row.shop_name}</td>
                    <td className="px-3 py-2 text-slate-700">{row.party_name}</td>
                    <td className="px-3 py-2 text-slate-600">{row.voucher_no}</td>
                    <td className="px-3 py-2 text-slate-600">{row.voucher_date}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{row.item_name}</td>
                    <td className="px-3 py-2 text-right text-slate-700">{row.b_pc}</td>
                    <td className="px-3 py-2 text-slate-600">{row.liquor_type}</td>
                    <td className="px-3 py-2 text-right">
                      {activeTab === 'staging' && canModify ? (
                        <input
                          type="number"
                          step="0.01"
                          value={row.purchase_rate}
                          onChange={(e) => handleRowEdit(row.id, 'purchase_rate', e.target.value)}
                          className="w-20 text-right border border-slate-200 rounded px-1.5 py-0.5 text-xs"
                        />
                      ) : (
                        row.purchase_rate
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {activeTab === 'staging' && canModify ? (
                        <input
                          type="number"
                          step="0.01"
                          value={row.mrp_bott_rate}
                          onChange={(e) => handleRowEdit(row.id, 'mrp_bott_rate', e.target.value)}
                          className="w-20 text-right border border-slate-200 rounded px-1.5 py-0.5 text-xs"
                        />
                      ) : (
                        row.mrp_bott_rate
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">{row.quantity}</td>
                    <td className="px-3 py-2 text-right text-slate-700">{row.cases}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-800">
                      {row.case_rate_per_b}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-indigo-700">
                      {row.margin}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
