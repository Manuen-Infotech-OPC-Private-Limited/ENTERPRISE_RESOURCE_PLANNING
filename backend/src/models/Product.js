import mongoose from 'mongoose';

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },
    category: {
      type: String,
      required: true,
      enum: [
        'Website Development',
        'Mobile App Development',
        'Software Development',
        'SaaS Services',
        'API Services',
        'Maintenance Services',
      ],
    },
    price: {
      type: Number,
      required: true,
    },
    description: {
      type: String,
    },
    taxRate: {
      type: Number,
      min: 0,
      max: 100,
      default: null,
    },
    hsnCode: {
      type: String,
      trim: true,
      default: '',
    },
    unit: {
      type: String,
      trim: true,
      maxlength: 30,
      default: '',
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CompanySetting',
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    autoIndex: false,
  }
);

const Product = mongoose.model('Product', productSchema);

export default Product;
