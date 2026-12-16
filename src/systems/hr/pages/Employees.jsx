import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  Users, UserPlus, Search, Eye, Edit, Trash2, X, Save, XCircle, Sparkles,
  Filter, Upload, Image, File, User, CreditCard, BookOpen, FileText,
  ExternalLink, ChevronLeft, ChevronRight, Printer, Download, CheckCircle2,
  AlertCircle, Clock, Store, ChevronDown, Activity, Check, RotateCcw,
  UserX, Zap, Building, Phone, Calendar, ShieldCheck
} from 'lucide-react'
import toast from 'react-hot-toast'
import { showConfirm, showPrompt } from '../../../context/DialogContext'
import { supabase } from '../lib/supabase'
import { scopeQueryToUserShops, getUserAssignedShops, isApexAdmin, getPagePermission } from '../../../utils/permissionUtils'
import { useAuth } from '../../../context/AuthContext'
import { LEGACY_PLACE_SHOP, resolvePlaceFromShop as resolvePlaceFromShopRows } from '../../../utils/shopLocation'

// Storage bucket name
const STORAGE_BUCKET = 'HR_System_employee_documents'

const resolveDeviceStore = (log, devices = []) => {
























































  
  if (!log) return '';
  const serial = (log.serial_number || log.serialNo || '').toString().trim();
  if (serial && serial !== '-' && serial !== 'ALL') {
    const dev = devices.find(d => d.serial.toLowerCase() === serial.toLowerCase());
    if (dev) return dev.name;
  }
  return log.store_name || log.shop_name || log.device_name || log.device_location || '';
};

const formatVerifierLabel = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  return /^\d+$/.test(s) ? `Emp ID: ${s}` : s;
};

export default function EmployeeManagement() {
  const { user: authUser } = useAuth()
  const canModify = getPagePermission(authUser, 'hr', 'Employees').canModify
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [showEditPanel, setShowEditPanel] = useState(false) // Changed from showEditModal
  const [editingEmployee, setEditingEmployee] = useState(null)
  const [selectedEmployee, setSelectedEmployee] = useState(null)
  const [showDetailsModal, setShowDetailsModal] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [editFormData, setEditFormData] = useState({})
  const [joiningCompanies, setJoiningCompanies] = useState([])
  const [shopFilter, setShopFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [shopSearchInput, setShopSearchInput] = useState('')
  const [isShopDropdownOpen, setIsShopDropdownOpen] = useState(false)
  const shopDropdownRef = useRef(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [activeTab, setActiveTab] = useState('all') // 'all' | 'action'


  // File preview states for add form
  const [filePreviews, setFilePreviews] = useState({
    aadharFront: null,
    aadharBack: null,
    candidatePhoto: null,
    panCard: null,
    bankPassbook: null,
    resume: null
  })

  // File preview states for edit panel
  const [editFilePreviews, setEditFilePreviews] = useState({
    aadharFront: null,
    aadharBack: null,
    candidatePhoto: null,
    panCard: null,
    bankPassbook: null,
    resume: null
  })

  const [formData, setFormData] = useState({
    employee_id: '',
    indent_no: '',
    name_as_per_aadhar: '',
    father_name: '',
    dob: '',
    gender: '',
    mobile_no: '',
    candidate_email: '',
    family_mobile_no: '',
    date_of_joining: '',
    joining_place: '',
    designation: '',
    salary: '',
    joining_company_name: '',
    mode_of_attendance: 'Biometric',
    status: 'Active',
    aadhar_no: '',
    current_account_no: '',
    ifsc_code: '',
    branch_name: '',
    payment_mode: 'Bank Transfer',
    beneficiary_name: '',
    aadharFront: null,
    aadharBack: null,
    candidatePhoto: null,
    panCard: null,
    bankPassbook: null,
    resume: null
  })

  // Sample data for auto-fill
  const sampleEmployees = [
    {
      name_as_per_aadhar: 'Rajesh Kumar',
      father_name: 'Suresh Kumar',
      dob: '1990-05-15',
      gender: 'Male',
      mobile_no: '9876543210',
      candidate_email: 'rajesh.kumar@example.com',
      family_mobile_no: '9876543211',
      date_of_joining: '2023-01-15',
      joining_place: 'Mumbai',
      designation: 'Senior Software Engineer',
      salary: '85000',
      joining_company_name: 'Tech Solutions Pvt Ltd',
      mode_of_attendance: 'Biometric',
      aadhar_no: '123456789012',
      current_account_no: 'ACC123456789',
      ifsc_code: 'SBIN0012345',
      branch_name: 'Andheri East',
      payment_mode: 'Bank Transfer'
    },
    {
      name_as_per_aadhar: 'Priya Sharma',
      father_name: 'Rajesh Sharma',
      dob: '1988-08-20',
      gender: 'Female',
      mobile_no: '9876543212',
      candidate_email: 'priya.sharma@example.com',
      family_mobile_no: '9876543213',
      date_of_joining: '2022-06-10',
      joining_place: 'Delhi',
      designation: 'HR Manager',
      salary: '75000',
      joining_company_name: 'HR Solutions Inc',
      mode_of_attendance: 'Biometric',
      aadhar_no: '234567890123',
      current_account_no: 'ACC234567890',
      ifsc_code: 'HDFC0012345',
      branch_name: 'Connaught Place',
      payment_mode: 'Bank Transfer'
    }
  ]

  let autoFillIndex = 0

  // Upload document to Supabase Storage
  const uploadDocument = async (employeeId, documentType, file) => {
    if (!file) return null

    try {
      const fileExt = file.name.split('.').pop()
      const fileName = `${documentType}/${employeeId}_${Date.now()}.${fileExt}`

      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(fileName, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: file.type
        })

      if (error) throw error

      const { data: urlData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(fileName)

      return urlData.publicUrl
    } catch (error) {
      console.error(`Error uploading ${documentType}:`, error)
      throw error
    }
  }

  // Upload all documents for an employee
  const uploadEmployeeDocuments = async (employeeId, files) => {
    const uploadedUrls = {}

    const documentMap = {
      aadharFront: 'aadhar_front',
      aadharBack: 'aadhar_back',
      candidatePhoto: 'candidate_photo',
      panCard: 'pan_card',
      bankPassbook: 'bank_passbook',
      resume: 'resume'
    }

    for (const [key, type] of Object.entries(documentMap)) {
      if (files[key] && files[key] instanceof window.File) {
        const url = await uploadDocument(employeeId, type, files[key])
        uploadedUrls[key] = url
      }
    }

    return uploadedUrls
  }

  // Fetch employees and companies from Supabase
  useEffect(() => {
    fetchEmployees()
    fetchJoiningCompanies()
  }, [])

  useEffect(() => {
    if (showForm || showEditPanel) {
      fetchJoiningCompanies()
    }
  }, [showForm, showEditPanel])

  // Click outside handler to close the searchable shop dropdown
  useEffect(() => {
    function handleClickOutside(event) {
      if (shopDropdownRef.current && !shopDropdownRef.current.contains(event.target)) {
        setIsShopDropdownOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [shopDropdownRef])

  const fetchJoiningCompanies = async () => {
    try {
      const { data, error } = await supabase
        .from('shop')
        .select('*')
        .order('shop_name', { ascending: true })

      if (error) throw error
      // Format object to have company_name for backwards compatibility alongside shop_name
      const formatted = (data || []).map(d => ({
        id: d.id,
        company_name: d.shop_name,
        shop_name: d.shop_name,
        full_name: d.full_name || '',
        location: (d.location || '').toString().trim(),
        address: d.address || ''
      }))
      setJoiningCompanies(formatted)
    } catch (error) {
      console.error('Error fetching joining companies from shop table:', error)
    }
  }

  // Joining place is derived from the selected shop (Master Setting shop table)
  const resolvePlaceFromShop = (shopName) => resolvePlaceFromShopRows(shopName, joiningCompanies);

  // Shop filter options: superadmin sees all; everyone else (incl. HOD) only assigned shops
  // Source of truth = users table (shop_name + user_access); localStorage cache can be stale/overwritten by other systems
  const [dbAssignedShops, setDbAssignedShops] = useState(null)
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const cached = getUserAssignedShops(null, { strict: true })
        const id = localStorage.getItem('user-id') || ''
        const name = localStorage.getItem('user-name') || ''
        let q = supabase.from('users').select('shop_name, user_access')
        q = id ? q.eq('id', id) : q.eq('user_name', name)
        const { data } = await q.maybeSingle()
        if (!alive) return
        if (data) {
          const list = [data.shop_name, data.user_access]
            .flatMap(v => String(v || '').split(','))
            .map(s => s.trim()).filter(Boolean)
          setDbAssignedShops([...new Set([...list, ...cached])])
        } else {
          setDbAssignedShops(cached)
        }
      } catch {
        if (alive) setDbAssignedShops(getUserAssignedShops(null, { strict: true }))
      }
    })()
    return () => { alive = false }
  }, [])

  const filterShopOptions = useMemo(() => {
    if (isApexAdmin()) return joiningCompanies
    const source = dbAssignedShops ?? getUserAssignedShops(null, { strict: true })
    const allowed = new Set(source.map(s => s.trim().toLowerCase()))
    if (allowed.has('all')) return joiningCompanies
    return joiningCompanies.filter(c => allowed.has((c.company_name || '').trim().toLowerCase()))
  }, [joiningCompanies, dbAssignedShops])

  const resolveShopFromPlace = (placeName) => {
    if (!placeName) return '';
    const clean = placeName.trim().toUpperCase();
    const matched = joiningCompanies.find(c =>
      (c.shop_name && c.shop_name.toUpperCase() === clean) ||
      (c.location && c.location.toUpperCase() === clean)
    );
    if (matched && matched.shop_name) return matched.shop_name;
    return LEGACY_PLACE_SHOP[clean] || clean;
  };

  const fetchEmployees = async () => {
    try {
      setLoading(true)
      const mappedList = []

      // Fetch all 4 independent datasets in parallel instead of sequentially
      let empQuery = supabase
        .from('hr_management_employees')
        .select('id, employee_id, name_as_per_aadhar, mobile_no, date_of_joining, joining_place, designation, joining_company_name, status')
        .order('created_at', { ascending: false });

      empQuery = scopeQueryToUserShops(empQuery, 'joining_company_name');

      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      const sevenDaysAgoStr = sevenDaysAgo.toISOString().split('T')[0];

      const [empRes, logsRes, shopRes, usersRes] = await Promise.all([
        empQuery,
        supabase
          .from('hr_attendance')
          .select('employee_id, store_id, attendance_date, shop(shop_name, device_serial)')
          .gte('attendance_date', sevenDaysAgoStr)
          .order('attendance_date', { ascending: false }),
        supabase
          .from('shop')
          .select('shop_name, device_serial')
          .not('device_serial', 'is', null)
          .neq('device_serial', ''),
        supabase.from("users").select("employee_id, user_name, status"),
      ]);

      const { data: hrData, error: hrError } = empRes;
      const { data: latestLogs, error: logsErr } = logsRes;

      if (logsErr) {
        console.warn('Could not fetch attendance logs for transfer check:', logsErr);
      }

      // Machine serial -> shop name, from the shop table
      const { data: shopRows } = shopRes;
      const shopDevices = (shopRows || []).map(s => ({ name: s.shop_name, serial: s.device_serial.trim() }));

      // Build map of employee_id -> last punched store name
      const lastPunchStoreMap = {};
      if (latestLogs && latestLogs.length > 0) {
        latestLogs.forEach(log => {
          if (log && log.employee_id) {
            const empKey = log.employee_id.toString().trim().toLowerCase();
            const logStore = resolveDeviceStore(log, shopDevices);
            if (!lastPunchStoreMap[empKey] && logStore) {
              lastPunchStoreMap[empKey] = logStore.toString().trim();
            }
          }
        });
      }

      // Active / Inactive status comes from Master Setting (users table), matched by employee id
      const { data: userStatusRows } = usersRes;
      const userStatusById = {};
      const userStatusByName = {};
      (userStatusRows || []).forEach((u) => {
        const st = (u.status || "active").toString().toLowerCase().trim() === "inactive" ? "Inactive" : "Active";
        if (u.employee_id) userStatusById[u.employee_id.toString().trim().toLowerCase()] = st;
        // Name fallback only for legacy users not linked to any employee id
        if (u.user_name && !u.employee_id) userStatusByName[u.user_name.toString().trim().toLowerCase()] = st;
      });

      if (hrData && hrData.length > 0) {
        hrData.forEach(emp => {
          const details = emp.HR_SYSTEM_employee_data || {}
          const empId = emp.employee_id || details.employee_id
          const name = emp.name_as_per_aadhar || details.name_as_per_aadhar

          const assignedPlace = (emp.joining_place || details.joining_place || '').toString().trim();
          const assignedShop = (emp.joining_company_name || details.joining_company_name || '').toString().trim();
          const empKey = empId ? empId.toString().trim().toLowerCase() : '';
          const lastPunchStore = lastPunchStoreMap[empKey] || '';

          // Determine transferred shop: compare last punch store with both assigned shop name and work location
          let transferredShop = 'Not Transferred';
          if (lastPunchStore) {
            const pLower = lastPunchStore.toLowerCase();
            const shopLower = assignedShop.toLowerCase();
            const placeLower = assignedPlace.toLowerCase();

            // If the last punch store doesn't match either assigned shop name OR assigned work location (and both aren't substring matches)
            const isMatchShop = shopLower && (pLower === shopLower || pLower.includes(shopLower) || shopLower.includes(pLower));
            const isMatchPlace = placeLower && (pLower === placeLower || pLower.includes(placeLower) || placeLower.includes(pLower));

            if (!isMatchShop && !isMatchPlace) {
              transferredShop = lastPunchStore;
            }
          }

          mappedList.push({
            id: emp.id,
            employee_id: empId || '',
            indent_no: emp.indent_no || details.indent_no || '',
            name_as_per_aadhar: name || '',
            father_name: emp.father_name || details.father_name || '',
            dob: emp.dob || details.dob || '',
            gender: emp.gender || details.gender || '',
            mobile_no: emp.mobile_no || details.mobile_no || '',
            candidate_email: emp.candidate_email || details.candidate_email || '',
            family_mobile_no: emp.family_mobile_no || details.family_mobile_no || '',
            date_of_joining: emp.date_of_joining || details.date_of_joining || '',
            joining_place: emp.joining_place || details.joining_place || '',
            designation: emp.designation || details.designation || '',
            salary: emp.salary ?? details.salary ?? '',
            joining_company_name: emp.joining_company_name || details.joining_company_name || '',
            transferred_shop: transferredShop,
            mode_of_attendance: emp.mode_of_attendance || details.mode_of_attendance || 'Biometric',
            status: emp.status || emp.employee_status || emp.Employee_status || details.status || 'Active',
            aadhar_no: emp.aadhar_no || details.aadhar_no || '',
            current_account_no: emp.current_account_no || details.current_account_no || '',
            ifsc_code: emp.ifsc_code || details.ifsc_code || '',
            branch_name: emp.branch_name || details.branch_name || '',
            payment_mode: emp.payment_mode || details.payment_mode || 'Bank Transfer',
            beneficiary_name: emp.beneficiary_name || details.beneficiary_name || '',
            aadhar_front_image: emp.aadhar_front_image || details.aadhar_front_image || null,
            aadhar_back_image: emp.aadhar_back_image || details.aadhar_back_image || null,
            candidate_photo: emp.candidate_photo || details.candidate_photo || null,
            pan_card_image: emp.pan_card_image || details.pan_card_image || null,
            bank_passbook_image: emp.bank_passbook_image || details.bank_passbook_image || null,
            resume_url: emp.resume_url || details.resume_url || null,
            created_at: emp.created_at || details.created_at,
            updated_at: emp.updated_at || details.updated_at || null,
            user_status: userStatusById[(empId || "").toString().trim().toLowerCase()]
              || userStatusByName[(name || "").toString().trim().toLowerCase()]
              || 'No Account',
            verification_status: emp.verification_status || 'Pending',
            verified_by: emp.verified_by || '',
            verified_by_emp_id: emp.verified_by_emp_id || '',
            verified_at: emp.verified_at || null,
            verification_remarks: emp.verification_remarks || '',
            _raw: emp
          })
        })
      }

      setEmployees(mappedList)
    } catch (error) {
      console.error('Error fetching employees:', error)
      toast.error('Error fetching employees: ' + error.message)
    } finally {
      setLoading(false)
    }
  }

  const filteredEmployees = employees.filter(emp => {
    const matchesSearch = searchTerm === '' ||
      emp.name_as_per_aadhar?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.employee_id?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.designation?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.joining_company_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.mobile_no?.includes(searchTerm)

    const matchesShop = shopFilter === '' || emp.joining_company_name === shopFilter
    const matchesTab = activeTab === 'all' || emp.verification_status === 'Pending'

    const matchesStatus = statusFilter === '' || emp.user_status === statusFilter

    return matchesSearch && matchesShop && matchesTab && matchesStatus;
  })

  const pendingCount = employees.filter(e => e.verification_status === 'Pending').length

  const handleVerification = async (emp, newStatus) => {
    let remarks = null
    if (newStatus === 'Rejected' || newStatus === 'Unverified') {
      remarks = await showPrompt({
        title: 'Unverify Employee',
        message: `Please specify the reason for marking ${emp.name_as_per_aadhar} as unverified:`,
        placeholder: 'e.g. Incomplete KYC, invalid document, mismatched name...',
        confirmText: 'Confirm Unverified',
        type: 'danger'
      })
      if (remarks === null) return
    } else {
      const confirmed = await showConfirm({
        title: 'Office Verification',
        message: `Mark ${emp.name_as_per_aadhar} (ID: ${emp.employee_id}) as Office Verified?`,
        confirmText: 'Verify Employee',
        type: 'success'
      })
      if (!confirmed) return
    }
    // Resolve verifier Employee ID from current logged-in user account
    let verifierEmpId = (authUser?.employee_id || '').toString().trim()
    if (!verifierEmpId && typeof localStorage !== 'undefined') {
      verifierEmpId = (localStorage.getItem('employee_id') || '').trim()
    }
    if (!verifierEmpId && authUser?.id) {
      try {
        const { data: u } = await supabase
          .from('users')
          .select('employee_id')
          .eq('id', authUser.id)
          .maybeSingle()
        if (u?.employee_id) verifierEmpId = u.employee_id.toString().trim()
      } catch (e) {
        console.warn('Could not fetch verifier employee_id:', e)
      }
    }
    if (!verifierEmpId) {
      verifierEmpId = authUser?.user_name || 'Admin'
    }

    const payload = {
      verification_status: newStatus === 'Unverified' ? 'Rejected' : newStatus,
      verified_by: verifierEmpId,
      verified_by_emp_id: verifierEmpId,
      verified_at: new Date().toISOString(),
      verification_remarks: remarks
    }

    let { error } = await supabase
      .from('hr_management_employees')
      .update(payload)
      .eq('id', emp.id)

    // Resilient fallback if verified_by_emp_id column is not yet present in Supabase table
    if (error && error.message && error.message.includes('verified_by_emp_id')) {
      const fallbackPayload = {
        verification_status: newStatus === 'Unverified' ? 'Rejected' : newStatus,
        verified_by: verifierEmpId,
        verified_at: new Date().toISOString(),
        verification_remarks: remarks
      }
      const res = await supabase
        .from('hr_management_employees')
        .update(fallbackPayload)
        .eq('id', emp.id)
      error = res.error
    }
    if (error) {
      toast.error('Could not update verification: ' + error.message)
      return
    }
    toast.success(newStatus === 'Verified' ? `${emp.name_as_per_aadhar} verified successfully!` : `${emp.name_as_per_aadhar} marked as Unverified.`)
    await fetchEmployees()
  }

  const pageSize = 15;
  const totalPages = Math.ceil(filteredEmployees.length / pageSize);
  const activePage = Math.min(currentPage, Math.max(1, totalPages));
  const paginatedEmployees = filteredEmployees.slice((activePage - 1) * pageSize, activePage * pageSize);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, shopFilter, statusFilter, activeTab]);

  const renderPagination = () => {
    if (totalPages <= 1) return null;
    return (
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-slate-50/80 border-t border-slate-200/80 text-xs font-sans">
        <div className="text-slate-500 font-medium">
          Showing <span className="font-semibold text-slate-800 font-mono">{(activePage - 1) * pageSize + 1}</span> to <span className="font-semibold text-slate-800 font-mono">{Math.min(activePage * pageSize, filteredEmployees.length)}</span> of <span className="font-semibold text-slate-800 font-mono">{filteredEmployees.length}</span> employees
        </div>
        <div className="flex items-center gap-1.5">
          <button
            disabled={activePage === 1}
            type="button"
            onClick={() => setCurrentPage(activePage - 1)}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-xs font-semibold rounded-lg shadow-2xs cursor-pointer"
          >
            <ChevronLeft size={13} />
            <span>Previous</span>
          </button>
          <div className="flex items-center gap-1">
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter(page => page === 1 || page === totalPages || Math.abs(page - activePage) <= 1)
              .map((page, index, arr) => {
                const showEllipsis = index > 0 && page - arr[index - 1] > 1;
                return (
                  <React.Fragment key={page}>
                    {showEllipsis && <span className="text-slate-400 px-1 font-bold">...</span>}
                    <button
                      onClick={() => setCurrentPage(page)}
                      type="button"
                      className={`min-w-8 h-8 px-2 flex items-center justify-center font-bold font-mono text-xs rounded-lg transition-colors cursor-pointer ${
                        activePage === page
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'bg-white border border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      {page}
                    </button>
                  </React.Fragment>
                );
              })}
          </div>
          <button
            disabled={activePage === totalPages}
            type="button"
            onClick={() => setCurrentPage(activePage + 1)}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-xs font-semibold rounded-lg shadow-2xs cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight size={13} />
          </button>
        </div>
      </div>
    );
  };

  const addFormEmployeeIdExists = formData.employee_id ? employees.some(emp => emp.employee_id === formData.employee_id) : false;
  const editFormEmployeeIdExists = editFormData.employee_id && editingEmployee ? employees.some(emp => emp.employee_id === editFormData.employee_id && emp.id !== editingEmployee.id) : false;


  const handleInputChange = (e) => {
    let { name, value } = e.target
    if (['name_as_per_aadhar', 'father_name', 'joining_place', 'branch_name', 'beneficiary_name', 'ifsc_code'].includes(name)) {
      value = value.toUpperCase()
    }
    if (name === 'aadhar_no') {
      value = value.replace(/\D/g, '').slice(0, 16)
    }
    if (name === 'current_account_no') {
      value = value.replace(/\D/g, '')
    }
    if (['mobile_no', 'family_mobile_no'].includes(name)) {
      value = value.replace(/\D/g, '').slice(0, 10)
    }
    setFormData(prev => {
      const updated = { ...prev, [name]: value }
      if (name === 'joining_company_name') {
        updated.joining_place = resolvePlaceFromShop(value)
      }
      return updated
    })
  }

  const handleEditInputChange = (e) => {
    let { name, value } = e.target
    if (['name_as_per_aadhar', 'father_name', 'joining_place', 'branch_name', 'beneficiary_name', 'ifsc_code'].includes(name)) {
      value = value.toUpperCase()
    }
    if (name === 'aadhar_no') {
      value = value.replace(/\D/g, '').slice(0, 16)
    }
    if (name === 'current_account_no') {
      value = value.replace(/\D/g, '')
    }
    if (['mobile_no', 'family_mobile_no'].includes(name)) {
      value = value.replace(/\D/g, '').slice(0, 10)
    }
    setEditFormData(prev => {
      const updated = { ...prev, [name]: value }
      if (name === 'joining_company_name') {
        updated.joining_place = resolvePlaceFromShop(value)
      }
      return updated
    })
  }

  // Handle file change in add form
  const handleFileChange = (e, fieldName) => {
    const file = e.target.files[0]
    if (!file) return

    const validTypes = ['image/jpeg', 'image/png', 'image/jpg', 'application/pdf']
    if (!validTypes.includes(file.type)) {
      toast.error('Please upload a valid image (JPEG, PNG) or PDF file')
      return
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size should be less than 5MB')
      return
    }

    const previewUrl = URL.createObjectURL(file)

    setFormData(prev => ({ ...prev, [fieldName]: file }))
    setFilePreviews(prev => ({ ...prev, [fieldName]: previewUrl }))
  }

  // Remove file in add form
  const handleRemoveFile = (fieldName) => {
    setFormData(prev => ({ ...prev, [fieldName]: null }))
    setFilePreviews(prev => ({ ...prev, [fieldName]: null }))
  }

  // Handle file change in edit panel
  const handleEditFileChange = (e, fieldName) => {
    const file = e.target.files[0]
    if (!file) return

    const validTypes = ['image/jpeg', 'image/png', 'image/jpg', 'application/pdf']
    if (!validTypes.includes(file.type)) {
      toast.error('Please upload a valid image (JPEG, PNG) or PDF file')
      return
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size should be less than 5MB')
      return
    }

    const previewUrl = URL.createObjectURL(file)

    setEditFormData(prev => ({ ...prev, [fieldName]: file }))
    setEditFilePreviews(prev => ({ ...prev, [fieldName]: previewUrl }))
  }

  // Remove file in edit panel
  const handleEditRemoveFile = (fieldName) => {
    setEditFormData(prev => ({ ...prev, [fieldName]: null }))
    setEditFilePreviews(prev => ({ ...prev, [fieldName]: null }))
  }

  const autoFillForm = () => {
    const sample = sampleEmployees[autoFillIndex % sampleEmployees.length]
    autoFillIndex++

    setFormData({
      employee_id: `EMP${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`,
      indent_no: `IND${Math.floor(Math.random() * 10000)}`,
      name_as_per_aadhar: sample.name_as_per_aadhar,
      father_name: sample.father_name,
      dob: sample.dob,
      gender: sample.gender,
      mobile_no: sample.mobile_no,
      candidate_email: sample.candidate_email,
      family_mobile_no: sample.family_mobile_no,
      date_of_joining: sample.date_of_joining,
      joining_place: sample.joining_place,
      designation: sample.designation,
      salary: sample.salary,
      joining_company_name: sample.joining_company_name,
      mode_of_attendance: sample.mode_of_attendance,
      aadhar_no: sample.aadhar_no,
      current_account_no: sample.current_account_no,
      ifsc_code: sample.ifsc_code,
      branch_name: sample.branch_name,
      payment_mode: sample.payment_mode,
      aadharFront: null,
      aadharBack: null,
      candidatePhoto: null,
      panCard: null,
      bankPassbook: null,
      resume: null
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setUploading(true)

    try {
      const { data: existingHr } = await supabase
        .from('hr_management_employees')
        .select('employee_id')
        .eq('employee_id', formData.employee_id)
        .maybeSingle()

      if (existingHr) {
        toast.error(`Employee ID ${formData.employee_id} already exists! Please use a different ID.`)
        setSaving(false)
        setUploading(false)
        return
      }

      const files = {
        aadharFront: formData.aadharFront,
        aadharBack: formData.aadharBack,
        candidatePhoto: formData.candidatePhoto,
        panCard: formData.panCard,
        bankPassbook: formData.bankPassbook,
        resume: formData.resume
      }

      const uploadedUrls = await uploadEmployeeDocuments(formData.employee_id, files)

      const employeeData = {
        employee_id: formData.employee_id,
        indent_no: formData.indent_no || null,
        name_as_per_aadhar: formData.name_as_per_aadhar,
        father_name: formData.father_name || "",
        dob: formData.dob || new Date().toISOString().split('T')[0],
        gender: formData.gender || 'Male',
        mobile_no: formData.mobile_no || "",
        candidate_email: formData.candidate_email || null,
        family_mobile_no: formData.family_mobile_no || null,
        date_of_joining: formData.date_of_joining || new Date().toISOString().split('T')[0],
        joining_place: formData.joining_place || "",
        designation: formData.designation || "",
        salary: formData.salary ? parseFloat(formData.salary) : null,
        joining_company_name: formData.joining_company_name || null,
        mode_of_attendance: formData.mode_of_attendance || 'Biometric',
        aadhar_no: formData.aadhar_no || "",
        current_account_no: formData.current_account_no || "",
        ifsc_code: formData.ifsc_code || "",
        branch_name: formData.branch_name || "",
        payment_mode: formData.payment_mode || 'Bank Transfer',
        beneficiary_name: formData.beneficiary_name || null,
        status: formData.status || 'Active',
        aadhar_front_image: uploadedUrls.aadharFront || "",
        aadhar_back_image: uploadedUrls.aadharBack || "",
        candidate_photo: uploadedUrls.candidatePhoto || "",
        pan_card_image: uploadedUrls.panCard || null,
        bank_passbook_image: uploadedUrls.bankPassbook || null,
        resume_url: uploadedUrls.resume || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }

      // Save exclusively to hr_management_employees table
      const { data: newHrEmp, error: hrError } = await supabase
        .from('hr_management_employees')
        .insert([employeeData])
        .select()
        .maybeSingle()

      if (hrError) {
        console.error('Error inserting to hr_management_employees:', hrError)
        throw hrError
      }

      // Sync created user if matching user exists in users table
      try {
        const empIdStr = (formData.employee_id || '').toString().trim();
        const empNameStr = (formData.name_as_per_aadhar || '').toString().trim();
        const desigLower = (formData.designation || '').toLowerCase().trim();
        let targetRole = 'User';
        if (desigLower === 'manager') targetRole = 'Manager';
        else if (desigLower === 'hod') targetRole = 'HOD';
        else if (desigLower === 'admin') targetRole = 'Admin';
        else targetRole = 'User';

        let targetUser = null;
        if (empIdStr) {
          const { data: uByEmp } = await supabase
            .from('users')
            .select('id')
            .eq('employee_id', empIdStr)
            .maybeSingle();
          if (uByEmp) targetUser = uByEmp;
        }

        if (!targetUser && empNameStr) {
          const { data: allUsers } = await supabase.from('users').select('id, user_name');
          if (allUsers && allUsers.length > 0) {
            const eClean = empNameStr.toLowerCase().replace(/[^a-z0-9]/g, '');
            targetUser = allUsers.find(u => {
              const uNameClean = (u.user_name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              return uNameClean && eClean && (uNameClean === eClean || uNameClean.startsWith(eClean) || eClean.startsWith(uNameClean));
            });
          }
        }

        if (targetUser) {
          const uPayload = {
            role: targetRole,
            shop_name: formData.joining_company_name || null,
            status: (formData.status || 'Active').toLowerCase() === 'inactive' ? 'inactive' : 'active'
          };
          if (formData.mobile_no) {
            uPayload.number = formData.mobile_no.toString().trim();
          }
          if (empIdStr) uPayload.employee_id = empIdStr;
          await supabase.from('users').update(uPayload).eq('id', targetUser.id);
        }
      } catch (uSyncErr) {
        console.warn('Could not sync new HR employee to users table:', uSyncErr);
      }

      await fetchEmployees()
      toast.success(`Employee added successfully! ID: ${formData.employee_id}`)
      resetForm()
      setShowForm(false)
    } catch (error) {
      console.error('Error saving employee:', error)
      toast.error('Error saving employee: ' + error.message)
    } finally {
      setSaving(false)
      setUploading(false)
    }
  }

  const handleUpdate = async () => {
    setSaving(true)
    setUploading(true)

    try {
      let currentEmployee = editingEmployee || {}

      const files = {
        aadharFront: editFormData.aadharFront,
        aadharBack: editFormData.aadharBack,
        candidatePhoto: editFormData.candidatePhoto,
        panCard: editFormData.panCard,
        bankPassbook: editFormData.bankPassbook,
        resume: editFormData.resume
      }

      const uploadedUrls = await uploadEmployeeDocuments(editFormData.employee_id, files)

      const updateData = {
        employee_id: editFormData.employee_id,
        name_as_per_aadhar: editFormData.name_as_per_aadhar,
        date_of_joining: editFormData.date_of_joining,
        mobile_no: editFormData.mobile_no,
        father_name: editFormData.father_name || "",
        joining_place: editFormData.joining_place,
        designation: editFormData.designation,
        salary: editFormData.salary ? parseFloat(editFormData.salary) : null,
        candidate_email: editFormData.candidate_email || null,
        dob: editFormData.dob,
        gender: editFormData.gender,
        current_account_no: editFormData.current_account_no,
        ifsc_code: editFormData.ifsc_code,
        branch_name: editFormData.branch_name,
        payment_mode: editFormData.payment_mode,
        beneficiary_name: editFormData.beneficiary_name || null,
        mode_of_attendance: editFormData.mode_of_attendance,
        aadhar_no: editFormData.aadhar_no,
        family_mobile_no: editFormData.family_mobile_no || null,
        joining_company_name: editFormData.joining_company_name || null,
        status: editFormData.status || 'Active',
        updated_at: new Date().toISOString(),
        aadhar_front_image: uploadedUrls.aadharFront || currentEmployee.aadhar_front_image || "",
        aadhar_back_image: uploadedUrls.aadharBack || currentEmployee.aadhar_back_image || "",
        candidate_photo: uploadedUrls.candidatePhoto || currentEmployee.candidate_photo || "",
        pan_card_image: uploadedUrls.panCard || currentEmployee.pan_card_image || null,
        bank_passbook_image: uploadedUrls.bankPassbook || currentEmployee.bank_passbook_image || null,
        resume_url: uploadedUrls.resume || currentEmployee.resume_url || null
      }

      const { error: hrUpdateErr } = await supabase
        .from('hr_management_employees')
        .update(updateData)
        .eq('id', editingEmployee.id)

      if (hrUpdateErr) throw hrUpdateErr

      // Sync updated shop_name, mobile number & status back to users table (Master Settings / User & Permission)
      try {
        const empIdStr = (editFormData.employee_id || editingEmployee?.employee_id || '').toString().trim();
        const empNameStr = (editFormData.name_as_per_aadhar || editingEmployee?.name_as_per_aadhar || '').toString().trim();
        const oldMobileStr = (editingEmployee?.mobile_no || '').toString().trim();
        const newMobileStr = (editFormData.mobile_no !== undefined ? editFormData.mobile_no : editingEmployee?.mobile_no || '').toString().trim();
        const newShopName = editFormData.joining_company_name !== undefined ? editFormData.joining_company_name : (editingEmployee?.joining_company_name || null);
        const newStatus = (editFormData.status || editingEmployee?.status || 'Active').toLowerCase();

        const { data: allUsers } = await supabase
          .from('users')
          .select('id, user_name, employee_id, number');

        let targetUser = null;

        if (allUsers && allUsers.length > 0) {
          // 1. Match by employee_id
          if (empIdStr) {
            targetUser = allUsers.find(u => u.employee_id && String(u.employee_id).trim().toLowerCase() === empIdStr.toLowerCase());
          }

          // 2. Match by old or new mobile number
          if (!targetUser && (oldMobileStr || newMobileStr)) {
            const cleanOldMob = oldMobileStr.replace(/[^0-9]/g, '');
            const cleanNewMob = newMobileStr.replace(/[^0-9]/g, '');
            targetUser = allUsers.find(u => {
              const uNum = String(u.number || '').replace(/[^0-9]/g, '');
              return uNum && ((cleanOldMob && uNum === cleanOldMob) || (cleanNewMob && uNum === cleanNewMob));
            });
          }

          // 3. Fallback match by name
          if (!targetUser && empNameStr) {
            const eClean = empNameStr.toLowerCase().replace(/[^a-z0-9]/g, '');
            targetUser = allUsers.find(u => {
              const uNameClean = (u.user_name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              return uNameClean && eClean && (uNameClean === eClean || uNameClean.includes(eClean) || eClean.includes(uNameClean));
            });
          }
        }

        if (targetUser) {
          const desigVal = (editFormData.designation || editingEmployee?.designation || 'User').toString().trim();
          let targetRole = 'User';
          if (desigVal.toLowerCase() === 'manager') targetRole = 'Manager';
          else if (desigVal.toLowerCase() === 'hod') targetRole = 'HOD';
          else if (desigVal.toLowerCase() === 'admin') targetRole = 'Admin';
          else if (desigVal.toLowerCase() === 'employee' || desigVal.toLowerCase() === 'user' || desigVal.toLowerCase() === 'staff') targetRole = 'User';
          else if (desigVal) targetRole = desigVal;

          const userPayload = {
            shop_name: newShopName,
            status: newStatus,
            role: targetRole
          };
          if (newMobileStr) {
            userPayload.number = newMobileStr;
          }
          if (empIdStr) {
            userPayload.employee_id = empIdStr;
          }

          const { error: userUpdateErr } = await supabase
            .from('users')
            .update(userPayload)
            .eq('id', targetUser.id);

          if (userUpdateErr) {
            console.error('Failed to sync employee update to users table:', userUpdateErr);
          }
        }

        if (newMobileStr) {
          ['user', 'drinqkart_user', 'currentUser'].forEach(key => {
            const raw = localStorage.getItem(key);
            if (raw) {
              try {
                const obj = JSON.parse(raw);
                const uId = (obj.employee_id || obj.id || '').toString().trim();
                const uName = (obj.user_name || obj.username || obj.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                const eName = empNameStr.toLowerCase().replace(/[^a-z0-9]/g, '');

                if ((empIdStr && uId === empIdStr) || (uName && eName && (uName.includes(eName) || eName.includes(uName)))) {
                  obj.number = newMobileStr;
                  obj.phone = newMobileStr;
                  obj.mobile_no = newMobileStr;
                  localStorage.setItem(key, JSON.stringify(obj));
                }
              } catch (e) { }
            }
          });
        }
      } catch (userSyncErr) {
        console.warn('Could not sync HR update to users table:', userSyncErr);
      }

      await fetchEmployees()

      toast.success('Employee updated successfully!')
      setShowEditPanel(false)
      setEditingEmployee(null)
      setEditFormData({})
      setEditFilePreviews({
        aadharFront: null,
        aadharBack: null,
        candidatePhoto: null,
        panCard: null,
        bankPassbook: null,
        resume: null
      })
    } catch (error) {
      console.error('Error updating employee:', error)
      toast.error('Error updating employee: ' + error.message)
    } finally {
      setSaving(false)
      setUploading(false)
    }
  }

  const openEditPanel = (employee) => {
    if (!canModify) return
    setEditingEmployee(employee)
    const rawPlace = (employee.joining_place || '').toString().trim().toUpperCase();
    const matchedShop = employee.joining_company_name || resolveShopFromPlace(rawPlace) || '';
    const matchedPlace = matchedShop ? resolvePlaceFromShop(matchedShop) : rawPlace;

    setEditFormData({
      employee_id: employee.employee_id,  // <-- ADD THIS LINE
      name_as_per_aadhar: employee.name_as_per_aadhar,
      date_of_joining: employee.date_of_joining,
      mobile_no: employee.mobile_no,
      father_name: employee.father_name || '',
      joining_place: matchedPlace,
      designation: employee.designation,
      salary: employee.salary || '',
      candidate_email: employee.candidate_email || '',
      dob: employee.dob || '',
      gender: employee.gender || '',
      current_account_no: employee.current_account_no || '',
      ifsc_code: employee.ifsc_code || '',
      branch_name: employee.branch_name || '',
      payment_mode: employee.payment_mode || 'Bank Transfer',
      beneficiary_name: employee.beneficiary_name || '',
      mode_of_attendance: employee.mode_of_attendance || 'Biometric',
      aadhar_no: employee.aadhar_no || '',
      family_mobile_no: employee.family_mobile_no || '',
      joining_company_name: matchedShop,
      status: employee.status || 'Active',
      aadharFront: null,
      aadharBack: null,
      candidatePhoto: null,
      panCard: null,
      bankPassbook: null,
      resume: null
    })

    setEditFilePreviews({
      aadharFront: employee.aadhar_front_image || null,
      aadharBack: employee.aadhar_back_image || null,
      candidatePhoto: employee.candidate_photo || null,
      panCard: employee.pan_card_image || null,
      bankPassbook: employee.bank_passbook_image || null,
      resume: employee.resume_url || null
    })

    setShowEditPanel(true)
  }

  const resetForm = () => {
    setFormData({
      employee_id: '',
      indent_no: '',
      name_as_per_aadhar: '',
      father_name: '',
      dob: '',
      gender: '',
      mobile_no: '',
      candidate_email: '',
      family_mobile_no: '',
      date_of_joining: '',
      joining_place: '',
      designation: '',
      salary: '',
      joining_company_name: '',
      mode_of_attendance: 'Biometric',
      status: 'Active',
      aadhar_no: '',
      current_account_no: '',
      ifsc_code: '',
      branch_name: '',
      payment_mode: 'Bank Transfer',
      beneficiary_name: '',
      aadharFront: null,
      aadharBack: null,
      candidatePhoto: null,
      panCard: null,
      bankPassbook: null,
      resume: null
    })
    setFilePreviews({
      aadharFront: null,
      aadharBack: null,
      candidatePhoto: null,
      panCard: null,
      bankPassbook: null,
      resume: null
    })
  }

  const handleViewDetails = (employee) => {
    setSelectedEmployee(employee)
    setShowDetailsModal(true)
  }

  const handleDelete = async (employee) => {
    if (!canModify) return
    const confirmed = await showConfirm({
      title: 'Delete Employee',
      message: `Are you sure you want to permanently delete ${employee.name_as_per_aadhar} (ID: ${employee.employee_id})? This action cannot be undone.`,
      confirmText: 'Delete Employee',
      type: 'danger'
    })
    if (!confirmed) return

    try {
      const { error } = await supabase
        .from('hr_management_employees')
        .delete()
        .eq('id', employee.id)

      if (error) throw error

      setEmployees(employees.filter(emp => emp.id !== employee.id))
      toast.success('Employee deleted successfully!')
    } catch (error) {
      console.error('Error deleting employee:', error)
      toast.error('Error deleting employee: ' + error.message)
    }
  }

  const handleExportCSV = () => {
    try {
      if (employees.length === 0) {
        toast.error('No employee data available to export');
        return;
      }

      const headers = [
        'employee_id',
        'indent_no',
        'name_as_per_aadhar',
        'father_name',
        'dob',
        'gender',
        'mobile_no',
        'candidate_email',
        'family_mobile_no',
        'date_of_joining',
        'joining_place',
        'designation',
        'salary',
        'joining_company_name',
        'mode_of_attendance',
        'aadhar_no',
        'current_account_no',
        'ifsc_code',
        'branch_name',
        'payment_mode',
        'beneficiary_name',
        'status'
      ];

      const csvRows = [headers.join(',')];

      employees.forEach(item => {
        const values = headers.map(header => {
          const val = item[header] === null || item[header] === undefined ? '' : String(item[header]);
          const escaped = val.replace(/"/g, '""');
          return escaped.includes(',') || escaped.includes('\n') || escaped.includes('"') ? `"${escaped}"` : escaped;
        });
        csvRows.push(values.join(','));
      });

      const csvContent = csvRows.join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `employees_export_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success('CSV exported successfully!');
    } catch (error) {
      console.error('Error exporting CSV:', error);
      toast.error('Failed to export CSV: ' + error.message);
    }
  };

  const handleImportCSV = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result;
        if (typeof text !== 'string') return;

        // Parse CSV into rows
        const parseCSV = (str) => {
          const lines = [];
          let row = [""];
          let inQuotes = false;

          for (let i = 0; i < str.length; i++) {
            const c = str[i];
            const next = str[i + 1];

            if (c === '"') {
              if (inQuotes && next === '"') {
                row[row.length - 1] += '"';
                i++;
              } else {
                inQuotes = !inQuotes;
              }
            } else if (c === ',' && !inQuotes) {
              row.push("");
            } else if ((c === '\r' || c === '\n') && !inQuotes) {
              if (c === '\r' && next === '\n') {
                i++;
              }
              lines.push(row);
              row = [""];
            } else {
              row[row.length - 1] += c;
            }
          }
          if (row.length > 1 || row[0] !== "") {
            lines.push(row);
          }
          return lines;
        };

        const rows = parseCSV(text);
        if (rows.length < 2) {
          toast.error('CSV file must contain a header row and at least one employee row');
          return;
        }

        const headers = rows[0].map(h => h.trim().toLowerCase());
        const expectedHeaders = [
          'employee_id',
          'indent_no',
          'name_as_per_aadhar',
          'father_name',
          'dob',
          'gender',
          'mobile_no',
          'candidate_email',
          'family_mobile_no',
          'date_of_joining',
          'joining_place',
          'designation',
          'salary',
          'joining_company_name',
          'mode_of_attendance',
          'aadhar_no',
          'current_account_no',
          'ifsc_code',
          'branch_name',
          'payment_mode',
          'beneficiary_name',
          'status'
        ];

        // Find match index for each expected field
        const headerIndices = {};
        expectedHeaders.forEach(field => {
          headerIndices[field] = headers.indexOf(field.toLowerCase());
        });

        // Verify that we have the absolute minimum required headers
        if (headerIndices['employee_id'] === -1 || headerIndices['name_as_per_aadhar'] === -1) {
          toast.error('CSV must contain at least "employee_id" and "name_as_per_aadhar" columns');
          return;
        }

        const employeesToImport = [];
        const existingIds = new Set(employees.map(emp => String(emp.employee_id).trim().toLowerCase()));
        const duplicates = [];

        for (let i = 1; i < rows.length; i++) {
          const row = rows[i];
          if (row.length === 1 && row[0] === '') continue; // Skip empty rows

          const employee = {};

          // Get values for expected headers
          expectedHeaders.forEach(field => {
            const idx = headerIndices[field];
            if (idx !== -1 && row[idx] !== undefined) {
              let val = row[idx].trim();
              if (field === 'salary') {
                employee[field] = val ? parseFloat(val) : null;
              } else if (val === '') {
                employee[field] = null;
              } else {
                employee[field] = val;
              }
            }
          });

          // Ensure required fields
          if (!employee.employee_id || !employee.name_as_per_aadhar) {
            continue;
          }

          // Check if employee_id already exists (Constraint: Do not change previous records, pop up error if exists)
          const cleanId = String(employee.employee_id).trim().toLowerCase();
          if (existingIds.has(cleanId)) {
            duplicates.push(employee.employee_id);
          }

          // Fallbacks for missing required DB columns
          if (!employee.status) employee.status = 'Active';
          if (!employee.mode_of_attendance) employee.mode_of_attendance = 'Biometric';
          if (!employee.payment_mode) employee.payment_mode = 'Bank Transfer';

          employeesToImport.push(employee);
        }

        if (duplicates.length > 0) {
          toast.error(`Error: The following Employee ID(s) already exist: ${duplicates.join(', ')}. Import aborted to prevent duplicate records.`);
          return;
        }

        if (employeesToImport.length === 0) {
          toast.error('No new employees found to import');
          return;
        }

        const confirmed = await showConfirm({
          title: 'Import Employees',
          message: `Are you sure you want to import ${employeesToImport.length} new employees into the directory?`,
          confirmText: 'Import Records',
          type: 'info'
        });
        if (!confirmed) return;

        setLoading(true);
        const { error } = await supabase
          .from('hr_management_employees')
          .insert(employeesToImport);

        if (error) throw error;

        toast.success(`Successfully imported ${employeesToImport.length} new employees`);
        await fetchEmployees();
      } catch (error) {
        console.error('Error importing CSV:', error);
        toast.error('Failed to import CSV: ' + error.message);
      } finally {
        setLoading(false);
        e.target.value = ''; // Reset file input
      }
    };

    reader.readAsText(file);
  };

  // Render file upload component for add form
  const renderFileUpload = (fieldName, label, icon, required = false) => {
    return (
      <div className="space-y-1">
        <label className="block text-xs font-semibold text-gray-600">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
        <div className="flex items-center gap-2 mt-1">
          {filePreviews[fieldName] ? (
            <div className="relative">
              {fieldName === 'resume' ? (
                <div className="flex items-center gap-2 px-3 py-2 border rounded bg-gray-50 text-sm text-blue-600">
                  <FileText size={16} />
                  <span>Resume Attached</span>
                </div>
              ) : (
                <img
                  src={filePreviews[fieldName]}
                  alt={fieldName}
                  className="w-16 h-16 object-cover rounded border"
                />
              )}
              <button
                type="button"
                onClick={() => handleRemoveFile(fieldName)}
                className="absolute -top-2 -right-2 p-1 bg-red-500 text-white rounded-full hover:bg-red-600"
              >
                <X size={12} />
              </button>
            </div>
          ) : (
            <label className="flex items-center gap-2 px-4 py-2 border-2 border-dashed rounded-lg hover:border-indigo-500 hover:bg-indigo-50/40 cursor-pointer transition-colors w-full justify-center bg-gray-50/50">
              <input
                type="file"
                accept="image/*,.pdf"
                onChange={(e) => handleFileChange(e, fieldName)}
                className="hidden"
                required={required}
              />
              {icon}
              <span className="text-sm text-gray-600">Upload File</span>
            </label>
          )}
        </div>
      </div>
    )
  }


  // Render file upload component for edit panel
  const renderEditFileUpload = (fieldName, label, icon) => {
    return (
      <div className="space-y-1">
        <label className="block text-xs font-medium text-gray-700">
          {label}
        </label>
        <div className="flex items-center gap-2">
          {editFilePreviews[fieldName] ? (
            <div className="relative">
              {fieldName === 'resume' ? (
                <a
                  href={editFilePreviews[fieldName]}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-3 py-1.5 border rounded bg-gray-50 text-xs text-blue-600 hover:bg-blue-50"
                >
                  <FileText size={14} />
                  View
                </a>
              ) : (
                <img
                  src={editFilePreviews[fieldName]}
                  alt={fieldName}
                  className="w-14 h-14 object-cover rounded border"
                />
              )}
              <button
                type="button"
                onClick={() => handleEditRemoveFile(fieldName)}
                className="absolute -top-2 -right-2 p-0.5 bg-red-500 text-white rounded-full hover:bg-red-600"
              >
                <X size={12} />
              </button>
            </div>
          ) : (
            <label className="flex items-center gap-1.5 px-3 py-1.5 border-2 border-dashed rounded-lg hover:border-indigo-500 hover:bg-indigo-50/40 cursor-pointer transition-colors">
              <input
                type="file"
                accept="image/*,.pdf"
                onChange={(e) => handleEditFileChange(e, fieldName)}
                className="hidden"
              />
              {icon}
              <span className="text-xs text-gray-600">Upload</span>
            </label>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 pt-4 space-y-4 max-w-full font-sans">
      {/* Page Header */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="p-3 bg-indigo-50 text-indigo-700 rounded-2xl border border-indigo-100/80 shadow-2xs shrink-0">
            <Users size={24} />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
              Employees
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Manage employee records, documents, verification status and banking details
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          {canModify && (<>
            <button
              onClick={() => {
                resetForm()
                setShowForm(true)
              }}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-2xs hover:shadow-xs transition-all cursor-pointer"
            >
              <UserPlus size={15} />
              <span>Add New Employee</span>
            </button>
            <label className="flex items-center gap-2 px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-all cursor-pointer text-xs font-semibold rounded-lg shadow-2xs">
              <Upload size={14} className="text-slate-500" />
              <span>Import CSV</span>
              <input
                type="file"
                accept=".csv"
                onChange={handleImportCSV}
                className="hidden"
              />
            </label>
          </>)}
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-2 px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-all text-xs font-semibold rounded-lg shadow-2xs cursor-pointer"
          >
            <Download size={14} className="text-slate-500" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Card 1: Total */}
        <div
          onClick={() => { setActiveTab('all'); setStatusFilter(''); }}
          className={`p-3.5 bg-white rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs ${
            activeTab === 'all' && !statusFilter ? 'border-indigo-400 ring-2 ring-indigo-100/60' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Total Staff</span>
            <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-100/80">
              <Users size={16} />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-slate-900 font-mono">{employees.length}</span>
            <span className="text-[11px] text-slate-400 font-medium">registered</span>
          </div>
        </div>

        {/* Card 2: Active */}
        <div
          onClick={() => { setStatusFilter(statusFilter === 'Active' ? '' : 'Active'); }}
          className={`p-3.5 bg-white rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs ${
            statusFilter === 'Active' ? 'border-emerald-400 ring-2 ring-emerald-100/60' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Active</span>
            <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-100/80">
              <Activity size={16} />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-emerald-600 font-mono">
              {employees.filter(e => e.user_status === 'Active').length}
            </span>
            <span className="text-[11px] text-slate-400 font-medium">active status</span>
          </div>
        </div>

        {/* Card 3: Action Required (Pending) */}
        <div
          onClick={() => { setActiveTab('action'); }}
          className={`p-3.5 bg-white rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs ${
            activeTab === 'action' ? 'border-amber-400 ring-2 ring-amber-100/60 bg-amber-50/20' : 'border-slate-200/80 hover:border-amber-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-amber-700 uppercase tracking-wide">Action Required</span>
            <div className="p-2 rounded-lg bg-amber-50 text-amber-600 border border-amber-200/80">
              <AlertCircle size={16} className={pendingCount > 0 ? 'animate-pulse' : ''} />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={`text-2xl font-extrabold font-mono ${pendingCount > 0 ? 'text-amber-600' : 'text-slate-900'}`}>
              {pendingCount}
            </span>
            <span className="text-[11px] text-amber-600 font-medium">pending verify</span>
          </div>
        </div>

        {/* Card 4: Inactive */}
        <div
          onClick={() => { setStatusFilter(statusFilter === 'Inactive' ? '' : 'Inactive'); }}
          className={`p-3.5 bg-white rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs ${
            statusFilter === 'Inactive' ? 'border-slate-400 ring-2 ring-slate-100' : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Inactive</span>
            <div className="p-2 rounded-lg bg-slate-100 text-slate-600 border border-slate-200/80">
              <UserX size={16} />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-slate-600 font-mono">
              {employees.filter(e => e.user_status === 'Inactive').length}
            </span>
            <span className="text-[11px] text-slate-400 font-medium">disabled</span>
          </div>
        </div>
      </div>

      {/* Navigation Tabs and Filters */}
      <div className="space-y-3">
        {/* View Tabs */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="bg-slate-100/90 p-1 rounded-xl border border-slate-200/70 inline-flex items-center gap-1 shadow-2xs">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`h-9 px-4 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activeTab === 'all'
                  ? 'bg-white text-indigo-700 shadow-2xs border border-slate-200/60'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <Users size={14} className={activeTab === 'all' ? 'text-indigo-600' : 'text-slate-400'} />
              <span>All Employees</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                activeTab === 'all' ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-200 text-slate-600'
              }`}>
                {employees.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('action')}
              className={`h-9 px-4 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activeTab === 'action'
                  ? 'bg-amber-500 text-white shadow-2xs border border-amber-600'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <AlertCircle size={14} className={activeTab === 'action' ? 'text-white' : 'text-amber-500'} />
              <span>Action Required</span>
              {pendingCount > 0 && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  activeTab === 'action' ? 'bg-white text-amber-700' : 'bg-amber-100 text-amber-800'
                }`}>
                  {pendingCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200/80 shadow-2xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2.5 flex-1 flex-wrap min-w-0">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search by name, ID, mobile, designation, shop..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-9 w-full pl-8 pr-8 text-xs border border-slate-200 rounded-lg bg-white focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition shadow-2xs text-slate-800 placeholder-slate-400"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Shop Filter */}
            <div className="relative min-w-[190px]">
              <Store size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <select
                value={shopFilter}
                onChange={(e) => setShopFilter(e.target.value)}
                className="h-9 w-full appearance-none pl-8 pr-8 text-xs border border-slate-200 rounded-lg font-semibold text-slate-700 bg-white hover:bg-slate-50 outline-none cursor-pointer shadow-2xs transition focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
              >
                <option value="">All Shops</option>
                {filterShopOptions.map((company) => (
                  <option key={company.id} value={company.company_name}>{company.company_name}</option>
                ))}
              </select>
              <ChevronDown size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>

            {/* Status Filter */}
            <div className="relative min-w-[140px]">
              <Activity size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 w-full appearance-none pl-8 pr-8 text-xs border border-slate-200 rounded-lg font-semibold text-slate-700 bg-white hover:bg-slate-50 outline-none cursor-pointer shadow-2xs transition focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
              >
                <option value="">All Status</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="No Account">No Account</option>
              </select>
              <ChevronDown size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            </div>

            {/* Reset Button */}
            {(searchTerm || shopFilter || statusFilter || activeTab !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setShopFilter('');
                  setStatusFilter('');
                  setActiveTab('all');
                }}
                className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw size={12} />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Showing count indicator */}
          <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
            <span className="h-9 inline-flex items-center text-xs font-semibold text-slate-600 bg-slate-50 px-3.5 rounded-lg border border-slate-200/80 whitespace-nowrap shadow-2xs">
              Showing: <b className="text-indigo-700 ml-1 font-mono">{filteredEmployees.length}</b>
              <span className="text-slate-400 mx-1">/</span>
              <span className="text-slate-500 font-mono">{employees.length}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Table Container - clean horizontal scroll only, no trapped vertical inner div */}
      <div className="bg-white rounded-xl overflow-hidden border border-slate-200/80 shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1250px] text-left text-xs whitespace-nowrap border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs text-slate-600 text-[11px] font-bold tracking-wider uppercase border-b border-slate-200 shadow-2xs select-none">
              <tr>
                <th className="px-3.5 py-3 text-left w-[240px]">Employee</th>
                <th className="px-3 py-3 text-left w-[100px]">Joined</th>
                <th className="px-3 py-3 text-left w-[110px]">Mobile</th>
                <th className="px-3 py-3 text-left w-[130px]">Father Name</th>
                <th className="px-3 py-3 text-left w-[120px]">Designation</th>
                <th className="px-3 py-3 text-left w-[160px]">Shop / Location</th>
                <th className="px-3 py-3 text-left w-[140px]">Transferred</th>
                <th className="px-3 py-3 text-left w-[100px]">Status</th>
                <th className="px-3 py-3 text-left w-[190px]">Office Verification</th>
                <th className="px-3.5 pr-5 py-3 text-right w-[110px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="10" className="text-center py-16">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="w-8 h-8 border-3 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
                      <span className="text-xs font-semibold text-slate-500">Loading employees directory...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan="10" className="text-center py-12 px-4">
                    <div className="flex flex-col items-center justify-center max-w-sm mx-auto text-center">
                      <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl mb-3 border border-indigo-100">
                        <Users size={28} />
                      </div>
                      <h3 className="text-sm font-bold text-slate-800">No employees found</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {searchTerm || shopFilter || statusFilter || activeTab !== 'all'
                          ? 'No records match your active filter criteria. Try resetting filters.'
                          : 'Get started by adding a new employee or importing a CSV file.'}
                      </p>
                      {(searchTerm || shopFilter || statusFilter || activeTab !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchTerm('');
                            setShopFilter('');
                            setStatusFilter('');
                            setActiveTab('all');
                          }}
                          className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer"
                        >
                          <RotateCcw size={12} />
                          <span>Reset all filters</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedEmployees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-indigo-50/40 transition-colors align-middle">
                    {/* Employee Profile */}
                    <td className="px-3.5 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {emp.candidate_photo ? (
                          <img
                            src={emp.candidate_photo}
                            alt={emp.name_as_per_aadhar}
                            className="w-9 h-9 shrink-0 rounded-full object-cover ring-2 ring-indigo-100 shadow-2xs"
                          />
                        ) : (
                          <div className="w-9 h-9 shrink-0 rounded-full bg-gradient-to-br from-indigo-500 to-indigo-700 text-white flex items-center justify-center text-xs font-bold shadow-2xs ring-2 ring-indigo-100">
                            {emp.name_as_per_aadhar?.charAt(0)?.toUpperCase() || '?'}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div
                            onClick={() => handleViewDetails(emp)}
                            className="font-semibold text-slate-900 truncate text-[13px] hover:text-indigo-600 transition-colors cursor-pointer"
                          >
                            {emp.name_as_per_aadhar}
                          </div>
                          <div className="inline-flex items-center gap-1 mt-0.5">
                            <span className="font-mono text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200/60">
                              ID: {emp.employee_id || '-'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Joined Date */}
                    <td className="px-3 py-3 text-slate-600 font-medium">
                      {emp.date_of_joining || '—'}
                    </td>

                    {/* Mobile Number */}
                    <td className="px-3 py-3 font-mono text-slate-700 font-medium">
                      {emp.mobile_no || '—'}
                    </td>

                    {/* Father Name */}
                    <td className="px-3 py-3 text-slate-600">
                      {emp.father_name || '—'}
                    </td>

                    {/* Designation */}
                    <td className="px-3 py-3">
                      <span className="inline-block px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200/60">
                        {emp.designation || '—'}
                      </span>
                    </td>

                    {/* Shop / Location */}
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-800 leading-tight">
                        {emp.joining_company_name || '—'}
                      </div>
                      {emp.joining_place && (
                        <div className="text-[11px] text-slate-400 mt-0.5 font-medium">
                          {emp.joining_place}
                        </div>
                      )}
                    </td>

                    {/* Transferred */}
                    <td className="px-3 py-3">
                      {!emp.transferred_shop || emp.transferred_shop === 'Not Transferred' ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-50 text-slate-500 border border-slate-200/70">
                          Not Transferred
                        </span>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 shadow-2xs"
                          title={`Assigned: ${emp.joining_place || 'N/A'} | Punched at: ${emp.transferred_shop}`}
                        >
                          <Zap size={11} className="text-amber-500 fill-amber-500" />
                          <span>{emp.transferred_shop}</span>
                        </span>
                      )}
                    </td>

                    {/* Status (Active / Inactive) */}
                    <td className="px-3 py-3">
                      {emp.user_status === 'Inactive' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shadow-2xs" title="Master User account status">
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-400"></span>
                          Inactive
                        </span>
                      ) : emp.user_status === 'No Account' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 shadow-2xs" title="No user account created in Master Setting for this employee">
                          <AlertCircle size={12} className="text-amber-600" />
                          No Account
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 shadow-2xs" title="Master User account status">
                          <span className="relative flex h-1.5 w-1.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                          </span>
                          Active
                        </span>
                      )}
                    </td>

                    {/* Office Verification */}
                    <td className="px-3 py-3">
                      {emp.verification_status === 'Verified' ? (
                        <div className="flex flex-col gap-0.5">
                          <span
                            title={(emp.verified_by || emp.verified_by_emp_id) ? `Verified by ${formatVerifierLabel(emp.verified_by_emp_id || emp.verified_by)}${emp.verified_at ? ' on ' + new Date(emp.verified_at).toLocaleDateString('en-IN') : ''}` : 'Office Verified'}
                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-700 border border-teal-200/80 shadow-2xs w-fit"
                          >
                            <CheckCircle2 size={12} className="text-teal-600" />
                            Office Verified
                          </span>
                          {(emp.verified_by || emp.verified_by_emp_id) && (
                            <span className="text-[10px] text-slate-400 font-medium truncate max-w-[170px]" title={`By ${formatVerifierLabel(emp.verified_by_emp_id || emp.verified_by)}`}>
                              by {formatVerifierLabel(emp.verified_by_emp_id || emp.verified_by)}
                            </span>
                          )}
                        </div>
                      ) : (emp.verification_status === 'Rejected' || emp.verification_status === 'Unverified') ? (
                        <div className="flex flex-col gap-0.5">
                          <span
                            title={emp.verification_remarks ? `Remarks: ${emp.verification_remarks}` : 'Unverified'}
                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80 shadow-2xs w-fit"
                          >
                            <XCircle size={12} className="text-rose-600" />
                            Unverified
                          </span>
                          {emp.verification_remarks && (
                            <span className="text-[10px] text-slate-500 font-medium truncate max-w-[170px]" title={emp.verification_remarks}>
                              <span className="text-rose-600 font-semibold">Note:</span> "{emp.verification_remarks}"
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col gap-1.5">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 shadow-2xs w-fit">
                            <AlertCircle size={12} className="text-amber-600 animate-pulse" />
                            Action Required
                          </span>
                        </div>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-3.5 pr-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100/80 border border-slate-200/60 shadow-2xs">
                        <button
                          onClick={() => handleViewDetails(emp)}
                          className="p-1.5 rounded-md text-slate-600 hover:text-indigo-600 hover:bg-white transition-all cursor-pointer shadow-none hover:shadow-2xs"
                          title="View Details"
                        >
                          <Eye size={14} />
                        </button>
                        {canModify && (<>
                          <button
                            onClick={() => openEditPanel(emp)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-blue-600 hover:bg-white transition-all cursor-pointer shadow-none hover:shadow-2xs"
                            title="Edit Employee"
                          >
                            <Edit size={14} />
                          </button>
                          <button
                            onClick={() => handleDelete(emp)}
                            className="p-1.5 rounded-md text-slate-600 hover:text-rose-600 hover:bg-white transition-all cursor-pointer shadow-none hover:shadow-2xs"
                            title="Delete Employee"
                          >
                            <Trash2 size={14} />
                          </button>
                        </>)}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {renderPagination()}
      </div>

      {/* Modal Popup for Add Employee Form */}
      {showForm && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShowForm(false)}>
          <div className="bg-white max-w-4xl w-full max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white z-10">
              <h2 className="text-lg font-semibold">Add New Employee</h2>
              <div className="flex gap-2">
                <button onClick={() => setShowForm(false)} className="p-1 hover:bg-gray-100 rounded">
                  <X size={18} />
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="p-6">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {/* Self-Registration QR Code Card */}
                  <div className="lg:col-span-3 bg-gradient-to-br from-indigo-50/90 via-purple-50/50 to-indigo-50/30 border border-indigo-100 rounded-xl p-5 flex flex-col md:flex-row items-center gap-5 mb-2 shadow-sm transition-all duration-300 hover:shadow-md">
                    <div className="bg-white p-2.5 rounded-xl shadow-sm border border-indigo-100 shrink-0">
                      <img
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(window.location.origin + '/register')}`}
                        alt="Registration QR Code"
                        className="w-[120px] h-[120px] md:w-[130px] md:h-[130px] block"
                      />
                    </div>
                    <div className="flex-1 text-center md:text-left space-y-2">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-700 text-xs font-semibold">
                        <span className="flex h-2 w-2 rounded-full bg-indigo-600 animate-ping"></span>
                        New: Self-Registration
                      </div>
                      <h4 className="text-base font-bold text-slate-800">
                        Let Candidates Fill Out Their Form
                      </h4>
                      <p className="text-xs text-slate-600 max-w-lg leading-relaxed">
                        Instead of typing candidate details manually, ask them to scan this QR code on their phone. They can fill out their details and upload their own Aadhar, PAN, photo, and resume directly.
                      </p>
                      <div className="pt-1 flex flex-wrap gap-2 justify-center md:justify-start">
                        <a
                          href="/register"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 px-3.5 py-1.5 rounded-lg shadow-sm transition-all duration-200"
                        >
                          Open Page <ExternalLink size={14} />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            const registerUrl = window.location.origin + '/register';
                            const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(registerUrl)}`;
                            const printWindow = window.open('', '_blank');
                            if (!printWindow) return;
                            printWindow.document.write(`
                              <!DOCTYPE html>
                              <html>
                                <head>
                                  <title>Print QR Code - Employee Self-Registration</title>
                                  <style>
                                    @media print {
                                      @page { size: auto; margin: 15mm; }
                                      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                                    }
                                    body {
                                      margin: 0;
                                      padding: 40px 20px;
                                      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                                      display: flex;
                                      flex-direction: column;
                                      align-items: center;
                                      justify-content: center;
                                      min-height: 80vh;
                                      background-color: #ffffff;
                                      color: #0f172a;
                                    }
                                    .qr-card {
                                      border: 2px solid #e2e8f0;
                                      border-radius: 20px;
                                      padding: 32px 24px;
                                      text-align: center;
                                      max-width: 340px;
                                      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
                                    }
                                    .qr-img {
                                      width: 240px;
                                      height: 240px;
                                      object-fit: contain;
                                      margin: 0 auto 16px auto;
                                      display: block;
                                    }
                                    .title {
                                      font-size: 18px;
                                      font-weight: 700;
                                      margin: 0 0 6px 0;
                                      color: #1e293b;
                                    }
                                    .subtitle {
                                      font-size: 13px;
                                      font-weight: 500;
                                      color: #475569;
                                      margin: 0 0 12px 0;
                                      line-height: 1.4;
                                    }
                                    .url-badge {
                                      display: inline-block;
                                      font-size: 11px;
                                      font-family: monospace;
                                      color: #4f46e5;
                                      background-color: #eef2ff;
                                      padding: 4px 10px;
                                      border-radius: 6px;
                                      word-break: break-all;
                                    }
                                  </style>
                                </head>
                                <body>
                                  <div class="qr-card">
                                    <img src="${qrImageUrl}" alt="Employee Self-Registration QR Code" class="qr-img" />
                                    <h2 class="title">Employee Registration</h2>
                                    <p class="subtitle">Scan this QR code on your mobile phone to complete candidate registration.</p>
                                    <div class="url-badge">${registerUrl}</div>
                                  </div>
                                  <script>
                                    window.onload = function() {
                                      setTimeout(function() {
                                        window.print();
                                        window.close();
                                      }, 400);
                                    };
                                  </script>
                                </body>
                              </html>
                            `);
                            printWindow.document.close();
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 bg-indigo-100 hover:bg-indigo-200 px-3.5 py-1.5 rounded-lg shadow-sm transition-all duration-200 cursor-pointer"
                        >
                          <Printer size={14} /> Print QR
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const registerUrl = window.location.origin + '/register';
                              const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(registerUrl)}`;
                              const response = await fetch(qrImageUrl);
                              const blob = await response.blob();
                              const url = window.URL.createObjectURL(blob);
                              const link = document.createElement('a');
                              link.href = url;
                              link.download = 'employee-registration-qr.png';
                              document.body.appendChild(link);
                              link.click();
                              document.body.removeChild(link);
                              window.URL.revokeObjectURL(url);
                            } catch (err) {
                              console.error('Error downloading registration QR code:', err);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 px-3.5 py-1.5 rounded-lg shadow-sm transition-all duration-200 cursor-pointer"
                        >
                          <Download size={14} /> Download QR
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Personal Information Section */}
                  <div className="lg:col-span-3 mt-2">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700 mb-3 pb-2 border-b border-gray-200">Personal Information</h3>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Employee ID <span className="text-red-500">*</span>{" (as per biometric)"}</label>
                    <input
                      type="text"
                      name="employee_id"
                      value={formData.employee_id}
                      onChange={handleInputChange}
                      placeholder="e.g., 1001"
                      className={`w-full px-3 py-2 border text-sm focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 ${addFormEmployeeIdExists ? 'border-red-500 focus:ring-red-500 focus:border-red-500 bg-red-50' : 'border-gray-300 bg-white'
                        }`}
                      required
                    />
                    {addFormEmployeeIdExists && (
                      <p className="text-red-500 text-xs mt-1">Employee ID already exists in DB!</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Full Name <span className="text-red-500">*</span></label>
                    <input type="text" name="name_as_per_aadhar" value={formData.name_as_per_aadhar} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 uppercase" required />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Father's Name <span className="text-red-500">*</span></label>
                    <input type="text" name="father_name" value={formData.father_name} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 uppercase" required />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Date of Birth <span className="text-red-500">*</span></label>
                    <input type="date" name="dob" value={formData.dob} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500" required />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Gender <span className="text-red-500">*</span></label>
                    <select name="gender" value={formData.gender} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500" required>
                      <option value="">Select Gender</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Mobile No <span className="text-red-500">*</span></label>
                    <input
                      type="tel"
                      name="mobile_no"
                      value={formData.mobile_no}
                      onChange={handleInputChange}
                      maxLength={10}
                      pattern="[0-9]{10}"
                      inputMode="numeric"
                      placeholder="Enter 10 digit mobile number"
                      className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Email</label>
                    <input type="email" name="candidate_email" value={formData.candidate_email} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500" />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Family Mobile No</label>
                    <input
                      type="tel"
                      name="family_mobile_no"
                      value={formData.family_mobile_no}
                      onChange={handleInputChange}
                      maxLength={10}
                      pattern="[0-9]{10}"
                      inputMode="numeric"
                      placeholder="Enter 10 digit mobile number"
                      className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    />
                  </div>

                  {/* Employment Information Section */}
                  <div className="lg:col-span-3 mt-2">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700 mb-3 pb-2 border-b border-gray-200">Employment Information</h3>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Date of Joining <span className="text-red-500">*</span></label>
                    <input type="date" name="date_of_joining" value={formData.date_of_joining} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500" required />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Joining Shop Name <span className="text-red-500">*</span></label>
                    <select
                      name="joining_company_name"
                      value={formData.joining_company_name}
                      onChange={handleInputChange}
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white"
                      required
                    >
                      <option value="">Select Shop</option>
                      {joiningCompanies.map((company) => (
                        <option key={company.id} value={company.company_name}>
                          {company.company_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Designation <span className="text-red-500">*</span></label>
                    <select
                      name="designation"
                      value={formData.designation}
                      onChange={handleInputChange}
                      className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white"
                      required
                    >
                      <option value="">Select Designation</option>
                      <option value="User">User</option>
                      <option value="Manager">Manager</option>
                      <option value="HOD">HOD</option>
                      <option value="Admin">Admin</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Joining Place</label>
                    <input
                      type="text"
                      name="joining_place"
                      readOnly
                      value={formData.joining_place}
                      placeholder="Auto-filled from shop"
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg shadow-sm bg-gray-50 text-gray-500 cursor-not-allowed"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Mode of Attendance</label>
                    <select name="mode_of_attendance" value={formData.mode_of_attendance} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500">
                      <option value="Biometric">Biometric</option>
                      <option value="Manual">Manual</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Employee Status <span className="text-red-500">*</span></label>
                    <select name="status" value={formData.status} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500">
                      <option value="Active">Active</option>
                      <option value="Inactive">Inactive</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Aadhar No <span className="text-red-500">*</span></label>
                    <input
                      type="text"
                      name="aadhar_no"
                      value={formData.aadhar_no}
                      onChange={handleInputChange}
                      maxLength={16}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      placeholder="Enter Aadhar Number"
                      className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      required
                    />
                  </div>

                  {/* Banking Information Section */}
                  <div className="lg:col-span-3 mt-2">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700 mb-3 pb-2 border-b border-gray-200">Banking Information</h3>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Account No <span className="text-red-500">*</span></label>
                    <input
                      type="text"
                      name="current_account_no"
                      value={formData.current_account_no}
                      onChange={handleInputChange}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      placeholder="Enter Account Number"
                      className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">IFSC Code <span className="text-red-500">*</span></label>
                    <input type="text" name="ifsc_code" value={formData.ifsc_code} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 uppercase" required />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Branch Name <span className="text-red-500">*</span></label>
                    <input type="text" name="branch_name" value={formData.branch_name} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 uppercase" required />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Payment Mode <span className="text-red-500">*</span></label>
                    <select name="payment_mode" value={formData.payment_mode} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500" required>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Cheque">Cheque</option>
                      <option value="Cash">Cash</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Beneficiary Name</label>
                    <input type="text" name="beneficiary_name" value={formData.beneficiary_name} onChange={handleInputChange} className="w-full px-3 py-2 text-sm border border-gray-300  rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 uppercase" />
                  </div>

                  {/* Documents Section */}
                  <div className="lg:col-span-3 mt-4">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700 mb-3 pb-2 border-b border-gray-200 flex items-center gap-1.5">
                      <Upload size={16} className="text-indigo-600" />
                      Documents
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                      {renderFileUpload('candidatePhoto', 'Photo', <User size={14} />, true)}
                      {renderFileUpload('aadharFront', 'Aadhar Front', <Image size={14} />, true)}
                      {renderFileUpload('aadharBack', 'Aadhar Back', <Image size={14} />, true)}
                      {renderFileUpload('panCard', 'PAN Card', <CreditCard size={14} />)}
                      {renderFileUpload('bankPassbook', 'Passbook', <BookOpen size={14} />)}
                      {renderFileUpload('resume', 'Resume', <FileText size={14} />)}
                    </div>
                  </div>

                </div>
              </div>

              <div className="flex justify-end gap-3 p-4 border-t bg-gray-50 sticky bottom-0">
                <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors">
                  Cancel
                </button>
                <button type="submit" disabled={saving || uploading} className="px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-lg shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-colors flex items-center gap-2">
                  {(saving || uploading) && <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>}
                  {uploading ? 'Uploading...' : saving ? 'Saving...' : 'Save Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Employee Slide Panel - Right to Left */}
      <div className={`fixed inset-0 overflow-hidden z-50 ${showEditPanel ? 'pointer-events-auto' : 'pointer-events-none'}`}>
        {/* Overlay */}
        <div
          className={`absolute inset-0 bg-black transition-opacity duration-300 ${showEditPanel ? 'opacity-50' : 'opacity-0'}`}
          onClick={() => {
            setShowEditPanel(false)
            setEditingEmployee(null)
          }}
        />

        {/* Slide Panel */}
        <div className={`absolute inset-y-0 right-0 max-w-6xl w-full bg-white shadow-2xl transform transition-transform duration-300 ease-in-out ${showEditPanel ? 'translate-x-0' : 'translate-x-full'}`}>
          {editingEmployee && (
            <div className="h-full flex flex-col">
              {/* Header */}
              <div className="flex items-center justify-between p-4 border-b bg-gray-50 text-gray-900">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      setShowEditPanel(false)
                      setEditingEmployee(null)
                    }}
                    className="p-1.5 hover:bg-gray-200 rounded-full transition-colors"
                  >
                    <ChevronLeft size={20} />
                  </button>
                  {editFilePreviews.candidatePhoto ? (
                    <img
                      src={editFilePreviews.candidatePhoto}
                      alt={editingEmployee.name_as_per_aadhar}
                      className="w-10 h-10 rounded-full object-cover border border-gray-200"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-sm">
                      {editingEmployee.name_as_per_aadhar?.charAt(0).toUpperCase() || '?'}
                    </div>
                  )}
                  <div>
                    <h2 className="text-base font-semibold text-gray-900">Edit Employee</h2>
                    <p className="text-xs text-gray-500">Update employee information</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-2 bg-gray-200/50 px-3 py-1 rounded-full text-gray-700">
                    <span className="text-xs font-medium">ID:</span>
                    <span className="text-xs font-semibold">{editingEmployee.employee_id}</span>
                  </div>
                  <button
                    onClick={() => {
                      setShowEditPanel(false)
                      setEditingEmployee(null)
                    }}
                    className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto bg-slate-50/50 p-6">
                <div className="space-y-6">
                  {/* Documents Section */}
                  <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-6">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700 mb-4 pb-3 border-b border-gray-100 flex items-center gap-2">
                      <Upload size={16} />
                      Documents
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                      {renderEditFileUpload('candidatePhoto', 'Photo', <User size={14} />)}
                      {renderEditFileUpload('aadharFront', 'Aadhar Front', <Image size={14} />)}
                      {renderEditFileUpload('aadharBack', 'Aadhar Back', <Image size={14} />)}
                      {renderEditFileUpload('panCard', 'PAN Card', <CreditCard size={14} />)}
                      {renderEditFileUpload('bankPassbook', 'Passbook', <BookOpen size={14} />)}
                      {renderEditFileUpload('resume', 'Resume', <FileText size={14} />)}
                    </div>
                  </div>

                  {/* Personal Information Section */}
                  <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-6">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700 mb-4 pb-3 border-b border-gray-100">
                      Personal Information
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Employee ID</label>
                        <input
                          type="text"
                          name="employee_id"
                          value={editFormData.employee_id || ''}
                          onChange={handleEditInputChange}
                          placeholder="Enter Employee ID"
                          className={`w-full px-3 py-2 text-sm border focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 ${editFormEmployeeIdExists ? 'border-red-500 focus:ring-red-500 focus:border-red-500 bg-red-50 text-red-900' : 'border-gray-300 bg-white text-gray-800'
                            }`}
                        />
                        {editFormEmployeeIdExists && (
                          <p className="text-red-500 text-xs mt-1">Employee ID already exists in DB!</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Full Name <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          name="name_as_per_aadhar"
                          value={editFormData.name_as_per_aadhar || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800 uppercase"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Father's Name <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          name="father_name"
                          value={editFormData.father_name || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800 uppercase"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Date of Birth <span className="text-red-500">*</span></label>
                        <input
                          type="date"
                          name="dob"
                          value={editFormData.dob || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Gender <span className="text-red-500">*</span></label>
                        <select
                          name="gender"
                          value={editFormData.gender || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        >
                          <option value="">Select Gender</option>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Mobile No <span className="text-red-500">*</span></label>
                        <input
                          type="tel"
                          name="mobile_no"
                          value={editFormData.mobile_no || ''}
                          onChange={handleEditInputChange}
                          maxLength={10}
                          pattern="[0-9]{10}"
                          inputMode="numeric"
                          placeholder="Enter 10 digit mobile number"
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Email</label>
                        <input
                          type="email"
                          name="candidate_email"
                          value={editFormData.candidate_email || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Family Mobile No</label>
                        <input
                          type="tel"
                          name="family_mobile_no"
                          value={editFormData.family_mobile_no || ''}
                          onChange={handleEditInputChange}
                          maxLength={10}
                          pattern="[0-9]{10}"
                          inputMode="numeric"
                          placeholder="Enter 10 digit mobile number"
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Employment Information Section */}
                  <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-6">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700 mb-4 pb-3 border-b border-gray-100">
                      Employment Information
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Date of Joining <span className="text-red-500">*</span></label>
                        <input
                          type="date"
                          name="date_of_joining"
                          value={editFormData.date_of_joining || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Joining Shop Name <span className="text-red-500">*</span></label>
                        <select
                          name="joining_company_name"
                          value={editFormData.joining_company_name || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300 focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        >
                          <option value="">Select Shop</option>
                          {joiningCompanies.map((company) => (
                            <option key={company.id} value={company.company_name}>
                              {company.company_name}
                            </option>
                          ))}
                          {editFormData.joining_company_name && !joiningCompanies.some(c => c.company_name === editFormData.joining_company_name) && (
                            <option value={editFormData.joining_company_name}>
                              {editFormData.joining_company_name}
                            </option>
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Designation <span className="text-red-500">*</span></label>
                        <select
                          name="designation"
                          value={editFormData.designation || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        >
                          <option value="">Select Designation</option>
                          <option value="User">User</option>
                          <option value="Manager">Manager</option>
                          <option value="HOD">HOD</option>
                          <option value="Admin">Admin</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Salary</label>
                        <input
                          type="number"
                          name="salary"
                          value={editFormData.salary || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Joining Place</label>
                        <input
                          type="text"
                          name="joining_place"
                          readOnly
                          value={editFormData.joining_place || ''}
                          placeholder="Auto-filled from shop"
                          className="w-full px-3 py-2 text-sm border border-gray-300 focus:outline-none rounded-lg shadow-sm bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Mode of Attendance</label>
                        <select
                          name="mode_of_attendance"
                          value={editFormData.mode_of_attendance || 'Biometric'}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                        >
                          <option value="Biometric">Biometric</option>
                          <option value="Manual">Manual</option>
                        </select>
                      </div>

                      <div className="hidden">
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Employee Status <span className="text-red-500">*</span></label>
                        <select
                          name="status"
                          value={editFormData.status || 'Active'}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        >
                          <option value="Active">Active</option>
                          <option value="Inactive">Inactive</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Aadhar No <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          name="aadhar_no"
                          value={editFormData.aadhar_no || ''}
                          onChange={handleEditInputChange}
                          maxLength={16}
                          inputMode="numeric"
                          pattern="[0-9]*"
                          placeholder="Enter Aadhar Number"
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        />
                      </div>
                    </div>
                  </div>

                  {/* Banking Information Section */}
                  <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-6">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700 mb-4 pb-3 border-b border-gray-100">
                      Banking Information
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Account No <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          name="current_account_no"
                          value={editFormData.current_account_no || ''}
                          onChange={handleEditInputChange}
                          inputMode="numeric"
                          pattern="[0-9]*"
                          placeholder="Enter Account Number"
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">IFSC Code <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          name="ifsc_code"
                          value={editFormData.ifsc_code || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800 uppercase"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Branch Name <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          name="branch_name"
                          value={editFormData.branch_name || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800 uppercase"
                          required
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Payment Mode <span className="text-red-500">*</span></label>
                        <select
                          name="payment_mode"
                          value={editFormData.payment_mode || 'Bank Transfer'}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800"
                          required
                        >
                          <option value="Bank Transfer">Bank Transfer</option>
                          <option value="Cheque">Cheque</option>
                          <option value="Cash">Cash</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5">Beneficiary Name</label>
                        <input
                          type="text"
                          name="beneficiary_name"
                          value={editFormData.beneficiary_name || ''}
                          onChange={handleEditInputChange}
                          className="w-full px-3 py-2 text-sm border border-gray-300  focus:outline-none rounded-lg shadow-sm transition focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white text-gray-800 uppercase"
                        />
                      </div>


                    </div>
                  </div>

                  {/* Office Verification Section - Placed right after Banking Information */}
                  {(() => {
                    const liveEmp = employees.find(e => e.id === editingEmployee.id) || editingEmployee;
                    const vs = liveEmp.verification_status;
                    const isUnverified = vs === 'Rejected' || vs === 'Unverified';
                    return (
                      <div className="bg-white border border-slate-200/90 rounded-xl shadow-2xs p-5 sm:p-6 transition-all">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                          <div className="flex items-center gap-3">
                            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 shadow-2xs">
                              <ShieldCheck size={20} />
                            </div>
                            <div>
                              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">
                                Office Verification
                              </h3>
                              <p className="text-xs text-slate-500 mt-0.5">
                                Review records, KYC documents, and update employee onboarding authorization.
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-start sm:self-center">
                            <span className="text-xs font-semibold text-slate-500">Status:</span>
                            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                              vs === 'Verified'
                                ? 'bg-teal-50 text-teal-700 border border-teal-200/80 shadow-2xs'
                                : isUnverified
                                ? 'bg-rose-50 text-rose-700 border border-rose-200/80 shadow-2xs'
                                : 'bg-amber-50 text-amber-700 border border-amber-200/80 shadow-2xs'
                            }`}>
                              <span className={`w-2 h-2 rounded-full ${
                                vs === 'Verified' ? 'bg-teal-500' : isUnverified ? 'bg-rose-500' : 'bg-amber-500 animate-pulse'
                              }`}></span>
                              {vs === 'Verified' ? 'Office Verified' : isUnverified ? 'Unverified' : 'Action Required'}
                            </span>
                          </div>
                        </div>

                        {/* Unverified Remarks / Verification details & Action Buttons */}
                        <div className="pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="flex-1 min-w-0">
                            {liveEmp.verification_remarks ? (
                              <div className="text-xs bg-rose-50/70 border border-rose-200/80 rounded-xl p-3">
                                <span className="font-bold text-rose-800">Unverified Remarks: </span>
                                <span className="italic text-rose-700 font-sans">"{liveEmp.verification_remarks}"</span>
                              </div>
                            ) : vs === 'Verified' ? (
                              <div className="text-xs text-slate-600 flex items-center gap-1.5">
                                <CheckCircle2 size={14} className="text-teal-600" />
                                <span>
                                  Officially verified{(liveEmp.verified_by || liveEmp.verified_by_emp_id) ? ` by ${formatVerifierLabel(liveEmp.verified_by_emp_id || liveEmp.verified_by)}` : ''}
                                  {liveEmp.verified_at ? ` on ${new Date(liveEmp.verified_at).toLocaleDateString('en-IN')}` : ''}
                                </span>
                              </div>
                            ) : (
                              <p className="text-xs text-slate-400 italic">
                                Action required: Click Verify to approve this employee or Unverify to record remarks.
                              </p>
                            )}
                          </div>

                          {canModify && (
                            <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                              {vs !== 'Verified' && (
                                <button
                                  type="button"
                                  onClick={() => handleVerification(liveEmp, 'Verified')}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20 transition-all cursor-pointer"
                                >
                                  <Check size={14} strokeWidth={2.5} />
                                  <span>{isUnverified ? 'Re-verify' : 'Verify'}</span>
                                </button>
                              )}
                              {!isUnverified && (
                                <button
                                  type="button"
                                  onClick={() => handleVerification(liveEmp, 'Rejected')}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 shadow-2xs hover:border-rose-300 transition-all cursor-pointer"
                                >
                                  <X size={14} strokeWidth={2.5} />
                                  <span>Unverify</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end gap-3 p-4 border-t bg-gray-50/80">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditPanel(false)
                    setEditingEmployee(null)
                  }}
                  className="px-4 py-2 text-sm text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleUpdate}
                  disabled={saving || uploading}
                  className="px-6 py-2 text-sm bg-indigo-600 text-white hover:bg-indigo-700 rounded-lg disabled:opacity-50 transition-colors flex items-center gap-2 font-semibold shadow-sm cursor-pointer"
                >
                  {(saving || uploading) && <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>}
                  {uploading ? 'Uploading...' : saving ? 'Updating...' : 'Update Employee'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Details Slide Panel - Right to Left */}
      <div className={`fixed inset-0 overflow-hidden z-50 ${showDetailsModal ? 'pointer-events-auto' : 'pointer-events-none'}`}>
        {/* Overlay */}
        <div
          className={`absolute inset-0 bg-black transition-opacity duration-300 ${showDetailsModal ? 'opacity-50' : 'opacity-0'}`}
          onClick={() => {
            setShowDetailsModal(false)
            setSelectedEmployee(null)
          }}
        />

        {/* Slide Panel */}
        <div className={`absolute inset-y-0 right-0 max-w-5xl w-full bg-white shadow-2xl transform transition-transform duration-300 ease-in-out ${showDetailsModal ? 'translate-x-0' : 'translate-x-full'}`}>
          {selectedEmployee && (
            <div className="h-full flex flex-col">
              {/* Header */}
              <div className="flex items-center justify-between p-4 border-b bg-gray-50 text-gray-900">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      setShowDetailsModal(false)
                      setSelectedEmployee(null)
                    }}
                    className="p-1.5 hover:bg-gray-200 rounded-full transition-colors"
                  >
                    <ChevronLeft size={20} />
                  </button>
                  {selectedEmployee.candidate_photo ? (
                    <img
                      src={selectedEmployee.candidate_photo}
                      alt={selectedEmployee.name_as_per_aadhar}
                      className="w-10 h-10 rounded-full object-cover border border-gray-200"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-sm">
                      {selectedEmployee.name_as_per_aadhar?.charAt(0).toUpperCase() || '?'}
                    </div>
                  )}
                  <div>
                    <h3 className="font-semibold text-base text-gray-900">{selectedEmployee.name_as_per_aadhar}</h3>
                    <p className="text-xs text-gray-500">{selectedEmployee.designation} • {selectedEmployee.joining_place}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-2 bg-gray-200/50 px-3 py-1 rounded-full text-gray-700">
                    <span className="text-xs font-medium">ID:</span>
                    <span className="text-xs font-semibold">{selectedEmployee.employee_id}</span>
                  </div>
                  <button
                    onClick={() => {
                      setShowDetailsModal(false)
                      setSelectedEmployee(null)
                    }}
                    className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-y-auto bg-slate-50/50 p-6">
                <div className="space-y-6">
                  {/* Personal Information */}
                  <div className="bg-white  border border-gray-200 shadow-sm p-6">
                    <h3 className="text-sm font-semibold text-gray-800 mb-4 pb-2 border-b border-gray-100">
                      Personal Information
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Full Name</label>
                        <input
                          type="text"
                          value={selectedEmployee.name_as_per_aadhar || ''}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Father's Name</label>
                        <input
                          type="text"
                          value={selectedEmployee.father_name || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Date of Birth</label>
                        <input
                          type="text"
                          value={selectedEmployee.dob || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Gender</label>
                        <input
                          type="text"
                          value={selectedEmployee.gender || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Mobile No</label>
                        <input
                          type="text"
                          value={selectedEmployee.mobile_no || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Email</label>
                        <input
                          type="text"
                          value={selectedEmployee.candidate_email || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Family Mobile No</label>
                        <input
                          type="text"
                          value={selectedEmployee.family_mobile_no || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Employment Information */}
                  <div className="bg-white  border border-gray-200 shadow-sm p-6">
                    <h3 className="text-sm font-semibold text-gray-800 mb-4 pb-2 border-b border-gray-100">
                      Employment Information
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Date of Joining</label>
                        <input
                          type="text"
                          value={selectedEmployee.date_of_joining || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Joining Place</label>
                        <input
                          type="text"
                          value={selectedEmployee.joining_place || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Designation</label>
                        <input
                          type="text"
                          value={selectedEmployee.designation || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Status</label>
                        <input
                          type="text"
                          value={selectedEmployee.status || 'Active'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed font-medium"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Salary</label>
                        <input
                          type="text"
                          value={selectedEmployee.salary ? `₹${selectedEmployee.salary.toLocaleString()}` : '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Joining Shop Name</label>
                        <input
                          type="text"
                          value={selectedEmployee.joining_company_name || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Mode of Attendance</label>
                        <input
                          type="text"
                          value={selectedEmployee.mode_of_attendance || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Aadhar No</label>
                        <input
                          type="text"
                          value={selectedEmployee.aadhar_no || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>

                    </div>
                  </div>

                  {/* Banking Information */}
                  <div className="bg-white  border border-gray-200 shadow-sm p-6">
                    <h3 className="text-sm font-semibold text-gray-800 mb-4 pb-2 border-b border-gray-100">
                      Banking Information
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Account No</label>
                        <input
                          type="text"
                          value={selectedEmployee.current_account_no || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">IFSC Code</label>
                        <input
                          type="text"
                          value={selectedEmployee.ifsc_code || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Branch Name</label>
                        <input
                          type="text"
                          value={selectedEmployee.branch_name || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Payment Mode</label>
                        <input
                          type="text"
                          value={selectedEmployee.payment_mode || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-500 mb-1.5">Beneficiary Name</label>
                        <input
                          type="text"
                          value={selectedEmployee.beneficiary_name || '--'}
                          disabled
                          className="w-full px-3 py-2 text-sm border border-gray-200  bg-gray-50 text-gray-500 cursor-not-allowed"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Office Verification Section */}
                  {(() => {
                    const liveEmp = employees.find(e => e.id === selectedEmployee.id) || selectedEmployee;
                    const vs = liveEmp.verification_status;
                    const isUnverified = vs === 'Rejected' || vs === 'Unverified';
                    return (
                      <div className="bg-white border border-slate-200/90 rounded-xl shadow-2xs p-5 sm:p-6 transition-all">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                          <div className="flex items-center gap-3">
                            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 shadow-2xs">
                              <ShieldCheck size={20} />
                            </div>
                            <div>
                              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">
                                Office Verification
                              </h3>
                              <p className="text-xs text-slate-500 mt-0.5">
                                Review records, KYC documents, and update employee onboarding authorization.
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-start sm:self-center">
                            <span className="text-xs font-semibold text-slate-500">Status:</span>
                            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                              vs === 'Verified'
                                ? 'bg-teal-50 text-teal-700 border border-teal-200/80 shadow-2xs'
                                : isUnverified
                                ? 'bg-rose-50 text-rose-700 border border-rose-200/80 shadow-2xs'
                                : 'bg-amber-50 text-amber-700 border border-amber-200/80 shadow-2xs'
                            }`}>
                              <span className={`w-2 h-2 rounded-full ${
                                vs === 'Verified' ? 'bg-teal-500' : isUnverified ? 'bg-rose-500' : 'bg-amber-500 animate-pulse'
                              }`}></span>
                              {vs === 'Verified' ? 'Office Verified' : isUnverified ? 'Unverified' : 'Action Required'}
                            </span>
                          </div>
                        </div>

                        {/* Unverified Remarks / Verification details & Action Buttons */}
                        <div className="pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="flex-1 min-w-0">
                            {liveEmp.verification_remarks ? (
                              <div className="text-xs bg-rose-50/70 border border-rose-200/80 rounded-xl p-3">
                                <span className="font-bold text-rose-800">Unverified Remarks: </span>
                                <span className="italic text-rose-700 font-sans">"{liveEmp.verification_remarks}"</span>
                              </div>
                            ) : vs === 'Verified' ? (
                              <div className="text-xs text-slate-600 flex items-center gap-1.5">
                                <CheckCircle2 size={14} className="text-teal-600" />
                                <span>
                                  Officially verified{(liveEmp.verified_by || liveEmp.verified_by_emp_id) ? ` by ${formatVerifierLabel(liveEmp.verified_by_emp_id || liveEmp.verified_by)}` : ''}
                                  {liveEmp.verified_at ? ` on ${new Date(liveEmp.verified_at).toLocaleDateString('en-IN')}` : ''}
                                </span>
                              </div>
                            ) : (
                              <p className="text-xs text-slate-400 italic">
                                Action required: Click Verify to approve this employee or Unverify to record remarks.
                              </p>
                            )}
                          </div>

                          {canModify && (
                            <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                              {vs !== 'Verified' && (
                                <button
                                  type="button"
                                  onClick={() => handleVerification(liveEmp, 'Verified')}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20 transition-all cursor-pointer"
                                >
                                  <Check size={14} strokeWidth={2.5} />
                                  <span>{isUnverified ? 'Re-verify' : 'Verify'}</span>
                                </button>
                              )}
                              {!isUnverified && (
                                <button
                                  type="button"
                                  onClick={() => handleVerification(liveEmp, 'Rejected')}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 shadow-2xs hover:border-rose-300 transition-all cursor-pointer"
                                >
                                  <X size={14} strokeWidth={2.5} />
                                  <span>Unverify</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Documents */}
                  <div className="bg-white  border border-gray-200 shadow-sm p-6">
                    <h3 className="text-sm font-semibold text-gray-800 mb-4 pb-2 border-b border-gray-100">
                      Documents
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      {selectedEmployee.candidate_photo && (
                        <a
                          href={selectedEmployee.candidate_photo}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-3 p-3 border border-gray-200  hover:bg-indigo-50/50 hover:border-indigo-200 transition-colors"
                        >
                          <div className="p-2 bg-indigo-50  text-indigo-600">
                            <User size={16} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-gray-700 truncate">Employee Photo</p>
                            <span className="text-[10px] text-gray-400">Click to view</span>
                          </div>
                          <ExternalLink size={14} className="text-gray-400 flex-shrink-0" />
                        </a>
                      )}
                      {selectedEmployee.aadhar_front_image && (
                        <a
                          href={selectedEmployee.aadhar_front_image}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-3 p-3 border border-gray-200  hover:bg-indigo-50/50 hover:border-indigo-200 transition-colors"
                        >
                          <div className="p-2 bg-indigo-50  text-indigo-600">
                            <Image size={16} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-gray-700 truncate">Aadhar Front</p>
                            <span className="text-[10px] text-gray-400">Click to view</span>
                          </div>
                          <ExternalLink size={14} className="text-gray-400 flex-shrink-0" />
                        </a>
                      )}
                      {selectedEmployee.aadhar_back_image && (
                        <a
                          href={selectedEmployee.aadhar_back_image}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-3 p-3 border border-gray-200  hover:bg-indigo-50/50 hover:border-indigo-200 transition-colors"
                        >
                          <div className="p-2 bg-indigo-50  text-indigo-600">
                            <Image size={16} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-gray-700 truncate">Aadhar Back</p>
                            <span className="text-[10px] text-gray-400">Click to view</span>
                          </div>
                          <ExternalLink size={14} className="text-gray-400 flex-shrink-0" />
                        </a>
                      )}
                      {selectedEmployee.pan_card_image && (
                        <a
                          href={selectedEmployee.pan_card_image}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-3 p-3 border border-gray-200  hover:bg-indigo-50/50 hover:border-indigo-200 transition-colors"
                        >
                          <div className="p-2 bg-indigo-50  text-indigo-600">
                            <CreditCard size={16} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-gray-700 truncate">PAN Card</p>
                            <span className="text-[10px] text-gray-400">Click to view</span>
                          </div>
                          <ExternalLink size={14} className="text-gray-400 flex-shrink-0" />
                        </a>
                      )}
                      {selectedEmployee.bank_passbook_image && (
                        <a
                          href={selectedEmployee.bank_passbook_image}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-3 p-3 border border-gray-200  hover:bg-indigo-50/50 hover:border-indigo-200 transition-colors"
                        >
                          <div className="p-2 bg-indigo-50  text-indigo-600">
                            <BookOpen size={16} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-gray-700 truncate">Bank Passbook</p>
                            <span className="text-[10px] text-gray-400">Click to view</span>
                          </div>
                          <ExternalLink size={14} className="text-gray-400 flex-shrink-0" />
                        </a>
                      )}
                      {selectedEmployee.resume_url && (
                        <a
                          href={selectedEmployee.resume_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-3 p-3 border border-gray-200  hover:bg-indigo-50/50 hover:border-indigo-200 transition-colors"
                        >
                          <div className="p-2 bg-indigo-50  text-indigo-600">
                            <FileText size={16} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-gray-700 truncate">Resume</p>
                            <span className="text-[10px] text-gray-400">Click to view</span>
                          </div>
                          <ExternalLink size={14} className="text-gray-400 flex-shrink-0" />
                        </a>
                      )}
                      {!(selectedEmployee.candidate_photo || selectedEmployee.aadhar_front_image || selectedEmployee.aadhar_back_image || selectedEmployee.pan_card_image || selectedEmployee.bank_passbook_image || selectedEmployee.resume_url) && (
                        <div className="col-span-full py-4 text-center text-sm text-gray-400 bg-gray-50 border border-dashed border-gray-200 ">
                          No documents uploaded
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end gap-3 p-4 border-t bg-gray-50">
                <button
                  onClick={() => {
                    setShowDetailsModal(false)
                    setSelectedEmployee(null)
                  }}
                  className="px-6 py-2 text-sm bg-gray-200 text-gray-700  hover:bg-gray-300 transition-colors font-medium shadow-sm"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}