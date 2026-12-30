import mongoose from 'mongoose';

const vendorAddressSchema = new mongoose.Schema(
  {
    attention: { type: String, trim: true, default: '' },
    addressLine1: { type: String, trim: true, default: '' },
    addressLine2: { type: String, trim: true, default: '' },
    city: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    country: { type: String, trim: true, default: '' },
    pincode: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const alternateContactSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const vendorSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    legalName: {
      type: String,
      trim: true,
      default: '',
    },
    tradeName: {
      type: String,
      trim: true,
      default: '',
    },
    businessType: {
      type: String,
      enum: ['', 'Proprietorship', 'Partnership', 'LLP', 'Private Limited', 'Public Limited', 'OPC', 'Government', 'Other'],
      default: '',
    },
    website: {
      type: String,
      trim: true,
      default: '',
    },
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CompanySetting',
      required: true,
    },
    category: {
      type: String,
      trim: true,
    },
    contactPerson: {
      type: String,
    },
    email: {
      type: String,
      required: true,
    },
    accountsEmail: {
      type: String,
      trim: true,
      default: '',
    },
    phone: {
      type: String,
    },
    alternateContact: {
      type: alternateContactSchema,
      default: () => ({}),
    },
    address: {
      type: String,
    },
    country: {
      type: String,
      trim: true,
    },
    state: {
      type: String,
      trim: true,
    },
    city: {
      type: String,
      trim: true,
    },
    pincode: {
      type: String,
      trim: true,
    },
    billingAddress: {
      type: vendorAddressSchema,
      default: () => ({}),
    },
    shippingSameAsBilling: {
      type: Boolean,
      default: false,
    },
    shippingAddress: {
      type: vendorAddressSchema,
      default: () => ({}),
    },
    gstNumber: {
      type: String,
      trim: true,
    },
    panNumber: {
      type: String,
      trim: true,
    },
    panNumner: {
      type: String,
      trim: true

    },
    gstCertificateUrl: {
      type: String,
    },
    gstCertificatePublicId: {
      type: String,
    },
    gstCertificateResourceType: {
      type: String,
    },
    gstCertificateExpiryDate: {
      type: Date,
      default: null,
    },
    panCardUrl: {
      type: String,
    },
    panCardPublicId: {
      type: String,
    },
    panCardResourceType: {
      type: String,
    },
    panCardExpiryDate: {
      type: Date,
      default: null,
    },
    incorporationProofUrl: {
      type: String,
    },
    incorporationProofPublicId: {
      type: String,
    },
    incorporationProofResourceType: {
      type: String,
    },
    incorporationProofExpiryDate: {
      type: Date,
      default: null,
    },
    msmeCertificateUrl: {
      type: String,
    },
    msmeCertificatePublicId: {
      type: String,
    },
    msmeCertificateResourceType: {
      type: String,
    },
    msmeCertificateExpiryDate: {
      type: Date,
      default: null,
    },
    preferredPaymentMethod: {
      type: String,
      enum: ['', 'Cash', 'Bank Transfer', 'UPI', 'Card', 'Cheque'],
      default: '',
    },
    paymentTerms: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    bankName: {
      type: String,
    },
    accountNumber: {
      type: String,
    },
    ifscCode: {
      type: String,
    },
    accountHolderName: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

vendorSchema.index(
  { companyId: 1, name: 1 },
  { unique: true }
);

const Vendor = mongoose.model('Vendor', vendorSchema);

export default Vendor;
