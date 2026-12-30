import mongoose from 'mongoose';
import Invoice from '../../models/Invoice.js';
import SaleInvoice from '../../models/SaleInvoice.js';
import Customer from '../../models/Customer.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';
import { generateInvoiceBuffer, generateInvoiceHtml } from '../../utils/generateInvoice.js';
import { computeSaleInvoiceTotals, enrichSaleInvoice } from '../../utils/calculations.js';
import asyncHandler from 'express-async-handler';

const canAccessCompany = (user, companyId) => {
  if (!user || !companyId) return false;
  if (user.role === ROLES.SUPER_ADMIN) return true;
  return (user.allowedCompanies || []).some(
    (id) => String(id._id || id) === String(companyId)
  );
};

const validateCompanyAccess = async (user, companyId) => {
  if (!companyId || !mongoose.Types.ObjectId.isValid(companyId)) {
    const err = new Error('A valid company ID is required.');
    err.statusCode = 400;
    throw err;
  }
  if (!canAccessCompany(user, companyId)) {
    const err = new Error('Access denied for this company.');
    err.statusCode = 403;
    throw err;
  }
  const companyExists = await CompanySetting.exists({ _id: companyId });
  if (!companyExists) {
    const err = new Error('Company not found.');
    err.statusCode = 404;
    throw err;
  }
};

const escapeRegex = (val) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const round2 = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

const PAYMENT_TYPES = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Credit Card',
  'Debit Card',
  'Cheque',
  'Other',
];

const validatePaymentType = (rawType, { required = false } = {}) => {
  const cleaned = typeof rawType === 'string' ? rawType.trim() : '';
  if (!cleaned) {
    if (required) {
      const err = new Error('Payment type is required.');
      err.statusCode = 400;
      throw err;
    }
    return '';
  }
  if (!PAYMENT_TYPES.includes(cleaned)) {
    const err = new Error(`Invalid payment type. Allowed values: ${PAYMENT_TYPES.join(', ')}.`);
    err.statusCode = 400;
    throw err;
  }
  return cleaned;
};

const generateInvoiceNumber = async (companyId) => {
  const currentYear = new Date().getFullYear();
  const companyPrefix = await CompanySetting.getRequiredPrefix(companyId);
  const prefix = `${companyPrefix}${currentYear}`;
  const validInvoiceRegex = new RegExp(`^${escapeRegex(prefix)}(\\d+)$`);

  const existingInvoices = await SaleInvoice.find({
    companyId,
    invoiceNumber: validInvoiceRegex,
  }).select('invoiceNumber');

  let maxSerial = 0;
  for (const inv of existingInvoices) {
    const match = inv.invoiceNumber?.match(validInvoiceRegex);
    if (match) {
      const serialNum = parseInt(match[1], 10);
      if (!Number.isNaN(serialNum) && serialNum > maxSerial) {
        maxSerial = serialNum;
      }
    }
  }

  const nextNum = Math.max(existingInvoices.length + 1, maxSerial + 1);
  const sequentialNum = String(nextNum).padStart(3, '0');
  return `${prefix}${sequentialNum}`;
};

// =============================================
// SALE INVOICE endpoints (used by Sales page)
// =============================================

// @desc    Create a new Sales Invoice
// @route   POST /api/invoices
// @access  Private (Manager/Admin)
export const createInvoice = asyncHandler(async (req, res) => {
  const {
    customer,
    customerName,
    customerCompany,
    customerPhone,
    customerEmail,
    customerAddress,
    customerGst,
    items,
    discountAmount,
    dueDate,
    amountPaid,
    paymentStatus,
    paymentType,
    companyId,
  } = req.body;

  await validateCompanyAccess(req.user, companyId);

  if (customer) {
    if (!mongoose.Types.ObjectId.isValid(customer)) {
      res.status(400);
      throw new Error('Invalid customer ID');
    }
    const customerDoc = await Customer.findById(customer).select('_id companyId');
    if (!customerDoc) {
      res.status(404);
      throw new Error('Customer not found');
    }
    if (!canAccessCompany(req.user, customerDoc.companyId)) {
      res.status(403);
      throw new Error('Access denied for this customer\'s company.');
    }
    if (String(customerDoc.companyId) !== String(companyId)) {
      res.status(400);
      throw new Error('Selected customer does not belong to the selected company.');
    }
  }

  if (!customerName || !customerEmail) {
    res.status(400);
    throw new Error('Customer name and email are required');
  }
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400);
    throw new Error('Invoice must contain at least one item');
  }

  const computed = computeSaleInvoiceTotals({
    items,
    discountAmount,
    amountPaid,
    paymentStatus,
    validate: true,
  });

  let initialPayments = [];
  if (computed.amountPaid > 0) {
    const resolvedPaymentType = validatePaymentType(paymentType, { required: true });
    initialPayments = [
      {
        amount: computed.amountPaid,
        paymentType: resolvedPaymentType,
        paymentDate: new Date(),
        recordedBy: req.user._id,
        isInitial: true,
      },
    ];
  } else if (paymentType !== undefined && paymentType !== null && String(paymentType).trim() !== '') {
    validatePaymentType(paymentType, { required: false });
  }

  const normalizedItems = computed.items.map((item) => ({
    name: item.name,
    unit: item.unit || '',
    hsnCode: item.hsnCode || '',
    quantity: item.qty,
    price: item.price,
    discount: item.discount,
    taxRate: item.taxRate,
  }));

  const maxRetries = 3;
  let createdInvoice = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const invoiceNumber = await generateInvoiceNumber(companyId);
    const invoice = new SaleInvoice({
      invoiceNumber,
      ...(customer ? { customer } : {}),
      customerName,
      customerCompany,
      customerPhone,
      customerEmail,
      customerAddress,
      customerGst,
      items: normalizedItems,
      taxAmount: computed.taxAmount,
      discountAmount: computed.discountAmount,
      totalAmount: computed.totalAmount,
      paymentStatus: computed.paymentStatus,
      amountPaid: computed.amountPaid,
      amountDue: computed.amountDue,
      payments: initialPayments,
      dueDate,
      createdBy: req.user._id,
      companyId,
    });

    try {
      createdInvoice = await invoice.save();
      break;
    } catch (saveError) {
      const isInvDuplicate =
        saveError?.code === 11000 &&
        (!saveError.keyPattern || Boolean(saveError.keyPattern.invoiceNumber));
      if (!isInvDuplicate) {
        throw saveError;
      }
      if (attempt === maxRetries) {
        res.status(409);
        throw new Error('Unable to generate a unique invoice number. Please try again.');
      }
    }
  }

  res.status(201).json(enrichSaleInvoice(createdInvoice));
});

// @desc    Get all Sales Invoices (scoped by authorized company)
// @route   GET /api/invoices
// @access  Private
export const getInvoices = asyncHandler(async (req, res) => {
  const { companyId } = req.query;
  let filter = {};

  if (companyId) {
    await validateCompanyAccess(req.user, companyId);
    filter = { companyId };
  } else if (req.user.role !== ROLES.SUPER_ADMIN) {
    const allowedCompanyIds = (req.user.allowedCompanies || []).map((id) => id._id || id);
    if (allowedCompanyIds.length === 0) {
      return res.json([]);
    }
    filter = { companyId: { $in: allowedCompanyIds } };
  }

  const invoices = await SaleInvoice.find(filter)
    .sort({ invoiceDate: -1, createdAt: -1 })
    .populate('createdBy', 'name email')
    .populate('companyId')
    .populate('customer', 'name companyName email phone gstNumber');
  
  res.json(invoices.map(enrichSaleInvoice));
});

// @desc    Get Invoice by ID
// @route   GET /api/invoices/:id
// @access  Private
export const getInvoiceById = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid invoice ID');
  }
  const invoice = await SaleInvoice.findById(req.params.id)
    .populate('createdBy', 'name email')
    .populate('companyId')
    .populate('customer', 'name companyName email phone gstNumber');
  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  if (!canAccessCompany(req.user, invoice.companyId?._id || invoice.companyId)) {
    res.status(403);
    throw new Error('Access denied for this company.');
  }
  if (req.query.companyId) {
    await validateCompanyAccess(req.user, req.query.companyId);
    if (String(invoice.companyId?._id || invoice.companyId) !== String(req.query.companyId)) {
      res.status(403);
      throw new Error('Invoice does not belong to the selected company.');
    }
  }
  res.json(enrichSaleInvoice(invoice));
});

// @desc    Log payment against an invoice
// @route   PUT /api/invoices/:id/payment
// @access  Private (Manager/Admin)
export const updateInvoicePayment = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid invoice ID');
  }
  const { amountPaid: newPayment, paymentType } = req.body;
  if (newPayment === undefined || newPayment === null || newPayment === '') {
    res.status(400);
    throw new Error('Payment amount is required.');
  }
  const parsedPayment = typeof newPayment === 'number' ? newPayment : Number(String(newPayment).trim());
  if (!Number.isFinite(parsedPayment) || parsedPayment <= 0) {
    res.status(400);
    throw new Error('Payment amount must be greater than zero.');
  }
  const normalizedPaymentType = validatePaymentType(paymentType, { required: true });
  const additionalPayment = round2(parsedPayment);

  const invoice = await SaleInvoice.findById(req.params.id);
  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  if (!canAccessCompany(req.user, invoice.companyId)) {
    res.status(403);
    throw new Error('Access denied for this company.');
  }

  const currentDue = round2(Math.max(0, Number(invoice.totalAmount || 0) - Number(invoice.amountPaid || 0)));
  if (additionalPayment > currentDue) {
    res.status(400);
    throw new Error(`Payment amount (${additionalPayment.toFixed(2)}) exceeds outstanding due (${currentDue.toFixed(2)}).`);
  }

  const maxAllowedCurrentPaid = round2(Number(invoice.totalAmount || 0) - additionalPayment);

  // Atomic conditional update prevents concurrent/duplicate overpayment race conditions
  // and safely treats missing/null legacy amountPaid values as 0
  const updatedInvoice = await SaleInvoice.findOneAndUpdate(
    {
      _id: invoice._id,
      companyId: invoice.companyId,
      $or: [
        { amountPaid: { $lte: maxAllowedCurrentPaid + 0.0001 } },
        { amountPaid: { $exists: false } },
        { amountPaid: null },
      ],
    },
    [
      {
        $set: {
          amountPaid: { $round: [{ $add: [{ $ifNull: ['$amountPaid', 0] }, additionalPayment] }, 2] },
          payments: {
            $concatArrays: [
              { $ifNull: ['$payments', []] },
              [
                {
                  amount: additionalPayment,
                  paymentType: normalizedPaymentType,
                  paymentDate: new Date(),
                  recordedBy: req.user._id,
                  isInitial: false,
                },
              ],
            ],
          },
        },
      },
      {
        $set: {
          amountDue: {
            $round: [{ $max: [0, { $subtract: ['$totalAmount', '$amountPaid'] }] }, 2],
          },
          paymentStatus: {
            $cond: [
              { $lte: [{ $subtract: ['$totalAmount', '$amountPaid'] }, 0.005] },
              'Paid',
              'Partial',
            ],
          },
        },
      },
    ],
    { new: true, updatePipeline: true }
  );

  if (!updatedInvoice) {
    res.status(409);
    throw new Error('Payment conflicts with a concurrent update or exceeds outstanding balance. Please refresh and try again.');
  }

  res.json(enrichSaleInvoice(updatedInvoice));
});

// @desc    Delete a Sales Invoice
// @route   DELETE /api/invoices/:id
// @access  Private (Admin Only)
export const deleteInvoice = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid invoice ID');
  }
  const invoice = await SaleInvoice.findById(req.params.id);
  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  if (!canAccessCompany(req.user, invoice.companyId)) {
    res.status(403);
    throw new Error('Access denied for this company.');
  }
  await invoice.deleteOne();
  res.json({ message: 'Invoice removed successfully' });
});

// @desc    Update an existing Sales Invoice
// @route   PUT /api/invoices/:id
// @access  Private (Manager/Admin)
export const updateInvoice = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid invoice ID');
  }
  const {
    customer,
    customerName,
    customerCompany,
    customerPhone,
    customerEmail,
    customerAddress,
    customerGst,
    items,
    discountAmount,
    dueDate,
    amountPaid,
    paymentStatus,
    paymentType,
    companyId,
  } = req.body;

  const invoice = await SaleInvoice.findById(req.params.id);
  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  if (!canAccessCompany(req.user, invoice.companyId)) {
    res.status(403);
    throw new Error('Access denied for this company.');
  }
  if (
    companyId !== undefined &&
    String(companyId) !== '' &&
    String(companyId) !== String(invoice.companyId)
  ) {
    res.status(400);
    throw new Error('An invoice cannot be moved to another company.');
  }

  if (customer !== undefined) {
    if (customer) {
      if (!mongoose.Types.ObjectId.isValid(customer)) {
        res.status(400);
        throw new Error('Invalid customer ID');
      }
      const customerDoc = await Customer.findById(customer).select('_id companyId');
      if (!customerDoc) {
        res.status(404);
        throw new Error('Customer not found');
      }
      if (!canAccessCompany(req.user, customerDoc.companyId)) {
        res.status(403);
        throw new Error('Access denied for this customer\'s company.');
      }
      if (String(customerDoc.companyId) !== String(invoice.companyId)) {
        res.status(400);
        throw new Error('Selected customer does not belong to the invoice company.');
      }
      invoice.customer = customer;
    } else {
      invoice.customer = undefined;
    }
  }

  if (customerName !== undefined) invoice.customerName = customerName;
  if (customerCompany !== undefined) invoice.customerCompany = customerCompany;
  if (customerPhone !== undefined) invoice.customerPhone = customerPhone;
  if (customerEmail !== undefined) invoice.customerEmail = customerEmail;
  if (customerAddress !== undefined) invoice.customerAddress = customerAddress;
  if (customerGst !== undefined) invoice.customerGst = customerGst;
  if (dueDate !== undefined) invoice.dueDate = dueDate;

  const existingPayments = Array.isArray(invoice.payments) ? invoice.payments : [];
  const existingAmountPaid = round2(Number(invoice.amountPaid || 0));
  const hasMultipleOrSubsequentPayments =
    existingPayments.length > 1 || existingPayments.some((p) => p && p.isInitial === false);
  const hasSingleInitialPayment =
    existingPayments.length === 1 && existingPayments[0]?.isInitial === true;
  const isLegacyPaidWithoutHistory =
    existingPayments.length === 0 && existingAmountPaid > 0;

  let submittedAmountPaid = amountPaid;
  const hasAmountPaidInBody = amountPaid !== undefined && amountPaid !== null && amountPaid !== '';

  if (hasMultipleOrSubsequentPayments || isLegacyPaidWithoutHistory) {
    if (hasAmountPaidInBody) {
      const parsedPaid =
        typeof amountPaid === 'number' ? amountPaid : Number(String(amountPaid).trim());
      if (!Number.isFinite(parsedPaid) || parsedPaid < 0) {
        res.status(400);
        throw new Error('Amount paid cannot be negative.');
      }
      if (Math.abs(round2(parsedPaid) - existingAmountPaid) > 0.005) {
        res.status(400);
        throw new Error(
          hasMultipleOrSubsequentPayments
            ? 'Cannot overwrite amount paid when multiple or subsequent payments exist. Use Add Payment to record additional payments.'
            : 'Cannot modify amount paid on a legacy invoice without recorded payment history. Use Add Payment to record additional payments.'
        );
      }
    }
    submittedAmountPaid = existingAmountPaid;
  }

  const financialFieldsProvided = items !== undefined || discountAmount !== undefined;
  let parsedItems = invoice.items;
  if (items !== undefined) {
    parsedItems = typeof items === 'string' ? JSON.parse(items) : items;
  }

  if (financialFieldsProvided) {
    // Recalculate totals strictly on backend when items or discount are explicitly edited
    const computed = computeSaleInvoiceTotals({
      items: parsedItems,
      discountAmount: discountAmount !== undefined ? discountAmount : invoice.discountAmount || 0,
      amountPaid: submittedAmountPaid !== undefined ? submittedAmountPaid : invoice.amountPaid,
      paymentStatus,
      validate: true,
    });

    invoice.items = computed.items.map((item) => ({
      name: item.name,
      unit: item.unit || '',
      hsnCode: item.hsnCode || '',
      quantity: item.qty,
      price: item.price,
      discount: item.discount,
      taxRate: item.taxRate,
    }));
    invoice.taxAmount = computed.taxAmount;
    invoice.discountAmount = computed.discountAmount;
    invoice.totalAmount = computed.totalAmount;
    invoice.amountPaid = computed.amountPaid;
    invoice.amountDue = computed.amountDue;
    invoice.paymentStatus = computed.paymentStatus;
  } else if (submittedAmountPaid !== undefined || paymentStatus !== undefined) {
    // Preserve historical totalAmount/taxAmount when only payment fields change
    const totalVal = round2(Number(invoice.totalAmount || 0));
    const paidRaw = submittedAmountPaid !== undefined ? submittedAmountPaid : invoice.amountPaid;
    const paidVal = typeof paidRaw === 'number' ? paidRaw : Number(String(paidRaw).trim());
    if (!Number.isFinite(paidVal) || paidVal < 0) {
      res.status(400);
      throw new Error('Amount paid cannot be negative.');
    }
    const roundedPaid = round2(paidVal);
    if (roundedPaid > totalVal) {
      res.status(400);
      throw new Error(`Amount paid (${roundedPaid.toFixed(2)}) cannot exceed invoice total (${totalVal.toFixed(2)}).`);
    }
    const dueVal = round2(Math.max(0, totalVal - roundedPaid));
    const derivedStatus = dueVal <= 0 ? 'Paid' : roundedPaid > 0 ? 'Partial' : 'Pending';
    if (paymentStatus !== undefined && paymentStatus !== null && paymentStatus !== '') {
      if (!['Paid', 'Pending', 'Partial'].includes(paymentStatus) || paymentStatus !== derivedStatus) {
        res.status(400);
        throw new Error(`Payment status "${paymentStatus}" contradicts payment amounts (expected "${derivedStatus}").`);
      }
    }
    invoice.amountPaid = roundedPaid;
    invoice.amountDue = dueVal;
    invoice.paymentStatus = derivedStatus;
  }

  // Synchronize embedded payment history safely without losing historical entries
  const nextAmountPaid = round2(Number(invoice.amountPaid || 0));
  if (hasMultipleOrSubsequentPayments) {
    // Preserve all existing payment entries intact
  } else if (isLegacyPaidWithoutHistory) {
    // Never fabricate historical payment entries for legacy paid invoices
  } else if (hasSingleInitialPayment) {
    if (nextAmountPaid === 0) {
      invoice.payments = [];
    } else {
      const resolvedPaymentType =
        paymentType !== undefined
          ? validatePaymentType(paymentType, { required: true })
          : existingPayments[0].paymentType;
      invoice.payments = [
        {
          amount: nextAmountPaid,
          paymentType: resolvedPaymentType,
          paymentDate: existingPayments[0].paymentDate || new Date(),
          recordedBy: existingPayments[0].recordedBy || req.user._id,
          isInitial: true,
        },
      ];
    }
  } else if (nextAmountPaid > 0) {
    const resolvedPaymentType = validatePaymentType(paymentType, { required: true });
    invoice.payments = [
      {
        amount: nextAmountPaid,
        paymentType: resolvedPaymentType,
        paymentDate: new Date(),
        recordedBy: req.user._id,
        isInitial: true,
      },
    ];
  } else if (paymentType !== undefined && paymentType !== null && String(paymentType).trim() !== '') {
    validatePaymentType(paymentType, { required: false });
  }

  const updatedInvoice = await invoice.save();

  res.json(enrichSaleInvoice(updatedInvoice));
});


// =============================================
// DOWNLOAD endpoint (Word / PDF)
// =============================================

async function loadNormalizedInvoice(id, user, requestedCompanyId) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid invoice ID');
    err.statusCode = 400;
    throw err;
  }

  let invoice = await SaleInvoice.findById(id);
  let isLegacyInvoice = false;

  if (!invoice && user?.role === ROLES.SUPER_ADMIN) {
    invoice = await Invoice.findById(id);
    if (invoice) isLegacyInvoice = true;
  }

  if (!invoice) {
    const err = new Error('Invoice not found');
    err.statusCode = 404;
    throw err;
  }

  if (!isLegacyInvoice) {
    if (!canAccessCompany(user, invoice.companyId)) {
      const err = new Error('Access denied for this company.');
      err.statusCode = 403;
      throw err;
    }
    if (requestedCompanyId) {
      await validateCompanyAccess(user, requestedCompanyId);
      if (String(invoice.companyId) !== String(requestedCompanyId)) {
        const err = new Error('Invoice does not belong to the requested company.');
        err.statusCode = 403;
        throw err;
      }
    }
  } else if (requestedCompanyId) {
    await validateCompanyAccess(user, requestedCompanyId);
  }

  const enriched = enrichSaleInvoice(invoice);
  // Always use the invoice's own companyId for branding (legacy Invoice fallback only if it has none)
  if (!isLegacyInvoice) {
    enriched.companyId = invoice.companyId;
  } else if (requestedCompanyId) {
    enriched.companyId = requestedCompanyId;
  }

  if (!enriched.client) enriched.client = enriched.customerName || 'N/A';
  enriched.date = enriched.invoiceDate || enriched.date || enriched.createdAt || new Date();
  enriched.customerName = enriched.customerName || enriched.client || 'N/A';
  enriched.customerAddress = enriched.customerAddress || 'N/A';
  enriched.customerPhone = enriched.customerPhone || enriched.phone || 'N/A';
  enriched.customerGst = enriched.customerGst || 'N/A';

  const summaryItems = enriched.summary?.items || [];
  enriched.items = (enriched.items || []).map((item, idx) => {
    const qty = Number(item.quantity ?? 1);
    const price = Number(item.unitPrice ?? item.price ?? 0);
    const discount = Number(item.discount || 0);
    const taxRate = item.taxRate !== undefined && item.taxRate !== null && item.taxRate !== ''
      ? Number(item.taxRate)
      : summaryItems[idx]?.taxRate;
    const subtotal = summaryItems[idx]?.subtotal ?? qty * price - discount;
    const tot = item.total ?? summaryItems[idx]?.total ?? qty * price;
    return {
      description: item.description || item.name || 'Item',
      hsnCode: item.hsnCode,
      unit: typeof item.unit === 'string' ? item.unit.trim() : '',
      quantity: qty,
      unitPrice: price,
      discount,
      taxRate,
      subtotal,
      total: tot,
    };
  });

  return enriched;
}

// @desc    Get single-source HTML preview for Tax Invoice
// @route   GET /api/invoices/:id/preview
// @access  Private
export const previewInvoice = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { companyId } = req.query;
  const invoiceData = await loadNormalizedInvoice(id, req.user, companyId);
  const html = await generateInvoiceHtml(invoiceData);
  res.json({
    html,
    filename: `${invoiceData.invoiceNumber || 'invoice'}.pdf`,
  });
});

// @desc    Download invoice as Word or PDF
// @route   GET /api/invoices/:id/download?format=docx|pdf
// @access  Private (admin/manager)
export const downloadInvoice = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { format = 'pdf', companyId, inline } = req.query;
  const normalizedFormat = String(format).toLowerCase();
  if (!['pdf', 'docx'].includes(normalizedFormat)) {
    res.status(400);
    throw new Error('Unsupported download format. Allowed values: pdf, docx.');
  }

  const invoiceData = await loadNormalizedInvoice(id, req.user, companyId);
  const buffer = await generateInvoiceBuffer(invoiceData, normalizedFormat);
  const filename = `${invoiceData.invoiceNumber || 'invoice'}.${normalizedFormat}`;
  const mime =
    normalizedFormat === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'application/pdf';
  const disposition = inline === 'true' || inline === '1' ? 'inline' : 'attachment';
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
  res.send(buffer);
});
