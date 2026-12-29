import mongoose from 'mongoose';
import Vendor from '../../models/Vendor.js';
import PurchaseEntry from '../../models/PurchaseEntry.js';
import PurchaseOrder from '../../models/PurchaseOrder.js';
import SupplierLedger from '../../models/SupplierLedger.js';
import Expense from '../../models/Expense.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';
import { computeVendorDetailsSummary } from '../../utils/calculations.js';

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

const CERT_FILE_FIELD_MAP = {
  gstCertificate: 'gstCertificateUrl',
  panCard: 'panCardUrl',
  incorporationProof: 'incorporationProofUrl',
  msmeCertificate: 'msmeCertificateUrl',
};

const extractCertificationUrls = (files = {}) => {
  const result = {};
  Object.entries(CERT_FILE_FIELD_MAP).forEach(([inputField, schemaField]) => {
    const file = files?.[inputField]?.[0];
    if (file) {
      result[schemaField] = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
    }
  });
  return result;
};

const trimString = (val) => (typeof val === 'string' ? val.trim() : '');

const parseAddressBlock = (raw) => {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (typeof obj !== 'object' || Array.isArray(obj)) return null;
  return {
    attention: trimString(obj.attention),
    addressLine1: trimString(obj.addressLine1),
    addressLine2: trimString(obj.addressLine2),
    city: trimString(obj.city),
    state: trimString(obj.state),
    country: trimString(obj.country),
    pincode: trimString(obj.pincode),
    phone: trimString(obj.phone),
  };
};

const parseBooleanFlag = (val) => val === true || val === 'true' || val === '1';

const resolveVendorAddresses = (body = {}, existingVendor = null) => {
  const parsedBilling = parseAddressBlock(body.billingAddress);
  const parsedShipping = parseAddressBlock(body.shippingAddress);
  const sameAsBilling = body.shippingSameAsBilling !== undefined
    ? parseBooleanFlag(body.shippingSameAsBilling)
    : Boolean(existingVendor?.shippingSameAsBilling);

  const fallbackBilling = {
    attention: trimString(existingVendor?.billingAddress?.attention),
    addressLine1: trimString(body.address !== undefined ? body.address : (existingVendor?.billingAddress?.addressLine1 || existingVendor?.address)),
    addressLine2: trimString(existingVendor?.billingAddress?.addressLine2),
    city: trimString(body.city !== undefined ? body.city : (existingVendor?.billingAddress?.city || existingVendor?.city)),
    state: trimString(body.state !== undefined ? body.state : (existingVendor?.billingAddress?.state || existingVendor?.state)),
    country: trimString(body.country !== undefined ? body.country : (existingVendor?.billingAddress?.country || existingVendor?.country)),
    pincode: trimString(body.pincode !== undefined ? body.pincode : (existingVendor?.billingAddress?.pincode || existingVendor?.pincode)),
    phone: trimString(existingVendor?.billingAddress?.phone || body.phone || existingVendor?.phone),
  };

  const billingAddress = parsedBilling || fallbackBilling;
  const formattedStreet = [billingAddress.addressLine1, billingAddress.addressLine2].filter(Boolean).join(', ');
  const shippingAddress = sameAsBilling
    ? { ...billingAddress }
    : (parsedShipping || existingVendor?.shippingAddress || {});

  return {
    billingAddress,
    shippingSameAsBilling: sameAsBilling,
    shippingAddress,
    address: trimString(body.address) || formattedStreet,
    country: trimString(body.country) || billingAddress.country,
    state: trimString(body.state) || billingAddress.state,
    city: trimString(body.city) || billingAddress.city,
    pincode: trimString(body.pincode) || billingAddress.pincode,
  };
};

// @desc    Register a new vendor
// @route   POST /api/vendors
// @access  Private (Admin Only)
export const createVendor = async (req, res) => {
  try {
    const {
      name,
      companyId,
      category,
      contactPerson,
      email,
      phone,
      gstNumber,
      panNumber,
      panNumner,
      paymentTerms,
      bankName,
      accountNumber,
      ifscCode,
      accountHolderName,
    } = req.body;

    await validateCompanyAccess(req.user, companyId);

    const trimmedName = trimString(name);
    if (!trimmedName) {
      return res.status(400).json({ message: 'Vendor name is required' });
    }

    const vendorExists = await Vendor.findOne({ companyId, name: trimmedName });
    if (vendorExists) {
      return res.status(400).json({ message: 'Vendor with this name already exists for this company' });
    }

    const certifications = extractCertificationUrls(req.files);
    const resolvedAddresses = resolveVendorAddresses(req.body);

    const vendor = new Vendor({
      name: trimmedName,
      companyId,
      category: trimString(category),
      contactPerson,
      email,
      phone,
      address: resolvedAddresses.address,
      country: resolvedAddresses.country,
      state: resolvedAddresses.state,
      city: resolvedAddresses.city,
      pincode: resolvedAddresses.pincode,
      billingAddress: resolvedAddresses.billingAddress,
      shippingSameAsBilling: resolvedAddresses.shippingSameAsBilling,
      shippingAddress: resolvedAddresses.shippingAddress,
      gstNumber: trimString(gstNumber),
      panNumber: trimString(panNumber || panNumner),
      paymentTerms: trimString(paymentTerms),
      bankName: trimString(bankName),
      accountNumber: trimString(accountNumber),
      ifscCode: trimString(ifscCode),
      accountHolderName: trimString(accountHolderName),
      ...certifications,
    });

    const createdVendor = await vendor.save();
    res.status(201).json(createdVendor);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ message: 'Vendor with this name already exists for this company' });
    }
    res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500)).json({ message: error.message });
  }
};

// @desc    Get all vendors
// @route   GET /api/vendors
// @access  Private
export const getVendors = async (req, res) => {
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

    const vendors = await Vendor.find(filter).sort({ createdAt: -1 });
    res.json(vendors);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get vendor by ID
// @route   GET /api/vendors/:id
// @access  Private
export const getVendorById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid vendor ID' });
    }
    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }
    if (!canAccessCompany(req.user, vendor.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }
    if (req.query.companyId) {
      await validateCompanyAccess(req.user, req.query.companyId);
      if (String(vendor.companyId) !== String(req.query.companyId)) {
        return res.status(403).json({ message: 'Vendor does not belong to the selected company.' });
      }
    }
    res.json(vendor);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get full vendor details and all related transactions/ledger
// @route   GET /api/vendors/:id/details
// @access  Private
export const getVendorDetails = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid vendor ID' });
    }
    const { companyId = '' } = req.query;
    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }
    if (!canAccessCompany(req.user, vendor.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }
    if (companyId) {
      await validateCompanyAccess(req.user, companyId);
      if (String(vendor.companyId) !== String(companyId)) {
        return res.status(403).json({ message: 'Vendor does not belong to the selected company.' });
      }
    }

    const effectiveCompanyId = vendor.companyId;

    const [purchaseEntries, purchaseOrders, supplierLedger, expenses] = await Promise.all([
      PurchaseEntry.find({ vendor: vendor._id, companyId: effectiveCompanyId })
        .populate('poRef', 'poNumber')
        .populate('companyId')
        .sort({ purchaseDate: -1, createdAt: -1 }),
      PurchaseOrder.find({ vendor: vendor._id, companyId: effectiveCompanyId })
        .populate('companyId')
        .sort({ createdAt: -1 }),
      SupplierLedger.find({ vendor: vendor._id })
        .populate('purchaseEntry', 'purchaseVoucherNumber invoiceNumber totalAmount amountPaid paymentStatus')
        .sort({ date: 1, createdAt: 1 }),
      Expense.find({ companyId: effectiveCompanyId })
        .populate('category', 'name')
        .populate('companyId')
        .sort({ date: -1, createdAt: -1 }),
    ]);

    res.json(
      computeVendorDetailsSummary({
        vendor,
        purchaseEntries,
        purchaseOrders,
        supplierLedger,
        expenses,
        companyId: effectiveCompanyId,
      })
    );
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Update a vendor
// @route   PUT /api/vendors/:id
// @access  Private (Admin Only)
export const updateVendor = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid vendor ID' });
    }
    const {
      name,
      companyId,
      category,
      contactPerson,
      email,
      phone,
      gstNumber,
      panNumber,
      panNumner,
      paymentTerms,
      bankName,
      accountNumber,
      ifscCode,
      accountHolderName,
      removeCertifications,
    } = req.body;

    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }
    if (!canAccessCompany(req.user, vendor.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }
    if (companyId !== undefined && String(companyId) !== '' && String(companyId) !== String(vendor.companyId)) {
      return res.status(400).json({ message: 'A vendor cannot be moved to another company.' });
    }

    if (name !== undefined) {
      const trimmedName = trimString(name);
      if (!trimmedName) {
        return res.status(400).json({ message: 'Vendor name is required' });
      }
      if (trimmedName !== vendor.name) {
        const duplicate = await Vendor.findOne({
          companyId: vendor.companyId,
          name: trimmedName,
          _id: { $ne: vendor._id },
        });
        if (duplicate) {
          return res.status(400).json({ message: 'Vendor with this name already exists for this company' });
        }
      }
      vendor.name = trimmedName;
    }

    if (category !== undefined) vendor.category = trimString(category);
    if (contactPerson !== undefined) vendor.contactPerson = trimString(contactPerson);
    if (email !== undefined) {
      const trimmedEmail = trimString(email);
      if (!trimmedEmail) {
        return res.status(400).json({ message: 'Vendor email is required' });
      }
      vendor.email = trimmedEmail;
    }
    if (phone !== undefined) vendor.phone = trimString(phone);

    const resolvedAddresses = resolveVendorAddresses(req.body, vendor);
    vendor.address = resolvedAddresses.address;
    vendor.country = resolvedAddresses.country;
    vendor.state = resolvedAddresses.state;
    vendor.city = resolvedAddresses.city;
    vendor.pincode = resolvedAddresses.pincode;
    vendor.billingAddress = resolvedAddresses.billingAddress;
    vendor.shippingSameAsBilling = resolvedAddresses.shippingSameAsBilling;
    vendor.shippingAddress = resolvedAddresses.shippingAddress;

    if (gstNumber !== undefined) vendor.gstNumber = trimString(gstNumber);
    if (panNumber !== undefined || panNumner !== undefined) {
      vendor.panNumber = trimString(panNumber !== undefined ? panNumber : panNumner);
    }
    if (paymentTerms !== undefined) vendor.paymentTerms = trimString(paymentTerms);

    if (bankName !== undefined) vendor.bankName = trimString(bankName);
    if (accountNumber !== undefined) vendor.accountNumber = trimString(accountNumber);
    if (ifscCode !== undefined) vendor.ifscCode = trimString(ifscCode);
    if (accountHolderName !== undefined) vendor.accountHolderName = trimString(accountHolderName);

    if (removeCertifications) {
      let keysToRemove = [];
      if (Array.isArray(removeCertifications)) {
        keysToRemove = removeCertifications;
      } else if (typeof removeCertifications === 'string') {
        try {
          const parsed = JSON.parse(removeCertifications);
          if (Array.isArray(parsed)) keysToRemove = parsed;
        } catch {
          keysToRemove = removeCertifications.split(',').map((s) => s.trim()).filter(Boolean);
        }
      }
      keysToRemove.forEach((k) => {
        const urlField = CERT_FILE_FIELD_MAP[k] || (Object.values(CERT_FILE_FIELD_MAP).includes(k) ? k : null);
        if (urlField) {
          vendor[urlField] = '';
        }
      });
    }

    Object.assign(vendor, extractCertificationUrls(req.files));

    const updatedVendor = await vendor.save();
    res.json(updatedVendor);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ message: 'Vendor with this name already exists for this company' });
    }
    res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500)).json({ message: error.message });
  }
};

// @desc    Delete a vendor
// @route   DELETE /api/vendors/:id
// @access  Private (Admin Only)
export const deleteVendor = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid vendor ID' });
    }
    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }
    if (!canAccessCompany(req.user, vendor.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    const [hasPurchaseEntry, hasPurchaseOrder, hasLedger] = await Promise.all([
      PurchaseEntry.exists({ vendor: vendor._id }),
      PurchaseOrder.exists({ vendor: vendor._id }),
      SupplierLedger.exists({ vendor: vendor._id }),
    ]);

    if (hasPurchaseEntry || hasPurchaseOrder || hasLedger) {
      return res.status(400).json({
        message: 'Cannot delete vendor with linked purchase entries, purchase orders, or ledger transactions.',
      });
    }

    await vendor.deleteOne();
    res.json({ message: 'Vendor removed successfully' });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};
