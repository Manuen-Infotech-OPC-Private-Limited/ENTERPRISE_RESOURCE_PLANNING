import mongoose from 'mongoose';
import Vendor from '../../models/Vendor.js';
import PurchaseEntry from '../../models/PurchaseEntry.js';
import PurchaseOrder from '../../models/PurchaseOrder.js';
import SupplierLedger from '../../models/SupplierLedger.js';
import Expense from '../../models/Expense.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';
import { computeVendorDetailsSummary } from '../../utils/calculations.js';
import { uploadToCloudinary, deleteFromCloudinary } from '../../utils/cloudinaryUpload.js';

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

const CERT_FIELD_MAP = {
  gstCertificate: {
    urlKey: 'gstCertificateUrl',
    publicIdKey: 'gstCertificatePublicId',
    resourceTypeKey: 'gstCertificateResourceType',
    expiryKey: 'gstCertificateExpiryDate',
  },
  panCard: {
    urlKey: 'panCardUrl',
    publicIdKey: 'panCardPublicId',
    resourceTypeKey: 'panCardResourceType',
    expiryKey: 'panCardExpiryDate',
  },
  incorporationProof: {
    urlKey: 'incorporationProofUrl',
    publicIdKey: 'incorporationProofPublicId',
    resourceTypeKey: 'incorporationProofResourceType',
    expiryKey: 'incorporationProofExpiryDate',
  },
  msmeCertificate: {
    urlKey: 'msmeCertificateUrl',
    publicIdKey: 'msmeCertificatePublicId',
    resourceTypeKey: 'msmeCertificateResourceType',
    expiryKey: 'msmeCertificateExpiryDate',
  },
};

const VALID_BUSINESS_TYPES = [
  'Proprietorship',
  'Partnership',
  'LLP',
  'Private Limited',
  'Public Limited',
  'OPC',
  'Government',
  'Other',
];

const VALID_PREFERRED_PAYMENT_METHODS = [
  'Cash',
  'Bank Transfer',
  'UPI',
  'Card',
  'Cheque',
];

const LEGACY_PAYMENT_METHOD_MAP = {
  cash: 'Cash',
  'bank transfer': 'Bank Transfer',
  upi: 'UPI',
  card: 'Card',
  'credit/debit card': 'Card',
  cheque: 'Cheque',
};

const normalizeLegacyPaymentMethod = (val = '') => {
  const key = trimString(val).toLowerCase();
  return LEGACY_PAYMENT_METHOD_MAP[key] || '';
};

const parseAlternateContact = (raw) => {
  if (raw === undefined) return undefined;
  if (!raw || raw === '') return { name: '', phone: '', email: '' };
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { name: '', phone: '', email: '' };
    try {
      obj = JSON.parse(trimmed);
    } catch {
      throwBadRequest('Invalid alternate contact format.');
    }
  }
  if (typeof obj !== 'object' || Array.isArray(obj)) {
    throwBadRequest('Invalid alternate contact format.');
  }
  return {
    name: trimString(obj.name),
    phone: trimString(obj.phone),
    email: trimString(obj.email).toLowerCase(),
  };
};

const parseOptionalDate = (raw, label) => {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throwBadRequest(`Invalid ${label}.`);
  }
  return parsed;
};

const resolvePaymentFields = (body = {}, existingVendor = null) => {
  const hasMethod = body.preferredPaymentMethod !== undefined;
  const hasTerms = body.paymentTerms !== undefined;

  let preferredPaymentMethod = existingVendor?.preferredPaymentMethod || '';
  if (hasMethod) {
    const cleanMethod = trimString(body.preferredPaymentMethod);
    if (cleanMethod && !VALID_PREFERRED_PAYMENT_METHODS.includes(cleanMethod)) {
      throwBadRequest(`Invalid preferred payment method. Allowed values: ${VALID_PREFERRED_PAYMENT_METHODS.join(', ')}.`);
    }
    preferredPaymentMethod = cleanMethod;
  }

  let paymentTerms = existingVendor?.paymentTerms || '';
  if (hasTerms) {
    const cleanTerms = trimString(body.paymentTerms);
    const existingLegacyMethod = normalizeLegacyPaymentMethod(existingVendor?.paymentTerms || '');
    const incomingLegacyMethod = normalizeLegacyPaymentMethod(cleanTerms);

    if (cleanTerms === '') {
      // Preserve an untouched legacy payment method stored in paymentTerms unless the user explicitly sets new terms
      if (existingLegacyMethod && !hasMethod) {
        paymentTerms = existingVendor.paymentTerms;
      } else if (existingLegacyMethod && !preferredPaymentMethod) {
        preferredPaymentMethod = existingLegacyMethod;
        paymentTerms = '';
      } else if (existingLegacyMethod) {
        paymentTerms = existingVendor.paymentTerms;
      } else {
        paymentTerms = '';
      }
    } else if (incomingLegacyMethod && existingVendor && cleanTerms === existingVendor.paymentTerms) {
      // Keep legacy value intact without treating it as credit terms
      if (!preferredPaymentMethod) {
        preferredPaymentMethod = incomingLegacyMethod;
      }
      paymentTerms = existingVendor.paymentTerms;
    } else {
      paymentTerms = cleanTerms;
    }
  } else if (!preferredPaymentMethod && existingVendor?.paymentTerms) {
    // Do not overwrite DB paymentTerms when untouched
    paymentTerms = existingVendor.paymentTerms;
  }

  return { preferredPaymentMethod, paymentTerms };
};

const VENDOR_CERT_FOLDER = 'erp/vendors';

const escapeRegex = (val) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const INDIAN_PHONE_REGEX = /^(?:\+91|91|0)?[6-9]\d{9}$/;
const INTL_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;
const INDIAN_PINCODE_REGEX = /^[1-9]\d{5}$/;

const isIndiaCountry = (country = '') => {
  const normalized = trimString(country).toLowerCase();
  return !normalized || ['india', 'in', 'bharat'].includes(normalized);
};

const throwBadRequest = (message) => {
  const err = new Error(message);
  err.statusCode = 400;
  throw err;
};

const validateVendorFields = ({
  email,
  accountsEmail,
  alternateContact,
  businessType,
  gstNumber,
  panNumber,
  ifscCode,
  phone,
  website,
  billingAddress,
  shippingAddress,
  pincode,
  country,
  requireEmail = false,
}) => {
  if (businessType !== undefined && trimString(businessType) !== '') {
    if (!VALID_BUSINESS_TYPES.includes(trimString(businessType))) {
      throwBadRequest(`Invalid business type. Allowed values: ${VALID_BUSINESS_TYPES.join(', ')}.`);
    }
  }

  if (email !== undefined || requireEmail) {
    const cleanEmail = trimString(email).toLowerCase();
    if (!cleanEmail) {
      throwBadRequest('Vendor email is required.');
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      throwBadRequest('Please provide a valid email address.');
    }
  }

  if (accountsEmail !== undefined && trimString(accountsEmail) !== '') {
    if (!EMAIL_REGEX.test(trimString(accountsEmail).toLowerCase())) {
      throwBadRequest('Please provide a valid accounts/billing email address.');
    }
  }

  if (alternateContact) {
    if (alternateContact.email && !EMAIL_REGEX.test(alternateContact.email)) {
      throwBadRequest('Please provide a valid alternate contact email address.');
    }
    if (alternateContact.phone) {
      const altCompact = alternateContact.phone.replace(/[\s\-()]/g, '');
      if (!INDIAN_PHONE_REGEX.test(altCompact) && !INTL_PHONE_REGEX.test(altCompact)) {
        throwBadRequest('Invalid alternate contact phone number format.');
      }
    }
  }

  if (gstNumber !== undefined && trimString(gstNumber) !== '') {
    const cleanGst = trimString(gstNumber).toUpperCase();
    if (!GSTIN_REGEX.test(cleanGst)) {
      throwBadRequest('Invalid GSTIN format. Expected 15-character Indian GSTIN (e.g. 27ABCDE1234F1Z5).');
    }
  }

  if (panNumber !== undefined && trimString(panNumber) !== '') {
    const cleanPan = trimString(panNumber).toUpperCase();
    if (!PAN_REGEX.test(cleanPan)) {
      throwBadRequest('Invalid PAN format. Expected 10-character Indian PAN (e.g. ABCDE1234F).');
    }
  }

  if (ifscCode !== undefined && trimString(ifscCode) !== '') {
    const cleanIfsc = trimString(ifscCode).toUpperCase();
    if (!IFSC_REGEX.test(cleanIfsc)) {
      throwBadRequest('Invalid IFSC code format. Expected 11-character Indian IFSC (e.g. HDFC0000104).');
    }
  }

  if (phone !== undefined && trimString(phone) !== '') {
    const compact = trimString(phone).replace(/[\s\-()]/g, '');
    if (!INDIAN_PHONE_REGEX.test(compact) && !INTL_PHONE_REGEX.test(compact)) {
      throwBadRequest('Invalid phone number format.');
    }
  }

  if (website !== undefined && trimString(website) !== '') {
    let parsed;
    try {
      parsed = new URL(trimString(website));
    } catch {
      throwBadRequest('Invalid website URL. Please include http:// or https://.');
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
      throwBadRequest('Website URL must use http:// or https://.');
    }
  }

  const checkPincode = (pin, ctry, label) => {
    const cleanPin = trimString(pin);
    if (!cleanPin) return;
    if (isIndiaCountry(ctry) && !INDIAN_PINCODE_REGEX.test(cleanPin)) {
      throwBadRequest(`Invalid ${label}. Expected a 6-digit Indian pincode.`);
    }
  };

  if (billingAddress) {
    checkPincode(billingAddress.pincode, billingAddress.country || country, 'billing pincode');
  } else {
    checkPincode(pincode, country, 'pincode');
  }
  if (shippingAddress) {
    checkPincode(shippingAddress.pincode, shippingAddress.country || billingAddress?.country || country, 'shipping pincode');
  }
};

const cleanupCloudinaryAssets = async (assets = [], contextLabel = 'vendor certificate') => {
  for (const asset of assets) {
    if (!asset?.publicId) continue;
    try {
      const result = await deleteFromCloudinary(asset.publicId, asset.resourceType || 'image');
      if (result?.result && result.result !== 'ok') {
        console.warn(`Cloudinary ${contextLabel} deletion returned "${result.result}" for publicId: ${asset.publicId}`);
      }
    } catch (cleanupError) {
      console.error(`Failed to delete ${contextLabel} from Cloudinary:`, cleanupError.message);
    }
  }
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
  const uploadedAssets = [];
  let vendorSaved = false;

  try {
    const {
      name,
      legalName,
      tradeName,
      businessType,
      companyId,
      category,
      contactPerson,
      email,
      accountsEmail,
      phone,
      alternateContact,
      website,
      gstNumber,
      panNumber,
      panNumner,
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

    const rawPan = panNumber !== undefined ? panNumber : panNumner;
    const resolvedAddresses = resolveVendorAddresses(req.body);
    const parsedAlternateContact = parseAlternateContact(alternateContact) || { name: '', phone: '', email: '' };
    const { preferredPaymentMethod, paymentTerms } = resolvePaymentFields(req.body);
    const expiryDates = {
      gstCertificateExpiryDate: parseOptionalDate(req.body.gstCertificateExpiryDate, 'GST certificate expiry date') ?? null,
      panCardExpiryDate: parseOptionalDate(req.body.panCardExpiryDate, 'PAN card expiry date') ?? null,
      incorporationProofExpiryDate: parseOptionalDate(req.body.incorporationProofExpiryDate, 'Incorporation proof expiry date') ?? null,
      msmeCertificateExpiryDate: parseOptionalDate(req.body.msmeCertificateExpiryDate, 'MSME certificate expiry date') ?? null,
    };

    validateVendorFields({
      email,
      accountsEmail,
      alternateContact: parsedAlternateContact,
      businessType,
      gstNumber,
      panNumber: rawPan,
      ifscCode,
      phone,
      website,
      billingAddress: resolvedAddresses.billingAddress,
      shippingAddress: resolvedAddresses.shippingSameAsBilling ? null : resolvedAddresses.shippingAddress,
      pincode: resolvedAddresses.pincode,
      country: resolvedAddresses.country,
      requireEmail: true,
    });

    const vendorExists = await Vendor.findOne({
      companyId,
      name: new RegExp(`^${escapeRegex(trimmedName)}$`, 'i'),
    });
    if (vendorExists) {
      return res.status(400).json({ message: 'Vendor with this name already exists for this company' });
    }

    // Upload provided compliance certificates to Cloudinary (folder: erp/vendors)
    const certifications = {};
    for (const [inputField, fields] of Object.entries(CERT_FIELD_MAP)) {
      const file = req.files?.[inputField]?.[0];
      if (file) {
        const uploaded = await uploadToCloudinary(file, VENDOR_CERT_FOLDER);
        uploadedAssets.push(uploaded);
        certifications[fields.urlKey] = uploaded.url;
        certifications[fields.publicIdKey] = uploaded.publicId;
        certifications[fields.resourceTypeKey] = uploaded.resourceType;
      }
    }

    const vendor = new Vendor({
      name: trimmedName,
      legalName: trimString(legalName),
      tradeName: trimString(tradeName),
      businessType: trimString(businessType),
      website: trimString(website),
      companyId,
      category: trimString(category),
      contactPerson: trimString(contactPerson),
      email: trimString(email).toLowerCase(),
      accountsEmail: trimString(accountsEmail).toLowerCase(),
      phone: trimString(phone),
      alternateContact: parsedAlternateContact,
      address: resolvedAddresses.address,
      country: resolvedAddresses.country,
      state: resolvedAddresses.state,
      city: resolvedAddresses.city,
      pincode: resolvedAddresses.pincode,
      billingAddress: resolvedAddresses.billingAddress,
      shippingSameAsBilling: resolvedAddresses.shippingSameAsBilling,
      shippingAddress: resolvedAddresses.shippingAddress,
      gstNumber: trimString(gstNumber).toUpperCase(),
      panNumber: trimString(rawPan).toUpperCase(),
      preferredPaymentMethod,
      paymentTerms,
      isActive: true,
      bankName: trimString(bankName),
      accountNumber: trimString(accountNumber),
      ifscCode: trimString(ifscCode).toUpperCase(),
      accountHolderName: trimString(accountHolderName),
      ...expiryDates,
      ...certifications,
    });

    const createdVendor = await vendor.save();
    vendorSaved = true;
    res.status(201).json(createdVendor);
  } catch (error) {
    if (!vendorSaved && uploadedAssets.length > 0) {
      await cleanupCloudinaryAssets(uploadedAssets, 'uploaded vendor certificate');
    }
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
  const newlyUploadedAssets = [];
  const assetsToDeleteAfterSave = [];
  const queuedPublicIds = new Set();
  let vendorSaved = false;

  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid vendor ID' });
    }
    const {
      name,
      legalName,
      tradeName,
      businessType,
      companyId,
      category,
      contactPerson,
      email,
      accountsEmail,
      phone,
      alternateContact,
      website,
      gstNumber,
      panNumber,
      panNumner,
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

    const resolvedAddresses = resolveVendorAddresses(req.body, vendor);
    const hasPanUpdate = panNumber !== undefined || panNumner !== undefined;
    const rawPan = panNumber !== undefined ? panNumber : panNumner;
    const parsedAlternateContact = parseAlternateContact(alternateContact);
    const { preferredPaymentMethod, paymentTerms } = resolvePaymentFields(req.body, vendor);
    const gstExpiry = parseOptionalDate(req.body.gstCertificateExpiryDate, 'GST certificate expiry date');
    const panExpiry = parseOptionalDate(req.body.panCardExpiryDate, 'PAN card expiry date');
    const incExpiry = parseOptionalDate(req.body.incorporationProofExpiryDate, 'Incorporation proof expiry date');
    const msmeExpiry = parseOptionalDate(req.body.msmeCertificateExpiryDate, 'MSME certificate expiry date');

    validateVendorFields({
      email,
      accountsEmail,
      alternateContact: parsedAlternateContact,
      businessType,
      gstNumber,
      panNumber: hasPanUpdate ? rawPan : undefined,
      ifscCode,
      phone,
      website,
      billingAddress: resolvedAddresses.billingAddress,
      shippingAddress: resolvedAddresses.shippingSameAsBilling ? null : resolvedAddresses.shippingAddress,
      pincode: resolvedAddresses.pincode,
      country: resolvedAddresses.country,
      requireEmail: false,
    });

    if (name !== undefined) {
      const trimmedName = trimString(name);
      if (!trimmedName) {
        return res.status(400).json({ message: 'Vendor name is required' });
      }
      const duplicate = await Vendor.findOne({
        companyId: vendor.companyId,
        name: new RegExp(`^${escapeRegex(trimmedName)}$`, 'i'),
        _id: { $ne: vendor._id },
      });
      if (duplicate) {
        return res.status(400).json({ message: 'Vendor with this name already exists for this company' });
      }
      vendor.name = trimmedName;
    }

    if (legalName !== undefined) vendor.legalName = trimString(legalName);
    if (tradeName !== undefined) vendor.tradeName = trimString(tradeName);
    if (businessType !== undefined) vendor.businessType = trimString(businessType);
    if (website !== undefined) vendor.website = trimString(website);
    if (category !== undefined) vendor.category = trimString(category);
    if (contactPerson !== undefined) vendor.contactPerson = trimString(contactPerson);
    if (email !== undefined) {
      vendor.email = trimString(email).toLowerCase();
    }
    if (accountsEmail !== undefined) {
      vendor.accountsEmail = trimString(accountsEmail).toLowerCase();
    }
    if (phone !== undefined) vendor.phone = trimString(phone);
    if (parsedAlternateContact !== undefined) {
      vendor.alternateContact = parsedAlternateContact;
    }

    vendor.address = resolvedAddresses.address;
    vendor.country = resolvedAddresses.country;
    vendor.state = resolvedAddresses.state;
    vendor.city = resolvedAddresses.city;
    vendor.pincode = resolvedAddresses.pincode;
    vendor.billingAddress = resolvedAddresses.billingAddress;
    vendor.shippingSameAsBilling = resolvedAddresses.shippingSameAsBilling;
    vendor.shippingAddress = resolvedAddresses.shippingAddress;

    if (gstNumber !== undefined) vendor.gstNumber = trimString(gstNumber).toUpperCase();
    if (hasPanUpdate) {
      vendor.panNumber = trimString(rawPan).toUpperCase();
    }
    if (req.body.preferredPaymentMethod !== undefined || req.body.paymentTerms !== undefined) {
      vendor.preferredPaymentMethod = preferredPaymentMethod;
      vendor.paymentTerms = paymentTerms;
    }
    if (gstExpiry !== undefined) vendor.gstCertificateExpiryDate = gstExpiry;
    if (panExpiry !== undefined) vendor.panCardExpiryDate = panExpiry;
    if (incExpiry !== undefined) vendor.incorporationProofExpiryDate = incExpiry;
    if (msmeExpiry !== undefined) vendor.msmeCertificateExpiryDate = msmeExpiry;

    if (bankName !== undefined) vendor.bankName = trimString(bankName);
    if (accountNumber !== undefined) vendor.accountNumber = trimString(accountNumber);
    if (ifscCode !== undefined) vendor.ifscCode = trimString(ifscCode).toUpperCase();
    if (accountHolderName !== undefined) vendor.accountHolderName = trimString(accountHolderName);

    const queueOldCertDeletion = (fields) => {
      const existingPublicId = vendor[fields.publicIdKey];
      if (existingPublicId && !queuedPublicIds.has(existingPublicId)) {
        queuedPublicIds.add(existingPublicId);
        assetsToDeleteAfterSave.push({
          publicId: existingPublicId,
          resourceType: vendor[fields.resourceTypeKey] || 'image',
        });
      }
    };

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
        const entry =
          CERT_FIELD_MAP[k] ||
          Object.values(CERT_FIELD_MAP).find((f) => f.urlKey === k);
        if (entry) {
          queueOldCertDeletion(entry);
          vendor[entry.urlKey] = '';
          vendor[entry.publicIdKey] = '';
          vendor[entry.resourceTypeKey] = '';
        }
      });
    }

    // Upload replacement certificates to Cloudinary; delete old Cloudinary assets only after save succeeds
    for (const [inputField, fields] of Object.entries(CERT_FIELD_MAP)) {
      const file = req.files?.[inputField]?.[0];
      if (file) {
        queueOldCertDeletion(fields);
        const uploaded = await uploadToCloudinary(file, VENDOR_CERT_FOLDER);
        newlyUploadedAssets.push(uploaded);
        vendor[fields.urlKey] = uploaded.url;
        vendor[fields.publicIdKey] = uploaded.publicId;
        vendor[fields.resourceTypeKey] = uploaded.resourceType;
      }
    }

    // Note: isActive is intentionally NOT writable here; use PATCH /api/vendors/:id/status

    const updatedVendor = await vendor.save();
    vendorSaved = true;

    if (assetsToDeleteAfterSave.length > 0) {
      await cleanupCloudinaryAssets(assetsToDeleteAfterSave, 'previous vendor certificate');
    }

    res.json(updatedVendor);
  } catch (error) {
    if (!vendorSaved && newlyUploadedAssets.length > 0) {
      await cleanupCloudinaryAssets(newlyUploadedAssets, 'replacement vendor certificate');
    }
    if (error.code === 11000) {
      return res.status(400).json({ message: 'Vendor with this name already exists for this company' });
    }
    res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500)).json({ message: error.message });
  }
};

// @desc    Activate or deactivate a vendor (soft deactivation)
// @route   PATCH /api/vendors/:id/status
// @access  Private (Admin Only)
export const updateVendorStatus = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid vendor ID' });
    }
    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ message: 'isActive boolean value is required.' });
    }

    const vendor = await Vendor.findById(req.params.id);
    if (!vendor) {
      return res.status(404).json({ message: 'Vendor not found' });
    }
    if (!canAccessCompany(req.user, vendor.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    vendor.isActive = isActive;
    const updatedVendor = await vendor.save();
    res.json(updatedVendor);
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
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

    const assetsToDelete = Object.values(CERT_FIELD_MAP)
      .filter((fields) => vendor[fields.publicIdKey])
      .map((fields) => ({
        publicId: vendor[fields.publicIdKey],
        resourceType: vendor[fields.resourceTypeKey] || 'image',
      }));

    await vendor.deleteOne();

    if (assetsToDelete.length > 0) {
      await cleanupCloudinaryAssets(assetsToDelete, 'vendor certificate');
    }

    res.json({ message: 'Vendor removed successfully' });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.message });
  }
};
