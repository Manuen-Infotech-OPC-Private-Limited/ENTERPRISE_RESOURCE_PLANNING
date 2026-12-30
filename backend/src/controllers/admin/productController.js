import mongoose from 'mongoose';
import Product from '../../models/Product.js';
import CompanySetting from '../../models/CompanySetting.js';
import { ROLES } from '../../superAdmin/permissions.js';

const APPROVED_CATEGORIES = [
  'Website Development',
  'Mobile App Development',
  'Software Development',
  'SaaS Services',
  'API Services',
  'Maintenance Services',
];

const trimString = (val) => (typeof val === 'string' ? val.trim() : '');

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

const HSN_SAC_REGEX = /^\d{4,8}$/;
const MAX_UNIT_LENGTH = 30;

const parseStrictNonNegativePrice = (rawPrice) => {
  if (rawPrice === undefined || rawPrice === null || rawPrice === '') {
    const err = new Error('Service price is required.');
    err.statusCode = 400;
    throw err;
  }
  const parsed = typeof rawPrice === 'number' ? rawPrice : Number(String(rawPrice).trim());
  if (!Number.isFinite(parsed) || parsed < 0) {
    const err = new Error('Service price must be a finite, non-negative number.');
    err.statusCode = 400;
    throw err;
  }
  return parsed;
};

const parseOptionalTaxRate = (rawTaxRate) => {
  if (rawTaxRate === null || rawTaxRate === '') return null;
  if (typeof rawTaxRate === 'string' && rawTaxRate.trim() === '') return null;
  const parsed = typeof rawTaxRate === 'number' ? rawTaxRate : Number(String(rawTaxRate).trim());
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    const err = new Error('GST rate must be a number between 0 and 100.');
    err.statusCode = 400;
    throw err;
  }
  return parsed;
};

const parseOptionalHsnCode = (rawHsnCode) => {
  if (rawHsnCode === null || rawHsnCode === '') return '';
  const clean = String(rawHsnCode).trim().toUpperCase();
  if (!clean) return '';
  if (!HSN_SAC_REGEX.test(clean)) {
    const err = new Error('Invalid HSN/SAC code. Expected 4 to 8 numeric digits.');
    err.statusCode = 400;
    throw err;
  }
  return clean;
};

const parseOptionalUnit = (rawUnit) => {
  if (rawUnit === null || rawUnit === '') return '';
  const clean = String(rawUnit).trim();
  if (clean.length > MAX_UNIT_LENGTH) {
    const err = new Error(`Billing unit cannot exceed ${MAX_UNIT_LENGTH} characters.`);
    err.statusCode = 400;
    throw err;
  }
  return clean;
};

// @desc    Create a predefined product/service
// @route   POST /api/products
// @access  Private (Sales Create)
export const createProduct = async (req, res) => {
  try {
    const { name, category, price, description, taxRate, hsnCode, unit, companyId } = req.body;

    await validateCompanyAccess(req.user, companyId);

    const cleanName = trimString(name);
    if (!cleanName) {
      return res.status(400).json({ message: 'Service name is required.' });
    }

    const cleanCategory = trimString(category);
    if (!APPROVED_CATEGORIES.includes(cleanCategory)) {
      return res.status(400).json({
        message: `Invalid category. Allowed categories: ${APPROVED_CATEGORIES.join(', ')}.`,
      });
    }

    const validPrice = parseStrictNonNegativePrice(price);
    const cleanDescription = description !== undefined && description !== null ? String(description).trim() : '';
    const validTaxRate = taxRate !== undefined ? parseOptionalTaxRate(taxRate) : null;
    const validHsnCode = hsnCode !== undefined ? parseOptionalHsnCode(hsnCode) : '';
    const validUnit = unit !== undefined ? parseOptionalUnit(unit) : '';

    const product = new Product({
      name: cleanName,
      category: cleanCategory,
      price: validPrice,
      description: cleanDescription,
      taxRate: validTaxRate,
      hsnCode: validHsnCode,
      unit: validUnit,
      companyId,
    });

    const createdProduct = await product.save();
    return res.status(201).json(createdProduct);
  } catch (error) {
    return res
      .status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500))
      .json({ message: error.message });
  }
};

// @desc    Get all predefined products/services (scoped by authorized company)
// @route   GET /api/products
// @access  Private (Sales View)
export const getProducts = async (req, res) => {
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

    const products = await Product.find(filter).sort({ createdAt: -1 });
    return res.json(products);
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Update a predefined product/service
// @route   PUT /api/products/:id
// @access  Private (Sales Edit)
export const updateProduct = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid product ID.' });
    }

    const { name, category, price, description, taxRate, hsnCode, unit, companyId } = req.body;

    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ message: 'Product/Service not found' });
    }

    if (!canAccessCompany(req.user, product.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    if (
      companyId !== undefined &&
      String(companyId) !== '' &&
      String(companyId) !== String(product.companyId)
    ) {
      return res.status(400).json({ message: 'A service product cannot be moved to another company.' });
    }

    if (name !== undefined) {
      const cleanName = trimString(name);
      if (!cleanName) {
        return res.status(400).json({ message: 'Service name is required.' });
      }
      product.name = cleanName;
    }

    if (category !== undefined) {
      const cleanCategory = trimString(category);
      if (!APPROVED_CATEGORIES.includes(cleanCategory)) {
        return res.status(400).json({
          message: `Invalid category. Allowed categories: ${APPROVED_CATEGORIES.join(', ')}.`,
        });
      }
      product.category = cleanCategory;
    }

    if (price !== undefined) {
      product.price = parseStrictNonNegativePrice(price);
    }

    if (description !== undefined) {
      product.description = description === null ? '' : String(description).trim();
    }

    if (taxRate !== undefined) {
      product.taxRate = parseOptionalTaxRate(taxRate);
    }

    if (hsnCode !== undefined) {
      product.hsnCode = parseOptionalHsnCode(hsnCode);
    }

    if (unit !== undefined) {
      product.unit = parseOptionalUnit(unit);
    }

    const updatedProduct = await product.save();
    return res.json(updatedProduct);
  } catch (error) {
    return res
      .status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500))
      .json({ message: error.message });
  }
};

// @desc    Update active/inactive status of a predefined product/service
// @route   PATCH /api/products/:id/status
// @access  Private (Sales Edit)
export const updateProductStatus = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid product ID.' });
    }

    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ message: 'isActive must be a boolean value.' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ message: 'Product/Service not found' });
    }

    if (!canAccessCompany(req.user, product.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    product.isActive = isActive;
    const updatedProduct = await product.save();
    return res.json(updatedProduct);
  } catch (error) {
    return res
      .status(error.statusCode || (error.name === 'ValidationError' ? 400 : 500))
      .json({ message: error.message });
  }
};

// @desc    Delete a predefined product/service
// @route   DELETE /api/products/:id
// @access  Private (Sales Delete)
export const deleteProduct = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid product ID.' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ message: 'Product/Service not found' });
    }

    if (!canAccessCompany(req.user, product.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company.' });
    }

    await product.deleteOne();
    return res.json({ message: 'Product/Service removed successfully' });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};
