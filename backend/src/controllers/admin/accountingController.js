import mongoose from 'mongoose';
import SupplierLedger from '../../models/SupplierLedger.js';
import Vendor from '../../models/Vendor.js';
import FinancialAccount from '../../models/FinancialAccount.js';
import SaleInvoice from '../../models/SaleInvoice.js';
import Expense from '../../models/Expense.js';
import PurchaseEntry from '../../models/PurchaseEntry.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';
import {
  computeDashboardData,
  computeAnalyticsData,
  computeReportsData,
  computeQuotationTotals,
} from '../../utils/calculations.js';

const canAccessCompany = (user, companyId) => {
  if (!user || !companyId) return false;
  if (user.role === ROLES.SUPER_ADMIN) return true;
  return (user.allowedCompanies || []).some(
    (id) => String(id._id || id) === String(companyId)
  );
};

// @desc    Get ledger statement for a specific vendor
// @route   GET /api/accounting/vendors/:id/ledger
// @access  Private
export const getSupplierLedger = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid vendor ID' });
    }
    const vendor = await Vendor.findById(req.params.id).select('_id companyId');
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }
    if (!canAccessCompany(req.user, vendor.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }
    if (req.query.companyId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.companyId)) {
        return res.status(400).json({ message: 'Invalid company ID' });
      }
      if (!canAccessCompany(req.user, req.query.companyId)) {
        return res.status(403).json({ message: 'Access denied for this company.' });
      }
      if (String(vendor.companyId) !== String(req.query.companyId)) {
        return res.status(403).json({ message: 'Vendor does not belong to the selected company.' });
      }
    }

    const ledger = await SupplierLedger.find({ vendor: vendor._id })
      .populate('purchaseEntry', 'purchaseVoucherNumber invoiceNumber totalAmount amountPaid paymentStatus')
      .sort({ date: 1, createdAt: 1 });
      
    res.json(ledger);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const resolveCompanyFilter = (user, companyId) => {
  if (user?.role === ROLES.SUPER_ADMIN) {
    if (companyId) {
      if (!mongoose.Types.ObjectId.isValid(companyId)) {
        const err = new Error('Invalid company ID');
        err.statusCode = 400;
        throw err;
      }
      return { filter: { companyId }, empty: false };
    }
    return { filter: {}, empty: false };
  }

  const allowedCompanyIds = (user?.allowedCompanies || []).map((id) => String(id._id || id));

  if (companyId) {
    if (!mongoose.Types.ObjectId.isValid(companyId)) {
      const err = new Error('Invalid company ID');
      err.statusCode = 400;
      throw err;
    }
    if (!allowedCompanyIds.includes(String(companyId))) {
      const err = new Error('Access denied for this company');
      err.statusCode = 403;
      throw err;
    }
    return { filter: { companyId }, empty: false };
  }

  if (allowedCompanyIds.length === 0) {
    return { filter: { companyId: { $in: [] } }, empty: true };
  }

  return { filter: { companyId: { $in: allowedCompanyIds } }, empty: false };
};

// @desc    Get dynamic Profit & Loss and Account balances
// @route   GET /api/reports/financials
// @access  Private
export const getFinancialsReport = async (req, res) => {
  try {
    const { companyId = '' } = req.query;
    const { filter: companyFilter, empty } = resolveCompanyFilter(req.user, companyId);

    // 1. Profit & Loss Aggregates
    // Sales Revenue (company-scoped from Sales Invoices)
    const salesInvoices = empty ? [] : await SaleInvoice.find(companyFilter);
    const salesRevenue = salesInvoices.reduce((sum, s) => sum + (s.totalAmount || 0), 0);

    // Purchases Expense (NOTE: FinancialAccount schema is currently company-agnostic / global)
    const purchaseAccounts = await FinancialAccount.find({ accountName: 'Purchase Account' });
    const purchasesExpense = purchaseAccounts.reduce((sum, a) => sum + (a.debit || 0), 0);

    // Standard Business Expenses (company-scoped from Expense collection)
    const rawExpenses = empty ? [] : await Expense.find({ ...companyFilter, paymentStatus: 'Paid' });
    const businessExpenses = rawExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);

    // Procurement specific expenses (NOTE: FinancialAccount schema is currently company-agnostic / global)
    const procurementAccounts = await FinancialAccount.find({
      accountName: { $in: ['Transportation Expense', 'Packing Expense', 'Loading Expense', 'Other Expense'] }
    });
    
    let transportExpense = 0;
    let packingExpense = 0;
    let loadingExpense = 0;
    let miscProcureExpense = 0;

    procurementAccounts.forEach(acc => {
      if (acc.accountName === 'Transportation Expense') transportExpense += acc.debit;
      if (acc.accountName === 'Packing Expense') packingExpense += acc.debit;
      if (acc.accountName === 'Loading Expense') loadingExpense += acc.debit;
      if (acc.accountName === 'Other Expense') miscProcureExpense += acc.debit;
    });

    const totalProcurementExpenses = transportExpense + packingExpense + loadingExpense + miscProcureExpense;
    const totalExpenses = businessExpenses + purchasesExpense + totalProcurementExpenses;
    const netProfit = salesRevenue - totalExpenses;

    // 2. Balance Sheet Liabilities & Cash Flow Aggregates
    // Accounts Payable (NOTE: FinancialAccount schema is currently company-agnostic / global)
    const payables = await FinancialAccount.find({ accountName: 'Accounts Payable' });
    const totalCreditsPayable = payables.reduce((sum, a) => sum + (a.credit || 0), 0);
    const totalDebitsPayable = payables.reduce((sum, a) => sum + (a.debit || 0), 0);
    const outstandingPayables = totalCreditsPayable - totalDebitsPayable;

    // Accounts Receivable (company-scoped from Sales Invoices amountDue)
    const outstandingReceivables = salesInvoices.reduce((sum, s) => sum + (s.amountDue || 0), 0);

    // Cash/Bank ledger aggregate (NOTE: FinancialAccount schema is currently company-agnostic / global)
    const bankJournal = await FinancialAccount.find({ accountName: 'Cash/Bank' });
    const totalBankDebits = bankJournal.reduce((sum, a) => sum + (a.debit || 0), 0);
    const totalBankCredits = bankJournal.reduce((sum, a) => sum + (a.credit || 0), 0);
    const cashCollectedSales = salesInvoices.reduce((sum, s) => sum + (s.amountPaid || 0), 0);
    const cashOutflowPurchases = totalBankCredits;
    const cashOutflowExpenses = rawExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);

    // Net operating cash balance derived from actual recorded inflows and outflows
    const netCashBalance = totalBankDebits + cashCollectedSales - cashOutflowPurchases - cashOutflowExpenses;

    res.json({
      revenue: {
        salesRevenue,
      },
      expenses: {
        purchasesExpense,
        businessExpenses,
        transportExpense,
        packingExpense,
        loadingExpense,
        miscProcureExpense,
        totalProcurementExpenses,
        totalExpenses,
      },
      netProfit,
      ledgerBalances: {
        outstandingPayables,
        outstandingReceivables,
        netCashBalance,
      }
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get computed Dashboard KPIs, charts, and recent activity
// @route   GET /api/accounting/dashboard
// @access  Private
export const getDashboardSummary = async (req, res) => {
  try {
    const { companyId = '', timePeriod = 'All Time' } = req.query;
    const { filter: companyFilter, empty } = resolveCompanyFilter(req.user, companyId);

    if (empty) {
      return res.json(computeDashboardData({ invoices: [], expenses: [], purchaseEntries: [], companyId, timePeriod }));
    }

    const [invoices, expenses, purchaseEntries] = await Promise.all([
      SaleInvoice.find(companyFilter),
      Expense.find(companyFilter).populate('category', 'name'),
      PurchaseEntry.find(companyFilter).populate('vendor', 'name'),
    ]);
    res.json(computeDashboardData({ invoices, expenses, purchaseEntries, companyId, timePeriod }));
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get computed Analytics KPIs, timelines, categories, and ledger feed
// @route   GET /api/accounting/analytics
// @access  Private
export const getAnalyticsSummary = async (req, res) => {
  try {
    const { companyId = '', timePeriod = 'All Time', txFilter = 'All', searchTerm = '' } = req.query;
    const { filter: companyFilter, empty } = resolveCompanyFilter(req.user, companyId);

    if (empty) {
      return res.json(
        computeAnalyticsData({
          invoices: [],
          expenses: [],
          purchaseEntries: [],
          companyId,
          activeCompanyName: '—',
          timePeriod,
          txFilter,
          searchTerm,
        })
      );
    }

    const companySettingQuery = companyId
      ? CompanySetting.findById(companyId).select('companyName')
      : (req.user.role === ROLES.SUPER_ADMIN
          ? CompanySetting.findOne().select('companyName')
          : CompanySetting.findOne({ _id: { $in: req.user.allowedCompanies || [] } }).select('companyName'));

    const [invoices, expenses, purchaseEntries, activeCompany] = await Promise.all([
      SaleInvoice.find(companyFilter).populate('companyId', 'companyName'),
      Expense.find(companyFilter).populate('category', 'name').populate('companyId', 'companyName'),
      PurchaseEntry.find(companyFilter).populate('companyId', 'companyName'),
      companySettingQuery,
    ]);
    res.json(
      computeAnalyticsData({
        invoices,
        expenses,
        purchaseEntries,
        companyId,
        activeCompanyName: activeCompany?.companyName || '—',
        timePeriod,
        txFilter,
        searchTerm,
      })
    );
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get filtered and aggregated Reports data
// @route   GET /api/accounting/reports
// @access  Private
export const getReportsSummary = async (req, res) => {
  try {
    const {
      companyId = '',
      searchTerm = '',
      fromDate = '',
      toDate = '',
    } = req.query;

    let companyFilter = {};

    if (req.user.role === 'super_admin') {
      // Super Admin can view all companies or select one.
      if (companyId) {
        if (!mongoose.Types.ObjectId.isValid(companyId)) {
          return res.status(400).json({ message: 'Invalid company ID' });
        }

        companyFilter = { companyId };
      }
    } else {
      // Admin can only view companies assigned to their account.
      const allowedCompanyIds = (req.user.allowedCompanies || []).map(
        (id) => id.toString()
      );

      if (companyId) {
        if (!mongoose.Types.ObjectId.isValid(companyId)) {
          return res.status(400).json({ message: 'Invalid company ID' });
        }

        if (!allowedCompanyIds.includes(companyId.toString())) {
          return res.status(403).json({
            message: 'Access denied for this company',
          });
        }

        companyFilter = { companyId };
      } else {
        companyFilter = {
          companyId: { $in: allowedCompanyIds },
        };
      }
    }

    const [expenses, purchaseEntries, invoices] = await Promise.all([
      Expense.find(companyFilter)
        .sort({ date: -1, createdAt: -1 })
        .populate('addedBy', 'name email')
        .populate('category', 'name description')
        .populate('companyId'),

      PurchaseEntry.find(companyFilter)
        .populate('vendor', 'name email gstNumber phone address')
        .populate('poRef', 'poNumber')
        .populate('addedBy', 'name email')
        .populate('companyId')
        .sort({ purchaseDate: -1, createdAt: -1 }),

      SaleInvoice.find(companyFilter)
        .sort({ invoiceDate: -1, createdAt: -1 })
        .populate('createdBy', 'name email')
        .populate('companyId'),
    ]);

    res.json(
      computeReportsData({
        expenses,
        purchaseEntries,
        invoices,
        companyId,
        searchTerm,
        fromDate,
        toDate,
      })
    );
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Calculate Quotation totals and GST server-side
// @route   POST /api/accounting/quotations/calculate
// @access  Private
export const calculateQuotation = (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const { items, taxRate, discountAmount = 0, isInterState = false } = body;
    res.json(
      computeQuotationTotals({
        items,
        taxRate,
        discountAmount,
        isInterState,
        validate: true,
      })
    );
  } catch (error) {
    res.status(error.statusCode || 400).json({ message: error.message });
  }
};

// @desc    Get computed Purchase Dues summary for Purchases page KPI
// @route   GET /api/accounting/purchases-summary
// @access  Private
export const getPurchasesSummary = async (req, res) => {
  try {
    const { companyId = '', month = 'All', year = 'All' } = req.query;
    let companyFilter = {};

    if (companyId) {
      if (!mongoose.Types.ObjectId.isValid(companyId)) {
        return res.status(400).json({ message: 'Invalid company ID' });
      }
      if (!canAccessCompany(req.user, companyId)) {
        return res.status(403).json({ message: 'Access denied for this company' });
      }
      companyFilter = { companyId };
    } else if (req.user.role !== ROLES.SUPER_ADMIN) {
      const allowedCompanyIds = (req.user.allowedCompanies || []).map((id) => id._id || id);
      if (allowedCompanyIds.length === 0) {
        return res.json({ totalDues: 0 });
      }
      companyFilter = { companyId: { $in: allowedCompanyIds } };
    }

    const entries = await PurchaseEntry.find(companyFilter);
    const filtered = entries.filter((entry) => {
      const entryDate = new Date(entry.purchaseDate || entry.createdAt);
      if (month !== 'All' && (entryDate.getMonth() + 1) !== parseInt(month, 10)) return false;
      if (year !== 'All' && entryDate.getFullYear() !== parseInt(year, 10)) return false;
      return true;
    });
    const totalDues = filtered.reduce((sum, item) => sum + (item.amountDue || 0), 0);
    res.json({ totalDues });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
