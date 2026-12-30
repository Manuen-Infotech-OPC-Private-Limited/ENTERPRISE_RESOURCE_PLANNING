import mongoose from 'mongoose';

const saleInvoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: {
      type: String,
      required: true,
      unique: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
    },
    // Inline Customer Details
    customerName: {
      type: String,
      required: true,
    },
    customerCompany: {
      type: String,
    },
    customerPhone: {
      type: String,
    },
    customerEmail: {
      type: String,
      required: true,
    },
    customerAddress: {
      type: String,
    },
    customerGst: {
      type: String,
    },
    items: [
      {
        name: { type: String, required: true },
        unit: { type: String, trim: true, default: '' },
        hsnCode: { type: String, trim: true, default: '' },
        quantity: { type: Number, required: true, default: 1 },
        price: { type: Number, required: true },
        discount: { type: Number, default: 0 }, // Flat discount value
        taxRate: { type: Number, default: 18 }, // GST %
      },
    ],
    taxAmount: {
      type: Number,
      required: true,
    },
    discountAmount: {
      type: Number,
      default: 0,
    },
    totalAmount: {
      type: Number,
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: ['Paid', 'Pending', 'Partial'],
      default: 'Pending',
    },
    amountPaid: {
      type: Number,
      default: 0,
    },
    amountDue: {
      type: Number,
      required: true,
    },
    payments: {
      type: [
        {
          amount: {
            type: Number,
            required: true,
            min: 0.01,
          },
          paymentType: {
            type: String,
            enum: [
              'Cash',
              'UPI',
              'Bank Transfer',
              'Credit Card',
              'Debit Card',
              'Cheque',
              'Other',
            ],
            required: true,
          },
          paymentDate: {
            type: Date,
            default: Date.now,
          },
          recordedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
          },
          isInitial: {
            type: Boolean,
            default: false,
          },
        },
      ],
      default: [],
    },
    invoiceDate: {
      type: Date,
      default: Date.now,
    },
    dueDate: {
      type: Date,
    },
    pdfUrl: {
      type: String,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CompanySetting',
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

const SaleInvoice = mongoose.model('SaleInvoice', saleInvoiceSchema);

export default SaleInvoice;
