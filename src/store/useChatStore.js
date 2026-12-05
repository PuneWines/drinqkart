import { create } from 'zustand'
import { supabase } from '../lib/supabase'

const DEFAULT_BROADCAST_TEXT = ''

const formatWhatsAppNumber = (rawPhone) => {
  if (!rawPhone) return { cleanPhone: '', cid: '' }
  let str = String(rawPhone).split('@')[0]
  let digits = str.replace(/[^0-9]/g, '')
  if (!digits || digits.startsWith('120') || digits.length > 15) return { cleanPhone: '', cid: '' }
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    digits = '91' + digits
  }
  return {
    cleanPhone: digits,
    cid: `${digits}@c.us`,
  }
}

let broadcastInFlight = false

const INITIAL_ATTACHMENTS = []

const INITIAL_BROADCAST_HISTORY = [
  {
    id: 'bc-101',
    title: 'Daily Sales Report',
    date: 'Yesterday',
    sentCount: 210,
    status: 'Delivered',
    shopName: 'All Shops',
    files: ['SalesReport.pdf'],
  },
  {
    id: 'bc-102',
    title: 'Salary Notification',
    date: '2 Days Ago',
    sentCount: 188,
    status: 'Delivered',
    shopName: 'KUNAL ULWE',
    files: [],
  },
  {
    id: 'bc-103',
    title: 'Festival Offer Banner',
    date: 'Last Week',
    sentCount: 420,
    status: 'Completed',
    shopName: 'All Shops',
    files: ['Poster.jpg'],
  },
]

export const useChatStore = create((set, get) => ({
  shops: [],
  stores: [],
  selectedShopIds: [],
  selectedStoreIds: [],
  selectedEmployeeIds: [],
  roleFilter: 'all',
  statusFilter: 'active',
  shopSearchQuery: '',
  storeSearchQuery: '',
  composerText: DEFAULT_BROADCAST_TEXT,
  attachments: INITIAL_ATTACHMENTS,
  broadcastHistory: INITIAL_BROADCAST_HISTORY,
  scheduledCampaign: null,
  templates: [],
  messageStats: { sent: 0, delivered: 0, read: 0 },

  // Dashboard view toggle ('broadcast' | 'whatsapp')
  activeDashboardTab: (typeof window !== 'undefined' && localStorage.getItem('broadcast_dashboard_active_tab')) || 'broadcast',
  whatsappConversations: [],
  selectedConversationId: null,
  whatsappMessages: [],
  isNewContactModalOpen: false,
  whatsappSearchQuery: '',

  // Modals
  templatesModalOpen: false,
  scheduleModalOpen: false,
  historyModalOpen: false,
  createTemplateModalOpen: false,

  // Schedule Actions
  setScheduledCampaign: ({ date, time }) => set({ scheduledCampaign: { date, time } }),
  clearScheduledCampaign: () => set({ scheduledCampaign: null }),

  fetchTemplates: async () => {
    try {
      const { data, error } = await supabase
        .from('whatsapp_templates')
        .select('*')
        .order('name', { ascending: true });

      if (error) throw error;
      const mapped = (data || []).map((t) => ({
        id: t.id,
        name: t.name,
        content: t.message, // Map message to content for UI compatibility
        category: 'General'
      }));
      set({ templates: mapped });
    } catch (err) {
      console.error('Error fetching templates from Supabase:', err);
    }
  },

  saveNewTemplate: async ({ name, message }) => {
    try {
      const { data, error } = await supabase
        .from('whatsapp_templates')
        .insert([{ name, message }])
        .select();

      if (error) throw error;
      await get().fetchTemplates();
      return { success: true };
    } catch (err) {
      console.error('Error saving template to Supabase:', err);
      return { success: false, error: err.message };
    }
  },

  deleteTemplate: async (id) => {
    try {
      const { error } = await supabase
        .from('whatsapp_templates')
        .delete()
        .eq('id', id);

      if (error) throw error;
      await get().fetchTemplates();
      return { success: true };
    } catch (err) {
      console.error('Error deleting template from Supabase:', err);
      return { success: false, error: err.message };
    }
  },

  loadShopsAndEmployees: async () => {
    set({ loading: true });
    try {
      // 1. Fetch shops from Supabase
      const { data: shopsDb, error: shopsErr } = await supabase
        .from('shop')
        .select('id, shop_name')
        .order('shop_name', { ascending: true });

      if (shopsErr) throw shopsErr;

      // 2. Fetch master users from users table (authoritative source for Master Setting active/inactive status)
      const { data: usersDb, error: usersErr } = await supabase
        .from('users')
        .select('*');

      if (usersErr) console.warn('Could not fetch master users list:', usersErr);

      // Helper to detect if a Master Setting user is inactive
      const isMasterUserInactive = (u) => {
        if (!u) return false;
        const raw = String(u.status || '').trim().toLowerCase();
        if (['inactive', 'disabled', 'false', '0', 'resigned', 'terminated', 'left'].includes(raw)) return true;
        if (u.is_active === false) return true;
        return false;
      };

      const getPhoneDigits = (phone) => {
        if (!phone) return '';
        return String(phone).replace(/\D/g, '').slice(-10);
      };

      const getMasterUserPhones = (u) => {
        const candidates = [u.number, u.mobile, u.phone, u.mobile_no, u.mobile_number];
        const phones = [];
        candidates.forEach((c) => {
          const d = getPhoneDigits(c);
          if (d && d.length === 10 && !phones.includes(d)) phones.push(d);
        });
        return phones;
      };

      const cleanStr = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

      // Build master user lookup maps and inactive sets
      const masterUserByEmpId = new Map();
      const masterUserByName = new Map();
      const masterUserByCleanName = new Map();
      const masterUserByPhone = new Map();

      const masterInactiveEmpIds = new Set();
      const masterInactiveNames = new Set();
      const masterInactivePhones = new Set();

      (usersDb || []).forEach((u) => {
        const isInactive = isMasterUserInactive(u);

        if (u.employee_id) {
          const k = String(u.employee_id).trim().toLowerCase();
          masterUserByEmpId.set(k, u);
          if (isInactive) masterInactiveEmpIds.add(k);
        }

        if (u.user_name) {
          const rawName = String(u.user_name).trim().toLowerCase();
          masterUserByName.set(rawName, u);
          const cName = cleanStr(rawName);
          if (cName) {
            masterUserByCleanName.set(cName, u);
            if (isInactive) masterInactiveNames.add(cName);
          }
        }

        const phones = getMasterUserPhones(u);
        phones.forEach((digits) => {
          masterUserByPhone.set(digits, u);
          if (isInactive) masterInactivePhones.add(digits);
        });
      });

      // 3. Fetch HR employees
      const { data: hrEmpsDb, error: hrEmpsErr } = await supabase
        .from('hr_management_employees')
        .select('*')
        .order('name_as_per_aadhar', { ascending: true });

      if (hrEmpsErr) throw hrEmpsErr;

      // 4. Group and map employees to shops, setting authoritative master status
      const mappedShops = (shopsDb || []).map((shop) => {
        const shopLower = (shop.shop_name || '').toLowerCase().trim();
        const seenDigits = new Set();
        const shopEmployees = [];

        (hrEmpsDb || []).forEach((emp) => {
          const empShop = (emp.joining_company_name || '').toLowerCase().trim();
          if (empShop !== shopLower) return;

          const rawPhone = emp.mobile_no || emp.candidate_mobile || emp.mobile || emp.phone || emp.HR_SYSTEM_employee_data?.mobile_no || '';
          const digits = getPhoneDigits(rawPhone);
          if (!digits || digits.length < 10) return;

          const empIdKey = (emp.employee_id || emp.HR_SYSTEM_employee_data?.employee_id || '').toString().trim().toLowerCase();
          const empName = emp.name_as_per_aadhar || emp.candidate_name || emp.HR_SYSTEM_employee_data?.name_as_per_aadhar || '';
          const cName = cleanStr(empName);

          // Resolve master user from users table
          let masterUser = null;
          if (empIdKey && masterUserByEmpId.has(empIdKey)) {
            masterUser = masterUserByEmpId.get(empIdKey);
          } else if (digits && masterUserByPhone.has(digits)) {
            masterUser = masterUserByPhone.get(digits);
          } else if (empName && masterUserByName.has(empName.trim().toLowerCase())) {
            masterUser = masterUserByName.get(empName.trim().toLowerCase());
          } else if (cName && masterUserByCleanName.has(cName)) {
            masterUser = masterUserByCleanName.get(cName);
          } else if (cName) {
            for (const [k, u] of masterUserByCleanName.entries()) {
              if (k.length >= 4 && (cName.includes(k) || k.includes(cName))) {
                masterUser = u;
                break;
              }
            }
          }

          // Authoritative Master Setting Active / Inactive check
          let isInactive = false;
          if (empIdKey && masterInactiveEmpIds.has(empIdKey)) {
            isInactive = true;
          } else if (digits && masterInactivePhones.has(digits)) {
            isInactive = true;
          } else if (cName && masterInactiveNames.has(cName)) {
            isInactive = true;
          } else if (masterUser) {
            isInactive = isMasterUserInactive(masterUser);
          } else {
            const hrRaw = String(emp.status || emp.employee_status || emp.Employee_status || '').trim().toLowerCase();
            if (['inactive', 'disabled', 'terminated', 'resigned', 'left'].includes(hrRaw)) {
              isInactive = true;
            }
          }

          const masterStatus = isInactive ? 'Inactive' : 'Active';
          const isActive = !isInactive;

          if (seenDigits.has(digits)) return;
          seenDigits.add(digits);

          // Determine role category: 'admin', 'manager', or 'employee'
          const userRole = (masterUser?.role || '').toLowerCase().trim();
          const desig = (emp.designation || masterUser?.designation || '').toLowerCase().trim();

          let roleCategory = 'employee';
          if (
            userRole === 'admin' ||
            userRole === 'superadmin' ||
            userRole === 'masteradmin' ||
            userRole === 'hod' ||
            userRole === 'owner' ||
            userRole === 'director' ||
            userRole.includes('admin') ||
            desig.includes('admin') ||
            desig.includes('hod') ||
            desig.includes('owner') ||
            desig.includes('director') ||
            desig.includes('head') ||
            desig.includes('partner')
          ) {
            roleCategory = 'admin';
          } else if (
            userRole === 'manager' ||
            desig.includes('manager') ||
            desig.includes('incharge') ||
            desig.includes('supervisor')
          ) {
            roleCategory = 'manager';
          } else {
            roleCategory = 'employee';
          }

          const displayRole = emp.designation || masterUser?.designation || (roleCategory === 'admin' ? 'Admin' : roleCategory === 'manager' ? 'Manager' : 'Employee');

          shopEmployees.push({
            id: emp.id.toString(),
            employeeId: empIdKey,
            name: emp.name_as_per_aadhar || masterUser?.user_name || 'Unnamed',
            role: displayRole,
            roleCategory,
            phone: rawPhone,
            status: isActive ? 'active' : 'inactive',
            masterStatus,
            isActive,
          });
        });

        // Also include users from usersDb directly assigned to this shop or all shops
        (usersDb || []).forEach((u) => {
          const isInactive = isMasterUserInactive(u);
          const masterStatus = isInactive ? 'Inactive' : 'Active';
          const isActive = !isInactive;

          const phones = getMasterUserPhones(u);
          const uDigits = phones[0] || '';
          const uPhone = u.number || u.mobile || u.phone || u.mobile_no || '';
          if (!uDigits || uDigits.length < 10) return;

          const uShop = (u.shop_name || '').toLowerCase().trim();
          const isAllShops = !uShop || uShop === 'all' || uShop === 'all shops';
          const isDirectMatch = uShop === shopLower;
          const isCommaMatch = uShop.includes(',') && uShop.split(',').map((s) => s.trim()).includes(shopLower);
          const isOfficeMatch = (shopLower === 'office' || shopLower.includes('office')) && isAllShops;

          // If user belongs to all shops, direct match, or office match
          if (!isDirectMatch && !isCommaMatch && !isOfficeMatch && !isAllShops) return;

          if (seenDigits.has(uDigits)) return;
          seenDigits.add(uDigits);

          const uRole = (u.role || '').toLowerCase().trim();
          const uDesig = (u.designation || '').toLowerCase().trim();
          let roleCat = 'employee';
          if (
            uRole === 'admin' ||
            uRole === 'superadmin' ||
            uRole === 'masteradmin' ||
            uRole === 'hod' ||
            uRole === 'owner' ||
            uRole === 'director' ||
            uRole.includes('admin') ||
            uDesig.includes('admin') ||
            uDesig.includes('hod') ||
            uDesig.includes('owner') ||
            uDesig.includes('director') ||
            uDesig.includes('head') ||
            uDesig.includes('partner')
          ) {
            roleCat = 'admin';
          } else if (
            uRole === 'manager' ||
            uDesig.includes('manager') ||
            uDesig.includes('incharge') ||
            uDesig.includes('supervisor')
          ) {
            roleCat = 'manager';
          }

          shopEmployees.push({
            id: `user-${u.id}`,
            employeeId: u.employee_id || '',
            name: u.user_name || 'User',
            role: u.designation || (roleCat === 'admin' ? (u.role ? u.role.toUpperCase() : 'Admin') : roleCat === 'manager' ? 'Manager' : 'Employee'),
            roleCategory: roleCat,
            phone: uPhone,
            status: isActive ? 'active' : 'inactive',
            masterStatus,
            isActive,
          });
        });

        return {
          id: shop.id.toString(),
          name: shop.shop_name,
          address: '',
          totalEmployees: shopEmployees.filter((e) => e.isActive).length,
          allEmployeesCount: shopEmployees.length,
          employees: shopEmployees,
        };
      });

      // 5. Update store and pre-select ONLY active employees from the first shop
      const firstShop = mappedShops[0];
      set({
        shops: mappedShops,
        stores: mappedShops,
        selectedShopIds: firstShop ? [firstShop.id] : [],
        selectedStoreIds: firstShop ? [firstShop.id] : [],
        selectedEmployeeIds: firstShop ? firstShop.employees.filter((e) => e.isActive).map((e) => e.id) : [],
        loading: false,
      });
    } catch (err) {
      console.error('Error loading shops and employees from Supabase:', err);
      set({ loading: false });
    }
  },

  // Shop & Selection Actions
  setShopSearchQuery: (q) => set({ shopSearchQuery: q, storeSearchQuery: q }),
  setStoreSearchQuery: (q) => set({ shopSearchQuery: q, storeSearchQuery: q }),
  setRoleFilter: (f) => set({ roleFilter: f }),
  setStatusFilter: (f) => set({ statusFilter: f }),

  selectAllShops: () =>
    set((s) => {
      const allShopIds = s.shops.map((st) => st.id)
      const allEmpIds = s.shops.flatMap((st) => st.employees.filter((e) => e.isActive).map((e) => e.id))
      return {
        selectedShopIds: allShopIds,
        selectedStoreIds: allShopIds,
        selectedEmployeeIds: Array.from(new Set(allEmpIds)),
      }
    }),

  clearAllShops: () =>
    set(() => ({
      selectedShopIds: [],
      selectedStoreIds: [],
      selectedEmployeeIds: [],
    })),

  toggleShopSelection: (shopId) =>
    set((s) => {
      const isSelected = s.selectedShopIds.includes(shopId)
      const nextShopIds = isSelected
        ? s.selectedShopIds.filter((id) => id !== shopId)
        : [...s.selectedShopIds, shopId]

      const shop = s.shops.find((st) => st.id === shopId)
      const shopEmpIds = shop ? shop.employees.filter((e) => e.isActive).map((e) => e.id) : []

      const nextEmpIds = isSelected
        ? s.selectedEmployeeIds.filter((id) => !shopEmpIds.includes(id))
        : Array.from(new Set([...s.selectedEmployeeIds, ...shopEmpIds]))

      return {
        selectedShopIds: nextShopIds,
        selectedStoreIds: nextShopIds,
        selectedEmployeeIds: nextEmpIds,
      }
    }),

  toggleStoreSelection: (shopId) => get().toggleShopSelection(shopId),

  toggleEmployeeSelection: (empId) =>
    set((s) => ({
      selectedEmployeeIds: s.selectedEmployeeIds.includes(empId)
        ? s.selectedEmployeeIds.filter((id) => id !== empId)
        : [...s.selectedEmployeeIds, empId],
    })),

  toggleAllEmployees: (empIds) =>
    set((s) => {
      const allSelected = empIds.every((id) => s.selectedEmployeeIds.includes(id))
      const nextEmpIds = allSelected
        ? s.selectedEmployeeIds.filter((id) => !empIds.includes(id))
        : Array.from(new Set([...s.selectedEmployeeIds, ...empIds]))
      return { selectedEmployeeIds: nextEmpIds }
    }),

  // Composer & Attachment Actions
  setComposerText: (text) => set({ composerText: text }),

  insertVariable: (varName) =>
    set((s) => ({
      composerText: `${s.composerText} ${varName}`,
    })),

  removeAttachment: (id) =>
    set((s) => ({
      attachments: s.attachments.filter((a) => a.id !== id),
    })),

  addAttachment: async (file) => {
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 11)}.${fileExt}`;

      const { data, error } = await supabase.storage
        .from('whatsapp_broadcast')
        .upload(fileName, file, {
          cacheControl: '3600',
          upsert: false
        });

      if (error) throw error;

      const { data: { publicUrl } } = supabase.storage
        .from('whatsapp_broadcast')
        .getPublicUrl(fileName);

      set((s) => ({
        attachments: [
          ...s.attachments,
          {
            id: `att-${Date.now()}`,
            name: file.name,
            size: `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
            icon: file.type?.startsWith('image/') ? '🖼️' : file.type?.includes('excel') || file.name.endsWith('.xlsx') ? '📊' : '📄',
            type: file.type || 'document',
            url: publicUrl,
          },
        ],
      }));
    } catch (err) {
      console.error('Error uploading file to Supabase storage:', err);
      alert(`⚠️ Storage Upload Error: ${err.message || 'Failed to upload'}\n\nPlease ensure you have run the Storage RLS SQL script in Supabase SQL Editor for the whatsapp_broadcast bucket.`);
    }
  },

  uploadLiveChatMedia: async (file) => {
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `live_${Date.now()}_${Math.random().toString(36).substring(2, 9)}.${fileExt}`;

      const { data, error } = await supabase.storage
        .from('whatsapp_broadcast')
        .upload(fileName, file, {
          cacheControl: '3600',
          upsert: false
        });

      if (error) throw error;

      const { data: { publicUrl } } = supabase.storage
        .from('whatsapp_broadcast')
        .getPublicUrl(fileName);

      return publicUrl;
    } catch (err) {
      console.error('Error uploading live chat file to Supabase storage:', err);
      alert(`⚠️ File Upload Failed: ${err.message || 'Error'}\n\nPlease ensure the whatsapp_broadcast storage bucket exists and has Public RLS Policies enabled.`);
      return null;
    }
  },

  // Modal Triggers
  openTemplatesModal: () => set({ templatesModalOpen: true }),
  closeTemplatesModal: () => set({ templatesModalOpen: false }),
  openScheduleModal: () => set({ scheduleModalOpen: true }),
  closeScheduleModal: () => set({ scheduleModalOpen: false }),
  openHistoryModal: () => set({ historyModalOpen: true }),
  closeHistoryModal: () => set({ historyModalOpen: false }),
  openCreateTemplateModal: () => set({ createTemplateModalOpen: true }),
  closeCreateTemplateModal: () => set({ createTemplateModalOpen: false }),

  fetchBroadcastHistory: async () => {
    try {
      const { data, error } = await supabase
        .from('whatsapp_history')
        .select('*')
        .order('date', { ascending: false });

      if (error) throw error;

      const mappedHistory = (data || []).map((item) => ({
        id: item.id,
        title: item.campaign_title,
        date: item.date ? new Date(item.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Just now',
        sentCount: item.sent_count,
        status: item.status,
        shopName: item.shop_target,
        files: item.files || [],
      }));

      set({ broadcastHistory: mappedHistory });
    } catch (err) {
      console.error('Error fetching history from Supabase:', err);
    }
  },

  fetchMessageStats: async () => {
    try {
      const { count: sentCount, error: err1 } = await supabase
        .from('whatsapp_message_logs')
        .select('*', { count: 'exact', head: true })
        .in('status', ['sent', 'delivered', 'read']);

      const { count: delCount, error: err2 } = await supabase
        .from('whatsapp_message_logs')
        .select('*', { count: 'exact', head: true })
        .in('status', ['delivered', 'read']);

      const { count: readCount, error: err3 } = await supabase
        .from('whatsapp_message_logs')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'read');

      if (err1 || err2 || err3) throw (err1 || err2 || err3);

      set({
        messageStats: {
          sent: sentCount || 0,
          delivered: delCount || 0,
          read: readCount || 0
        }
      });
    } catch (err) {
      console.error('Error fetching message stats:', err);
    }
  },

  // Broadcast Trigger
  sendDashboardBroadcast: async () => {
    const { composerText, selectedShopIds, selectedEmployeeIds, attachments, scheduledCampaign, shops, templates } = get()
    if ((!composerText.trim() && attachments.length === 0) || selectedEmployeeIds.length === 0) return
    if (broadcastInFlight) return
    broadcastInFlight = true

    // Resolve recipients once: must belong to a selected shop AND be a selected employee, de-duplicated by phone
    const seenPhones = new Set();
    const selectedEmployees = [];
    for (const shop of shops) {
      if (!selectedShopIds.includes(shop.id)) continue;
      for (const emp of shop.employees || []) {
        if (!selectedEmployeeIds.includes(emp.id)) continue;
        const { cleanPhone } = formatWhatsAppNumber(emp.phone);
        if (!cleanPhone || seenPhones.has(cleanPhone)) continue;
        seenPhones.add(cleanPhone);
        selectedEmployees.push(emp);
      }
    }
    console.table(selectedEmployees.map((e) => ({ name: e.name, phone: e.phone })));

    // 1. Resolve shop target text
    const targetShopNames = shops
      .filter((s) => selectedShopIds.includes(s.id))
      .map((s) => s.name);
    const shopTarget = targetShopNames.length === shops.length ? 'All Shops' : targetShopNames.join(', ');

    // 2. Identify if a template was used
    const matchedTemplate = templates.find((t) => t.message === composerText || t.content === composerText);
    const templateName = matchedTemplate ? matchedTemplate.name : null;

    try {
      // 3. Insert record into Supabase whatsapp_history table
      const { data: insertedCampaigns, error } = await supabase.from('whatsapp_history').insert([
        {
          campaign_title: composerText.split('\n')[0].substring(0, 30) || (attachments[0]?.name ? `Attachment: ${attachments[0].name}` : 'WhatsApp Campaign'),
          shop_target: shopTarget,
          sent_count: selectedEmployees.length,
          status: scheduledCampaign ? 'Scheduled' : 'Sent',
          files: attachments.map((a) => a.url),
          template: templateName,
          message: composerText,
        },
      ]).select();

      if (error) throw error;
      const campaignId = insertedCampaigns?.[0]?.id;

      // 4. Resolve selected employee details and send via Maytapi
      const PRODUCT_ID = import.meta.env.VITE_MAYTAPI_PRODUCT_ID;
      const PHONE_ID = import.meta.env.VITE_MAYTAPI_PHONE_ID;
      const TOKEN = import.meta.env.VITE_MAYTAPI_ACCESS_TOKEN;

      const logsToInsert = [];

      for (const emp of selectedEmployees) {
        const { cleanPhone, cid } = formatWhatsAppNumber(emp.phone);
        if (!cleanPhone || !cid) continue;

        const personalizedMessage = composerText.replace(/\{\{Employee Name\}\}/g, emp.name || '');
        const nowIso = new Date().toISOString();

        // 1. Safe Contact Upsert
        const { data: existingContact } = await supabase
          .from('whatsapp_contacts')
          .select('name, avatar_url')
          .eq('id', cid)
          .single();

        const contactUpsertData = {
          id: cid,
          phone_number: cleanPhone,
          updated_at: nowIso,
        };

        if (!existingContact?.name) {
          contactUpsertData.name = emp.name || cleanPhone;
        }

        await supabase.from('whatsapp_contacts').upsert(contactUpsertData, { onConflict: 'id' });

        // If attachments exist, send each attachment as a media message
        if (attachments && attachments.length > 0) {
          for (let attIdx = 0; attIdx < attachments.length; attIdx++) {
            const att = attachments[attIdx];
            if (!att.url) continue;

            let messageId = `msg-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
            let status = 'failed';
            let errorMessage = null;
            let errorRawResponse = null;

            if (PRODUCT_ID && PHONE_ID && TOKEN) {
              try {
                const pid = String(PRODUCT_ID).trim();
                const phid = String(PHONE_ID).trim();
                const tok = String(TOKEN).trim();
                const url = `https://api.maytapi.com/api/${pid}/${phid}/sendMessage`;

                const payload = {
                  to_number: cleanPhone,
                  type: 'media',
                  message: att.url,
                  ...(attIdx === 0 && personalizedMessage.trim() ? { text: personalizedMessage } : {}),
                };

                const response = await fetch(url, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'x-maytapi-key': tok,
                  },
                  body: JSON.stringify(payload),
                });

                const resData = await response.json();
                // console.log("[WhatsApp Broadcast Media] Raw response for", cleanPhone, ":", resData);

                if (response.ok && resData.success) {
                  const parsedId = resData.data?.msgId || resData.data?.id || resData.id || resData.messageId;
                  if (parsedId) messageId = String(parsedId);
                  status = 'sent';
                } else {
                  status = 'failed';
                  errorMessage = resData.message || resData.error || `HTTP ${response.status} ${response.statusText}`;
                  errorRawResponse = resData;
                }
              } catch (err) {
                console.error(`[WhatsApp Broadcast Media] Exception for ${cleanPhone}:`, err);
                status = 'failed';
                errorMessage = err.message || 'Network exception calling Maytapi API';
                errorRawResponse = { error: String(err) };
              }
            }

            const mediaContent = (attIdx === 0 && personalizedMessage.trim()) ? personalizedMessage : (att.name || 'Media attachment');

            // Upsert Conversation preview
            await supabase.from('whatsapp_conversations').upsert({
              id: cid,
              contact_id: cid,
              phone_id: PHONE_ID || 0,
              last_message_text: `📎 Attachment: ${att.name || 'File'}`,
              last_message_at: nowIso,
              updated_at: nowIso,
            }, { onConflict: 'id' });

            // Upsert Message record
            await supabase.from('whatsapp_messages').upsert({
              id: messageId,
              conversation_id: cid,
              contact_id: cid,
              from_me: true,
              message_type: 'media',
              content: mediaContent,
              media_url: att.url,
              status: status,
              ack_code: status === 'sent' ? 1 : 0,
              timestamp: nowIso,
            }, { onConflict: 'id' });

            if (status === 'failed' && errorMessage) {
              await supabase.from('whatsapp_delivery_error_logs').insert({
                message_id: messageId,
                conversation_id: cid,
                recipient_phone: cleanPhone,
                error_code: String(errorRawResponse?.code || 'SEND_FAILED'),
                error_message: errorMessage,
                raw_response: errorRawResponse,
              });
            }

            logsToInsert.push({
              campaign_id: campaignId,
              message_id: messageId,
              recipient_phone: cleanPhone,
              recipient_name: emp.name,
              status: status,
            });
          }
        } else {
          // Send text-only message
          let messageId = `msg-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
          let status = 'failed';
          let errorMessage = null;
          let errorRawResponse = null;

          if (PRODUCT_ID && PHONE_ID && TOKEN) {
            try {
              const pid = String(PRODUCT_ID).trim();
              const phid = String(PHONE_ID).trim();
              const tok = String(TOKEN).trim();
              const url = `https://api.maytapi.com/api/${pid}/${phid}/sendMessage`;

              const response = await fetch(url, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-maytapi-key': tok,
                },
                body: JSON.stringify({
                  to_number: cleanPhone,
                  type: 'text',
                  message: personalizedMessage,
                }),
              });

              const resData = await response.json();
              // console.log("[WhatsApp Broadcast Text] Raw response for", cleanPhone, ":", resData);

              if (response.ok && resData.success) {
                const parsedId = resData.data?.msgId || resData.data?.id || resData.id || resData.messageId;
                if (parsedId) messageId = String(parsedId);
                status = 'sent';
              } else {
                status = 'failed';
                errorMessage = resData.message || resData.error || `HTTP ${response.status} ${response.statusText}`;
                errorRawResponse = resData;
              }
            } catch (err) {
              console.error(`[WhatsApp Broadcast Text] Exception for ${cleanPhone}:`, err);
              status = 'failed';
              errorMessage = err.message || 'Network exception calling Maytapi API';
              errorRawResponse = { error: String(err) };
            }
          }

          // Upsert Conversation preview
          await supabase.from('whatsapp_conversations').upsert({
            id: cid,
            contact_id: cid,
            phone_id: PHONE_ID || 0,
            last_message_text: personalizedMessage,
            last_message_at: nowIso,
            updated_at: nowIso,
          }, { onConflict: 'id' });

          // Upsert Message record
          await supabase.from('whatsapp_messages').upsert({
            id: messageId,
            conversation_id: cid,
            contact_id: cid,
            from_me: true,
            message_type: 'text',
            content: personalizedMessage,
            status: status,
            ack_code: status === 'sent' ? 1 : 0,
            timestamp: nowIso,
          }, { onConflict: 'id' });

          if (status === 'failed' && errorMessage) {
            await supabase.from('whatsapp_delivery_error_logs').insert({
              message_id: messageId,
              conversation_id: cid,
              recipient_phone: cleanPhone,
              error_code: String(errorRawResponse?.code || 'SEND_FAILED'),
              error_message: errorMessage,
              raw_response: errorRawResponse,
            });
          }

          logsToInsert.push({
            campaign_id: campaignId,
            message_id: messageId,
            recipient_phone: cleanPhone,
            recipient_name: emp.name,
            status: status,
          });
        }
      }

      if (logsToInsert.length > 0) {
        const { error: logsError } = await supabase
          .from('whatsapp_message_logs')
          .insert(logsToInsert);
        if (logsError) {
          console.error('Error inserting message logs to Supabase:', logsError);
        }
      }

      // 5. Reload history, reset inputs, and update stats counts
      await get().fetchBroadcastHistory();
      await get().fetchMessageStats();
      set({ attachments: [], composerText: '' });
    } catch (err) {
      console.error('Error logging broadcast campaign:', err);
      throw err;
    } finally {
      broadcastInFlight = false;
    }
  },

  // ========================================================
  // WHATSAPP LIVE CONTROL ACTIONS
  // ========================================================
  setActiveDashboardTab: (tab) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('broadcast_dashboard_active_tab', tab);
    }
    set({ activeDashboardTab: tab });
  },
  setWhatsAppSearchQuery: (query) => set({ whatsappSearchQuery: query }),
  setIsNewContactModalOpen: (isOpen) => set({ isNewContactModalOpen: isOpen }),

  initGlobalWhatsAppRealtime: () => {
    if (get()._realtimeSubscribed) return get()._realtimeChannel;

    // Debounce bursts of events into a single refetch
    let timer = null;
    const refresh = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        get().fetchWhatsAppConversations();
        const currentCid = get().selectedConversationId;
        if (currentCid) {
          get().fetchWhatsAppMessages(currentCid);
        }
      }, 1500);
    };

    const channel = supabase
      .channel('global-whatsapp-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_messages' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_conversations' }, refresh)
      .subscribe();

    set({ _realtimeSubscribed: true, _realtimeChannel: channel });
    return channel;
  },

  cleanupGlobalWhatsAppRealtime: () => {
    const channel = get()._realtimeChannel;
    if (channel) {
      supabase.removeChannel(channel);
      set({ _realtimeSubscribed: false, _realtimeChannel: null });
    }
  },

  fetchWhatsAppConversations: async () => {
    try {
      const { data: convs, error } = await supabase
        .from('whatsapp_conversations')
        .select(`
          *,
          whatsapp_contacts (
            id,
            phone_number,
            name,
            avatar_url
          )
        `)
        .order('last_message_at', { ascending: false });

      if (error) {
        console.error('Error fetching whatsapp_conversations:', error);
        return;
      }

      set({ whatsappConversations: convs || [] });

      // Auto-select first conversation if none selected
      const currentSelected = get().selectedConversationId;
      if (!currentSelected && convs && convs.length > 0) {
        get().selectWhatsAppConversation(convs[0].id);
      }
    } catch (err) {
      console.error('Error in fetchWhatsAppConversations:', err);
    }
  },

  selectWhatsAppConversation: async (conversationId) => {
    set({ selectedConversationId: conversationId });

    // Reset unread count in DB when conversation is opened
    try {
      await supabase
        .from('whatsapp_conversations')
        .update({ unread_count: 0 })
        .eq('id', conversationId);

      // Update local state unread count
      set((state) => ({
        whatsappConversations: state.whatsappConversations.map((c) =>
          c.id === conversationId ? { ...c, unread_count: 0 } : c
        ),
      }));
    } catch (e) {
      console.error('Failed to reset unread_count:', e);
    }

    await get().fetchWhatsAppMessages(conversationId);
  },

  fetchWhatsAppMessages: async (conversationId) => {
    if (!conversationId) return;
    try {
      const { data: msgs, error } = await supabase
        .from('whatsapp_messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .order('timestamp', { ascending: true });

      if (error) {
        console.error('Error fetching whatsapp_messages:', error);
        return;
      }

      set({ whatsappMessages: msgs || [] });
    } catch (err) {
      console.error('Error in fetchWhatsAppMessages:', err);
    }
  },

  sendDirectWhatsAppMessage: async (text, mediaUrl = null) => {
    const activeCid = get().selectedConversationId;
    if (!activeCid || (!text && !mediaUrl)) return false;

    const PRODUCT_ID = import.meta.env.VITE_MAYTAPI_PRODUCT_ID;
    const PHONE_ID = import.meta.env.VITE_MAYTAPI_PHONE_ID;
    const TOKEN = import.meta.env.VITE_MAYTAPI_ACCESS_TOKEN;

    const { cleanPhone, cid } = formatWhatsAppNumber(activeCid);
    if (!cleanPhone || !cid) return false;

    const nowIso = new Date().toISOString();
    let messageId = `msg-${Date.now()}`;
    let status = 'failed';
    let errorMessage = null;
    let errorRawResponse = null;

    try {
      if (PRODUCT_ID && PHONE_ID && TOKEN) {
        const pid = String(PRODUCT_ID).trim();
        const phid = String(PHONE_ID).trim();
        const tok = String(TOKEN).trim();
        const url = `https://api.maytapi.com/api/${pid}/${phid}/sendMessage`;

        const supabasePublicBase = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
        const publicMediaUrl =
          mediaUrl && supabasePublicBase && mediaUrl.includes('/api/supabase/storage/v1/object/public/')
            ? `${supabasePublicBase}/storage/v1/object/public/${mediaUrl.split('/api/supabase/storage/v1/object/public/')[1]}`
            : mediaUrl;

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-maytapi-key': tok,
          },
          body: JSON.stringify({
            to_number: cleanPhone,
            type: publicMediaUrl ? 'media' : 'text',
            message: publicMediaUrl ? publicMediaUrl : text,
            ...(publicMediaUrl
              ? {
                  filename: decodeURIComponent(
                    publicMediaUrl.split('/').pop().split('?')[0] || 'document'
                  ),
                }
              : {}),
            ...(publicMediaUrl && text ? { text: text } : {}),
          }),
        });

        const resData = await response.json();
        // console.log('[WhatsApp Direct Send] Response:', resData);

        if (response.ok && resData.success) {
          const parsedId = resData.data?.msgId || resData.data?.id || resData.id;
          if (parsedId) messageId = String(parsedId);
          status = 'sent';
        } else {
          status = 'failed';
          errorMessage = resData.message || resData.error || `HTTP ${response.status}`;
          errorRawResponse = resData;
        }
      }

      // Save message to Supabase DB
      const newMessageRow = {
        id: messageId,
        conversation_id: activeCid,
        contact_id: activeCid,
        from_me: true,
        message_type: mediaUrl ? 'media' : 'text',
        content: text || mediaUrl,
        media_url: mediaUrl || null,
        status: status,
        ack_code: status === 'sent' ? 1 : 0,
        timestamp: nowIso,
      };

      await supabase.from('whatsapp_messages').upsert(newMessageRow, { onConflict: 'id' });

      // Safe Contact Upsert (Preserves authentic WhatsApp name and avatar)
      const { data: existingContact } = await supabase
        .from('whatsapp_contacts')
        .select('name, avatar_url')
        .eq('id', activeCid)
        .single();

      const contactUpsertData = {
        id: activeCid,
        phone_number: cleanPhone,
        updated_at: nowIso,
      };

      if (!existingContact?.name) {
        contactUpsertData.name = cleanPhone;
      }

      await supabase.from('whatsapp_contacts').upsert(contactUpsertData, { onConflict: 'id' });

      // Update Conversation Preview
      await supabase.from('whatsapp_conversations').upsert({
        id: activeCid,
        contact_id: activeCid,
        phone_id: PHONE_ID || 0,
        last_message_text: text || '[Media]',
        last_message_at: nowIso,
        updated_at: nowIso,
      }, { onConflict: 'id' });

      // If failed, insert error log into whatsapp_delivery_error_logs
      if (status === 'failed' && errorMessage) {
        await supabase.from('whatsapp_delivery_error_logs').insert({
          message_id: messageId,
          conversation_id: activeCid,
          recipient_phone: cleanPhone,
          error_code: String(errorRawResponse?.code || 'SEND_FAILED'),
          error_message: errorMessage,
          raw_response: errorRawResponse,
        });
      }

      // Optimistically append to local state
      set((state) => ({
        whatsappMessages: [...state.whatsappMessages, newMessageRow],
      }));

      await get().fetchWhatsAppConversations();
      return status === 'sent';
    } catch (err) {
      console.error('Failed to send direct WhatsApp message:', err);
      return false;
    }
  },

  startNewWhatsAppChat: async (phoneNumber, contactName) => {
    if (!phoneNumber) return;
    const { cleanPhone, cid } = formatWhatsAppNumber(phoneNumber);
    if (!cleanPhone || !cid) return;

    const nowIso = new Date().toISOString();
    const PHONE_ID = import.meta.env.VITE_MAYTAPI_PHONE_ID || 0;

    try {
      // 1. Upsert Contact
      await supabase.from('whatsapp_contacts').upsert({
        id: cid,
        phone_number: cleanPhone,
        name: contactName || cleanPhone,
        updated_at: nowIso,
      }, { onConflict: 'id' });

      // 2. Upsert Conversation
      await supabase.from('whatsapp_conversations').upsert({
        id: cid,
        contact_id: cid,
        phone_id: PHONE_ID,
        last_message_text: 'Chat started',
        last_message_at: nowIso,
        unread_count: 0,
        updated_at: nowIso,
      }, { onConflict: 'id' });

      // 3. Re-fetch conversations list & select new chat
      await get().fetchWhatsAppConversations();
      await get().selectWhatsAppConversation(cid);
      set({ isNewContactModalOpen: false });
    } catch (err) {
      console.error('Error starting new chat:', err);
    }
  },

  updateWhatsAppContact: async (cid, { name, phone_number, avatar_url } = {}) => {
    if (!cid) return;
    try {
      const nowIso = new Date().toISOString();
      const updates = { updated_at: nowIso };
      if (name !== undefined) updates.name = name.trim();
      if (phone_number !== undefined) {
        const cleanPhone = String(phone_number).replace(/\D/g, '');
        if (cleanPhone) updates.phone_number = cleanPhone;
      }
      if (avatar_url !== undefined) updates.avatar_url = avatar_url;

      const { error } = await supabase
        .from('whatsapp_contacts')
        .update(updates)
        .eq('id', cid);

      if (error) throw error;

      // Update local state immediately
      set((state) => ({
        whatsappConversations: state.whatsappConversations.map((c) => {
          if (c.id === cid || c.contact_id === cid) {
            return {
              ...c,
              whatsapp_contacts: {
                ...(c.whatsapp_contacts || {}),
                ...updates,
              },
            };
          }
          return c;
        }),
      }));

      await get().fetchWhatsAppConversations();
    } catch (err) {
      console.error('Failed to update contact:', err);
      throw err;
    }
  },

  updateWhatsAppContactName: async (cid, newName) => {
    return get().updateWhatsAppContact(cid, { name: newName });
  },

  sendSystemWhatsAppMessage: async ({ phone, text, mediaUrl = null, contactName = null }) => {
    if (!phone || (!text && !mediaUrl)) return { success: false, error: 'Phone and content required' };

    const { cleanPhone, cid } = formatWhatsAppNumber(phone);
    if (!cleanPhone || !cid) return { success: false, error: 'Invalid phone number format' };

    const PRODUCT_ID = import.meta.env.VITE_MAYTAPI_PRODUCT_ID;
    const PHONE_ID = import.meta.env.VITE_MAYTAPI_PHONE_ID;
    const TOKEN = import.meta.env.VITE_MAYTAPI_ACCESS_TOKEN || import.meta.env.VITE_MAYTAPI_TOKEN;

    const nowIso = new Date().toISOString();
    let messageId = `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    let status = 'failed';
    let errorMessage = null;
    let errorRawResponse = null;

    try {
      if (PRODUCT_ID && PHONE_ID && TOKEN) {
        const pid = String(PRODUCT_ID).trim();
        const phid = String(PHONE_ID).trim();
        const tok = String(TOKEN).trim();
        const url = `https://api.maytapi.com/api/${pid}/${phid}/sendMessage`;

        const supabasePublicBase = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
        const publicMediaUrl =
          mediaUrl && supabasePublicBase && mediaUrl.includes('/api/supabase/storage/v1/object/public/')
            ? `${supabasePublicBase}/storage/v1/object/public/${mediaUrl.split('/api/supabase/storage/v1/object/public/')[1]}`
            : mediaUrl;

        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-maytapi-key': tok,
          },
          body: JSON.stringify({
            to_number: cleanPhone,
            type: publicMediaUrl ? 'media' : 'text',
            message: publicMediaUrl ? publicMediaUrl : text,
            ...(publicMediaUrl
              ? {
                  filename: decodeURIComponent(
                    publicMediaUrl.split('/').pop().split('?')[0] || 'document'
                  ),
                }
              : {}),
            ...(publicMediaUrl && text ? { text: text } : {}),
          }),
        });

        const resData = await response.json();
        // console.log(`[WhatsApp System Send] Response for ${cleanPhone}:`, resData);

        if (response.ok && resData.success) {
          const parsedId = resData.data?.msgId || resData.data?.id || resData.id || resData.messageId;
          if (parsedId) messageId = String(parsedId);
          status = 'sent';
        } else {
          status = 'failed';
          errorMessage = resData.message || resData.error || `HTTP ${response.status} ${response.statusText}`;
          errorRawResponse = resData;
        }
      } else {
        errorMessage = 'Maytapi API credentials not configured in .env';
      }

      // 1. Safe Contact Upsert - preserve existing name if already present in DB
      const { data: existingContact } = await supabase
        .from('whatsapp_contacts')
        .select('name')
        .eq('id', cid)
        .maybeSingle();

      const contactUpsertData = {
        id: cid,
        phone_number: cleanPhone,
        updated_at: nowIso,
      };

      // Only set name if contact does not exist yet or has no saved name
      if (!existingContact?.name) {
        contactUpsertData.name = contactName || cleanPhone;
      }

      await supabase.from('whatsapp_contacts').upsert(contactUpsertData, { onConflict: 'id' });

      // 2. Upsert Conversation Thread
      await supabase.from('whatsapp_conversations').upsert({
        id: cid,
        contact_id: cid,
        phone_id: PHONE_ID || 0,
        last_message_text: text || '[Media]',
        last_message_at: nowIso,
        updated_at: nowIso,
      }, { onConflict: 'id' });

      // 3. Upsert Message Record
      const newMessageRow = {
        id: messageId,
        conversation_id: cid,
        contact_id: cid,
        from_me: true,
        message_type: mediaUrl ? 'media' : 'text',
        content: text || mediaUrl,
        media_url: mediaUrl || null,
        status: status,
        ack_code: status === 'sent' ? 1 : 0,
        timestamp: nowIso,
      };

      await supabase.from('whatsapp_messages').upsert(newMessageRow, { onConflict: 'id' });

      // 4. Log Error if failed
      if (status === 'failed' && errorMessage) {
        await supabase.from('whatsapp_delivery_error_logs').insert({
          message_id: messageId,
          conversation_id: cid,
          recipient_phone: cleanPhone,
          error_code: String(errorRawResponse?.code || 'SEND_FAILED'),
          error_message: errorMessage,
          raw_response: errorRawResponse,
        });
      }

      // Refresh conversations list UI in live dashboard
      await get().fetchWhatsAppConversations();

      return { success: status === 'sent', error: errorMessage };
    } catch (err) {
      console.error('Failed in sendSystemWhatsAppMessage:', err);
      return { success: false, error: err.message };
    }
  },
}))
