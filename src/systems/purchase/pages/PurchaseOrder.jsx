import { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Printer,
  ShoppingCart,
  FileText,
  Trash2,
  AlertTriangle,
  XCircle,
  PauseCircle,
  RotateCcw,
  Clock,
  Building2,
  Store,
  CheckSquare,
} from "lucide-react";
import useCompanyStore from "../store/useCompanyStore";
import useShopStore from "../store/useShopStore";
import useAuthStore from "../store/useAuthStore";
import { supabase } from "../lib/supabase";
import "../styles/PurchaseOrder.css";

// Components
import PurchaseOrderPreview from "../components/purchase-order/PurchaseOrderPreview";
import AddExcludedModal from "../components/purchase-order/AddExcludedModal";
import Toast, { useToast } from "../components/Toast";
import { ViewOnlyBanner, getPagePermission } from "../../../utils/permissionUtils";
import { showConfirm } from "../../../context/DialogContext";

// PDF Templates
import TraderPDF from "../pdf/TraderPDF";
import ReceiverPDF from "../pdf/ReceiverPDF";

// Services
import {
  fetchPageData,
  fetchNextPoNumber,
  generateVendorId,
  insertPurchaseOrder,
  getOrCreateVendorPortalLink,
  getOrCreateTransporterPortalLink,
  getOrCreateReceiverPortalLink,
  excludeIndentItems,
  deleteIndentAfterPO,
  markApprovedItemsAsOrdered,
  fetchItemList,
  holdItemsToHoldTable,
  fetchHeldFromHoldTable,
  restoreHeldFromHoldTable,
  deleteHeldFromHoldTable,
  holdIndentItems,
  restoreHeldIndentItems,
  resolveSubIncrementIndentId,
  resolvePoNumberForItems,
} from "../services/purchaseOrderService";
import {
  generatePdfBlob,
  uploadPdfBlob,
  previewPdfInNewTab,
} from "../services/pdfService";
import {
  sendPOConfirmationMessage,
  sendTransporterConfirmationMessage,
  sendReceiverConfirmationMessage,
} from "../services/whatsappService";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import { dashboardSyncService } from "../services/dashboardSyncService";

// Utilities
import {
  transformActivePartyItems,
  roundPoBox,
  parsePartyAndCompany,
} from "../utils/poTransformer";
import { today, shopMatches } from "../utils/poHelpers";

const PurchaseOrder = () => {
  const { companies, companySettings, fetchCompanySettings } =
    useCompanyStore();
  const { selectedShop, assignedShops, isShopAdmin, getShopFullName, getShopRecord } = useShopStore();
  const { currentUser } = useAuthStore();
  const poPerm = getPagePermission(currentUser, 'purchase', 'PO');
  const isModifyAllowed = poPerm.canModify;
  const [selectedCompanyId, setSelectedCompanyId] = useState("none");
  const [approvedItems, setApprovedItems] = useState([]);
  const [vendorsList, setVendorsList] = useState([]);
  const [isExcludedModalOpen, setIsExcludedModalOpen] = useState(false);
  const [activeParty, setActiveParty] = useState(() => {
    try {
      return localStorage.getItem("purchase_po_active_party") || "";
    } catch (e) {
      return "";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("purchase_po_active_party", activeParty);
    } catch (e) {}
  }, [activeParty]);
  const [isRejectedModalOpen, setIsRejectedModalOpen] = useState(false);
  const [addedExcludedItems, setAddedExcludedItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [nextPoNumber, setNextPoNumber] = useState("");
  const [effectivePoNumber, setEffectivePoNumber] = useState("");
  const [transporters, setTransporters] = useState([]);
  const [receivers, setReceivers] = useState([]);
  const [selectedTransporter, setSelectedTransporter] = useState("");
  const [selectedReceiver, setSelectedReceiver] = useState("");
  const [shippingError, setShippingError] = useState("");
  const [selectedVendorDistrict, setSelectedVendorDistrict] = useState("");
  const [selectedVendorArea, setSelectedVendorArea] = useState("");

  useEffect(() => {
    setSelectedVendorDistrict("");
    setSelectedVendorArea("");
  }, [activeParty]);
  const printRef = useRef();
  const isSubmittingRef = useRef(false);

  const { toasts, addToast, removeToast } = useToast();
  const [removedItemIds, setRemovedItemIds] = useState(new Set());

  // Held PO states: Standard PO held items persist in Supabase DB (cross-device), Manual PO held items use localStorage
  const [heldItemIds, setHeldItemIds] = useState(new Set());
  const [heldPOs, setHeldPOs] = useState([]);
  // Selection state for held items: { [batchId]: Set<itemId> }
  const [selectedHeldItems, setSelectedHeldItems] = useState({});

  // Clean legacy local storage keys on mount
  useEffect(() => {
    try {
      localStorage.removeItem("drinqkart_held_pos");
      localStorage.removeItem("drinqkart_held_item_ids");
    } catch (e) {}
  }, []);

  // Manual PO states
  const [poMode, setPoMode] = useState(() => {
    try {
      return localStorage.getItem("purchase_po_mode") || "standard";
    } catch (e) {
      return "standard";
    }
  }); // "standard", "manual", or "hold"

  useEffect(() => {
    try {
      localStorage.setItem("purchase_po_mode", poMode);
    } catch (e) {}
  }, [poMode]);
  const [manualItems, setManualItems] = useState([]);
  const [newItemName, setNewItemName] = useState("");
  const [newItemBox, setNewItemBox] = useState("");
  const [newItemQty, setNewItemQty] = useState("");
  const [itemList, setItemList] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [itemOverrides, setItemOverrides] = useState({});

  const normalizePoItem = (item) => {
    const closingQty =
      item.closingQty != null && item.closingQty !== "" && item.closingQty !== "—"
        ? (isNaN(Number(item.closingQty)) ? item.closingQty : parseFloat(item.closingQty))
        : item.closingQty;

    const perDaySale =
      item.perDaySale != null && item.perDaySale !== "" && item.perDaySale !== "—"
        ? (isNaN(Number(item.perDaySale)) ? item.perDaySale : parseFloat(item.perDaySale))
        : item.perDaySale;

    const hasApprovedBox =
      item.approvedBox !== undefined &&
      item.approvedBox !== null &&
      item.hasApprovedInDb;
    const hasApprovedQty =
      item.approvedQty !== undefined &&
      item.approvedQty !== null &&
      item.hasApprovedInDb;
    const bcs = parseFloat(item.bcs ?? item.bc_s) || 0;

    const rawBaseBox =
      item.poBox !== undefined && item.poBox !== null && item.poBox !== ""
        ? parseFloat(item.poBox) || 0
        : hasApprovedBox
          ? parseFloat(item.approvedBox) || 0
          : parseFloat(item.orderBox) || 0;

    const poBox = roundPoBox(rawBaseBox);

    const poQty =
      item.poQty !== undefined && item.poQty !== null && item.poQty !== ""
        ? parseFloat(item.poQty) || 0
        : bcs
          ? Math.round(poBox * bcs)
          : hasApprovedQty
            ? parseFloat(item.approvedQty) || 0
            : parseFloat(item.orderQty) || 0;

    const qtyType = poBox > 0 && poBox % 1 === 0 ? "Box" : "Bottles";
    const displayQty =
      qtyType === "Box" ? poBox.toString() : Math.ceil(poQty).toString();

    return {
      ...item,
      closingQty,
      perDaySale,
      poBox: item.poBox !== undefined ? item.poBox : poBox,
      poQty: item.poQty !== undefined ? item.poQty : poQty,
      orderBox: item.orderBox,
      orderQty: item.orderQty,
      qtyType,
      displayQty,
    };
  };

  // Reset states when active vendor changes or PO mode changes
  useEffect(() => {
    setRemovedItemIds(new Set());
    setAddedExcludedItems([]);
    setNewItemName("");
    setNewItemBox("");
    setNewItemQty("");
    setSelectedItem(null);
    setItemOverrides({});
  }, [activeParty, poMode, selectedShop]);

  const queryClient = useQueryClient();

  // ── Supabase Realtime: auto-invalidate cache on DB changes ──
  useRealtimeSync();

  const { data: pageDataResponse, isLoading: isPageDataLoading } = useQuery({
    queryKey: ["purchaseOrderPageData"],
    queryFn: fetchPageData,
  });

  const { data: nextPoVal } = useQuery({
    queryKey: ["nextPoNumber"],
    queryFn: fetchNextPoNumber,
    staleTime: 0,
  });

  const { data: itemsListVal } = useQuery({
    queryKey: ["itemList"],
    queryFn: fetchItemList,
    staleTime: 0,
    gcTime: 0,
  });

  // Sync React Query data to local state for seamless backwards compatibility
  useEffect(() => {
    if (pageDataResponse) {
      if (pageDataResponse.vendorsData)
        setVendorsList(pageDataResponse.vendorsData);
      if (pageDataResponse.transpData)
        setTransporters(pageDataResponse.transpData);
      if (pageDataResponse.recvData) setReceivers(pageDataResponse.recvData);

      const enrichedIndentData = (pageDataResponse.indentData || []).map(
        (item) => {
          const comp = (item.company_name || "").trim();
          const scope = (
            item.company_scope ||
            ""
          ).trim();
          return {
            ...item,
            company_name: comp || null,
            company_scope: scope || null,
          };
        },
      );

      const existingPos = pageDataResponse.poData || [];
      let filteredIndentData = enrichedIndentData.filter((item) => {
        if (item.po_status === "ordered") return false;
        if (!item.unique_indent_id || !item.party_name) return true;

        const itemParty = (item.party_name || "").trim().toLowerCase();
        const itemFilteredComp = (
          item.company_scope ||
          ""
        )
          .trim()
          .toLowerCase();

        // A PO blocks this item only if the PO was specifically for the same party AND same company scope
        const hasPo = existingPos.some((po) => {
          if (po.indent_id !== item.unique_indent_id) return false;

          const parsedPoVendor = parsePartyAndCompany(po.vendor_name);
          const poVendor = parsedPoVendor.party.toLowerCase();

          if (poVendor !== itemParty) return false;

          const poFilteredComp = (
            po.company_scope ||
            parsedPoVendor.company ||
            ""
          )
            .trim()
            .toLowerCase();

          if (itemFilteredComp) {
            return poFilteredComp === itemFilteredComp;
          }
          return !poFilteredComp;
        });

        return !hasPo;
      });

      if (!isShopAdmin) {
        if (!assignedShops || assignedShops.length === 0) {
          filteredIndentData = [];
        } else {
          filteredIndentData = filteredIndentData.filter((i) =>
            assignedShops.some((as) => shopMatches(as, i.shop_name)),
          );
        }
      }

      setApprovedItems(filteredIndentData);

      // Process held batches directly from purchase_hold
      let batches = pageDataResponse.heldBatches || [];
      if (!isShopAdmin) {
        if (!assignedShops || assignedShops.length === 0) {
          batches = [];
        } else {
          batches = batches.filter((b) =>
            assignedShops.some((as) => shopMatches(as, b.shopName)),
          );
        }
      }
      setHeldPOs(batches);
      setHeldItemIds(pageDataResponse.heldItemIds || new Set());
    }
  }, [pageDataResponse]);

  useEffect(() => {
    if (nextPoVal) {
      setNextPoNumber(nextPoVal);
    }
  }, [nextPoVal]);

  useEffect(() => {
    if (itemsListVal) {
      setItemList(itemsListVal);
    }
  }, [itemsListVal]);

  useEffect(() => {
    setIsLoading(isPageDataLoading);
  }, [isPageDataLoading]);

  // Keep loadPageData as a compatibility wrapper that invalidates the query client cache
  const loadPageData = async (shouldShowLoading = true) => {
    if (shouldShowLoading) setIsLoading(true);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["purchaseOrderPageData"] }),
      queryClient.invalidateQueries({ queryKey: ["nextPoNumber"] }),
      queryClient.invalidateQueries({ queryKey: ["itemList"] }),
    ]);
    if (shouldShowLoading) setIsLoading(false);
  };

  useEffect(() => {
    fetchCompanySettings();
  }, []);

  const filteredApprovedItems = useMemo(() => {
    let items = approvedItems;
    if (!isShopAdmin) {
      if (!assignedShops || assignedShops.length === 0) return [];
      items = items.filter((item) =>
        assignedShops.some((as) => shopMatches(as, item.shop_name)),
      );
    }
    if (selectedShop && selectedShop !== "All") {
      return items.filter((item) => shopMatches(item.shop_name, selectedShop));
    }
    return items;
  }, [approvedItems, selectedShop, assignedShops, isShopAdmin]);

  const filteredHeldPOs = useMemo(() => {
    return heldPOs.filter((batch) => {
      const batchShop =
        batch.shopName ||
        batch.shop_name ||
        (batch.items && batch.items[0]?.shopName) ||
        (batch.items && batch.items[0]?.shop_name) ||
        "";
      if (!isShopAdmin) {
        if (!assignedShops || assignedShops.length === 0) return false;
        return assignedShops.some(
          (as) =>
            batchShop &&
            (as.toLowerCase() === batchShop.toLowerCase() ||
              batchShop.toLowerCase().includes(as.toLowerCase()) ||
              as.toLowerCase().includes(batchShop.toLowerCase())),
        );
      }
      if (selectedShop && selectedShop !== "All") {
        return (
          batchShop &&
          (batchShop.toLowerCase() === selectedShop.toLowerCase() ||
            batchShop.toLowerCase().includes(selectedShop.toLowerCase()) ||
            selectedShop.toLowerCase().includes(batchShop.toLowerCase()))
        );
      }
      return true;
    });
  }, [heldPOs, selectedShop, assignedShops, isShopAdmin]);

  const dbParties = useMemo(() => {
    if (poMode === "manual") {
      return vendorsList.map((v) => {
        const label = v.company_name
          ? `${v.party_name} (${v.company_name})`
          : v.party_name;
        return {
          key: label,
          partyName: v.party_name,
          companyName: v.company_name || "",
          companyScope: v.company_name || null,
          label,
        };
      });
    }

    // Group approved items by party_name and company_scope combination
    const partyCompanyMap = new Map();
    filteredApprovedItems.forEach((item) => {
      let party = (item.party_name || "").trim();
      let scope = (
        item.company_scope ||
        ""
      ).trim();
      const parsedParty = parsePartyAndCompany(party);
      if (parsedParty.company) {
        party = parsedParty.party;
        if (!scope) scope = parsedParty.company;
      }
      if (!party) return;
      const origComp = (item.company_name || "").trim();
      const key = scope ? `${party} (${scope})` : party;
      if (!partyCompanyMap.has(key)) {
        partyCompanyMap.set(key, {
          key,
          partyName: party,
          companyName: scope || "",
          companyScope: scope || null,
          originalCompanyName: origComp || null,
          label: scope ? `${party} (${scope})` : party,
        });
      }
    });

    return Array.from(partyCompanyMap.values());
  }, [filteredApprovedItems, vendorsList, poMode]);

  // Extract string identifiers for validating activeParty across both standard and manual modes
  const dbPartyOptions = useMemo(() => {
    const validKeys = new Set();
    dbParties.forEach((p) => {
      if (typeof p === "string") {
        validKeys.add(p);
      } else if (p && typeof p === "object") {
        if (p.key) validKeys.add(p.key);
        if (p.partyName) validKeys.add(p.partyName);
        if (p.label) validKeys.add(p.label);
      }
    });
    return Array.from(validKeys);
  }, [dbParties]);

  // If activeParty is no longer valid for the selected shop/mode filter, clear it
  useEffect(() => {
    if (isLoading || isPageDataLoading) return;
    if (dbParties.length === 0) {
      if (activeParty && poMode !== "manual") {
        setActiveParty("");
      }
      return;
    }
    if (activeParty && !dbPartyOptions.includes(activeParty)) {
      setActiveParty("");
    }
  }, [
    selectedShop,
    dbPartyOptions,
    activeParty,
    isLoading,
    isPageDataLoading,
    dbParties.length,
    poMode,
  ]);

  const handleAddExcludedItems = (newItems) => {
    if (!newItems || newItems.length === 0) return;

    // Unblock any items that were previously marked as removed or held
    setRemovedItemIds((prev) => {
      const next = new Set(prev);
      newItems.forEach((i) => next.delete(i.id));
      return next;
    });
    setHeldItemIds((prev) => {
      const next = new Set(prev);
      newItems.forEach((i) => next.delete(i.id));
      return next;
    });

    setAddedExcludedItems((prev) => {
      const existingIds = new Set(prev.map((i) => i.id));
      const toAdd = newItems.filter((i) => !existingIds.has(i.id));
      return [...prev, ...toAdd];
    });
    addToast(
      `Added ${newItems.length} item(s) to Purchase Order.`,
      "info",
    );
  };

  const [shopStockMap, setShopStockMap] = useState({});

  const effectiveShopName = useMemo(() => {
    if (selectedShop && selectedShop !== "All") return selectedShop;
    if (filteredApprovedItems.length > 0) {
      return (
        filteredApprovedItems[0]?.shopName ||
        filteredApprovedItems[0]?.shop_name ||
        ""
      );
    }
    return "";
  }, [selectedShop, filteredApprovedItems]);

  useEffect(() => {
    let isCancelled = false;

    const fetchShopStockAndSales = async () => {
      if (!effectiveShopName) return;

      const cleanShop = effectiveShopName.trim();
      const stockMap = {};

      try {
        let query = supabase
          .from("stock_balance")
          .select("store_name, snapshot_date, item_description, closing_qty, qty_out")
          .order("snapshot_date", { ascending: false })
          .limit(2500);

        if (cleanShop && cleanShop.toLowerCase() !== "all") {
          query = query.ilike("store_name", `%${cleanShop}%`);
        }

        const { data: stockRows, error: stockErr } = await query;
        if (!stockErr && stockRows && stockRows.length > 0) {
          const itemDateGroups = {};
          const allDates = new Set();

          stockRows.forEach((r) => {
            const desc = (r.item_description || "").trim().toLowerCase();
            if (!desc) return;
            allDates.add(r.snapshot_date);

            if (!itemDateGroups[desc]) {
              itemDateGroups[desc] = {
                latestClosingQty: null,
                latestDate: null,
                totalQtyOut: 0,
              };
            }

            const grp = itemDateGroups[desc];
            if (!grp.latestDate || r.snapshot_date > grp.latestDate) {
              grp.latestDate = r.snapshot_date;
              grp.latestClosingQty =
                r.closing_qty != null && r.closing_qty !== ""
                  ? parseFloat(r.closing_qty)
                  : null;
            }
            if (r.qty_out != null && r.qty_out !== "") {
              grp.totalQtyOut += parseFloat(r.qty_out) || 0;
            }
          });

          const totalDays = Math.min(Math.max(1, allDates.size), 7);
          Object.keys(itemDateGroups).forEach((descKey) => {
            const grp = itemDateGroups[descKey];
            const avgSale =
              totalDays > 0 ? (grp.totalQtyOut / totalDays).toFixed(1) : "0";
            stockMap[descKey] = {
              closingQty: grp.latestClosingQty,
              perDaySale: parseFloat(avgSale) || 0,
            };
          });
        }
      } catch (e) {
        console.warn("Could not query stock_balance:", e);
      }

      // Query fallback from purchase_approved_indent_items
      try {
        const { data: indentFallback } = await supabase
          .from("purchase_approved_indent_items")
          .select("item_name, closing_qty, per_day_sale_last_month")
          .order("id", { ascending: false })
          .limit(500);

        if (indentFallback) {
          indentFallback.forEach((r) => {
            const k = (r.item_name || "").trim().toLowerCase();
            if (k && !stockMap[k]) {
              stockMap[k] = {
                closingQty:
                  r.closing_qty != null && r.closing_qty !== ""
                    ? parseFloat(r.closing_qty)
                    : null,
                perDaySale:
                  r.per_day_sale_last_month != null &&
                  r.per_day_sale_last_month !== ""
                    ? parseFloat(r.per_day_sale_last_month)
                    : null,
              };
            }
          });
        }
      } catch (e) {
        console.warn("Fallback stock query notice:", e);
      }

      if (!isCancelled) {
        setShopStockMap(stockMap);
      }
    };

    fetchShopStockAndSales();
    return () => {
      isCancelled = true;
    };
  }, [effectiveShopName]);

  const itemsForActiveParty = useMemo(() => {
    let list = [];
    if (poMode === "manual") {
      list = [...manualItems];
    } else {
      const rawItems = transformActivePartyItems(
        filteredApprovedItems,
        activeParty,
      );
      const combined = [...rawItems, ...addedExcludedItems];
      list = combined.filter(
        (item) => !removedItemIds.has(item.id) && !heldItemIds.has(item.id),
      );
    }

    list = list.map((item) => {
      const nameKey = (item.itemName || item.item_name || "").trim().toLowerCase();
      const stockInfo = shopStockMap[nameKey];

      const closingQty =
        item.closingQty != null && item.closingQty !== "" && item.closingQty !== "—"
          ? item.closingQty
          : (stockInfo?.closingQty != null ? stockInfo.closingQty : item.closingQty);

      const perDaySale =
        item.perDaySale != null && item.perDaySale !== "" && item.perDaySale !== "—"
          ? item.perDaySale
          : (stockInfo?.perDaySale != null ? stockInfo.perDaySale : item.perDaySale);

      return normalizePoItem({
        ...item,
        closingQty,
        perDaySale,
        ...(itemOverrides[item.id] || {}),
      });
    });

    // Sort items by name (ascending) first, then by ML quantity (ascending)
    return list.sort((a, b) => {
      const nameA = (a.itemName || "").trim();
      const nameB = (b.itemName || "").trim();
      const nameComp = nameA.localeCompare(nameB);
      if (nameComp !== 0) return nameComp;

      const mlA = parseFloat(a.mls !== undefined ? a.mls : a.ml_s) || 0;
      const mlB = parseFloat(b.mls !== undefined ? b.mls : b.ml_s) || 0;
      return mlA - mlB;
    });
  }, [
    filteredApprovedItems,
    activeParty,
    removedItemIds,
    heldItemIds,
    poMode,
    manualItems,
    addedExcludedItems,
    itemOverrides,
    shopStockMap,
  ]);

  const alreadyAddedIds = useMemo(() => {
    return itemsForActiveParty.map((i) => i.id);
  }, [itemsForActiveParty]);

  // Dynamically resolve PO number (sub-increments like 2026/PO-1566-1 if items belong to a split indent)
  useEffect(() => {
    let isCancelled = false;
    const updateEffectivePo = async () => {
      if (itemsForActiveParty.length > 0 && poMode !== "manual") {
        const resolved = await resolvePoNumberForItems(
          itemsForActiveParty,
          nextPoNumber,
        );
        if (!isCancelled) setEffectivePoNumber(resolved);
      } else {
        if (!isCancelled) setEffectivePoNumber(nextPoNumber);
      }
    };
    updateEffectivePo();
    return () => {
      isCancelled = true;
    };
  }, [itemsForActiveParty, nextPoNumber, poMode]);

  const handleUpdatePoItem = (itemId, field, value) => {
    const currentItem = itemsForActiveParty.find((item) => item.id === itemId);
    if (!currentItem) return;

    const nextValue = value === "" ? "" : value;
    let nextItem = {
      ...currentItem,
      ...(itemOverrides[itemId] || {}),
      [field]: nextValue,
    };

    const bcs = parseFloat(nextItem.bcs ?? nextItem.bc_s) || 0;

    if (field === "poBox" || field === "orderBox") {
      const parsedBox = value === "" ? "" : parseFloat(value) || 0;
      nextItem.poBox = parsedBox;
      if (bcs) {
        nextItem.poQty =
          value === "" ? "" : Math.round((parseFloat(value) || 0) * bcs);
      }
    }

    if (field === "poQty" || field === "orderQty") {
      const parsedQty = value === "" ? "" : parseFloat(value) || 0;
      nextItem.poQty = parsedQty;
      if (bcs) {
        nextItem.poBox =
          value === "" ? "" : parseFloat((parsedQty / bcs).toFixed(4));
      }
    }

    const normalizedItem = normalizePoItem(nextItem);

    setItemOverrides((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        closingQty: normalizedItem.closingQty,
        poBox: normalizedItem.poBox,
        poQty: normalizedItem.poQty,
        qtyType: normalizedItem.qtyType,
        displayQty: normalizedItem.displayQty,
      },
    }));
  };

  const handleRemoveItem = async (itemId) => {
    if (poMode === "manual") {
      setManualItems((prev) => prev.filter((item) => item.id !== itemId));
      addToast("Item removed from manual list.", "info");
      return;
    }
    const item = itemsForActiveParty.find((i) => i.id === itemId);
    const itemName = item ? item.itemName : "this item";
    const ok = await showConfirm({
      title: "Remove Item",
      message: `Are you sure you want to remove "${itemName}" from the Purchase Order?`,
      confirmText: "Remove",
      type: "danger"
    });
    if (ok) {
      setRemovedItemIds((prev) => {
        const next = new Set(prev);
        next.add(itemId);
        return next;
      });
      addToast(`Removed "${itemName}" from current PO view.`, "info");
    }
  };

  // Hold a single item from active PO into dedicated purchase_hold table
  const handleHoldItem = async (itemId) => {
    const itemToHold = itemsForActiveParty.find((i) => i.id === itemId);
    if (!itemToHold) return;

    const { party: parsedParty, company: parsedComp } = parsePartyAndCompany(activeParty);
    const cleanParty = activeVendorInfo.vendorName || parsedParty;
    const cleanComp =
      activeVendorInfo.companyScope ||
      activeVendorInfo.filteredCompany ||
      parsedComp ||
      itemToHold.company_scope ||
      null;

    const empCode =
      currentUser?.employee_id ||
      currentUser?.emp_code ||
      currentUser?.name ||
      "User";

    try {
      await holdItemsToHoldTable({
        items: [itemToHold],
        partyKey: activeParty,
        partyName: cleanParty,
        companyScope: cleanComp,
        companyName: cleanComp,
        shopName:
          selectedShop !== "All" ? selectedShop : itemToHold.shopName || "",
        holdType: "single_item",
        empCode,
      });

      addToast(`Placed "${itemToHold.itemName}" on hold.`, "info");
      await loadPageData(false);
    } catch (err) {
      console.error("Error holding item:", err);
      addToast("Failed to place item on hold: " + err.message, "error");
    }
  };

  // Hold complete Purchase Order for active vendor into dedicated purchase_hold table
  const handleHoldCompletePO = async () => {
    if (!activeParty || itemsForActiveParty.length === 0) {
      addToast("No items available to hold for this vendor.", "warning");
      return;
    }

    const { party: parsedParty, company: parsedComp } = parsePartyAndCompany(activeParty);
    const cleanParty = activeVendorInfo.vendorName || parsedParty;
    const cleanComp =
      activeVendorInfo.companyScope ||
      activeVendorInfo.filteredCompany ||
      parsedComp ||
      null;

    const empCode =
      currentUser?.employee_id ||
      currentUser?.emp_code ||
      currentUser?.name ||
      "User";

    try {
      await holdItemsToHoldTable({
        items: itemsForActiveParty,
        partyKey: activeParty,
        partyName: cleanParty,
        companyScope: cleanComp,
        companyName: cleanComp,
        shopName:
          selectedShop !== "All"
            ? selectedShop
            : itemsForActiveParty[0]?.shopName || "",
        holdType: "complete_po",
        empCode,
      });

      addToast(
        `Complete Purchase Order for "${activeParty}" placed on hold.`,
        "success",
      );
      await loadPageData(false);
    } catch (err) {
      console.error("Error holding complete PO:", err);
      addToast("Failed to place PO on hold: " + err.message, "error");
    }
  };

  // ── Held item selection helpers ──
  const toggleHeldItem = (batchId, itemId) => {
    setSelectedHeldItems((prev) => {
      const batchSet = new Set(prev[batchId] || []);
      if (batchSet.has(itemId)) batchSet.delete(itemId);
      else batchSet.add(itemId);
      return { ...prev, [batchId]: batchSet };
    });
  };

  const toggleAllHeldItems = (batchId, allItemIds) => {
    setSelectedHeldItems((prev) => {
      const batchSet = prev[batchId] || new Set();
      const allSelected = allItemIds.every((id) => batchSet.has(id));
      return { ...prev, [batchId]: allSelected ? new Set() : new Set(allItemIds) };
    });
  };

  const clearHeldSelection = (batchId) => {
    setSelectedHeldItems((prev) => {
      const next = { ...prev };
      if (batchId) delete next[batchId]; else return {};
      return next;
    });
  };

  // Restore held batch from dedicated purchase_hold table under a new unique Indent ID
  const handleRestoreHeldBatch = async (batchId) => {
    const targetBatch = heldPOs.find((b) => b.batchId === batchId);
    if (!targetBatch) return;

    const empCode =
      currentUser?.employee_id ||
      currentUser?.emp_code ||
      currentUser?.name ||
      "User";

    try {
      const res = await restoreHeldFromHoldTable({
        batchId,
        itemIds: targetBatch.itemIds || targetBatch.items?.map((i) => i.id),
        empCode,
      });

      if (res && res.newUniqueIndentId) {
        const displayId = (res.newUniqueIndentId || "").split("::")[0].trim();
        addToast(
          `Restored held items under Unique Indent "${displayId}". Ready for PO generation.`,
          "success",
        );
        if (res.partyKey) {
          setActiveParty(res.partyKey);
        }
      } else {
        addToast(
          `Restored held items for "${targetBatch.partyName || "PO"}" back to Purchase Order.`,
          "success",
        );
      }
      clearHeldSelection(batchId);
      setPoMode("standard");
      await loadPageData(false);
    } catch (err) {
      console.error("Error restoring held batch:", err);
      addToast("Failed to restore held batch: " + err.message, "error");
    }
  };

  // Restore selected (checked) items from a batch
  const handleRestoreSelectedItems = async (batchId) => {
    const selected = selectedHeldItems[batchId];
    if (!selected || selected.size === 0) {
      addToast("No items selected to restore.", "info");
      return;
    }
    const itemIds = Array.from(selected);
    const empCode =
      currentUser?.employee_id ||
      currentUser?.emp_code ||
      currentUser?.name ||
      "User";

    try {
      const res = await restoreHeldFromHoldTable({ itemIds, empCode });
      if (res && res.newUniqueIndentId) {
        const displayId = (res.newUniqueIndentId || "").split("::")[0].trim();
        addToast(
          `Restored ${itemIds.length} selected item(s) under Indent "${displayId}".`,
          "success",
        );
        if (res.partyKey) setActiveParty(res.partyKey);
      } else {
        addToast(`Restored ${itemIds.length} selected item(s) back to Purchase Order.`, "success");
      }
      clearHeldSelection(batchId);
      setPoMode("standard");
      await loadPageData(false);
    } catch (err) {
      console.error("Error restoring selected items:", err);
      addToast("Failed to restore selected items: " + err.message, "error");
    }
  };

  // Restore a single held item from dedicated purchase_hold table
  const handleRestoreHeldItem = async (batchId, itemId) => {
    const empCode =
      currentUser?.employee_id ||
      currentUser?.emp_code ||
      currentUser?.name ||
      "User";

    try {
      const res = await restoreHeldFromHoldTable({
        holdItemId: itemId,
        empCode,
      });

      if (res && res.partyKey) {
        setActiveParty(res.partyKey);
      }
      clearHeldSelection(batchId);
      setPoMode("standard");
      addToast("Restored held item back to active Purchase Order.", "success");
      await loadPageData(false);
    } catch (err) {
      console.error("Error restoring held item:", err);
      addToast("Failed to restore held item: " + err.message, "error");
    }
  };

  // Delete held batch from purchase_hold
  const handleDeleteHeldBatch = async (batchId) => {
    const targetBatch = heldPOs.find((b) => b.batchId === batchId);
    const ok = await showConfirm({
      title: "Delete Held PO",
      message: `Are you sure you want to delete this held PO for "${targetBatch?.partyName || "this vendor"}"?`,
      confirmText: "Delete",
      type: "danger"
    });
    if (!ok) return;

    try {
      await deleteHeldFromHoldTable(
        batchId,
        null,
        targetBatch?.itemIds || targetBatch?.items?.map((i) => i.id),
      );
      addToast("Held item/PO deleted.", "info");
      await loadPageData(false);
    } catch (err) {
      console.error("Error deleting held batch:", err);
      addToast("Failed to delete held batch: " + err.message, "error");
    }
  };

  const handleItemSelection = (item) => {
    setSelectedItem(item && !item.isCustom ? item : null);
    setNewItemName(item ? item.item_name : "");

    if (item && !item.isCustom) {
      const bcs = item["bc_s"];
      if (bcs) {
        if (newItemBox && !newItemQty) {
          const boxVal = parseFloat(newItemBox) || 0;
          setNewItemQty(Math.round(boxVal * bcs).toString());
        } else if (newItemQty && !newItemBox) {
          const bottleVal = parseInt(newItemQty, 10) || 0;
          setNewItemBox(parseFloat((bottleVal / bcs).toFixed(4)).toString());
        }
      }
    }
  };

  const handleBoxQtyChange = (val) => {
    setNewItemBox(val);
    if (selectedItem) {
      const bcs = selectedItem["bc_s"];
      if (bcs && val !== "") {
        const boxVal = parseFloat(val) || 0;
        setNewItemQty(Math.round(boxVal * bcs).toString());
      } else if (val === "") {
        setNewItemQty("");
      }
    }
  };

  const handleBottleQtyChange = (val) => {
    setNewItemQty(val);
    if (selectedItem) {
      const bcs = selectedItem["bc_s"];
      if (bcs && val !== "") {
        const bottleVal = parseInt(val, 10) || 0;
        setNewItemBox(parseFloat((bottleVal / bcs).toFixed(4)).toString());
      } else if (val === "") {
        setNewItemBox("");
      }
    }
  };

  const handleManualAddItem = () => {
    const trimmedName = newItemName.trim();
    if (!trimmedName) {
      addToast("Please enter or select an Item Name.", "error");
      return;
    }

    const boxQty = parseFloat(newItemBox) || 0;
    const bottleQty = parseInt(newItemQty, 10) || 0;

    if (boxQty <= 0 && bottleQty <= 0) {
      addToast(
        "Please enter a valid Box Quantity or Bottle Quantity (> 0).",
        "error",
      );
      return;
    }

    if (boxQty < 0 || bottleQty < 0) {
      addToast("Quantities cannot be negative.", "error");
      return;
    }

    const roundedBox = roundPoBox(boxQty);
    const qtyType = roundedBox > 0 && roundedBox % 1 === 0 ? "Box" : "Bottles";
    const displayQty =
      qtyType === "Box"
        ? roundedBox.toString()
        : Math.ceil(bottleQty).toString();

    const nameKey = trimmedName.toLowerCase();
    const stockInfo = shopStockMap[nameKey];

    const newItemObj = {
      id: `manual-${Date.now()}-${Math.random()}`,
      itemName: trimmedName,
      brandName: trimmedName,
      bc_s: selectedItem ? selectedItem["bc_s"] : null,
      ml_s: selectedItem ? selectedItem["ml_s"] : null,
      orderBox: roundedBox,
      orderQty: bottleQty,
      poBox: roundedBox,
      poQty: bottleQty,
      qtyType,
      displayQty,
      shopName: selectedShop,
      closingQty: stockInfo?.closingQty != null ? stockInfo.closingQty : null,
      perDaySale: stockInfo?.perDaySale != null ? stockInfo.perDaySale : null,
    };

    setManualItems((prev) => [...prev, newItemObj]);
    setNewItemName("");
    setNewItemBox("");
    setNewItemQty("");
    setSelectedItem(null);
    addToast(`Added item "${trimmedName}" to manual PO.`, "success");
  };

  const handleDeleteVendor = async (vendorOption) => {
    let targetParty = "";
    let targetCompany = "";

    if (typeof vendorOption === "object" && vendorOption !== null) {
      targetParty = (
        vendorOption.partyName ||
        vendorOption.vendorName ||
        vendorOption.label ||
        ""
      ).trim();
      targetCompany = (
        vendorOption.companyScope ||
        vendorOption.companyName ||
        ""
      ).trim();
      if (!targetParty && vendorOption.key) {
        const parsedKey = parsePartyAndCompany(vendorOption.key);
        targetParty = parsedKey.party;
        if (!targetCompany && parsedKey.company) targetCompany = parsedKey.company;
      }
    } else if (typeof vendorOption === "string") {
      const parsed = parsePartyAndCompany(vendorOption);
      targetParty = parsed.party;
      if (!targetCompany && parsed.company) targetCompany = parsed.company;
    }

    if (targetParty.includes("(") && targetParty.endsWith(")")) {
      const match = targetParty.match(/^(.*?)\s*\((.*?)\)$/);
      if (match) {
        targetParty = match[1].trim();
        if (!targetCompany) targetCompany = match[2].trim();
      }
    }

    if (!targetParty) {
      addToast("Invalid vendor option selected for deletion.", "warning");
      return;
    }

    const isCompanyScoped = Boolean(targetCompany);
    const targetPartyLower = targetParty.toLowerCase();
    const targetCompanyLower = targetCompany.toLowerCase();

    // Match items belonging to this party and company scope
    const itemsToExclude = filteredApprovedItems.filter((item) => {
      const pMatch =
        (item.party_name || "").trim().toLowerCase() === targetPartyLower;
      if (!pMatch) return false;

      const itemScope = (item.company_scope || "")
        .trim()
        .toLowerCase();

      if (isCompanyScoped) {
        const itemCompName = (item.company_name || "").trim().toLowerCase();
        return (
          itemScope === targetCompanyLower ||
          itemCompName === targetCompanyLower
        );
      }

      // If no company scope was specified, match items that have no specific company scope
      return !itemScope;
    });

    const displayLabel = targetCompany
      ? `${targetParty} (${targetCompany})`
      : targetParty;

    if (itemsToExclude.length === 0) {
      addToast(`No items found to exclude for "${displayLabel}".`, "warning");
      return;
    }

    const shopLabel =
      selectedShop && selectedShop !== "All"
        ? `under shop "${selectedShop}"`
        : "across all shops";
    const confirmMsg = `Are you sure you want to delete "${displayLabel}" from available PO selection?\n\nThis will exclude ${itemsToExclude.length} approved item(s) belonging to "${displayLabel}" ${shopLabel}.`;
    const ok = await showConfirm({
      title: "Exclude Vendor Items",
      message: confirmMsg,
      confirmText: "Exclude",
      type: "danger"
    });
    if (!ok) return;

    try {
      const idsToExclude = itemsToExclude.map((item) => item.id);
      await excludeIndentItems(idsToExclude, "vendor_removed_from_po");

      // Sync with purchase_dashboard so audit metrics stay accurate
      const itemNames = itemsToExclude
        .map((i) => (i.item_name || i.itemName || "").trim())
        .filter(Boolean);
      const uniqueShops = [
        ...new Set(itemsToExclude.map((i) => i.shop_name).filter(Boolean)),
      ];

      if (itemNames.length > 0) {
        try {
          let q = supabase
            .from("purchase_dashboard")
            .update({
              is_deleted: true,
              deletion_stage: "po",
              deletion_reason: "vendor_removed_from_po",
              updated_at: new Date().toISOString(),
            })
            .in("item_name", itemNames)
            .eq("party_name", targetParty)
            .is("po_id", null);

          if (targetCompany) {
            q = q.eq("company_name", targetCompany);
          }
          if (uniqueShops.length > 0) {
            q = q.in("shop_name", uniqueShops);
          }
          await q;
        } catch (dashErr) {
          console.warn(
            "Failed to update dashboard audit for excluded vendor items:",
            dashErr,
          );
        }
      }

      addToast(`"${displayLabel}" removed from PO selection.`, "success");

      // Check if current activeParty matches this specific (party, company) pair
      const { party: currentParty, company: currentComp } = parsePartyAndCompany(activeParty);
      const isCurrentOptionDeleted =
        currentParty.toLowerCase() === targetPartyLower &&
        (isCompanyScoped
          ? currentComp.toLowerCase() === targetCompanyLower
          : !currentComp);

      if (isCurrentOptionDeleted) {
        setActiveParty("");
      }

      await loadPageData(false);
    } catch (err) {
      console.error("Error deleting vendor option:", err);
      addToast("Failed to delete vendor option: " + err.message, "error");
    }
  };

  // Reactively auto-select company based on active shop or selected vendor's items
  useEffect(() => {
    let targetShopName = "";
    if (selectedShop && selectedShop !== "All") {
      targetShopName = selectedShop;
    } else if (itemsForActiveParty.length > 0) {
      targetShopName =
        itemsForActiveParty[0]?.shopName ||
        itemsForActiveParty[0]?.shop_name ||
        "";
    } else if (filteredApprovedItems.length > 0) {
      targetShopName =
        filteredApprovedItems[0]?.shopName ||
        filteredApprovedItems[0]?.shop_name ||
        "";
    }

    const cleanShop = (targetShopName || "").trim().toLowerCase();

    if (!cleanShop || cleanShop === "all") {
      setSelectedCompanyId("none");
      return;
    }

    // Search for a company whose name matches the shop name (case-insensitive fuzzy match)
    const matched = companies.find((c) => {
      const companyName = (c.name || "").toLowerCase();
      return companyName.includes(cleanShop) || cleanShop.includes(companyName);
    });

    if (matched) {
      setSelectedCompanyId(matched.id);
    } else {
      setSelectedCompanyId("none");
    }
  }, [
    activeParty,
    itemsForActiveParty,
    filteredApprovedItems,
    companies,
    poMode,
    selectedShop,
  ]);

  const activeShopRecord = useMemo(() => {
    let targetShop = "";
    if (selectedShop && selectedShop !== "All") {
      targetShop = selectedShop;
    } else if (itemsForActiveParty.length > 0) {
      targetShop =
        itemsForActiveParty[0]?.shopName ||
        itemsForActiveParty[0]?.shop_name ||
        "";
    } else if (filteredApprovedItems.length > 0) {
      targetShop =
        filteredApprovedItems[0]?.shopName ||
        filteredApprovedItems[0]?.shop_name ||
        "";
    }
    if (!targetShop) return null;
    return (
      getShopRecord(targetShop) || {
        shop_name: targetShop,
        full_name: targetShop,
      }
    );
  }, [selectedShop, itemsForActiveParty, filteredApprovedItems, getShopRecord]);

  const activeCompany = useMemo(() => {
    let baseCompany = null;
    if (selectedCompanyId !== "none" && selectedCompanyId) {
      baseCompany = companies.find((c) => c.id === selectedCompanyId) || null;
    }

    if (activeShopRecord) {
      const resolvedName =
        baseCompany?.name ||
        activeShopRecord.full_name ||
        activeShopRecord.shop_name;
      return {
        ...(baseCompany || {}),
        name: resolvedName,
        address: baseCompany?.address || activeShopRecord.address || "",
        gstin: baseCompany?.gstin || activeShopRecord.gstin || "",
        contact: baseCompany?.contact || activeShopRecord.contact || "",
        email: baseCompany?.email || activeShopRecord.email || "",
      };
    }
    return baseCompany;
  }, [selectedCompanyId, companies, activeShopRecord]);

  const activeVendorInfo = useMemo(() => {
    if (!activeParty)
      return { vendorName: "", companyScope: null, filteredCompany: null };
    const { party, company } = parsePartyAndCompany(activeParty);
    if (company) {
      return {
        vendorName: party,
        companyScope: company,
        filteredCompany: company,
      };
    }
    const found = (dbParties || []).find((p) =>
      typeof p === "object"
        ? p.key === activeParty ||
          p.partyName === activeParty ||
          p.label === activeParty
        : p === activeParty,
    );
    if (found && typeof found === "object") {
      const scope = found.companyScope || null;
      return {
        vendorName: found.partyName || activeParty,
        companyScope: scope,
        filteredCompany: scope,
      };
    }
    return {
      vendorName: party || activeParty.trim(),
      companyScope: null,
      filteredCompany: null,
    };
  }, [activeParty, dbParties]);

  const matchedVendorRecord = useMemo(() => {
    const {
      vendorName: cleanVendorName,
      companyScope: activeScope,
      filteredCompany: activeFilteredCompany,
    } = activeVendorInfo;
    const effectiveScope = activeScope || activeFilteredCompany;
    if (!cleanVendorName || !vendorsList.length) return null;
    const searchName = cleanVendorName.toLowerCase();

    if (effectiveScope) {
      const searchComp = effectiveScope.toLowerCase();
      const scopedMatch = vendorsList.find(
        (v) =>
          (v.party_name || "").trim().toLowerCase() === searchName &&
          (v.company_name || "").trim().toLowerCase() === searchComp,
      );
      if (scopedMatch) return scopedMatch;
      // Fallback: match by party_name if no company-specific record exists in purchase_vendors
      return vendorsList.find(
        (v) => (v.party_name || "").trim().toLowerCase() === searchName,
      );
    } else {
      return (
        vendorsList.find(
          (v) =>
            (v.party_name || "").trim().toLowerCase() === searchName &&
            (!v.company_name || v.company_name.trim() === ""),
        ) ||
        vendorsList.find(
          (v) => (v.party_name || "").trim().toLowerCase() === searchName,
        )
      );
    }
  }, [activeVendorInfo, vendorsList]);

  const availableVendorDistricts = useMemo(() => {
    if (!matchedVendorRecord) return [];
    if (!Array.isArray(matchedVendorRecord.district_contacts)) return [];
    const dists = matchedVendorRecord.district_contacts
      .map((dc) => dc && (dc.district || "").trim())
      .filter(Boolean);
    const uniqueMap = new Map();
    dists.forEach((d) => {
      const key = d.toLowerCase();
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, d);
      }
    });
    return Array.from(uniqueMap.values());
  }, [matchedVendorRecord]);

  const availableVendorAreas = useMemo(() => {
    if (!matchedVendorRecord || !selectedVendorDistrict) return [];
    if (!Array.isArray(matchedVendorRecord.district_contacts)) return [];
    const matchingContacts = matchedVendorRecord.district_contacts.filter(
      (dc) =>
        (dc.district || "").trim().toLowerCase() ===
        selectedVendorDistrict.trim().toLowerCase(),
    );
    const areas = matchingContacts
      .map((dc) => dc && (dc.area || "").trim())
      .filter(Boolean);
    const uniqueMap = new Map();
    areas.forEach((a) => {
      const key = a.toLowerCase();
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, a);
      }
    });
    return Array.from(uniqueMap.values());
  }, [matchedVendorRecord, selectedVendorDistrict]);

  // Auto-select district based on active company's district or active shop record if available
  useEffect(() => {
    if (!selectedVendorDistrict && availableVendorDistricts.length > 0) {
      const targetDistrict =
        activeCompany?.district || activeShopRecord?.district;
      if (targetDistrict) {
        const found = availableVendorDistricts.find(
          (d) => d.toLowerCase() === targetDistrict.toLowerCase(),
        );
        if (found) {
          setSelectedVendorDistrict(found);
          return;
        }
      }
      if (availableVendorDistricts.length === 1) {
        setSelectedVendorDistrict(availableVendorDistricts[0]);
      }
    }
  }, [
    availableVendorDistricts,
    activeCompany,
    activeShopRecord,
    selectedVendorDistrict,
  ]);

  // Auto-select area based on active shop / company or if there's only 1 area
  useEffect(() => {
    if (selectedVendorDistrict && availableVendorAreas.length > 0) {
      if (
        !selectedVendorArea ||
        !availableVendorAreas.some(
          (a) => a.toLowerCase() === selectedVendorArea.toLowerCase(),
        )
      ) {
        const currentShopName =
          (selectedShop !== "All" ? selectedShop : "") ||
          activeCompany?.name ||
          "";
        const foundArea = availableVendorAreas.find(
          (a) =>
            currentShopName &&
            (a.toLowerCase() === currentShopName.toLowerCase() ||
              currentShopName.toLowerCase().includes(a.toLowerCase()) ||
              a.toLowerCase().includes(currentShopName.toLowerCase())),
        );
        if (foundArea) {
          setSelectedVendorArea(foundArea);
        } else if (availableVendorAreas.length === 1) {
          setSelectedVendorArea(availableVendorAreas[0]);
        }
      }
    } else {
      if (selectedVendorArea) {
        setSelectedVendorArea("");
      }
    }
  }, [
    selectedVendorDistrict,
    availableVendorAreas,
    selectedVendorArea,
    selectedShop,
    activeCompany,
  ]);

  const activeVendorDetails = useMemo(() => {
    const vendor = matchedVendorRecord;
    if (!vendor) return null;

    let contactName =
      vendor.contact_name ||
      vendor.contact_person ||
      vendor.person_name ||
      vendor.person ||
      "";
    let contactPhone =
      vendor.contact_number ||
      vendor.contact ||
      vendor.phone ||
      vendor.mobile ||
      "";
    let contactEmail = vendor.email || vendor.vendor_email || "";

    const hasDistrictContacts =
      Array.isArray(vendor.district_contacts) &&
      vendor.district_contacts.length > 0;

    if (hasDistrictContacts) {
      if (selectedVendorDistrict) {
        let match = null;
        if (selectedVendorArea) {
          match = (vendor.district_contacts || []).find(
            (dc) =>
              (dc.district || "").trim().toLowerCase() ===
                selectedVendorDistrict.trim().toLowerCase() &&
              (dc.area || "").trim().toLowerCase() ===
                selectedVendorArea.trim().toLowerCase(),
          );
        }
        if (!match) {
          match = (vendor.district_contacts || []).find(
            (dc) =>
              (dc.district || "").trim().toLowerCase() ===
              selectedVendorDistrict.trim().toLowerCase(),
          );
        }

        if (match) {
          contactName = match.name || contactName;
          contactPhone = match.phone || contactPhone;
          contactEmail = match.email || contactEmail;
        }
      } else {
        // District required but not selected yet: leave blank
        contactName = "";
        contactPhone = "";
        contactEmail = "";
      }
    }

    return {
      ...vendor,
      address:
        vendor.address || vendor.vendor_address || vendor.party_address || "",
      gstin: vendor.gstin || vendor.gst_number || vendor.gst || "",
      contact_name: contactName,
      contact: contactPhone,
      contact_number: contactPhone,
      email: contactEmail,
      selected_district: selectedVendorDistrict,
      selected_area: selectedVendorArea,
    };
  }, [matchedVendorRecord, selectedVendorDistrict, selectedVendorArea]);

  const isMissingVendorLedger = useMemo(() => {
    if (!activeParty) return false;
    const { vendorName, filteredCompany } = activeVendorInfo;
    if (!vendorName) return false;
    if (!vendorsList.length) return false;
    if (filteredCompany) {
      return !vendorsList.some(
        (v) =>
          (v.party_name || "").trim().toLowerCase() ===
            vendorName.toLowerCase() &&
          (v.company_name || "").trim().toLowerCase() ===
            filteredCompany.toLowerCase(),
      );
    } else {
      return !vendorsList.some(
        (v) =>
          (v.party_name || "").trim().toLowerCase() ===
            vendorName.toLowerCase() &&
          (!v.company_name || v.company_name.trim() === ""),
      );
    }
  }, [activeParty, activeVendorInfo, vendorsList]);

  const handleDownloadPDF = async () => {
    if (isSubmittingRef.current || isUploading) return;

    if (!isModifyAllowed) {
      addToast(
        "View-Only Mode: You have read-only access to Purchase Orders. Generating or submitting PO is restricted.",
        "error",
      );
      return;
    }

    if (poMode === "manual" && selectedShop === "All") {
      addToast(
        "Please select a specific shop from the sidebar filter to create a Manual PO.",
        "error",
      );
      return;
    }

    if (itemsForActiveParty.length === 0) {
      addToast(
        "Please select a vendor and add at least one item before generating the PO.",
        "error",
      );
      return;
    }

    if (isMissingVendorLedger) {
      const errorMsg = activeVendorInfo.filteredCompany
        ? `Error: Vendor "${activeVendorInfo.vendorName}" scoped to company "${activeVendorInfo.filteredCompany}" is not registered in Supplier Ledger (Settings → Vendor Management). Please add this Vendor + Company before submitting this PO.`
        : `Error: Direct vendor "${activeVendorInfo.vendorName}" is not registered in Supplier Ledger (Settings → Vendor Management). Please add this Vendor before submitting this PO.`;
      addToast(errorMsg, "error");
      setShippingError(errorMsg);
      const vendorBoxEl = document.querySelector(".po-box");
      if (vendorBoxEl) {
        vendorBoxEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    if (availableVendorDistricts.length > 0 && !selectedVendorDistrict) {
      const errorMsg =
        "Please select a Vendor District before generating the Purchase Order.";
      addToast(errorMsg, "error");
      setShippingError(errorMsg);
      const vendorBoxEl = document.querySelector(".po-box");
      if (vendorBoxEl) {
        vendorBoxEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    if (availableVendorAreas.length > 0 && !selectedVendorArea) {
      const errorMsg =
        "Please select a Vendor Area before generating the Purchase Order.";
      addToast(errorMsg, "error");
      setShippingError(errorMsg);
      const vendorBoxEl = document.querySelector(".po-box");
      if (vendorBoxEl) {
        vendorBoxEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    if (!activeVendorDetails?.contact) {
      addToast(
        "Error: The selected vendor does not have a contact number. Vendor contact number is mandatory to generate a PO.",
        "error",
      );
      setShippingError(
        "The selected vendor does not have a contact number. Vendor contact number is mandatory to generate a PO.",
      );
      return;
    }

    if (
      !activeCompany ||
      !activeCompany.name ||
      activeCompany.name.trim() === ""
    ) {
      addToast(
        "Error: Company / Shop information is missing. Cannot generate PO without valid company/shop details.",
        "error",
      );
      setShippingError(
        "Company / Shop details missing. Please select a valid company/shop before generating the PO.",
      );
      return;
    }

    const isTransporterRequired =
      activeCompany?.requires_transporter !== undefined
        ? Boolean(activeCompany.requires_transporter)
        : !(
            (selectedShop || "").toUpperCase().includes("KUNAL") ||
            itemsForActiveParty.some((item) =>
              (item.shopName || item.shop_name || "")
                .toUpperCase()
                .includes("KUNAL"),
            )
          );

    if (!isTransporterRequired) {
      if (!selectedReceiver) {
        setShippingError("Please select Receiver before generating the PO.");
        const shippingSection = document.getElementById(
          "shipping-details-pdf-trader",
        );
        if (shippingSection) {
          shippingSection.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
          shippingSection.classList.add("highlight-error");
          setTimeout(
            () => shippingSection.classList.remove("highlight-error"),
            2500,
          );
        }
        return;
      }
    } else {
      if (!selectedTransporter || !selectedReceiver) {
        setShippingError(
          "Please select both Transporter and Receiver before generating the PO.",
        );
        const shippingSection = document.getElementById(
          "shipping-details-pdf-trader",
        );
        if (shippingSection) {
          shippingSection.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
          shippingSection.classList.add("highlight-error");
          setTimeout(
            () => shippingSection.classList.remove("highlight-error"),
            2500,
          );
        }
        return;
      }
    }
    setShippingError("");

    setIsUploading(true);
    isSubmittingRef.current = true;
    let createdPoId = null;

    try {
      // Atomically fetch fresh highest PO number from DB to guarantee unique sequence
      const freshStandardPoNumber = await fetchNextPoNumber();
      const freshPoNumber =
        poMode !== "manual"
          ? await resolvePoNumberForItems(
              itemsForActiveParty,
              freshStandardPoNumber,
            )
          : freshStandardPoNumber;
      setNextPoNumber(freshStandardPoNumber);
      setEffectivePoNumber(freshPoNumber);

      // Use Vendor party name for PDF file names
      const baseFilename = activeVendorInfo.vendorName
        ? `PO_${activeVendorInfo.vendorName.replace(/\s+/g, "_")}`
        : "Purchase_Order";

      // Create React-PDF documents
      const targetScope =
        activeVendorInfo.companyScope ||
        activeVendorInfo.filteredCompany ||
        null;
      const targetCompanyName =
        targetScope ||
        itemsForActiveParty[0]?.company_name ||
        activeCompany?.name ||
        null;
      const traderDoc = (
        <TraderPDF
          partyName={activeVendorInfo.vendorName}
          companyScope={targetScope}
          companyName={targetCompanyName}
          items={itemsForActiveParty}
          poNumber={freshPoNumber}
          poDate={poDate}
          vendorDetails={activeVendorDetails}
          companyInfo={activeCompany}
        />
      );

      const receiverDoc = (
        <ReceiverPDF
          partyName={activeVendorInfo.vendorName}
          companyScope={targetScope}
          companyName={targetCompanyName}
          items={itemsForActiveParty}
          poNumber={freshPoNumber}
          poDate={poDate}
          vendorDetails={activeVendorDetails}
          companyInfo={activeCompany}
        />
      );

      // Generate PDF Blobs directly in memory
      const traderBlob = await generatePdfBlob(traderDoc);
      const receiverBlob = await generatePdfBlob(receiverDoc);

      // --- Upload to Supabase Storage ---
      const timestamp = Date.now();
      const traderStoragePath = `${baseFilename}_Trader_${timestamp}.pdf`;
      const receiverStoragePath = `${baseFilename}_Receiver_${timestamp}.pdf`;

      const traderUrl = await uploadPdfBlob(
        "purchase_PO",
        traderStoragePath,
        traderBlob,
      );
      const receiverUrl = await uploadPdfBlob(
        "purchase_PO",
        receiverStoragePath,
        receiverBlob,
      );

      // --- Generate / Fetch Unique Vendor ID ---
      const rawParty =
        activeVendorInfo.vendorName ||
        parsePartyAndCompany(activeParty).party ||
        activeParty.trim();
      const currentVendorId = await generateVendorId(rawParty, targetScope);

      // --- Insert Database Record ---
      const validIndentItem = itemsForActiveParty.find(
        (item) => item.unique_indent_id || item.indent_id,
      );
      const fallbackManualIndentId = `MANUAL-${freshPoNumber}`;
      const currentIndentId =
        poMode === "manual"
          ? fallbackManualIndentId
          : validIndentItem
            ? validIndentItem.unique_indent_id || validIndentItem.indent_id
            : fallbackManualIndentId;
      const firstBrandName =
        itemsForActiveParty.length > 0
          ? itemsForActiveParty[0].brandName
          : null;
      // Capture shop name at creation time so it survives indent_items deletion
      const currentShopName =
        poMode === "manual"
          ? selectedShop
          : itemsForActiveParty.length > 0
            ? itemsForActiveParty[0].shopName ||
              itemsForActiveParty[0].shop_name ||
              null
            : null;

      let totalOrderQty = 0;
      let totalOrderBox = 0;
      let totalApprovedQty = 0;
      let totalApprovedBox = 0;
      let totalPoQty = 0;
      let totalPoBox = 0;

      itemsForActiveParty.forEach((item) => {
        const itemOrderBox = parseFloat(item.orderBox) || 0;
        const itemOrderQty = parseFloat(item.orderQty) || 0;
        const itemApprovedBox =
          item.hasApprovedInDb &&
          item.approvedBox !== undefined &&
          item.approvedBox !== null
            ? parseFloat(item.approvedBox) || 0
            : 0;
        const itemApprovedQty =
          item.hasApprovedInDb &&
          item.approvedQty !== undefined &&
          item.approvedQty !== null
            ? parseFloat(item.approvedQty) || 0
            : 0;
        const itemPoBox =
          item.poBox !== undefined && item.poBox !== null
            ? parseFloat(item.poBox) || 0
            : item.hasApprovedInDb
              ? itemApprovedBox
              : itemOrderBox;
        const itemPoQty =
          item.poQty !== undefined && item.poQty !== null
            ? parseFloat(item.poQty) || 0
            : item.hasApprovedInDb
              ? itemApprovedQty
              : itemOrderQty;
        const itemQtyType =
          item.qtyType ||
          (itemPoBox > 0 && itemPoBox % 1 === 0 ? "Box" : "Bottles");

        totalOrderBox += itemOrderBox;
        totalOrderQty += itemOrderQty;
        totalApprovedBox += itemApprovedBox;
        totalApprovedQty += itemApprovedQty;

        if (itemQtyType === "Box") {
          totalPoBox += itemPoBox;
        } else {
          totalPoQty += itemPoQty;
        }
      });

      totalOrderBox = Math.round(totalOrderBox);
      totalOrderQty = Math.round(totalOrderQty);
      totalApprovedBox = Math.round(totalApprovedBox);
      totalApprovedQty = Math.round(totalApprovedQty);
      totalPoBox = Math.round(totalPoBox);
      totalPoQty = Math.round(totalPoQty);

      const rawPartyName =
        activeVendorInfo.vendorName ||
        parsePartyAndCompany(activeParty).party ||
        activeParty.trim();
      const currentFilteredComp = targetScope;
      const currentOrigCompany =
        itemsForActiveParty[0]?.company_name || activeCompany?.name || null;

      const enrichedPoItems = itemsForActiveParty.map((item) => ({
        ...item,
        vendor_area: selectedVendorArea || "",
        vendor_contact: activeVendorDetails?.contact || "",
        vendor_phone: activeVendorDetails?.contact || "",
        vendor_person: activeVendorDetails?.contact_name || "",
        vendor_district: selectedVendorDistrict || activeCompany?.district || "",
      }));

      const insertedData = await insertPurchaseOrder({
        po_number: freshPoNumber,
        vendor_name: rawPartyName,
        vendor_id: activeVendorDetails?.id ? String(activeVendorDetails.id) : null,
        company_name: currentOrigCompany,
        company_scope: currentFilteredComp,
        trader_pdf_url: traderUrl,
        receiver_pdf_url: receiverUrl,
        indent_id: currentIndentId,
        first_brand_name: firstBrandName,
        shop_name: currentShopName,
        total_order_qty: totalOrderQty,
        total_order_box: totalOrderBox,
        total_approved_qty: totalApprovedQty,
        total_approved_box: totalApprovedBox,
        total_po_qty: totalPoQty,
        total_po_box: totalPoBox,
        transporter_number: selectedTransporter || null,
        receiver_number: selectedReceiver || null,
        district: selectedVendorDistrict || activeCompany?.district || null,
        area: selectedVendorArea || null,
        vendor_phone: activeVendorDetails?.contact || null,
        po_items: enrichedPoItems,
      });

      const insertedPoId = insertedData[0]?.id;
      createdPoId = insertedPoId;

      // --- Mark approved items as ordered in approved_indent_items now that PO is created ---
      if (poMode !== "manual" && currentIndentId && insertedPoId) {
        try {
          await markApprovedItemsAsOrdered(
            currentIndentId,
            activeParty,
            insertedPoId,
            itemsForActiveParty,
          );
          // console.log(
            // "✅ Approved items marked as ordered after PO creation:",
            // currentIndentId,
          // );
        } catch (statusError) {
          console.error(
            "⚠️ PO created but failed to update status of approved items:",
            statusError,
          );
          addToast(
            "PO created successfully, but failed to update status of approved items. Please verify manually.",
            "warning",
          );
        }
      } else if (poMode === "manual" && insertedPoId) {
        try {
          // Clear any pending approved indent items for this activeParty and shop
          const matchingPendingItems = transformActivePartyItems(
            filteredApprovedItems,
            activeParty,
          );
          const pendingIds = matchingPendingItems.map((i) => i.id).filter(Boolean);
          if (pendingIds.length > 0) {
            await supabase
              .from("purchase_approved_indent_items")
              .update({
                po_status: "ordered",
                po_id: insertedPoId,
                updated_at: new Date().toISOString(),
              })
              .in("id", pendingIds);
          }

          const { party: targetParty, company: targetScope } = parsePartyAndCompany(activeParty);
          let manualQuery = supabase
            .from("purchase_approved_indent_items")
            .update({
              po_status: "ordered",
              po_id: insertedPoId,
              updated_at: new Date().toISOString(),
            })
            .eq("party_name", targetParty)
            .or("po_status.eq.pending,po_status.is.null");

          if (targetScope) {
            manualQuery = manualQuery.eq("company_scope", targetScope);
          }
          if (selectedShop && selectedShop !== "All") {
            manualQuery = manualQuery.eq("shop_name", selectedShop);
          }
          await manualQuery;

          // Also update dashboard records for these indent items
          const nowIso = new Date().toISOString();
          for (const itm of matchingPendingItems) {
            const cleanIndent = (itm.unique_indent_id || itm.indent_id || "").split("::")[0].trim();
            if (cleanIndent) {
              await supabase
                .from("purchase_dashboard")
                .update({
                  po_id: insertedPoId,
                  po_number: freshPoNumber,
                  po_action: "PO Generated (Manual PO)",
                  po_emp_code: currentEmpCode,
                  po_generated_at: nowIso,
                  updated_at: nowIso,
                })
                .eq("indent_id", cleanIndent)
                .eq("item_name", itm.itemName || itm.item_name);
            }
          }
          // console.log("✅ Pending approved indent items marked as ordered on manual PO generation");
        } catch (mErr) {
          console.error("⚠️ Failed to update pending indent items on manual PO creation:", mErr);
        }
      }

      // Update deleted/removed items in database to be is_excluded: true
      if (poMode !== "manual" && removedItemIds.size > 0) {
        try {
          await excludeIndentItems(
            Array.from(removedItemIds),
            "removed_from_po",
          );
          // console.log("Successfully excluded removed items in DB");
        } catch (exError) {
          console.error("Failed to exclude removed items in DB:", exError);
        }
      }

      // --- Synchronize with purchase_dashboard lifecycle audit table with strict atomicity ---
      const currentUser = useAuthStore.getState().currentUser;
      const currentEmpCode =
        currentUser?.emp_code || currentUser?.name || "SYSTEM";

      await dashboardSyncService.syncPurchaseOrderCreated({
        insertedPoId,
        freshPoNumber,
        currentIndentId,
        itemsForActiveParty,
        activeParty,
        currentShopName: currentShopName || selectedShop || "Default",
        removedItemIds,
        filteredApprovedItems,
        currentEmpCode,
      });
      // console.log(
        // "✅ purchase_dashboard successfully synchronized for PO:",
        // freshPoNumber,
      // );

      // --- Fetch / Generate Portal Links ---
      const baseUrl =
        import.meta.env.VITE_APP_BASE_URL || window.location.origin;

      // 1. Get/Create Vendor Portal Link
      let vendorPortalLink = "";
      if (activeVendorDetails?.contact) {
        vendorPortalLink = await getOrCreateVendorPortalLink(
          rawPartyName,
          currentFilteredComp,
          baseUrl,
        );
      }

      // 2. Get/Create Transporter Portal Link
      let transporterPortalLink = "";
      if (selectedTransporter) {
        transporterPortalLink = await getOrCreateTransporterPortalLink(
          selectedTransporter,
          transporters,
          baseUrl,
        );
      }

      // 3. Get/Create Receiver Portal Link
      let receiverPortalLink = "";
      if (selectedReceiver) {
        receiverPortalLink = await getOrCreateReceiverPortalLink(
          selectedReceiver,
          receivers,
          baseUrl,
        );
      }

      // --- Send WhatsApp Messages ---
      const whatsappPromises = [];

      // Format final PO total for WhatsApp message
      const formattedPoTotal =
        totalPoBox > 0 && totalPoQty > 0
          ? `${totalPoBox} Boxes, ${totalPoQty} Units`
          : totalPoBox > 0
            ? `${totalPoBox} Boxes`
            : `${totalPoQty} Units`;

      // 1. Send PO Confirmation to Trader/Vendor via their permanent portal
      if (activeVendorDetails?.contact && insertedPoId && vendorPortalLink) {
        let formattedPhone = activeVendorDetails.contact.replace(/\D/g, "");
        if (formattedPhone.length === 10)
          formattedPhone = "91" + formattedPhone;

        whatsappPromises.push(
          sendPOConfirmationMessage(
            formattedPhone,
            rawParty,
            freshPoNumber,
            vendorPortalLink,
            activeCompany?.name || "",
            formattedPoTotal,
            traderUrl,
          ).then((res) => ({
            role: "Trader",
            success: res.success,
            error: res.error,
          })),
        );
      }

      // 2. Send Transporter Pick-up Request to Transporter via their permanent portal
      if (selectedTransporter && insertedPoId && transporterPortalLink) {
        let formattedPhone = selectedTransporter.replace(/\D/g, "");
        if (formattedPhone.length === 10)
          formattedPhone = "91" + formattedPhone;

        whatsappPromises.push(
          sendTransporterConfirmationMessage(
            formattedPhone,
            freshPoNumber,
            transporterPortalLink,
            activeCompany?.name || "",
            rawParty,
            traderUrl,
          ).then((res) => ({
            role: "Transporter",
            success: res.success,
            error: res.error,
          })),
        );
      }

      // 3. Send Receiver Delivery Alert to Receiver via their permanent portal
      if (selectedReceiver && insertedPoId && receiverPortalLink) {
        let formattedPhone = selectedReceiver.replace(/\D/g, "");
        if (formattedPhone.length === 10)
          formattedPhone = "91" + formattedPhone;

        whatsappPromises.push(
          sendReceiverConfirmationMessage(
            formattedPhone,
            freshPoNumber,
            receiverPortalLink,
            activeCompany?.name || "",
            rawParty,
            traderUrl,
          ).then((res) => ({
            role: "Receiver",
            success: res.success,
            error: res.error,
          })),
        );
      }

      if (whatsappPromises.length > 0) {
        const results = await Promise.all(whatsappPromises);
        results.forEach((res) => {
          if (res.success) {
            // console.log(
              // `✅ Successfully sent WhatsApp confirmation message to ${res.role}`,
            // );
          } else {
            console.error(
              `❌ Failed to send WhatsApp message to ${res.role}:`,
              res.error,
            );
          }
        });
      }

      addToast(
        "Purchase Orders successfully generated and submitted to Supabase!",
        "success",
      );

      // Reset all model fields
      setActiveParty("");
      setSelectedTransporter("");
      setSelectedReceiver("");
      setShippingError("");
      setManualItems([]);

      // Re-fetch next PO number and refresh page data
      await loadPageData();
    } catch (error) {
      if (createdPoId) {
        console.warn(
          "[Rollback] Cleaning up partial PO creation:",
          createdPoId,
        );
        await dashboardSyncService.rollbackPurchaseOrderCreated(createdPoId);
      }
      console.error("Error creating PO:", error);
      addToast(
        "PO Creation Restricted: " +
          (error.message ||
            "Failed to sync audit data. No PO was issued. Your form data has been preserved. Please try again."),
        "error",
      );
    } finally {
      isSubmittingRef.current = false;
      setIsUploading(false);
    }
  };

  const handlePreviewPDF = async () => {
    if (isUploading) return;

    if (poMode === "manual" && selectedShop === "All") {
      addToast(
        "Please select a specific shop from the sidebar filter first.",
        "error",
      );
      return;
    }

    if (itemsForActiveParty.length === 0) {
      addToast(
        "Please select a vendor and add at least one item before previewing the PDF.",
        "error",
      );
      return;
    }

    setIsUploading(true);

    try {
      const targetCompanyName =
        activeVendorInfo.filteredCompany ||
        itemsForActiveParty[0]?.company_name ||
        activeCompany?.name ||
        null;
      const traderDoc = (
        <TraderPDF
          partyName={activeVendorInfo.vendorName}
          companyScope={activeVendorInfo.companyScope || activeVendorInfo.filteredCompany}
          companyName={targetCompanyName}
          items={itemsForActiveParty}
          poNumber={nextPoNumber || "Loading..."}
          poDate={poDate}
          vendorDetails={activeVendorDetails}
          companyInfo={activeCompany}
        />
      );

      await previewPdfInNewTab(traderDoc);
    } catch (error) {
      console.error("Error previewing PDF:", error);
      addToast(
        "An error occurred during PDF preview: " + error.message,
        "error",
      );
    } finally {
      setIsUploading(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        if (activeParty && !isUploading) {
          handleDownloadPDF();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeParty,
    isUploading,
    activeVendorDetails,
    selectedTransporter,
    selectedReceiver,
    itemsForActiveParty,
  ]);

  const poDate = today();

  const headerActions = activeParty ? (
    <div
      style={{
        display: "flex",
        gap: "8px",
        flexWrap: "wrap",
        alignItems: "center",
      }}
    >
      {poMode !== "manual" && (
        <>
          <button
            type="button"
            className="po-btn-secondary"
            onClick={() => setIsRejectedModalOpen(true)}
            disabled={!activeParty}
            style={{ fontSize: "11px", padding: "4px 8px" }}
          >
            + Add Rejected
          </button>
          <button
            type="button"
            className="po-btn-secondary"
            onClick={() => setIsExcludedModalOpen(true)}
            disabled={!activeParty}
            style={{ fontSize: "11px", padding: "4px 8px" }}
          >
            + Add Excluded
          </button>
        </>
      )}
      <button
        type="button"
        className="po-btn-secondary"
        onClick={handleHoldCompletePO}
        disabled={
          !activeParty || itemsForActiveParty.length === 0 || poMode === "hold"
        }
        style={{
          fontSize: "11px",
          padding: "4px 8px",
          backgroundColor: "#fef3c7",
          color: "#92400e",
          borderColor: "#fcd34d",
          display: "inline-flex",
          alignItems: "center",
          gap: "4px",
        }}
      >
        <PauseCircle size={13} /> Hold PO
      </button>
    </div>
  ) : null;

  return (
    <div className="po-page">
      <Toast toasts={toasts} removeToast={removeToast} />

      <AddExcludedModal
        isOpen={isExcludedModalOpen}
        onClose={() => setIsExcludedModalOpen(false)}
        mode="excluded"
        vendorName={activeParty}
        shopName={selectedShop}
        onAddItems={handleAddExcludedItems}
        alreadyAddedIds={alreadyAddedIds}
      />

      <AddExcludedModal
        isOpen={isRejectedModalOpen}
        onClose={() => setIsRejectedModalOpen(false)}
        mode="rejected"
        vendorName={activeParty}
        shopName={selectedShop}
        onAddItems={handleAddExcludedItems}
        alreadyAddedIds={alreadyAddedIds}
      />

      {/* View-Only Banner */}
      {!isModifyAllowed && (
        <ViewOnlyBanner
          pageTitle="Purchase Orders"
          message="You have view-only access to Purchase Orders. Generating or submitting POs, and manual editing are restricted."
        />
      )}

      {/* Top bar */}
      <div
        className="po-topbar"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "15px",
        }}
      >
        <div className="po-topbar-left">
          <h1>Purchase Orders</h1>
          <p>Select a vendor to view or print their Purchase Order</p>
        </div>
        <div style={{ display: "flex", gap: "10px" }}>
          <button
            className="po-btn-secondary"
            onClick={handlePreviewPDF}
            disabled={!activeParty || isUploading || poMode === "hold"}
            style={{ margin: 0 }}
          >
            <FileText size={15} /> Preview PDF
          </button>
          {isModifyAllowed && (
            <button
              className="po-btn-secondary"
              onClick={handleDownloadPDF}
              disabled={!activeParty || isUploading || poMode === "hold"}
              style={{ margin: 0 }}
            >
              <Printer size={15} />{" "}
              {isUploading ? "Submitting..." : "Generate & Submit PO"}
            </button>
          )}
        </div>
      </div>

      {/* Mode Selector Tab Replacement */}
      {/* Mode Toggle */}
      <div className="flex justify-center px-5 pt-3 bg-white border border-b-0 border-slate-200 rounded-t-xl">
        <div className="relative flex items-center bg-slate-100 border border-slate-300 rounded-full p-[3px] select-none w-80">
          {/* Sliding thumb */}
          <div
            className={`absolute top-[3px] bottom-[3px] w-[calc(33.333%-2px)] bg-white rounded-full border border-slate-200 shadow-sm pointer-events-none transition-transform duration-200 ease-[cubic-bezier(0.4,0,0.2,1)] ${
              poMode === "manual"
                ? "translate-x-[calc(100%+3px)]"
                : poMode === "hold"
                  ? "translate-x-[calc(200%+4px)]"
                  : "translate-x-0"
            }`}
          />

          {/* Standard PO */}
          <button
            type="button"
            onClick={() => {
              setPoMode("standard");
              setActiveParty("");
            }}
            className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-[12px] relative z-10 transition-colors duration-150 rounded-full ${
              poMode === "standard"
                ? "font-medium text-slate-800"
                : "font-normal text-slate-500 hover:text-slate-700"
            }`}
          >
            <ShoppingCart size={13} />
            Standard PO
          </button>

          {/* Manual PO */}
          <button
            type="button"
            onClick={() => {
              setPoMode("manual");
              setActiveParty("");
              setManualItems([]);
            }}
            className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-[12px] relative z-10 transition-colors duration-150 rounded-full ${
              poMode === "manual"
                ? "font-medium text-slate-800"
                : "font-normal text-slate-500 hover:text-slate-700"
            }`}
          >
            <FileText size={13} />
            Manual PO
          </button>

          {/* Hold PO */}
          <button
            type="button"
            onClick={() => {
              setPoMode("hold");
            }}
            className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-[12px] relative z-10 transition-colors duration-150 rounded-full ${
              poMode === "hold"
                ? "font-semibold text-amber-900"
                : "font-normal text-slate-500 hover:text-slate-700"
            }`}
          >
            <PauseCircle
              size={13}
              className={poMode === "hold" ? "text-amber-600" : ""}
            />
            Hold PO{" "}
            {filteredHeldPOs.length > 0 && (
              <span className="ml-0.5 px-1.5 py-0.2 bg-amber-100 text-amber-800 text-[10px] font-bold rounded-full">
                {filteredHeldPOs.length}
              </span>
            )}
          </button>
        </div>
      </div>
      <div className="h-2.5 bg-white border-x border-slate-200" />

      {/* ✅ Single closing panel — wraps ALL states together */}
      <div className="border border-t-0 border-slate-200 rounded-b-xl bg-white p-4">
        {isLoading && (
          <div
            className="po-empty"
            style={{ border: "none", boxShadow: "none" }}
          >
            <h2 style={{ color: "#64748b" }}>Loading data...</h2>
          </div>
        )}

        {/* Hold PO Tab View */}
        {!isLoading && poMode === "hold" && (
          <div className="flex flex-col gap-6 p-2">
            <div className="flex items-center justify-between border-b pb-3 border-amber-200">
              <div className="flex items-center gap-2">
                <PauseCircle className="text-amber-600" size={20} />
                <h2 className="text-base font-semibold text-slate-800">
                  Held Purchase Orders & Items
                </h2>
                <span className="bg-amber-100 text-amber-800 text-xs px-2 py-0.5 rounded-full font-bold">
                  {filteredHeldPOs.length} {filteredHeldPOs.length === 1 ? "Held PO" : "Held POs"}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Items or full POs put on hold are saved here. Click Restore to
                move them back to active PO.
              </p>
            </div>

            {filteredHeldPOs.length === 0 ? (
              <div
                className="po-empty"
                style={{ border: "none", boxShadow: "none", padding: "40px 0" }}
              >
                <Clock size={40} className="text-slate-300 mb-3" />
                <h3 className="text-slate-600 font-semibold">
                  No Held Purchase Orders
                </h3>
                <p className="text-slate-400 text-sm">
                  When you click "Hold PO" or hold individual items, they will
                  appear here.
                </p>
              </div>
            ) : (
              filteredHeldPOs.map((batch) => {
                const scope = batch.companyScope;
                const allItemIds = batch.items.map((i) => i.id);
                const batchSelection = selectedHeldItems[batch.batchId] || new Set();
                const selectedCount = batchSelection.size;
                const allSelected = allItemIds.length > 0 && allItemIds.every((id) => batchSelection.has(id));
                const someSelected = selectedCount > 0 && !allSelected;

                return (
                  <div
                    key={batch.batchId}
                    className="border border-amber-200/90 rounded-xl bg-white shadow-xs overflow-hidden transition-all duration-150 hover:shadow-md"
                  >
                    {/* Batch Card Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-linear-to-r from-amber-50 via-amber-50/50 to-white px-4 py-3 border-b border-amber-200">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="px-2.5 py-1 bg-amber-600 text-white text-[10px] font-bold uppercase tracking-wider rounded-md shadow-xs">
                          {batch.type === "complete_po"
                            ? "Complete PO Hold"
                            : `${batch.items.length} ${batch.items.length === 1 ? "Item" : "Items"} on Hold`}
                        </span>

                        <div className="flex items-center gap-1.5 ml-1">
                          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                            Vendor:
                          </span>
                          <h4 className="font-bold text-slate-900 text-sm">
                            {batch.partyName || "Unspecified Vendor"}
                          </h4>
                        </div>

                        {scope ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                            <Building2 size={12} />
                            {scope}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                            Direct Scope
                          </span>
                        )}

                        {batch.shopName && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs text-amber-900 bg-amber-100/70 border border-amber-200/80 rounded-md font-medium">
                            <Store size={12} />
                            Shop: {batch.shopName}
                          </span>
                        )}

                        <span className="text-xs text-slate-400 flex items-center gap-1 font-mono ml-1">
                          <Clock size={12} /> {batch.heldAt}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Restore Selected — only visible when ≥1 items checked */}
                        {selectedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => handleRestoreSelectedItems(batch.batchId)}
                            className="flex items-center gap-1.5 bg-green-600 hover:bg-green-700 active:bg-green-800 text-white text-xs px-3.5 py-1.5 rounded-lg font-semibold shadow-xs transition-colors cursor-pointer"
                          >
                            <CheckSquare size={13} /> Restore Selected ({selectedCount})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRestoreHeldBatch(batch.batchId)}
                          className="flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white text-xs px-3.5 py-1.5 rounded-lg font-semibold shadow-xs transition-colors cursor-pointer"
                        >
                          <RotateCcw size={13} /> Restore All Items
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteHeldBatch(batch.batchId)}
                          className="flex items-center gap-1 bg-red-50 hover:bg-red-100 active:bg-red-200 text-red-700 border border-red-200 text-xs px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer"
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    </div>

                    {/* Table View */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left text-slate-700 border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 uppercase text-[10px] font-semibold tracking-wider">
                            <th className="py-2.5 pl-4 pr-2 w-8">
                              {/* Select-all checkbox */}
                              <input
                                type="checkbox"
                                checked={allSelected}
                                ref={(el) => { if (el) el.indeterminate = someSelected; }}
                                onChange={() => toggleAllHeldItems(batch.batchId, allItemIds)}
                                className="w-3.5 h-3.5 accent-amber-600 cursor-pointer"
                                title="Select / deselect all"
                              />
                            </th>
                            <th className="py-2.5 px-4">Item Name</th>
                            <th className="py-2.5 px-3 text-center">Company Scope</th>
                            <th className="py-2.5 px-3 text-center">Shop</th>
                            <th className="py-2.5 px-3 text-right">PO Box</th>
                            <th className="py-2.5 px-3 text-right">PO Qty</th>
                            <th className="py-2.5 px-4 text-center">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {batch.items.map((item) => {
                            const itemScope = item.company_scope;
                            const isChecked = batchSelection.has(item.id);
                            return (
                              <tr
                                key={item.id}
                                onClick={() => toggleHeldItem(batch.batchId, item.id)}
                                className={`transition-colors cursor-pointer ${
                                  isChecked
                                    ? "bg-green-50/60 hover:bg-green-50"
                                    : "hover:bg-amber-50/30"
                                }`}
                              >
                                <td className="py-2.5 pl-4 pr-2" onClick={(e) => e.stopPropagation()}>
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleHeldItem(batch.batchId, item.id)}
                                    className="w-3.5 h-3.5 accent-amber-600 cursor-pointer"
                                  />
                                </td>
                                <td className="py-2.5 px-4 font-medium text-slate-900">
                                  {item.itemName}
                                  <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                                    On Hold
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                  {itemScope ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                      {itemScope}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-500 border border-slate-200">
                                      Direct
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-center text-slate-600 font-medium">
                                  {item.shopName || item.shop_name || "—"}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-700">
                                  {item.poBox ?? item.orderBox ?? 0}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                                  {item.poQty ?? item.orderQty ?? 0}
                                </td>
                                <td className="py-2.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => handleRestoreHeldItem(batch.batchId, item.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200/90 transition-colors cursor-pointer"
                                  >
                                    <RotateCcw size={11} /> Restore Item
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {!isLoading && poMode === "standard" && dbParties.length === 0 && (
          <div
            className="po-empty"
            style={{ border: "none", boxShadow: "none" }}
          >
            <ShoppingCart
              size={40}
              style={{ marginBottom: 16, opacity: 0.5 }}
            />
            <h2>No Pending Approved Indents</h2>
            <p>Please approve indents first, or switch to Manual PO mode.</p>
          </div>
        )}

        {!isLoading && poMode === "manual" && selectedShop === "All" && (
          <div
            className="po-empty"
            style={{ border: "none", boxShadow: "none" }}
          >
            <ShoppingCart
              size={40}
              style={{ marginBottom: 16, opacity: 0.5 }}
            />
            <h2>Select a Shop</h2>
            <p>
              Please select a specific shop from the top-left sidebar filter to
              create a Manual PO.
            </p>
          </div>
        )}

        {!isLoading &&
          poMode !== "hold" &&
          (poMode === "manual"
            ? selectedShop !== "All"
            : dbParties.length > 0) && (
            <div
              ref={printRef}
              style={{ display: "flex", flexDirection: "column", gap: "40px" }}
            >
              <PurchaseOrderPreview
                id="shipping-details-pdf-trader"
                partyName={activeParty}
                items={itemsForActiveParty}
                poNumber={effectivePoNumber || nextPoNumber || "Loading..."}
                poDate={poDate}
                dbParties={dbParties}
                onPartyChange={setActiveParty}
                vendorDetails={activeVendorDetails}
                companyScope={
                  activeVendorInfo.companyScope ||
                  activeVendorInfo.filteredCompany
                }
                isMissingVendorLedger={isMissingVendorLedger}
                cleanVendorName={activeVendorInfo.vendorName}
                availableDistricts={availableVendorDistricts}
                selectedDistrict={selectedVendorDistrict}
                onDistrictChange={setSelectedVendorDistrict}
                availableAreas={availableVendorAreas}
                selectedArea={selectedVendorArea}
                onAreaChange={setSelectedVendorArea}
                companyInfo={activeCompany}
                transporters={transporters}
                receivers={receivers}
                selectedTransporter={selectedTransporter}
                setSelectedTransporter={setSelectedTransporter}
                selectedReceiver={selectedReceiver}
                setSelectedReceiver={setSelectedReceiver}
                shippingError={shippingError}
                onRemoveItem={handleRemoveItem}
                onHoldItem={handleHoldItem}
                onUpdateItem={handleUpdatePoItem}
                onDeleteVendor={poMode === "manual" ? null : handleDeleteVendor}
                poMode={poMode}
                itemList={itemList}
                selectedItem={selectedItem}
                onItemSelect={handleItemSelection}
                newItemName={newItemName}
                newItemBox={newItemBox}
                onBoxQtyChange={handleBoxQtyChange}
                newItemQty={newItemQty}
                onBottleQtyChange={handleBottleQtyChange}
                onAddItem={handleManualAddItem}
                headerActions={headerActions}
              />
            </div>
          )}
      </div>
    </div>
  );
};

export default PurchaseOrder;
