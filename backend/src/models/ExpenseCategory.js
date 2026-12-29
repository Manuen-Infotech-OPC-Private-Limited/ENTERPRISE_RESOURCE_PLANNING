
import mongoose from 'mongoose';

const expenseCategorySchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CompanySetting',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    icon: {
      type: String,
      trim: true,
      default: '',
    },
    color: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isStandard: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Category names must be unique within each company,
// not globally across all companies.
expenseCategorySchema.index(
  { companyId: 1, name: 1 },
  { unique: true }
);

const ExpenseCategory = mongoose.model(
  'ExpenseCategory',
  expenseCategorySchema
);

export default ExpenseCategory;
