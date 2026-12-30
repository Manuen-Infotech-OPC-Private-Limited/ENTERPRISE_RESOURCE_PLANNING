import mongoose from 'mongoose';
import PurchaseOrder from '../../models/PurchaseOrder.js';
import PurchaseEntry from '../../models/PurchaseEntry.js';
import Vendor from '../../models/Vendor.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';
import { generatePurchaseOrderBuffer, generatePurchaseOrderHtml } from '../../utils/generateInvoice.js';
import { computePurchaseOrderTotals, priceToWords } from '../../utils/calculations.js';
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

const VALID_PO_STATUSES = ['Draft', 'Sent', 'Completed', 'Cancelled'];
const ALLOWED_PO_TRANSITIONS = {
  Draft: ['Sent', 'Cancelled'],
  Sent: ['Completed', 'Cancelled'],
  Completed: [],
  Cancelled: [],
};

const validateAndNormalizePOItems = (items) => {
  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('No items provided for Purchase Order');
    err.statusCode = 400;
    throw err;
  }

  return items.map((item, idx) => {
    const rowLabel = `Item #${idx + 1}`;
    const name = typeof item?.name === 'string' ? item.name.trim() : '';
    if (!name) {
      const err = new Error(`${rowLabel}: Item name is required.`);
      err.statusCode = 400;
      throw err;
    }

    const quantity = Number(item.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      const err = new Error(`${rowLabel}: Quantity must be greater than zero.`);
      err.statusCode = 400;
      throw err;
    }

    const price = Number(item.price);
    if (!Number.isFinite(price) || price < 0) {
      const err = new Error(`${rowLabel}: Price cannot be negative.`);
      err.statusCode = 400;
      throw err;
    }

    const rawTax = item.taxRate;
    const taxRate = rawTax === undefined || rawTax === null || rawTax === '' ? 18 : Number(rawTax);
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      const err = new Error(`${rowLabel}: Tax rate must be between 0 and 100.`);
      err.statusCode = 400;
      throw err;
    }

    return { name, quantity, price, taxRate };
  });
};

const copyAddressBlock = (addr) => {
  if (!addr || typeof addr !== 'object') return undefined;
  const plain = typeof addr.toObject === 'function' ? addr.toObject() : addr;
  return {
    attention: plain.attention || '',
    addressLine1: plain.addressLine1 || '',
    addressLine2: plain.addressLine2 || '',
    city: plain.city || '',
    state: plain.state || '',
    country: plain.country || '',
    pincode: plain.pincode || '',
    phone: plain.phone || '',
  };
};

const formatAddressBlock = (addr) => {
  if (!addr || typeof addr !== 'object') return '';
  const line = [
    addr.addressLine1,
    addr.addressLine2,
    [addr.city, addr.state].filter(Boolean).join(', '),
    [addr.country, addr.pincode].filter(Boolean).join(' - '),
  ]
    .filter(Boolean)
    .join('\n');
  return line.trim();
};

const LEGACY_PAYMENT_METHODS = new Set([
  'cash',
  'bank transfer',
  'upi',
  'card',
  'credit/debit card',
  'cheque',
]);

const sanitizePaymentTermsForPO = (rawTerms) => {
  const clean = typeof rawTerms === 'string' ? rawTerms.trim() : '';
  if (!clean) return '';
  return LEGACY_PAYMENT_METHODS.has(clean.toLowerCase()) ? '' : clean;
};

const buildVendorSnapshot = (vendor) => {
  if (!vendor) return undefined;
  const plain = typeof vendor.toObject === 'function' ? vendor.toObject() : vendor;
  const billingAddress = copyAddressBlock(plain.billingAddress);
  const shippingAddress = plain.shippingSameAsBilling
    ? copyAddressBlock(plain.billingAddress)
    : copyAddressBlock(plain.shippingAddress);
  const fallbackAddr = plain.address || formatAddressBlock(billingAddress);

  return {
    name: plain.name || '',
    contactPerson: plain.contactPerson || '',
    email: plain.email || '',
    phone: plain.phone || '',
    gstNumber: plain.gstNumber || '',
    panNumber: plain.panNumber || plain.panNumner || '',
    address: fallbackAddr || '',
    billingAddress,
    shippingAddress,
    paymentTerms: sanitizePaymentTermsForPO(plain.paymentTerms),
    bankName: plain.bankName || '',
    accountHolderName: plain.accountHolderName || '',
    accountNumber: plain.accountNumber || '',
    ifscCode: plain.ifscCode || '',
  };
};

// Helper to generate a unique PO number
const generatePONumber = async (companyId) => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, ''); // YYYYMMDD
  const companyPrefix = await CompanySetting.getRequiredPrefix(companyId);

  const prefix = `${companyPrefix}-PO${dateStr}`;
  const validPoRegex = new RegExp(`^${escapeRegex(prefix)}(\\d+)$`);

  const existingPOs = await PurchaseOrder.find({
    poNumber: validPoRegex,
  }).select('poNumber');

  let maxSerial = 0;
  for (const po of existingPOs) {
    const match = po.poNumber?.match(validPoRegex);
    if (match) {
      const serialNum = parseInt(match[1], 10);
      if (!Number.isNaN(serialNum) && serialNum > maxSerial) {
        maxSerial = serialNum;
      }
    }
  }

  const nextNum = Math.max(existingPOs.length + 1, maxSerial + 1);
  const sequentialNum = String(nextNum).padStart(3, '0');
  return `${prefix}${sequentialNum}`;
};

// @desc    Create a new Purchase Order & generate PDF
// @route   POST /api/purchase-orders
// @access  Private (Admin Only)
export const createPurchaseOrder = async (req, res) => {
  try {
    const { vendor: vendorId, items, companyId, status } = req.body;

    await validateCompanyAccess(req.user, companyId);

    if (status !== undefined && status !== 'Draft') {
      return res.status(400).json({
        message: 'New Purchase Orders must start with Draft status. Use the status endpoint to update status.',
      });
    }

    if (!vendorId || !mongoose.Types.ObjectId.isValid(vendorId)) {
      return res.status(400).json({ message: 'A valid vendor ID is required.' });
    }

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }
    if (!canAccessCompany(req.user, vendor.companyId)) {
      return res.status(403).json({ message: 'Access denied for this vendor\'s company.' });
    }
    if (String(vendor.companyId) !== String(companyId)) {
      return res.status(400).json({ message: 'Selected vendor does not belong to the selected company.' });
    }
    if (vendor.isActive === false) {
      return res.status(400).json({ message: 'Selected vendor is inactive and cannot be used for new Purchase Orders.' });
    }

    const normalizedItems = validateAndNormalizePOItems(items);

    // Calculate subtotal, tax amount, and total amount server-side
    const { taxAmount, totalAmount } = computePurchaseOrderTotals({ items: normalizedItems });

    const maxRetries = 3;
    let createdPO = null;

    const vendorSnapshot = buildVendorSnapshot(vendor);

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const poNumber = await generatePONumber(companyId);
      const po = new PurchaseOrder({
        poNumber,
        vendor: vendorId,
        vendorSnapshot,
        items: normalizedItems,
        taxAmount,
        totalAmount,
        createdBy: req.user._id,
        status: 'Draft',
        companyId,
      });

      try {
        createdPO = await po.save();
        break;
      } catch (saveError) {
        const isPoDuplicate =
          saveError?.code === 11000 &&
          (!saveError.keyPattern || Boolean(saveError.keyPattern.poNumber));
        if (!isPoDuplicate) {
          throw saveError;
        }
        if (attempt === maxRetries) {
          return res.status(409).json({
            message: 'Unable to generate a unique Purchase Order number. Please try again.',
          });
        }
      }
    }

    res.status(201).json(createdPO);
  } catch (error) {
    res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500)).json({ message: error.message });
  }
};

// @desc    Get all Purchase Orders
// @route   GET /api/purchase-orders
// @access  Private
export const getPurchaseOrders = async (req, res) => {
  try {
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

    const pos = await PurchaseOrder.find(filter)
      .populate('vendor', 'name email gstNumber')
      .populate('createdBy', 'name email')
      .populate('companyId')
      .sort({ createdAt: -1 });
    res.json(
      pos.map((po) => {
        const plain = po.toObject();
        plain.amountInWords = priceToWords(plain.totalAmount || 0);
        return plain;
      })
    );
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get PO by ID
// @route   GET /api/purchase-orders/:id
// @access  Private
export const getPurchaseOrderById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid Purchase Order ID' });
    }
    const po = await PurchaseOrder.findById(req.params.id)
      .populate('vendor', 'name email address phone gstNumber paymentTerms')
      .populate('createdBy', 'name email')
      .populate('companyId');
      
    if (!po) {
      return res.status(404).json({ message: 'Purchase Order not found' });
    }
    if (!canAccessCompany(req.user, po.companyId?._id || po.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }
    res.json(po);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Update Purchase Order Status
// @route   PUT /api/purchase-orders/:id/status
// @access  Private (Admin Only)
export const updatePurchaseOrderStatus = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid Purchase Order ID' });
    }

    const { status } = req.body; // Draft, Sent, Completed, Cancelled

    if (typeof status !== 'string' || !VALID_PO_STATUSES.includes(status)) {
      return res.status(400).json({
        message: `Invalid status. Allowed values: ${VALID_PO_STATUSES.join(', ')}.`,
      });
    }

    const po = await PurchaseOrder.findById(req.params.id);
    if (!po) {
      return res.status(404).json({ message: 'Purchase Order not found' });
    }
    if (!canAccessCompany(req.user, po.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    if (po.status === status) {
      return res.json(po);
    }

    const allowedNext = ALLOWED_PO_TRANSITIONS[po.status] || [];
    if (!allowedNext.includes(status)) {
      return res.status(400).json({
        message: `Cannot change Purchase Order status from "${po.status}" to "${status}".`,
      });
    }

    if (status === 'Cancelled') {
      const hasLinkedEntry = await PurchaseEntry.exists({ poRef: po._id });
      if (hasLinkedEntry) {
        return res.status(400).json({
          message: 'Cannot cancel a Purchase Order linked to existing Purchase Entries.',
        });
      }
    }

    po.status = status;
    const updatedPO = await po.save();
    res.json(updatedPO);
  } catch (error) {
    res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500)).json({ message: error.message });
  }
};

async function loadNormalizedPurchaseOrder(id, user) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid Purchase Order ID');
    err.statusCode = 400;
    throw err;
  }

  const po = await PurchaseOrder.findById(id).populate(
    'vendor',
    'name email address phone gstNumber panNumber panNumner billingAddress shippingAddress shippingSameAsBilling paymentTerms contactPerson bankName accountHolderName accountNumber ifscCode'
  );
  if (!po) {
    const err = new Error('Purchase Order not found');
    err.statusCode = 404;
    throw err;
  }
  if (!canAccessCompany(user, po.companyId)) {
    const err = new Error('Access denied for this company.');
    err.statusCode = 403;
    throw err;
  }

  const linkedEntry = await PurchaseEntry.findOne({ poRef: po._id })
    .select('invoiceNumber amountPaid amountDue paymentMode')
    .lean();

  const rawLiveVendor = po.vendor
    ? (typeof po.vendor.toObject === 'function' ? po.vendor.toObject() : po.vendor)
    : {};
  const rawSnapshot = po.vendorSnapshot
    ? (typeof po.vendorSnapshot.toObject === 'function' ? po.vendorSnapshot.toObject() : po.vendorSnapshot)
    : null;
  const hasSnapshot = Boolean(
    rawSnapshot && (rawSnapshot.name || rawSnapshot.email || rawSnapshot.gstNumber)
  );
  const effectiveVendor = hasSnapshot ? rawSnapshot : rawLiveVendor;
  const billingText = effectiveVendor.address || formatAddressBlock(effectiveVendor.billingAddress) || 'N/A';
  const shippingText = formatAddressBlock(effectiveVendor.shippingAddress);
  const showShipping = shippingText && shippingText !== formatAddressBlock(effectiveVendor.billingAddress) && shippingText !== billingText;

  const effectivePaymentTerms = sanitizePaymentTermsForPO(effectiveVendor.paymentTerms);

  return {
    titleText: 'PURCHASE ORDER',
    poNumber: po.poNumber,
    invoiceNumber: po.poNumber,
    date: po.createdAt || new Date(),
    createdAt: po.createdAt || new Date(),
    vendor: {
      ...effectiveVendor,
      panNumber: effectiveVendor.panNumber || effectiveVendor.panNumner || '',
      address: billingText,
      shippingAddressText: showShipping ? shippingText : '',
      paymentTerms: effectivePaymentTerms,
    },
    customerName: effectiveVendor.name || 'Vendor',
    customerAddress: billingText,
    customerShippingAddress: showShipping ? shippingText : '',
    customerPhone: effectiveVendor.phone || effectiveVendor.contactPerson || 'N/A',
    customerEmail: effectiveVendor.email || '',
    customerContact: effectiveVendor.contactPerson || '',
    customerGst: effectiveVendor.gstNumber || 'N/A',
    customerPan: effectiveVendor.panNumber || effectiveVendor.panNumner || '',
    paymentTerms: effectivePaymentTerms,
    totalAmount: po.totalAmount || 0,
    taxAmount: po.taxAmount || 0,
    companyId: po.companyId,
    linkedInvoiceNumber: linkedEntry?.invoiceNumber || po.invoiceNumber || '',
    linkedEntry: linkedEntry || null,
    supplierBankName: effectiveVendor.bankName || '',
    supplierAccountHolderName: effectiveVendor.accountHolderName || effectiveVendor.name || '',
    supplierAccountNumber: effectiveVendor.accountNumber || '',
    supplierIfscCode: effectiveVendor.ifscCode || '',
    usedVendorSnapshot: hasSnapshot,
    items: (po.items || []).map((item) => ({
      name: item.name || 'Item',
      description: item.name || 'Item',
      quantity: item.quantity || 1,
      unitPrice: item.price || 0,
      price: item.price || 0,
      taxRate: item.taxRate !== undefined ? item.taxRate : 18,
      total: (item.quantity || 1) * (item.price || 0),
    })),
  };
}

// @desc    Get single-source HTML preview for Purchase Order
// @route   GET /api/purchase-orders/:id/preview
// @access  Private
export const previewPurchaseOrder = asyncHandler(async (req, res) => {
  const poData = await loadNormalizedPurchaseOrder(req.params.id, req.user);
  const html = await generatePurchaseOrderHtml(poData);
  res.json({
    html,
    filename: `${poData.poNumber || 'purchase-order'}.pdf`,
  });
});

// @desc    Download a Purchase Order as PDF or DOCX
// @route   GET /api/purchase-orders/:id/download?format=pdf|docx
// @access  Private
export const downloadPurchaseOrder = asyncHandler(async (req, res) => {
  const { format = 'pdf', inline } = req.query;
  const normalizedFormat = String(format).toLowerCase();
  if (!['pdf', 'docx'].includes(normalizedFormat)) {
    res.status(400);
    throw new Error('Unsupported download format. Allowed values: pdf, docx.');
  }

  const poData = await loadNormalizedPurchaseOrder(req.params.id, req.user);

  const buffer = await generatePurchaseOrderBuffer(poData, normalizedFormat);
  const filename = `${poData.poNumber || 'purchase-order'}.${normalizedFormat}`;
  const mime =
    normalizedFormat === 'docx'
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'application/pdf';
  const disposition = inline === 'true' || inline === '1' ? 'inline' : 'attachment';

  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
  res.send(buffer);
});

// @desc    Update a Purchase Order
// @route   PUT /api/purchase-orders/:id
// @access  Private (Admin Only)
export const updatePurchaseOrder = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid Purchase Order ID');
  }

  const { vendor: vendorId, items, companyId, status } = req.body;

  const po = await PurchaseOrder.findById(req.params.id);
  if (!po) {
    res.status(404);
    throw new Error('Purchase Order not found');
  }

  if (!canAccessCompany(req.user, po.companyId)) {
    res.status(403);
    throw new Error('Access denied for this company.');
  }

  if (companyId !== undefined && String(companyId) !== '' && String(companyId) !== String(po.companyId)) {
    res.status(400);
    throw new Error('A Purchase Order cannot be moved to another company.');
  }

  if (status !== undefined && status !== po.status) {
    res.status(400);
    throw new Error('Use the status endpoint to change Purchase Order status.');
  }

  const targetVendorId = vendorId !== undefined ? vendorId : po.vendor;
  if (!targetVendorId || !mongoose.Types.ObjectId.isValid(targetVendorId)) {
    res.status(400);
    throw new Error('A valid vendor ID is required.');
  }

  const vendor = await Vendor.findById(targetVendorId);
  if (!vendor) {
    res.status(404);
    throw new Error('Vendor not found');
  }
  if (!canAccessCompany(req.user, vendor.companyId)) {
    res.status(403);
    throw new Error('Access denied for this vendor\'s company.');
  }
  if (String(vendor.companyId) !== String(po.companyId)) {
    res.status(400);
    throw new Error('Selected vendor does not belong to the purchase order company.');
  }

  const vendorChanged = String(targetVendorId) !== String(po.vendor);
  if (vendorChanged && vendor.isActive === false) {
    res.status(400);
    throw new Error('Selected vendor is inactive and cannot be assigned to a Purchase Order.');
  }
  po.vendor = targetVendorId;

  // Refresh snapshot only when vendor assignment is intentionally changed
  if (vendorChanged) {
    po.vendorSnapshot = buildVendorSnapshot(vendor);
  }

  if (items !== undefined) {
    po.items = validateAndNormalizePOItems(items);
  }

  // Calculate subtotal, tax amount, and total amount server-side
  const { taxAmount, totalAmount } = computePurchaseOrderTotals({ items: po.items });

  po.taxAmount = taxAmount;
  po.totalAmount = totalAmount;

  const updatedPO = await po.save();
  res.json(updatedPO);
});

// @desc    Delete a Purchase Order
// @route   DELETE /api/purchase-orders/:id
// @access  Private (Admin Only)
export const deletePurchaseOrder = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid Purchase Order ID');
  }

  const po = await PurchaseOrder.findById(req.params.id);
  if (!po) {
    res.status(404);
    throw new Error('Purchase Order not found');
  }
  if (!canAccessCompany(req.user, po.companyId)) {
    res.status(403);
    throw new Error('Access denied for this company.');
  }

  const hasLinkedEntry = await PurchaseEntry.exists({ poRef: po._id });
  if (hasLinkedEntry) {
    res.status(400);
    throw new Error('Cannot delete Purchase Order because it is linked to one or more Purchase Entries.');
  }

  await po.deleteOne();
  res.json({ message: 'Purchase Order removed successfully' });
});
