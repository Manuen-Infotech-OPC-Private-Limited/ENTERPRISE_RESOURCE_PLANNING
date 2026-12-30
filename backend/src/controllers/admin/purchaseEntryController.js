import mongoose from 'mongoose';
import PurchaseEntry from '../../models/PurchaseEntry.js';
import PurchaseOrder from '../../models/PurchaseOrder.js';
import Vendor from '../../models/Vendor.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';
import { postPurchaseEntry, reversePurchaseEntry } from '../../utils/accounting.js';
import { generatePurchaseVoucherBuffer, generatePurchaseVoucherHtml } from '../../utils/generateInvoice.js';
import { computePurchaseEntryTotals, priceToWords } from '../../utils/calculations.js';

const escapeRegex = (val) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

// Helper to generate chronological, sequential purchase voucher numbers (6-digit YYMMDD + 4-digit serial = 10 digits max)
const generateVoucherNumber = async (companyId) => {
  const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, ''); // YYMMDD (6 digits)
  const companyPrefix = await CompanySetting.getRequiredPrefix(companyId);

  const prefix = `${companyPrefix}-PV${dateStr}`;
  const validVoucherRegex = new RegExp(`^${escapeRegex(prefix)}(\\d{4})$`);

  // Inspect only well-formed 10-digit vouchers for this company/date so legacy corrupted entries cannot inflate serials
  const existingEntries = await PurchaseEntry.find({
    purchaseVoucherNumber: validVoucherRegex,
  }).select('purchaseVoucherNumber');

  let maxSerial = 0;
  for (const entry of existingEntries) {
    const match = entry.purchaseVoucherNumber?.match(validVoucherRegex);
    if (match) {
      const serialNum = parseInt(match[1], 10);
      if (!isNaN(serialNum) && serialNum > maxSerial) {
        maxSerial = serialNum;
      }
    }
  }

  const nextNum = Math.max(existingEntries.length + 1, maxSerial + 1);
  if (nextNum > 9999) {
    const err = new Error('Daily purchase voucher limit (9999) reached.');
    err.statusCode = 400;
    throw err;
  }

  const sequentialNum = String(nextNum).padStart(4, '0');
  return `${prefix}${sequentialNum}`;
};

// @desc    Create a new Purchase Entry (Procurement Voucher with full ledgers)
// @route   POST /api/purchase-entries
// @access  Private (Manager/Admin)
export const createPurchaseEntry = async (req, res) => {
  try {
    const {
      poRef,
      vendor,
      invoiceNumber,
      invoiceDate,
      purchaseDate,
      dueDate,
      subTotal,
      totalDiscount,
      transportationCharges,
      packingCharges,
      loadingUnloadingCharges,
      otherCharges,
      additionalChargesTotal,
      grandTotal,
      paymentStatus,
      paymentMode,
      amountPaid,
      amountDue,
      paymentReferenceNumber,
      notes,
      items,
      companyId,
      supplierName,
      supplierGSTIN,
    } = req.body;

    let invoiceUrl = '';
    if (req.file) {
      const base64Data = req.file.buffer.toString('base64');
      invoiceUrl = `data:${req.file.mimetype};base64,${base64Data}`;
    }

    // Parse items if passed as stringified JSON (usually standard for multipart form-data)
    let parsedItems = items;
    if (typeof items === 'string') {
      parsedItems = JSON.parse(items);
    }

    await validateCompanyAccess(req.user, companyId);

    if (!vendor || !mongoose.Types.ObjectId.isValid(vendor)) {
      return res.status(400).json({ message: 'A valid supplier/vendor ID is required.' });
    }

    // Retrieve Supplier Vendor to capture a historical contact snapshot
    const vendorDoc = await Vendor.findById(vendor);
    if (!vendorDoc) {
      return res.status(404).json({ message: 'Supplier/Vendor not found.' });
    }
    if (!canAccessCompany(req.user, vendorDoc.companyId)) {
      return res.status(403).json({ message: 'Access denied for this vendor\'s company.' });
    }
    if (String(vendorDoc.companyId) !== String(companyId)) {
      return res.status(400).json({ message: 'Selected vendor does not belong to the selected company.' });
    }
    if (vendorDoc.isActive === false) {
      return res.status(400).json({ message: 'Selected vendor is inactive and cannot be used for new Purchase Entries.' });
    }

    if (poRef) {
      if (!mongoose.Types.ObjectId.isValid(poRef)) {
        return res.status(400).json({ message: 'Invalid Purchase Order reference ID.' });
      }
      const poDoc = await PurchaseOrder.findById(poRef);
      if (!poDoc) {
        return res.status(404).json({ message: 'Referenced Purchase Order not found.' });
      }
      if (String(poDoc.companyId) !== String(companyId)) {
        return res.status(400).json({ message: 'Selected Purchase Order does not belong to the selected company.' });
      }
      if (String(poDoc.vendor) !== String(vendorDoc._id)) {
        return res.status(400).json({ message: 'Selected Purchase Order does not belong to the selected vendor.' });
      }
      if (poDoc.status === 'Cancelled') {
        return res.status(400).json({ message: 'Cannot link a Purchase Entry to a Cancelled Purchase Order.' });
      }
      if (poDoc.status === 'Completed') {
        return res.status(400).json({ message: 'Cannot link a Purchase Entry to an already Completed Purchase Order.' });
      }
    }

    const purchaseVoucherNumber = await generateVoucherNumber(companyId);
    const computed = computePurchaseEntryTotals({
      items: parsedItems,
      transportationCharges,
      packingCharges,
      loadingUnloadingCharges,
      otherCharges,
      amountPaid,
      paymentStatus,
    });

    const entry = new PurchaseEntry({
      poRef: poRef || null,
      vendor,
      purchaseVoucherNumber,
      purchaseDate: purchaseDate || new Date(),
      invoiceNumber,
      invoiceDate: invoiceDate || new Date(),
      dueDate: dueDate || null,
      // Supplier Snapshot
      supplierName: supplierName || vendorDoc.name,
      supplierGSTIN: supplierGSTIN !== undefined ? supplierGSTIN : (vendorDoc.gstNumber || ''),
      supplierMobileNumber: vendorDoc.phone || '',
      supplierEmail: vendorDoc.email || '',
      supplierAddress: vendorDoc.address || '',
      // Items (Strictly excluding GST and HSN/SAC)
      items: computed.items,
      // Overhead Charges
      transportationCharges: Number(transportationCharges || 0),
      packingCharges: Number(packingCharges || 0),
      loadingUnloadingCharges: Number(loadingUnloadingCharges || 0),
      otherCharges: Number(otherCharges || 0),
      // Summary Breakdown (computed server-side)
      subTotal: computed.subTotal,
      totalDiscount: computed.totalDiscount,
      taxTotal: computed.taxTotal,
      additionalChargesTotal: computed.additionalChargesTotal,
      grandTotal: computed.grandTotal,
      totalAmount: computed.grandTotal, // legacy compatibility
      // Payments info
      paymentStatus: computed.paymentStatus,
      paymentMode: paymentMode || 'Cash',
      amountPaid: computed.amountPaid,
      amountDue: computed.amountDue,
      paymentReferenceNumber: paymentReferenceNumber || '',
      notes: notes || '',
      invoiceUrl,
      addedBy: req.user._id,
      ...(companyId ? { companyId } : {}),
    });

    const createdEntry = await entry.save();

    // Trigger Double-Entry accounting posting
    await postPurchaseEntry(createdEntry);

    // If there is a linked PO, mark it as Completed (unless somehow Cancelled)
    if (poRef) {
      const linkedPo = await PurchaseOrder.findById(poRef).select('status');
      if (linkedPo && linkedPo.status !== 'Cancelled' && linkedPo.status !== 'Completed') {
        await PurchaseOrder.findByIdAndUpdate(poRef, { status: 'Completed' });
      }
    }

    res.status(201).json(createdEntry);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get all Purchase Entries (normalised to support legacy data gracefully)
// @route   GET /api/purchase-entries
// @access  Private
export const getPurchaseEntries = async (req, res) => {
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

    const rawEntries = await PurchaseEntry.find(filter)
      .populate('vendor', 'name email gstNumber phone address')
      .populate('poRef', 'poNumber')
      .populate('addedBy', 'name email')
      .populate('companyId')
      .sort({ purchaseDate: -1, createdAt: -1 });

    // Normalise legacy objects so front-end parses cleanly without crashes
    const entries = rawEntries.map((entry) => {
      const plain = entry.toObject();
      if (!plain.purchaseVoucherNumber) {
        plain.purchaseVoucherNumber = `PV-LEGACY-${plain._id.toString().slice(-6).toUpperCase()}`;
        plain.purchaseDate = plain.createdAt;
        plain.invoiceDate = plain.createdAt;
        plain.dueDate = plain.createdAt;
        plain.supplierName = plain.vendor?.name || 'Legacy Vendor';
        plain.supplierGSTIN = plain.vendor?.gstNumber || '';
        plain.supplierMobileNumber = plain.vendor?.phone || '';
        plain.supplierEmail = plain.vendor?.email || '';
        plain.supplierAddress = plain.vendor?.address || '';
        plain.subTotal = plain.totalAmount || 0;
        plain.totalDiscount = 0;
        plain.taxTotal = 0;
        plain.additionalChargesTotal = 0;
        plain.grandTotal = plain.totalAmount || 0;
        plain.paymentStatus = plain.paymentStatus === 'Pending' ? 'Unpaid' : plain.paymentStatus;
      }
      plain.amountInWords = priceToWords(plain.grandTotal || plain.totalAmount || 0);
      return plain;
    });

    res.json(entries);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Calculate Purchase Entry totals server-side for live form preview
// @route   POST /api/purchase-entries/calculate
// @access  Private
export const calculatePurchaseEntry = (req, res) => {
  try {
    res.json(computePurchaseEntryTotals(req.body || {}));
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// @desc    Update/Edit an existing Purchase Entry (with full accounting reversal & re-posting)
// @route   PUT /api/purchase-entries/:id
// @access  Private (Manager/Admin)
export const updatePurchaseEntry = async (req, res) => {
  try {
    const entry = await PurchaseEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ message: 'Purchase Entry not found.' });
    }
    if (!canAccessCompany(req.user, entry.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    const oldPoRef = entry.poRef;

    const {
      poRef,
      vendor,
      invoiceNumber,
      invoiceDate,
      purchaseDate,
      dueDate,
      subTotal,
      totalDiscount,
      transportationCharges,
      packingCharges,
      loadingUnloadingCharges,
      otherCharges,
      additionalChargesTotal,
      grandTotal,
      paymentStatus,
      paymentMode,
      amountPaid,
      amountDue,
      paymentReferenceNumber,
      notes,
      items,
      companyId,
      supplierName,
      supplierGSTIN,
    } = req.body;

    const targetCompanyId = companyId || entry.companyId;
    if (companyId && String(companyId) !== String(entry.companyId)) {
      await validateCompanyAccess(req.user, targetCompanyId);
    }

    if (!vendor || !mongoose.Types.ObjectId.isValid(vendor)) {
      return res.status(400).json({ message: 'A valid supplier/vendor ID is required.' });
    }

    // Validate vendor belongs to target company BEFORE reversing ledger entries
    const vendorDoc = await Vendor.findById(vendor);
    if (!vendorDoc) {
      return res.status(404).json({ message: 'Supplier/Vendor not found.' });
    }
    if (!canAccessCompany(req.user, vendorDoc.companyId)) {
      return res.status(403).json({ message: 'Access denied for this vendor\'s company.' });
    }
    if (String(vendorDoc.companyId) !== String(targetCompanyId)) {
      return res.status(400).json({ message: 'Selected vendor does not belong to the purchase entry company.' });
    }
    if (String(vendor) !== String(entry.vendor) && vendorDoc.isActive === false) {
      return res.status(400).json({ message: 'Selected vendor is inactive and cannot be assigned to a Purchase Entry.' });
    }

    if (poRef) {
      if (!mongoose.Types.ObjectId.isValid(poRef)) {
        return res.status(400).json({ message: 'Invalid Purchase Order reference ID.' });
      }
      const poDoc = await PurchaseOrder.findById(poRef);
      if (!poDoc) {
        return res.status(404).json({ message: 'Referenced Purchase Order not found.' });
      }
      if (String(poDoc.companyId) !== String(targetCompanyId)) {
        return res.status(400).json({ message: 'Selected Purchase Order does not belong to the purchase entry company.' });
      }
      if (String(poDoc.vendor) !== String(vendorDoc._id)) {
        return res.status(400).json({ message: 'Selected Purchase Order does not belong to the selected vendor.' });
      }
      const isChangingPo = String(poRef) !== String(oldPoRef || '');
      if (isChangingPo) {
        if (poDoc.status === 'Cancelled') {
          return res.status(400).json({ message: 'Cannot link a Purchase Entry to a Cancelled Purchase Order.' });
        }
        if (poDoc.status === 'Completed') {
          return res.status(400).json({ message: 'Cannot link a Purchase Entry to an already Completed Purchase Order.' });
        }
      }
    }

    let invoiceUrl = entry.invoiceUrl;
    if (req.file) {
      const base64Data = req.file.buffer.toString('base64');
      invoiceUrl = `data:${req.file.mimetype};base64,${base64Data}`;
    }

    let parsedItems = items;
    if (typeof items === 'string') {
      parsedItems = JSON.parse(items);
    }

    // 1. Perform reversal of ledger entries based on old purchase entry state
    await reversePurchaseEntry(entry);

    // Update document fields
    entry.poRef = poRef || null;
    entry.vendor = vendor;
    entry.invoiceNumber = invoiceNumber;
    entry.invoiceDate = invoiceDate || entry.invoiceDate;
    entry.purchaseDate = purchaseDate || entry.purchaseDate;
    entry.dueDate = dueDate || null;

    // Update snapshot
    entry.supplierName = supplierName || vendorDoc.name;
    entry.supplierGSTIN = supplierGSTIN !== undefined ? supplierGSTIN : (vendorDoc.gstNumber || '');
    entry.supplierMobileNumber = vendorDoc.phone || '';
    entry.supplierEmail = vendorDoc.email || '';
    entry.supplierAddress = vendorDoc.address || '';

    // Items & Financials (computed server-side)
    const computed = computePurchaseEntryTotals({
      items: parsedItems,
      transportationCharges,
      packingCharges,
      loadingUnloadingCharges,
      otherCharges,
      amountPaid,
      paymentStatus,
    });

    entry.items = computed.items;
    entry.transportationCharges = Number(transportationCharges || 0);
    entry.packingCharges = Number(packingCharges || 0);
    entry.loadingUnloadingCharges = Number(loadingUnloadingCharges || 0);
    entry.otherCharges = Number(otherCharges || 0);
    entry.subTotal = computed.subTotal;
    entry.totalDiscount = computed.totalDiscount;
    entry.taxTotal = computed.taxTotal;
    entry.additionalChargesTotal = computed.additionalChargesTotal;
    entry.grandTotal = computed.grandTotal;
    entry.totalAmount = computed.grandTotal; // legacy compatibility

    // Payments
    entry.paymentStatus = computed.paymentStatus;
    entry.paymentMode = paymentMode || 'Cash';
    entry.amountPaid = computed.amountPaid;
    entry.amountDue = computed.amountDue;
    entry.paymentReferenceNumber = paymentReferenceNumber || '';

    entry.notes = notes || '';
    entry.invoiceUrl = invoiceUrl;
    if (companyId) entry.companyId = companyId;

    // Save and re-post updated entries
    const updatedEntry = await entry.save();
    await postPurchaseEntry(updatedEntry);

    // Update PO statuses if poRef changed
    if (String(oldPoRef || '') !== String(poRef || '')) {
      if (oldPoRef) {
        const otherLinkedEntry = await PurchaseEntry.exists({
          poRef: oldPoRef,
          _id: { $ne: updatedEntry._id },
        });
        if (!otherLinkedEntry) {
          const oldPo = await PurchaseOrder.findById(oldPoRef).select('status');
          if (oldPo && oldPo.status === 'Completed') {
            await PurchaseOrder.findByIdAndUpdate(oldPoRef, { status: 'Sent' });
          }
        }
      }
      if (poRef) {
        const newPo = await PurchaseOrder.findById(poRef).select('status');
        if (newPo && newPo.status !== 'Cancelled' && newPo.status !== 'Completed') {
          await PurchaseOrder.findByIdAndUpdate(poRef, { status: 'Completed' });
        }
      }
    }

    res.json(updatedEntry);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Delete a Purchase Entry (with full double-entry rollback)
// @route   DELETE /api/purchase-entries/:id
// @access  Private (Manager/Admin)
export const deletePurchaseEntry = async (req, res) => {
  try {
    const entry = await PurchaseEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ message: 'Purchase Entry not found.' });
    }
    if (!canAccessCompany(req.user, entry.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    // 1. Perform reversal rollback of all accounting postings
    await reversePurchaseEntry(entry);

    if (entry.poRef) {
      const otherLinkedEntry = await PurchaseEntry.exists({
        poRef: entry.poRef,
        _id: { $ne: entry._id },
      });
      if (!otherLinkedEntry) {
        const linkedPo = await PurchaseOrder.findById(entry.poRef).select('status');
        if (linkedPo && linkedPo.status === 'Completed') {
          await PurchaseOrder.findByIdAndUpdate(entry.poRef, { status: 'Sent' });
        }
      }
    }

    // 2. Delete the record
    await PurchaseEntry.findByIdAndDelete(req.params.id);

    res.json({ message: 'Purchase Voucher and related ledgers rolled back & deleted successfully.' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// @desc    Record/Update payment status and down-payment logs
// @route   PUT /api/purchase-entries/:id/payment
// @access  Private (Manager/Admin)
export const updatePurchaseEntryPayment = async (req, res) => {
  try {
    const { amountPaid: newPayment, paymentMode, paymentReferenceNumber, paymentStatus } = req.body;

    const entry = await PurchaseEntry.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ message: 'Purchase Entry not found.' });
    }
    if (!canAccessCompany(req.user, entry.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    // 1. Rollback old double-entry journals & supplier ledger
    await reversePurchaseEntry(entry);

    const additionalPayment = Number(newPayment || 0);

    // Support either absolute status adjustment or incremental payments
    if (paymentStatus) {
      entry.paymentStatus = paymentStatus;
      if (paymentStatus === 'Paid') {
        entry.amountPaid = entry.grandTotal || entry.totalAmount;
      } else if (paymentStatus === 'Unpaid') {
        entry.amountPaid = 0;
      }
    } else {
      entry.amountPaid += additionalPayment;
    }

    // Bound checks
    const targetLimit = entry.grandTotal || entry.totalAmount;
    if (entry.amountPaid > targetLimit) {
      entry.amountPaid = targetLimit;
    }
    if (entry.amountPaid < 0) {
      entry.amountPaid = 0;
    }

    entry.amountDue = targetLimit - entry.amountPaid;

    // Recompute status if not explicitly set
    if (!paymentStatus) {
      if (entry.amountPaid >= targetLimit) {
        entry.paymentStatus = 'Paid';
      } else if (entry.amountPaid > 0) {
        entry.paymentStatus = 'Partial';
      } else {
        entry.paymentStatus = 'Unpaid';
      }
    }

    if (paymentMode) entry.paymentMode = paymentMode;
    if (paymentReferenceNumber) entry.paymentReferenceNumber = paymentReferenceNumber;

    const updatedEntry = await entry.save();

    // 2. Post new accounting logs back into general journal & ledger
    await postPurchaseEntry(updatedEntry);

    res.json(updatedEntry);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

async function loadNormalizedPurchaseEntry(id, user) {
  const entry = await PurchaseEntry.findById(id)
    .populate('vendor')
    .populate('companyId')
    .populate('poRef', 'poNumber');

  if (!entry) {
    const err = new Error('Purchase Entry not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!canAccessCompany(user, entry.companyId?._id || entry.companyId)) {
    const err = new Error('Access denied for this company.');
    err.statusCode = 403;
    throw err;
  }

  const normalised = entry.toObject();
  if (!normalised.purchaseVoucherNumber) {
    normalised.purchaseVoucherNumber = `PV-LEGACY-${normalised._id.toString().slice(-6).toUpperCase()}`;
    normalised.purchaseDate = normalised.createdAt;
    normalised.invoiceDate = normalised.createdAt;
    normalised.supplierName = normalised.vendor?.name || 'Legacy Vendor';
    normalised.supplierGSTIN = normalised.vendor?.gstNumber || '';
    normalised.supplierMobileNumber = normalised.vendor?.phone || '';
    normalised.supplierEmail = normalised.vendor?.email || '';
    normalised.supplierAddress = normalised.vendor?.address || '';
    normalised.subTotal = normalised.totalAmount || 0;
    normalised.totalDiscount = 0;
    normalised.additionalChargesTotal = 0;
    normalised.grandTotal = normalised.totalAmount || 0;
    normalised.paymentStatus = normalised.paymentStatus === 'Pending' ? 'Unpaid' : normalised.paymentStatus;
  }

  return normalised;
}

// @desc    Get single-source HTML preview for Purchase Voucher (GRN)
// @route   GET /api/purchase-entries/:id/preview
// @access  Private
export const previewPurchaseVoucher = async (req, res) => {
  try {
    const normalised = await loadNormalizedPurchaseEntry(req.params.id, req.user);
    const html = await generatePurchaseVoucherHtml(normalised);
    res.json({
      html,
      filename: `Purchase_Voucher_${normalised.purchaseVoucherNumber}.pdf`,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Download Printable PDF Purchase Voucher
// @route   GET /api/purchase-entries/:id/download
// @access  Private
export const downloadPurchaseVoucher = async (req, res) => {
  try {
    const { inline } = req.query;
    const normalised = await loadNormalizedPurchaseEntry(req.params.id, req.user);
    const pdfBuffer = await generatePurchaseVoucherBuffer(normalised);
    const disposition = inline === 'true' || inline === '1' ? 'inline' : 'attachment';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename=Purchase_Voucher_${normalised.purchaseVoucherNumber}.pdf`);
    res.send(pdfBuffer);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};
