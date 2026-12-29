import mongoose from 'mongoose';
import Customer from '../../models/Customer.js';
import SaleInvoice from '../../models/SaleInvoice.js';
import Quotation from '../../models/Quotation.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';
import { computeCustomerDetailsSummary } from '../../utils/calculations.js';

const trimString = (val) => (typeof val === 'string' ? val.trim() : '');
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

    const customerExists = await Customer.findOne({
      companyId,
      name: new RegExp(`^${escapeRegex(cleanName)}$`, 'i'),
    });
    if (customerExists) {
      return res.status(400).json({ message: 'Customer with this name already exists for this company' });
    }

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
      gstNumber: trimString(gstNumber),
      panNumber: trimString(panNumber),
      paymentTerms: trimString(paymentTerms),
      bankName: trimString(bankName),
      accountNumber: trimString(accountNumber),
      ifscCode: trimString(ifscCode),
      accountHolderName: trimString(accountHolderName),
      notes: trimString(notes),
      companyId,
      createdBy: req.user?._id,
    });

    const createdCustomer = await customer.save();
    return res.status(201).json(createdCustomer);
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ message: 'Customer with this name already exists for this company' });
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
        { email: regex },
        { phone: regex },
        { category: regex },
        { city: regex },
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

    const [saleInvoices, quotations] = await Promise.all([
      SaleInvoice.find({ companyId: effectiveCompanyId })
        .populate('companyId')
        .sort({ invoiceDate: -1, createdAt: -1 }),
      Quotation.find({ companyId: effectiveCompanyId })
        .populate('companyId')
        .sort({ date: -1, createdAt: -1 }),
    ]);

    return res.json(
      computeCustomerDetailsSummary({
        customer,
        saleInvoices,
        quotations,
        companyId: effectiveCompanyId,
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

    if (req.body.name !== undefined) {
      const cleanName = trimString(req.body.name);
      if (!cleanName) {
        return res.status(400).json({ message: 'Customer name is required' });
      }
      if (cleanName !== customer.name) {
        const duplicate = await Customer.findOne({
          companyId: customer.companyId,
          name: new RegExp(`^${escapeRegex(cleanName)}$`, 'i'),
          _id: { $ne: customer._id },
        });
        if (duplicate) {
          return res.status(400).json({ message: 'Customer with this name already exists for this company' });
        }
      }
      customer.name = cleanName;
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
      'gstNumber',
      'panNumber',
      'paymentTerms',
      'bankName',
      'accountNumber',
      'ifscCode',
      'accountHolderName',
      'notes',
    ];

    for (const field of stringFields) {
      if (req.body[field] !== undefined) {
        customer[field] = trimString(req.body[field]);
      }
    }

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
      return res.status(400).json({ message: 'Customer with this name already exists for this company' });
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

    const invoiceOrConditions = [{ customer: customer._id }];
    if (customer.email) {
      invoiceOrConditions.push({ customerEmail: new RegExp(`^${escapeRegex(customer.email)}$`, 'i') });
    }
    if (customer.name) {
      invoiceOrConditions.push({ customerName: new RegExp(`^${escapeRegex(customer.name)}$`, 'i') });
    }

    const quotationOrConditions = [];
    if (customer.email) {
      quotationOrConditions.push({ clientEmail: new RegExp(`^${escapeRegex(customer.email)}$`, 'i') });
    }
    if (customer.name) {
      quotationOrConditions.push({ clientName: new RegExp(`^${escapeRegex(customer.name)}$`, 'i') });
    }

    const [hasInvoice, hasQuotation] = await Promise.all([
      SaleInvoice.exists({
        companyId: customer.companyId,
        $or: invoiceOrConditions,
      }),
      quotationOrConditions.length > 0
        ? Quotation.exists({
            companyId: customer.companyId,
            $or: quotationOrConditions,
          })
        : Promise.resolve(null),
    ]);

    if (hasInvoice || hasQuotation) {
      return res.status(400).json({
        message: 'Cannot delete customer with linked sales invoices or quotations.',
      });
    }

    await customer.deleteOne();
    return res.json({ message: 'Customer removed successfully' });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};
