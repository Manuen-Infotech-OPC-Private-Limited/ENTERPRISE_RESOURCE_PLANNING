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
  if (!items || items.length === 0) {
    res.status(400);
    throw new Error('Invoice must contain at least one item');
  }

  const computed = computeSaleInvoiceTotals({
    items,
    discountAmount,
    amountPaid,
  });

  // Generate invoice number dynamically from stored company prefix
  const currentYear = new Date().getFullYear();
  const companyPrefix = await CompanySetting.getRequiredPrefix(companyId);

  const prefix = `${companyPrefix}${currentYear}`;
  const count = await SaleInvoice.countDocuments({
    invoiceNumber: new RegExp(`^${prefix}`),
  });
  
  // Find highest serial number to avoid duplicate generation if previous invoices were deleted
  let nextNum = count + 1;
  const lastInvoice = await SaleInvoice.findOne({
    invoiceNumber: new RegExp(`^${prefix}`),
  }).sort({ invoiceNumber: -1 });

  if (lastInvoice && lastInvoice.invoiceNumber) {
    const match = lastInvoice.invoiceNumber.match(/\d+$/);
    if (match) {
      const lastSerial = parseInt(match[0].slice(-3), 10);
      if (!isNaN(lastSerial) && lastSerial >= nextNum) {
        nextNum = lastSerial + 1;
      }
    }
  }

  const sequentialNum = String(nextNum).padStart(3, '0');
  const invoiceNumber = `${prefix}${sequentialNum}`;


  const invoice = new SaleInvoice({
    invoiceNumber,
    ...(customer ? { customer } : {}),
    customerName,
    customerCompany,
    customerPhone,
    customerEmail,
    customerAddress,
    customerGst,
    items,
    taxAmount: computed.taxAmount,
    discountAmount: computed.discountAmount,
    totalAmount: computed.totalAmount,
    paymentStatus: computed.paymentStatus,
    amountPaid: computed.amountPaid,
    amountDue: computed.amountDue,
    dueDate,
    createdBy: req.user._id,
    companyId,
  });

  const createdInvoice = await invoice.save();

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
  const { amountPaid: newPayment } = req.body;
  const invoice = await SaleInvoice.findById(req.params.id);
  if (!invoice) {
    res.status(404);
    throw new Error('Invoice not found');
  }
  if (!canAccessCompany(req.user, invoice.companyId)) {
    res.status(403);
    throw new Error('Access denied for this company.');
  }

  const additionalPayment = Number(newPayment);
  if (isNaN(additionalPayment) || additionalPayment <= 0) {
    res.status(400);
    throw new Error('Invalid payment amount');
  }

  invoice.amountPaid += additionalPayment;
  if (invoice.amountPaid > invoice.totalAmount) {
    invoice.amountPaid = invoice.totalAmount;
  }
  invoice.amountDue = invoice.totalAmount - invoice.amountPaid;

  if (invoice.amountPaid >= invoice.totalAmount) {
    invoice.paymentStatus = 'Paid';
  } else if (invoice.amountPaid > 0) {
    invoice.paymentStatus = 'Partial';
  }

  const updatedInvoice = await invoice.save();

  res.json(updatedInvoice);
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

  if (items !== undefined) {
    let parsedItems = items;
    if (typeof items === 'string') {
      parsedItems = JSON.parse(items);
    }
    invoice.items = parsedItems;
  }

  // Recalculate totals on backend
  const computed = computeSaleInvoiceTotals({
    items: invoice.items,
    discountAmount: discountAmount !== undefined ? discountAmount : invoice.discountAmount || 0,
    amountPaid: amountPaid !== undefined ? amountPaid : invoice.amountPaid,
    paymentStatus,
  });

  invoice.taxAmount = computed.taxAmount;
  invoice.discountAmount = computed.discountAmount;
  invoice.totalAmount = computed.totalAmount;
  invoice.amountPaid = computed.amountPaid;
  invoice.amountDue = computed.amountDue;
  invoice.paymentStatus = computed.paymentStatus;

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
    const subtotal = summaryItems[idx]?.subtotal ?? qty * price - discount;
    const tot = item.total ?? summaryItems[idx]?.total ?? qty * price;
    return {
      description: item.description || item.name || 'Item',
      hsnCode: item.hsnCode,
      quantity: qty,
      unitPrice: price,
      discount,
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

  const invoiceData = await loadNormalizedInvoice(id, req.user, companyId);
  const buffer = await generateInvoiceBuffer(invoiceData, format);
  const filename = `${invoiceData.invoiceNumber || 'invoice'}.${format === 'docx' ? 'docx' : 'pdf'}`;
  const mime =
    format === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'application/pdf';
  const disposition = inline === 'true' || inline === '1' ? 'inline' : 'attachment';
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
  res.send(buffer);
});
