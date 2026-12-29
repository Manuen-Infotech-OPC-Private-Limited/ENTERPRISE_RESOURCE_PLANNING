import React, { useEffect, useState, useRef } from 'react';
import API, { resolveAssetUrl } from '../../services/api';
import { showAlert, showConfirm } from '../../components/ModalDialog';
import DocumentPreviewModal from '../../components/DocumentPreviewModal';
import { getStoredUser, hasPermission } from '../../superAdmin/permissions';
import {
  Plus,
  Trash,
  Calendar,
  Layers,
  FileText,
  UploadCloud,
  Tag,
  Eye,
  X,
  Download,
  FileSpreadsheet,
  Edit,
  Loader2,
  ChevronDown,
  Search,
  Power,
  CheckCircle2,
  AlertCircle,
  Repeat
} from 'lucide-react';

const DEFAULT_PAYMENT_METHODS = ['Cash', 'Card', 'UPI', 'Bank Transfer', 'Other'];

const CATEGORY_FILTER_OPTIONS = ['All', 'Active', 'Inactive'];

const EditableSelect = ({ name, value, onChange, options, placeholder, required }) => {
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);

  const trimmed = (value || '').trim().toLowerCase();
  const filteredOptions = typing && trimmed
    ? options.filter((opt) => opt.toLowerCase().includes(trimmed))
    : options;
  const visibleOptions = filteredOptions.length > 0 ? filteredOptions : options;

  return (
    <div className="relative">
      <input
        type="text"
        name={name}
        required={required}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => {
          setTyping(false);
          setOpen(true);
        }}
        onClick={() => {
          setTyping(false);
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setTyping(true);
          setOpen(true);
          onChange(e.target.value);
        }}
        className="w-full h-10 bg-white border border-slate-200 rounded-xl pl-3.5 pr-8 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
      />
      <button
        type="button"
        tabIndex={-1}
        onMouseDown={(e) => {
          e.preventDefault();
          setTyping(false);
          setOpen((prev) => !prev);
        }}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer"
        aria-label={`Toggle ${name} options`}
      >
        <ChevronDown size={15} />
      </button>
      {open && visibleOptions.length > 0 && (
        <ul className="absolute z-50 mt-1 w-full max-h-44 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-xs text-slate-800">
          {visibleOptions.map((opt) => (
            <li
              key={opt}
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(opt);
                setTyping(false);
                setOpen(false);
              }}
              className={`px-3.5 py-2 cursor-pointer hover:bg-blue-50 hover:text-blue-700 transition-colors ${opt === value ? 'bg-blue-50/70 font-bold text-blue-700' : ''
                }`}
            >
              {opt}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const Expenses = () => {
  const fileInputRef = useRef(null);
  const [activeTab, setActiveTab] = useState('entries'); // entries, categories
  const [user, setUser] = useState(() => getStoredUser() || { role: 'admin' });
  const [expenses, setExpenses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [companyProfiles, setCompanyProfiles] = useState([]);

  // Filter States
  const [filterMonth, setFilterMonth] = useState('All');
  const [filterYear, setFilterYear] = useState('All');

  const activeCompanyId = localStorage.getItem('selectedCompanyId');
  const activeCompany = companyProfiles.find(p => p._id === activeCompanyId) || companyProfiles[0];
  const activeCurrency = activeCompany?.currency || 'INR';
  const currencySymbol = '';

  const filteredExpenses = expenses.filter(exp => {
    const matchCompany = !activeCompanyId || (exp.companyId?._id || exp.companyId) === activeCompanyId;
    if (!matchCompany) return false;

    const expDate = new Date(exp.date);
    const matchMonth = filterMonth === 'All' || (expDate.getMonth() + 1) === parseInt(filterMonth);
    const matchYear = filterYear === 'All' || expDate.getFullYear() === parseInt(filterYear);
    return matchMonth && matchYear;
  });

  const downloadCSVReport = () => {
    const headers = ['Date', 'Title', 'Category', 'Amount', 'Currency', 'Payment Method', 'Paid To', 'Payment Status', 'Notes'];
    const rows = filteredExpenses.map(exp => [
      new Date(exp.date).toLocaleDateString(),
      exp.title,
      exp.category?.name || 'Uncategorized',
      exp.amount,
      activeCurrency,
      exp.paymentMethod,
      exp.paidTo,
      exp.paymentStatus,
      exp.notes || ''
    ]);

    const csvContent = "\uFEFF" + [headers.join(','), ...rows.map(e => e.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Expenses_Report_${filterMonth === 'All' ? 'All_Months' : 'Month_' + filterMonth}_${filterYear === 'All' ? 'All_Years' : filterYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Modals / Form toggles
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [isRepeating, setIsRepeating] = useState(false);
  const [repeatSourceVoucher, setRepeatSourceVoucher] = useState('');

  // Document Viewer Modal State
  const [showDocViewer, setShowDocViewer] = useState(false);
  const [docUrl, setDocUrl] = useState('');
  const [docName, setDocName] = useState('');
  const [docResourceType, setDocResourceType] = useState('');

  const isInlinePdfReceipt = (url) => {
    if (!url || typeof url !== 'string') return false;
    const lower = url.toLowerCase();
    const cleanPath = lower.split('?')[0];
    return lower.startsWith('data:application/pdf') || cleanPath.endsWith('.pdf');
  };

  const isRawCloudinaryFile = (url, resourceType) => {
    if (!url || typeof url !== 'string' || isInlinePdfReceipt(url)) return false;
    return resourceType === 'raw' || url.toLowerCase().includes('/raw/upload/');
  };

  // Expense Voucher Modal State
  const [selectedExpense, setSelectedExpense] = useState(null);
  const [showVoucherModal, setShowVoucherModal] = useState(false);
  const [downloadingExpId, setDownloadingExpId] = useState(null);

  const downloadExpenseVoucher = async (expenseId, refNumber) => {
    try {
      setDownloadingExpId(expenseId);
      const res = await API.get(`/expenses/${expenseId}/download`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${refNumber || 'Expense_Voucher'}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Expense voucher download failed:', err);
      showAlert('Failed to download Expense Voucher PDF.');
    } finally {
      setDownloadingExpId(null);
    }
  };

  const handleViewDocument = (url, name, resourceType = '') => {
    setDocUrl(url);
    setDocName(name);
    setDocResourceType(resourceType || '');
    setShowDocViewer(true);
  };

  // Expense Form State
  const [expenseForm, setExpenseForm] = useState({
    title: '',
    amount: '',
    category: '',
    date: new Date().toISOString().slice(0, 10),
    paymentMethod: '',
    paidTo: '',
    notes: '',
    paymentStatus: 'Pending',
    companyId: '',
  });
  const [receiptFile, setReceiptFile] = useState(null);

  // Category Form State
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [categoryName, setCategoryName] = useState('');
  const [categoryDesc, setCategoryDesc] = useState('');
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryFeedback, setCategoryFeedback] = useState(null);
  const [categorySearch, setCategorySearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [errorMsg, setErrorMsg] = useState('');

  const resetCategoryForm = ({ keepFeedback = false } = {}) => {
    setEditingCategoryId(null);
    setCategoryName('');
    setCategoryDesc('');
    if (!keepFeedback) {
      setCategoryFeedback(null);
    }
  };

  const startEditCategory = (cat) => {
    setEditingCategoryId(cat._id);
    setCategoryName(cat.name || '');
    setCategoryDesc(cat.description || '');
    setCategoryFeedback(null);
  };

  const activeCategoryOptions = categories.filter((cat) => {
    if (cat.isActive !== false) return true;
    if (isEditing && expenseForm.category && cat.name === expenseForm.category) {
      return true;
    }
    return false;
  });

  const isRepeatingInactiveCategory =
    isRepeating &&
    Boolean(expenseForm.category) &&
    categories.some(
      (cat) =>
        cat.isActive === false &&
        (cat.name || '').trim().toLowerCase() === expenseForm.category.trim().toLowerCase()
    );

  const filteredCategories = categories.filter((cat) => {
    const isActive = cat.isActive !== false;

    if (categoryFilter === 'Active' && !isActive) return false;
    if (categoryFilter === 'Inactive' && isActive) return false;

    const q = categorySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (cat.name || '').toLowerCase().includes(q) ||
      (cat.description || '').toLowerCase().includes(q)
    );
  });

  const categoryFilterCounts = {
    All: categories.length,
    Active: categories.filter((c) => c.isActive !== false).length,
    Inactive: categories.filter((c) => c.isActive === false).length,
  };

  useEffect(() => {
    const syncUser = () => {
      const stored = getStoredUser();
      if (stored) setUser(stored);
    };
    const handleCompanyChange = () => {
      resetCategoryForm();
      setCategorySearch('');
      setCategoryFilter('All');
      setShowAddExpense(false);
      setIsEditing(false);
      setEditingId(null);
      setIsRepeating(false);
      setRepeatSourceVoucher('');
      setErrorMsg('');
      setReceiptFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setShowVoucherModal(false);
      setSelectedExpense(null);
      setExpenseForm({
        title: '',
        amount: '',
        category: '',
        date: new Date().toISOString().slice(0, 10),
        paymentMethod: '',
        paidTo: '',
        notes: '',
        paymentStatus: 'Pending',
        companyId: localStorage.getItem('selectedCompanyId') || '',
      });
      fetchData();
    };
    syncUser();
    window.addEventListener('user-updated', syncUser);
    window.addEventListener('company-changed', handleCompanyChange);
    fetchData();
    return () => {
      window.removeEventListener('user-updated', syncUser);
      window.removeEventListener('company-changed', handleCompanyChange);
    };
  }, []);
  const fetchData = async () => {
    try {
      setLoading(true);

      const selectedCompanyId = localStorage.getItem('selectedCompanyId');

      if (!selectedCompanyId) {
        console.error('No company selected');
        return;
      }

      const [expRes, catRes, settingsRes] = await Promise.all([
        API.get('/expenses'),
        API.get('/expense-categories', {
          params: { companyId: selectedCompanyId },
        }),
        API.get('/settings'),
      ]);

      setExpenses(expRes.data);
      setCategories(catRes.data);
      setCompanyProfiles(settingsRes.data);

      setExpenseForm(prev => ({
        ...prev,
        companyId: selectedCompanyId,
      }));
    } catch (err) {
      console.error('Error fetching expenses:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleExpenseChange = (e) => {
    setExpenseForm({ ...expenseForm, [e.target.name]: e.target.value });
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setReceiptFile(e.target.files[0]);
    }
  };

  const handleEditExpense = (exp) => {
    setIsEditing(true);
    setEditingId(exp._id);
    setIsRepeating(false);
    setRepeatSourceVoucher('');
    setErrorMsg('');
    setExpenseForm({
      title: exp.title || '',
      amount: exp.amount || '',
      category: exp.category?.name || '',
      date: exp.date ? new Date(exp.date).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
      paymentMethod: exp.paymentMethod || '',
      paidTo: exp.paidTo || '',
      notes: exp.notes || '',
      paymentStatus: exp.paymentStatus || 'Pending',
      companyId: exp.companyId?._id || exp.companyId || '',
    });
    setReceiptFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowAddExpense(true);
  };

  const handleRepeatExpense = (exp) => {
    const sourceCompanyId = String(exp?.companyId?._id || exp?.companyId || '');
    const currentCompanyId = String(localStorage.getItem('selectedCompanyId') || activeCompanyId || '');

    if (!sourceCompanyId || (currentCompanyId && sourceCompanyId !== currentCompanyId)) {
      showAlert('Cannot repeat an expense from another company.');
      return;
    }

    setIsEditing(false);
    setEditingId(null);
    setIsRepeating(true);
    setRepeatSourceVoucher(exp.voucherNo || `EXP-${exp._id.slice(-6).toUpperCase()}`);
    setErrorMsg('');
    setExpenseForm({
      title: exp.title || '',
      amount: exp.amount ?? '',
      category: exp.category?.name || '',
      date: new Date().toISOString().slice(0, 10),
      paymentMethod: exp.paymentMethod || '',
      paidTo: exp.paidTo || '',
      notes: exp.notes || '',
      paymentStatus: 'Pending',
      companyId: sourceCompanyId,
    });
    setReceiptFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowAddExpense(true);
  };

  const closeExpenseModal = () => {
    setShowAddExpense(false);
    setIsEditing(false);
    setEditingId(null);
    setIsRepeating(false);
    setRepeatSourceVoucher('');
    setErrorMsg('');
    setExpenseForm({
      title: '',
      amount: '',
      category: '',
      date: new Date().toISOString().slice(0, 10),
      paymentMethod: '',
      paidTo: '',
      notes: '',
      paymentStatus: 'Pending',
      companyId: localStorage.getItem('selectedCompanyId') || companyProfiles[0]?._id || '',
    });
    setReceiptFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Submit dynamic expense
  const handleExpenseSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (!expenseForm.category || !expenseForm.category.trim()) {
      setErrorMsg('Please select or enter a category.');
      return;
    }
    if (!expenseForm.paymentMethod || !expenseForm.paymentMethod.trim()) {
      setErrorMsg('Please select or enter a payment method.');
      return;
    }

    try {
      setLoading(true);
      const data = new FormData();
      data.append('title', expenseForm.title);
      data.append('amount', expenseForm.amount);
      data.append('category', expenseForm.category);
      data.append('date', expenseForm.date);
      data.append('paymentMethod', expenseForm.paymentMethod);
      data.append('paidTo', expenseForm.paidTo);
      data.append('notes', expenseForm.notes);
      data.append('paymentStatus', expenseForm.paymentStatus);
      if (expenseForm.companyId) {
        data.append('companyId', expenseForm.companyId);
      }
      if (receiptFile) {
        data.append('receipt', receiptFile);
      }

      if (!isEditing) {
        const currentCompanyId = localStorage.getItem('selectedCompanyId') || '';
        if (currentCompanyId && expenseForm.companyId && String(expenseForm.companyId) !== String(currentCompanyId)) {
          setErrorMsg('Active company changed. Please reopen the form and try again.');
          setLoading(false);
          return;
        }
      }

      if (isEditing) {
        await API.put(`/expenses/${editingId}`, data, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      } else {
        await API.post('/expenses', data, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      }

      // Clear Form & Close Modal
      setExpenseForm({
        title: '',
        amount: '',
        category: '',
        date: new Date().toISOString().slice(0, 10),
        paymentMethod: '',
        paidTo: '',
        notes: '',
        paymentStatus: 'Pending',
        companyId: localStorage.getItem('selectedCompanyId') || companyProfiles[0]?._id || '',
      });
      setReceiptFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setIsEditing(false);
      setEditingId(null);
      setIsRepeating(false);
      setRepeatSourceVoucher('');
      setShowAddExpense(false);
      fetchData();
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Error submitting expense.');
    } finally {
      setLoading(false);
    }
  };

  // Dynamic category create / update submit
  const handleCategorySubmit = async (e) => {
    e.preventDefault();
    setCategoryFeedback(null);

    if (!categoryName.trim()) {
      setCategoryFeedback({ type: 'error', message: 'Category name is required.' });
      return;
    }

    const companyId = localStorage.getItem('selectedCompanyId');

    if (!companyId) {
      setCategoryFeedback({ type: 'error', message: 'Please select a company first.' });
      showAlert('Please select a company first.');
      return;
    }

    const payload = {
      name: categoryName.trim(),
      description: categoryDesc.trim(),
    };

    try {
      setCategorySaving(true);
      if (editingCategoryId) {
        await API.put(`/expense-categories/${editingCategoryId}`, payload);
        resetCategoryForm({ keepFeedback: true });
        setCategoryFeedback({ type: 'success', message: 'Category updated successfully.' });
      } else {
        await API.post('/expense-categories', {
          ...payload,
          companyId,
        });
        resetCategoryForm({ keepFeedback: true });
        setCategoryFeedback({ type: 'success', message: 'Category created successfully.' });
      }

      await fetchData();
    } catch (err) {
      const message =
        err.response?.data?.message ||
        `Error ${editingCategoryId ? 'updating' : 'creating'} category.`;
      setCategoryFeedback({ type: 'error', message });
      showAlert(message);
    } finally {
      setCategorySaving(false);
    }
  };

  // Activate / Deactivate Category
  const handleToggleCategoryStatus = async (cat) => {
    const nextActive = cat.isActive === false;
    setCategoryFeedback(null);
    try {
      await API.patch(`/expense-categories/${cat._id}/status`, {
        isActive: nextActive,
      });
      setCategoryFeedback({
        type: 'success',
        message: `Category "${cat.name}" ${nextActive ? 'activated' : 'deactivated'}.`,
      });
      await fetchData();
    } catch (err) {
      const message = err.response?.data?.message || 'Error updating category status.';
      setCategoryFeedback({ type: 'error', message });
      showAlert(message);
    }
  };

  // Delete Category
  const handleDeleteCategory = async (cat) => {
    const linkedCount = Number(cat.expenseCount || 0);
    if (linkedCount > 0) {
      const message = `Cannot delete "${cat.name}" because ${linkedCount} expense${linkedCount === 1 ? ' is' : 's are'} linked to it. Deactivate it instead to preserve historical records.`;
      setCategoryFeedback({ type: 'error', message });
      showAlert(message);
      return;
    }

    const confirmed = await showConfirm({
      title: 'Delete Category',
      message: `Are you sure you want to delete "${cat.name}"?`,
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      await API.delete(`/expense-categories/${cat._id}`);
      if (editingCategoryId === cat._id) {
        resetCategoryForm({ keepFeedback: true });
      }
      setCategoryFeedback({ type: 'success', message: `Category "${cat.name}" deleted.` });
      await fetchData();
    } catch (err) {
      const message = err.response?.data?.message || 'Error deleting category.';
      setCategoryFeedback({ type: 'error', message });
      showAlert(message);
    }
  };

  // Admin approvals toggles
  const handleApproval = async (expId, statusVal) => {
    try {
      await API.put(`/expenses/${expId}/status`, { status: statusVal });
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Approval state toggle failed.');
    }
  };

  // dynamic payment status updates
  const handlePaymentToggle = async (expId, currentPayStatus) => {
    try {
      const nextStatus = currentPayStatus === 'Paid' ? 'Pending' : 'Paid';
      await API.put(`/expenses/${expId}/payment`, { paymentStatus: nextStatus });
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Payment state toggle failed.');
    }
  };

  // Delete Expense
  const handleDeleteExpense = async (expId) => {
    const confirmed = await showConfirm({
      title: 'Delete Expense',
      message: 'Delete this expense permanently?',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      await API.delete(`/expenses/${expId}`);
      fetchData();
    } catch (err) {
      showAlert(err.response?.data?.message || 'Deletion failed.');
    }
  };

  return (
    <div className="flex-1 bg-slate-50 text-slate-850 w-full max-w-full">
      {/* Tab controls */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6 sm:mb-8">
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={() => setActiveTab('entries')}
            className={`px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all duration-200 cursor-pointer ${activeTab === 'entries'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
              }`}
          >
            Expense Entries
          </button>
          {hasPermission(user, 'expenses', 'create') && (
            <button
              onClick={() => {
                setActiveTab('categories');
                setCategoryFeedback(null);
              }}
              className={`px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all duration-200 cursor-pointer ${activeTab === 'categories'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
                }`}
            >
              Category
            </button>
          )}
        </div>

        {activeTab === 'entries' && hasPermission(user, 'expenses', 'create') && (
          <button
            onClick={() => {
              setIsEditing(false);
              setEditingId(null);
              setIsRepeating(false);
              setRepeatSourceVoucher('');
              setErrorMsg('');
              setReceiptFile(null);
              if (fileInputRef.current) fileInputRef.current.value = '';
              setExpenseForm({
                title: '',
                amount: '',
                category: '',
                date: new Date().toISOString().slice(0, 10),
                paymentMethod: '',
                paidTo: '',
                notes: '',
                paymentStatus: 'Pending',
                companyId: localStorage.getItem('selectedCompanyId') || companyProfiles[0]?._id || '',
              });
              setShowAddExpense(true);
            }}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer shadow-lg shadow-blue-500/10 self-start sm:self-auto"
          >
            <Plus size={16} />
            Add Expense
          </button>
        )}
      </div>

      {activeTab === 'entries' ? (
        /* ================= EXPENSE ENTRIES DISPLAY GRID ================= */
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
                    <th className="px-6 py-4">Expense Details</th>
                    <th className="px-6 py-4">Category</th>
                    <th className="px-6 py-4">Financials</th>
                    <th className="px-6 py-4">Payment Status</th>
                    <th className="px-6 py-4">Receipt</th>
                    <th className="px-6 py-4">Verification Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="text-center py-12 text-slate-400 font-medium">
                        No expense records matching the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((exp) => (
                      <tr key={exp._id} className="hover:bg-slate-50 transition-colors">
                        {/* Details */}
                        <td className="px-6 py-4">
                          <p className="font-semibold text-slate-800 leading-tight">{exp.title}</p>
                          <p className="text-[10px] text-slate-500 flex items-center gap-1 mt-1">
                            <Calendar size={12} /> {new Date(exp.date).toLocaleDateString()}
                            {exp.notes && <span className="text-slate-400 italic">• {exp.notes}</span>}
                          </p>
                        </td>

                        {/* Category */}
                        <td className="px-6 py-4">
                          <span className="inline-flex items-center gap-1.5 text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg border border-slate-200 font-medium">
                            <Tag size={12} className="text-blue-600" />
                            <span>{exp.category?.name || 'Uncategorized'}</span>
                            {exp.category?.isActive === false && (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                                Inactive
                              </span>
                            )}
                          </span>
                        </td>

                        {/* Financials */}
                        <td className="px-6 py-4">
                          <p className="font-extrabold text-slate-900">{currencySymbol}{exp.amount.toFixed(2)}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5">Via {exp.paymentMethod} to {exp.paidTo}</p>
                        </td>

                        {/* Payment Status */}
                        <td className="px-6 py-4">
                          <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${exp.paymentStatus === 'Paid' ? 'bg-emerald-50 text-emerald-700 border-emerald-250' :
                            'bg-amber-50 text-amber-700 border-amber-250'
                            }`}>
                            {exp.paymentStatus}
                          </span>
                        </td>

                        {/* Receipt */}
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => {
                                setSelectedExpense(exp);
                                setShowVoucherModal(true);
                              }}
                              className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 px-3.5 py-1.5 rounded-xl text-xs font-bold tracking-wide transition-all cursor-pointer shadow-sm"
                            >
                              <Eye size={13} className="text-slate-450" />
                            </button>
                            {hasPermission(user, 'expenses', 'create') && (
                              <button
                                type="button"
                                onClick={() => handleRepeatExpense(exp)}
                                className="inline-flex items-center gap-1 bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-600 px-2.5 py-1.5 rounded-xl text-xs font-bold tracking-wide transition-all cursor-pointer shadow-sm whitespace-nowrap"
                                title="Repeat Expense"
                              >
                                <Repeat size={13} />
                                Repeat
                              </button>
                            )}
                            <button
                              disabled={downloadingExpId === exp._id}
                              onClick={() => downloadExpenseVoucher(exp._id, exp.voucherNo || `EXP-${exp._id.slice(-6).toUpperCase()}`)}
                              className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-500 font-bold disabled:opacity-50 cursor-pointer bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-sm transition-all hover:bg-slate-50"
                            >
                              {downloadingExpId === exp._id ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <Download size={12} />
                              )}
                            </button>
                            {exp.receiptUrl ? (
                              <button
                                onClick={() => handleViewDocument(exp.receiptUrl, exp.title, exp.receiptResourceType)}
                                className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-500 font-semibold cursor-pointer hover:underline"
                              >
                                <FileText size={13} /> File
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">No File</span>
                            )}
                          </div>
                        </td>

                        {/* Verification Actions */}
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            {/* Payment Toggle */}
                            <button
                              onClick={() => handlePaymentToggle(exp._id, exp.paymentStatus)}
                              className={`px-2 py-1 border text-xs font-bold rounded-lg cursor-pointer transition-all duration-200 ${exp.paymentStatus === 'Paid'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100/50'
                                : 'bg-amber-50 text-amber-755 border-amber-200 hover:bg-amber-100/50'
                                }`}
                              title="Toggle Payment Status"
                            >
                              {exp.paymentStatus === 'Paid' ? 'Paid' : 'Mark Paid'}
                            </button>

                            {/* Edit */}
                            <button
                              onClick={() => handleEditExpense(exp)}
                              className="p-1.5 bg-white hover:bg-blue-50 text-slate-500 hover:text-blue-600 rounded-lg transition-colors cursor-pointer border border-slate-200 hover:border-blue-200"
                              title="Edit Record"
                            >
                              <Edit size={14} />
                            </button>

                            {/* Delete */}
                            <button
                              onClick={() => handleDeleteExpense(exp._id)}
                              className="p-1.5 bg-white hover:bg-red-50 text-slate-500 hover:text-red-600 rounded-lg transition-colors cursor-pointer border border-slate-200 hover:border-red-200"
                              title="Delete permanently"
                            >
                              <Trash size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* ================= CATEGORIES MANAGER VIEW (ADMIN ONLY) ================= */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Create / Edit Category form */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 h-fit shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="font-extrabold text-base text-slate-800 flex items-center gap-2">
                {editingCategoryId ? (
                  <Edit className="text-blue-600" size={18} />
                ) : (
                  <Layers className="text-blue-600" size={18} />
                )}
                {editingCategoryId ? 'Edit Category' : 'Add Dynamic Category'}
              </h3>
              {editingCategoryId && (
                <button
                  type="button"
                  onClick={() => resetCategoryForm()}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            {categoryFeedback && (
              <div
                className={`mb-4 p-3 rounded-xl text-xs font-semibold flex items-start gap-2 border ${
                  categoryFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {categoryFeedback.type === 'success' ? (
                  <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                )}
                <span>{categoryFeedback.message}</span>
              </div>
            )}

            <form onSubmit={handleCategorySubmit} className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">Category Name</label>
                <input
                  type="text"
                  required
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-slate-800 text-sm focus:outline-none focus:border-blue-500 transition-colors"
                  placeholder="e.g. Internet Bill"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">Description</label>
                <textarea
                  value={categoryDesc}
                  onChange={(e) => setCategoryDesc(e.target.value)}
                  rows="3"
                  className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-slate-800 text-sm focus:outline-none focus:border-blue-500 transition-colors resize-none"
                  placeholder="Allocate operational notes..."
                ></textarea>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={categorySaving}
                  className="flex-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white rounded-xl py-2.5 font-semibold text-xs transition-colors cursor-pointer shadow-lg shadow-blue-500/10"
                >
                  {categorySaving
                    ? (editingCategoryId ? 'Saving Changes...' : 'Creating...')
                    : (editingCategoryId ? 'Save Changes' : 'Provision Category')}
                </button>
                {editingCategoryId && (
                  <button
                    type="button"
                    onClick={() => resetCategoryForm()}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Categories database list */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-base text-slate-800">Standard Registry Collections</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Showing {filteredCategories.length} of {categories.length} categor{categories.length === 1 ? 'y' : 'ies'} for the selected company
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                  placeholder="Search name or description..."
                  className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {CATEGORY_FILTER_OPTIONS.map((filterKey) => {
                const isSelected = categoryFilter === filterKey;
                return (
                  <button
                    key={filterKey}
                    type="button"
                    onClick={() => setCategoryFilter(filterKey)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {filterKey} ({categoryFilterCounts[filterKey]})
                  </button>
                );
              })}
            </div>

            {filteredCategories.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs font-semibold bg-slate-50 border border-dashed border-slate-200 rounded-xl">
                No categories match the current search and filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredCategories.map((cat) => {
                  const isActive = cat.isActive !== false;
                  const isStandard = Boolean(cat.isStandard);
                  const expenseCount = Number(cat.expenseCount || 0);
                  const isBeingEdited = editingCategoryId === cat._id;

                  return (
                    <div
                      key={cat._id}
                      className={`border rounded-xl p-4 flex flex-col justify-between gap-3 transition-all shadow-sm ${
                        isBeingEdited
                          ? 'bg-blue-50/40 border-blue-400 ring-1 ring-blue-200'
                          : isActive
                            ? 'bg-slate-50 border-slate-200 hover:border-slate-300 hover:bg-white'
                            : 'bg-slate-100/70 border-slate-200 opacity-80'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border bg-blue-50 border-blue-100 text-blue-600">
                          <Tag size={18} />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h4 className="font-extrabold text-sm text-slate-800 leading-tight truncate">
                              {cat.name}
                            </h4>
                            <span
                              className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full border ${
                                isActive
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                              }`}
                            >
                              {isActive ? 'Active' : 'Inactive'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                            {cat.description || 'No descriptive context allocated.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                        <span className="text-[11px] font-bold text-slate-600">
                          {expenseCount} expense{expenseCount === 1 ? '' : 's'}
                        </span>

                        <div className="flex items-center gap-1.5">
                          {!isStandard && hasPermission(user, 'expenses', 'edit') && (
                            <button
                              type="button"
                              onClick={() => startEditCategory(cat)}
                              className="inline-flex items-center gap-1 px-2 py-1 bg-white hover:bg-blue-50 text-slate-600 hover:text-blue-600 rounded-lg border border-slate-200 hover:border-blue-200 cursor-pointer text-[11px] font-semibold transition-colors"
                              title="Edit category"
                            >
                              <Edit size={12} /> Edit
                            </button>
                          )}

                          {hasPermission(user, 'expenses', 'edit') && (
                            <button
                              type="button"
                              onClick={() => handleToggleCategoryStatus(cat)}
                              className={`inline-flex items-center gap-1 px-2 py-1 bg-white rounded-lg border cursor-pointer text-[11px] font-semibold transition-colors ${
                                isActive
                                  ? 'text-amber-700 border-amber-200 hover:bg-amber-50'
                                  : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                              }`}
                              title={isActive ? 'Deactivate category' : 'Activate category'}
                            >
                              <Power size={12} />
                              {isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          )}

                          {!isStandard && hasPermission(user, 'expenses', 'delete') && (
                            <button
                              type="button"
                              disabled={expenseCount > 0}
                              onClick={() => handleDeleteCategory(cat)}
                              className={`p-1.5 bg-white rounded-lg border transition-colors ${
                                expenseCount > 0
                                  ? 'text-slate-300 border-slate-200 cursor-not-allowed'
                                  : 'text-slate-500 hover:text-red-600 border-slate-200 hover:border-red-200 hover:bg-red-50 cursor-pointer'
                              }`}
                              title={
                                expenseCount > 0
                                  ? `Used by ${expenseCount} expense${expenseCount === 1 ? '' : 's'}. Deactivate instead to preserve historical records.`
                                  : 'Remove category'
                              }
                            >
                              <Trash size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= DYNAMIC LOGGING EXPENSE MODAL ================= */}
      {showAddExpense && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in">
          <form
            onSubmit={handleExpenseSubmit}
            className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-slate-800"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-white">
              <h3 className="text-base font-bold text-slate-900">
                {isEditing ? 'Edit Expense' : isRepeating ? 'Repeat Expense' : 'Add Expense'}
              </h3>
              <button
                type="button"
                onClick={closeExpenseModal}
                className="text-slate-400 hover:text-slate-700 cursor-pointer p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Scrollable Form Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar bg-white">
              {isRepeating && (
                <div className="bg-blue-50 border border-blue-200 text-blue-800 rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2">
                  <Repeat size={14} className="text-blue-600 shrink-0" />
                  <span>
                    Details copied from previous expense{repeatSourceVoucher ? ` (${repeatSourceVoucher})` : ''}. Review and edit before saving. Date, voucher number, payment status, and receipt have been reset.
                  </span>
                </div>
              )}

              {isRepeatingInactiveCategory && (
                <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-2 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle size={14} className="text-amber-600 shrink-0" />
                  <span>
                    The previous category &quot;{expenseForm.category}&quot; is inactive. Please select an active category before saving.
                  </span>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-semibold">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Expense Title</label>
                  <input
                    type="text"
                    name="title"
                    required
                    value={expenseForm.title}
                    onChange={handleExpenseChange}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="e.g. Internet Broadband May"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Cost</label>
                  <input
                    type="number"
                    name="amount"
                    required
                    value={expenseForm.amount}
                    onChange={handleExpenseChange}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Select Category</label>
                  <EditableSelect
                    name="category"
                    required
                    value={expenseForm.category}
                    onChange={(val) => setExpenseForm(prev => ({ ...prev, category: val }))}
                    options={activeCategoryOptions.map((cat) => cat.name)}
                    placeholder="Select or enter category"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Expenditure Date</label>
                  <input
                    type="date"
                    name="date"
                    required
                    value={expenseForm.date}
                    onChange={handleExpenseChange}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Payment Type Method</label>
                  <EditableSelect
                    name="paymentMethod"
                    required
                    value={expenseForm.paymentMethod}
                    onChange={(val) => setExpenseForm(prev => ({ ...prev, paymentMethod: val }))}
                    options={[
                      ...new Set([
                        ...DEFAULT_PAYMENT_METHODS,
                        ...expenses.map((exp) => exp.paymentMethod).filter(Boolean),
                      ]),
                    ]}
                    placeholder="Select or enter payment method"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Paid Out To</label>
                  <input
                    type="text"
                    name="paidTo"
                    required
                    value={expenseForm.paidTo}
                    onChange={handleExpenseChange}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="e.g. Jio Fibres Co."
                  />
                </div>
              </div>

              {/* Receipt File upload drop box */}
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Bill Invoice Receipt File</label>
                <div
                  onClick={() => fileInputRef.current.click()}
                  className="w-full bg-slate-50 border border-dashed border-slate-200 hover:border-blue-500 hover:bg-slate-100/50 rounded-xl py-4 flex items-center justify-center gap-3 cursor-pointer transition-colors"
                >
                  <UploadCloud className="text-slate-400 group-hover:text-blue-500" size={18} />
                  <span className="text-xs font-semibold text-slate-600">
                    {receiptFile ? receiptFile.name : 'Click to select supporting document'}
                  </span>
                  <span className="text-[10px] text-slate-400">(PDF, JPG, PNG - Max 5MB)</span>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileChange}
                    className="hidden"
                    accept=".pdf,.png,.jpg,.jpeg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Payment Status</label>
                  <select
                    name="paymentStatus"
                    value={expenseForm.paymentStatus}
                    onChange={handleExpenseChange}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors cursor-pointer"
                  >
                    <option value="Pending">Pending (Log as bill due)</option>
                    <option value="Paid">Paid (Cash logged payout)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Notes</label>
                  <input
                    type="text"
                    name="notes"
                    value={expenseForm.notes}
                    onChange={handleExpenseChange}
                    className="w-full h-10 bg-white border border-slate-200 rounded-xl px-3.5 text-xs text-slate-800 focus:outline-none focus:border-blue-500 transition-colors"
                    placeholder="e.g. Approved monthly recurring"
                  />
                </div>
              </div>

            </div>

            {/* Footer */}
            <div className="flex justify-end gap-3 px-6 py-4 bg-slate-50">
              <button
                type="button"
                onClick={closeExpenseModal}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 text-xs font-semibold cursor-pointer transition-all"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl px-5 py-2.5 text-xs font-semibold cursor-pointer shadow-lg shadow-blue-500/10 transition-colors"
              >
                {loading
                  ? (isEditing ? 'Saving Changes...' : 'Saving...')
                  : (isEditing ? 'Save Changes' : isRepeating ? 'Create Repeated Expense' : 'Save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= DOCUMENT VIEWER MODAL ================= */}
      {showDocViewer && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-6 animate-fade-in animate-duration-200">
          <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-3xl p-6 h-[85vh] flex flex-col shadow-2xl relative">
            <div className="flex items-center justify-between mb-4 pb-3">
              <div>
                <h3 className="text-lg font-black text-slate-850 flex items-center gap-2">
                  <FileText className="text-blue-600" size={18} /> Document Preview
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{docName}</p>
              </div>
              <div className="flex items-center gap-3">
                <a
                  href={resolveAssetUrl(docUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  download="receipt"
                  className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold border border-slate-200 flex items-center gap-1.5 transition-all shadow-sm"
                >
                  Download Receipt
                </a>
                <button
                  onClick={() => setShowDocViewer(false)}
                  className="text-slate-600 hover:text-slate-850 transition-all font-bold text-xs bg-white border border-slate-200 shadow-sm"
                >
                  ✕ Close
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-100 rounded-2xl overflow-hidden border border-slate-200 flex items-center justify-center relative">
              {isInlinePdfReceipt(docUrl) ? (
                <iframe
                  src={resolveAssetUrl(docUrl)}
                  className="w-full h-full border-0"
                  title="Document Preview"
                />
              ) : isRawCloudinaryFile(docUrl, docResourceType) ? (
                <div className="text-center p-8 space-y-3">
                  <FileText className="text-blue-600 mx-auto" size={40} />
                  <p className="text-sm font-bold text-slate-800">PDF Receipt Attachment</p>
                  <p className="text-xs text-slate-500 max-w-md">
                    This PDF is stored as a downloadable raw file. Click below to open or download it.
                  </p>
                  <a
                    href={resolveAssetUrl(docUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    download="receipt.pdf"
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition-colors shadow-sm"
                  >
                    <Download size={14} /> Download PDF Receipt
                  </a>
                </div>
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

      {/* ================= MODAL: EXPENSE PAYMENT VOUCHER LIVE VIEWER ================= */}
      <DocumentPreviewModal
        isOpen={Boolean(showVoucherModal && selectedExpense)}
        onClose={() => {
          setShowVoucherModal(false);
          setSelectedExpense(null);
        }}
        title="Debit Voucher Viewer"
        icon={<FileText size={20} className="text-blue-600" />}
        previewEndpoint={selectedExpense ? `/expenses/${selectedExpense._id}/preview` : ''}
        downloadEndpoint={selectedExpense ? `/expenses/${selectedExpense._id}/download` : ''}
        downloadFilename={selectedExpense ? `Expense_Voucher_${selectedExpense.voucherNo || `EXP-${selectedExpense._id.slice(-6).toUpperCase()}`}.pdf` : 'expense-voucher.pdf'}
        closeLabel="Close Voucher"
      >
        {selectedExpense?.receiptUrl ? (
          <div className="mt-8">
            <h4 className="text-sm font-extrabold text-slate-800 mb-3 flex items-center gap-2">
              <FileText className="text-blue-600" size={16} /> Supporting Receipt Attachment
            </h4>
            <div className="bg-slate-100 rounded-2xl overflow-hidden border border-slate-200 h-96 flex items-center justify-center relative">
              {isInlinePdfReceipt(selectedExpense.receiptUrl) ? (
                <iframe
                  src={resolveAssetUrl(selectedExpense.receiptUrl)}
                  className="w-full h-full border-0"
                  title="Receipt Preview"
                />
              ) : isRawCloudinaryFile(selectedExpense.receiptUrl, selectedExpense.receiptResourceType) ? (
                <div className="text-center p-6 space-y-3">
                  <FileText className="text-blue-600 mx-auto" size={32} />
                  <p className="text-xs font-bold text-slate-800">PDF Receipt Attachment</p>
                  <a
                    href={resolveAssetUrl(selectedExpense.receiptUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    download="receipt.pdf"
                    className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition-colors shadow-sm"
                  >
                    <Download size={13} /> Download PDF Receipt
                  </a>
                </div>
              ) : (
                <img
                  src={resolveAssetUrl(selectedExpense.receiptUrl)}
                  alt="Receipt Preview"
                  className="max-w-full max-h-full object-contain p-2"
                />
              )}
            </div>
          </div>
        ) : (
          <div className="mt-6 p-4 bg-slate-50 border border-slate-200 rounded-xl text-center text-xs text-slate-500 font-semibold select-none">
            No supporting physical receipt uploaded for this ledger expense record.
          </div>
        )}
      </DocumentPreviewModal>
    </div>
  );
};

export default Expenses;
