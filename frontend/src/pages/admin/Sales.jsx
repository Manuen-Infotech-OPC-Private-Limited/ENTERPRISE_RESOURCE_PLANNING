import React, { useEffect, useRef, useState } from 'react';
import API from '../../services/api';
import { showAlert, showConfirm } from '../../components/ModalDialog';
import DocumentPreviewModal from '../../components/DocumentPreviewModal';
import { getStoredUser, hasPermission } from '../../superAdmin/permissions';
import {
  Plus,
  Trash,
  FileText,
  Calendar,
  Layers,
  CreditCard,
  User,
  ShoppingBag,
  AlertTriangle,
  Loader2,
  Download,
  X,
  Eye,
  FileSpreadsheet,
  Edit,
  Building,
  Users
} from 'lucide-react';

const PAYMENT_TYPES = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Credit Card',
  'Debit Card',
  'Cheque',
  'Other',
];

const getPaymentSummaryText = (inv) => {
  const paid = Number(inv?.amountPaid || 0);
  const entries = Array.isArray(inv?.payments) ? inv.payments : [];
  if (entries.length === 0) {
    return paid > 0 ? 'Payment type: Not recorded' : '';
  }
  const uniqueTypes = [...new Set(entries.map((p) => p?.paymentType).filter(Boolean))];
  if (uniqueTypes.length === 0) return '';
  if (uniqueTypes.length === 1) return `Via: ${uniqueTypes[0]}`;
  if (uniqueTypes.length === 2) return `Via: ${uniqueTypes.join(', ')}`;
  return `Via: ${uniqueTypes[0]} +${uniqueTypes.length - 1} more`;
};

const SERVICE_CATEGORIES = [
  'Website Development',
  'Mobile App Development',
  'Software Development',
  'SaaS Services',
  'API Services',
  'Maintenance Services',
];

const BILLING_UNITS = [
  'Project',
  'Month',
  'Hour',
  'Day',
  'Year',
  'License',
  'Unit',
  'Pcs',
];

const EMPTY_PRODUCT_FORM = {
  name: '',
  category: 'Website Development',
  price: '',
  description: '',
  taxRate: '',
  hsnCode: '',
  unit: '',
};

const STANDARD_PAYMENT_TERMS = ['Immediate', 'Net 15', 'Net 30', 'Net 45', 'Net 60'];

const EMPTY_CUSTOMER_FORM = {
  name: '',
  companyName: '',
  category: '',
  contactPerson: '',
  email: '',
  phone: '',
  address: '',
  country: '',
  state: '',
  city: '',
  pincode: '',
  gstNumber: '',
  panNumber: '',
  paymentTerms: '',
  preferredPaymentMethod: '',
  bankName: '',
  accountNumber: '',
  ifscCode: '',
  accountHolderName: '',
  notes: '',
};

const Sales = () => {

  const [activeTab, setActiveTab] = useState('invoices'); // invoices, customers, products
  const [user, setUser] = useState(() => getStoredUser() || { role: 'admin' });
  const [loading, setLoading] = useState(false);

  // DB structures
  const [invoices, setInvoices] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [products, setProducts] = useState([]);
  const [productsError, setProductsError] = useState('');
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

  const companyCustomers = customers.filter(cust => {
    if (!effectiveCompanyId) return true;
    return getDocCompanyId(cust) === String(effectiveCompanyId);
  });

  const filteredInvoices = invoices.filter(inv => {
    const matchCompany = !effectiveCompanyId || getDocCompanyId(inv) === String(effectiveCompanyId);
    if (!matchCompany) return false;

    const invDate = new Date(inv.invoiceDate || inv.createdAt);
    const matchMonth = filterMonth === 'All' || (invDate.getMonth() + 1) === parseInt(filterMonth);
    const matchYear = filterYear === 'All' || invDate.getFullYear() === parseInt(filterYear);
    return matchMonth && matchYear;
  });

  const downloadCSVReport = () => {
    const headers = ['Invoice Number', 'Date', 'Customer Name', 'Customer Email', 'Customer Company', 'Subtotal', 'Tax Amount', 'Total Amount', 'Currency', 'Amount Paid', 'Amount Due', 'Payment Status'];
    const rows = filteredInvoices.map(inv => [
      inv.invoiceNumber,
      new Date(inv.invoiceDate || inv.createdAt).toLocaleDateString(),
      inv.customerName,
      inv.customerEmail,
      inv.customerCompany || '',
      (inv.baseAmount ?? 0).toFixed(2),
      (inv.taxAmount ?? 0).toFixed(2),
      (inv.totalAmount ?? 0).toFixed(2),
      activeCurrency,
      inv.amountPaid.toFixed(2),
      inv.amountDue.toFixed(2),
      inv.paymentStatus
    ]);

    const csvContent = "\uFEFF" + [headers.join(','), ...rows.map(e => e.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Sales_Report_${filterMonth === 'All' ? 'All_Months' : 'Month_' + filterMonth}_${filterYear === 'All' ? 'All_Years' : filterYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Modals / Toggles
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [isEditingProduct, setIsEditingProduct] = useState(false);
  const [editingProductId, setEditingProductId] = useState(null);
  const [productSaving, setProductSaving] = useState(false);
  const [prodUnitMode, setProdUnitMode] = useState('');
  const [customProdUnit, setCustomProdUnit] = useState('');
  const [productStatusUpdatingId, setProductStatusUpdatingId] = useState(null);
  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('All');
  const [productStatusFilter, setProductStatusFilter] = useState('All');
  const [productSortBy, setProductSortBy] = useState('recent');
  const [showAddInvoice, setShowAddInvoice] = useState(false);
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [isEditingCustomer, setIsEditingCustomer] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState(null);
  const [customerSaving, setCustomerSaving] = useState(false);
  const [customerPaymentTermsMode, setCustomerPaymentTermsMode] = useState('');
  const [customCustomerPaymentTerms, setCustomCustomerPaymentTerms] = useState('');
  const [legacyCustomerPaymentTerms, setLegacyCustomerPaymentTerms] = useState('');
  const [showCustomerDetailsModal, setShowCustomerDetailsModal] = useState(false);
  const [customerDetailsData, setCustomerDetailsData] = useState(null);
  const [customerDetailsLoading, setCustomerDetailsLoading] = useState(false);
  const [customerDetailsError, setCustomerDetailsError] = useState('');
  const [customerDetailsTarget, setCustomerDetailsTarget] = useState(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showExportModal, setShowExportModal] = useState(false);
  const [selectedInvoiceForExport, setSelectedInvoiceForExport] = useState(null);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState(null);


  // Form states
  const [customerForm, setCustomerForm] = useState(EMPTY_CUSTOMER_FORM);
  // 1. Product catalog
  const [prodForm, setProdForm] = useState(EMPTY_PRODUCT_FORM);

  const invoiceRowKeyRef = useRef(1);
  const createInvoiceRow = (overrides = {}) => ({
    _rowKey: invoiceRowKeyRef.current++,
    _catalogId: '',
    name: '',
    unit: '',
    hsnCode: '',
    quantity: 1,
    price: '',
    discount: 0,
    taxRate: 18,
    ...overrides,
  });

  // 2. Sale Invoice Form
  const [invoiceForm, setInvoiceForm] = useState({
    customer: '',
    customerName: '',
    customerCompany: '',
    customerPhone: '',
    customerEmail: '',
    customerAddress: '',
    customerGst: '',
    amountPaid: '0',
    paymentType: '',
    companyId: '',
    items: [createInvoiceRow()],
  });

  // 3. Log sales payment receipts values
  const [payReceiptVal, setPayReceiptVal] = useState({});
  const [payTypeVal, setPayTypeVal] = useState({});
  const [editingInvoicePayments, setEditingInvoicePayments] = useState([]);
  const [editingInvoiceLockedPaid, setEditingInvoiceLockedPaid] = useState(false);
  // Download state for invoice buttons
  const [downloadingInvId, setDownloadingInvId] = useState(null);

  const fetchData = async (companyIdOverride = activeCompanyId) => {
    try {
      setLoading(true);
      setProductsError('');
      const settingsRes = await API.get('/settings');
      setCompanyProfiles(settingsRes.data);

      const resolvedCompanyId =
        companyIdOverride ||
        localStorage.getItem('selectedCompanyId') ||
        settingsRes.data[0]?._id ||
        '';
      const reqParams = resolvedCompanyId ? { params: { companyId: resolvedCompanyId } } : undefined;

      const [invRes, custRes, prodResult] = await Promise.all([
        API.get('/invoices', reqParams),
        API.get('/customers', reqParams),
        API.get('/products', reqParams).then(
          (res) => ({ ok: true, data: res.data }),
          (err) => ({ ok: false, error: err.response?.data?.message || 'Failed to load service products.' })
        ),
      ]);
      setInvoices(invRes.data);
      setCustomers(custRes.data || []);

      if (prodResult.ok) {
        setProducts(prodResult.data || []);
      } else {
        setProducts([]);
        setProductsError(prodResult.error);
      }

      if (resolvedCompanyId && resolvedCompanyId !== activeCompanyId) {
        setActiveCompanyId(resolvedCompanyId);
      }

      const scopedCustomers = resolvedCompanyId
        ? (custRes.data || []).filter((c) => getDocCompanyId(c) === String(resolvedCompanyId))
        : (custRes.data || []);
      const validCustomerIds = new Set(scopedCustomers.map((c) => String(c._id)));

      setInvoiceForm(prev => {
        const hasValidCustomer = !prev.customer || validCustomerIds.has(String(prev.customer));
        return {
          ...prev,
          companyId: resolvedCompanyId || prev.companyId,
          customer: hasValidCustomer ? prev.customer : '',
        };
      });
    } catch (err) {
      console.error('Error fetching sales details:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const syncUser = () => {
      const stored = getStoredUser();
      if (stored) setUser(stored);
    };
    const handleCompanyChange = () => {
      const nextCompanyId = localStorage.getItem('selectedCompanyId') || '';
      setActiveCompanyId(nextCompanyId);
      setIsEditing(false);
      setEditingId(null);
      setEditingInvoicePayments([]);
      setEditingInvoiceLockedPaid(false);
      setShowAddInvoice(false);
      setIsEditingCustomer(false);
      setEditingCustomerId(null);
      setCustomerSaving(false);
      setCustomerPaymentTermsMode('');
      setCustomCustomerPaymentTerms('');
      setLegacyCustomerPaymentTerms('');
      setCustomerForm(EMPTY_CUSTOMER_FORM);
      setShowAddCustomer(false);
      setShowCustomerDetailsModal(false);
      setCustomerDetailsData(null);
      setCustomerDetailsError('');
      setCustomerDetailsTarget(null);
      setProducts([]);
      setProductsError('');
      setShowAddProduct(false);
      setIsEditingProduct(false);
      setEditingProductId(null);
      setProductSaving(false);
      setProdUnitMode('');
      setCustomProdUnit('');
      setProductStatusUpdatingId(null);
      setProdForm(EMPTY_PRODUCT_FORM);
      setProductSearch('');
      setProductCategoryFilter('All');
      setProductStatusFilter('All');
      setProductSortBy('recent');
      setShowExportModal(false);
      setSelectedInvoiceForExport(null);
      setShowPreviewModal(false);
      setSelectedInvoice(null);
    };
    syncUser();
    window.addEventListener('user-updated', syncUser);
    window.addEventListener('company-changed', handleCompanyChange);
    return () => {
      window.removeEventListener('user-updated', syncUser);
      window.removeEventListener('company-changed', handleCompanyChange);
    };
  }, []);

  useEffect(() => {
    fetchData(activeCompanyId);
  }, [activeCompanyId]);

  // Download invoice via unified download endpoint with format and dynamic companyId selection
  const downloadInvoice = async (id, invoiceNumber, format = 'pdf', companyId = '') => {
    try {
      setDownloadingInvId(id);
      const res = await API.get(`/invoices/${id}/download?format=${format}&companyId=${companyId}`, {
        responseType: 'blob',
      });
      const mime = format === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const ext = format === 'pdf' ? 'pdf' : 'docx';
      const url = window.URL.createObjectURL(new Blob([res.data], { type: mime }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${invoiceNumber || 'invoice'}.${ext}`);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Download failed:', err);
      showAlert(`Failed to download invoice as ${format.toUpperCase()}.`);
    } finally {
      setDownloadingInvId(null);
    }
  };

  // Product CRUD & Status helpers
  const formatServicePrice = (amount) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: activeCurrency || 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(Number(amount || 0));

  const closeProductModal = () => {
    setShowAddProduct(false);
    setIsEditingProduct(false);
    setEditingProductId(null);
    setProductSaving(false);
    setProdUnitMode('');
    setCustomProdUnit('');
    setProdForm(EMPTY_PRODUCT_FORM);
  };

  const openCreateProductModal = () => {
    setIsEditingProduct(false);
    setEditingProductId(null);
    setProductSaving(false);
    setProdUnitMode('');
    setCustomProdUnit('');
    setProdForm(EMPTY_PRODUCT_FORM);
    setShowAddProduct(true);
  };

  const openEditProductModal = (prod) => {
    const rawUnit = typeof prod.unit === 'string' ? prod.unit.trim() : '';
    const isStandardUnit = BILLING_UNITS.includes(rawUnit);
    setIsEditingProduct(true);
    setEditingProductId(prod._id);
    setProductSaving(false);
    if (!rawUnit) {
      setProdUnitMode('');
      setCustomProdUnit('');
    } else if (isStandardUnit) {
      setProdUnitMode(rawUnit);
      setCustomProdUnit('');
    } else {
      setProdUnitMode('Other');
      setCustomProdUnit(rawUnit);
    }
    setProdForm({
      name: prod.name || '',
      category: prod.category || 'Website Development',
      price: prod.price !== undefined && prod.price !== null ? String(prod.price) : '',
      description: prod.description || '',
      taxRate: prod.taxRate !== null && prod.taxRate !== undefined ? String(prod.taxRate) : '',
      hsnCode: prod.hsnCode || '',
      unit: rawUnit,
    });
    setShowAddProduct(true);
  };

  const handleProductSubmit = async (e) => {
    e.preventDefault();
    if (productSaving) return;
    const resolvedUnit = prodUnitMode === 'Other' ? customProdUnit.trim() : prodUnitMode;
    const commonPayload = {
      name: prodForm.name,
      category: prodForm.category,
      price: prodForm.price,
      description: prodForm.description,
      taxRate: prodForm.taxRate === '' ? null : prodForm.taxRate,
      hsnCode: prodForm.hsnCode.trim(),
      unit: resolvedUnit,
    };
    try {
      setProductSaving(true);
      if (isEditingProduct && editingProductId) {
        await API.put(`/products/${editingProductId}`, commonPayload);
        closeProductModal();
        fetchData(effectiveCompanyId);
        showAlert('Service product updated successfully.', { variant: 'success' });
      } else {
        if (!effectiveCompanyId) {
          showAlert('Please select a company before creating a service product.');
          return;
        }
        await API.post('/products', {
          ...commonPayload,
          companyId: effectiveCompanyId,
        });
        closeProductModal();
        fetchData(effectiveCompanyId);
        showAlert('Service product added successfully.', { variant: 'success' });
      }
    } catch (err) {
      showAlert(err.response?.data?.message || (isEditingProduct ? 'Error updating service product.' : 'Error creating service product.'));
    } finally {
      setProductSaving(false);
    }
  };

  const handleToggleProductStatus = async (prod) => {
    if (productStatusUpdatingId) return;
    const currentlyActive = prod.isActive !== false;
    const nextActive = !currentlyActive;
    try {
      setProductStatusUpdatingId(prod._id);
      await API.patch(`/products/${prod._id}/status`, { isActive: nextActive });
      fetchData(effectiveCompanyId);
      showAlert(
        nextActive ? 'Service product activated.' : 'Service product deactivated.',
        { variant: 'success' }
      );
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error updating service status.');
    } finally {
      setProductStatusUpdatingId(null);
    }
  };

  // Customer CRUD & Details helpers
  const buildCustomerAddressLine = (cust) =>
    [cust?.address, cust?.city, cust?.state, cust?.pincode, cust?.country].filter(Boolean).join(', ');

  const selectSavedCustomer = (customerId) => {
    if (!customerId) {
      setInvoiceForm((prev) => ({
        ...prev,
        customer: '',
        customerName: '',
        customerCompany: '',
        customerPhone: '',
        customerEmail: '',
        customerAddress: '',
        customerGst: '',
      }));
      return;
    }
    const targetCompanyId = invoiceForm.companyId || effectiveCompanyId;
    const matched = customers.find(
      (c) =>
        c._id === customerId &&
        (!targetCompanyId || getDocCompanyId(c) === String(targetCompanyId))
    );
    if (!matched) return;
    setInvoiceForm((prev) => ({
      ...prev,
      customer: matched._id,
      customerName: matched.name || '',
      customerCompany: matched.companyName || '',
      customerPhone: matched.phone || '',
      customerEmail: matched.email || '',
      customerAddress: buildCustomerAddressLine(matched) || '',
      customerGst: matched.gstNumber || '',
    }));
  };

  const closeCustomerModal = () => {
    setShowAddCustomer(false);
    setIsEditingCustomer(false);
    setEditingCustomerId(null);
    setCustomerSaving(false);
    setCustomerPaymentTermsMode('');
    setCustomCustomerPaymentTerms('');
    setLegacyCustomerPaymentTerms('');
    setCustomerForm(EMPTY_CUSTOMER_FORM);
  };

  const openCreateCustomerModal = () => {
    setIsEditingCustomer(false);
    setEditingCustomerId(null);
    setCustomerSaving(false);
    setCustomerPaymentTermsMode('');
    setCustomCustomerPaymentTerms('');
    setLegacyCustomerPaymentTerms('');
    setCustomerForm(EMPTY_CUSTOMER_FORM);
    setShowAddCustomer(true);
  };

  const openEditCustomerModal = (cust) => {
    const rawTerms = typeof cust.paymentTerms === 'string' ? cust.paymentTerms.trim() : '';
    const isStandard = STANDARD_PAYMENT_TERMS.includes(rawTerms);
    const isLegacyMethod = ['cash', 'upi', 'bank transfer', 'credit/debit card', 'credit card', 'debit card', 'card', 'cheque'].includes(
      rawTerms.toLowerCase()
    );

    setIsEditingCustomer(true);
    setEditingCustomerId(cust._id);
    setCustomerSaving(false);
    if (!rawTerms) {
      setCustomerPaymentTermsMode('');
      setCustomCustomerPaymentTerms('');
      setLegacyCustomerPaymentTerms('');
    } else if (isStandard) {
      setCustomerPaymentTermsMode(rawTerms);
      setCustomCustomerPaymentTerms('');
      setLegacyCustomerPaymentTerms('');
    } else if (isLegacyMethod) {
      setCustomerPaymentTermsMode(rawTerms);
      setCustomCustomerPaymentTerms('');
      setLegacyCustomerPaymentTerms(rawTerms);
    } else {
      setCustomerPaymentTermsMode('Custom');
      setCustomCustomerPaymentTerms(rawTerms);
      setLegacyCustomerPaymentTerms('');
    }

    setCustomerForm({
      name: cust.name || '',
      companyName: cust.companyName || '',
      category: cust.category || '',
      contactPerson: cust.contactPerson || '',
      email: cust.email || '',
      phone: cust.phone || '',
      address: cust.address || '',
      country: cust.country || '',
      state: cust.state || '',
      city: cust.city || '',
      pincode: cust.pincode || '',
      gstNumber: cust.gstNumber || '',
      panNumber: cust.panNumber || '',
      paymentTerms: rawTerms,
      preferredPaymentMethod: cust.preferredPaymentMethod || '',
      bankName: cust.bankName || '',
      accountNumber: cust.accountNumber || '',
      ifscCode: cust.ifscCode || '',
      accountHolderName: cust.accountHolderName || '',
      notes: cust.notes || '',
    });
    setShowAddCustomer(true);
  };

  const handleCustomerSubmit = async (e) => {
    e.preventDefault();
    if (customerSaving) return;

    const resolvedPaymentTerms =
      customerPaymentTermsMode === 'Custom'
        ? customCustomerPaymentTerms.trim()
        : customerPaymentTermsMode;

    const payload = {
      ...customerForm,
      paymentTerms: resolvedPaymentTerms,
      preferredPaymentMethod: customerForm.preferredPaymentMethod || '',
    };

    try {
      setCustomerSaving(true);
      if (isEditingCustomer && editingCustomerId) {
        await API.put(`/customers/${editingCustomerId}`, payload);
        closeCustomerModal();
        fetchData();
        showAlert('Customer updated successfully.');
      } else {
        if (!effectiveCompanyId) {
          showAlert('Please select a company before creating a customer.');
          return;
        }
        await API.post('/customers', {
          ...payload,
          companyId: effectiveCompanyId,
        });
        closeCustomerModal();
        fetchData();
        showAlert('Customer added successfully.', { variant: 'success' });
      }
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error saving customer.');
    } finally {
      setCustomerSaving(false);
    }
  };

  const handleDeleteCustomer = async (custId) => {
    const confirmed = await showConfirm({
      title: 'Delete Customer',
      message: 'Are you sure you want to delete this customer record?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      await API.delete(`/customers/${custId}`);
      fetchData();
      showAlert('Customer deleted successfully.');
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error deleting customer.');
    }
  };

  const openCustomerDetails = async (customer) => {
    setCustomerDetailsTarget(customer);
    setCustomerDetailsError('');
    setCustomerDetailsData({
      customer,
      summary: null,
      invoices: [],
      quotations: [],
    });
    setCustomerDetailsLoading(true);
    setShowCustomerDetailsModal(true);
    try {
      const res = await API.get(`/customers/${customer._id}/details`, {
        params: { companyId: effectiveCompanyId || undefined },
      });
      setCustomerDetailsData(res.data);
    } catch (err) {
      console.error(err);
      setCustomerDetailsError(err.response?.data?.message || 'Failed to load customer details.');
    } finally {
      setCustomerDetailsLoading(false);
    }
  };

  const getCustomerInvoiceSummary = (cust) => {
    const custEmail = (cust.email || '').trim().toLowerCase();
    const custName = (cust.name || '').trim().toLowerCase();
    const custIdStr = String(cust._id || '');
    const sameEmailCount = custEmail
      ? companyCustomers.filter((c) => (c.email || '').trim().toLowerCase() === custEmail).length
      : 0;
    const sameNameCount = custName
      ? companyCustomers.filter((c) => (c.name || '').trim().toLowerCase() === custName).length
      : 0;
    const allowEmailFallback = sameEmailCount === 1;
    const allowNameFallback = sameNameCount === 1;
    const companyInvoices = invoices.filter(
      (inv) => !effectiveCompanyId || getDocCompanyId(inv) === String(effectiveCompanyId)
    );
    const matched = companyInvoices.filter((inv) => {
      const invCustId = inv.customer?._id || inv.customer;
      if (invCustId) {
        return Boolean(custIdStr && String(invCustId) === custIdStr);
      }
      const invEmail = (inv.customerEmail || '').trim().toLowerCase();
      if (invEmail) {
        return Boolean(allowEmailFallback && custEmail && invEmail === custEmail);
      }
      if (allowNameFallback && custName) {
        return (inv.customerName || '').trim().toLowerCase() === custName;
      }
      return false;
    });
    if (matched.length === 0) return 'No Invoices';
    return matched.map((inv) => `${inv.invoiceNumber}`).join(', ');
  };

  const filteredCustomers = companyCustomers.filter((cust) => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (cust.name || '').toLowerCase().includes(q) ||
      (cust.companyName || '').toLowerCase().includes(q) ||
      (cust.contactPerson || '').toLowerCase().includes(q) ||
      (cust.email || '').toLowerCase().includes(q) ||
      (cust.phone || '').toLowerCase().includes(q) ||
      (cust.gstNumber || '').toLowerCase().includes(q) ||
      (cust.panNumber || '').toLowerCase().includes(q) ||
      (cust.category || '').toLowerCase().includes(q) ||
      (cust.city || '').toLowerCase().includes(q) ||
      (cust.state || '').toLowerCase().includes(q)
    );
  });

  // Delete product
  const handleDeleteProduct = async (prodId) => {
    const confirmed = await showConfirm({
      title: 'Delete Service Product',
      message: 'Are you sure you want to delete this service product? Existing invoices will not be affected.',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      await API.delete(`/products/${prodId}`);
      fetchData(effectiveCompanyId);
      showAlert('Service product deleted successfully.', { variant: 'success' });
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error deleting product.');
    }
  };

  const activeCatalogProducts = products.filter((p) => p.isActive !== false);

  const filteredSortedProducts = [...products]
    .filter((prod) => {
      const q = productSearch.trim().toLowerCase();
      const matchSearch =
        !q ||
        (prod.name || '').toLowerCase().includes(q) ||
        (prod.description || '').toLowerCase().includes(q) ||
        (prod.category || '').toLowerCase().includes(q) ||
        (prod.hsnCode || '').toLowerCase().includes(q) ||
        (prod.unit || '').toLowerCase().includes(q);
      const matchCategory = productCategoryFilter === 'All' || prod.category === productCategoryFilter;
      const isActive = prod.isActive !== false;
      const matchStatus =
        productStatusFilter === 'All' ||
        (productStatusFilter === 'Active' && isActive) ||
        (productStatusFilter === 'Inactive' && !isActive);
      return matchSearch && matchCategory && matchStatus;
    })
    .sort((a, b) => {
      if (productSortBy === 'name_asc') {
        return (a.name || '').localeCompare(b.name || '');
      }
      if (productSortBy === 'price_asc') {
        return Number(a.price || 0) - Number(b.price || 0);
      }
      if (productSortBy === 'price_desc') {
        return Number(b.price || 0) - Number(a.price || 0);
      }
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });

  // Multi item sales invoices handlers
  const addInvoiceItem = () => {
    setInvoiceForm((prev) => ({
      ...prev,
      items: [...prev.items, createInvoiceRow()],
    }));
  };

  const updateInvoiceItem = (index, field, value) => {
    setInvoiceForm((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    }));
  };

  const removeInvoiceItem = (index) => {
    setInvoiceForm((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== index),
    }));
  };

  // Pre-select predefined active product into item row
  const selectCatalogProduct = (index, prodId) => {
    if (!prodId) {
      setInvoiceForm((prev) => ({
        ...prev,
        items: prev.items.map((item, i) => (i === index ? { ...item, _catalogId: '' } : item)),
      }));
      return;
    }
    const matched = products.find((p) => p._id === prodId && p.isActive !== false);
    if (!matched) return;
    setInvoiceForm((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => {
        if (i !== index) return item;
        const hasConfiguredTax = matched.taxRate !== null && matched.taxRate !== undefined && matched.taxRate !== '';
        return {
          ...item,
          _catalogId: matched._id,
          name: matched.name,
          price: matched.price,
          unit: matched.unit ? matched.unit : (item.unit || ''),
          hsnCode: matched.hsnCode ? matched.hsnCode : (item.hsnCode || ''),
          taxRate: hasConfiguredTax ? matched.taxRate : item.taxRate,
        };
      }),
    }));
  };

  const stripInvoiceItemMeta = (items = []) =>
    items.map(({ _rowKey, _catalogId, ...rest }) => rest);

  const handleInvoiceSubmit = async (e) => {
    e.preventDefault();
    const paidNum = Number(invoiceForm.amountPaid || 0);
    if (!editingInvoiceLockedPaid && paidNum > 0 && !invoiceForm.paymentType) {
      showAlert('Please select a payment type for the paid amount.');
      return;
    }
    try {
      setLoading(true);
      const cleanItems = stripInvoiceItemMeta(invoiceForm.items);
      if (isEditing) {
        const updatePayload = { ...invoiceForm, items: cleanItems };
        delete updatePayload.companyId;
        if (editingInvoiceLockedPaid) {
          delete updatePayload.amountPaid;
          delete updatePayload.paymentType;
        } else if (paidNum <= 0) {
          updatePayload.paymentType = '';
        }
        await API.put(`/invoices/${editingId}`, updatePayload);
      } else {
        const targetCompanyId = invoiceForm.companyId || effectiveCompanyId;
        if (!targetCompanyId) {
          showAlert('Please select a company before creating an invoice.');
          setLoading(false);
          return;
        }
        await API.post('/invoices', {
          ...invoiceForm,
          items: cleanItems,
          paymentType: paidNum > 0 ? invoiceForm.paymentType : '',
          companyId: targetCompanyId,
        });
      }
      setInvoiceForm({
        customer: '',
        customerName: '',
        customerCompany: '',
        customerPhone: '',
        customerEmail: '',
        customerAddress: '',
        customerGst: '',
        amountPaid: '0',
        paymentType: '',
        companyId: effectiveCompanyId,
        items: [createInvoiceRow()],
      });
      setIsEditing(false);
      setEditingId(null);
      setEditingInvoicePayments([]);
      setEditingInvoiceLockedPaid(false);
      setShowAddInvoice(false);
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error compiling Sales Invoice.');
    } finally {
      setLoading(false);
    }
  };

  const handleEditInvoice = (inv) => {
    const paymentsList = Array.isArray(inv.payments) ? inv.payments : [];
    const invAmountPaid = Number(inv.amountPaid || 0);
    const hasMultiOrSub =
      paymentsList.length > 1 || paymentsList.some((p) => p && p.isInitial === false);
    const hasSingleInitial =
      paymentsList.length === 1 && paymentsList[0]?.isInitial === true;
    const isLegacyPaid = paymentsList.length === 0 && invAmountPaid > 0;

    setIsEditing(true);
    setEditingId(inv._id);
    setEditingInvoicePayments(paymentsList);
    setEditingInvoiceLockedPaid(hasMultiOrSub || isLegacyPaid);
    setInvoiceForm({
      customer: inv.customer?._id || inv.customer || '',
      customerName: inv.customerName || '',
      customerCompany: inv.customerCompany || '',
      customerPhone: inv.customerPhone || '',
      customerEmail: inv.customerEmail || '',
      customerAddress: inv.customerAddress || '',
      customerGst: inv.customerGst || '',
      amountPaid: inv.amountPaid !== undefined ? inv.amountPaid.toString() : '0',
      paymentType: hasSingleInitial ? (paymentsList[0].paymentType || '') : '',
      companyId: inv.companyId?._id || inv.companyId || companyProfiles[0]?._id || '',
      items: inv.items && inv.items.length > 0
        ? inv.items.map(item =>
            createInvoiceRow({
              name: item.name || item.description || '',
              unit: item.unit || '',
              hsnCode: item.hsnCode || '',
              quantity: item.quantity || 1,
              price: item.price || item.unitPrice || '',
              discount: item.discount || 0,
              taxRate: item.taxRate !== undefined ? item.taxRate : 18,
            })
          )
        : [createInvoiceRow()]
    });
    setShowAddInvoice(true);
  };

  const handleDeleteInvoice = async (invId) => {
    const confirmed = await showConfirm({
      title: 'Delete Invoice',
      message: 'Are you sure you want to delete this invoice permanently?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      setLoading(true);
      await API.delete(`/invoices/${invId}`);
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Error deleting invoice.');
    } finally {
      setLoading(false);
    }
  };

  const closeInvoiceModal = () => {
    setShowAddInvoice(false);
    setIsEditing(false);
    setEditingId(null);
    setEditingInvoicePayments([]);
    setEditingInvoiceLockedPaid(false);
    setInvoiceForm({
      customer: '',
      customerName: '',
      customerCompany: '',
      customerPhone: '',
      customerEmail: '',
      customerAddress: '',
      customerGst: '',
      amountPaid: '0',
      paymentType: '',
      companyId: effectiveCompanyId,
      items: [createInvoiceRow()],
    });
  };

  // Log payment receipts against invoice dues
  const handleRecordSalesPayment = async (invId) => {
    const payVal = Number(payReceiptVal[invId]);
    if (isNaN(payVal) || payVal <= 0) {
      showAlert('Please enter a valid payment amount.');
      return;
    }
    const selectedPayType = payTypeVal[invId] || '';
    if (!selectedPayType) {
      showAlert('Please select a payment type.');
      return;
    }
    try {
      await API.put(`/invoices/${invId}/payment`, {
        amountPaid: payVal,
        paymentType: selectedPayType,
      });
      setPayReceiptVal(prev => ({ ...prev, [invId]: '' }));
      setPayTypeVal(prev => ({ ...prev, [invId]: '' }));
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Failed to record payment.');
    }
  };

  return (
    <div className="flex-1 bg-slate-50 text-slate-800 w-full max-w-full">
      {/* Top Tab Controls */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6 sm:mb-8">
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={() => setActiveTab('invoices')}
            className={`px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all duration-200 cursor-pointer ${activeTab === 'invoices' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
              }`}
          >
            Invoices
          </button>
          <button
            onClick={() => setActiveTab('customers')}
            className={`px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all duration-200 cursor-pointer ${activeTab === 'customers' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
              }`}
          >
            Customers
          </button>
          <button
            onClick={() => setActiveTab('products')}
            className={`px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all duration-200 cursor-pointer ${activeTab === 'products' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
              }`}
          >
            Service Billings
          </button>
        </div>

        <div>
          {activeTab === 'invoices' && hasPermission(user, 'sales', 'create') && (
            <button
              onClick={() => {
                setIsEditing(false);
                setEditingId(null);
                setEditingInvoicePayments([]);
                setEditingInvoiceLockedPaid(false);
                setInvoiceForm({
                  customer: '',
                  customerName: '',
                  customerCompany: '',
                  customerPhone: '',
                  customerEmail: '',
                  customerAddress: '',
                  customerGst: '',
                  amountPaid: '0',
                  paymentType: '',
                  companyId: localStorage.getItem('selectedCompanyId') || companyProfiles[0]?._id || '',
                  items: [createInvoiceRow()],
                });
                setShowAddInvoice(true);
              }}
              className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer shadow-lg shadow-blue-500/10"
            >
              <Plus size={16} /> Create Invoice
            </button>
          )}

          {activeTab === 'customers' && hasPermission(user, 'sales', 'create') && (
            <button
              onClick={openCreateCustomerModal}
              className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer shadow-lg shadow-blue-500/10"
            >
              <Plus size={16} /> Add Customer
            </button>
          )}

          {activeTab === 'products' && hasPermission(user, 'sales', 'create') && (
            <button
              onClick={openCreateProductModal}
              className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer shadow-lg shadow-blue-500/10"
            >
              <Plus size={16} /> Create Service Product
            </button>
          )}
        </div>
      </div>

      {loading && (
        <div className="text-slate-500 text-center py-12">
          <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
          <span className="text-xs">Processing tax invoice secure registers...</span>
        </div>
      )}

      {/* ================= TAB 1: INVOICES REGISTRY ================= */}
      {!loading && activeTab === 'invoices' && (
        <>
          {/* Reports & Filtering Toolbar */}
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

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="table-responsive-container">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                    <th className="px-6 py-4">Invoice Details</th>
                    <th className="px-6 py-4">Customer</th>
                    <th className="px-6 py-4">Total (Incl. Tax)</th>
                    <th className="px-6 py-4">Balance & Status</th>
                    <th className="px-6 py-4">Actions</th>
                    <th className="px-6 py-4">Record Payment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredInvoices.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="text-center py-12 text-slate-500 font-medium">
                        No invoices found matching the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredInvoices.map((inv) => (
                    <tr key={inv._id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-6 py-4">
                        <p className="font-bold text-slate-800">{inv.invoiceNumber}</p>
                        <p className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                          <Calendar size={12} /> Issued: {new Date(inv.invoiceDate).toLocaleDateString()}
                        </p>
                      </td>
                      <td className="px-6 py-4">
                        <p className="font-semibold text-slate-800">{inv.customerName}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {inv.customerEmail} {inv.customerCompany && `• ${inv.customerCompany}`}
                        </p>
                      </td>
                      <td className="px-6 py-4">
                        <p className="font-extrabold text-slate-800">{currencySymbol}{inv.totalAmount.toLocaleString()}</p>
                        <p className="text-[10px] text-slate-500 mt-0.5">Tax (GST): {currencySymbol}{inv.taxAmount.toLocaleString()}</p>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-0.5">
                          <p className={`font-extrabold ${inv.amountDue > 0 ? 'text-red-650' : 'text-emerald-600'} leading-none`}>
                            {currencySymbol}{inv.amountDue.toLocaleString()}
                          </p>
                          <p className="text-[10px] text-slate-500 mt-1">
                            Paid: <span className="font-bold text-slate-700">{currencySymbol}{(inv.amountPaid || 0).toLocaleString()}</span>
                          </p>
                          {getPaymentSummaryText(inv) && (
                            <p className="text-[10px] text-slate-500 mt-0.5">
                              {getPaymentSummaryText(inv)}
                            </p>
                          )}
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            Status:
                            <span className={`ml-1 inline-flex text-[9px] font-black px-1.5 py-0.5 rounded-full ${inv.paymentStatus === 'Paid' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                              inv.paymentStatus === 'Partial' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                                'bg-red-50 text-red-700 border border-red-200'
                              }`}>
                            {inv.paymentStatus}
                            </span>
                          </p>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <button
                            onClick={() => {
                              setSelectedInvoice(inv);
                              setShowPreviewModal(true);
                            }}
                            className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-slate-700 px-2.5 py-1.5 rounded-xl text-xs font-bold tracking-wide transition-all cursor-pointer"
                          >
                            <Eye size={13} className="text-slate-500" />
                            View
                          </button>
                          {hasPermission(user, 'sales', 'edit') && (
                            <button
                              onClick={() => handleEditInvoice(inv)}
                              className="inline-flex items-center gap-1 bg-white hover:bg-slate-50 border border-slate-200 text-blue-650 px-2.5 py-1.5 rounded-xl text-xs font-bold tracking-wide transition-all cursor-pointer shadow-sm"
                              title="Edit Invoice"
                            >
                              <Edit size={13} className="text-blue-500" />
                              Edit
                            </button>
                          )}
                          {hasPermission(user, 'sales', 'delete') && (
                            <button
                              onClick={() => handleDeleteInvoice(inv._id)}
                              className="inline-flex items-center gap-1 bg-white hover:bg-slate-55 border border-slate-200 text-red-650 px-2.5 py-1.5 rounded-xl text-xs font-bold tracking-wide transition-all cursor-pointer shadow-sm"
                              title="Delete Invoice"
                            >
                              <Trash size={13} className="text-red-500" />
                              Delete
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setSelectedInvoiceForExport(inv);
                              setShowExportModal(true);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-500 font-semibold cursor-pointer"
                          >
                            <FileText size={14} /> Export
                          </button>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        {inv.amountDue > 0 ? (
                          hasPermission(user, 'sales', 'pay') ? (
                            <div className="flex flex-col gap-1.5 min-w-[205px]">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  placeholder="Enter Amount"
                                  value={payReceiptVal[inv._id] || ''}
                                  onChange={(e) => setPayReceiptVal({ ...payReceiptVal, [inv._id]: e.target.value })}
                                  className="w-24 bg-white border border-slate-200 rounded px-2 py-1 text-xs focus:outline-none focus:border-blue-500 text-slate-800"
                                />
                                <select
                                  value={payTypeVal[inv._id] || ''}
                                  onChange={(e) => setPayTypeVal({ ...payTypeVal, [inv._id]: e.target.value })}
                                  aria-label="Payment Type"
                                  className="w-28 bg-white border border-slate-200 rounded px-1.5 py-1 text-xs focus:outline-none focus:border-blue-500 text-slate-800 cursor-pointer"
                                >
                                  <option value="">Type</option>
                                  {PAYMENT_TYPES.map((type) => (
                                    <option key={type} value={type}>{type}</option>
                                  ))}
                                </select>
                              </div>
                              <button
                                onClick={() => handleRecordSalesPayment(inv._id)}
                                className="w-full bg-emerald-600 hover:bg-emerald-500 text-white rounded px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-all cursor-pointer"
                              >
                                Add Payment
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 font-medium">Balance Due</span>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-emerald-600 font-bold bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                            Fully Paid
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </>
    )}

      {/* ================= TAB 2: CUSTOMERS REGISTRY ================= */}
      {!loading && activeTab === 'customers' && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h4 className="font-extrabold text-sm text-slate-800 flex items-center gap-2">
                <Users className="text-blue-600" size={16} /> Registered Customers
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">Customer profiles, billing details, and sales history</p>
            </div>
            <input
              type="text"
              value={customerSearch}
              onChange={(e) => setCustomerSearch(e.target.value)}
              placeholder="Search name, company, GSTIN, PAN, email, phone..."
              className="h-9 w-full sm:w-72 bg-slate-50 border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCustomers.length === 0 ? (
              <div className="col-span-full text-center py-12 text-slate-400 font-medium text-xs">
                {customers.length === 0
                  ? 'No customers registered yet. Click "Add Customer" to create one.'
                  : companyCustomers.length === 0
                    ? 'No customers registered for the selected company.'
                    : 'No customers matching your search.'}
              </div>
            ) : (
              filteredCustomers.map((cust) => (
                <div
                  key={cust._id}
                  className="bg-slate-50 border border-slate-200 rounded-2xl p-5 hover:border-slate-300 hover:bg-white hover:shadow-md transition-all duration-300 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="min-w-0 pr-2">
                        <h5 className="font-bold text-xs text-slate-800 truncate">{cust.name}</h5>
                        {cust.companyName && (
                          <p className="text-[10px] text-slate-500 truncate">{cust.companyName}</p>
                        )}
                      </div>
                      {cust.category && (
                        <span className="text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full shrink-0">
                          {cust.category}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5 text-[10px] text-slate-600">
                      <p><span className="font-bold text-slate-400">Contact:</span> {cust.contactPerson || 'N/A'}</p>
                      <p><span className="font-bold text-slate-400">Email:</span> {cust.email}</p>
                      {cust.phone && <p><span className="font-bold text-slate-400">Phone:</span> {cust.phone}</p>}
                      {cust.gstNumber && <p><span className="font-bold text-slate-400">GSTIN:</span> {cust.gstNumber}</p>}
                      {buildCustomerAddressLine(cust) && (
                        <p>
                          <span className="font-bold text-slate-400">Address:</span>{' '}
                          {buildCustomerAddressLine(cust)}
                        </p>
                      )}
                      <p className="bg-slate-100/80 p-1.5 rounded border border-slate-200/60 mt-2 truncate">
                        <span className="font-bold text-slate-400 block mb-0.5">Sales Invoices:</span>
                        {getCustomerInvoiceSummary(cust)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openCustomerDetails(cust)}
                      className="inline-flex items-center gap-1 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-700 hover:text-blue-700 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm"
                    >
                      <Eye size={12} className="text-blue-500" />
                      View
                    </button>
                    <div className="flex items-center gap-1.5">
                      {hasPermission(user, 'sales', 'create') && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditing(false);
                            setEditingId(null);
                            setEditingInvoicePayments([]);
                            setEditingInvoiceLockedPaid(false);
                            setInvoiceForm({
                              customer: cust._id,
                              customerName: cust.name || '',
                              customerCompany: cust.companyName || '',
                              customerPhone: cust.phone || '',
                              customerEmail: cust.email || '',
                              customerAddress: buildCustomerAddressLine(cust) || '',
                              customerGst: cust.gstNumber || '',
                              amountPaid: '0',
                              paymentType: '',
                              companyId: getDocCompanyId(cust) || effectiveCompanyId,
                              items: [createInvoiceRow()],
                            });
                            setShowAddInvoice(true);
                          }}
                          className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-500 text-white px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          <Plus size={12} /> Invoice
                        </button>
                      )}
                      {hasPermission(user, 'sales', 'edit') && (
                        <button
                          type="button"
                          onClick={() => openEditCustomerModal(cust)}
                          title="Edit Customer"
                          className="p-1.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl cursor-pointer transition-colors"
                        >
                          <Edit size={13} />
                        </button>
                      )}
                      {hasPermission(user, 'sales', 'delete') && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomer(cust._id)}
                          title="Delete Customer"
                          className="p-1.5 bg-white hover:bg-red-50 text-slate-500 hover:text-red-600 border border-slate-200 hover:border-red-200 rounded-xl cursor-pointer transition-colors"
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

      {/* ================= TAB 3: SERVICE CATALOGUE ================= */}
      {!loading && activeTab === 'products' && (
        <div className="space-y-6">
          {/* Search, Filters & Sort Toolbar */}
          <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <input
              type="text"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Search service name, description, or category..."
              className="h-9 w-full lg:w-72 bg-slate-50 border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
            />
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={productCategoryFilter}
                onChange={(e) => setProductCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="h-9 bg-slate-50 border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="All">All Categories</option>
                {SERVICE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>

              <select
                value={productStatusFilter}
                onChange={(e) => setProductStatusFilter(e.target.value)}
                aria-label="Filter by status"
                className="h-9 bg-slate-50 border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>

              <select
                value={productSortBy}
                onChange={(e) => setProductSortBy(e.target.value)}
                aria-label="Sort services"
                className="h-9 bg-slate-50 border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="recent">Recently Added</option>
                <option value="name_asc">Name: A–Z</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {productsError ? (
              <div className="col-span-full bg-red-50 border border-red-200 rounded-2xl p-6 text-center space-y-2">
                <p className="text-xs font-bold text-red-700">{productsError}</p>
                <button
                  type="button"
                  onClick={() => fetchData(effectiveCompanyId)}
                  className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : products.length === 0 ? (
              <div className="col-span-full bg-white border border-slate-200 rounded-2xl text-center py-12 px-6 text-slate-500 font-medium text-xs">
                No service products registered for this company yet. Click &quot;Create Service Product&quot; to add one.
              </div>
            ) : filteredSortedProducts.length === 0 ? (
              <div className="col-span-full bg-white border border-slate-200 rounded-2xl text-center py-12 px-6 space-y-2">
                <p className="text-slate-500 font-medium text-xs">
                  {productSearch.trim()
                    ? 'No service products match your search criteria.'
                    : productCategoryFilter !== 'All'
                      ? `No service products found in "${productCategoryFilter}".`
                      : `No ${productStatusFilter.toLowerCase()} service products found.`}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setProductSearch('');
                    setProductCategoryFilter('All');
                    setProductStatusFilter('All');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-[11px] font-semibold cursor-pointer"
                >
                  Clear Filters
                </button>
              </div>
            ) : (
              filteredSortedProducts.map((prod) => {
                const isActive = prod.isActive !== false;
                return (
                  <div
                    key={prod._id}
                    className={`border rounded-2xl p-6 shadow-sm transition-all flex flex-col justify-between ${
                      isActive
                        ? 'bg-white border-slate-200 hover:border-slate-300'
                        : 'bg-slate-50 border-slate-200/80 opacity-85'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-3">
                        <h4 className="font-extrabold text-base text-slate-800 leading-tight">{prod.name}</h4>
                        <span
                          className={`inline-flex text-[9px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                            isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-200 text-slate-600 border-slate-300'
                          }`}
                        >
                          {isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-3">
                        <span className="inline-flex text-[9px] font-bold bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full border border-blue-200">
                          {prod.category}
                        </span>
                        {prod.hsnCode && (
                          <span className="inline-flex text-[9px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full border border-slate-200">
                            HSN/SAC: {prod.hsnCode}
                          </span>
                        )}
                        {prod.taxRate !== null && prod.taxRate !== undefined && (
                          <span className="inline-flex text-[9px] font-bold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full border border-emerald-200">
                            GST: {prod.taxRate}%
                          </span>
                        )}
                        {prod.unit && (
                          <span className="inline-flex text-[9px] font-bold bg-violet-50 text-violet-700 px-2 py-0.5 rounded-full border border-violet-200">
                            Unit: {prod.unit}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed mb-4">
                        {prod.description || 'No description provided.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 mt-2">
                      <span className="text-lg font-black text-slate-900">{formatServicePrice(prod.price)}</span>
                      <div className="flex items-center gap-1.5">
                        {hasPermission(user, 'sales', 'edit') && (
                          <button
                            type="button"
                            onClick={() => openEditProductModal(prod)}
                            title="Edit Service Product"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-blue-50 text-slate-600 hover:text-blue-600 border border-slate-200 hover:border-blue-200 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            <Edit size={12} />
                            Edit
                          </button>
                        )}
                        {hasPermission(user, 'sales', 'edit') && (
                          <button
                            type="button"
                            disabled={productStatusUpdatingId === prod._id}
                            onClick={() => handleToggleProductStatus(prod)}
                            title={isActive ? 'Deactivate Service Product' : 'Activate Service Product'}
                            className={`px-2.5 py-1.5 border rounded-lg text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                              isActive
                                ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200'
                                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {productStatusUpdatingId === prod._id
                              ? 'Updating...'
                              : (isActive ? 'Deactivate' : 'Activate')}
                          </button>
                        )}
                        {hasPermission(user, 'sales', 'delete') && (
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(prod._id)}
                            title="Delete Service Product"
                            className="p-1.5 bg-white hover:bg-red-50 text-slate-500 hover:text-red-600 border border-slate-200 hover:border-red-200 rounded-lg cursor-pointer transition-colors"
                          >
                            <Trash size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
      {/* ================= MODAL: ADD / EDIT PRODUCT ================= */}
      {showAddProduct && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in">
          <form
            onSubmit={handleProductSubmit}
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-800"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-white">
              <h3 className="text-base font-bold text-slate-900">
                {isEditingProduct ? 'Edit Service Product' : 'Register Catalog Service'}
              </h3>
              <button
                type="button"
                onClick={closeProductModal}
                disabled={productSaving}
                className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-50"
              >
                ✕
              </button>
            </div>

            {/* Scrollable Form Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar bg-white">
              <div>
                <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">Service Name *</label>
                <input
                  type="text"
                  required
                  value={prodForm.name}
                  onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })}
                  className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                  placeholder="e.g. Standard Website Package"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">Category</label>
                  <select
                    value={prodForm.category}
                    onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    {SERVICE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">Base Pricing *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={prodForm.price}
                    onChange={(e) => setProdForm({ ...prodForm, price: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">GST Rate % (Optional)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={prodForm.taxRate}
                    onChange={(e) => setProdForm({ ...prodForm, taxRate: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="e.g. 18 or 0"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">HSN/SAC Code (Optional)</label>
                  <input
                    type="text"
                    maxLength={8}
                    value={prodForm.hsnCode}
                    onChange={(e) => setProdForm({ ...prodForm, hsnCode: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 uppercase focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="e.g. 998314"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">Billing Unit (Optional)</label>
                <select
                  value={prodUnitMode}
                  onChange={(e) => {
                    const nextMode = e.target.value;
                    setProdUnitMode(nextMode);
                    if (nextMode !== 'Other') {
                      setCustomProdUnit('');
                    }
                  }}
                  className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                >
                  <option value="">Select Billing Unit</option>
                  {BILLING_UNITS.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                  <option value="Other">Other</option>
                </select>
                {prodUnitMode === 'Other' && (
                  <input
                    type="text"
                    maxLength={30}
                    value={customProdUnit}
                    onChange={(e) => setCustomProdUnit(e.target.value)}
                    className="w-full h-9 mt-2 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="Enter custom billing unit"
                  />
                )}
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-550 uppercase tracking-wider mb-1.5">Description Detail</label>
                <textarea
                  value={prodForm.description}
                  onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })}
                  rows="3"
                  className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors resize-none"
                  placeholder="Specs, frameworks, deliverables..."
                ></textarea>
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="flex justify-end gap-3 px-6 py-4 bg-slate-50">
              <button
                type="button"
                onClick={closeProductModal}
                disabled={productSaving}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 text-xs font-semibold cursor-pointer transition-all bg-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={productSaving}
                className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer shadow-lg shadow-blue-500/10 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {productSaving ? 'Saving...' : (isEditingProduct ? 'Save Changes' : 'Register Package')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= MODAL: ADD SALES TAX INVOICE ================= */}
      {showAddInvoice && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in">
          <form
            onSubmit={handleInvoiceSubmit}
            className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-800"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-white">
              <h3 className="text-base font-bold text-slate-900">{isEditing ? 'Edit Tax Sale Invoice' : 'Create Tax Invoice'}</h3>
              <button
                type="button"
                onClick={closeInvoiceModal}
                className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Scrollable Form Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar bg-white">
              {/* Client Inline Info Section */}
              <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                    <User size={12} className="text-blue-500" /> Client Billing Details
                  </h4>
                  {(() => {
                    const invFormCompanyId = invoiceForm.companyId || effectiveCompanyId;
                    const invoiceCustomers = customers.filter(
                      (c) => !invFormCompanyId || getDocCompanyId(c) === String(invFormCompanyId)
                    );
                    return invoiceCustomers.length > 0 && (
                      <select
                        value={invoiceForm.customer || ''}
                        onChange={(e) => selectSavedCustomer(e.target.value)}
                        className="h-8 bg-white border border-slate-200 rounded-lg px-2.5 text-[11px] text-slate-700 font-medium focus:outline-none focus:border-blue-500 cursor-pointer"
                      >
                        <option value="">-- Select Saved Customer (Optional) --</option>
                        {invoiceCustomers.map((c) => (
                          <option key={c._id} value={c._id}>
                            {c.name}{c.companyName ? ` (${c.companyName})` : ''}
                          </option>
                        ))}
                      </select>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">Customer Full Name</label>
                    <input
                      type="text"
                      required
                      value={invoiceForm.customerName}
                      onChange={(e) => setInvoiceForm({ ...invoiceForm, customerName: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                      placeholder="e.g. John Doe"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">Corporate Email</label>
                    <input
                      type="email"
                      required
                      value={invoiceForm.customerEmail}
                      onChange={(e) => setInvoiceForm({ ...invoiceForm, customerEmail: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                      placeholder="john@doecompany.com"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">Phone Number</label>
                    <input
                      type="text"
                      value={invoiceForm.customerPhone}
                      onChange={(e) => setInvoiceForm({ ...invoiceForm, customerPhone: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                      placeholder="+91..."
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">Company Name</label>
                    <input
                      type="text"
                      value={invoiceForm.customerCompany}
                      onChange={(e) => setInvoiceForm({ ...invoiceForm, customerCompany: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                      placeholder="Doe Tech Solutions"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">GSTIN Number</label>
                    <input
                      type="text"
                      value={invoiceForm.customerGst}
                      onChange={(e) => setInvoiceForm({ ...invoiceForm, customerGst: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                      placeholder="07AAAAA1111A1Z1"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Billing Address</label>
                  <input
                    type="text"
                    value={invoiceForm.customerAddress}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, customerAddress: e.target.value })}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                    placeholder="Physical workplace location address..."
                  />
                </div>
              </div>

              {/* Invoice Items builder */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-2">
                    <ShoppingBag size={12} className="text-emerald-500" /> Billed Products Lists
                  </h4>
                  <button
                    type="button"
                    onClick={addInvoiceItem}
                    className="text-xs text-blue-600 hover:text-blue-500 font-semibold cursor-pointer transition-colors"
                  >
                    + Add Item Row
                  </button>
                </div>

                <div className="space-y-2.5">
                  {invoiceForm.items.map((item, index) => (
                    <div key={item._rowKey ?? index} className="bg-slate-50 border border-slate-200 p-3 rounded-xl space-y-2.5">
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                        {/* Catalogue Auto-fill */}
                        <div className="md:col-span-4 w-full">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1">Catalogue Auto-fill</label>
                          <select
                            value={item._catalogId || ''}
                            onChange={(e) => selectCatalogProduct(index, e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer h-9"
                          >
                            <option value="">-- Auto fill --</option>
                            {activeCatalogProducts.map(p => (
                              <option key={p._id} value={p._id}>{p.name}</option>
                            ))}
                          </select>
                        </div>

                        {/* Item Title / Detail */}
                        <div className="md:col-span-5 w-full">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1">Item Title / Detail *</label>
                          <input
                            type="text"
                            required
                            value={item.name}
                            onChange={(e) => updateInvoiceItem(index, 'name', e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                            placeholder="Item Title"
                          />
                        </div>

                        {/* HSN/SAC & Remove */}
                        <div className="md:col-span-3 w-full flex items-end gap-2">
                          <div className="w-full">
                            <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1">HSN/SAC</label>
                            <input
                              type="text"
                              maxLength={8}
                              value={item.hsnCode || ''}
                              onChange={(e) => updateInvoiceItem(index, 'hsnCode', e.target.value)}
                              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 uppercase focus:outline-none focus:border-blue-500 h-9"
                              placeholder="4–8 digits (e.g. 998314)"
                              title="Optional 4 to 8 digit HSN/SAC code"
                            />
                          </div>
                          {invoiceForm.items.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => removeInvoiceItem(index)}
                              className="text-red-500 hover:text-red-700 font-semibold cursor-pointer p-2 h-9 rounded-lg hover:bg-red-50 transition-colors shrink-0"
                              title="Remove item row"
                            >
                              ✕
                            </button>
                          ) : (
                            <div className="w-7 shrink-0" />
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-12 gap-2.5 items-end">
                        {/* Billing Unit */}
                        <div className="md:col-span-3 w-full">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1">Unit</label>
                          <input
                            type="text"
                            list="billing-unit-options"
                            maxLength={30}
                            value={item.unit || ''}
                            onChange={(e) => updateInvoiceItem(index, 'unit', e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                            placeholder="e.g. Month"
                          />
                        </div>

                        {/* Qty */}
                        <div className="md:col-span-2 w-full">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1">Qty *</label>
                          <input
                            type="number"
                            required
                            value={item.quantity}
                            onChange={(e) => updateInvoiceItem(index, 'quantity', e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9 text-center"
                          />
                        </div>

                        {/* Price */}
                        <div className="md:col-span-3 w-full">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1">Price *</label>
                          <input
                            type="number"
                            required
                            value={item.price}
                            onChange={(e) => updateInvoiceItem(index, 'price', e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                            placeholder="Price"
                          />
                        </div>

                        {/* Discount */}
                        <div className="md:col-span-2 w-full">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1">Disc</label>
                          <input
                            type="number"
                            value={item.discount}
                            onChange={(e) => updateInvoiceItem(index, 'discount', e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9"
                            placeholder="0"
                          />
                        </div>

                        {/* GST % */}
                        <div className="md:col-span-2 w-full">
                          <label className="block text-[9px] font-bold text-slate-500 uppercase tracking-wider mb-1">GST %</label>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            value={item.taxRate}
                            onChange={(e) => updateInvoiceItem(index, 'taxRate', e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 h-9 text-center"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                  <datalist id="billing-unit-options">
                    {BILLING_UNITS.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Payment logged */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Amount Paid</label>
                    <input
                      type="number"
                      readOnly={isEditing && editingInvoiceLockedPaid}
                      value={invoiceForm.amountPaid}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        const nextNum = Number(nextVal || 0);
                        setInvoiceForm({
                          ...invoiceForm,
                          amountPaid: nextVal,
                          paymentType: nextNum > 0 ? invoiceForm.paymentType : '',
                        });
                      }}
                      className={`w-full border border-slate-200 rounded-xl px-3.5 text-xs focus:outline-none h-9 ${
                        isEditing && editingInvoiceLockedPaid
                          ? 'bg-slate-100 text-slate-500 cursor-not-allowed'
                          : 'bg-white text-slate-800 focus:border-blue-500'
                      }`}
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                      Payment Type{!editingInvoiceLockedPaid && Number(invoiceForm.amountPaid || 0) > 0 ? ' *' : ''}
                    </label>
                    <select
                      value={invoiceForm.paymentType || ''}
                      disabled={(isEditing && editingInvoiceLockedPaid) || Number(invoiceForm.amountPaid || 0) <= 0}
                      required={!editingInvoiceLockedPaid && Number(invoiceForm.amountPaid || 0) > 0}
                      onChange={(e) => setInvoiceForm({ ...invoiceForm, paymentType: e.target.value })}
                      className="w-full border border-slate-200 rounded-xl px-3.5 text-xs focus:outline-none h-9 bg-white text-slate-800 focus:border-blue-500 cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                    >
                      <option value="">Select Payment Type</option>
                      {PAYMENT_TYPES.map((type) => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {isEditing && editingInvoicePayments.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <h4 className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">Recorded Payments</h4>
                      <span className="text-[10px] text-slate-500">
                        Use Add Payment in the invoice table to record additional payments.
                      </span>
                    </div>
                    <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
                          <tr>
                            <th className="py-1.5 px-3">Date</th>
                            <th className="py-1.5 px-3">Payment Type</th>
                            <th className="py-1.5 px-3 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {editingInvoicePayments.map((p, idx) => (
                            <tr key={p._id || idx}>
                              <td className="py-1.5 px-3 text-slate-600">
                                {p.paymentDate ? new Date(p.paymentDate).toLocaleDateString() : 'N/A'}
                              </td>
                              <td className="py-1.5 px-3 font-semibold text-slate-700">{p.paymentType || 'Not recorded'}</td>
                              <td className="py-1.5 px-3 text-right font-bold text-emerald-700">
                                {currencySymbol}{Number(p.amount || 0).toLocaleString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {isEditing && editingInvoiceLockedPaid && editingInvoicePayments.length === 0 && (
                  <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                    Payment type: Not recorded for existing payment total. Use Add Payment in the invoice table to record additional payments.
                  </p>
                )}
              </div>

            </div>

            {/* Footer */}
            <div className="flex justify-end gap-3 px-6 py-4 bg-slate-50">
              <button
                type="button"
                onClick={closeInvoiceModal}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 text-xs font-semibold cursor-pointer transition-all"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer shadow-lg shadow-blue-500/10 transition-all"
              >
                {loading ? (isEditing ? 'Saving Changes...' : 'Creating Invoice...') : (isEditing ? 'Save Changes' : 'Create Invoice')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= MODAL: DYNAMIC EXPORT BILLING COMPANY SELECTOR ================= */}
      {showExportModal && selectedInvoiceForExport && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-sm z-50 flex items-center justify-center p-6 animate-fade-in animate-duration-200">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-8 shadow-2xl relative">
            <button
              onClick={() => {
                setShowExportModal(false);
                setSelectedInvoiceForExport(null);
              }}
              className="absolute top-6 right-6 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer animate-duration-200"
            >
              <X size={20} />
            </button>

            <div className="mb-6">
              <div className="w-12 h-12 bg-blue-600/10 rounded-2xl flex items-center justify-center mb-4 border border-blue-500/20">
                <FileText size={24} className="text-blue-500" />
              </div>
              <h3 className="text-lg font-black text-slate-900">Export Invoice</h3>
              <p className="text-xs text-slate-655 mt-2 leading-relaxed">
                Generate and download tax invoice <span className="font-semibold text-slate-800">{selectedInvoiceForExport.invoiceNumber}</span> using its assigned billing company profile.
              </p>
            </div>

            <div className="space-y-5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                  Billing Company Profile
                </label>
                <div className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-700 font-semibold">
                  {(() => {
                    const invCompId = getDocCompanyId(selectedInvoiceForExport);
                    const comp = companyProfiles.find((p) => p._id === invCompId) || selectedInvoiceForExport.companyId;
                    if (comp && typeof comp === 'object') {
                      return `${comp.companyName || 'Company'}${comp.gstNumber ? ` (${comp.gstNumber})` : ''}`;
                    }
                    return 'Invoice Company Profile';
                  })()}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row gap-3">
                <button
                  onClick={() => downloadInvoice(selectedInvoiceForExport._id, selectedInvoiceForExport.invoiceNumber, 'pdf', getDocCompanyId(selectedInvoiceForExport))}
                  disabled={downloadingInvId === selectedInvoiceForExport._id}
                  className="flex-1 bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-4 py-3 text-xs font-semibold cursor-pointer shadow-lg shadow-blue-500/10 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  {downloadingInvId === selectedInvoiceForExport._id ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      Generating...
                    </>
                  ) : (
                    <>
                      <Download size={14} />
                      Download PDF
                    </>
                  )}
                </button>

                <button
                  onClick={() => downloadInvoice(selectedInvoiceForExport._id, selectedInvoiceForExport.invoiceNumber, 'docx', getDocCompanyId(selectedInvoiceForExport))}
                  disabled={downloadingInvId === selectedInvoiceForExport._id}
                  className="flex-1 bg-slate-100 hover:bg-slate-200/80 text-slate-700 border border-slate-200 rounded-xl px-4 py-3 text-xs font-semibold cursor-pointer flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  {downloadingInvId === selectedInvoiceForExport._id ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      Generating...
                    </>
                  ) : (
                    <>
                      <Download size={14} />
                      Download Word
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: IN-BROWSER TAX INVOICE LIVE VIEWER ================= */}
      <DocumentPreviewModal
        isOpen={Boolean(showPreviewModal && selectedInvoice)}
        onClose={() => {
          setShowPreviewModal(false);
          setSelectedInvoice(null);
        }}
        title="Tax Invoice Preview"
        icon={<FileText size={20} className="text-blue-500" />}
        previewEndpoint={
          selectedInvoice
            ? `/invoices/${selectedInvoice._id}/preview?companyId=${selectedInvoice.companyId?._id || selectedInvoice.companyId || ''}`
            : ''
        }
        downloadEndpoint={
          selectedInvoice
            ? `/invoices/${selectedInvoice._id}/download?format=pdf&companyId=${selectedInvoice.companyId?._id || selectedInvoice.companyId || ''}`
            : ''
        }
        downloadFilename={`${selectedInvoice?.invoiceNumber || 'invoice'}.pdf`}
        docxEndpoint={
          selectedInvoice
            ? `/invoices/${selectedInvoice._id}/download?format=docx&companyId=${selectedInvoice.companyId?._id || selectedInvoice.companyId || ''}`
            : ''
        }
        docxFilename={`${selectedInvoice?.invoiceNumber || 'invoice'}.docx`}
        closeLabel="Close Preview"
      />

      {/* ================= MODAL: ADD / EDIT CUSTOMER ================= */}
      {showAddCustomer && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in">
          <form
            onSubmit={handleCustomerSubmit}
            className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-800"
          >
            <div className="flex items-center justify-between px-6 py-4 bg-white">
              <h3 className="text-base font-bold text-slate-800">
                {isEditingCustomer ? 'Edit Customer' : 'Register Sales Customer'}
              </h3>
              <button
                type="button"
                onClick={closeCustomerModal}
                className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar bg-white">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Customer Name *</label>
                  <input
                    type="text"
                    required
                    maxLength={150}
                    value={customerForm.name}
                    onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="e.g. John Doe / Acme Client"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Company Name</label>
                  <input
                    type="text"
                    maxLength={150}
                    value={customerForm.companyName}
                    onChange={(e) => setCustomerForm({ ...customerForm, companyName: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="e.g. Acme Tech Pvt Ltd"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Contact Person</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={customerForm.contactPerson}
                    onChange={(e) => setCustomerForm({ ...customerForm, contactPerson: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="Primary contact person"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Category / Segment</label>
                  <input
                    type="text"
                    value={customerForm.category}
                    onChange={(e) => setCustomerForm({ ...customerForm, category: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="e.g. Enterprise, Retail, SaaS Client"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Email Address *</label>
                  <input
                    type="email"
                    required
                    value={customerForm.email}
                    onChange={(e) => setCustomerForm({ ...customerForm, email: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="accounts@client.com"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Phone Number</label>
                  <input
                    type="tel"
                    value={customerForm.phone}
                    onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="+91..."
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">GSTIN</label>
                  <input
                    type="text"
                    value={customerForm.gstNumber}
                    onChange={(e) => setCustomerForm({ ...customerForm, gstNumber: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 uppercase focus:outline-none focus:border-blue-500"
                    placeholder="27ABCDE1234F1Z5"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">PAN Number</label>
                  <input
                    type="text"
                    value={customerForm.panNumber}
                    onChange={(e) => setCustomerForm({ ...customerForm, panNumber: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 uppercase focus:outline-none focus:border-blue-500"
                    placeholder="ABCDE1234F"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Payment Terms</label>
                  <select
                    value={customerPaymentTermsMode}
                    onChange={(e) => {
                      const nextMode = e.target.value;
                      setCustomerPaymentTermsMode(nextMode);
                      if (nextMode !== 'Custom') {
                        setCustomCustomerPaymentTerms('');
                      }
                    }}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    <option value="">Select Payment Terms</option>
                    {legacyCustomerPaymentTerms && (
                      <option value={legacyCustomerPaymentTerms}>
                        {legacyCustomerPaymentTerms} (Legacy)
                      </option>
                    )}
                    {STANDARD_PAYMENT_TERMS.map((term) => (
                      <option key={term} value={term}>{term}</option>
                    ))}
                    <option value="Custom">Custom</option>
                  </select>
                  {customerPaymentTermsMode === 'Custom' && (
                    <input
                      type="text"
                      value={customCustomerPaymentTerms}
                      onChange={(e) => setCustomCustomerPaymentTerms(e.target.value)}
                      className="w-full h-9 mt-2 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="Enter custom payment terms"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Preferred Payment Method</label>
                  <select
                    value={customerForm.preferredPaymentMethod}
                    onChange={(e) => setCustomerForm({ ...customerForm, preferredPaymentMethod: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    <option value="">Select Preferred Payment Method</option>
                    {PAYMENT_TYPES.map((method) => (
                      <option key={method} value={method}>{method}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Street / Billing Address</label>
                <input
                  type="text"
                  maxLength={300}
                  value={customerForm.address}
                  onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })}
                  className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                  placeholder="Billing street address..."
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Country</label>
                  <input
                    type="text"
                    value={customerForm.country}
                    onChange={(e) => setCustomerForm({ ...customerForm, country: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="Country"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">State</label>
                  <input
                    type="text"
                    value={customerForm.state}
                    onChange={(e) => setCustomerForm({ ...customerForm, state: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="State"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">City</label>
                  <input
                    type="text"
                    value={customerForm.city}
                    onChange={(e) => setCustomerForm({ ...customerForm, city: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="City"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Pincode</label>
                  <input
                    type="text"
                    value={customerForm.pincode}
                    onChange={(e) => setCustomerForm({ ...customerForm, pincode: e.target.value })}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                    placeholder="Pincode"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4 mt-2">
                <h4 className="text-[10px] font-extrabold text-blue-600 uppercase tracking-widest mb-3">Customer Bank Details (Optional)</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Account Holder Name</label>
                    <input
                      type="text"
                      value={customerForm.accountHolderName}
                      onChange={(e) => setCustomerForm({ ...customerForm, accountHolderName: e.target.value })}
                      className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="Account holder"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Bank Name</label>
                    <input
                      type="text"
                      value={customerForm.bankName}
                      onChange={(e) => setCustomerForm({ ...customerForm, bankName: e.target.value })}
                      className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="e.g. HDFC Bank"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Account Number</label>
                    <input
                      type="text"
                      maxLength={34}
                      value={customerForm.accountNumber}
                      onChange={(e) => setCustomerForm({ ...customerForm, accountNumber: e.target.value })}
                      className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                      placeholder="Account number"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">IFSC Code</label>
                    <input
                      type="text"
                      value={customerForm.ifscCode}
                      onChange={(e) => setCustomerForm({ ...customerForm, ifscCode: e.target.value })}
                      className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 uppercase focus:outline-none focus:border-blue-500"
                      placeholder="HDFC0000104"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Notes</label>
                <textarea
                  rows="2"
                  maxLength={1000}
                  value={customerForm.notes}
                  onChange={(e) => setCustomerForm({ ...customerForm, notes: e.target.value })}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 resize-none"
                  placeholder="Optional customer billing notes..."
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 bg-slate-50">
              <button
                type="button"
                onClick={closeCustomerModal}
                disabled={customerSaving}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 text-xs font-semibold cursor-pointer bg-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={customerSaving}
                className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer shadow-lg shadow-blue-500/10 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {customerSaving ? 'Saving...' : (isEditingCustomer ? 'Save Changes' : 'Add Customer')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= MODAL: CUSTOMER DETAILS & TRANSACTIONS ================= */}
      {showCustomerDetailsModal && customerDetailsData?.customer && (() => {
        const cust = customerDetailsData.customer;
        const summary = customerDetailsData.summary || {};
        const custInvoices = customerDetailsData.invoices || [];
        const custQuotations = customerDetailsData.quotations || [];

        return (
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-start justify-center p-4 sm:p-6 overflow-y-auto animate-fade-in">
            <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-2xl relative my-8 text-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowCustomerDetailsModal(false);
                  setCustomerDetailsData(null);
                  setCustomerDetailsError('');
                  setCustomerDetailsTarget(null);
                }}
                className="absolute top-6 right-6 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer p-1.5 hover:bg-slate-100 rounded-lg"
              >
                <X size={20} />
              </button>

              <div className="pb-4 mb-6">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <Building size={18} className="text-blue-600" />
                  <h3 className="text-xl font-black text-slate-900">{cust.name}</h3>
                  {cust.companyName && (
                    <span className="text-xs font-semibold text-slate-500">({cust.companyName})</span>
                  )}
                  {cust.category && (
                    <span className="text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-0.5 rounded-full">
                      {cust.category}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 font-medium">
                  Customer profile, billing details, sales invoices, and quotation history
                </p>
              </div>

              {customerDetailsLoading ? (
                <div className="text-slate-500 text-center py-20">
                  <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
                  <p className="text-xs font-bold tracking-wide text-slate-500">Loading customer profile and transactions...</p>
                </div>
              ) : customerDetailsError ? (
                <div className="bg-red-50 border border-red-200 rounded-2xl p-8 text-center space-y-3">
                  <AlertTriangle size={28} className="text-red-500 mx-auto" />
                  <p className="text-sm font-bold text-red-700">Failed to load customer details</p>
                  <p className="text-xs text-red-600">{customerDetailsError}</p>
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => customerDetailsTarget && openCustomerDetails(customerDetailsTarget)}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCustomerDetailsModal(false);
                        setCustomerDetailsData(null);
                        setCustomerDetailsError('');
                        setCustomerDetailsTarget(null);
                      }}
                      className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-semibold cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Invoiced</span>
                      <p className="text-lg font-black text-slate-900 mt-1">{(summary.totalInvoiced || 0).toLocaleString()}</p>
                      <span className="text-[10px] text-slate-500">{summary.invoiceCount || 0} sales invoices</span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Received</span>
                      <p className="text-lg font-black text-emerald-600 mt-1">{(summary.totalReceived || 0).toLocaleString()}</p>
                      <span className="text-[10px] text-slate-500">Collected payments</span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Balance Due</span>
                      <p className={`text-lg font-black mt-1 ${(summary.totalDue || 0) > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                        {(summary.totalDue || 0).toLocaleString()}
                      </p>
                      <span className="text-[10px] text-slate-500">Receivable balance</span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total Activity</span>
                      <p className="text-lg font-black text-blue-600 mt-1">{summary.totalTransactions || 0}</p>
                      <span className="text-[10px] text-slate-500">{summary.quotationCount || 0} quotations</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3">
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider">Customer Contact & Address</h4>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Contact Person</p>
                          <p className="font-bold text-slate-800 mt-0.5">{cust.contactPerson || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Email</p>
                          <p className="font-bold text-slate-800 mt-0.5 break-all">{cust.email || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Phone</p>
                          <p className="font-bold text-slate-800 mt-0.5">{cust.phone || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Payment Terms</p>
                          <p className="font-bold text-slate-800 mt-0.5">{cust.paymentTerms || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Preferred Payment Method</p>
                          <p className="font-bold text-slate-800 mt-0.5">{cust.preferredPaymentMethod || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">GSTIN</p>
                          <p className="font-bold text-slate-800 mt-0.5">{cust.gstNumber || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">PAN</p>
                          <p className="font-bold text-slate-800 mt-0.5">{cust.panNumber || 'N/A'}</p>
                        </div>
                        <div className="col-span-2">
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Address</p>
                          <p className="font-bold text-slate-800 mt-0.5">{buildCustomerAddressLine(cust) || 'N/A'}</p>
                        </div>
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3">
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider">Bank Details & Notes</h4>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Account Holder</p>
                          <p className="font-bold text-slate-800 mt-0.5">{cust.accountHolderName || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Bank Name</p>
                          <p className="font-bold text-slate-800 mt-0.5">{cust.bankName || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Account Number</p>
                          <p className="font-bold text-slate-800 mt-0.5 font-mono">{cust.accountNumber || 'N/A'}</p>
                        </div>
                        <div>
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">IFSC Code</p>
                          <p className="font-bold text-slate-800 mt-0.5 font-mono">{cust.ifscCode || 'N/A'}</p>
                        </div>
                        <div className="col-span-2">
                          <p className="text-slate-400 font-semibold text-[10px] uppercase">Notes</p>
                          <p className="font-semibold text-slate-700 mt-0.5">{cust.notes || 'N/A'}</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider mb-3">
                      Sales Invoices ({custInvoices.length})
                    </h4>
                    <div className="border border-slate-200 rounded-2xl overflow-hidden">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
                          <tr>
                            <th className="py-3 px-4">Invoice #</th>
                            <th className="py-3 px-4">Date</th>
                            <th className="py-3 px-4">Total</th>
                            <th className="py-3 px-4">Paid</th>
                            <th className="py-3 px-4">Due</th>
                            <th className="py-3 px-4">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {custInvoices.length === 0 ? (
                            <tr>
                              <td colSpan="6" className="py-6 text-center text-slate-400">No sales invoices recorded for this customer.</td>
                            </tr>
                          ) : (
                            custInvoices.map((inv) => (
                              <tr key={inv._id} className="hover:bg-slate-50">
                                <td className="py-3 px-4 font-bold text-blue-700">{inv.invoiceNumber}</td>
                                <td className="py-3 px-4 text-slate-600">
                                  {new Date(inv.invoiceDate || inv.createdAt).toLocaleDateString()}
                                </td>
                                <td className="py-3 px-4 font-bold text-slate-800">{(inv.totalAmount || 0).toLocaleString()}</td>
                                <td className="py-3 px-4 text-emerald-700 font-semibold">{(inv.amountPaid || 0).toLocaleString()}</td>
                                <td className="py-3 px-4 text-red-600 font-semibold">{(inv.amountDue || 0).toLocaleString()}</td>
                                <td className="py-3 px-4">
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                                    {inv.paymentStatus}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {custQuotations.length > 0 && (
                    <div>
                      <h4 className="text-xs font-black text-slate-700 uppercase tracking-wider mb-3">
                        Quotations ({custQuotations.length})
                      </h4>
                      <div className="border border-slate-200 rounded-2xl overflow-hidden">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase">
                            <tr>
                              <th className="py-3 px-4">Quotation #</th>
                              <th className="py-3 px-4">Date</th>
                              <th className="py-3 px-4">Grand Total</th>
                              <th className="py-3 px-4">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {custQuotations.map((q) => (
                              <tr key={q._id} className="hover:bg-slate-50">
                                <td className="py-3 px-4 font-bold text-slate-800">{q.quotationNumber}</td>
                                <td className="py-3 px-4 text-slate-600">
                                  {new Date(q.date || q.createdAt).toLocaleDateString()}
                                </td>
                                <td className="py-3 px-4 font-bold text-slate-800">{(q.grandTotal || 0).toLocaleString()}</td>
                                <td className="py-3 px-4 text-slate-600">{q.status || 'Draft'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
};


export default Sales;
