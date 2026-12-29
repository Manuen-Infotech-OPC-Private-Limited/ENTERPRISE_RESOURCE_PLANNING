import React, { useEffect, useState, useRef } from 'react';
import API, { resolveAssetUrl } from '../../services/api';
import { showAlert, showConfirm } from '../../components/ModalDialog';
import DocumentPreviewModal from '../../components/DocumentPreviewModal';
import { getStoredUser, hasPermission, hasModuleAccess } from '../../superAdmin/permissions';
import {
  Plus,
  Trash,
  CheckCircle,
  XCircle,
  FileText,
  Calendar,
  AlertTriangle,
  FolderOpen,
  Users,
  CreditCard,
  Layers,
  ArrowRight,
  ShieldAlert,
  Loader2,
  DollarSign,
  ShoppingBag,
  Landmark,
  Building,
  Activity,
  FileCheck,
  Eye,
  Edit,
  X,
  FileSpreadsheet,
  BookOpen,
  Download,
  Repeat
} from 'lucide-react';

const VENDOR_CERTIFICATIONS = [
  { key: 'gstCertificate', urlKey: 'gstCertificateUrl', label: 'GST Registration Certificate' },
  { key: 'panCard', urlKey: 'panCardUrl', label: 'PAN Card' },
  { key: 'incorporationProof', urlKey: 'incorporationProofUrl', label: 'Incorporation / Business Proof' },
  { key: 'msmeCertificate', urlKey: 'msmeCertificateUrl', label: 'MSME / Udyam Certificate' },
];

const EMPTY_VENDOR_ADDRESS = {
  attention: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  country: '',
  pincode: '',
  phone: '',
};

const EMPTY_VENDOR_FORM = {
  companyId: '',
  name: '',
  category: '',
  contactPerson: '',
  email: '',
  phone: '',
  address: '',
  country: '',
  state: '',
  city: '',
  pincode: '',
  billingAddress: { ...EMPTY_VENDOR_ADDRESS },
  shippingSameAsBilling: false,
  shippingAddress: { ...EMPTY_VENDOR_ADDRESS },
  gstNumber: '',
  panNumber: '',
  paymentTerms: '',
  bankName: '',
  accountNumber: '',
  ifscCode: '',
  accountHolderName: '',
};

const EMPTY_VENDOR_CERTS = {
  gstCertificate: null,
  panCard: null,
  incorporationProof: null,
  msmeCertificate: null,
};

const EMPTY_ENTRY_ITEM = {
  name: '',
  description: '',
  code: '',
  quantity: 1,
  unit: 'Pcs',
  price: '',
  discountType: 'percentage',
  discountValue: 0,
  discountAmount: 0,
  taxRate: 18,
  taxAmount: 0,
  totalItemAmount: 0,
};

const Purchases = () => {
  const currentUser = getStoredUser();
  const invoiceFileInput = useRef(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState(() =>
    hasModuleAccess(currentUser, 'purchases') ? 'entries' : 'vendors'
  );
  const [totalDues, setTotalDues] = useState(0);

  // Database states
  const [orders, setOrders] = useState([]);
  const [entries, setEntries] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [companyProfiles, setCompanyProfiles] = useState([]);

  // Filter States
  const [filterMonth, setFilterMonth] = useState('All');
  const [filterYear, setFilterYear] = useState('All');

  const [activeCompanyId, setActiveCompanyId] = useState(
    () => localStorage.getItem('selectedCompanyId') || ''
  );
  const effectiveCompanyId = activeCompanyId || companyProfiles[0]?._id || '';
  const activeCompany = companyProfiles.find(p => p._id === effectiveCompanyId) || companyProfiles[0];
  const activeCurrency = activeCompany?.currency || 'INR';
  const currencySymbol = '';

  const getDocCompanyId = (doc) => String(doc?.companyId?._id || doc?.companyId || '');

  const companyVendors = vendors.filter(ven => {
    if (!effectiveCompanyId) return true;
    return getDocCompanyId(ven) === String(effectiveCompanyId);
  });

  const filteredEntries = entries.filter(entry => {
    const matchCompany = !effectiveCompanyId || getDocCompanyId(entry) === String(effectiveCompanyId);
    if (!matchCompany) return false;

    const entryDate = new Date(entry.purchaseDate || entry.createdAt);
    const matchMonth = filterMonth === 'All' || (entryDate.getMonth() + 1) === parseInt(filterMonth);
    const matchYear = filterYear === 'All' || entryDate.getFullYear() === parseInt(filterYear);
    return matchMonth && matchYear;
  });

  const filteredOrders = orders.filter(po => {
    const matchCompany = !effectiveCompanyId || getDocCompanyId(po) === String(effectiveCompanyId);
    if (!matchCompany) return false;

    const poDate = new Date(po.createdAt);
    const matchMonth = filterMonth === 'All' || (poDate.getMonth() + 1) === parseInt(filterMonth);
    const matchYear = filterYear === 'All' || poDate.getFullYear() === parseInt(filterYear);
    return matchMonth && matchYear;
  });

  const filteredVendors = companyVendors.filter(ven => {
    const venDate = new Date(ven.createdAt);
    const matchMonth = filterMonth === 'All' || (venDate.getMonth() + 1) === parseInt(filterMonth);
    const matchYear = filterYear === 'All' || venDate.getFullYear() === parseInt(filterYear);
    return matchMonth && matchYear;
  });

  const downloadCSVReport = () => {
    let headers = [];
    let rows = [];
    let filename = '';

    if (activeTab === 'entries') {
      headers = ['Voucher Number', 'Invoice Number', 'Supplier', 'PO Ref', 'Total Amount', 'Currency', 'Amount Paid', 'Amount Due', 'Payment Status', 'Voucher Date', 'Invoice Date'];
      rows = filteredEntries.map(entry => [
        entry.purchaseVoucherNumber || 'N/A',
        entry.invoiceNumber,
        entry.supplierName || entry.vendor?.name || 'N/A',
        entry.poRef?.poNumber || 'Direct Purchase',
        (entry.grandTotal || entry.totalAmount || 0).toFixed(2),
        activeCurrency,
        (entry.amountPaid || 0).toFixed(2),
        (entry.amountDue || 0).toFixed(2),
        entry.paymentStatus,
        entry.purchaseDate ? new Date(entry.purchaseDate).toLocaleDateString() : 'N/A',
        entry.invoiceDate ? new Date(entry.invoiceDate).toLocaleDateString() : 'N/A'
      ]);
      filename = `Purchase_Entries_Report_${filterMonth === 'All' ? 'All_Months' : 'Month_' + filterMonth}_${filterYear === 'All' ? 'All_Years' : filterYear}.csv`;
    } else if (activeTab === 'orders') {
      headers = ['PO Number', 'Supplier Vendor', 'GST Number', 'Total Amount', 'Currency', 'Status', 'Created At'];
      rows = filteredOrders.map(po => [
        po.poNumber,
        po.vendor?.name || 'N/A',
        po.vendor?.gstNumber || 'N/A',
        po.totalAmount.toFixed(2),
        activeCurrency,
        po.status,
        new Date(po.createdAt).toLocaleDateString()
      ]);
      filename = `Purchase_Orders_Report_${filterMonth === 'All' ? 'All_Months' : 'Month_' + filterMonth}_${filterYear === 'All' ? 'All_Years' : filterYear}.csv`;
    } else if (activeTab === 'vendors') {
      headers = ['Supplier Name', 'Category', 'Payment Terms', 'Contact Person', 'Email', 'Phone', 'GSTIN', 'Address', 'City', 'State', 'Country', 'Pincode', 'Invoices List'];
      rows = filteredVendors.map(ven => [
        ven.name,
        ven.category || 'N/A',
        ven.paymentTerms,
        ven.contactPerson || 'N/A',
        ven.email,
        ven.phone || 'N/A',
        ven.gstNumber || 'N/A',
        ven.address || 'N/A',
        ven.city || 'N/A',
        ven.state || 'N/A',
        ven.country || 'N/A',
        ven.pincode || 'N/A',
        getVendorInvoices(ven._id)
      ]);
      filename = `Suppliers_Registry_Report_${filterMonth === 'All' ? 'All_Months' : 'Month_' + filterMonth}_${filterYear === 'All' ? 'All_Years' : filterYear}.csv`;
    }

    const csvContent = "\uFEFF" + [headers.join(','), ...rows.map(e => e.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Form Modals Toggles
  const [showAddVendor, setShowAddVendor] = useState(false);
  const [showAddOrder, setShowAddOrder] = useState(false);
  const [showAddEntry, setShowAddEntry] = useState(false);

  // Document Viewer State
  const [showDocViewer, setShowDocViewer] = useState(false);
  const [docUrl, setDocUrl] = useState('');
  const [docName, setDocName] = useState('');

  // PO Live Preview Modal State
  const [selectedPo, setSelectedPo] = useState(null);
  const [showPoPreviewModal, setShowPoPreviewModal] = useState(false);

  // Purchase Entry Specs Preview Modal State
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [showEntryPreviewModal, setShowEntryPreviewModal] = useState(false);

  // Supplier Ledger Modal State
  const [showLedgerModal, setShowLedgerModal] = useState(false);
  const [selectedVendorForLedger, setSelectedVendorForLedger] = useState(null);
  const [ledgerData, setLedgerData] = useState([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  // Full Vendor Details & Transactions Modal State
  const [showVendorDetailsModal, setShowVendorDetailsModal] = useState(false);
  const [vendorDetailsData, setVendorDetailsData] = useState(null);
  const [vendorDetailsLoading, setVendorDetailsLoading] = useState(false);

  // Edit states for Purchase Entries
  const [isEditingEntry, setIsEditingEntry] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState(null);
  const [isRepeatingEntry, setIsRepeatingEntry] = useState(false);
  const [repeatSourceVoucher, setRepeatSourceVoucher] = useState('');

  // Edit states for Purchase Orders
  const [isEditingOrder, setIsEditingOrder] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState(null);

  // Edit states for Vendors
  const [isEditingVendor, setIsEditingVendor] = useState(false);
  const [editingVendorId, setEditingVendorId] = useState(null);
  const [existingVendorCerts, setExistingVendorCerts] = useState({});
  const [removedVendorCerts, setRemovedVendorCerts] = useState([]);

  // 2. Vendor Form State
  const [vendorForm, setVendorForm] = useState(EMPTY_VENDOR_FORM);
  const [vendorCertFiles, setVendorCertFiles] = useState(EMPTY_VENDOR_CERTS);

  // 3. Purchase Order Form State
  const [poForm, setPoForm] = useState({
    vendor: '',
    items: [{ name: '', quantity: 1, price: '', taxRate: 18 }],
    companyId: '',
    status: 'Draft',
  });

  // 4. Purchase Entry Form State
  const [entryForm, setEntryForm] = useState({
    poRef: '',
    vendor: '',
    supplierName: '',
    supplierGSTIN: '',
    invoiceNumber: '',
    invoiceDate: new Date().toISOString().split('T')[0],
    purchaseDate: new Date().toISOString().split('T')[0],
    dueDate: new Date().toISOString().split('T')[0],
    subTotal: 0,
    totalDiscount: 0,
    taxTotal: 0,
    transportationCharges: 0,
    packingCharges: 0,
    loadingUnloadingCharges: 0,
    otherCharges: 0,
    additionalChargesTotal: 0,
    grandTotal: 0,
    paymentStatus: 'Unpaid',
    paymentMode: 'Cash',
    amountPaid: '0',
    amountDue: 0,
    paymentReferenceNumber: '',
    notes: '',
    items: [{ ...EMPTY_ENTRY_ITEM }],
    companyId: '',
  });
  const [invoiceFile, setInvoiceFile] = useState(null);

  // Download state for PO/PV buttons
  const [downloadingPoId, setDownloadingPoId] = useState(null);
  const [downloadingPvId, setDownloadingPvId] = useState(null);

  const fetchData = async (companyIdOverride = activeCompanyId) => {
    try {
      setLoading(true);
      const settingsRes = await API.get('/settings');
      setCompanyProfiles(settingsRes.data);

      const resolvedCompanyId =
        companyIdOverride ||
        localStorage.getItem('selectedCompanyId') ||
        settingsRes.data[0]?._id ||
        '';

      const reqParams = resolvedCompanyId ? { params: { companyId: resolvedCompanyId } } : undefined;
      const [poRes, entryRes, venRes] = await Promise.all([
        API.get('/purchase-orders', reqParams),
        API.get('/purchase-entries', reqParams),
        API.get('/vendors', reqParams),
      ]);
      setOrders(poRes.data);
      setEntries(entryRes.data);
      setVendors(venRes.data);

      const scopedVendors = resolvedCompanyId
        ? venRes.data.filter((v) => getDocCompanyId(v) === String(resolvedCompanyId))
        : venRes.data;
      const scopedOrders = resolvedCompanyId
        ? poRes.data.filter((o) => getDocCompanyId(o) === String(resolvedCompanyId))
        : poRes.data;
      const validVendorIds = new Set(scopedVendors.map((v) => String(v._id)));
      const validOrderIds = new Set(scopedOrders.map((o) => String(o._id)));

      if (resolvedCompanyId && resolvedCompanyId !== activeCompanyId) {
        setActiveCompanyId(resolvedCompanyId);
      }

      // Auto-prefill first vendor for the active company and clear stale cross-company selections
      setPoForm((prev) => {
        const stillValid = prev.vendor && validVendorIds.has(String(prev.vendor));
        return {
          ...prev,
          companyId: resolvedCompanyId || prev.companyId,
          vendor: stillValid ? prev.vendor : (scopedVendors[0]?._id || ''),
        };
      });
      setEntryForm((prev) => {
        const stillValidVendor = prev.vendor && validVendorIds.has(String(prev.vendor));
        const stillValidPo = !prev.poRef || validOrderIds.has(String(prev.poRef));
        return {
          ...prev,
          companyId: resolvedCompanyId || prev.companyId,
          poRef: stillValidPo ? prev.poRef : '',
          vendor: stillValidVendor ? prev.vendor : (scopedVendors[0]?._id || ''),
          supplierName: stillValidVendor ? prev.supplierName : (scopedVendors[0]?.name || ''),
          supplierGSTIN: stillValidVendor ? prev.supplierGSTIN : (scopedVendors[0]?.gstNumber || ''),
        };
      });

      if (resolvedCompanyId) {
        setVendorDetailsData((prev) => {
          if (prev?.vendor && getDocCompanyId(prev.vendor) !== String(resolvedCompanyId)) {
            setShowVendorDetailsModal(false);
            return null;
          }
          return prev;
        });
        setSelectedVendorForLedger((prev) => {
          if (prev && getDocCompanyId(prev) !== String(resolvedCompanyId)) {
            setShowLedgerModal(false);
            setLedgerData([]);
            return null;
          }
          return prev;
        });
      }
    } catch (err) {
      console.error('Error fetching procurement details:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handleCompanyChange = () => {
      const nextCompanyId = localStorage.getItem('selectedCompanyId') || '';
      setActiveCompanyId(nextCompanyId);
      setIsEditingOrder(false);
      setEditingOrderId(null);
      setIsEditingEntry(false);
      setEditingEntryId(null);
      setIsRepeatingEntry(false);
      setRepeatSourceVoucher('');
      setShowAddEntry(false);
      setInvoiceFile(null);
      if (invoiceFileInput.current) invoiceFileInput.current.value = '';
      setShowVendorDetailsModal(false);
      setVendorDetailsData(null);
      setShowLedgerModal(false);
      setSelectedVendorForLedger(null);
      setLedgerData([]);
    };
    window.addEventListener('company-changed', handleCompanyChange);
    return () => window.removeEventListener('company-changed', handleCompanyChange);
  }, []);

  useEffect(() => {
    fetchData(activeCompanyId);
  }, [activeCompanyId]);

  const poFormCompanyId = poForm.companyId || effectiveCompanyId;
  const poVendors = vendors.filter(
    (ven) => !poFormCompanyId || getDocCompanyId(ven) === String(poFormCompanyId)
  );
  const entryFormCompanyId = entryForm.companyId || effectiveCompanyId;
  const entryVendors = vendors.filter(
    (ven) => !entryFormCompanyId || getDocCompanyId(ven) === String(entryFormCompanyId)
  );

  const handleViewDocument = (url, name) => {
    setDocUrl(url);
    setDocName(name);
    setShowDocViewer(true);
  };

  // Download PO PDF
  const downloadPO = async (poId, poNumber) => {
    try {
      setDownloadingPoId(poId);
      const res = await API.get(`/purchase-orders/${poId}/download?format=pdf`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${poNumber || 'purchase-order'}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('PO download failed:', err);
      showAlert('Failed to download Purchase Order PDF.');
    } finally {
      setDownloadingPoId(null);
    }
  };

  // Download Purchase Voucher PDF
  const downloadVoucherPDF = async (entryId, voucherNumber) => {
    try {
      setDownloadingPvId(entryId);
      const res = await API.get(`/purchase-entries/${entryId}/download`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${voucherNumber || 'purchase-voucher'}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Voucher PDF download failed:', err);
      showAlert('Failed to download Purchase Voucher PDF.');
    } finally {
      setDownloadingPvId(null);
    }
  };

  const formatVendorAddress = (addrObj, fallback = null) => {
    if (addrObj && typeof addrObj === 'object') {
      const parts = [
        addrObj.addressLine1,
        addrObj.addressLine2,
        addrObj.city,
        addrObj.state,
        addrObj.pincode,
        addrObj.country,
      ].filter(Boolean);
      if (parts.length > 0) return parts.join(', ');
    }
    if (fallback) {
      return [fallback.address, fallback.city, fallback.state, fallback.pincode, fallback.country]
        .filter(Boolean)
        .join(', ');
    }
    return '';
  };

  const updateVendorAddressField = (section, field, value) => {
    setVendorForm((prev) => {
      const nextBilling = section === 'billingAddress'
        ? { ...prev.billingAddress, [field]: value }
        : prev.billingAddress;
      const nextShipping = section === 'shippingAddress'
        ? { ...prev.shippingAddress, [field]: value }
        : (prev.shippingSameAsBilling ? { ...nextBilling } : prev.shippingAddress);

      return {
        ...prev,
        billingAddress: nextBilling,
        shippingAddress: nextShipping,
        ...(section === 'billingAddress' && field === 'addressLine1' ? { address: value } : {}),
        ...(section === 'billingAddress' && ['country', 'state', 'city', 'pincode'].includes(field) ? { [field]: value } : {}),
      };
    });
  };

  const openCreateVendorModal = () => {
    setIsEditingVendor(false);
    setEditingVendorId(null);
    setVendorForm({
      ...EMPTY_VENDOR_FORM,
      companyId: effectiveCompanyId,
      billingAddress: { ...EMPTY_VENDOR_ADDRESS },
      shippingAddress: { ...EMPTY_VENDOR_ADDRESS },
    });
    setVendorCertFiles(EMPTY_VENDOR_CERTS);
    setExistingVendorCerts({});
    setRemovedVendorCerts([]);
    setShowAddVendor(true);
  };

  const openEditVendorModal = (ven) => {
    const billingSource = ven.billingAddress || {};
    const billing = {
      attention: billingSource.attention || '',
      addressLine1: billingSource.addressLine1 || ven.address || '',
      addressLine2: billingSource.addressLine2 || '',
      city: billingSource.city || ven.city || '',
      state: billingSource.state || ven.state || '',
      country: billingSource.country || ven.country || '',
      pincode: billingSource.pincode || ven.pincode || '',
      phone: billingSource.phone || ven.phone || '',
    };
    const sameAsBilling = Boolean(ven.shippingSameAsBilling);
    const shippingSource = ven.shippingAddress || {};
    const shipping = sameAsBilling
      ? { ...billing }
      : {
          attention: shippingSource.attention || '',
          addressLine1: shippingSource.addressLine1 || '',
          addressLine2: shippingSource.addressLine2 || '',
          city: shippingSource.city || '',
          state: shippingSource.state || '',
          country: shippingSource.country || '',
          pincode: shippingSource.pincode || '',
          phone: shippingSource.phone || '',
        };

    setIsEditingVendor(true);
    setEditingVendorId(ven._id);
    setVendorForm({
      companyId: getDocCompanyId(ven),
      name: ven.name || '',
      category: ven.category || '',
      contactPerson: ven.contactPerson || '',
      email: ven.email || '',
      phone: ven.phone || '',
      address: ven.address || billing.addressLine1 || '',
      country: billing.country || '',
      state: billing.state || '',
      city: billing.city || '',
      pincode: billing.pincode || '',
      billingAddress: billing,
      shippingSameAsBilling: sameAsBilling,
      shippingAddress: shipping,
      gstNumber: ven.gstNumber || '',
      panNumber: ven.panNumber || ven.panNumner || '',
      paymentTerms: ven.paymentTerms || '',
      bankName: ven.bankName || '',
      accountNumber: ven.accountNumber || '',
      ifscCode: ven.ifscCode || '',
      accountHolderName: ven.accountHolderName || '',
    });
    const certMap = {};
    VENDOR_CERTIFICATIONS.forEach(({ key, urlKey }) => {
      if (ven[urlKey]) certMap[key] = ven[urlKey];
    });
    setExistingVendorCerts(certMap);
    setRemovedVendorCerts([]);
    setVendorCertFiles(EMPTY_VENDOR_CERTS);
    setShowAddVendor(true);
  };

  const closeVendorModal = () => {
    setShowAddVendor(false);
    setIsEditingVendor(false);
    setEditingVendorId(null);
    setVendorForm({
      ...EMPTY_VENDOR_FORM,
      billingAddress: { ...EMPTY_VENDOR_ADDRESS },
      shippingAddress: { ...EMPTY_VENDOR_ADDRESS },
    });
    setVendorCertFiles(EMPTY_VENDOR_CERTS);
    setExistingVendorCerts({});
    setRemovedVendorCerts([]);
  };

  const handleDeleteVendor = async (ven) => {
    const confirmed = await showConfirm({
      title: 'Delete Vendor',
      message: `Are you sure you want to delete vendor "${ven.name}"?`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      setLoading(true);
      await API.delete(`/vendors/${ven._id}`);
      if (showVendorDetailsModal && vendorDetailsData?.vendor?._id === ven._id) {
        setShowVendorDetailsModal(false);
        setVendorDetailsData(null);
      }
      await fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error deleting vendor.');
    } finally {
      setLoading(false);
    }
  };

  // Submit Vendor
  const handleVendorSubmit = async (e) => {
    e.preventDefault();
    try {
      const targetCompanyId = isEditingVendor
        ? vendorForm.companyId
        : (vendorForm.companyId || effectiveCompanyId);

      if (!targetCompanyId) {
        showAlert('Please select a company before saving the vendor.');
        return;
      }

      const data = new FormData();
      const billing = vendorForm.billingAddress || {};
      const shipping = vendorForm.shippingSameAsBilling ? billing : (vendorForm.shippingAddress || {});
      Object.entries(vendorForm).forEach(([key, val]) => {
        if (key === 'companyId') {
          return;
        } else if (key === 'billingAddress') {
          data.append('billingAddress', JSON.stringify(billing));
        } else if (key === 'shippingAddress') {
          data.append('shippingAddress', JSON.stringify(shipping));
        } else if (key === 'shippingSameAsBilling') {
          data.append('shippingSameAsBilling', String(Boolean(val)));
        } else {
          data.append(key, val ?? '');
        }
      });
      if (!isEditingVendor) {
        data.append('companyId', targetCompanyId);
      }
      if (removedVendorCerts.length > 0) {
        data.append('removeCertifications', JSON.stringify(removedVendorCerts));
      }
      VENDOR_CERTIFICATIONS.forEach(({ key }) => {
        if (vendorCertFiles[key]) {
          data.append(key, vendorCertFiles[key]);
        }
      });

      const res = isEditingVendor && editingVendorId
        ? await API.put(`/vendors/${editingVendorId}`, data, {
            headers: { 'Content-Type': 'multipart/form-data' },
          })
        : await API.post('/vendors', data, {
            headers: { 'Content-Type': 'multipart/form-data' },
          });

      const savedVendor = res.data;
      const wasEditing = isEditingVendor;
      closeVendorModal();

      if (savedVendor?._id) {
        setVendors(prev => {
          const exists = prev.some(v => v._id === savedVendor._id);
          if (exists) {
            return prev.map(v => (v._id === savedVendor._id ? savedVendor : v));
          }
          return [...prev, savedVendor];
        });
        if (showVendorDetailsModal && vendorDetailsData?.vendor?._id === savedVendor._id) {
          openVendorDetails(savedVendor);
        }
        if (!wasEditing && showAddEntry) {
          setEntryForm(prev => ({
            ...prev,
            vendor: savedVendor._id,
            supplierName: savedVendor.name || '',
            supplierGSTIN: savedVendor.gstNumber || '',
          }));
        }
        if (!wasEditing && showAddOrder) {
          setPoForm(prev => ({
            ...prev,
            vendor: savedVendor._id,
          }));
        }
      }

      if (wasEditing || (!showAddEntry && !showAddOrder)) {
        fetchData();
      }
    } catch (err) {
      showAlert(err.response?.data?.message || `Error ${isEditingVendor ? 'updating' : 'creating'} supplier.`);
    }
  };

  // PO Items Helpers
  const addPoItem = () => {
    setPoForm({
      ...poForm,
      items: [...poForm.items, { name: '', quantity: 1, price: '', taxRate: 18 }]
    });
  };

  const updatePoItem = (index, field, value) => {
    const newItems = [...poForm.items];
    newItems[index][field] = value;
    setPoForm({ ...poForm, items: newItems });
  };

  const removePoItem = (index) => {
    const newItems = poForm.items.filter((_, i) => i !== index);
    setPoForm({ ...poForm, items: newItems });
  };

  // Submit PO
  const handlePOSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      if (isEditingOrder) {
        await API.put(`/purchase-orders/${editingOrderId}`, poForm);
      } else {
        await API.post('/purchase-orders', poForm);
      }
      setPoForm({
        vendor: companyVendors[0]?._id || '',
        items: [{ name: '', quantity: 1, price: '', taxRate: 18 }],
        companyId: effectiveCompanyId,
        status: 'Draft',
      });
      setIsEditingOrder(false);
      setEditingOrderId(null);
      setShowAddOrder(false);
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error processing PO.');
    } finally {
      setLoading(false);
    }
  };

  const handleEditOrder = (po) => {
    setIsEditingOrder(true);
    setEditingOrderId(po._id);
    setPoForm({
      vendor: po.vendor?._id || po.vendor || '',
      items: po.items && po.items.length > 0
        ? po.items.map(item => ({
          name: item.name || '',
          quantity: item.quantity || 1,
          price: item.price || '',
          taxRate: item.taxRate !== undefined ? item.taxRate : 18
        }))
        : [{ name: '', quantity: 1, price: '', taxRate: 18 }],
      companyId: po.companyId?._id || po.companyId || companyProfiles[0]?._id || '',
      status: po.status || 'Draft',
    });
    setShowAddOrder(true);
  };

  const handleDeleteOrder = async (poId) => {
    const confirmed = await showConfirm({
      title: 'Delete Purchase Order',
      message: 'Are you sure you want to delete this Purchase Order permanently?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      setLoading(true);
      await API.delete(`/purchase-orders/${poId}`);
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error deleting Purchase Order.');
    } finally {
      setLoading(false);
    }
  };

  const closePoModal = () => {
    setShowAddOrder(false);
    setIsEditingOrder(false);
    setEditingOrderId(null);
    setPoForm({
      vendor: companyVendors[0]?._id || '',
      items: [{ name: '', quantity: 1, price: '', taxRate: 18 }],
      companyId: effectiveCompanyId,
    });
  };

  // Server-side calculations for Purchase Entry Form
  const entryCalcSignature = JSON.stringify({
    items: entryForm.items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      price: item.price,
      discountType: item.discountType,
      discountValue: item.discountValue,
      taxRate: item.taxRate,
    })),
    transportationCharges: entryForm.transportationCharges,
    packingCharges: entryForm.packingCharges,
    loadingUnloadingCharges: entryForm.loadingUnloadingCharges,
    otherCharges: entryForm.otherCharges,
    amountPaid: entryForm.amountPaid,
  });

  useEffect(() => {
    if (!showAddEntry) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await API.post('/purchase-entries/calculate', {
          items: entryForm.items,
          transportationCharges: entryForm.transportationCharges,
          packingCharges: entryForm.packingCharges,
          loadingUnloadingCharges: entryForm.loadingUnloadingCharges,
          otherCharges: entryForm.otherCharges,
          amountPaid: entryForm.amountPaid,
          paymentStatus: entryForm.paymentStatus,
        });
        if (!cancelled && res.data) {
          setEntryForm((prev) => ({
            ...prev,
            items: prev.items.map((item, idx) => ({
              ...item,
              discountAmount: res.data.items?.[idx]?.discountAmount ?? 0,
              taxAmount: res.data.items?.[idx]?.taxAmount ?? 0,
              totalItemAmount: res.data.items?.[idx]?.totalItemAmount ?? 0,
            })),
            subTotal: res.data.subTotal ?? 0,
            totalDiscount: res.data.totalDiscount ?? 0,
            taxTotal: res.data.taxTotal ?? 0,
            additionalChargesTotal: res.data.additionalChargesTotal ?? 0,
            grandTotal: res.data.grandTotal ?? 0,
            amountDue: res.data.amountDue ?? 0,
            paymentStatus: res.data.paymentStatus ?? prev.paymentStatus,
          }));
        }
      } catch (err) {
        console.error('Purchase calculation failed:', err);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showAddEntry, entryCalcSignature]);

  // Entry Items Helpers
  const addEntryItem = () => {
    setEntryForm({
      ...entryForm,
      items: [...entryForm.items, { ...EMPTY_ENTRY_ITEM }]
    });
  };

  const updateEntryItem = (index, field, value) => {
    const newItems = [...entryForm.items];
    newItems[index] = { ...newItems[index], [field]: value };
    setEntryForm({ ...entryForm, items: newItems });
  };

  const removeEntryItem = (index) => {
    const newItems = entryForm.items.filter((_, i) => i !== index);
    setEntryForm({ ...entryForm, items: newItems });
  };

  const handleEntryFieldChange = (field, value) => {
    let extra = {};
    if (field === 'vendor') {
      const selectedVen = entryVendors.find(v => v._id === value);
      if (selectedVen) {
        extra.supplierName = selectedVen.name || '';
        extra.supplierGSTIN = selectedVen.gstNumber || '';
      }
    }
    setEntryForm({ ...entryForm, [field]: value, ...extra });
  };

  const handlePoRefChange = (poId) => {
    if (!poId) {
      setEntryForm({
        ...entryForm,
        poRef: '',
        vendor: entryForm.vendor,
        supplierName: entryForm.supplierName,
        supplierGSTIN: entryForm.supplierGSTIN,
        subTotal: 0,
        totalDiscount: 0,
        taxTotal: 0,
        grandTotal: 0,
        items: [{ ...EMPTY_ENTRY_ITEM }]
      });
      return;
    }

    const selectedPo = filteredOrders.find(o => o._id === poId);
    if (selectedPo) {
      const poVendorId = selectedPo.vendor?._id || selectedPo.vendor || '';
      const selectedVen = companyVendors.find(v => v._id === poVendorId);
      setEntryForm({
        ...entryForm,
        poRef: poId,
        vendor: poVendorId,
        supplierName: selectedVen?.name || '',
        supplierGSTIN: selectedVen?.gstNumber || '',
        items: selectedPo.items.map(item => ({
          ...EMPTY_ENTRY_ITEM,
          name: item.name,
          quantity: item.quantity,
          price: item.price,
          taxRate: item.taxRate !== undefined ? item.taxRate : 18,
        }))
      });
    }
  };

  const createBlankEntryForm = (targetCompanyId = effectiveCompanyId) => {
    const today = new Date().toISOString().split('T')[0];
    const scopedVendors = targetCompanyId
      ? vendors.filter((v) => getDocCompanyId(v) === String(targetCompanyId))
      : companyVendors;
    return {
      poRef: '',
      vendor: scopedVendors[0]?._id || '',
      supplierName: scopedVendors[0]?.name || '',
      supplierGSTIN: scopedVendors[0]?.gstNumber || '',
      invoiceNumber: '',
      invoiceDate: today,
      purchaseDate: today,
      dueDate: today,
      subTotal: 0,
      totalDiscount: 0,
      taxTotal: 0,
      transportationCharges: 0,
      packingCharges: 0,
      loadingUnloadingCharges: 0,
      otherCharges: 0,
      additionalChargesTotal: 0,
      grandTotal: 0,
      paymentStatus: 'Unpaid',
      paymentMode: 'Cash',
      amountPaid: '0',
      amountDue: 0,
      paymentReferenceNumber: '',
      notes: '',
      items: [{ ...EMPTY_ENTRY_ITEM }],
      companyId: targetCompanyId || '',
    };
  };

  const closeEntryModal = () => {
    setShowAddEntry(false);
    setIsEditingEntry(false);
    setEditingEntryId(null);
    setIsRepeatingEntry(false);
    setRepeatSourceVoucher('');
    setInvoiceFile(null);
    if (invoiceFileInput.current) invoiceFileInput.current.value = '';
    setEntryForm(createBlankEntryForm(effectiveCompanyId));
  };

  // Submit Purchase Entry
  const handleEntrySubmit = async (e) => {
    e.preventDefault();
    try {
      const targetCompanyId = entryForm.companyId || effectiveCompanyId;
      const selectedVendor = vendors.find((v) => String(v._id) === String(entryForm.vendor));
      if (!selectedVendor) {
        showAlert('Please select a valid vendor before saving.');
        return;
      }
      if (targetCompanyId && getDocCompanyId(selectedVendor) !== String(targetCompanyId)) {
        showAlert('Selected vendor does not belong to the active company.');
        return;
      }

      setLoading(true);
      const data = new FormData();
      data.append('poRef', entryForm.poRef);
      data.append('vendor', entryForm.vendor);
      data.append('supplierName', entryForm.supplierName);
      data.append('supplierGSTIN', entryForm.supplierGSTIN);
      data.append('invoiceNumber', entryForm.invoiceNumber);
      data.append('invoiceDate', entryForm.invoiceDate);
      data.append('purchaseDate', entryForm.purchaseDate);
      data.append('dueDate', entryForm.dueDate);

      data.append('subTotal', entryForm.subTotal);
      data.append('totalDiscount', entryForm.totalDiscount);
      data.append('taxTotal', entryForm.taxTotal || 0);
      data.append('transportationCharges', entryForm.transportationCharges);
      data.append('packingCharges', entryForm.packingCharges);
      data.append('loadingUnloadingCharges', entryForm.loadingUnloadingCharges);
      data.append('otherCharges', entryForm.otherCharges);
      data.append('additionalChargesTotal', entryForm.additionalChargesTotal);
      data.append('grandTotal', entryForm.grandTotal);

      data.append('paymentStatus', entryForm.paymentStatus);
      data.append('paymentMode', entryForm.paymentMode);
      data.append('amountPaid', entryForm.amountPaid);
      data.append('amountDue', entryForm.amountDue);
      data.append('paymentReferenceNumber', entryForm.paymentReferenceNumber);
      data.append('notes', entryForm.notes);

      data.append('items', JSON.stringify(entryForm.items));
      if (targetCompanyId) {
        data.append('companyId', targetCompanyId);
      }
      if (invoiceFile) {
        data.append('invoice', invoiceFile);
      }

      if (isEditingEntry) {
        await API.put(`/purchase-entries/${editingEntryId}`, data, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      } else {
        await API.post('/purchase-entries', data, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      }

      closeEntryModal();
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error processing purchase entry.');
    } finally {
      setLoading(false);
    }
  };

  // Repeat entry trigger (always opens in creation mode with transaction-specific fields reset)
  const handleRepeatEntry = (entry) => {
    const entryCompanyId = getDocCompanyId(entry);
    if (effectiveCompanyId && entryCompanyId && entryCompanyId !== String(effectiveCompanyId)) {
      showAlert('Cannot repeat a purchase entry from another company.');
      return;
    }

    const targetCompanyId = entryCompanyId || effectiveCompanyId;
    const rawVendorId = String(entry.vendor?._id || entry.vendor || '');
    const matchingVendor = vendors.find(
      (v) =>
        String(v._id) === rawVendorId &&
        (!targetCompanyId || getDocCompanyId(v) === String(targetCompanyId))
    );
    const today = new Date().toISOString().split('T')[0];

    setIsEditingEntry(false);
    setEditingEntryId(null);
    setIsRepeatingEntry(true);
    setRepeatSourceVoucher(entry.purchaseVoucherNumber || '');
    setInvoiceFile(null);
    if (invoiceFileInput.current) invoiceFileInput.current.value = '';

    setEntryForm({
      poRef: '',
      vendor: matchingVendor ? matchingVendor._id : '',
      supplierName: entry.supplierName || matchingVendor?.name || '',
      supplierGSTIN: entry.supplierGSTIN !== undefined
        ? entry.supplierGSTIN
        : (matchingVendor?.gstNumber || ''),
      invoiceNumber: '',
      invoiceDate: today,
      purchaseDate: today,
      dueDate: today,
      subTotal: 0,
      totalDiscount: 0,
      taxTotal: 0,
      transportationCharges: entry.transportationCharges || 0,
      packingCharges: entry.packingCharges || 0,
      loadingUnloadingCharges: entry.loadingUnloadingCharges || 0,
      otherCharges: entry.otherCharges || 0,
      additionalChargesTotal: 0,
      grandTotal: 0,
      paymentStatus: 'Unpaid',
      paymentMode: 'Cash',
      amountPaid: '0',
      amountDue: 0,
      paymentReferenceNumber: '',
      notes: entry.notes || '',
      items: entry.items && entry.items.length > 0
        ? entry.items.map((item) => ({
            name: item.name || '',
            description: item.description || '',
            code: item.code || '',
            quantity: item.quantity ?? 1,
            unit: item.unit || 'Pcs',
            price: item.price ?? '',
            discountType: item.discountType || 'percentage',
            discountValue: item.discountValue || 0,
            discountAmount: 0,
            taxRate: item.taxRate !== undefined ? item.taxRate : 0,
            taxAmount: 0,
            totalItemAmount: 0,
          }))
        : [{ ...EMPTY_ENTRY_ITEM }],
      companyId: targetCompanyId,
    });
    setShowAddEntry(true);
  };

  // Edit entry trigger
  const handleEditEntry = (entry) => {
    setIsEditingEntry(true);
    setEditingEntryId(entry._id);
    setIsRepeatingEntry(false);
    setRepeatSourceVoucher('');
    setEntryForm({
      poRef: entry.poRef?._id || entry.poRef || '',
      vendor: entry.vendor?._id || entry.vendor || '',
      supplierName: entry.supplierName || '',
      supplierGSTIN: entry.supplierGSTIN || '',
      invoiceNumber: entry.invoiceNumber || '',
      invoiceDate: entry.invoiceDate ? new Date(entry.invoiceDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      purchaseDate: entry.purchaseDate ? new Date(entry.purchaseDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      dueDate: entry.dueDate ? new Date(entry.dueDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      subTotal: entry.subTotal || entry.totalAmount || 0,
      totalDiscount: entry.totalDiscount || 0,
      taxTotal: entry.taxTotal || 0,
      transportationCharges: entry.transportationCharges || 0,
      packingCharges: entry.packingCharges || 0,
      loadingUnloadingCharges: entry.loadingUnloadingCharges || 0,
      otherCharges: entry.otherCharges || 0,
      additionalChargesTotal: entry.additionalChargesTotal || 0,
      grandTotal: entry.grandTotal || entry.totalAmount || 0,
      paymentStatus: entry.paymentStatus || 'Unpaid',
      paymentMode: entry.paymentMode || 'Cash',
      amountPaid: entry.amountPaid !== undefined ? entry.amountPaid.toString() : '0',
      amountDue: entry.amountDue !== undefined ? entry.amountDue : 0,
      paymentReferenceNumber: entry.paymentReferenceNumber || '',
      notes: entry.notes || '',
      items: entry.items && entry.items.length > 0
        ? entry.items.map(item => ({
          name: item.name || '',
          description: item.description || '',
          code: item.code || '',
          quantity: item.quantity || 1,
          unit: item.unit || 'Pcs',
          price: item.price || '',
          discountType: item.discountType || 'percentage',
          discountValue: item.discountValue || 0,
          discountAmount: item.discountAmount || 0,
          taxRate: item.taxRate !== undefined ? item.taxRate : 0,
          taxAmount: item.taxAmount || 0,
          totalItemAmount: item.totalItemAmount || 0
        }))
        : [{ ...EMPTY_ENTRY_ITEM }],
      companyId: entry.companyId?._id || entry.companyId || companyProfiles[0]?._id || '',
    });
    setInvoiceFile(null);
    setShowAddEntry(true);
  };

  // Delete entry trigger
  const handleDeleteEntry = async (entryId) => {
    const confirmed = await showConfirm({
      title: 'Delete Purchase Entry',
      message: 'Are you sure you want to delete this purchase entry? This will reverse all supplier ledger and double-entry accounts journal entries.',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      setLoading(true);
      await API.delete(`/purchase-entries/${entryId}`);
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Failed to delete purchase entry.');
    } finally {
      setLoading(false);
    }
  };

  // Fetch Full Vendor Profile & Transaction Details
  const openVendorDetails = async (vendor) => {
    setVendorDetailsData({
      vendor,
      summary: {
        totalBilled: 0,
        totalPaid: 0,
        totalDue: 0,
        ledgerBalance: 0,
        totalExpensePaidToVendor: 0,
        purchaseEntryCount: 0,
        purchaseOrderCount: 0,
        expenseCount: 0,
        totalTransactions: 0,
      },
      purchaseEntries: [],
      purchaseOrders: [],
      supplierLedger: [],
      expenses: [],
    });
    setVendorDetailsLoading(true);
    setShowVendorDetailsModal(true);
    try {
      const res = await API.get(`/vendors/${vendor._id}/details`, {
        params: { companyId: effectiveCompanyId || undefined },
      });
      setVendorDetailsData(res.data);
    } catch (err) {
      console.error(err);
      showAlert(err.response?.data?.message || 'Failed to load vendor details.');
    } finally {
      setVendorDetailsLoading(false);
    }
  };

  // Fetch Supplier Ledger Transaction Statement
  const openSupplierLedger = async (vendor) => {
    setSelectedVendorForLedger(vendor);
    setLedgerLoading(true);
    setShowLedgerModal(true);
    try {
      const res = await API.get(`/accounting/vendors/${vendor._id}/ledger`, {
        params: { companyId: effectiveCompanyId || undefined },
      });
      setLedgerData(res.data);
    } catch (err) {
      console.error(err);
      showAlert(err.response?.data?.message || 'Failed to load supplier audit ledger transactions statement.');
    } finally {
      setLedgerLoading(false);
    }
  };

  // Helper: List invoices of a vendor
  const getVendorInvoices = (vendorId) => {
    const matched = filteredEntries.filter(e => (e.vendor?._id || e.vendor) === vendorId);
    if (matched.length === 0) return 'No Invoices';
    return matched.map(e => `${e.invoiceNumber}`).join(', ');
  };

  useEffect(() => {
    const fetchPurchaseSummary = async () => {
      try {
        const res = await API.get('/accounting/purchases-summary', {
          params: {
            companyId: effectiveCompanyId || undefined,
            month: filterMonth,
            year: filterYear,
          },
        });
        setTotalDues(res.data?.totalDues ?? 0);
      } catch (err) {
        console.error('Failed to fetch purchases summary:', err);
      }
    };
    fetchPurchaseSummary();
  }, [entries, effectiveCompanyId, filterMonth, filterYear]);

  return (
    <div className="flex-1 bg-slate-50 text-slate-800 w-full max-w-full">

      {/* ── PROCUREMENT KPIS ─────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <div className="bg-white border border-slate-200 shadow-sm rounded-2xl p-5 relative overflow-hidden group hover:border-red-500/30 transition-all duration-300">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Outstanding Payables</span>
            <div className="w-8 h-8 bg-red-50 rounded-xl flex items-center justify-center text-red-650">
              <AlertTriangle size={16} />
            </div>
          </div>
          <h3 className="text-xl font-black text-slate-900">{currencySymbol}{totalDues.toLocaleString()}</h3>
          <p className="text-[11px] text-slate-500 mt-1">Pending payments to vendors</p>
        </div>


        <div className="bg-white border border-slate-200 shadow-sm rounded-2xl p-5 relative overflow-hidden group hover:border-emerald-500/30 transition-all duration-300">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Registered Vendors</span>
            <div className="w-8 h-8 bg-emerald-50 rounded-xl flex items-center justify-center text-emerald-600">
              <Building size={16} />
            </div>
          </div>
          <h3 className="text-xl font-black text-slate-900">{companyVendors.length} Vendors</h3>
          <p className="text-[11px] text-slate-500 mt-1">Registered partner profiles</p>
        </div>
      </div>

      {/* ── TAB NAVIGATION ───────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between mb-8 gap-4">
        <div className="flex flex-wrap bg-slate-100 p-1.5 rounded-2xl border border-slate-200 gap-1.5">
          {hasModuleAccess(currentUser, 'purchases') && (
            <button
              onClick={() => setActiveTab('entries')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer ${activeTab === 'entries'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                : 'text-slate-500 hover:text-slate-805 hover:bg-white shadow-sm border border-transparent'
                }`}
            >
              <Landmark size={14} /> Purchase Entries ({filteredEntries.length})
            </button>
          )}
          {hasModuleAccess(currentUser, 'vendors') && (
            <button
              onClick={() => setActiveTab('vendors')}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer ${activeTab === 'vendors'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                : 'text-slate-500 hover:text-slate-805 hover:bg-white shadow-sm border border-transparent'
                }`}
            >
              <Building size={14} /> Vendors ({filteredVendors.length})
            </button>
          )}
        </div>

        {/* Action triggers */}
        <div className="flex justify-end">
          {activeTab === 'entries' && hasPermission(currentUser, 'purchases', 'create') && (
            <button
              onClick={() => {
                setIsEditingEntry(false);
                setEditingEntryId(null);
                setIsRepeatingEntry(false);
                setRepeatSourceVoucher('');
                setEntryForm(createBlankEntryForm(effectiveCompanyId));
                setInvoiceFile(null);
                if (invoiceFileInput.current) invoiceFileInput.current.value = '';
                setShowAddEntry(true);
              }}
              className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer shadow-lg shadow-blue-500/10 hover:-translate-y-0.5"
            >
              <Plus size={14} />Purchase Entry
            </button>
          )}
          {activeTab === 'vendors' && hasPermission(currentUser, 'vendors', 'create') && (
            <button
              onClick={openCreateVendorModal}
              className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer shadow-lg shadow-blue-500/10 hover:-translate-y-0.5"
            >
              <Plus size={14} /> Register Vendor
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="text-slate-500 text-center py-16">
          <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4 font-bold"></div>
          <p className="text-sm font-bold tracking-wide text-slate-550 mt-2">Loading procurement data...</p>
        </div>
      ) : (
        <div className="space-y-8">

          {/* Reports Toolbar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Month Filter</span>
                <select
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                  className="bg-slate-50 border border-slate-200 text-xs rounded-xl px-3 py-2 text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer min-w-[140px]"
                >
                  <option value="All">All Months</option>
                  <option value="1">January</option>
                  <option value="2">February</option>
                  <option value="3">March</option>
                  <option value="4">April</option>
                  <option value="5">May</option>
                  <option value="6">June</option>
                  <option value="7">July</option>
                  <option value="8">August</option>
                  <option value="9">September</option>
                  <option value="10">October</option>
                  <option value="11">November</option>
                  <option value="12">December</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Year Filter</span>
                <select
                  value={filterYear}
                  onChange={(e) => setFilterYear(e.target.value)}
                  className="bg-slate-50 border border-slate-200 text-xs rounded-xl px-3 py-2 text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer min-w-[110px]"
                >
                  <option value="All">All Years</option>
                  <option value="2026">2026</option>
                  <option value="2025">2025</option>
                  <option value="2024">2024</option>
                </select>
              </div>
            </div>

            <button
              onClick={downloadCSVReport}
              className="inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-4 py-2.5 rounded-xl cursor-pointer shadow-lg shadow-emerald-500/10 hover:-translate-y-0.5 transition-all self-end md:self-center"
            >
              <FileSpreadsheet size={14} />
              Download CSV Report
            </button>
          </div>

          {/* TAB 1: Purchase Entries */}
          {activeTab === 'entries' && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
              <div className="p-6 pb-4 flex items-center justify-between">
                <div>
                  <h4 className="font-extrabold text-sm text-slate-800">Goods Received & Purchase Entries</h4>
                  <p className="text-xs text-slate-500 mt-0.5">Physical items processed with linked corporate invoices</p>
                </div>
                <Landmark className="text-blue-600" size={18} />
              </div>
              <div className="table-responsive-container">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                      <th className="px-6 py-4">Purchase Orders</th>
                      <th className="px-6 py-4">Vendor</th>
                      <th className="px-6 py-4">Invoices</th>
                      <th className="px-6 py-4">Amount</th>
                      <th className="px-6 py-4">Paid</th>
                      <th className="px-6 py-4">Dues</th>
                      <th className="px-6 py-4">Status</th>
                      <th className="px-6 py-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm text-slate-700">
                    {filteredEntries.length === 0 ? (
                      <tr>
                        <td colSpan="8" className="text-center py-12 text-slate-400 font-medium">
                          No purchase entries matching the selected filters.
                        </td>
                      </tr>
                    ) : (
                      filteredEntries.map((entry) => (
                        <tr key={entry._id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-6 py-4">
                            <p className="font-extrabold text-slate-900">{entry.purchaseVoucherNumber || 'N/A'}</p>
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              Date: {entry.purchaseDate ? new Date(entry.purchaseDate).toLocaleDateString('en-GB') : 'N/A'}
                            </p>
                            {entry.poRef?.poNumber && (
                              <p className="text-[10px] text-blue-600 font-semibold mt-0.5">
                                PO: {entry.poRef.poNumber}
                              </p>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <p className="font-bold text-slate-800">{entry.supplierName || entry.vendor?.name || 'N/A'}</p>
                            {entry.vendor && entry.vendor.bankName && (
                              <p className="text-[9px] text-blue-600 mt-0.5 font-medium select-text">
                                Bank: {entry.vendor.bankName} (A/c: ...{entry.vendor.accountNumber?.slice(-4) || 'N/A'})
                              </p>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <p className="font-bold text-slate-800">{entry.invoiceNumber || 'N/A'}</p>
                          </td>
                          <td className="px-6 py-4">
                            <p className="font-extrabold text-slate-900">{currencySymbol}{(entry.grandTotal || entry.totalAmount || 0).toLocaleString()}</p>
                            {(entry.additionalChargesTotal || 0) > 0 && (
                              <p className="text-[10px] text-slate-400 mt-0.5">Charges: {currencySymbol}{(entry.additionalChargesTotal || 0).toLocaleString()}</p>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <p className="font-extrabold text-emerald-600">{currencySymbol}{(entry.amountPaid || 0).toLocaleString()}</p>
                            <p className="text-[10px] text-slate-500 mt-0.5">{entry.paymentMode || 'Cash'}</p>
                          </td>
                          <td className="px-6 py-4">
                            <p className={`font-extrabold ${(entry.amountDue || 0) > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                              {currencySymbol}{(entry.amountDue || 0).toLocaleString()}
                            </p>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`inline-flex text-[10px] font-black px-2 py-0.5 rounded-full ${entry.paymentStatus === 'Paid'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : entry.paymentStatus === 'Partial'
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                              }`}>
                              {entry.paymentStatus}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => {
                                  setSelectedEntry(entry);
                                  setShowEntryPreviewModal(true);
                                }}
                                className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold tracking-wide transition-all cursor-pointer shadow-sm"
                              >
                                <Eye size={13} className="text-slate-450" />
                                View
                              </button>
                              {hasPermission(currentUser, 'purchases', 'edit') && (
                                <button
                                  onClick={() => handleEditEntry(entry)}
                                  className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 border border-slate-200 text-blue-600 px-3 py-1.5 rounded-xl text-xs font-bold tracking-wide transition-all cursor-pointer shadow-sm"
                                >
                                  Edit
                                </button>
                              )}
                              <button
                                disabled={downloadingPvId === entry._id}
                                onClick={() => downloadVoucherPDF(entry._id, entry.purchaseVoucherNumber)}
                                className="inline-flex items-center gap-1 text-[11px] text-emerald-600 hover:text-emerald-500 font-bold cursor-pointer bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-sm transition-all hover:bg-slate-50"
                              >
                                {downloadingPvId === entry._id ? 'Printing...' : 'Voucher PDF'}
                              </button>
                              {hasPermission(currentUser, 'purchases', 'delete') && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteEntry(entry._id)}
                                  title="Delete purchase entry"
                                  aria-label="Delete purchase entry"
                                  className="inline-flex items-center justify-center p-2 bg-white hover:bg-red-50 border border-slate-200 hover:border-red-200 text-red-600 rounded-xl transition-all cursor-pointer shadow-sm"
                                >
                                  <Trash size={14} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}



          {/* TAB 3: Suppliers Registry */}
          {activeTab === 'vendors' && hasModuleAccess(currentUser, 'vendors') && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h4 className="font-extrabold text-sm text-slate-800">Registered Vendors</h4>
                  <p className="text-[10px] text-slate-500 mt-0.5">Vendor profiles and billing details</p>
                </div>
                <Building className="text-emerald-600" size={16} />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredVendors.length === 0 ? (
                  <div className="col-span-full text-center py-12 text-slate-400 font-medium">
                    No vendors matching the selected filters.
                  </div>
                ) : (
                  filteredVendors.map((ven) => (
                    <div
                      key={ven._id}
                      className="bg-slate-50 border border-slate-200 rounded-2xl p-5 hover:border-slate-300 hover:bg-white hover:shadow-md transition-all duration-300 flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <h5 className="font-bold text-xs text-slate-800 truncate pr-2">{ven.name}</h5>
                        </div>
                        <div className="space-y-2 text-[10px] text-slate-655">
                          {ven.category && <p><span className="font-bold text-slate-400">Category:</span> {ven.category}</p>}
                          <p><span className="font-bold text-slate-400">Contact:</span> {ven.contactPerson || 'N/A'}</p>
                          <p><span className="font-bold text-slate-400">Email:</span> {ven.email}</p>
                          {ven.phone && <p><span className="font-bold text-slate-400">Phone:</span> {ven.phone}</p>}
                          {ven.gstNumber && <p><span className="font-bold text-slate-400">GSTIN:</span> {ven.gstNumber}</p>}
                          {(ven.panNumber || ven.panNumner) && <p><span className="font-bold text-slate-400">PAN:</span> {ven.panNumber || ven.panNumner}</p>}
                          {ven.paymentTerms && <p><span className="font-bold text-slate-400">Payment Type:</span> {ven.paymentTerms}</p>}
                          {formatVendorAddress(ven.billingAddress, ven) && (
                            <p>
                              <span className="font-bold text-slate-400">Billing Address:</span>{' '}
                              {formatVendorAddress(ven.billingAddress, ven)}
                            </p>
                          )}
                          {formatVendorAddress(ven.shippingAddress) && (
                            <p>
                              <span className="font-bold text-slate-400">Shipping Address:</span>{' '}
                              {formatVendorAddress(ven.shippingAddress)}
                            </p>
                          )}

                          {VENDOR_CERTIFICATIONS.some((cert) => ven[cert.urlKey]) && (
                            <div className="pt-1.5">
                              <span className="font-bold text-slate-400 block mb-1">Certifications:</span>
                              <div className="flex flex-wrap gap-1.5">
                                {VENDOR_CERTIFICATIONS.filter((cert) => ven[cert.urlKey]).map((cert) => (
                                  <button
                                    key={cert.key}
                                    type="button"
                                    onClick={() => handleViewDocument(ven[cert.urlKey], `${ven.name} — ${cert.label}`)}
                                    className="inline-flex items-center gap-1 text-[9px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
                                  >
                                    <FileCheck size={10} />
                                    {cert.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {ven.bankName && (
                            <div className="bg-slate-100 p-2.5 rounded-xl border border-slate-200 mt-2.5 space-y-0.5 text-[9px] text-slate-700 leading-normal">
                              <span className="font-extrabold text-[#002e6e] block mb-1 uppercase tracking-wider text-[8.5px]">Supplier Bank Details:</span>
                              <p><span className="font-bold text-slate-500">Holder:</span> {ven.accountHolderName || ven.contactPerson}</p>
                              <p><span className="font-bold text-slate-500">Bank:</span> {ven.bankName} | <span className="font-bold text-slate-500">A/c:</span> {ven.accountNumber}</p>
                              <p><span className="font-bold text-slate-500">IFSC:</span> {ven.ifscCode}</p>
                            </div>
                          )}

                          <p className="bg-slate-105/80 p-1.5 rounded border border-slate-200/60 mt-2 truncate"><span className="font-bold text-slate-400 block mb-0.5">Invoice Bills:</span> {getVendorInvoices(ven._id)}</p>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openVendorDetails(ven)}
                            className="inline-flex items-center gap-1 bg-white hover:bg-blue-50 border border-slate-250 hover:border-blue-300 text-slate-700 hover:text-blue-700 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm"
                          >
                            <Eye size={12} className="text-blue-500" />
                            View
                          </button>
                          <button
                            onClick={() => openSupplierLedger(ven)}
                            className="inline-flex items-center gap-1 bg-white hover:bg-slate-100 border border-slate-250 text-slate-700 hover:text-slate-900 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm"
                          >
                            <BookOpen size={12} className="text-blue-500" />
                            Audit Ledger
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {hasPermission(currentUser, 'vendors', 'edit') && (
                            <button
                              type="button"
                              onClick={() => openEditVendorModal(ven)}
                              title="Edit Vendor"
                              className="p-1.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl cursor-pointer transition-colors"
                            >
                              <Edit size={13} />
                            </button>
                          )}
                          {hasPermission(currentUser, 'vendors', 'delete') && (
                            <button
                              type="button"
                              onClick={() => handleDeleteVendor(ven)}
                              title="Delete Vendor"
                              className="p-1.5 bg-white hover:bg-red-50 text-red-500 border border-slate-200 hover:border-red-200 rounded-xl cursor-pointer transition-colors"
                            >
                              <Trash size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

        </div>
      )}

      {/* ================= MODAL: ADD VENDOR ================= */}
      {showAddVendor && (
        <div className="fixed inset-0 bg-slate-955/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4 animate-fade-in">
          <form
            onSubmit={handleVendorSubmit}
            className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-800 animate-scale-up"
          >
            <div className="flex items-center justify-between px-6 py-4 bg-white">
              <h3 className="text-base font-bold text-slate-800">
                {isEditingVendor ? 'Edit Supplier Vendor' : 'Register Supplier Vendor'}
              </h3>
              <button
                type="button"
                onClick={closeVendorModal}
                className="text-slate-400 hover:text-slate-750 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar bg-white">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Company Name</label>
                  <input
                    type="text"
                    required
                    value={vendorForm.name}
                    onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="e.g. Amazon Web Services"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Contact Person</label>
                  <input
                    type="text"
                    required
                    value={vendorForm.contactPerson}
                    onChange={(e) => setVendorForm({ ...vendorForm, contactPerson: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="Jane Smith"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Category</label>
                <input
                  type="text"
                  required
                  value={vendorForm.category}
                  onChange={(e) => setVendorForm({ ...vendorForm, category: e.target.value })}
                  className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                  placeholder="e.g. Hardware, Cloud Services, Office Supplies"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Email Address</label>
                  <input
                    type="email"
                    required
                    value={vendorForm.email}
                    onChange={(e) => setVendorForm({ ...vendorForm, email: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="billing@aws.com"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Phone Number</label>
                  <input
                    type="text"
                    value={vendorForm.phone}
                    onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="+91..."
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">GSTIN</label>
                  <input
                    type="text"
                    value={vendorForm.gstNumber}
                    onChange={(e) => setVendorForm({ ...vendorForm, gstNumber: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="GSTIN"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">PAN Number</label>
                  <input
                    type="text"
                    value={vendorForm.panNumber}
                    onChange={(e) => setVendorForm({ ...vendorForm, panNumber: e.target.value.toUpperCase() })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 uppercase focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="ABCDE1234F"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Type of Payment</label>
                  <select
                    value={vendorForm.paymentTerms}
                    onChange={(e) => setVendorForm({ ...vendorForm, paymentTerms: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    <option value="">Select Payment Type</option>
                    <option value="Cash">Cash</option>
                    <option value="Credit/Debit Card">Credit/Debit Card</option>
                    <option value="UPI">UPI</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
              </div>

              {/* Billing Address Section */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <h4 className="text-[10px] font-extrabold text-blue-600 uppercase tracking-widest">Billing Address</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Attention / Billing Contact</label>
                    <input
                      type="text"
                      value={vendorForm.billingAddress.attention}
                      onChange={(e) => updateVendorAddressField('billingAddress', 'attention', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="Billing department / person"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Billing Phone</label>
                    <input
                      type="text"
                      value={vendorForm.billingAddress.phone}
                      onChange={(e) => updateVendorAddressField('billingAddress', 'phone', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="+91..."
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Street / Address Line 1</label>
                    <input
                      type="text"
                      value={vendorForm.billingAddress.addressLine1}
                      onChange={(e) => updateVendorAddressField('billingAddress', 'addressLine1', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="Billing HQ / Street Address"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Address Line 2</label>
                    <input
                      type="text"
                      value={vendorForm.billingAddress.addressLine2}
                      onChange={(e) => updateVendorAddressField('billingAddress', 'addressLine2', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="Area / Landmark"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Country</label>
                    <input
                      type="text"
                      value={vendorForm.billingAddress.country}
                      onChange={(e) => updateVendorAddressField('billingAddress', 'country', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="Country"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">State</label>
                    <input
                      type="text"
                      value={vendorForm.billingAddress.state}
                      onChange={(e) => updateVendorAddressField('billingAddress', 'state', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="State"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">City</label>
                    <input
                      type="text"
                      value={vendorForm.billingAddress.city}
                      onChange={(e) => updateVendorAddressField('billingAddress', 'city', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="City"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Pincode</label>
                    <input
                      type="text"
                      value={vendorForm.billingAddress.pincode}
                      onChange={(e) => updateVendorAddressField('billingAddress', 'pincode', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="Pincode"
                    />
                  </div>
                </div>
              </div>

              {/* Shipping Address Section */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[10px] font-extrabold text-blue-600 uppercase tracking-widest">Shipping Address</h4>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={vendorForm.shippingSameAsBilling}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setVendorForm((prev) => ({
                          ...prev,
                          shippingSameAsBilling: checked,
                          shippingAddress: checked ? { ...prev.billingAddress } : prev.shippingAddress,
                        }));
                      }}
                      className="accent-blue-600 cursor-pointer"
                    />
                    Same as Billing Address
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Attention / Dispatch Contact</label>
                    <input
                      type="text"
                      disabled={vendorForm.shippingSameAsBilling}
                      value={vendorForm.shippingAddress.attention}
                      onChange={(e) => updateVendorAddressField('shippingAddress', 'attention', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                      placeholder="Warehouse / dispatch contact"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Shipping Phone</label>
                    <input
                      type="text"
                      disabled={vendorForm.shippingSameAsBilling}
                      value={vendorForm.shippingAddress.phone}
                      onChange={(e) => updateVendorAddressField('shippingAddress', 'phone', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                      placeholder="+91..."
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Street / Address Line 1</label>
                    <input
                      type="text"
                      disabled={vendorForm.shippingSameAsBilling}
                      value={vendorForm.shippingAddress.addressLine1}
                      onChange={(e) => updateVendorAddressField('shippingAddress', 'addressLine1', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                      placeholder="Warehouse / Street Address"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Address Line 2</label>
                    <input
                      type="text"
                      disabled={vendorForm.shippingSameAsBilling}
                      value={vendorForm.shippingAddress.addressLine2}
                      onChange={(e) => updateVendorAddressField('shippingAddress', 'addressLine2', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                      placeholder="Area / Landmark"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Country</label>
                    <input
                      type="text"
                      disabled={vendorForm.shippingSameAsBilling}
                      value={vendorForm.shippingAddress.country}
                      onChange={(e) => updateVendorAddressField('shippingAddress', 'country', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                      placeholder="Country"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">State</label>
                    <input
                      type="text"
                      disabled={vendorForm.shippingSameAsBilling}
                      value={vendorForm.shippingAddress.state}
                      onChange={(e) => updateVendorAddressField('shippingAddress', 'state', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                      placeholder="State"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">City</label>
                    <input
                      type="text"
                      disabled={vendorForm.shippingSameAsBilling}
                      value={vendorForm.shippingAddress.city}
                      onChange={(e) => updateVendorAddressField('shippingAddress', 'city', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                      placeholder="City"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Pincode</label>
                    <input
                      type="text"
                      disabled={vendorForm.shippingSameAsBilling}
                      value={vendorForm.shippingAddress.pincode}
                      onChange={(e) => updateVendorAddressField('shippingAddress', 'pincode', e.target.value)}
                      className="w-full h-9 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                      placeholder="Pincode"
                    />
                  </div>
                </div>
              </div>

              {/* Supplier Certifications Section */}
              <div className="border-t border-slate-100 pt-4 mt-2">
                <h4 className="text-[10px] font-extrabold text-blue-650 uppercase tracking-widest mb-3">Certifications (PDF, JPG, PNG)</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {VENDOR_CERTIFICATIONS.map(({ key, label }) => {
                    const existingUrl = existingVendorCerts[key];
                    const isMarkedRemoved = removedVendorCerts.includes(key);
                    const hasExisting = Boolean(existingUrl && !isMarkedRemoved);

                    return (
                      <div key={key} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider">{label}</label>
                          {hasExisting && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleViewDocument(existingUrl, `${vendorForm.name || 'Vendor'} — ${label}`)}
                                className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                              >
                                View
                              </button>
                              <button
                                type="button"
                                onClick={() => setRemovedVendorCerts((prev) => [...prev, key])}
                                className="text-[10px] font-bold text-red-500 hover:underline cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                        </div>
                        <label className="flex items-center justify-between gap-2 w-full h-10 bg-slate-50 hover:bg-slate-100 border border-dashed border-slate-300 rounded-xl px-3 text-[11px] text-slate-600 cursor-pointer transition-colors">
                          <span className="truncate font-medium">
                            {vendorCertFiles[key]
                              ? vendorCertFiles[key].name
                              : hasExisting
                                ? 'Uploaded (click to replace)'
                                : 'Upload certificate'}
                          </span>
                          <FolderOpen size={14} className="text-blue-500 shrink-0" />
                          <input
                            type="file"
                            accept=".pdf,.png,.jpg,.jpeg"
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              setVendorCertFiles((prev) => ({
                                ...prev,
                                [key]: file,
                              }));
                              if (file) {
                                setRemovedVendorCerts((prev) => prev.filter((item) => item !== key));
                              }
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Supplier Bank Details Section */}
              <div className="border-t border-slate-100 pt-4 mt-2">
                <h4 className="text-[10px] font-extrabold text-blue-650 uppercase tracking-widest mb-3">Supplier Bank Account Details</h4>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Account Holder Name</label>
                    <input
                      type="text"
                      value={vendorForm.accountHolderName}
                      onChange={(e) => setVendorForm({ ...vendorForm, accountHolderName: e.target.value })}
                      className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                      placeholder="e.g. AWS Corp Account"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Bank Name</label>
                    <input
                      type="text"
                      value={vendorForm.bankName}
                      onChange={(e) => setVendorForm({ ...vendorForm, bankName: e.target.value })}
                      className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                      placeholder="e.g. HDFC Bank"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 mt-4">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Account Number</label>
                    <input
                      type="text"
                      value={vendorForm.accountNumber}
                      onChange={(e) => setVendorForm({ ...vendorForm, accountNumber: e.target.value })}
                      className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                      placeholder="e.g. 910283478921"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">IFSC Code</label>
                    <input
                      type="text"
                      value={vendorForm.ifscCode}
                      onChange={(e) => setVendorForm({ ...vendorForm, ifscCode: e.target.value })}
                      className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                      placeholder="e.g. HDFC0000104"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 bg-slate-50">
              <button
                type="button"
                onClick={closeVendorModal}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 text-xs font-semibold cursor-pointer transition-all bg-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer shadow-lg shadow-blue-500/10 transition-colors"
              >
                {isEditingVendor ? 'Update Vendor' : 'Add Vendor'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showAddOrder && (
        <div className="fixed inset-0 bg-slate-955/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in">
          <form
            onSubmit={handlePOSubmit}
            className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-800 animate-scale-up"
          >
            <div className="flex items-center justify-between px-6 py-4 bg-white">
              <h3 className="text-base font-bold text-slate-800">{isEditingOrder ? 'Edit Purchase Order' : 'Draft Purchase Order (PO)'}</h3>
              <button
                type="button"
                onClick={closePoModal}
                className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar bg-white">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Select Supplier Vendor</label>
                    {hasPermission(currentUser, 'vendors', 'create') && (
                      <button
                        type="button"
                        onClick={openCreateVendorModal}
                        className="text-[10px] font-bold text-blue-600 hover:text-blue-500 cursor-pointer"
                      >
                        + Add Vendor
                      </button>
                    )}
                  </div>
                  <select
                    required
                    value={poForm.vendor}
                    onChange={(e) => setPoForm({ ...poForm, vendor: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    {poVendors.length === 0 && <option value="">No vendors yet — click + Add Vendor</option>}
                    {poVendors.map(ven => (
                      <option key={ven._id} value={ven._id}>{ven.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Order Status</label>
                  <select
                    value={poForm.status || 'Draft'}
                    onChange={(e) => setPoForm({ ...poForm, status: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Sent">Sent</option>
                    <option value="Cancelled">Cancelled</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">Purchase Items Lists</label>
                  <button
                    type="button"
                    onClick={addPoItem}
                    className="text-xs text-blue-600 hover:text-blue-505 font-bold cursor-pointer transition-colors"
                  >
                    + Add Item Row
                  </button>
                </div>

                <div className="space-y-3">
                  {poForm.items.map((item, index) => (
                    <div key={index} className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-slate-50 border border-slate-200 p-4 rounded-xl relative">
                      <div className="md:col-span-6">
                        <input
                          type="text"
                          required
                          value={item.name}
                          onChange={(e) => updatePoItem(index, 'name', e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                          placeholder="Item name / specs"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <input
                          type="number"
                          step="any"
                          required
                          value={item.quantity}
                          onChange={(e) => updatePoItem(index, 'quantity', e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                          placeholder="Qty"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <input
                          type="number"
                          step="any"
                          required
                          value={item.price}
                          onChange={(e) => updatePoItem(index, 'price', e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                          placeholder="Price"
                        />
                      </div>
                      <div className="md:col-span-2 flex items-center justify-between gap-2">
                        <input
                          type="number"
                          step="any"
                          value={item.taxRate}
                          onChange={(e) => updatePoItem(index, 'taxRate', e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                          placeholder="GST %"
                        />
                        {poForm.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removePoItem(index)}
                            className="text-red-505 hover:text-red-650 font-semibold cursor-pointer"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 bg-slate-50">
              <button
                type="button"
                onClick={closePoModal}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 text-xs font-semibold cursor-pointer transition-all bg-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer shadow-lg shadow-blue-500/10 transition-colors"
              >
                {loading ? (isEditingOrder ? 'Saving Changes...' : 'Generating official PDF...') : (isEditingOrder ? 'Save Changes' : 'Provision Purchase Order')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= MODAL: ADD/EDIT PURCHASE ENTRY (VOUCHER) ================= */}
      {
        showAddEntry && (
          <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in">
            <form
              onSubmit={handleEntrySubmit}
              className="w-full max-w-4xl bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col max-h-[95vh] overflow-hidden text-slate-800 animate-scale-up"
            >
              <div className="flex items-center justify-between px-6 py-4 bg-white">
                <h3 className="text-base font-bold text-slate-900">
                  {isEditingEntry
                    ? 'Edit Purchase Voucher Details'
                    : isRepeatingEntry
                      ? 'Repeat Purchase'
                      : 'Log Physical Purchase Entry Voucher'}
                </h3>
                <button
                  type="button"
                  onClick={closeEntryModal}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  ✕
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-5 custom-scrollbar bg-white">
                {isRepeatingEntry && (
                  <div className="bg-blue-50 border border-blue-200 text-blue-800 rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2">
                    <Repeat size={14} className="text-blue-600 shrink-0" />
                    <span>
                      Details copied from previous purchase{repeatSourceVoucher ? ` (${repeatSourceVoucher})` : ''}. Review and edit before saving.
                    </span>
                  </div>
                )}

                {/* SECTION A: Supplier & Company Profile */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
                  <h4 className="text-xs font-extrabold text-blue-600 uppercase tracking-wider">A.Vendor Details</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider">Select Vendor</label>
                        {hasPermission(currentUser, 'vendors', 'create') && (
                          <button
                            type="button"
                            onClick={openCreateVendorModal}
                            className="text-[10px] font-bold text-blue-600 hover:text-blue-500 cursor-pointer"
                          >
                            + Add Vendor
                          </button>
                        )}
                      </div>
                      <select
                        required
                        value={entryForm.vendor}
                        onChange={(e) => handleEntryFieldChange('vendor', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3 text-slate-800 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
                      >
                        {entryVendors.length === 0 && <option value="">No vendors yet — click + Add Vendor</option>}
                        {entryVendors.map(ven => (
                          <option key={ven._id} value={ven._id}>{ven.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Name</label>
                      <input
                        type="text"
                        required
                        value={entryForm.supplierName}
                        onChange={(e) => handleEntryFieldChange('supplierName', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                        placeholder="e.g. OfficeHub Supplies"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Vendor GSTIN (Optional)</label>
                      <input
                        type="text"
                        value={entryForm.supplierGSTIN}
                        onChange={(e) => handleEntryFieldChange('supplierGSTIN', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                        placeholder="e.g. 29GGSSS1234F1Z5"
                      />
                    </div>
                  </div>
                </div>

                {/* SECTION B: Voucher & Reference Information */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
                  <h4 className="text-xs font-extrabold text-blue-600 uppercase tracking-wider">B.Invoices Info</h4>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Voucher Date</label>
                      <input
                        type="date"
                        required
                        value={entryForm.purchaseDate}
                        onChange={(e) => handleEntryFieldChange('purchaseDate', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">Supplier Invoice Number</label>
                      <input
                        type="text"
                        required
                        value={entryForm.invoiceNumber}
                        onChange={(e) => handleEntryFieldChange('invoiceNumber', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                        placeholder="e.g. AWS-99234"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">Supplier Invoice Date</label>
                      <input
                        type="date"
                        required
                        value={entryForm.invoiceDate}
                        onChange={(e) => handleEntryFieldChange('invoiceDate', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">Payment Due Date</label>
                      <input
                        type="date"
                        required
                        value={entryForm.dueDate}
                        onChange={(e) => handleEntryFieldChange('dueDate', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* SECTION C: Purchase Items Table */}
                <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-white">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold text-blue-600 uppercase tracking-wider">C. Purchase Items Table</h4>
                    <button
                      type="button"
                      onClick={addEntryItem}
                      className="text-xs text-blue-600 hover:text-blue-500 font-bold cursor-pointer transition-colors"
                    >
                      + Add Item Line
                    </button>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs min-w-[860px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                          <th className="py-2.5 px-3 text-center w-9">#</th>
                          <th className="py-2.5 px-3 min-w-[200px]">Item Name / Description</th>
                          <th className="py-2.5 px-2.5 min-w-[90px]">HSN/SAC</th>
                          <th className="py-2.5 px-2 text-center min-w-[74px]">Quantity</th>
                          <th className="py-2.5 px-2 text-center min-w-[68px]">Unit</th>
                          <th className="py-2.5 px-2 text-right min-w-[96px]">Price</th>
                          <th className="py-2.5 px-2 text-center min-w-[72px]">Disc %</th>
                          <th className="py-2.5 px-2 text-center min-w-[86px]">GST %</th>
                          <th className="py-2.5 px-3 text-right min-w-[100px]">Total</th>
                          <th className="py-2.5 px-2 text-center w-12">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {entryForm.items.map((item, index) => (
                          <tr key={index} className="align-middle hover:bg-slate-50/60">
                            <td className="py-2.5 px-3 text-center font-bold text-slate-500">
                              {index + 1}
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="text"
                                required
                                value={item.name}
                                onChange={(e) => updateEntryItem(index, 'name', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500"
                                placeholder="e.g. Dell Latitude 7420 Laptop"
                              />
                            </td>
                            <td className="py-2.5 px-2.5">
                              <input
                                type="text"
                                value={item.code || ''}
                                onChange={(e) => updateEntryItem(index, 'code', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                                placeholder="8471"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="number"
                                step="any"
                                required
                                value={item.quantity}
                                onChange={(e) => updateEntryItem(index, 'quantity', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-800 text-center focus:outline-none focus:border-blue-500"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="text"
                                value={item.unit || 'Pcs'}
                                onChange={(e) => updateEntryItem(index, 'unit', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-800 text-center focus:outline-none focus:border-blue-500"
                                placeholder="Pcs"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="number"
                                step="any"
                                required
                                value={item.price}
                                onChange={(e) => updateEntryItem(index, 'price', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 text-right focus:outline-none focus:border-blue-500"
                                placeholder="0"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                max="100"
                                value={item.discountValue}
                                onChange={(e) => updateEntryItem(index, 'discountValue', e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-800 text-center focus:outline-none focus:border-blue-500"
                                placeholder="0"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <select
                                value={item.taxRate ?? 18}
                                onChange={(e) => updateEntryItem(index, 'taxRate', Number(e.target.value))}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-800 cursor-pointer focus:outline-none focus:border-blue-500"
                              >
                                <option value={0}>0%</option>
                                <option value={5}>5%</option>
                                <option value={12}>12%</option>
                                <option value={18}>18%</option>
                                <option value={28}>28%</option>
                              </select>
                            </td>
                            <td className="py-2.5 px-3 text-right font-extrabold text-slate-800 whitespace-nowrap">
                              {currencySymbol}{(item.totalItemAmount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              {entryForm.items.length > 1 ? (
                                <button
                                  type="button"
                                  onClick={() => removeEntryItem(index)}
                                  title="Remove item line"
                                  className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer transition-colors"
                                >
                                  <Trash size={14} />
                                </button>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* SECTION D: Additional Charges & Remarks */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                    <h4 className="text-xs font-extrabold text-blue-600 uppercase tracking-wider">D. Additional Charges</h4>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[10px] text-slate-500 font-bold mb-1">Transportation Charges</label>
                        <input
                          type="number"
                          step="any"
                          value={entryForm.transportationCharges}
                          onChange={(e) => handleEntryFieldChange('transportationCharges', e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 font-bold mb-1">Packing Charges</label>
                        <input
                          type="number"
                          step="any"
                          value={entryForm.packingCharges}
                          onChange={(e) => handleEntryFieldChange('packingCharges', e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 font-bold mb-1">Loading/Unloading Charges</label>
                        <input
                          type="number"
                          step="any"
                          value={entryForm.loadingUnloadingCharges}
                          onChange={(e) => handleEntryFieldChange('loadingUnloadingCharges', e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 font-bold mb-1">Other Charges</label>
                        <input
                          type="number"
                          step="any"
                          value={entryForm.otherCharges}
                          onChange={(e) => handleEntryFieldChange('otherCharges', e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 flex flex-col justify-between">
                    <h4 className="text-xs font-extrabold text-blue-600 uppercase tracking-wider">E. Document Bill Upload</h4>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-505 uppercase tracking-wider mb-1.5">Supplier Invoice File Upload</label>
                      <div
                        onClick={() => invoiceFileInput.current.click()}
                        className="w-full bg-white border border-dashed border-slate-300 hover:border-blue-500 rounded-xl py-4 flex items-center justify-center gap-3 cursor-pointer transition-all"
                      >
                        <FolderOpen className="text-blue-500" size={16} />
                        <span className="text-xs font-semibold text-slate-600">
                          {invoiceFile ? invoiceFile.name : (entryForm.invoiceUrl ? 'File already uploaded (Click to change)' : 'Select Invoice Attachment')}
                        </span>
                        <input
                          type="file"
                          ref={invoiceFileInput}
                          onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                              setInvoiceFile(e.target.files[0]);
                            }
                          }}
                          className="hidden"
                          accept=".pdf,.png,.jpg,.jpeg"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">Remarks / Internal Audit Notes</label>
                      <textarea
                        rows="2"
                        value={entryForm.notes}
                        onChange={(e) => handleEntryFieldChange('notes', e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs focus:outline-none focus:border-blue-500 resize-none"
                        placeholder="Remarks..."
                      />
                    </div>
                  </div>
                </div>

                {/* SECTION F: Payment Information */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-extrabold text-blue-600 uppercase tracking-wider">F. Payment Details</h4>
                    {entryForm.paymentStatus && (
                      <span className={`text-[9px] font-black px-2 py-0.5 rounded-full border ${entryForm.paymentStatus === 'Paid' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                        entryForm.paymentStatus === 'Partial' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                          'bg-red-50 text-red-700 border-red-200'
                        }`}>
                        {entryForm.paymentStatus === 'Paid' ? '✓ Fully Paid' :
                          entryForm.paymentStatus === 'Partial' ? ' Partial Payment' :
                            'Unpaid'}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1.5">Amount Paid</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={entryForm.amountPaid}
                        onChange={(e) => handleEntryFieldChange('amountPaid', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3 text-xs focus:outline-none focus:border-blue-500 font-bold text-slate-800"
                        placeholder="0"
                      />

                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1.5">Payment Mode</label>
                      <select
                        value={entryForm.paymentMode}
                        onChange={(e) => handleEntryFieldChange('paymentMode', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3 text-slate-800 text-xs focus:outline-none focus:border-blue-500 cursor-pointer"
                      >
                        <option value="Cash">Cash Handover</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                        <option value="UPI">UPI Payment</option>
                        <option value="Cheque">Bank Cheque</option>
                        <option value="Credit">Credit Outstanding</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1.5">Ref Transaction / Cheque Number</label>
                      <input
                        type="text"
                        value={entryForm.paymentReferenceNumber}
                        onChange={(e) => handleEntryFieldChange('paymentReferenceNumber', e.target.value)}
                        className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                        placeholder="e.g. TXN9934242"
                      />
                    </div>
                  </div>
                </div>

                {/* SECTION G: Summary details */}
                <div className="bg-slate-950 text-slate-100 p-6 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-widest">Financial Voucher Summary</h4>
                  </div>
                  <div className="flex flex-wrap gap-6 text-xs text-slate-300">
                    <p>Subtotal: <span className="font-extrabold text-slate-100">{currencySymbol}{(entryForm.subTotal || 0).toLocaleString()}</span></p>
                    <p>Discount: <span className="font-extrabold text-red-400">-{currencySymbol}{(entryForm.totalDiscount || 0).toLocaleString()}</span></p>
                    <p>GST: <span className="font-extrabold text-amber-300">+{currencySymbol}{(entryForm.taxTotal || 0).toLocaleString()}</span></p>
                    <p>Charges: <span className="font-extrabold text-slate-100">+{currencySymbol}{(entryForm.additionalChargesTotal || 0).toLocaleString()}</span></p>
                    <p className="border-l border-slate-800 pl-4 text-sm font-extrabold">Grand Total: <span className="text-emerald-400">{currencySymbol}{(entryForm.grandTotal || 0).toLocaleString()}</span></p>
                    <p className="border-l border-slate-800 pl-4 text-sm font-extrabold">Dues Pending: <span className="text-red-400">{currencySymbol}{(Number(entryForm.amountDue) || 0).toLocaleString()}</span></p>
                  </div>
                </div>

              </div>

              <div className="flex justify-end gap-3 px-6 py-4 bg-slate-50">
                <button
                  type="button"
                  onClick={closeEntryModal}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 text-xs font-semibold cursor-pointer transition-all bg-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer shadow-lg shadow-blue-500/10 transition-all"
                >
                  {loading
                    ? 'Processing ledger transactions...'
                    : (isEditingEntry ? 'Save Changes' : isRepeatingEntry ? 'Create Repeated Purchase' : 'Log Purchase Entry Voucher')}
                </button>
              </div>
            </form>
          </div>
        )
      }

      {/* ================= DOCUMENT VIEWER MODAL ================= */}
      {
        showDocViewer && (
          <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[60] flex items-center justify-center p-6 animate-fade-in">
            <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-3xl p-6 h-[85vh] flex flex-col shadow-2xl relative">
              <div className="flex items-center justify-between mb-4 pb-3">
                <div>
                  <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
                    <FileText className="text-blue-500" size={18} /> Document Preview
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">{docName}</p>
                </div>
                <div className="flex items-center gap-3">
                  <a
                    href={resolveAssetUrl(docUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    download="invoice"
                    className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold border border-slate-200 flex items-center gap-1.5 transition-all"
                  >
                    Download Invoice
                  </a>
                  <button
                    onClick={() => setShowDocViewer(false)}
                    className="text-slate-500 hover:text-slate-700 cursor-pointer px-3 py-2 rounded-xl hover:bg-slate-100 transition-all font-bold text-xs bg-white border border-slate-200"
                  >
                    ✕ Close
                  </button>
                </div>
              </div>

              <div className="flex-1 bg-slate-50 rounded-2xl overflow-hidden border border-slate-200 flex items-center justify-center relative">
                {docUrl.toLowerCase().startsWith('data:application/pdf') || docUrl.toLowerCase().endsWith('.pdf') ? (
                  <iframe
                    src={resolveAssetUrl(docUrl)}
                    className="w-full h-full border-0"
                    title="Document Preview"
                  />
                ) : (
                  <img
                    src={resolveAssetUrl(docUrl)}
                    alt="Document Preview"
                    className="max-w-full max-h-full object-contain"
                  />
                )}
              </div>
            </div>
          </div>
        )}

      <DocumentPreviewModal
        isOpen={Boolean(showPoPreviewModal && selectedPo)}
        onClose={() => {
          setShowPoPreviewModal(false);
          setSelectedPo(null);
        }}
        title="PO Document Viewer"
        icon={<ShoppingBag size={20} className="text-blue-500" />}
        previewEndpoint={selectedPo ? `/purchase-orders/${selectedPo._id}/preview` : ''}
        downloadEndpoint={selectedPo ? `/purchase-orders/${selectedPo._id}/download?format=pdf` : ''}
        downloadFilename={`${selectedPo?.poNumber || 'purchase-order'}.pdf`}
        docxEndpoint={selectedPo ? `/purchase-orders/${selectedPo._id}/download?format=docx` : ''}
        docxFilename={`${selectedPo?.poNumber || 'purchase-order'}.docx`}
        closeLabel="Close Preview"
      />

      {/* ================= MODAL: PURCHASE ENTRY SPECS VIEWER ================= */}
      {
        showEntryPreviewModal && selectedEntry && (() => {
          const activeCompany = selectedEntry.companyId && typeof selectedEntry.companyId === 'object'
            ? selectedEntry.companyId
            : (companyProfiles.find(p => p._id === selectedEntry.companyId) || companyProfiles[0] || {});

          return (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-start justify-center p-4 sm:p-6 overflow-y-auto animate-fade-in">
              <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-2xl relative my-8">

                <button
                  onClick={() => {
                    setShowEntryPreviewModal(false);
                    setSelectedEntry(null);
                  }}
                  className="absolute top-6 right-6 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer p-1.5 hover:bg-slate-105 rounded-lg"
                >
                  <X size={20} />
                </button>

                <div className="pb-2 mb-6">

                  <h3 className="text-xl font-black text-slate-900 flex items-center gap-2">
                    <Landmark size={20} className="text-blue-500" />
                    Goods Inward Specification Auditor
                  </h3>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch text-slate-800">

                  {/* LEFT SIDE: ASSETS SPECS AND AUDIT INFORMATION */}
                  <div className="lg:col-span-6 space-y-6">

                    {/* Meta details card */}
                    <div className="bg-slate-50 border border-slate-200 p-5 rounded-2xl space-y-3 shadow-sm">
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider pb-1">Purchase Details</h4>

                      <div className="grid grid-cols-2 gap-4 text-xs">
                        <div>
                          <p className="text-slate-500 font-medium">Voucher Number</p>
                          <p className="font-extrabold text-blue-600 mt-0.5">{selectedEntry.purchaseVoucherNumber || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-500 font-medium">Voucher Date</p>
                          <p className="font-extrabold text-slate-800 mt-0.5">
                            {selectedEntry.purchaseDate ? new Date(selectedEntry.purchaseDate).toLocaleDateString('en-GB') : 'N/A'}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500 font-medium">Supplier Reference Invoice</p>
                          <p className="font-extrabold text-slate-850 mt-0.5">{selectedEntry.invoiceNumber} ({selectedEntry.invoiceDate ? new Date(selectedEntry.invoiceDate).toLocaleDateString('en-GB') : 'N/A'})</p>
                        </div>
                        <div>
                          <p className="text-slate-500 font-medium">Company Profile</p>
                          <p className="font-extrabold text-slate-800 mt-0.5">{activeCompany.companyName || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-500 font-medium">Supplier Name</p>
                          <p className="font-extrabold text-slate-800 mt-0.5">{selectedEntry.supplierName || selectedEntry.vendor?.name || 'N/A'}</p>
                        </div>
                        {selectedEntry.supplierGSTIN && (
                          <div>
                            <p className="text-slate-505 font-medium">Supplier GSTIN</p>
                            <p className="font-extrabold text-slate-800 mt-0.5">{selectedEntry.supplierGSTIN}</p>
                          </div>
                        )}
                        <div>
                          <p className="text-slate-505 font-medium">Linked PO Reference</p>
                          <p className="font-semibold text-blue-600 mt-0.5">{selectedEntry.poRef?.poNumber || 'Direct Purchase / No PO'}</p>
                        </div>
                        <div>
                          <p className="text-slate-550 font-medium">Payment Due Date</p>
                          <p className="font-semibold text-slate-700 mt-0.5">
                            {selectedEntry.dueDate ? new Date(selectedEntry.dueDate).toLocaleDateString('en-GB') : 'N/A'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Financial Ledger Audit */}
                    <div className="bg-slate-50 border border-slate-200 p-5 rounded-2xl space-y-3 shadow-sm">
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider pb-1">Financial Allocation Audit</h4>

                      <div className="grid grid-cols-3 gap-4 text-center">
                        <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-sm">
                          <p className="text-[10px] text-slate-500 font-bold uppercase">Total Bill Amt</p>
                          <p className="font-black text-slate-900 text-sm mt-1">{currencySymbol}{(selectedEntry.grandTotal || selectedEntry.totalAmount || 0).toLocaleString()}</p>
                        </div>
                        <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-sm">
                          <p className="text-[10px] text-slate-500 font-bold uppercase">Paid amount</p>
                          <p className="font-black text-emerald-600 text-sm mt-1">{currencySymbol}{(selectedEntry.amountPaid || 0).toLocaleString()}</p>
                        </div>
                        <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-sm">
                          <p className="text-[10px] text-slate-500 font-bold uppercase">Outstanding</p>
                          <p className={`font-black text-sm mt-1 ${selectedEntry.amountDue > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                            {currencySymbol}{(selectedEntry.amountDue || 0).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2 text-xs pt-2 text-slate-600">
                        <div className="flex justify-between">
                          <span>Payment Status:</span>
                          <span className={`inline-flex text-[9px] font-black px-2 py-0.5 rounded-full border ${selectedEntry.paymentStatus === 'Paid'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : selectedEntry.paymentStatus === 'Partial'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                            }`}>
                            {selectedEntry.paymentStatus}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Payment Mode:</span>
                          <span className="font-bold text-slate-800">{selectedEntry.paymentMode || 'Cash'}</span>
                        </div>
                        {selectedEntry.paymentReferenceNumber && (
                          <div className="flex justify-between">
                            <span>Ref Reference Number:</span>
                            <span className="font-mono text-slate-800">{selectedEntry.paymentReferenceNumber}</span>
                          </div>
                        )}
                        {(selectedEntry.additionalChargesTotal > 0) && (
                          <div className="flex justify-between border-t border-slate-200 pt-2">
                            <span>Additional Charges total:</span>
                            <span className="font-bold text-slate-805">{currencySymbol}{(selectedEntry.additionalChargesTotal || 0).toLocaleString()}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Acquired Assets Specs Breakdown */}
                    <div className="bg-slate-50 border border-slate-200 p-5 rounded-2xl space-y-3 shadow-sm">
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider pb-1">Acquired Assets Specifications</h4>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse border border-slate-200 text-xs">
                          <thead>
                            <tr className="bg-slate-100 text-slate-600 uppercase text-[9px] font-bold tracking-wider border-b border-slate-200">
                              <th className="p-3">Asset Description</th>
                              <th className="p-3 text-center">Acquired Qty</th>
                              <th className="p-3 text-right">Acquisition Unit cost</th>
                              <th className="p-3 text-right">Net Value</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 text-slate-700 bg-white">
                            {(selectedEntry.items || []).map((item, index) => {
                              return (
                                <tr key={index} className="hover:bg-slate-55">
                                  <td className="p-3 leading-tight">
                                    <p className="font-semibold text-slate-900">{item.name}</p>
                                    {item.description && (
                                      <p className="text-[10px] text-slate-500 mt-0.5">{item.description}</p>
                                    )}
                                    <p className="text-[9px] text-slate-450 font-mono mt-0.5">
                                      HSN/SAC: {item.code || 'N/A'}{Number(item.taxRate) > 0 ? ` • GST: ${item.taxRate}%` : ''}
                                    </p>
                                  </td>
                                  <td className="p-3 text-center font-bold text-slate-600">
                                    {item.quantity} {item.unit || 'Pcs'}
                                  </td>
                                  <td className="p-3 text-right font-bold text-slate-900">
                                    <p>{currencySymbol}{(item.price || 0).toLocaleString()}</p>
                                    {item.discountValue > 0 && (
                                      <p className="text-[9px] text-red-500 font-normal">Discount: -{currencySymbol}{(item.discountAmount || 0).toLocaleString()}</p>
                                    )}
                                  </td>
                                  <td className="p-3 text-right font-black text-slate-950">
                                    {currencySymbol}{(item.totalItemAmount || 0).toLocaleString()}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                  </div>

                  {/* RIGHT SIDE: CORRESPONDING SUPPLIER INVOICE DOCUMENT PREVIEW */}
                  <div className="lg:col-span-6 flex flex-col space-y-4">
                    <div className="flex items-center justify-between text-slate-800">
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                        <FileText className="text-blue-500" size={14} /> Supporting Physical Bill PDF / Image
                      </h4>
                      {selectedEntry.invoiceUrl && (
                        <a
                          href={resolveAssetUrl(selectedEntry.invoiceUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10px] font-extrabold text-blue-600 hover:text-blue-500 hover:underline cursor-pointer"
                        >
                          Open Fullscreen ↗
                        </a>
                      )}
                    </div>

                    <div className="flex-1 min-h-[400px] bg-white rounded-2xl overflow-hidden border border-slate-200 flex items-center justify-center relative shadow-sm">
                      {selectedEntry.invoiceUrl ? (
                        selectedEntry.invoiceUrl.toLowerCase().startsWith('data:application/pdf') || selectedEntry.invoiceUrl.toLowerCase().endsWith('.pdf') ? (
                          <iframe
                            src={resolveAssetUrl(selectedEntry.invoiceUrl)}
                            className="w-full h-full border-0"
                            title="Supplier Invoice Preview"
                          />
                        ) : (
                          <img
                            src={resolveAssetUrl(selectedEntry.invoiceUrl)}
                            alt="Supplier Invoice Preview"
                            className="max-w-full max-h-full object-contain p-2"
                          />
                        )
                      ) : (
                        <div className="text-center text-xs text-slate-450 font-semibold p-6 select-none">
                          No supporting physical supplier bill document uploaded for this entry.
                        </div>
                      )}
                    </div>
                  </div>

                </div>

                <div className="flex flex-wrap justify-end gap-3 mt-6 pt-2">
                  {hasPermission(currentUser, 'purchases', 'create') && (
                    <button
                      type="button"
                      onClick={() => {
                        const entryToRepeat = selectedEntry;
                        setShowEntryPreviewModal(false);
                        setSelectedEntry(null);
                        handleRepeatEntry(entryToRepeat);
                      }}
                      className="px-5 py-2.5 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-600 text-xs font-semibold cursor-pointer transition-colors shadow-sm flex items-center gap-2"
                    >
                      <Repeat size={13} />
                      Repeat Purchase
                    </button>
                  )}
                  <button
                    disabled={downloadingPvId === selectedEntry._id}
                    onClick={() => downloadVoucherPDF(selectedEntry._id, selectedEntry.purchaseVoucherNumber)}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50"
                  >
                    {downloadingPvId === selectedEntry._id ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Download size={13} />
                    )}
                    Download PDF
                  </button>
                  <button
                    onClick={() => {
                      setShowEntryPreviewModal(false);
                      setSelectedEntry(null);
                    }}
                    className="px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 hover:text-slate-750 text-xs font-semibold cursor-pointer transition-colors bg-white animate-fade-in"
                  >
                    Close Specs Auditor
                  </button>
                </div>

              </div>
            </div>
          );
        })()
      }

      {/* ================= MODAL: VENDOR DETAILS & ALL TRANSACTIONS ================= */}
      {showVendorDetailsModal && vendorDetailsData?.vendor && (() => {
        const ven = vendorDetailsData.vendor;
        const summary = vendorDetailsData.summary || {};
        const venOrders = vendorDetailsData.purchaseOrders || [];
        const venExpenses = vendorDetailsData.expenses || [];

        return (
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-start justify-center p-4 sm:p-6 overflow-y-auto animate-fade-in">
            <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-2xl relative my-8 text-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowVendorDetailsModal(false);
                  setVendorDetailsData(null);
                }}
                className="absolute top-6 right-6 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer p-1.5 hover:bg-slate-100 rounded-lg"
              >
                <X size={20} />
              </button>

              <div className="pb-4 mb-6">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <Building size={18} className="text-blue-600" />
                  <h3 className="text-xl font-black text-slate-900">{ven.name}</h3>
                  {ven.category && (
                    <span className="text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-0.5 rounded-full">
                      {ven.category}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 font-medium">
                  Complete vendor profile, address, compliance certificates, and transaction history
                </p>
              </div>

              {vendorDetailsLoading ? (
                <div className="text-slate-500 text-center py-20">
                  <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
                  <p className="text-xs font-bold tracking-wide text-slate-500">Loading vendor profile and transactions...</p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Transaction KPIs */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Billed</span>
                      <p className="text-lg font-black text-slate-900 mt-1">{currencySymbol}{(summary.totalBilled || 0).toLocaleString()}</p>
                      <span className="text-[10px] text-slate-500">{summary.purchaseEntryCount || 0} purchase bills</span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Paid</span>
                      <p className="text-lg font-black text-emerald-600 mt-1">{currencySymbol}{(summary.totalPaid || 0).toLocaleString()}</p>
                      <span className="text-[10px] text-slate-500">Settled via vouchers</span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Outstanding Due</span>
                      <p className={`text-lg font-black mt-1 ${(summary.totalDue || 0) > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                        {currencySymbol}{(summary.totalDue || 0).toLocaleString()}
                      </p>
                      <span className="text-[10px] text-slate-500">Remaining payable</span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Transactions</span>
                      <p className="text-lg font-black text-blue-600 mt-1">{summary.totalTransactions || 0}</p>
                      <span className="text-[10px] text-slate-500">{summary.purchaseOrderCount || 0} POs • {summary.expenseCount || 0} expenses</span>
                    </div>
                  </div>

                  {/* Vendor Profile, Address, Bank & Certifications */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3">
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider">Vendor Contact & Address Details</h4>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Contact Person</p>
                          <p className="font-bold text-slate-800 mt-0.5">{ven.contactPerson || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Category</p>
                          <p className="font-bold text-slate-800 mt-0.5">{ven.category || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Email</p>
                          <p className="font-bold text-slate-800 mt-0.5 break-all">{ven.email || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Phone</p>
                          <p className="font-bold text-slate-800 mt-0.5">{ven.phone || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">GSTIN</p>
                          <p className="font-bold text-slate-800 mt-0.5">{ven.gstNumber || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">PAN Number</p>
                          <p className="font-bold text-slate-800 mt-0.5">{ven.panNumber || ven.panNumner || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Type of Payment</p>
                          <p className="font-bold text-slate-800 mt-0.5">
                            {ven.paymentTerms || 'N/A'}
                          </p>
                        </div>
                        <div className="col-span-2 bg-white border border-slate-200 rounded-xl p-3 space-y-1">
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Billing Address</p>
                          <p className="font-bold text-slate-800">
                            {formatVendorAddress(ven.billingAddress, ven) || 'N/A'}
                          </p>
                          {ven.billingAddress?.attention && (
                            <p className="text-[11px] text-slate-500">Attn: {ven.billingAddress.attention}{ven.billingAddress.phone ? ` • ${ven.billingAddress.phone}` : ''}</p>
                          )}
                        </div>
                        <div className="col-span-2 bg-white border border-slate-200 rounded-xl p-3 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-slate-400 font-semibold text-[10px] uppercase">Shipping Address</p>
                            {ven.shippingSameAsBilling && (
                              <span className="text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full">
                                Same as Billing
                              </span>
                            )}
                          </div>
                          <p className="font-bold text-slate-800">
                            {formatVendorAddress(ven.shippingAddress) || (ven.shippingSameAsBilling ? formatVendorAddress(ven.billingAddress, ven) : '') || 'N/A'}
                          </p>
                          {ven.shippingAddress?.attention && (
                            <p className="text-[11px] text-slate-500">Attn: {ven.shippingAddress.attention}{ven.shippingAddress.phone ? ` • ${ven.shippingAddress.phone}` : ''}</p>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-6">
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3">
                        <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider">Bank Account Details</h4>
                        <div className="grid grid-cols-2 gap-3 text-xs">
                          <div>
                            <p className="text-slate-400 font-semibold text-[10px] uppercase">Account Holder</p>
                            <p className="font-bold text-slate-800 mt-0.5">{ven.accountHolderName || 'N/A'}</p>
                          </div>
                          <div>
                            <p className="text-slate-400 font-semibold text-[10px] uppercase">Bank Name</p>
                            <p className="font-bold text-slate-800 mt-0.5">{ven.bankName || 'N/A'}</p>
                          </div>
                          <div>
                            <p className="text-slate-400 font-semibold text-[10px] uppercase">Account Number</p>
                            <p className="font-bold text-slate-800 mt-0.5 font-mono">{ven.accountNumber || 'N/A'}</p>
                          </div>
                          <div>
                            <p className="text-slate-400 font-semibold text-[10px] uppercase">IFSC Code</p>
                            <p className="font-bold text-slate-800 mt-0.5 font-mono">{ven.ifscCode || 'N/A'}</p>
                          </div>
                        </div>
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3">
                        <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider">Certifications</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          {VENDOR_CERTIFICATIONS.map((cert) => (
                            <div key={cert.key} className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-700 text-[11px] truncate">{cert.label}</span>
                              {ven[cert.urlKey] ? (
                                <button
                                  type="button"
                                  onClick={() => handleViewDocument(ven[cert.urlKey], `${ven.name} — ${cert.label}`)}
                                  className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-lg cursor-pointer shrink-0"
                                >
                                  <Eye size={11} />
                                  View
                                </button>
                              ) : (
                                <span className="text-[10px] font-semibold text-slate-400 shrink-0">Not Uploaded</span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Purchase Orders Table (shown if vendor has POs) */}
                  {venOrders.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider">Purchase Orders ({venOrders.length})</h4>
                      <div className="overflow-x-auto border border-slate-200 rounded-2xl bg-white">
                        <table className="w-full text-left border-collapse text-xs text-slate-700">
                          <thead>
                            <tr className="bg-slate-100 text-[10px] font-bold text-slate-500 border-b border-slate-200 uppercase tracking-wider">
                              <th className="p-3">PO Number</th>
                              <th className="p-3">Date</th>
                              <th className="p-3 text-right">Tax</th>
                              <th className="p-3 text-right">Total Amount</th>
                              <th className="p-3">Status</th>
                              <th className="p-3 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {venOrders.map((po) => (
                              <tr key={po._id} className="hover:bg-slate-50">
                                <td className="p-3 font-bold text-blue-600">{po.poNumber}</td>
                                <td className="p-3 text-slate-500">{new Date(po.createdAt).toLocaleDateString('en-GB')}</td>
                                <td className="p-3 text-right text-slate-600">{currencySymbol}{(po.taxAmount || 0).toLocaleString()}</td>
                                <td className="p-3 text-right font-bold text-slate-900">{currencySymbol}{(po.totalAmount || 0).toLocaleString()}</td>
                                <td className="p-3 font-semibold">{po.status}</td>
                                <td className="p-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => downloadPO(po._id, po.poNumber)}
                                    className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                                  >
                                    Download PO
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Expenses paid to vendor name (shown if any match) */}
                  {venExpenses.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider">Direct Expenses Logged ({venExpenses.length})</h4>
                      <div className="overflow-x-auto border border-slate-200 rounded-2xl bg-white">
                        <table className="w-full text-left border-collapse text-xs text-slate-700">
                          <thead>
                            <tr className="bg-slate-100 text-[10px] font-bold text-slate-500 border-b border-slate-200 uppercase tracking-wider">
                              <th className="p-3">Title</th>
                              <th className="p-3">Category</th>
                              <th className="p-3">Date</th>
                              <th className="p-3">Payment Method</th>
                              <th className="p-3 text-right">Amount</th>
                              <th className="p-3">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {venExpenses.map((exp) => (
                              <tr key={exp._id} className="hover:bg-slate-50">
                                <td className="p-3 font-bold text-slate-800">{exp.title}</td>
                                <td className="p-3 text-slate-600">{exp.category?.name || 'Uncategorized'}</td>
                                <td className="p-3 text-slate-500">{new Date(exp.date).toLocaleDateString('en-GB')}</td>
                                <td className="p-3 text-slate-600">{exp.paymentMethod}</td>
                                <td className="p-3 text-right font-bold text-slate-900">{currencySymbol}{(exp.amount || 0).toLocaleString()}</td>
                                <td className="p-3 font-semibold">{exp.paymentStatus}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                </div>
              )}

              <div className="flex justify-end gap-3 mt-6 pt-4">
                {hasPermission(currentUser, 'vendors', 'edit') && (
                  <button
                    type="button"
                    onClick={() => openEditVendorModal(ven)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer transition-colors bg-white"
                  >
                    <Edit size={13} /> Edit Vendor
                  </button>
                )}
                {hasPermission(currentUser, 'vendors', 'delete') && (
                  <button
                    type="button"
                    onClick={() => handleDeleteVendor(ven)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-red-200 hover:bg-red-50 text-red-600 text-xs font-bold cursor-pointer transition-colors bg-white"
                  >
                    <Trash size={13} /> Delete Vendor
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowVendorDetailsModal(false);
                    setVendorDetailsData(null);
                  }}
                  className="px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-semibold cursor-pointer transition-colors bg-white"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= MODAL: SUPPLIER AUDIT LEDGER TRANSACTION STATEMENT ================= */}
      {
        showLedgerModal && selectedVendorForLedger && (
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 sm:p-6 overflow-hidden animate-fade-in">
            <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-2xl relative flex flex-col max-h-[85vh] overflow-hidden">

              <button
                onClick={() => {
                  setShowLedgerModal(false);
                  setSelectedVendorForLedger(null);
                  setLedgerData([]);
                }}
                className="absolute top-6 right-6 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer p-1.5 hover:bg-slate-100 rounded-lg animate-fade-in z-20"
              >
                <X size={20} />
              </button>

              <div className="pb-4 shrink-0">
                <h3 className="text-lg font-black text-slate-900 flex items-center gap-2">
                  <BookOpen size={18} className="text-blue-500" />
                  Ledger: {selectedVendorForLedger.name}
                </h3>
              </div>

              {ledgerLoading ? (
                <div className="text-slate-500 text-center py-16">
                  <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4 font-bold"></div>
                  <p className="text-xs font-bold tracking-wide text-slate-500 mt-2">Reassembling supplier ledger transactions...</p>
                </div>
              ) : (
                <div className="flex-1 min-h-0 flex flex-col gap-4">
                  <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto border border-slate-200 rounded-2xl bg-white">
                    <table className="w-full text-left border-collapse text-xs text-slate-700">
                      <thead className="sticky top-0 z-10 bg-slate-100 shadow-[0_1px_0_0_#e2e8f0]">
                        <tr className="bg-slate-100 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                          <th className="p-3.5">Transaction Date</th>
                          <th className="p-3.5">Voucher Reference</th>
                          <th className="p-3.5">Description</th>
                          <th className="p-3.5 text-right">Debit (Payments Out)</th>
                          <th className="p-3.5 text-right">Credit (Purchases In)</th>
                          <th className="p-3.5 text-right bg-slate-100">Running Balance (Owed)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-slate-700 bg-white">
                        {ledgerData.length === 0 ? (
                          <tr>
                            <td colSpan="6" className="text-center py-12 text-slate-550 font-bold">
                              No ledger transactions logged yet for this vendor partner.
                            </td>
                          </tr>
                        ) : (
                          ledgerData.map((item, idx) => (
                            <tr key={idx} className="hover:bg-slate-50">
                              <td className="p-3.5 font-semibold text-slate-500 whitespace-nowrap">
                                {new Date(item.date).toLocaleDateString('en-GB')}
                              </td>
                              <td className="p-3.5 font-bold text-blue-600 whitespace-nowrap">{item.voucherNo}</td>
                              <td className="p-3.5 text-slate-500 font-medium">{item.notes}</td>
                              <td className="p-3.5 text-right font-extrabold text-emerald-600 whitespace-nowrap">
                                {item.debit > 0 ? `${currencySymbol}${item.debit.toLocaleString()}` : '—'}
                              </td>
                              <td className="p-3.5 text-right font-extrabold text-red-650 whitespace-nowrap">
                                {item.credit > 0 ? `${currencySymbol}${item.credit.toLocaleString()}` : '—'}
                              </td>
                              <td className="p-3.5 text-right font-black text-slate-900 bg-slate-50 whitespace-nowrap">
                                {currencySymbol}{item.balance.toLocaleString()}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl flex items-center justify-between text-xs shrink-0">
                    <span className="text-slate-600 font-bold">CURRENT TOTAL OUTSTANDING LIABILITY</span>
                    <span className="text-sm font-black text-red-650">
                      {currencySymbol}{(ledgerData[ledgerData.length - 1]?.balance || 0).toLocaleString()}/-
                    </span>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 mt-5 shrink-0">
                <button
                  onClick={() => {
                    setShowLedgerModal(false);
                    setSelectedVendorForLedger(null);
                    setLedgerData([]);
                  }}
                  className="px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-semibold cursor-pointer transition-colors"
                >
                  Close Statement
                </button>
              </div>

            </div>
          </div>
        )}
    </div>
  );
};

export default Purchases;
