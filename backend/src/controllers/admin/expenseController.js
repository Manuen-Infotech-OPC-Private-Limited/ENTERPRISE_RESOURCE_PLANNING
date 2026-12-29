import mongoose from 'mongoose';
import Expense from '../../models/Expense.js';
import ExpenseCategory from '../../models/ExpenseCategory.js';
import {
  generateExpenseVoucherBuffer,
  generateExpenseVoucherHtml,
} from '../../utils/generateInvoice.js';
import { priceToWords } from '../../utils/calculations.js';
import CompanySetting from '../../models/CompanySetting.js';
import {
  uploadToCloudinary,
  deleteFromCloudinary,
} from '../../utils/cloudinaryUpload.js';

const canAccessCompany = (user, companyId) => {
  if (!user || !companyId) return false;

  if (user.role === 'super_admin') return true;

  return (user.allowedCompanies || []).some(
    (id) => id.toString() === companyId.toString()
  );
};

const validateCompanyAccess = async (user, companyId) => {
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    const err = new Error('A valid company is required.');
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

const resolveExpenseCategory = async (
  categoryInput,
  companyId,
  { requireActive = false, currentCategoryId = null } = {}
) => {
  const trimmed =
    typeof categoryInput === 'string' ? categoryInput.trim() : '';

  if (!trimmed) {
    const err = new Error('Category is required.');
    err.statusCode = 400;
    throw err;
  }

  if (!companyId || !mongoose.Types.ObjectId.isValid(companyId)) {
    const err = new Error('A valid company is required.');
    err.statusCode = 400;
    throw err;
  }

  const categoryQuery = {
    companyId,
  };

  if (mongoose.Types.ObjectId.isValid(trimmed)) {
    categoryQuery._id = trimmed;
  } else {
    categoryQuery.name = new RegExp(
      `^${escapeRegex(trimmed)}$`,
      'i'
    );
  }

  const existingCategory = await ExpenseCategory.findOne(categoryQuery);

  if (!existingCategory) {
    const err = new Error(
      'Category not found for the selected company. Please create it first.'
    );
    err.statusCode = 400;
    throw err;
  }

  const isKeepingCurrent =
    currentCategoryId && String(existingCategory._id) === String(currentCategoryId);

  if (requireActive && existingCategory.isActive === false && !isKeepingCurrent) {
    const err = new Error(
      'Selected category is inactive and cannot be used for new expenses.'
    );
    err.statusCode = 400;
    throw err;
  }

  return existingCategory._id;
};


// @desc    Create a new expense
// @route   POST /api/expenses
// @access  Private (Manager/Admin)

export const createExpense = async (req, res) => {
  let uploadedReceipt = null;
  let expenseSaved = false;

  try {
    const {
      title,
      amount,
      category,
      date,
      paymentMethod,
      paidTo,
      notes,
      paymentStatus,
      companyId,
    } = req.body;

    // Validate company access
    await validateCompanyAccess(req.user, companyId);

    // Validate required fields
    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({
        message: 'Expense title is required.',
      });
    }

    if (amount === undefined || amount === null || amount === '') {
      return res.status(400).json({
        message: 'Expense amount is required.',
      });
    }

    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({
        message: 'Expense amount must be greater than zero.',
      });
    }

    if (typeof paidTo !== 'string' || !paidTo.trim()) {
      return res.status(400).json({
        message: 'Paid to is required.',
      });
    }

    const resolvedPaymentMethod =
      typeof paymentMethod === 'string' ? paymentMethod.trim() : '';

    if (!resolvedPaymentMethod) {
      return res.status(400).json({
        message: 'Payment method is required.',
      });
    }

    if (
      paymentStatus !== undefined &&
      !['Pending', 'Paid'].includes(paymentStatus)
    ) {
      return res.status(400).json({
        message: 'Invalid payment status.',
      });
    }

    // Validate expense date
    const expenseDate = date ? new Date(date) : new Date();

    if (Number.isNaN(expenseDate.getTime())) {
      return res.status(400).json({
        message: 'Invalid expense date.',
      });
    }

    // Validate category belongs to selected company and is active
    const resolvedCategoryId = await resolveExpenseCategory(
      category,
      companyId,
      { requireActive: true }
    );

    // Generate voucher number
    const year = expenseDate.getFullYear();
    const month = expenseDate.getMonth();
    const day = expenseDate.getDate();

    const startOfDay = new Date(year, month, day, 0, 0, 0, 0);
    const endOfDay = new Date(year, month, day, 23, 59, 59, 999);

    const count = await Expense.countDocuments({
      companyId,
      date: {
        $gte: startOfDay,
        $lte: endOfDay,
      },
    });

    const serial = String(count + 1).padStart(3, '0');
    const dateStr = `${year}${String(month + 1).padStart(2, '0')}${String(day).padStart(2, '0')}`;
    const voucherNo = `EXP${dateStr}${serial}`;

    // Upload receipt to Cloudinary
    let receiptUrl = '';
    let receiptPublicId = '';
    let receiptResourceType = '';

    if (req.file) {
      uploadedReceipt = await uploadToCloudinary(
        req.file,
        'erp/expenses'
      );

      receiptUrl = uploadedReceipt.url;
      receiptPublicId = uploadedReceipt.publicId;
      receiptResourceType = uploadedReceipt.resourceType;
    }

    const expense = new Expense({
      title: title.trim(),
      amount: numericAmount,
      category: resolvedCategoryId,
      date: expenseDate,
      paymentMethod: resolvedPaymentMethod,
      paidTo: paidTo.trim(),
      notes,
      receiptUrl,
      receiptPublicId,
      receiptResourceType,
      paymentStatus: paymentStatus || 'Pending',
      addedBy: req.user._id,
      companyId,
      voucherNo,
    });

    const createdExpense = await expense.save();
    expenseSaved = true;

    const populated = await createdExpense.populate([
      { path: 'category', select: 'name description icon color isActive isStandard' },
      { path: 'companyId' },
    ]);

    return res.status(201).json(populated);
  } catch (error) {
    // Remove uploaded file if expense was not saved
    if (uploadedReceipt && !expenseSaved) {
      try {
        await deleteFromCloudinary(
          uploadedReceipt.publicId,
          uploadedReceipt.resourceType
        );
      } catch (cleanupError) {
        console.error(
          'Failed to clean up uploaded expense receipt:',
          cleanupError
        );
      }
    }

    return res.status(
      error.statusCode ||
      (error.name === 'ValidationError' ? 400 : 500)
    ).json({
      message: error.message,
    });
  }
};


// @desc    Get all expenses
// @route   GET /api/expenses
// @access  Private

export const getExpenses = async (req, res) => {
  try {
    let companyIds = [];

    if (req.user.role === 'super_admin') {
      // Super Admin can view expenses from all companies.
      const companies = await CompanySetting.find().select('_id');
      companyIds = companies.map((company) => company._id);
    } else {
      // Admin can view expenses only from assigned companies.
      companyIds = req.user.allowedCompanies || [];
    }

    if (companyIds.length === 0) {
      return res.json([]);
    }

    const expenses = await Expense.find({
      companyId: { $in: companyIds },
    })
      .sort({ date: -1, createdAt: -1 })
      .populate('addedBy', 'name email')
      .populate('category', 'name description icon color isActive isStandard')
      .populate('companyId');

    res.json(
      expenses.map((exp) => {
        const plain = exp.toObject();
        plain.amountInWords = priceToWords(plain.amount || 0);
        return plain;
      })
    );
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};


// @desc    Update expense payment status
// @route   PUT /api/expenses/:id/payment
// @access  Private (Manager/Admin)

export const updateExpensePaymentStatus = async (req, res) => {
  try {
    const { paymentStatus } = req.body;

    if (!['Pending', 'Paid'].includes(paymentStatus)) {
      return res.status(400).json({
        message: 'Payment status must be Pending or Paid.',
      });
    }

    const expense = await Expense.findById(req.params.id);

    if (!expense) {
      return res.status(404).json({
        message: 'Expense not found.',
      });
    }

    if (!canAccessCompany(req.user, expense.companyId)) {
      return res.status(403).json({
        message: 'Access denied for this company.',
      });
    }

    expense.paymentStatus = paymentStatus;

    const updatedExpense = await expense.save();

    const populated = await updatedExpense.populate([
      { path: 'addedBy', select: 'name email' },
      { path: 'category', select: 'name' },
      { path: 'companyId' },
    ]);

    return res.json(populated);
  } catch (error) {
    return res.status(
      error.statusCode ||
      (error.name === 'ValidationError' || error.name === 'CastError' ? 400 : 500)
    ).json({
      message: error.message,
    });
  }
};


// @desc    Delete an expense
// @route   DELETE /api/expenses/:id
// @access  Private (Admin Only)

export const deleteExpense = async (req, res) => {
  try {
    const expense = await Expense.findById(req.params.id);

    if (!expense) {
      return res.status(404).json({
        message: 'Expense not found',
      });
    }

    if (!canAccessCompany(req.user, expense.companyId)) {
      return res.status(403).json({
        message: 'Access denied for this company.',
      });
    }

    await expense.deleteOne();

    // Delete Cloudinary receipt after expense deletion
    if (expense.receiptPublicId) {
      try {
        const deleteResult = await deleteFromCloudinary(
          expense.receiptPublicId,
          expense.receiptResourceType || 'image'
        );
        if (deleteResult?.result && deleteResult.result !== 'ok') {
          console.warn(
            `Cloudinary receipt deletion returned "${deleteResult.result}" for publicId: ${expense.receiptPublicId}`
          );
        }
      } catch (cleanupError) {
        console.error(
          'Failed to delete expense receipt from Cloudinary:',
          cleanupError.message
        );
      }
    }

    return res.json({
      message: 'Expense removed',
    });
  } catch (error) {
    res.status(error.name === 'CastError' ? 400 : 500).json({
      message: error.message,
    });
  }
};


// @desc    Update an existing expense
// @route   PUT /api/expenses/:id
// @access  Private (Manager/Admin)

export const updateExpense = async (req, res) => {
  let newUploadedReceipt = null;
  let oldReceipt = null;
  let expenseSaved = false;

  try {
    const {
      title,
      amount,
      category,
      date,
      paymentMethod,
      paidTo,
      notes,
      paymentStatus,
      companyId,
    } = req.body;

    const expense = await Expense.findById(req.params.id);

    if (!expense) {
      return res.status(404).json({
        message: 'Expense not found.',
      });
    }

    if (!canAccessCompany(req.user, expense.companyId)) {
      return res.status(403).json({
        message: 'Access denied for this company.',
      });
    }

    // Prevent moving an expense to another company
    if (
      companyId !== undefined &&
      companyId.toString() !== expense.companyId.toString()
    ) {
      return res.status(400).json({
        message: 'An expense cannot be moved to another company.',
      });
    }

    // Validate title
    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({
          message: 'Expense title is required.',
        });
      }

      expense.title = title.trim();
    }

    // Validate amount
    if (amount !== undefined) {
      if (
        amount === null ||
        amount === '' ||
        !Number.isFinite(Number(amount)) ||
        Number(amount) <= 0
      ) {
        return res.status(400).json({
          message: 'Expense amount must be greater than zero.',
        });
      }

      expense.amount = Number(amount);
    }

    // Validate category belongs to the same company (allow keeping an existing inactive category on edit)
    if (category !== undefined) {
      expense.category = await resolveExpenseCategory(
        category,
        expense.companyId,
        { requireActive: true, currentCategoryId: expense.category }
      );
    }

    // Validate date and regenerate voucher number if date changes
    if (date !== undefined) {
      const newDate = new Date(date);

      if (Number.isNaN(newDate.getTime())) {
        return res.status(400).json({
          message: 'Invalid expense date.',
        });
      }

      const oldDate = new Date(expense.date).toISOString().split('T')[0];
      const updatedDate = newDate.toISOString().split('T')[0];

      if (oldDate !== updatedDate) {
        expense.date = newDate;

        const year = newDate.getFullYear();
        const month = newDate.getMonth();
        const day = newDate.getDate();

        const startOfDay = new Date(year, month, day, 0, 0, 0, 0);
        const endOfDay = new Date(year, month, day, 23, 59, 59, 999);

        const count = await Expense.countDocuments({
          companyId: expense.companyId,
          date: {
            $gte: startOfDay,
            $lte: endOfDay,
          },
          _id: { $ne: expense._id },
        });

        const serial = String(count + 1).padStart(3, '0');
        const dateStr = `${year}${String(month + 1).padStart(2, '0')}${String(day).padStart(2, '0')}`;

        expense.voucherNo = `EXP${dateStr}${serial}`;
      } else {
        expense.date = newDate;
      }
    }

    // Validate payment method
    if (paymentMethod !== undefined) {
      if (
        typeof paymentMethod !== 'string' ||
        !paymentMethod.trim()
      ) {
        return res.status(400).json({
          message: 'Payment method is required.',
        });
      }

      expense.paymentMethod = paymentMethod.trim();
    }

    // Validate paid-to
    if (paidTo !== undefined) {
      if (typeof paidTo !== 'string' || !paidTo.trim()) {
        return res.status(400).json({
          message: 'Paid to is required.',
        });
      }

      expense.paidTo = paidTo.trim();
    }

    if (notes !== undefined) {
      expense.notes = notes;
    }

    // Validate payment status
    if (
      paymentStatus !== undefined &&
      !['Pending', 'Paid'].includes(paymentStatus)
    ) {
      return res.status(400).json({
        message: 'Invalid payment status.',
      });
    }

    if (paymentStatus !== undefined) {
      expense.paymentStatus = paymentStatus;
    }

    // Upload replacement receipt, retaining previous file until save succeeds
    if (req.file) {
      oldReceipt = {
        publicId: expense.receiptPublicId,
        resourceType: expense.receiptResourceType || 'image',
      };

      newUploadedReceipt = await uploadToCloudinary(
        req.file,
        'erp/expenses'
      );

      expense.receiptUrl = newUploadedReceipt.url;
      expense.receiptPublicId = newUploadedReceipt.publicId;
      expense.receiptResourceType = newUploadedReceipt.resourceType;
    }

    const updatedExpense = await expense.save();
    expenseSaved = true;

    // Delete previous Cloudinary receipt only after successful save
    if (oldReceipt?.publicId) {
      try {
        const deleteResult = await deleteFromCloudinary(
          oldReceipt.publicId,
          oldReceipt.resourceType
        );
        if (deleteResult?.result && deleteResult.result !== 'ok') {
          console.warn(
            `Previous Cloudinary receipt deletion returned "${deleteResult.result}" for publicId: ${oldReceipt.publicId}`
          );
        }
      } catch (cleanupError) {
        console.error(
          'Failed to delete previous expense receipt from Cloudinary:',
          cleanupError.message
        );
      }
    }

    const populated = await updatedExpense.populate([
      { path: 'category', select: 'name description icon color isActive isStandard' },
      { path: 'companyId' },
    ]);

    return res.json(populated);
  } catch (error) {
    // If saving failed, remove the newly uploaded replacement receipt
    if (newUploadedReceipt && !expenseSaved) {
      try {
        await deleteFromCloudinary(
          newUploadedReceipt.publicId,
          newUploadedReceipt.resourceType
        );
      } catch (cleanupError) {
        console.error(
          'Failed to clean up replacement expense receipt from Cloudinary:',
          cleanupError
        );
      }
    }

    return res.status(
      error.statusCode ||
      (error.name === 'ValidationError' || error.name === 'CastError' ? 400 : 500)
    ).json({
      message: error.message,
    });
  }
};


async function loadExpenseForDocument(id, user) {
  const expense = await Expense.findById(id)
    .populate('category', 'name')
    .populate('companyId');

  if (!expense) {
    const err = new Error('Expense not found.');
    err.statusCode = 404;
    throw err;
  }

  if (!canAccessCompany(user, expense.companyId?._id || expense.companyId)) {
    const err = new Error('Access denied for this company.');
    err.statusCode = 403;
    throw err;
  }

  return expense;
}


// @desc    Get single-source HTML preview for Expense Voucher
// @route   GET /api/expenses/:id/preview
// @access  Private

export const previewExpenseVoucher = async (req, res) => {
  try {
    const expense = await loadExpenseForDocument(req.params.id, req.user);
    const html = await generateExpenseVoucherHtml(expense);

    const ref =
      expense.voucherNo ||
      `EXP-${expense._id.toString().slice(-6).toUpperCase()}`;

    res.json({
      html,
      filename: `Expense_Voucher_${ref}.pdf`,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.message,
    });
  }
};


// @desc    Download an Expense Voucher as PDF
// @route   GET /api/expenses/:id/download
// @access  Private

export const downloadExpenseVoucher = async (req, res) => {
  try {
    const { inline } = req.query;

    const expense = await loadExpenseForDocument(req.params.id, req.user);
    const pdfBuffer = await generateExpenseVoucherBuffer(expense);

    const ref =
      expense.voucherNo ||
      `EXP-${expense._id.toString().slice(-6).toUpperCase()}`;

    const disposition =
      inline === 'true' || inline === '1'
        ? 'inline'
        : 'attachment';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename=Expense_Voucher_${ref}.pdf`
    );

    res.send(pdfBuffer);
  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.message,
    });
  }
};