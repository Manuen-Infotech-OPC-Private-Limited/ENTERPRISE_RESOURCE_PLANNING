import PurchaseOrder from '../../models/PurchaseOrder.js';
import PurchaseEntry from '../../models/PurchaseEntry.js';
import Vendor from '../../models/Vendor.js';
import CompanySetting from '../../models/CompanySetting.js';
import { generatePurchaseOrderBuffer, generatePurchaseOrderHtml } from '../../utils/generateInvoice.js';
import { computePurchaseOrderTotals, priceToWords } from '../../utils/calculations.js';
import asyncHandler from 'express-async-handler';

// Helper to generate a unique PO number
const generatePONumber = async (companyId) => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, ''); // YYYYMMDD
  const companyPrefix = await CompanySetting.getRequiredPrefix(companyId);

  const prefix = `${companyPrefix}-PO${dateStr}`;
  const count = await PurchaseOrder.countDocuments({
    poNumber: new RegExp(`^${prefix}`),
  });

  // Find highest serial number to avoid duplicate generation if previous POs were deleted
  let nextNum = count + 1;
  const lastPO = await PurchaseOrder.findOne({
    poNumber: new RegExp(`^${prefix}`),
  }).sort({ poNumber: -1 });

  if (lastPO && lastPO.poNumber) {
    const match = lastPO.poNumber.match(/\d+$/);
    if (match) {
      const lastSerial = parseInt(match[0], 10);
      if (!isNaN(lastSerial) && lastSerial >= nextNum) {
        nextNum = lastSerial + 1;
      }
    }
  }

  const sequentialNum = String(nextNum).padStart(3, '0');
  return `${prefix}${sequentialNum}`;
};

// @desc    Create a new Purchase Order & generate PDF
// @route   POST /api/purchase-orders
// @access  Private (Admin Only)
export const createPurchaseOrder = async (req, res) => {
  try {
    const { vendor: vendorId, items, companyId } = req.body;

    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }

    if (!items || items.length === 0) {
      return res.status(400).json({ message: 'No items provided for Purchase Order' });
    }

    // Calculate subtotal, tax amount, and total amount server-side
    const { taxAmount, totalAmount } = computePurchaseOrderTotals({ items });
    const poNumber = await generatePONumber(companyId);

    const po = new PurchaseOrder({
      poNumber,
      vendor: vendorId,
      items,
      taxAmount,
      totalAmount,
      createdBy: req.user._id,
      status: req.body.status || 'Draft',
      ...(companyId ? { companyId } : {}),
    });

    const createdPO = await po.save();
    res.status(201).json(createdPO);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get all Purchase Orders
// @route   GET /api/purchase-orders
// @access  Private
export const getPurchaseOrders = async (req, res) => {
  try {
    const pos = await PurchaseOrder.find({})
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
    res.status(500).json({ message: error.message });
  }
};

// @desc    Get PO by ID
// @route   GET /api/purchase-orders/:id
// @access  Private
export const getPurchaseOrderById = async (req, res) => {
  try {
    const po = await PurchaseOrder.findById(req.params.id)
      .populate('vendor', 'name email address phone gstNumber paymentTerms')
      .populate('createdBy', 'name email')
      .populate('companyId');
      
    if (!po) {
      return res.status(404).json({ message: 'Purchase Order not found' });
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
    const { status } = req.body; // Draft, Sent, Completed, Cancelled

    const po = await PurchaseOrder.findById(req.params.id);
    if (!po) {
      return res.status(404).json({ message: 'Purchase Order not found' });
    }

    po.status = status;
    const updatedPO = await po.save();
    res.json(updatedPO);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

async function loadNormalizedPurchaseOrder(id) {
  const po = await PurchaseOrder.findById(id).populate(
    'vendor',
    'name email address phone gstNumber paymentTerms contactPerson bankName accountHolderName accountNumber ifscCode'
  );
  if (!po) {
    const err = new Error('Purchase Order not found');
    err.statusCode = 404;
    throw err;
  }

  const linkedEntry = await PurchaseEntry.findOne({ poRef: po._id })
    .select('invoiceNumber amountPaid amountDue paymentMode')
    .lean();

  return {
    titleText: 'PURCHASE VOUCHER',
    poNumber: po.poNumber,
    invoiceNumber: po.poNumber,
    date: po.createdAt || new Date(),
    createdAt: po.createdAt || new Date(),
    vendor: po.vendor ? po.vendor.toObject() : {},
    customerName: po.vendor?.name || 'Vendor',
    customerAddress: po.vendor?.address || 'N/A',
    customerPhone: po.vendor?.phone || po.vendor?.contactPerson || 'N/A',
    customerEmail: po.vendor?.email || '',
    customerGst: po.vendor?.gstNumber || 'N/A',
    totalAmount: po.totalAmount || 0,
    taxAmount: po.taxAmount || 0,
    companyId: po.companyId,
    linkedInvoiceNumber: linkedEntry?.invoiceNumber || po.invoiceNumber || '',
    linkedEntry: linkedEntry || null,
    supplierBankName: po.vendor?.bankName,
    supplierAccountHolderName: po.vendor?.accountHolderName || po.vendor?.name,
    supplierAccountNumber: po.vendor?.accountNumber,
    supplierIfscCode: po.vendor?.ifscCode,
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
  const poData = await loadNormalizedPurchaseOrder(req.params.id);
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
  const poData = await loadNormalizedPurchaseOrder(req.params.id);

  const buffer = await generatePurchaseOrderBuffer(poData, format);
  const filename = `${poData.poNumber || 'purchase-order'}.${format === 'docx' ? 'docx' : 'pdf'}`;
  const mime =
    format === 'docx'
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
  const { vendor: vendorId, items, companyId, status } = req.body;

  const po = await PurchaseOrder.findById(req.params.id);
  if (!po) {
    res.status(404);
    throw new Error('Purchase Order not found');
  }

  if (vendorId !== undefined) {
    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      res.status(404);
      throw new Error('Vendor not found');
    }
    po.vendor = vendorId;
  }

  if (companyId !== undefined) {
    po.companyId = companyId;
  }

  if (status !== undefined) {
    po.status = status;
  }

  if (items !== undefined) {
    po.items = items;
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
  const po = await PurchaseOrder.findById(req.params.id);
  if (!po) {
    res.status(404);
    throw new Error('Purchase Order not found');
  }
  await po.deleteOne();
  res.json({ message: 'Purchase Order removed successfully' });
});
