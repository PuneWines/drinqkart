import { useState, useMemo } from 'react';
import { RefreshCw, Search, Calendar, Store, Layers } from 'lucide-react';
import { Toaster } from 'react-hot-toast';
import useStockRange from '../stock/useStockRange';
import { getDefaultDateRange, todayISO } from '../stock/stockData';

export default function StockReport2() {
  const defRange = useMemo(() => getDefaultDateRange(), []);
  const [startDate, setStartDate] = useState(defRange.start);
  const [endDate, setEndDate] = useState(defRange.end);
  const [thresholdDays, setThresholdDays] = useState(7);

  const [search, setSearch] = useState('');
  const [shopFilter, setShopFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [colorFilter, setColorFilter] = useState('');
  const [sort, setSort] = useState({ key: 'requiredStock', direction: 'desc' });

  const { rows, loading, refresh } = useStockRange(startDate, endDate);

  const handleStartChange = (val) => {
    setStartDate(val);
    if (endDate && val > endDate) setEndDate(val);
  };

  const handleEndChange = (val) => {
    setEndDate(val);
    if (startDate && val < startDate) setStartDate(val);
  };

  const rangeDays = useMemo(() => {
    if (!startDate || !endDate) return 7;
    const s = new Date(startDate);
    const e = new Date(endDate);
    const diff = Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
    return diff > 0 ? diff : 1;
  }, [startDate, endDate]);

  const { shops, types, categories } = useMemo(() => {
    const sSet = new Set();
    const tSet = new Set();
    const cSet = new Set();
    (rows || []).forEach((r) => {
      const sName = r.store_name || r.shop_name;
      if (sName) sSet.add(sName);
      if (r.liquor_type) tSet.add(r.liquor_type);
      if (r.subhead) cSet.add(r.subhead);
    });
    return {
      shops: [...sSet].sort(),
      types: [...tSet].sort(),
      categories: [...cSet].sort(),
    };
  }, [rows]);

  const handleSort = (key) => {
    setSort((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const computedRows = useMemo(() => {
    if (rows && rows.length > 0) {
      console.log('[StockReport2] sample row:', rows[0]);
    }
    const map = new Map();
    const term = search.trim().toLowerCase();

    (rows || []).forEach((r) => {
      const shopName = String(r.store_name || r.shop_name || '').trim();
      if (shopFilter && shopName !== shopFilter) return;
      if (typeFilter && r.liquor_type !== typeFilter) return;
      if (categoryFilter && r.subhead !== categoryFilter) return;

      const itemName = String(r.item_description || r.item_id || '').trim();
      if (!itemName || !shopName) return;

      if (term) {
        const hay = `${itemName} ${r.item_id || ''} ${r.subhead || ''} ${shopName}`.toLowerCase();
        if (!hay.includes(term)) return;
      }

      const key = `${shopName.toLowerCase()}__${String(r.item_id || itemName).toLowerCase()}`;
      const rowDate = String(r.snapshot_date || r.date || r.stock_date || '').slice(0, 10);
      const qtyOut = Math.abs(Number(r.qty_out ?? r.sale ?? r.qtyOut ?? r.sold_qty ?? 0));
      const closing = Number(r.closing_qty ?? r.closing ?? r.closing_stock ?? 0);

      const existing = map.get(key);
      if (existing) {
        existing.sale += qtyOut;
        if (rowDate >= existing.date) {
          existing.date = rowDate;
          existing.currentStock = closing;
        }
      } else {
        map.set(key, {
          id: key,
          date: rowDate,
          item: itemName,
          shop: shopName,
          sale: qtyOut,
          currentStock: closing,
        });
      }
    });

    const safeThreshold = Number(thresholdDays) > 0 ? Number(thresholdDays) : 0;
    const list = [];
    for (const item of map.values()) {
      if (item.sale <= 0) continue;
      const perDaySale = item.sale / rangeDays;
      const requiredStock = perDaySale * safeThreshold;
      const ratioPct = requiredStock > 0 ? (item.currentStock / requiredStock) * 100 : 100;
      const colorCategory =
        ratioPct > 100 ? 'purple' : ratioPct >= 66 ? 'green' : ratioPct >= 33 ? 'yellow' : 'red';
      if (colorFilter && colorCategory !== colorFilter) continue;
      list.push({
        ...item,
        perDaySale,
        requiredStock,
      });
    }

    list.sort((a, b) => {
      const av = a[sort.key];
      const bv = b[sort.key];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sort.direction === 'asc' ? av - bv : bv - av;
      }
      return sort.direction === 'asc'
        ? String(av || '').localeCompare(String(bv || ''))
        : String(bv || '').localeCompare(String(av || ''));
    });

    return list;
  }, [rows, shopFilter, typeFilter, categoryFilter, colorFilter, search, rangeDays, thresholdDays, sort]);

  const sortArrow = (key) => (sort.key === key ? (sort.direction === 'asc' ? ' ▲' : ' ▼') : ' ↕');

  return (
    <div className="space-y-4">
      <Toaster position="top-right" />

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Stock Report 2</h1>
            <p className="text-xs text-slate-500">
              Required stock based on {rangeDays} {rangeDays === 1 ? 'day' : 'days'} sale &amp; {thresholdDays} days threshold
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-lg">
              Matched Items: <span className="text-slate-900 font-bold">{computedRows.length}</span>
            </span>
            <button
              type="button"
              onClick={refresh}
              disabled={loading}
              className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative w-full sm:w-56">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search item, subhead..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-8 pl-8 pr-3 text-xs border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          <div className="flex items-center gap-1 h-8 bg-slate-50 border border-slate-200 px-2 rounded-lg">
            <Store size={13} className="text-slate-400 shrink-0" />
            <select
              value={shopFilter}
              onChange={(e) => setShopFilter(e.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-700 outline-none cursor-pointer"
            >
              <option value="">All Shops</option>
              {shops.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 bg-slate-50 border border-slate-200 px-2 rounded-lg">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-700 outline-none cursor-pointer"
            >
              <option value="">All Liquor Types</option>
              {types.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 bg-slate-50 border border-slate-200 px-2 rounded-lg">
            <Layers size={13} className="text-slate-400 shrink-0" />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-700 outline-none cursor-pointer max-w-44 truncate"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 bg-slate-50 border border-slate-200 px-2 rounded-lg">
            <Calendar size={13} className="text-slate-400 shrink-0" />
            <span className="text-[11px] font-semibold text-slate-500">From:</span>
            <input
              type="date"
              value={startDate}
              max={todayISO()}
              onChange={(e) => handleStartChange(e.target.value)}
              className="bg-transparent text-xs text-slate-700 outline-none font-medium"
            />
          </div>

          <div className="flex items-center gap-1 h-8 bg-slate-50 border border-slate-200 px-2 rounded-lg">
            <Calendar size={13} className="text-slate-400 shrink-0" />
            <span className="text-[11px] font-semibold text-slate-500">To:</span>
            <input
              type="date"
              value={endDate}
              min={startDate || undefined}
              max={todayISO()}
              onChange={(e) => handleEndChange(e.target.value)}
              className="bg-transparent text-xs text-slate-700 outline-none font-medium"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              const def = getDefaultDateRange();
              setStartDate(def.start);
              setEndDate(def.end);
            }}
            className="h-8 text-[11px] text-indigo-600 hover:text-indigo-800 font-semibold px-2.5 rounded-lg hover:bg-indigo-50 transition cursor-pointer"
          >
            Reset (7D)
          </button>

          <div className="flex items-center gap-1 h-8 bg-slate-50 border border-slate-200 px-2 rounded-lg">
            <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">Threshold (Days):</span>
            <input
              type="number"
              min={1}
              value={thresholdDays}
              onChange={(e) => setThresholdDays(e.target.value)}
              className="w-12 bg-transparent text-xs text-slate-700 outline-none font-medium"
            />
          </div>

          <div className="flex items-center gap-1 h-8 bg-slate-50 border border-slate-200 px-2 rounded-lg">
            <select
              value={colorFilter}
              onChange={(e) => setColorFilter(e.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-700 outline-none cursor-pointer"
            >
              <option value="">All Colors</option>
              <option value="purple">Purple (&gt;100%)</option>
              <option value="green">Green (66–100%)</option>
              <option value="yellow">Yellow (33–66%)</option>
              <option value="red">Red (&lt;33%)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm">
            <thead className="bg-slate-50/70 text-slate-600 text-xs font-bold uppercase tracking-wider">
              <tr>
                <th onClick={() => handleSort('date')} className="px-4 py-3 text-center cursor-pointer select-none">
                  Date{sortArrow('date')}
                </th>
                <th onClick={() => handleSort('item')} className="px-4 py-3 text-center cursor-pointer select-none">
                  Item{sortArrow('item')}
                </th>
                <th onClick={() => handleSort('shop')} className="px-4 py-3 text-center cursor-pointer select-none">
                  Shop{sortArrow('shop')}
                </th>
                <th onClick={() => handleSort('sale')} className="px-4 py-3 text-center cursor-pointer select-none">
                  Sale{sortArrow('sale')}
                </th>
                <th onClick={() => handleSort('perDaySale')} className="px-4 py-3 text-center cursor-pointer select-none">
                  Per Day Sale{sortArrow('perDaySale')}
                </th>
                <th onClick={() => handleSort('requiredStock')} className="px-4 py-3 text-center cursor-pointer select-none">
                  Required Stock{sortArrow('requiredStock')}
                </th>
                <th onClick={() => handleSort('currentStock')} className="px-4 py-3 text-center cursor-pointer select-none">
                  Current Stock{sortArrow('currentStock')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw size={20} className="animate-spin text-indigo-600" />
                      <span className="text-xs font-semibold text-slate-600">Loading stock data...</span>
                    </div>
                  </td>
                </tr>
              ) : computedRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-400 font-medium">
                    No matching items found for the selected date range and filters.
                  </td>
                </tr>
              ) : (
                computedRows.map((row) => {
                  const ratioPct =
                    row.requiredStock > 0
                      ? (row.currentStock / row.requiredStock) * 100
                      : 100;
                  let rowBgClass = 'bg-red-50/80 hover:bg-red-100/80';
                  let stockTextClass = 'text-red-700';
                  if (ratioPct > 100) {
                    rowBgClass = 'bg-purple-50/80 hover:bg-purple-100/80';
                    stockTextClass = 'text-purple-700';
                  } else if (ratioPct >= 66) {
                    rowBgClass = 'bg-emerald-50/80 hover:bg-emerald-100/80';
                    stockTextClass = 'text-emerald-700';
                  } else if (ratioPct >= 33) {
                    rowBgClass = 'bg-yellow-50/80 hover:bg-yellow-100/80';
                    stockTextClass = 'text-yellow-700';
                  }
                  return (
                    <tr key={row.id} className={`${rowBgClass} transition-colors`}>
                      <td className="px-4 py-3 text-center text-slate-600">{row.date}</td>
                      <td className="px-4 py-3 text-center font-bold text-slate-900">{row.item}</td>
                      <td className="px-4 py-3 text-center text-slate-600 font-semibold">{row.shop}</td>
                      <td className="px-4 py-3 text-center font-semibold text-slate-800">{row.sale}</td>
                      <td className="px-4 py-3 text-center font-semibold text-slate-700">{row.perDaySale.toFixed(2)}</td>
                      <td className="px-4 py-3 text-center font-bold text-amber-700">{row.requiredStock.toFixed(2)}</td>
                      <td className={`px-4 py-3 text-center font-bold ${stockTextClass}`}>
                        {row.currentStock} ({ratioPct.toFixed(0)}%)
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
