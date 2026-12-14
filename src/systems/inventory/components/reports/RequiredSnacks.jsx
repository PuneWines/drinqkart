import React, { useState, useEffect, useMemo } from 'react';
import { getCurrentStockItems, getStockLedger, getShops } from '../../services/dbService';
import { isUserShopScoped, getUserAssignedShops } from '../../../../utils/permissionUtils';
import SortableTh from '../ui/SortableTh';
import { sortRows } from '../../utils/sortRows';

function formatYmd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function RequiredSnacks({ currentUser }) {
  const today = useMemo(() => new Date(), []);
  const defaultFrom = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 3); // 4 days inclusive (today - 3 to today)
    return formatYmd(d);
  }, []);
  const defaultTo = useMemo(() => formatYmd(today), [today]);

  const [fromDate, setFromDate] = useState(defaultFrom);
  const [toDate, setToDate] = useState(defaultTo);
  const [thresholdDays, setThresholdDays] = useState(7);
  const [selectedShopId, setSelectedShopId] = useState('');
  const [colorFilter, setColorFilter] = useState('');

  const [shopsList, setShopsList] = useState([]);
  const [stockItems, setStockItems] = useState([]);
  const [ledgerRows, setLedgerRows] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [sort, setSort] = useState({ key: 'required_stock', direction: 'desc' });

  const isScoped = isUserShopScoped(currentUser);
  const assigned = isScoped ? getUserAssignedShops(currentUser).map((s) => s.toLowerCase()) : [];

  const handleSort = (key) => {
    setSort((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const [hasAutoAdjustedDates, setHasAutoAdjustedDates] = useState(false);

  useEffect(() => {
    let active = true;
    const loadData = async () => {
      setIsLoading(true);
      try {
        const [shops, stock, ledger] = await Promise.all([
          shopsList.length > 0 ? Promise.resolve(shopsList) : getShops(),
          getCurrentStockItems({ shopId: selectedShopId || undefined }),
          getStockLedger({ fromDate: fromDate || undefined, toDate: toDate || undefined, limit: 2000 }),
        ]);
        if (!active) return;
        if (shopsList.length === 0) setShopsList(shops || []);
        setStockItems(stock || []);

        // If default "today" 4-day window has no data, auto-adjust to the latest 4-day window in DB
        if ((!ledger || ledger.length === 0) && !hasAutoAdjustedDates && fromDate === defaultFrom && toDate === defaultTo) {
          setHasAutoAdjustedDates(true);
          const latestRows = await getStockLedger({ limit: 500 });
          if (!active) return;
          if (latestRows && latestRows.length > 0) {
            const latestDateStr = String(latestRows[0].ledger_date || '').slice(0, 10);
            if (latestDateStr) {
              const endD = new Date(latestDateStr);
              const startD = new Date(latestDateStr);
              startD.setDate(startD.getDate() - 3);
              setFromDate(formatYmd(startD));
              setToDate(formatYmd(endD));
              setLedgerRows(latestRows);
              return;
            }
          }
        }

        setLedgerRows(ledger || []);
      } catch (err) {
        console.error('Error loading Required Snacks data:', err);
      } finally {
        if (active) setIsLoading(false);
      }
    };
    loadData();
    return () => {
      active = false;
    };
  }, [fromDate, toDate, selectedShopId]);

  const dayCount = useMemo(() => {
    if (!fromDate || !toDate) return 4;
    const start = new Date(fromDate);
    const end = new Date(toDate);
    const diff = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
    return diff > 0 ? diff : 1;
  }, [fromDate, toDate]);

  const visibleShops = useMemo(() => {
    if (!isScoped) return shopsList;
    return shopsList.filter((s) => assigned.includes((s.shop_name || '').toLowerCase()));
  }, [shopsList, isScoped, assigned]);

  const computedRows = useMemo(() => {
    const selectedShopObj = shopsList.find((s) => String(s.id) === String(selectedShopId));
    const selectedShopName = selectedShopObj ? (selectedShopObj.shop_name || '').toLowerCase().trim() : '';

    // Build item_id -> { shopName, itemName } lookup from stockItems
    const idToItemInfo = new Map();
    for (const stock of stockItems) {
      if (stock.id && stock.item_name) {
        idToItemInfo.set(stock.id, {
          shopName: (stock.shop_name || '').trim(),
          itemName: stock.item_name.trim(),
        });
      }
    }

    // Aggregate ledger sold_qty by (shop_name, item_name)
    const salesMap = new Map();
    for (const row of ledgerRows) {
      const rawSold = row.sold_qty;
      const soldQty =
        rawSold != null && Number(rawSold) !== 0
          ? Math.abs(Number(rawSold))
          : row.closing_qty != null
            ? Math.max(0, (Number(row.opening_qty) || 0) + (Number(row.purchase_qty) || 0) - Number(row.closing_qty))
            : 0;
      if (soldQty <= 0) continue;

      const info = idToItemInfo.get(row.item_id);
      const shopName = info?.shopName || String(row.shop_name || '').trim();
      const itemName = info?.itemName || String(row.item?.item_name || row.item_name || '').trim();
      if (!itemName || !shopName) continue;

      const key = `${shopName.toLowerCase()}__${itemName.toLowerCase()}`;
      const rowDate = String(row.ledger_date || '').slice(0, 10);
      const rowCurrentStock =
        row.current_stock != null
          ? Number(row.current_stock)
          : row.closing_qty != null
            ? Number(row.closing_qty)
            : (Number(row.opening_qty) || 0) + (Number(row.purchase_qty) || 0);

      const existing = salesMap.get(key);
      if (existing) {
        existing.saleQty += soldQty;
        if (rowDate >= existing.latestDate) {
          existing.latestDate = rowDate;
          existing.latestCurrentStock = rowCurrentStock;
        }
      } else {
        salesMap.set(key, {
          saleQty: soldQty,
          latestDate: rowDate,
          latestCurrentStock: rowCurrentStock,
        });
      }
    }

    // Match with current stock items by (shop_name, item_name); skip unmatched items
    const matched = [];
    const safeThreshold = Number(thresholdDays) > 0 ? Number(thresholdDays) : 0;

    for (const stock of stockItems) {
      const shopName = (stock.shop_name || '').trim();
      const itemName = (stock.item_name || '').trim();
      if (!itemName || !shopName) continue;

      if (isScoped && !assigned.includes(shopName.toLowerCase())) continue;

      const key = `${shopName.toLowerCase()}__${itemName.toLowerCase()}`;
      const saleInfo = salesMap.get(key);
      if (!saleInfo) continue; // Skip items with no matching sales in selected date range

      const perDaySale = saleInfo.saleQty / dayCount;
      const requiredStock = perDaySale * safeThreshold;
      const currentStock =
        saleInfo.latestCurrentStock != null
          ? saleInfo.latestCurrentStock
          : Number(stock.current_stock || 0);

      const ratioPct = requiredStock > 0 ? (currentStock / requiredStock) * 100 : 100;
      const colorCategory =
        ratioPct > 100 ? 'purple' : ratioPct >= 66 ? 'green' : ratioPct >= 33 ? 'yellow' : 'red';
      if (colorFilter && colorCategory !== colorFilter) continue;

      matched.push({
        id: `${stock.id || itemName}-${shopName}`,
        shop_name: shopName,
        item_name: itemName,
        date: saleInfo.latestDate,
        latest_date: saleInfo.latestDate,
        sale_qty: saleInfo.saleQty,
        per_day_sale: perDaySale,
        required_stock: requiredStock,
        current_stock: currentStock,
      });
    }

    return sortRows(matched, sort.key, sort.direction);
  }, [ledgerRows, stockItems, shopsList, selectedShopId, colorFilter, isScoped, assigned, dayCount, thresholdDays, fromDate, toDate, sort]);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Required Snacks</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Matched sales &amp; current stock ({dayCount} {dayCount === 1 ? 'day' : 'days'} window, {thresholdDays} days threshold)
            </p>
          </div>
          <div className="text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-lg">
            Matched Items: <span className="text-slate-900 font-bold">{computedRows.length}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Shop Outlet
            </label>
            <select
              value={selectedShopId}
              onChange={(e) => setSelectedShopId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            >
              <option value="">-- All Outlets --</option>
              {visibleShops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shop_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              From Date
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              To Date
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Threshold (Days)
            </label>
            <input
              type="number"
              min="1"
              value={thresholdDays}
              onChange={(e) => setThresholdDays(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Stock Color
            </label>
            <select
              value={colorFilter}
              onChange={(e) => setColorFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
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
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50/70 text-slate-600 text-xs font-bold uppercase tracking-wider">
              <tr>
                <SortableTh label="Date" sortKey="latest_date" sort={sort} onSort={handleSort} className="px-6 py-4 text-center" />
                <SortableTh label="Item" sortKey="item_name" sort={sort} onSort={handleSort} className="px-6 py-4 text-center" />
                <SortableTh label="Shop" sortKey="shop_name" sort={sort} onSort={handleSort} className="px-6 py-4 text-center" />
                <SortableTh label="Sale" sortKey="sale_qty" sort={sort} onSort={handleSort} className="px-6 py-4 text-center" />
                <SortableTh label="Per Day Sale" sortKey="per_day_sale" sort={sort} onSort={handleSort} className="px-6 py-4 text-center" />
                <SortableTh label="Required Stock" sortKey="required_stock" sort={sort} onSort={handleSort} className="px-6 py-4 text-center" />
                <SortableTh label="Current Stock" sortKey="current_stock" sort={sort} onSort={handleSort} className="px-6 py-4 text-center" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-400 font-medium">
                    Loading required snacks...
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
                    row.required_stock > 0
                      ? (row.current_stock / row.required_stock) * 100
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
                    <tr key={row.id} className={`${rowBgClass} transition-colors text-xs sm:text-sm`}>
                      <td className="px-6 py-4 text-center text-slate-600">{row.date}</td>
                      <td className="px-6 py-4 text-center font-bold text-slate-900">{row.item_name}</td>
                      <td className="px-6 py-4 text-center text-slate-500 font-semibold">{row.shop_name}</td>
                      <td className="px-6 py-4 text-center font-semibold text-slate-800">{row.sale_qty}</td>
                      <td className="px-6 py-4 text-center font-semibold text-slate-700">{row.per_day_sale.toFixed(2)}</td>
                      <td className="px-6 py-4 text-center font-bold text-amber-700">{row.required_stock.toFixed(2)}</td>
                      <td className={`px-6 py-4 text-center font-bold ${stockTextClass}`}>
                        {row.current_stock} ({ratioPct.toFixed(0)}%)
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
