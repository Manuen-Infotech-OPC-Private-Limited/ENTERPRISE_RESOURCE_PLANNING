import mongoose from 'mongoose';
import asyncHandler from 'express-async-handler';
import Quotation from '../../models/Quotation.js';
import Counter from '../../models/Counter.js';
import Customer from '../../models/Customer.js';
import Product from '../../models/Product.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';
import {
  computeQuotationTotals,
  normalizeQuotationForResponse,
} from '../../utils/calculations.js';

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

const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const VALID_QUOTATION_STATUSES = [
  'Draft',
  'Sent',
  'Pending',
  'Accepted',
  'Rejected',
  'Expired',
  'Converted',
];

const EDITABLE_QUOTATION_STATUSES = ['Draft', 'Sent', 'Pending'];

const ALLOWED_QUOTATION_TRANSITIONS = {
  Draft: ['Sent', 'Pending', 'Expired'],
  Sent: ['Pending', 'Accepted', 'Rejected', 'Expired'],
  Pending: ['Sent', 'Accepted', 'Rejected', 'Expired'],
  Accepted: [],
  Rejected: [],
  Expired: [],
  Converted: [],
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_REJECTION_REASON_LENGTH = 500;
const MAX_PAGE_SIZE = 100;

const parseStrictDate = (raw, label, { endOfDay = false } = {}) => {
  if (raw === undefined || raw === null || raw === '') {
    const err = new Error(`${label} is required.`);
    err.statusCode = 400;
    throw err;
  }

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      const err = new Error(`${label} must be a valid date.`);
      err.statusCode = 400;
      throw err;
    }
    return new Date(raw.getTime());
  }

  if (typeof raw !== 'string') {
    const err = new Error(`${label} must be a valid date.`);
    err.statusCode = 400;
    throw err;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    const err = new Error(`${label} is required.`);
    err.statusCode = 400;
    throw err;
  }

  const dateOnlyMatch = trimmed.match(DATE_ONLY_REGEX);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const parsed = endOfDay
      ? new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999))
      : new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));

    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() !== month - 1 ||
      parsed.getUTCDate() !== day
    ) {
      const err = new Error(`${label} must be a valid calendar date.`);
      err.statusCode = 400;
      throw err;
    }
    return parsed;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    const err = new Error(`${label} must be a valid date.`);
    err.statusCode = 400;
    throw err;
  }
  return parsed;
};

const parseOptionalTrimmedString = (raw, label) => {
  if (raw === undefined) return undefined;
  if (raw === null) return '';
  if (typeof raw !== 'string') {
    const err = new Error(`${label} must be a string.`);
    err.statusCode = 400;
    throw err;
  }
  return raw.trim();
};

const parseOptionalEmail = (raw) => {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return '';
  if (typeof raw !== 'string') {
    const err = new Error('Client email must be a string.');
    err.statusCode = 400;
    throw err;
  }
  const clean = raw.trim().toLowerCase();
  if (clean && !EMAIL_REGEX.test(clean)) {
    const err = new Error('Please provide a valid client email address.');
    err.statusCode = 400;
    throw err;
  }
  return clean;
};

const validateCustomerRef = async (customerId, user, companyId) => {
  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    const err = new Error('Invalid customer ID.');
    err.statusCode = 400;
    throw err;
  }
  const customerDoc = await Customer.findById(customerId).select('_id companyId');
  if (!customerDoc) {
    const err = new Error('Customer not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!canAccessCompany(user, customerDoc.companyId)) {
    const err = new Error('Access denied for this customer\'s company.');
    err.statusCode = 403;
    throw err;
  }
  if (String(customerDoc.companyId) !== String(companyId)) {
    const err = new Error('Selected customer does not belong to the selected company.');
    err.statusCode = 400;
    throw err;
  }
};

const validateProductRefs = async (items, user, companyId, existingProductIds = new Set()) => {
  if (!Array.isArray(items)) return;

  for (let idx = 0; idx < items.length; idx++) {
    const rawRef = items[idx]?.productRef;
    if (rawRef === undefined || rawRef === null || rawRef === '') continue;

    if (!mongoose.Types.ObjectId.isValid(rawRef)) {
      const err = new Error(`Item #${idx + 1}: Invalid product ID.`);
      err.statusCode = 400;
      throw err;
    }

    const productDoc = await Product.findById(rawRef).select('_id companyId isActive');
    if (!productDoc) {
      const err = new Error(`Item #${idx + 1}: Product not found.`);
      err.statusCode = 404;
      throw err;
    }
    if (!canAccessCompany(user, productDoc.companyId)) {
      const err = new Error(`Item #${idx + 1}: Access denied for this product's company.`);
      err.statusCode = 403;
      throw err;
    }
    if (String(productDoc.companyId) !== String(companyId)) {
      const err = new Error(`Item #${idx + 1}: Selected product does not belong to the selected company.`);
      err.statusCode = 400;
      throw err;
    }
    const isNewlyAddedRef = !existingProductIds.has(String(rawRef));
    if (isNewlyAddedRef && productDoc.isActive === false) {
      const err = new Error(`Item #${idx + 1}: Inactive products cannot be added to quotations.`);
      err.statusCode = 400;
      throw err;
    }
  }
};

const getNextSequence = async (counterKey) => {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const counterDoc = await Counter.findOneAndUpdate(
        { _id: counterKey },
        { $inc: { seq: 1 } },
        {
          upsert: true,
          returnDocument: 'after',
          setDefaultsOnInsert: true,
        }
      );
      if (!counterDoc || !Number.isFinite(Number(counterDoc.seq))) {
        throw new Error('Failed to increment quotation sequence counter.');
      }
      return Number(counterDoc.seq);
    } catch (error) {
      const isUpsertRace = error?.code === 11000 && attempt < maxAttempts;
      if (!isUpsertRace) {
        throw error;
      }
    }
  }
  const err = new Error('Unable to allocate a quotation sequence number. Please try again.');
  err.statusCode = 409;
  throw err;
};

const generateQuotationNumber = async (companyId, dateObj, cachedPrefix = null) => {
  const companyPrefix = cachedPrefix || await CompanySetting.getRequiredPrefix(companyId);
  const year = dateObj.getUTCFullYear();
  const counterKey = `quotation:${String(companyId)}:${year}`;
  const seq = await getNextSequence(counterKey);
  const paddedSeq = String(seq).padStart(4, '0');
  return `${companyPrefix}-Q-${year}-${paddedSeq}`;
};

const assertCanMutateQuotation = (user, rawQuotation) => {
  if (!rawQuotation.companyId) {
    if (user.role !== ROLES.SUPER_ADMIN) {
      const err = new Error('Access denied for this company.');
      err.statusCode = 403;
      throw err;
    }
    const err = new Error('Legacy quotation requires company assignment before modification.');
    err.statusCode = 400;
    throw err;
  }
  if (!canAccessCompany(user, rawQuotation.companyId)) {
    const err = new Error('Access denied for this company.');
    err.statusCode = 403;
    throw err;
  }
};

// @desc    Get all Quotations (scoped by authorized company)
// @route   GET /api/quotations
// @access  Private (Quotations View)
export const getQuotations = asyncHandler(async (req, res) => {
  const {
    companyId = '',
    search = '',
    status = '',
    startDate = '',
    endDate = '',
    page,
    limit,
  } = req.query;

  const filter = {};

  if (companyId) {
    await validateCompanyAccess(req.user, companyId);
    filter.companyId = companyId;
  } else if (req.user.role !== ROLES.SUPER_ADMIN) {
    const allowedCompanyIds = (req.user.allowedCompanies || []).map((id) => id._id || id);
    if (allowedCompanyIds.length === 0) {
      if (page !== undefined || limit !== undefined) {
        return res.json({ items: [], total: 0, page: 1, limit: 20, totalPages: 1 });
      }
      return res.json([]);
    }
    filter.companyId = { $in: allowedCompanyIds };
  }

  if (status && status !== 'All' && status !== 'All Status') {
    if (!VALID_QUOTATION_STATUSES.includes(status)) {
      res.status(400);
      throw new Error(`Invalid status filter. Allowed values: ${VALID_QUOTATION_STATUSES.join(', ')}.`);
    }
    filter.status = status;
  }

  if (startDate || endDate) {
    const dateFilter = {};
    if (startDate) {
      dateFilter.$gte = parseStrictDate(startDate, 'Start date', { endOfDay: false });
    }
    if (endDate) {
      dateFilter.$lte = parseStrictDate(endDate, 'End date', { endOfDay: true });
    }
    if (dateFilter.$gte && dateFilter.$lte && dateFilter.$lte < dateFilter.$gte) {
      res.status(400);
      throw new Error('End date cannot be earlier than start date.');
    }
    filter.date = dateFilter;
  }

  const trimmedSearch = typeof search === 'string' ? search.trim() : '';
  if (trimmedSearch) {
    const regex = new RegExp(escapeRegex(trimmedSearch), 'i');
    filter.$or = [
      { quotationNumber: regex },
      { vendor: regex },
      { clientName: regex },
      { clientCompany: regex },
      { clientEmail: regex },
      { clientPhone: regex },
      { customerName: regex },
      { customerEmail: regex },
    ];
  }

  const shouldPaginate = page !== undefined || limit !== undefined;

  if (!shouldPaginate) {
    const docs = await Quotation.find(filter)
      .sort({ date: -1, createdAt: -1 })
      .populate('createdBy', 'name email')
      .populate('companyId', 'companyName prefix gstNumber')
      .populate('customer', 'name companyName email phone gstNumber')
      .lean();

    return res.json(docs.map(normalizeQuotationForResponse));
  }

  const parsedPage = page !== undefined && page !== '' ? Number(page) : 1;
  const parsedLimit = limit !== undefined && limit !== '' ? Number(limit) : 20;

  if (!Number.isInteger(parsedPage) || parsedPage < 1) {
    res.status(400);
    throw new Error('Page must be a positive integer.');
  }
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > MAX_PAGE_SIZE) {
    res.status(400);
    throw new Error(`Limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`);
  }

  const skip = (parsedPage - 1) * parsedLimit;
  const [total, docs] = await Promise.all([
    Quotation.countDocuments(filter),
    Quotation.find(filter)
      .sort({ date: -1, createdAt: -1 })
      .skip(skip)
      .limit(parsedLimit)
      .populate('createdBy', 'name email')
      .populate('companyId', 'companyName prefix gstNumber')
      .populate('customer', 'name companyName email phone gstNumber')
      .lean(),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / parsedLimit));
  return res.json({
    items: docs.map(normalizeQuotationForResponse),
    total,
    page: parsedPage,
    limit: parsedLimit,
    totalPages,
  });
});

// @desc    Get a Quotation by ID
// @route   GET /api/quotations/:id
// @access  Private (Quotations View)
export const getQuotationById = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid quotation ID.');
  }

  const quotation = await Quotation.findById(req.params.id)
    .populate('createdBy', 'name email')
    .populate('companyId', 'companyName prefix gstNumber')
    .populate('customer', 'name companyName email phone gstNumber')
    .lean();

  if (!quotation) {
    res.status(404);
    throw new Error('Quotation not found.');
  }

  const qCompanyId = quotation.companyId?._id || quotation.companyId;
  if (!qCompanyId) {
    if (req.user.role !== ROLES.SUPER_ADMIN) {
      res.status(403);
      throw new Error('Access denied for this company.');
    }
    if (req.query.companyId) {
      await validateCompanyAccess(req.user, req.query.companyId);
      res.status(403);
      throw new Error('Quotation does not belong to the selected company.');
    }
    return res.json(normalizeQuotationForResponse(quotation));
  }

  if (!canAccessCompany(req.user, qCompanyId)) {
    res.status(403);
    throw new Error('Access denied for this company.');
  }

  if (req.query.companyId) {
    await validateCompanyAccess(req.user, req.query.companyId);
    if (String(qCompanyId) !== String(req.query.companyId)) {
      res.status(403);
      throw new Error('Quotation does not belong to the selected company.');
    }
  }

  return res.json(normalizeQuotationForResponse(quotation));
});

// @desc    Create a new Quotation
// @route   POST /api/quotations
// @access  Private (Quotations Create)
export const createQuotation = asyncHandler(async (req, res) => {
  const {
    companyId,
    customer,
    vendor,
    clientName,
    clientCompany,
    clientPhone,
    clientEmail,
    clientAddress,
    clientGst,
    date,
    validUntil,
    status,
    items,
    taxRate,
    discountAmount = 0,
    isInterState = false,
    subject,
    notes,
    terms,
  } = req.body || {};

  await validateCompanyAccess(req.user, companyId);

  if (status !== undefined && status !== 'Draft') {
    res.status(400);
    throw new Error('New quotations must start with Draft status. Use the status endpoint to update status.');
  }

  const cleanClientName = parseOptionalTrimmedString(clientName, 'Client name');
  if (!cleanClientName) {
    res.status(400);
    throw new Error('Client name is required.');
  }

  const cleanClientEmail = parseOptionalEmail(clientEmail);
  const cleanVendor = parseOptionalTrimmedString(vendor, 'Vendor');
  const cleanClientCompany = parseOptionalTrimmedString(clientCompany, 'Client company');
  const cleanClientPhone = parseOptionalTrimmedString(clientPhone, 'Client phone');
  const cleanClientAddress = parseOptionalTrimmedString(clientAddress, 'Client address');
  const rawClientGst = parseOptionalTrimmedString(clientGst, 'Client GSTIN');
  const cleanClientGst = rawClientGst ? rawClientGst.toUpperCase() : undefined;
  const cleanSubject = parseOptionalTrimmedString(subject, 'Subject');
  const cleanNotes = parseOptionalTrimmedString(notes, 'Notes');
  const cleanTerms = parseOptionalTrimmedString(terms, 'Terms');

  const parsedDate = parseStrictDate(date, 'Quotation date');
  const parsedValidUntil = parseStrictDate(validUntil, 'Valid until date');
  if (parsedValidUntil.getTime() < parsedDate.getTime()) {
    res.status(400);
    throw new Error('Valid until date cannot be earlier than quotation date.');
  }

  if (customer !== undefined && customer !== null && customer !== '') {
    await validateCustomerRef(customer, req.user, companyId);
  }

  // Validate item math strictly BEFORE touching the counter sequence
  const computed = computeQuotationTotals({
    items,
    taxRate,
    discountAmount,
    isInterState,
    validate: true,
  });

  // Validate all product references & active status BEFORE touching the counter sequence
  await validateProductRefs(computed.items, req.user, companyId);

  // Resolve and verify company prefix BEFORE consuming a sequence number
  const companyPrefix = await CompanySetting.getRequiredPrefix(companyId);

  const maxRetries = 3;
  let createdQuotation = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const quotationNumber = await generateQuotationNumber(companyId, parsedDate, companyPrefix);
    const quotation = new Quotation({
      quotationNumber,
      companyId,
      ...(customer ? { customer } : {}),
      ...(cleanVendor !== undefined ? { vendor: cleanVendor } : {}),
      clientName: cleanClientName,
      ...(cleanClientCompany !== undefined ? { clientCompany: cleanClientCompany } : {}),
      ...(cleanClientPhone !== undefined ? { clientPhone: cleanClientPhone } : {}),
      ...(cleanClientEmail !== undefined ? { clientEmail: cleanClientEmail } : {}),
      ...(cleanClientAddress !== undefined ? { clientAddress: cleanClientAddress } : {}),
      ...(cleanClientGst !== undefined ? { clientGst: cleanClientGst } : {}),
      date: parsedDate,
      validUntil: parsedValidUntil,
      status: 'Draft',
      items: computed.items,
      taxRate: computed.taxRate,
      isInterState: computed.isInterState,
      subtotal: computed.subtotal,
      discountAmount: computed.discountAmount,
      taxableAmount: computed.taxableAmount,
      gstTotal: computed.gstTotal,
      cgstAmount: computed.cgstAmount,
      sgstAmount: computed.sgstAmount,
      igstAmount: computed.igstAmount,
      grandTotal: computed.grandTotal,
      amount: computed.amount,
      amountInWords: computed.amountInWords,
      ...(cleanSubject !== undefined ? { subject: cleanSubject } : {}),
      ...(cleanNotes !== undefined ? { notes: cleanNotes } : {}),
      ...(cleanTerms !== undefined ? { terms: cleanTerms } : {}),
      createdBy: req.user._id,
    });

    try {
      createdQuotation = await quotation.save();
      break;
    } catch (saveError) {
      const isDuplicateNumber =
        saveError?.code === 11000 &&
        (!saveError.keyPattern || Boolean(saveError.keyPattern.quotationNumber));
      if (!isDuplicateNumber) {
        throw saveError;
      }
      if (attempt === maxRetries) {
        res.status(409);
        throw new Error('Unable to generate a unique quotation number. Please try again.');
      }
    }
  }

  return res.status(201).json(normalizeQuotationForResponse(createdQuotation));
});

// @desc    Update an existing Quotation
// @route   PUT /api/quotations/:id
// @access  Private (Quotations Edit)
export const updateQuotation = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid quotation ID.');
  }

  const rawQuotation = await Quotation.findById(req.params.id).lean();
  if (!rawQuotation) {
    res.status(404);
    throw new Error('Quotation not found.');
  }

  assertCanMutateQuotation(req.user, rawQuotation);

  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const {
    companyId,
    quotationNumber,
    createdBy,
    status,
    customer,
    vendor,
    clientName,
    clientCompany,
    clientPhone,
    clientEmail,
    clientAddress,
    clientGst,
    date,
    validUntil,
    items,
    taxRate,
    discountAmount,
    isInterState,
    subject,
    notes,
    terms,
  } = body;

  if (
    companyId !== undefined &&
    String(companyId) !== '' &&
    String(companyId) !== String(rawQuotation.companyId)
  ) {
    res.status(400);
    throw new Error('A quotation cannot be moved to another company.');
  }
  if (
    quotationNumber !== undefined &&
    String(quotationNumber).trim() !== '' &&
    String(quotationNumber).trim() !== String(rawQuotation.quotationNumber)
  ) {
    res.status(400);
    throw new Error('Quotation number cannot be changed.');
  }
  if (
    createdBy !== undefined &&
    String(createdBy) !== '' &&
    String(createdBy) !== String(rawQuotation.createdBy || '')
  ) {
    res.status(400);
    throw new Error('Quotation creator cannot be changed.');
  }
  if (status !== undefined && status !== rawQuotation.status) {
    res.status(400);
    throw new Error('Use the status endpoint to change quotation status.');
  }

  if (!EDITABLE_QUOTATION_STATUSES.includes(rawQuotation.status)) {
    res.status(400);
    throw new Error(`Quotations with status "${rawQuotation.status}" cannot be edited.`);
  }

  const updateSet = {};
  const updateUnset = {};

  if (customer !== undefined) {
    if (customer === null || customer === '') {
      updateUnset.customer = '';
    } else {
      await validateCustomerRef(customer, req.user, rawQuotation.companyId);
      updateSet.customer = customer;
    }
  }

  if (clientName !== undefined) {
    const cleanClientName = parseOptionalTrimmedString(clientName, 'Client name');
    if (!cleanClientName) {
      res.status(400);
      throw new Error('Client name is required.');
    }
    updateSet.clientName = cleanClientName;
  }

  if (clientEmail !== undefined) {
    updateSet.clientEmail = parseOptionalEmail(clientEmail);
  }
  if (vendor !== undefined) {
    updateSet.vendor = parseOptionalTrimmedString(vendor, 'Vendor');
  }
  if (clientCompany !== undefined) {
    updateSet.clientCompany = parseOptionalTrimmedString(clientCompany, 'Client company');
  }
  if (clientPhone !== undefined) {
    updateSet.clientPhone = parseOptionalTrimmedString(clientPhone, 'Client phone');
  }
  if (clientAddress !== undefined) {
    updateSet.clientAddress = parseOptionalTrimmedString(clientAddress, 'Client address');
  }
  if (clientGst !== undefined) {
    const rawGst = parseOptionalTrimmedString(clientGst, 'Client GSTIN');
    updateSet.clientGst = rawGst ? rawGst.toUpperCase() : '';
  }
  if (subject !== undefined) {
    updateSet.subject = parseOptionalTrimmedString(subject, 'Subject');
  }
  if (notes !== undefined) {
    updateSet.notes = parseOptionalTrimmedString(notes, 'Notes');
  }
  if (terms !== undefined) {
    updateSet.terms = parseOptionalTrimmedString(terms, 'Terms');
  }

  const effectiveDate = date !== undefined
    ? parseStrictDate(date, 'Quotation date')
    : new Date(rawQuotation.date);
  const effectiveValidUntil = validUntil !== undefined
    ? parseStrictDate(validUntil, 'Valid until date')
    : new Date(rawQuotation.validUntil);

  if (Number.isNaN(effectiveDate.getTime()) || Number.isNaN(effectiveValidUntil.getTime())) {
    res.status(400);
    throw new Error('Quotation date and valid until date must be valid.');
  }
  if (effectiveValidUntil.getTime() < effectiveDate.getTime()) {
    res.status(400);
    throw new Error('Valid until date cannot be earlier than quotation date.');
  }
  if (date !== undefined) updateSet.date = effectiveDate;
  if (validUntil !== undefined) updateSet.validUntil = effectiveValidUntil;

  const financialFieldsProvided =
    items !== undefined ||
    discountAmount !== undefined ||
    isInterState !== undefined ||
    taxRate !== undefined;

  if (financialFieldsProvided) {
    const existingProductIds = new Set(
      (rawQuotation.items || [])
        .map((it) => (it?.productRef ? String(it.productRef) : ''))
        .filter(Boolean)
    );

    const nextItems = items !== undefined ? items : (rawQuotation.items || []);
    const nextDiscount = discountAmount !== undefined ? discountAmount : (rawQuotation.discountAmount ?? 0);
    const nextIsInterState = isInterState !== undefined ? isInterState : Boolean(rawQuotation.isInterState);
    const nextTaxRate = taxRate !== undefined ? taxRate : rawQuotation.taxRate;

    const computed = computeQuotationTotals({
      items: nextItems,
      taxRate: nextTaxRate,
      discountAmount: nextDiscount,
      isInterState: nextIsInterState,
      validate: true,
    });

    await validateProductRefs(computed.items, req.user, rawQuotation.companyId, existingProductIds);

    updateSet.items = computed.items;
    updateSet.taxRate = computed.taxRate;
    updateSet.isInterState = computed.isInterState;
    updateSet.subtotal = computed.subtotal;
    updateSet.discountAmount = computed.discountAmount;
    updateSet.taxableAmount = computed.taxableAmount;
    updateSet.gstTotal = computed.gstTotal;
    updateSet.cgstAmount = computed.cgstAmount;
    updateSet.sgstAmount = computed.sgstAmount;
    updateSet.igstAmount = computed.igstAmount;
    updateSet.grandTotal = computed.grandTotal;
    updateSet.amount = computed.amount;
    updateSet.amountInWords = computed.amountInWords;
  }

  const updateOps = {};
  if (Object.keys(updateSet).length > 0) updateOps.$set = updateSet;
  if (Object.keys(updateUnset).length > 0) updateOps.$unset = updateUnset;

  if (Object.keys(updateOps).length === 0) {
    return res.json(normalizeQuotationForResponse(rawQuotation));
  }

  const updated = await Quotation.findByIdAndUpdate(
    rawQuotation._id,
    updateOps,
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    res.status(404);
    throw new Error('Quotation not found.');
  }

  return res.json(normalizeQuotationForResponse(updated));
});

// @desc    Update Quotation status
// @route   PATCH /api/quotations/:id/status
// @access  Private (Quotations Edit)
export const updateQuotationStatus = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid quotation ID.');
  }

  const { status, rejectionReason } = req.body || {};

  if (typeof status !== 'string' || !VALID_QUOTATION_STATUSES.includes(status)) {
    res.status(400);
    throw new Error(`Invalid status. Allowed values: ${VALID_QUOTATION_STATUSES.join(', ')}.`);
  }

  const rawQuotation = await Quotation.findById(req.params.id).lean();
  if (!rawQuotation) {
    res.status(404);
    throw new Error('Quotation not found.');
  }

  assertCanMutateQuotation(req.user, rawQuotation);

  if (rawQuotation.status === status) {
    return res.json(normalizeQuotationForResponse(rawQuotation));
  }

  const allowedNext = ALLOWED_QUOTATION_TRANSITIONS[rawQuotation.status] || [];
  if (!allowedNext.includes(status)) {
    if (status === 'Converted') {
      res.status(400);
      throw new Error('Manual transition to Converted is not allowed. Use the invoice conversion workflow.');
    }
    res.status(400);
    throw new Error(`Cannot change quotation status from "${rawQuotation.status}" to "${status}".`);
  }

  const updateSet = { status };
  if (status === 'Accepted') {
    updateSet.acceptedAt = new Date();
  } else if (status === 'Rejected') {
    updateSet.rejectedAt = new Date();
    if (rejectionReason !== undefined) {
      const cleanReason = parseOptionalTrimmedString(rejectionReason, 'Rejection reason');
      if (cleanReason.length > MAX_REJECTION_REASON_LENGTH) {
        res.status(400);
        throw new Error(`Rejection reason cannot exceed ${MAX_REJECTION_REASON_LENGTH} characters.`);
      }
      updateSet.rejectionReason = cleanReason;
    }
  }

  const updated = await Quotation.findByIdAndUpdate(
    rawQuotation._id,
    { $set: updateSet },
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    res.status(404);
    throw new Error('Quotation not found.');
  }

  return res.json(normalizeQuotationForResponse(updated));
});

// @desc    Delete a Quotation
// @route   DELETE /api/quotations/:id
// @access  Private (Quotations Delete)
export const deleteQuotation = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    res.status(400);
    throw new Error('Invalid quotation ID.');
  }

  const rawQuotation = await Quotation.findById(req.params.id).lean();
  if (!rawQuotation) {
    res.status(404);
    throw new Error('Quotation not found.');
  }

  assertCanMutateQuotation(req.user, rawQuotation);

  if (rawQuotation.status === 'Converted' || rawQuotation.convertedInvoiceRef) {
    res.status(400);
    throw new Error('Cannot delete a quotation that has been converted to an invoice.');
  }

  await Quotation.deleteOne({ _id: rawQuotation._id, companyId: rawQuotation.companyId });
  return res.json({ message: 'Quotation removed successfully' });
});
