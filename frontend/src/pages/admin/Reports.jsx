import React, { useEffect, useState } from 'react';
import API, { resolveAssetUrl } from '../../services/api';
import { showAlert } from '../../components/ModalDialog';
import DocumentPreviewModal from '../../components/DocumentPreviewModal';
import {
  Search,
  Calendar,
  User,
  DollarSign,
  CheckCircle,
  Clock,
  ArrowUpRight,
  TrendingUp,
  Loader2,
  Eye,
  X,
  AlertTriangle,
  FileSpreadsheet,
  Tag,
  Briefcase,
  Layers,
  Building,
  Landmark,
  FileCheck,
  ChevronRight,
  TrendingDown,
  FileText,
  Activity,
  Download
} from 'lucide-react';

const Reports = () => {
  const [activeTab, setActiveTab] = useState('expenses'); // expenses, purchases, sales
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  // Date Range Filter States
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Backend-computed report data & company metadata
  const [reportData, setReportData] = useState({
    filteredExpenses: [],
    expenseMetrics: { total: 0, paid: 0, remaining: 0 },
    filteredPurchases: [],
    purchaseMetrics: { total: 0, paid: 0, remaining: 0 },
    filteredInvoices: [],
    salesMetrics: { total: 0, tax: 0, net: 0 },
  });
  const [categories, setCategories] = useState([]);
  const [companyProfiles, setCompanyProfiles] = useState([]);
  const [activeCompanyId, setActiveCompanyId] = useState(localStorage.getItem('selectedCompanyId') || '');

  // Preview & Download States
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [showInvoicePreviewModal, setShowInvoicePreviewModal] = useState(false);

  const [selectedExpense, setSelectedExpense] = useState(null);
  const [showExpenseVoucherModal, setShowExpenseVoucherModal] = useState(false);

  const [selectedPurchaseEntry, setSelectedPurchaseEntry] = useState(null);
  const [showPurchasePreviewModal, setShowPurchasePreviewModal] = useState(false);

  const [showDocViewer, setShowDocViewer] = useState(false);
  const [docUrl, setDocUrl] = useState('');
  const [docName, setDocName] = useState('');

  const [downloadingId, setDownloadingId] = useState(null);
  const [downloadType, setDownloadType] = useState(null); // 'docx' or 'pdf'
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [downloadingExpId, setDownloadingExpId] = useState(null);
  const [downloadingPvId, setDownloadingPvId] = useState(null);

  const activeCompany = companyProfiles.find(p => p._id === activeCompanyId) || companyProfiles[0];
  const activeCurrency = activeCompany?.currency || 'INR';
  const currencySymbol = '';

  useEffect(() => {
    const handleCompanyChange = () => {
      setActiveCompanyId(localStorage.getItem('selectedCompanyId') || '');
    };
    window.addEventListener('company-changed', handleCompanyChange);
    return () => window.removeEventListener('company-changed', handleCompanyChange);
  }, []);

  useEffect(() => {
    const fetchMetadata = async () => {
      try {
        const [catRes, settingsRes] = await Promise.all([
          API.get('/expense-categories'),
          API.get('/settings'),
        ]);
        setCategories(catRes.data);
        setCompanyProfiles(settingsRes.data);
        if (settingsRes.data?.length > 0) {
          setSelectedCompanyId(localStorage.getItem('selectedCompanyId') || settingsRes.data[0]._id);
        }
      } catch (err) {
        console.error('Failed to load report metadata:', err);
      }
    };
    fetchMetadata();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        setError('');
        const res = await API.get('/accounting/reports', {
          params: {
            companyId: activeCompanyId || undefined,
            searchTerm: searchTerm || undefined,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          },
        });
        if (!cancelled) {
          setReportData(res.data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err.response?.data?.message || 'Failed to fetch registry data for reports');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeCompanyId, searchTerm, fromDate, toDate]);

  const {
    filteredExpenses,
    expenseMetrics,
    filteredPurchases,
    purchaseMetrics,
    filteredInvoices,
    salesMetrics,
  } = reportData;

  const { total: expenseTotal, paid: expensePaid, remaining: expenseRemaining } = expenseMetrics;
  const { total: purchaseTotal, paid: purchasePaid, remaining: purchaseRemaining } = purchaseMetrics;
  const { total: salesTotal, tax: salesTax, net: salesNet } = salesMetrics;

  // Universal Invoice PDF/Word downloader
  const downloadInvoice = async (id, invoiceNumber, format) => {
    try {
      setDownloadingId(id);
      setDownloadType(format);
      const res = await API.get(`/invoices/${id}/download?format=${format}`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      const filename = `${invoiceNumber || 'invoice'}.${format === 'pdf' ? 'pdf' : 'docx'}`;
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
    } catch (err) {
      console.error('Download failed', err);
      showAlert('Failed to generate or download the requested document format.');
    } finally {
      setDownloadingId(null);
      setDownloadType(null);
    }
  };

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

  // View Uploaded Receipt/Invoice Files
  const handleViewDocument = (url, name) => {
    setDocUrl(url);
    setDocName(name);
    setShowDocViewer(true);
  };

  // CSV Report Generator per tab
  const downloadCSVReport = () => {
    let headers = [];
    let rows = [];
    let filename = '';

    if (activeTab === 'expenses') {
      headers = ['Date', 'Title', 'Category', 'Amount', 'Currency', 'Payment Method', 'Paid To', 'Payment Status', 'Notes'];
      rows = filteredExpenses.map(exp => [
        new Date(exp.date).toLocaleDateString(),
        exp.title,
        exp.category?.name || 'Uncategorized',
        exp.amount.toFixed(2),
        activeCurrency,
        exp.paymentMethod,
        exp.paidTo,
        exp.paymentStatus,
        exp.notes || ''
      ]);
      filename = `Expenses_Report_${fromDate || 'Start'}_to_${toDate || 'End'}.csv`;
    } else if (activeTab === 'purchases') {
      headers = ['Voucher Date', 'Voucher Number', 'Invoice Number', 'Supplier', 'PO Number', 'Sub Total', 'Discount', 'Grand Total', 'Currency', 'Amount Paid', 'Amount Due', 'Payment Status'];
      rows = filteredPurchases.map(entry => [
        entry.purchaseDate ? new Date(entry.purchaseDate).toLocaleDateString() : 'N/A',
        entry.purchaseVoucherNumber || 'N/A',
        entry.invoiceNumber,
        entry.supplierName || entry.vendor?.name || 'N/A',
        entry.poRef?.poNumber || 'Direct Purchase',
        (entry.subTotal || entry.totalAmount || 0).toFixed(2),
        (entry.totalDiscount || 0).toFixed(2),
        (entry.grandTotal || entry.totalAmount || 0).toFixed(2),
        activeCurrency,
        entry.amountPaid.toFixed(2),
        entry.amountDue.toFixed(2),
        entry.paymentStatus
      ]);
      filename = `Purchases_Report_${fromDate || 'Start'}_to_${toDate || 'End'}.csv`;
    } else if (activeTab === 'sales') {
      headers = ['Invoice Number', 'Date Issued', 'Customer Name', 'Customer Company', 'Net Subtotal', 'GST Tax Amount', 'Total Gross Amount', 'Currency', 'Payment Status'];
      rows = filteredInvoices.map(inv => [
        inv.invoiceNumber,
        new Date(inv.invoiceDate || inv.createdAt).toLocaleDateString(),
        inv.customerName,
        inv.customerCompany || '',
        (inv.baseAmount ?? 0).toFixed(2),
        (inv.taxAmount ?? 0).toFixed(2),
        (inv.totalAmount ?? 0).toFixed(2),
        activeCurrency,
        inv.paymentStatus
      ]);
      filename = `Sales_Revenue_Report_${fromDate || 'Start'}_to_${toDate || 'End'}.csv`;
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

  return (
    <div className="flex-1 bg-slate-50 text-slate-800 select-none w-full max-w-full">

      {/* Header with Title and CSV download button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-blue-500/20 shrink-0">
            <Layers size={20} />
          </div>
          <div>
            <h2 className="text-base sm:text-xl font-black text-slate-900 tracking-tight flex items-center gap-1.5 flex-wrap">
              Financial Registry Reports
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">Generate, filter, and inspect detailed operation reports</p>
          </div>
        </div>

        <button
          onClick={downloadCSVReport}
          className="inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-4 py-2.5 rounded-xl cursor-pointer shadow-lg shadow-emerald-500/10 hover:-translate-y-0.5 transition-all w-full sm:w-auto"
        >
          <FileSpreadsheet size={14} />
          Download CSV Report
        </button>
      </div>

      {/* ── FILTER TOOLBAR ───────────────────────────────────────── */}
      <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm mb-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 flex-1">
            {/* Search Bar */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Search Report</span>
              <div className="relative">
                <span className="absolute left-3.5 top-3 text-slate-400">
                  <Search size={15} />
                </span>
                <input
                  type="text"
                  placeholder="Search by keywords..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-all placeholder:text-slate-400 h-10"
                />
              </div>
            </div>

            {/* From Date */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                <Calendar size={11} className="text-blue-500" /> From Date
              </span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-850 focus:outline-none focus:border-blue-500 cursor-pointer h-10"
              />
            </div>

            {/* To Date */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                <Calendar size={11} className="text-blue-500" /> To Date
              </span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-slate-850 focus:outline-none focus:border-blue-500 cursor-pointer h-10"
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── TABS NAVIGATION ──────────────────────────────────────── */}
      <div className="flex flex-wrap bg-slate-100 p-1.5 rounded-2xl border border-slate-200 gap-1.5 mb-8 w-fit">
        <button
          onClick={() => { setActiveTab('expenses'); setSearchTerm(''); }}
          className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer uppercase tracking-wider ${activeTab === 'expenses'
            ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
            : 'text-slate-500 hover:text-slate-800 hover:bg-white'
            }`}
        >
          <DollarSign size={14} /> Expenses ({filteredExpenses.length})
        </button>
        <button
          onClick={() => { setActiveTab('purchases'); setSearchTerm(''); }}
          className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer uppercase tracking-wider ${activeTab === 'purchases'
            ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
            : 'text-slate-500 hover:text-slate-800 hover:bg-white'
            }`}
        >
          <Landmark size={14} /> Purchases ({filteredPurchases.length})
        </button>
        <button
          onClick={() => { setActiveTab('sales'); setSearchTerm(''); }}
          className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer uppercase tracking-wider ${activeTab === 'sales'
            ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
            : 'text-slate-500 hover:text-slate-800 hover:bg-white'
            }`}
        >
          <TrendingUp size={14} /> Sales Report ({filteredInvoices.length})
        </button>
      </div>

      {error && (
        <div className="mb-6 p-4 bg-red-500/10 border border-red-500/20 text-red-650 rounded-2xl text-xs font-bold flex items-center gap-2 animate-fade-in">
          <AlertTriangle size={16} />
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center py-28 text-slate-500">
          <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4"></div>
          <p className="text-sm font-semibold tracking-wide">Assembling registry logs & data aggregates...</p>
        </div>
      ) : (
        <div className="space-y-6 animate-fade-in">

          {/* ================= TAB 1: EXPENSE REPORT ================= */}
          {activeTab === 'expenses' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1"> Expenses</span>
                  <h3 className="text-2xl font-black text-slate-900">{currencySymbol}{expenseTotal.toLocaleString()}</h3>
                  <p className="text-[10px] text-slate-500 mt-1">Sum of all filtered records</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm border-emerald-500/20 hover:border-emerald-500/40 transition-all">
                  <span className="text-[10px] font-bold text-slate-550 uppercase tracking-wider block mb-1">Paid</span>
                  <h3 className="text-2xl font-black text-emerald-600">{currencySymbol}{expensePaid.toLocaleString()}</h3>
                  <p className="text-[10px] text-emerald-500 mt-1">Settled operational payments</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm border-amber-500/20 hover:border-amber-500/40 transition-all">
                  <span className="text-[10px] font-bold text-slate-550 uppercase tracking-wider block mb-1">Dues</span>
                  <h3 className="text-2xl font-black text-amber-600">{currencySymbol}{expenseRemaining.toLocaleString()}</h3>
                  <p className="text-[10px] text-amber-550 mt-1">Outstanding bills to settle</p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                <div className="table-responsive-container">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                        <th className="px-6 py-4">Expense Details</th>
                        <th className="px-6 py-4">Category</th>
                        <th className="px-6 py-4">Financials</th>
                        <th className="px-6 py-4">Status</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredExpenses.length === 0 ? (
                        <tr>
                          <td colSpan="5" className="text-center py-16 text-slate-500 font-medium">
                            No expenses logged for this filtered timeframe.
                          </td>
                        </tr>
                      ) : (
                        filteredExpenses.map((exp) => (
                          <tr key={exp._id} className="hover:bg-slate-50/50 transition-all duration-200">
                            <td className="px-6 py-4">
                              <p className="font-bold text-slate-800">{exp.title}</p>
                              <p className="text-[10px] text-slate-500 flex items-center gap-1 mt-1">
                                <Calendar size={12} className="text-slate-400" /> Issued: {new Date(exp.date).toLocaleDateString()}
                              </p>
                            </td>
                            <td className="px-6 py-4">
                              <span className="inline-flex items-center gap-1 text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-lg border border-slate-200 font-semibold">
                                <Tag size={10} className="text-slate-400" />
                                {exp.category?.name || 'Uncategorized'}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <p className="font-extrabold text-slate-900">{currencySymbol}{exp.amount.toLocaleString()}</p>
                              <p className="text-[10px] text-slate-500 mt-0.5">Paid via {exp.paymentMethod} to {exp.paidTo}</p>
                            </td>
                            <td className="px-6 py-4">
                              <span className={`inline-flex items-center gap-1.5 text-[9px] font-black px-2.5 py-1 rounded-full border ${exp.paymentStatus === 'Paid'
                                ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-600 border-amber-500/20'
                                }`}>
                                {exp.paymentStatus === 'Paid' ? <CheckCircle size={10} /> : <Clock size={10} />}
                                {exp.paymentStatus}
                              </span>
                              {exp.paymentStatus !== 'Paid' && (
                                <p className="text-[10px] text-red-500 mt-1 font-semibold">
                                  Due: {currencySymbol}{exp.amount.toLocaleString()}
                                </p>
                              )}
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  onClick={() => {
                                    setSelectedExpense(exp);
                                    setShowExpenseVoucherModal(true);
                                  }}
                                  className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
                                >
                                  <Eye size={13} className="text-slate-500" />
                                  View Voucher
                                </button>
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
                                  PDF
                                </button>
                                {exp.receiptUrl ? (
                                  <button
                                    onClick={() => handleViewDocument(exp.receiptUrl, exp.title)}
                                    className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:text-blue-500 font-bold hover:underline cursor-pointer bg-blue-50 border border-blue-100 px-2.5 py-1.5 rounded-xl"
                                  >
                                    <FileText size={12} /> File
                                  </button>
                                ) : (
                                  <span className="text-xs text-slate-400">No Attachment</span>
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
            </>
          )}

          {/* ================= TAB 2: PURCHASES REPORT ================= */}
          {activeTab === 'purchases' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Total Purchases Billed</span>
                  <h3 className="text-2xl font-black text-slate-900">{currencySymbol}{purchaseTotal.toLocaleString()}</h3>
                  <p className="text-[10px] text-slate-500 mt-1">Sum of filtered purchase entries</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm border-emerald-500/20 hover:border-emerald-500/40 transition-all">
                  <span className="text-[10px] font-bold text-slate-550 uppercase tracking-wider block mb-1">Total Payouts Settled</span>
                  <h3 className="text-2xl font-black text-emerald-600">{currencySymbol}{purchasePaid.toLocaleString()}</h3>
                  <p className="text-[10px] text-emerald-500 mt-1">Amount paid out to suppliers</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm border-red-500/20 hover:border-red-500/40 transition-all">
                  <span className="text-[10px] font-bold text-slate-550 uppercase tracking-wider block mb-1">Remaining Outstanding Payables</span>
                  <h3 className="text-2xl font-black text-red-600">{currencySymbol}{purchaseRemaining.toLocaleString()}</h3>
                  <p className="text-[10px] text-red-500 mt-1">Dues pending to vendors</p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                        <th className="px-6 py-4">Voucher details</th>
                        <th className="px-6 py-4">Supplier / PO Reference</th>
                        <th className="px-6 py-4">Total Amount</th>
                        <th className="px-6 py-4">Paid</th>
                        <th className="px-6 py-4">Outstanding Dues</th>
                        <th className="px-6 py-4">Status</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredPurchases.length === 0 ? (
                        <tr>
                          <td colSpan="7" className="text-center py-16 text-slate-500 font-medium">
                            No purchase entries located for this filtered range.
                          </td>
                        </tr>
                      ) : (
                        filteredPurchases.map((entry) => (
                          <tr key={entry._id} className="hover:bg-slate-50/50 transition-all duration-200">
                            <td className="px-6 py-4">
                              <p className="font-extrabold text-slate-900">{entry.purchaseVoucherNumber || 'Direct Log'}</p>
                              <p className="text-[10px] text-slate-500 flex items-center gap-1 mt-1">
                                <Calendar size={12} className="text-slate-400" /> Date: {entry.purchaseDate ? new Date(entry.purchaseDate).toLocaleDateString('en-GB') : new Date(entry.createdAt).toLocaleDateString()}
                              </p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="font-semibold text-slate-800">{entry.supplierName || entry.vendor?.name || 'N/A'}</p>
                              <p className="text-[10px] text-slate-500 mt-0.5">PO: {entry.poRef?.poNumber || 'Direct Purchase'}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="font-extrabold text-slate-900">{currencySymbol}{(entry.grandTotal || entry.totalAmount || 0).toLocaleString()}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="font-extrabold text-emerald-600">{currencySymbol}{(entry.amountPaid || 0).toLocaleString()}</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className={`font-extrabold ${(entry.amountDue || 0) > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                                {currencySymbol}{(entry.amountDue || 0).toLocaleString()}
                              </p>
                            </td>
                            <td className="px-6 py-4">
                              <span className={`inline-flex items-center gap-1.5 text-[10px] font-black px-2.5 py-1 rounded-full border ${entry.paymentStatus === 'Paid'
                                ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                                : entry.paymentStatus === 'Partial'
                                  ? 'bg-amber-500/10 text-amber-600 border-amber-500/20'
                                  : 'bg-red-500/10 text-red-600 border-red-500/20'
                                }`}>
                                {entry.paymentStatus === 'Paid' ? <CheckCircle size={11} /> : <Clock size={11} />}
                                {entry.paymentStatus || 'Unpaid'}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  onClick={() => {
                                    setSelectedPurchaseEntry(entry);
                                    setShowPurchasePreviewModal(true);
                                  }}
                                  className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
                                >
                                  <Eye size={13} className="text-slate-500" />
                                  View specifications
                                </button>
                                <button
                                  disabled={downloadingPvId === entry._id}
                                  onClick={() => downloadVoucherPDF(entry._id, entry.purchaseVoucherNumber)}
                                  className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-500 font-bold disabled:opacity-50 cursor-pointer bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-sm transition-all hover:bg-slate-50"
                                >
                                  {downloadingPvId === entry._id ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    <Download size={12} />
                                  )}
                                  PDF
                                </button>
                                {entry.invoiceUrl ? (
                                  <button
                                    onClick={() => handleViewDocument(entry.invoiceUrl, `Invoice ${entry.invoiceNumber}`)}
                                    className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:text-blue-500 font-bold hover:underline cursor-pointer bg-blue-50 border border-blue-100 px-2.5 py-1.5 rounded-xl"
                                  >
                                    <FileText size={12} /> File
                                  </button>
                                ) : (
                                  <span className="text-xs text-slate-400">No File</span>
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
            </>
          )}

          {/* ================= TAB 3: SALES REVENUE REPORT ================= */}
          {activeTab === 'sales' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Total Sales (Gross Billed)</span>
                  <h3 className="text-2xl font-black text-slate-900">{currencySymbol}{salesTotal.toLocaleString()}</h3>
                  <p className="text-[10px] text-slate-500 mt-1">Sum of all generated sale invoices</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm border-blue-500/20 hover:border-blue-500/40 transition-all">
                  <span className="text-[10px] font-bold text-slate-550 uppercase tracking-wider block mb-1">Net Base Revenue</span>
                  <h3 className="text-2xl font-black text-blue-600">{currencySymbol}{salesNet.toLocaleString()}</h3>
                  <p className="text-[10px] text-blue-500 mt-1">Revenue excluding tax values</p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm border-emerald-500/20 hover:border-emerald-500/40 transition-all">
                  <span className="text-[10px] font-bold text-slate-550 uppercase tracking-wider block mb-1">Tax Amount (GST 18% collected)</span>
                  <h3 className="text-2xl font-black text-emerald-600">{currencySymbol}{salesTax.toLocaleString()}</h3>
                  <p className="text-[10px] text-emerald-500 mt-1">Allocated tax liabilities</p>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                        <th className="px-6 py-4">Invoice details</th>
                        <th className="px-6 py-4">Client Contact</th>
                        <th className="px-6 py-4">Tax (GST)</th>
                        <th className="px-6 py-4">Total Amount (Gross)</th>
                        <th className="px-6 py-4 text-right">Download Formats</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredInvoices.length === 0 ? (
                        <tr>
                          <td colSpan="5" className="text-center py-16 text-slate-500 font-medium">
                            No sales invoices found matching your range.
                          </td>
                        </tr>
                      ) : (
                        filteredInvoices.map((inv) => (
                          <tr key={inv._id} className="hover:bg-slate-50/50 transition-all duration-200">
                            <td className="px-6 py-4">
                              <p className="font-bold text-slate-805 tracking-tight">{inv.invoiceNumber}</p>
                              <p className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                                <Calendar size={12} className="text-slate-400" /> Issued: {new Date(inv.invoiceDate || inv.createdAt).toLocaleDateString()}
                              </p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="font-semibold text-slate-800">{inv.customerName}</p>
                              <p className="text-[10px] text-slate-500 mt-0.5">
                                {inv.customerEmail} {inv.customerCompany && `• ${inv.customerCompany}`}
                              </p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="font-semibold text-slate-800">{currencySymbol}{inv.taxAmount.toLocaleString()}</p>
                              <p className="text-[10px] text-slate-500 mt-0.5">GST 18% included</p>
                            </td>
                            <td className="px-6 py-4">
                              <p className="font-black text-slate-900 tracking-wide">
                                {currencySymbol}{inv.totalAmount.toLocaleString()}
                              </p>
                              <p className="text-[10px] text-slate-500 mt-0.5">
                                Net: {currencySymbol}{(inv.baseAmount ?? 0).toLocaleString()}
                              </p>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  onClick={() => {
                                    setSelectedInvoice(inv);
                                    setSelectedCompanyId(inv.companyId?._id || inv.companyId || companyProfiles[0]?._id || '');
                                    setShowInvoicePreviewModal(true);
                                  }}
                                  className="inline-flex items-center gap-1 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer"
                                >
                                  <Eye size={13} className="text-slate-500" />
                                  View
                                </button>
                                <button
                                  disabled={downloadingId === inv._id}
                                  onClick={() => downloadInvoice(inv._id, inv.invoiceNumber, 'docx')}
                                  className="inline-flex items-center gap-1 bg-blue-50 hover:bg-blue-100/80 border border-blue-100 text-blue-600 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                                >
                                  {downloadingId === inv._id && downloadType === 'docx' ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    <FileText size={12} />
                                  )}
                                  Word (.docx)
                                </button>
                                <button
                                  disabled={downloadingId === inv._id}
                                  onClick={() => downloadInvoice(inv._id, inv.invoiceNumber, 'pdf')}
                                  className="inline-flex items-center gap-1 bg-red-50 hover:bg-red-100/80 border border-red-100 text-red-600 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                                >
                                  {downloadingId === inv._id && downloadType === 'pdf' ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    <FileText size={12} />
                                  )}
                                  PDF (.pdf)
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
          )}

        </div>
      )}

      {/* ================= MODAL: IN-BROWSER TAX INVOICE LIVE VIEWER ================= */}
      <DocumentPreviewModal
        isOpen={Boolean(showInvoicePreviewModal && selectedInvoice)}
        onClose={() => {
          setShowInvoicePreviewModal(false);
          setSelectedInvoice(null);
        }}
        title="Tax Invoice Preview"
        icon={<FileText size={20} className="text-blue-500" />}
        previewEndpoint={
          selectedInvoice
            ? `/invoices/${selectedInvoice._id}/preview?companyId=${selectedInvoice.companyId?._id || selectedInvoice.companyId || selectedCompanyId || ''}`
            : ''
        }
        downloadEndpoint={
          selectedInvoice
            ? `/invoices/${selectedInvoice._id}/download?format=pdf&companyId=${selectedInvoice.companyId?._id || selectedInvoice.companyId || selectedCompanyId || ''}`
            : ''
        }
        downloadFilename={`${selectedInvoice?.invoiceNumber || 'invoice'}.pdf`}
        docxEndpoint={
          selectedInvoice
            ? `/invoices/${selectedInvoice._id}/download?format=docx&companyId=${selectedInvoice.companyId?._id || selectedInvoice.companyId || selectedCompanyId || ''}`
            : ''
        }
        docxFilename={`${selectedInvoice?.invoiceNumber || 'invoice'}.docx`}
        closeLabel="Close Preview"
      />

      <DocumentPreviewModal
        isOpen={Boolean(showExpenseVoucherModal && selectedExpense)}
        onClose={() => {
          setShowExpenseVoucherModal(false);
          setSelectedExpense(null);
        }}
        title="Expense Voucher Preview"
        icon={<FileText size={20} className="text-blue-500" />}
        previewEndpoint={selectedExpense ? `/expenses/${selectedExpense._id}/preview` : ''}
        downloadEndpoint={selectedExpense ? `/expenses/${selectedExpense._id}/download` : ''}
        downloadFilename={
          selectedExpense
            ? `Expense_Voucher_${selectedExpense.voucherNo || `EXP-${selectedExpense._id.slice(-6).toUpperCase()}`}.pdf`
            : 'expense-voucher.pdf'
        }
        closeLabel="Close"
      />

      <DocumentPreviewModal
        isOpen={Boolean(showPurchasePreviewModal && selectedPurchaseEntry)}
        onClose={() => {
          setShowPurchasePreviewModal(false);
          setSelectedPurchaseEntry(null);
        }}
        title="Purchase Entry Detail"
        icon={<Landmark size={20} className="text-blue-500" />}
        previewEndpoint={selectedPurchaseEntry ? `/purchase-entries/${selectedPurchaseEntry._id}/preview` : ''}
        downloadEndpoint={selectedPurchaseEntry ? `/purchase-entries/${selectedPurchaseEntry._id}/download` : ''}
        downloadFilename={
          selectedPurchaseEntry
            ? `Purchase_Voucher_${selectedPurchaseEntry.purchaseVoucherNumber || 'purchase-voucher'}.pdf`
            : 'purchase-voucher.pdf'
        }
        closeLabel="Close"
      />

      {/* ================= DOCUMENT VIEWER MODAL ================= */}
      {showDocViewer && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-6 animate-fade-in animate-duration-200">
          <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-3xl p-6 h-[85vh] flex flex-col shadow-2xl relative">
            <div className="flex items-center justify-between mb-4 pb-3">
              <div>
                <h3 className="text-lg font-black text-slate-850 flex items-center gap-2">
                  <FileText className="text-blue-600" size={18} /> Supporting Attachment Preview
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{docName}</p>
              </div>
              <div className="flex items-center gap-3">
                <a
                  href={resolveAssetUrl(docUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  download="attachment"
                  className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold border border-slate-200 flex items-center gap-1.5 transition-all shadow-sm"
                >
                  Open in New Tab
                </a>
                <button
                  onClick={() => setShowDocViewer(false)}
                  className="text-slate-600 hover:text-slate-850 transition-all font-bold text-xs bg-white border border-slate-200 shadow-sm px-4 py-2 rounded-xl cursor-pointer"
                >
                  ✕ Close
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-100 rounded-2xl overflow-hidden border border-slate-200 flex items-center justify-center relative">
              {docUrl.toLowerCase().startsWith('data:application/pdf') || docUrl.toLowerCase().endsWith('.pdf') ? (
                <iframe
                  src={resolveAssetUrl(docUrl)}
                  className="w-full h-full border-0"
                  title="Supporting Document Preview"
                />
              ) : (
                <img
                  src={resolveAssetUrl(docUrl)}
                  alt="Supporting Document Preview"
                  className="max-w-full max-h-full object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default Reports;
