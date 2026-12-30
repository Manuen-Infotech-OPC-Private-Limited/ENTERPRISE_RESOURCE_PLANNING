import mongoose from 'mongoose';
import Customer from '../../models/Customer.js';
import SaleInvoice from '../../models/SaleInvoice.js';
import Quotation from '../../models/Quotation.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';
import { computeCustomerDetailsSummary } from '../../utils/calculations.js';

const trimString = (val) => (typeof val === 'string' ? val.trim() : '');
const escapeRegex = (val) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const INDIAN_PHONE_REGEX = /^(?:\+91|91|0)?[6-9]\d{9}$/;
const INTL_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;
const INDIAN_PINCODE_REGEX = /^[1-9]\d{5}$/;
const ACCOUNT_NUMBER_REGEX = /^[A-Za-z0-9\-\s]{6,34}$/;

const PREFERRED_PAYMENT_METHODS = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Credit Card',
  'Debit Card',
  'Cheque',
  'Other',
];

const MAX_LENGTHS = {
  name: 150,
  companyName: 150,
  contactPerson: 100,
  address: 300,
  notes: 1000,
};

const isIndiaCountry = (country = '') => {
  const normalized = trimString(country).toLowerCase();
  return !normalized || ['india', 'in', 'bharat'].includes(normalized);
};

const throwBadRequest = (message) => {
  const err = new Error(message);
  err.statusCode = 400;
  throw err;
};

const validateCustomerFields = ({
  name,
  companyName,
  contactPerson,
  address,
  notes,
  email,
  gstNumber,
  panNumber,
  ifscCode,
  accountNumber,
  phone,
  pincode,
  country,
  preferredPaymentMethod,
  requireEmail = false,
}) => {
  if (name !== undefined && trimString(name).length > MAX_LENGTHS.name) {
    throwBadRequest(`Customer name cannot exceed ${MAX_LENGTHS.name} characters.`);
  }
  if (companyName !== undefined && trimString(companyName).length > MAX_LENGTHS.companyName) {
    throwBadRequest(`Company name cannot exceed ${MAX_LENGTHS.companyName} characters.`);
  }
  if (contactPerson !== undefined && trimString(contactPerson).length > MAX_LENGTHS.contactPerson) {
    throwBadRequest(`Contact person cannot exceed ${MAX_LENGTHS.contactPerson} characters.`);
  }
  if (address !== undefined && trimString(address).length > MAX_LENGTHS.address) {
    throwBadRequest(`Address cannot exceed ${MAX_LENGTHS.address} characters.`);
  }
  if (notes !== undefined && trimString(notes).length > MAX_LENGTHS.notes) {
    throwBadRequest(`Notes cannot exceed ${MAX_LENGTHS.notes} characters.`);
  }

  if (email !== undefined || requireEmail) {
    const cleanEmail = trimString(email).toLowerCase();
    if (!cleanEmail) {
      throwBadRequest('Customer email is required.');
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      throwBadRequest('Please provide a valid email address.');
    }
  }

  if (gstNumber !== undefined && trimString(gstNumber) !== '') {
    if (!GSTIN_REGEX.test(trimString(gstNumber).toUpperCase())) {
      throwBadRequest('Invalid GSTIN format. Expected 15-character Indian GSTIN (e.g. 27ABCDE1234F1Z5).');
    }
  }

  if (panNumber !== undefined && trimString(panNumber) !== '') {
    if (!PAN_REGEX.test(trimString(panNumber).toUpperCase())) {
      throwBadRequest('Invalid PAN format. Expected 10-character Indian PAN (e.g. ABCDE1234F).');
    }
  }

  if (ifscCode !== undefined && trimString(ifscCode) !== '') {
    if (!IFSC_REGEX.test(trimString(ifscCode).toUpperCase())) {
      throwBadRequest('Invalid IFSC code format. Expected 11-character Indian IFSC (e.g. HDFC0000104).');
    }
  }

  if (accountNumber !== undefined && trimString(accountNumber) !== '') {
    if (!ACCOUNT_NUMBER_REGEX.test(trimString(accountNumber))) {
      throwBadRequest('Invalid bank account number. Expected 6 to 34 alphanumeric characters.');
    }
  }

  if (phone !== undefined && trimString(phone) !== '') {
    const compact = trimString(phone).replace(/[\s\-()]/g, '');
    if (!INDIAN_PHONE_REGEX.test(compact) && !INTL_PHONE_REGEX.test(compact)) {
      throwBadRequest('Invalid phone number format.');
    }
  }

  if (pincode !== undefined && trimString(pincode) !== '') {
    if (isIndiaCountry(country) && !INDIAN_PINCODE_REGEX.test(trimString(pincode))) {
      throwBadRequest('Invalid pincode. Expected a 6-digit Indian pincode.');
    }
  }

  if (preferredPaymentMethod !== undefined && trimString(preferredPaymentMethod) !== '') {
    if (!PREFERRED_PAYMENT_METHODS.includes(trimString(preferredPaymentMethod))) {
      throwBadRequest(`Invalid preferred payment method. Allowed values: ${PREFERRED_PAYMENT_METHODS.join(', ')}.`);
    }
  }
};

const checkDuplicateGstin = async (companyId, gstNumber, excludeCustomerId = null) => {
  const cleanGstin = trimString(gstNumber).toUpperCase();
  if (!cleanGstin) return;
  const query = {
    companyId,
    gstNumber: new RegExp(`^${escapeRegex(cleanGstin)}$`, 'i'),
  };
  if (excludeCustomerId) {
    query._id = { $ne: excludeCustomerId };
  }
  const existing = await Customer.findOne(query).select('_id');
  if (existing) {
    throwBadRequest(`A customer with GSTIN "${cleanGstin}" already exists for this company.`);
  }
};

const isCustomerEmailUniqueInCompany = async (customer) => {
  const cleanEmail = trimString(customer?.email);
  if (!cleanEmail) return false;
  const count = await Customer.countDocuments({
    companyId: customer.companyId,
    email: new RegExp(`^\\s*${escapeRegex(cleanEmail)}\\s*$`, 'i'),
  });
  return count === 1;
};

const isCustomerNameUniqueInCompany = async (customer) => {
  const cleanName = trimString(customer?.name);
  if (!cleanName) return false;
  const count = await Customer.countDocuments({
    companyId: customer.companyId,
    name: new RegExp(`^\\s*${escapeRegex(cleanName)}\\s*$`, 'i'),
  });
  return count === 1;
};

const getCustomerFallbackFlags = async (customer) => {
  const [allowEmailFallback, allowNameFallback] = await Promise.all([
    isCustomerEmailUniqueInCompany(customer),
    isCustomerNameUniqueInCompany(customer),
  ]);
  return { allowEmailFallback, allowNameFallback };
};

const buildCustomerInvoiceFilter = (customer, { allowEmailFallback = false, allowNameFallback = false } = {}) => {
  const legacyConditions = [];
  const cleanEmail = trimString(customer?.email);
  const cleanName = trimString(customer?.name);

  if (allowEmailFallback && cleanEmail) {
    legacyConditions.push({
      $and: [
        { $or: [{ customer: { $exists: false } }, { customer: null }] },
        { customerEmail: new RegExp(`^\\s*${escapeRegex(cleanEmail)}\\s*$`, 'i') },
      ],
    });
  }

  if (allowNameFallback && cleanName) {
    legacyConditions.push({
      $and: [
        { $or: [{ customer: { $exists: false } }, { customer: null }] },
        {
          $or: [
            { customerEmail: { $exists: false } },
            { customerEmail: null },
            { customerEmail: '' },
            { customerEmail: /^\s*$/ },
          ],
        },
        { customerName: new RegExp(`^\\s*${escapeRegex(cleanName)}\\s*$`, 'i') },
      ],
    });
  }

  return {
    companyId: customer.companyId,
    $or: [{ customer: customer._id }, ...legacyConditions],
  };
};

const buildCustomerQuotationFilter = (customer, { allowEmailFallback = false, allowNameFallback = false } = {}) => {
  const orConditions = [];
  const cleanEmail = trimString(customer?.email);
  const cleanName = trimString(customer?.name);

  if (allowEmailFallback && cleanEmail) {
    orConditions.push({ clientEmail: new RegExp(`^\\s*${escapeRegex(cleanEmail)}\\s*$`, 'i') });
  }

  if (allowNameFallback && cleanName) {
    orConditions.push({
      $and: [
        {
          $or: [
            { clientEmail: { $exists: false } },
            { clientEmail: null },
            { clientEmail: '' },
            { clientEmail: /^\s*$/ },
          ],
        },
        { clientName: new RegExp(`^\\s*${escapeRegex(cleanName)}\\s*$`, 'i') },
      ],
    });
  }

  if (orConditions.length === 0) return null;
  return {
    companyId: customer.companyId,
    $or: orConditions,
  };
};

const buildAmbiguousLegacyInvoiceFilter = (customer, { allowEmailFallback = false, allowNameFallback = false } = {}) => {
  const orConditions = [];
  const cleanEmail = trimString(customer?.email);
  const cleanName = trimString(customer?.name);

  if (!allowEmailFallback && cleanEmail) {
    orConditions.push({
      $and: [
        { $or: [{ customer: { $exists: false } }, { customer: null }] },
        { customerEmail: new RegExp(`^\\s*${escapeRegex(cleanEmail)}\\s*$`, 'i') },
      ],
    });
  }

  if (!allowNameFallback && cleanName) {
    orConditions.push({
      $and: [
        { $or: [{ customer: { $exists: false } }, { customer: null }] },
        {
          $or: [
            { customerEmail: { $exists: false } },
            { customerEmail: null },
            { customerEmail: '' },
            { customerEmail: /^\s*$/ },
          ],
        },
        { customerName: new RegExp(`^\\s*${escapeRegex(cleanName)}\\s*$`, 'i') },
      ],
    });
  }

  if (orConditions.length === 0) return null;
  return {
    companyId: customer.companyId,
    $or: orConditions,
  };
};

const buildAmbiguousLegacyQuotationFilter = (customer, { allowEmailFallback = false, allowNameFallback = false } = {}) => {
  const orConditions = [];
  const cleanEmail = trimString(customer?.email);
  const cleanName = trimString(customer?.name);

  if (!allowEmailFallback && cleanEmail) {
    orConditions.push({ clientEmail: new RegExp(`^\\s*${escapeRegex(cleanEmail)}\\s*$`, 'i') });
  }

  if (!allowNameFallback && cleanName) {
    orConditions.push({
      $and: [
        {
          $or: [
            { clientEmail: { $exists: false } },
            { clientEmail: null },
            { clientEmail: '' },
            { clientEmail: /^\s*$/ },
          ],
        },
        { clientName: new RegExp(`^\\s*${escapeRegex(cleanName)}\\s*$`, 'i') },
      ],
    });
  }

  if (orConditions.length === 0) return null;
  return {
    companyId: customer.companyId,
    $or: orConditions,
  };
};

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

// @desc    Register a new customer
// @route   POST /api/customers
// @access  Private (Sales Create)
export const createCustomer = async (req, res) => {
  try {
    const {
      name,
      companyName,
      category,
      contactPerson,
      email,
      phone,
      address,
      country,
      state,
      city,
      pincode,
      gstNumber,
      panNumber,
      paymentTerms,
      preferredPaymentMethod,
      bankName,
      accountNumber,
      ifscCode,
      accountHolderName,
      notes,
      companyId,
    } = req.body;

    await validateCompanyAccess(req.user, companyId);

    const cleanName = trimString(name);
    const cleanEmail = trimString(email).toLowerCase();

    if (!cleanName || !cleanEmail) {
      return res.status(400).json({ message: 'Customer name and email are required' });
    }

    validateCustomerFields({
      name,
      companyName,
      contactPerson,
      address,
      notes,
      email,
      gstNumber,
      panNumber,
      ifscCode,
      accountNumber,
      phone,
      pincode,
      country,
      preferredPaymentMethod,
      requireEmail: true,
    });

    await checkDuplicateGstin(companyId, gstNumber);

    const customer = new Customer({
      name: cleanName,
      companyName: trimString(companyName),
      category: trimString(category),
      contactPerson: trimString(contactPerson),
      email: cleanEmail,
      phone: trimString(phone),
      address: trimString(address),
      country: trimString(country),
      state: trimString(state),
      city: trimString(city),
      pincode: trimString(pincode),
      gstNumber: trimString(gstNumber).toUpperCase(),
      panNumber: trimString(panNumber).toUpperCase(),
      paymentTerms: trimString(paymentTerms),
      preferredPaymentMethod: trimString(preferredPaymentMethod),
      bankName: trimString(bankName),
      accountNumber: trimString(accountNumber),
      ifscCode: trimString(ifscCode).toUpperCase(),
      accountHolderName: trimString(accountHolderName),
      notes: trimString(notes),
      companyId,
      createdBy: req.user?._id,
    });

    const createdCustomer = await customer.save();
    return res.status(201).json(createdCustomer);
  } catch (error) {
    if (error.code === 11000) {
      if (error.keyPattern?.gstNumber) {
        return res.status(400).json({ message: 'A customer with this GSTIN already exists for this company.' });
      }
      if (error.keyPattern?.name) {
        return res.status(409).json({
          message: 'Obsolete unique customer name index (companyId_1_name_1) is still active in the database. Remove that index to allow duplicate customer names.',
        });
      }
      return res.status(400).json({ message: 'Duplicate customer record detected.' });
    }
    return res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500)).json({ message: error.message });
  }
};

// @desc    Get all customers (scoped by authorized company)
// @route   GET /api/customers
// @access  Private (Sales View)
export const getCustomers = async (req, res) => {
  try {
    const { companyId, search } = req.query;
    let filter = {};

    if (companyId) {
      await validateCompanyAccess(req.user, companyId);
      filter.companyId = companyId;
    } else if (req.user.role !== ROLES.SUPER_ADMIN) {
      const allowedCompanyIds = (req.user.allowedCompanies || []).map((id) => id._id || id);
      if (allowedCompanyIds.length === 0) {
        return res.json([]);
      }
      filter.companyId = { $in: allowedCompanyIds };
    }

    const q = trimString(search);
    if (q) {
      const regex = new RegExp(escapeRegex(q), 'i');
      filter.$or = [
        { name: regex },
        { companyName: regex },
        { contactPerson: regex },
        { email: regex },
        { phone: regex },
        { gstNumber: regex },
        { panNumber: regex },
        { category: regex },
        { city: regex },
        { state: regex },
      ];
    }

    const customers = await Customer.find(filter).sort({ createdAt: -1 });
    return res.json(customers);
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get customer by ID
// @route   GET /api/customers/:id
// @access  Private (Sales View)
export const getCustomerById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid customer ID' });
    }

    const customer = await Customer.findById(req.params.id);
    if (!customer) {
      return res.status(404).json({ message: 'Customer not found' });
    }
    if (!canAccessCompany(req.user, customer.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }
    if (req.query.companyId) {
      await validateCompanyAccess(req.user, req.query.companyId);
      if (String(customer.companyId) !== String(req.query.companyId)) {
        return res.status(403).json({ message: 'Customer does not belong to the selected company.' });
      }
    }

    return res.json(customer);
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get full customer details and all related sales invoices / quotations
// @route   GET /api/customers/:id/details
// @access  Private (Sales View)
export const getCustomerDetails = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid customer ID' });
    }

    const { companyId = '' } = req.query;
    const customer = await Customer.findById(req.params.id);
    if (!customer) {
      return res.status(404).json({ message: 'Customer not found' });
    }
    if (!canAccessCompany(req.user, customer.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }
    if (companyId) {
      await validateCompanyAccess(req.user, companyId);
      if (String(customer.companyId) !== String(companyId)) {
        return res.status(403).json({ message: 'Customer does not belong to the selected company.' });
      }
    }

    const effectiveCompanyId = customer.companyId;
    const fallbackFlags = await getCustomerFallbackFlags(customer);
    const invoiceFilter = buildCustomerInvoiceFilter(customer, fallbackFlags);
    const quotationFilter = buildCustomerQuotationFilter(customer, fallbackFlags);

    const [saleInvoices, quotations] = await Promise.all([
      SaleInvoice.find(invoiceFilter)
        .select('invoiceNumber invoiceDate createdAt customer customerName customerEmail customerCompany items discountAmount taxAmount totalAmount amountPaid amountDue paymentStatus payments companyId')
        .sort({ invoiceDate: -1, createdAt: -1 }),
      quotationFilter
        ? Quotation.find(quotationFilter)
            .select('quotationNumber date createdAt clientName clientEmail grandTotal status companyId')
            .sort({ date: -1, createdAt: -1 })
        : Promise.resolve([]),
    ]);

    return res.json(
      computeCustomerDetailsSummary({
        customer,
        saleInvoices,
        quotations,
        companyId: effectiveCompanyId,
        allowEmailFallback: fallbackFlags.allowEmailFallback,
        allowNameFallback: fallbackFlags.allowNameFallback,
      })
    );
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Update a customer
// @route   PUT /api/customers/:id
// @access  Private (Sales Edit)
export const updateCustomer = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid customer ID' });
    }

    const customer = await Customer.findById(req.params.id);
    if (!customer) {
      return res.status(404).json({ message: 'Customer not found' });
    }
    if (!canAccessCompany(req.user, customer.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    if (
      req.body.companyId !== undefined &&
      String(req.body.companyId) !== '' &&
      String(req.body.companyId) !== String(customer.companyId)
    ) {
      return res.status(400).json({ message: 'A customer cannot be moved to another company.' });
    }

    validateCustomerFields({
      name: req.body.name,
      companyName: req.body.companyName,
      contactPerson: req.body.contactPerson,
      address: req.body.address,
      notes: req.body.notes,
      email: req.body.email,
      gstNumber: req.body.gstNumber,
      panNumber: req.body.panNumber,
      ifscCode: req.body.ifscCode,
      accountNumber: req.body.accountNumber,
      phone: req.body.phone,
      pincode: req.body.pincode,
      country: req.body.country !== undefined ? req.body.country : customer.country,
      preferredPaymentMethod: req.body.preferredPaymentMethod,
      requireEmail: false,
    });

    if (req.body.name !== undefined) {
      const cleanName = trimString(req.body.name);
      if (!cleanName) {
        return res.status(400).json({ message: 'Customer name is required' });
      }
      customer.name = cleanName;
    }

    if (req.body.gstNumber !== undefined) {
      await checkDuplicateGstin(customer.companyId, req.body.gstNumber, customer._id);
    }

    const stringFields = [
      'companyName',
      'category',
      'contactPerson',
      'phone',
      'address',
      'country',
      'state',
      'city',
      'pincode',
      'paymentTerms',
      'preferredPaymentMethod',
      'bankName',
      'accountNumber',
      'accountHolderName',
      'notes',
    ];

    for (const field of stringFields) {
      if (req.body[field] !== undefined) {
        customer[field] = trimString(req.body[field]);
      }
    }

    if (req.body.gstNumber !== undefined) customer.gstNumber = trimString(req.body.gstNumber).toUpperCase();
    if (req.body.panNumber !== undefined) customer.panNumber = trimString(req.body.panNumber).toUpperCase();
    if (req.body.ifscCode !== undefined) customer.ifscCode = trimString(req.body.ifscCode).toUpperCase();

    if (req.body.email !== undefined) {
      const cleanEmail = trimString(req.body.email).toLowerCase();
      if (!cleanEmail) {
        return res.status(400).json({ message: 'Customer email is required' });
      }
      customer.email = cleanEmail;
    }

    const updatedCustomer = await customer.save();
    return res.json(updatedCustomer);
  } catch (error) {
    if (error.code === 11000) {
      if (error.keyPattern?.gstNumber) {
        return res.status(400).json({ message: 'A customer with this GSTIN already exists for this company.' });
      }
      if (error.keyPattern?.name) {
        return res.status(409).json({
          message: 'Obsolete unique customer name index (companyId_1_name_1) is still active in the database. Remove that index to allow duplicate customer names.',
        });
      }
      return res.status(400).json({ message: 'Duplicate customer record detected.' });
    }
    return res.status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500)).json({ message: error.message });
  }
};

// @desc    Delete a customer
// @route   DELETE /api/customers/:id
// @access  Private (Sales Delete)
export const deleteCustomer = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid customer ID' });
    }

    const customer = await Customer.findById(req.params.id);
    if (!customer) {
      return res.status(404).json({ message: 'Customer not found' });
    }
    if (!canAccessCompany(req.user, customer.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    const fallbackFlags = await getCustomerFallbackFlags(customer);
    const invoiceFilter = buildCustomerInvoiceFilter(customer, fallbackFlags);
    const quotationFilter = buildCustomerQuotationFilter(customer, fallbackFlags);
    const ambiguousInvoiceFilter = buildAmbiguousLegacyInvoiceFilter(customer, fallbackFlags);
    const ambiguousQuotationFilter = buildAmbiguousLegacyQuotationFilter(customer, fallbackFlags);

    const [hasInvoice, hasQuotation, hasAmbiguousInvoice, hasAmbiguousQuotation] = await Promise.all([
      SaleInvoice.exists(invoiceFilter),
      quotationFilter ? Quotation.exists(quotationFilter) : Promise.resolve(null),
      ambiguousInvoiceFilter ? SaleInvoice.exists(ambiguousInvoiceFilter) : Promise.resolve(null),
      ambiguousQuotationFilter ? Quotation.exists(ambiguousQuotationFilter) : Promise.resolve(null),
    ]);

    if (hasInvoice || hasQuotation) {
      return res.status(400).json({
        message: 'Cannot delete customer with linked sales invoices or quotations.',
      });
    }

    if (hasAmbiguousInvoice || hasAmbiguousQuotation) {
      return res.status(400).json({
        message: 'Cannot safely delete customer because unlinked historical sales invoices or quotations match an ambiguous email or name. Please review historical customer associations first.',
      });
    }

    await customer.deleteOne();
    return res.json({ message: 'Customer removed successfully' });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};
