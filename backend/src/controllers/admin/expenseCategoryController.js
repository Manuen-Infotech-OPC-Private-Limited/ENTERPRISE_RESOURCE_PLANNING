import mongoose from 'mongoose';
import ExpenseCategory from '../../models/ExpenseCategory.js';
import Expense from '../../models/Expense.js';
import CompanySetting from '../../models/CompanySetting.js';

const escapeRegex = (val) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Check whether the logged-in user can access a company.
const canAccessCompany = (user, companyId) => {
  if (!user || !companyId) return false;
  if (user.role === 'super_admin') {
    return true;
  }

  return (user.allowedCompanies || []).some(
    (id) => String(id._id || id) === String(companyId)
  );
};

const formatCategoryResponse = (doc, expenseCount = 0) => {
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    ...plain,
    icon: plain.icon || '',
    color: plain.color || '',
    isActive: plain.isActive !== false,
    isStandard: Boolean(plain.isStandard),
    expenseCount,
  };
};

// @desc    Create a new expense category
// @route   POST /api/expense-categories
export const createCategory = async (req, res) => {
  try {
    const { name, description, companyId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(companyId)) {
      return res.status(400).json({ message: 'Valid company ID is required' });
    }

    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ message: 'Category name is required' });
    }

    if (!canAccessCompany(req.user, companyId)) {
      return res.status(403).json({ message: 'Access denied for this company' });
    }

    const companyExists = await CompanySetting.exists({ _id: companyId });

    if (!companyExists) {
      return res.status(404).json({ message: 'Company not found' });
    }

    const normalizedName = name.trim();

    const categoryExists = await ExpenseCategory.findOne({
      companyId,
      name: new RegExp(`^${escapeRegex(normalizedName)}$`, 'i'),
    });

    if (categoryExists) {
      return res.status(400).json({
        message: 'Category already exists for this company',
      });
    }

    const category = await ExpenseCategory.create({
      companyId,
      name: normalizedName,
      description: typeof description === 'string' ? description.trim() : '',
      isActive: true,
      isStandard: false,
    });

    return res.status(201).json(formatCategoryResponse(category, 0));
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({
        message: 'Category already exists for this company',
      });
    }

    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Get expense categories for a company (with company-specific expense counts)
// @route   GET /api/expense-categories
export const getCategories = async (req, res) => {
  try {
    const { companyId, activeOnly } = req.query;

    if (!mongoose.Types.ObjectId.isValid(companyId)) {
      return res.status(400).json({ message: 'Valid company ID is required' });
    }

    if (!canAccessCompany(req.user, companyId)) {
      return res.status(403).json({ message: 'Access denied for this company' });
    }

    const companyObjectId = new mongoose.Types.ObjectId(companyId);

    const [categories, countRows] = await Promise.all([
      ExpenseCategory.find({ companyId: companyObjectId }).sort({ name: 1 }).lean(),
      Expense.aggregate([
        { $match: { companyId: companyObjectId } },
        { $group: { _id: '$category', count: { $sum: 1 } } },
      ]),
    ]);

    const countMap = new Map(countRows.map((row) => [String(row._id), row.count]));

    let result = categories.map((cat) =>
      formatCategoryResponse(cat, countMap.get(String(cat._id)) || 0)
    );

    if (activeOnly === 'true' || activeOnly === '1') {
      result = result.filter((cat) => cat.isActive);
    }

    return res.json(result);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

// @desc    Update an expense category
// @route   PUT /api/expense-categories/:id
export const updateCategory = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Valid category ID is required' });
    }

    const { name, description, isActive, companyId } = req.body;

    const category = await ExpenseCategory.findById(req.params.id);

    if (!category) {
      return res.status(404).json({ message: 'Category not found' });
    }

    if (!canAccessCompany(req.user, category.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company' });
    }

    if (
      companyId !== undefined &&
      String(companyId) !== '' &&
      String(companyId) !== String(category.companyId)
    ) {
      return res.status(400).json({
        message: 'A category cannot be moved to another company',
      });
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ message: 'Category name cannot be empty' });
      }

      const trimmedName = name.trim();
      const duplicate = await ExpenseCategory.findOne({
        companyId: category.companyId,
        name: new RegExp(`^${escapeRegex(trimmedName)}$`, 'i'),
        _id: { $ne: category._id },
      });

      if (duplicate) {
        return res.status(400).json({
          message: 'Category name already exists for this company',
        });
      }

      category.name = trimmedName;
    }

    if (description !== undefined) {
      category.description = typeof description === 'string' ? description.trim() : '';
    }

    if (isActive !== undefined) {
      if (typeof isActive !== 'boolean') {
        return res.status(400).json({ message: 'isActive must be a boolean value' });
      }
      category.isActive = isActive;
    }

    const updatedCategory = await category.save();
    const expenseCount = await Expense.countDocuments({
      category: updatedCategory._id,
      companyId: updatedCategory.companyId,
    });

    return res.json(formatCategoryResponse(updatedCategory, expenseCount));
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({
        message: 'Category name already exists for this company',
      });
    }

    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Activate or deactivate an expense category
// @route   PATCH /api/expense-categories/:id/status
export const toggleCategoryStatus = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Valid category ID is required' });
    }

    const category = await ExpenseCategory.findById(req.params.id);

    if (!category) {
      return res.status(404).json({ message: 'Category not found' });
    }

    if (!canAccessCompany(req.user, category.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company' });
    }

    if (req.body?.isActive !== undefined) {
      if (typeof req.body.isActive !== 'boolean') {
        return res.status(400).json({ message: 'isActive must be a boolean value' });
      }
      category.isActive = req.body.isActive;
    } else {
      category.isActive = category.isActive === false;
    }

    const updatedCategory = await category.save();
    const expenseCount = await Expense.countDocuments({
      category: updatedCategory._id,
      companyId: updatedCategory.companyId,
    });

    return res.json(formatCategoryResponse(updatedCategory, expenseCount));
  } catch (error) {
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// @desc    Delete an expense category
// @route   DELETE /api/expense-categories/:id
export const deleteCategory = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Valid category ID is required' });
    }

    const category = await ExpenseCategory.findById(req.params.id);

    if (!category) {
      return res.status(404).json({ message: 'Category not found' });
    }

    if (!canAccessCompany(req.user, category.companyId)) {
      return res.status(403).json({ message: 'Access denied for this company' });
    }

    const linkedCount = await Expense.countDocuments({
      category: category._id,
      companyId: category.companyId,
    });

    if (linkedCount > 0) {
      return res.status(400).json({
        message: `Cannot delete category with ${linkedCount} linked expense${linkedCount === 1 ? '' : 's'}. Deactivate it instead to preserve historical records.`,
      });
    }

    await category.deleteOne();

    return res.json({ message: 'Category deleted successfully' });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};
