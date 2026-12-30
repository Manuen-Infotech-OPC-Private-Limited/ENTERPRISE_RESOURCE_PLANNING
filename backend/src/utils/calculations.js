/**
 * Centralized backend financial calculation engine.
 * All invoice, purchase, quotation, dashboard, analytics, and report math runs here.
 */

const ONES = [
  '', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ',
  'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ',
  'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen ',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const convertIntToIndianWords = (numVal) => {
  const num = Math.floor(Number(numVal) || 0);
  if (num <= 0) return '';
  const numStr = num.toString();
  if (numStr.length > 9) return 'Overflow';
  const n = ('000000000' + numStr).slice(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
  if (!n) return '';

  let str = '';
  str += Number(n[1]) !== 0 ? (ONES[Number(n[1])] || `${TENS[n[1][0]]} ${ONES[n[1][1]]}`) + 'Crore ' : '';
  str += Number(n[2]) !== 0 ? (ONES[Number(n[2])] || `${TENS[n[2][0]]} ${ONES[n[2][1]]}`) + 'Lakh ' : '';
  str += Number(n[3]) !== 0 ? (ONES[Number(n[3])] || `${TENS[n[3][0]]} ${ONES[n[3][1]]}`) + 'Thousand ' : '';
  str += Number(n[4]) !== 0 ? (ONES[Number(n[4])] || `${TENS[n[4][0]]} ${ONES[n[4][1]]}`) + 'Hundred ' : '';
  str += Number(n[5]) !== 0
    ? `${str !== '' ? 'and ' : ''}${ONES[Number(n[5])] || `${TENS[n[5][0]]} ${ONES[n[5][1]]}`}`
    : '';
  return str.trim();
};

/**
 * Convert numeric monetary amount to Indian currency words.
 * Pass { includePaise: true } to include fractional paise/cents (opt-in so existing callers remain unchanged).
 */
export function priceToWords(price, currency = 'INR', options = {}) {
  const unitName = currency === 'USD' ? 'Dollars' : currency === 'EUR' ? 'Euros' : 'Rupees';
  const includePaise = Boolean(options && options.includePaise);

  if (!includePaise) {
    let num = Math.floor(Number(price) || 0);
    if (num <= 0) return `Zero ${unitName} only`;

    const numStr = num.toString();
    if (numStr.length > 9) return 'Overflow';
    const n = ('000000000' + numStr).slice(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
    if (!n) return '';

    let str = '';
    str += Number(n[1]) !== 0 ? (ONES[Number(n[1])] || `${TENS[n[1][0]]} ${ONES[n[1][1]]}`) + 'Crore ' : '';
    str += Number(n[2]) !== 0 ? (ONES[Number(n[2])] || `${TENS[n[2][0]]} ${ONES[n[2][1]]}`) + 'Lakh ' : '';
    str += Number(n[3]) !== 0 ? (ONES[Number(n[3])] || `${TENS[n[3][0]]} ${ONES[n[3][1]]}`) + 'Thousand ' : '';
    str += Number(n[4]) !== 0 ? (ONES[Number(n[4])] || `${TENS[n[4][0]]} ${ONES[n[4][1]]}`) + 'Hundred ' : '';
    str += Number(n[5]) !== 0
      ? `${str !== '' ? 'and ' : ''}${ONES[Number(n[5])] || `${TENS[n[5][0]]} ${ONES[n[5][1]]}`}${unitName} `
      : `${unitName} `;
    return `${str.trim()} only`;
  }

  const subUnitName = currency === 'INR' ? 'Paise' : 'Cents';
  const numericVal = Number(price);
  if (!Number.isFinite(numericVal) || numericVal <= 0) {
    return `Zero ${unitName} only`;
  }

  const totalPaise = Math.round((numericVal + Number.EPSILON) * 100);
  if (totalPaise <= 0) return `Zero ${unitName} only`;

  const whole = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;

  if (whole > 999999999) return 'Overflow';

  const wholeWords = whole > 0 ? convertIntToIndianWords(whole) : '';
  const paiseWords = paise > 0 ? convertIntToIndianWords(paise) : '';

  if (whole > 0 && paise > 0) {
    return `${wholeWords} ${unitName} and ${paiseWords} ${subUnitName} only`;
  }
  if (whole > 0) {
    return `${wholeWords} ${unitName} only`;
  }
  return `${paiseWords} ${subUnitName} only`;
}

const round2 = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

const parseStrictNumber = (raw, label, { allowEmpty = false, defaultValue = 0 } = {}) => {
  if (raw === undefined || raw === null || raw === '') {
    if (allowEmpty) return defaultValue;
    const err = new Error(`${label} must be a valid number.`);
    err.statusCode = 400;
    throw err;
  }
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num)) {
    const err = new Error(`${label} must be a valid finite number.`);
    err.statusCode = 400;
    throw err;
  }
  return num;
};

/**
 * Compute authoritative Sales Invoice totals from items, discount, and payment.
 * Pass validate=true on create/update; validate=false on read-only enrichment of historical docs.
 */
export function computeSaleInvoiceTotals({
  items = [],
  discountAmount = 0,
  amountPaid = 0,
  paymentStatus,
  validate = false,
} = {}) {
  if (validate && (!Array.isArray(items) || items.length === 0)) {
    const err = new Error('Invoice must contain at least one item.');
    err.statusCode = 400;
    throw err;
  }

  const baseItems = (items || []).map((item, idx) => {
    const rowLabel = `Item #${idx + 1}`;
    const name = typeof (item.name || item.description) === 'string'
      ? (item.name || item.description).trim()
      : '';
    if (validate && !name) {
      const err = new Error(`${rowLabel}: Item name is required.`);
      err.statusCode = 400;
      throw err;
    }

    const qty = validate
      ? parseStrictNumber(item.quantity, `${rowLabel}: Quantity`)
      : Number(item.quantity ?? 1);
    if (validate && qty <= 0) {
      const err = new Error(`${rowLabel}: Quantity must be greater than zero.`);
      err.statusCode = 400;
      throw err;
    }

    const priceRaw = item.price !== undefined ? item.price : item.unitPrice;
    const price = validate
      ? parseStrictNumber(priceRaw, `${rowLabel}: Unit price`)
      : Number(priceRaw ?? 0);
    if (validate && price < 0) {
      const err = new Error(`${rowLabel}: Unit price cannot be negative.`);
      err.statusCode = 400;
      throw err;
    }

    const itemDiscount = validate
      ? parseStrictNumber(item.discount, `${rowLabel}: Discount`, { allowEmpty: true, defaultValue: 0 })
      : Number(item.discount || 0);
    const lineGross = round2(qty * price);
    if (validate && (itemDiscount < 0 || itemDiscount > lineGross)) {
      const err = new Error(`${rowLabel}: Discount must be between 0 and line amount (${lineGross.toFixed(2)}).`);
      err.statusCode = 400;
      throw err;
    }

    const rawTax = item.taxRate;
    const taxRate = validate
      ? parseStrictNumber(rawTax, `${rowLabel}: Tax rate`, { allowEmpty: true, defaultValue: 18 })
      : (rawTax !== undefined && rawTax !== null && rawTax !== '' ? Number(rawTax) : 18);
    if (validate && (taxRate < 0 || taxRate > 100)) {
      const err = new Error(`${rowLabel}: Tax rate must be between 0 and 100.`);
      err.statusCode = 400;
      throw err;
    }

    const itemSubtotal = round2(lineGross - itemDiscount);
    return {
      name: name || 'Line Item',
      unit: typeof item.unit === 'string' ? item.unit.trim() : '',
      hsnCode: typeof item.hsnCode === 'string' ? item.hsnCode.trim().toUpperCase() : '',
      qty,
      price,
      discount: round2(itemDiscount),
      taxRate,
      itemSubtotal,
    };
  });

  const grossItemsNet = round2(baseItems.reduce((sum, i) => sum + i.itemSubtotal, 0));

  const invoiceDiscount = round2(
    validate
      ? parseStrictNumber(discountAmount, 'Invoice discount', { allowEmpty: true, defaultValue: 0 })
      : Number(discountAmount || 0)
  );
  if (validate && (invoiceDiscount < 0 || invoiceDiscount > grossItemsNet)) {
    const err = new Error(`Invoice discount must be between 0 and subtotal (${grossItemsNet.toFixed(2)}).`);
    err.statusCode = 400;
    throw err;
  }

  // Allocate invoice-level discount proportionally across item net subtotals before tax
  let remainingDiscount = invoiceDiscount;
  let calculatedTax = 0;
  let totalQuantity = 0;

  const normalizedItems = baseItems.map((item, idx) => {
    let allocatedDiscount = 0;
    if (invoiceDiscount > 0 && grossItemsNet > 0) {
      if (idx === baseItems.length - 1) {
        allocatedDiscount = round2(remainingDiscount);
      } else {
        allocatedDiscount = round2((item.itemSubtotal / grossItemsNet) * invoiceDiscount);
        if (allocatedDiscount > remainingDiscount) allocatedDiscount = round2(remainingDiscount);
      }
      remainingDiscount = round2(remainingDiscount - allocatedDiscount);
    }

    const taxableSubtotal = round2(Math.max(0, item.itemSubtotal - allocatedDiscount));
    const itemTax = round2(taxableSubtotal * (item.taxRate / 100));
    const itemTotal = round2(taxableSubtotal + itemTax);

    calculatedTax = round2(calculatedTax + itemTax);
    totalQuantity = round2(totalQuantity + item.qty);

    return {
      name: item.name,
      unit: item.unit,
      hsnCode: item.hsnCode,
      qty: item.qty,
      price: item.price,
      discount: item.discount,
      taxRate: item.taxRate,
      subtotal: item.itemSubtotal,
      taxableAmount: taxableSubtotal,
      taxAmount: itemTax,
      total: itemTotal,
    };
  });

  const baseAmount = round2(grossItemsNet - invoiceDiscount);
  const taxAmount = round2(calculatedTax);
  const cgstAmount = round2(taxAmount / 2);
  const sgstAmount = round2(taxAmount - cgstAmount);
  const totalAmount = round2(baseAmount + taxAmount);

  const paidAmount = round2(
    validate
      ? parseStrictNumber(amountPaid, 'Amount paid', { allowEmpty: true, defaultValue: 0 })
      : Number(amountPaid || 0)
  );
  if (validate && paidAmount < 0) {
    const err = new Error('Amount paid cannot be negative.');
    err.statusCode = 400;
    throw err;
  }
  if (validate && paidAmount > totalAmount) {
    const err = new Error(`Amount paid (${paidAmount.toFixed(2)}) cannot exceed invoice total (${totalAmount.toFixed(2)}).`);
    err.statusCode = 400;
    throw err;
  }

  const amountDue = round2(Math.max(0, totalAmount - paidAmount));

  let derivedStatus;
  if (amountDue <= 0) {
    derivedStatus = 'Paid';
  } else if (paidAmount > 0) {
    derivedStatus = 'Partial';
  } else {
    derivedStatus = 'Pending';
  }

  if (validate && paymentStatus !== undefined && paymentStatus !== null && paymentStatus !== '') {
    if (!['Paid', 'Pending', 'Partial'].includes(paymentStatus)) {
      const err = new Error('Invalid payment status. Allowed values: Paid, Pending, Partial.');
      err.statusCode = 400;
      throw err;
    }
    if (paymentStatus !== derivedStatus) {
      const err = new Error(
        `Payment status "${paymentStatus}" contradicts payment amounts (expected "${derivedStatus}" for paid ${paidAmount.toFixed(2)} of total ${totalAmount.toFixed(2)}).`
      );
      err.statusCode = 400;
      throw err;
    }
  }

  const resolvedStatus = validate ? derivedStatus : (paymentStatus || derivedStatus);

  return {
    items: normalizedItems,
    grossAmount: grossItemsNet,
    baseAmount,
    taxAmount,
    cgstAmount,
    sgstAmount,
    discountAmount: invoiceDiscount,
    totalAmount,
    totalQuantity,
    amountPaid: paidAmount,
    amountDue,
    paymentStatus: resolvedStatus,
    amountInWords: priceToWords(totalAmount),
  };
}

/**
 * Attach computed invoice summary fields to a persisted SaleInvoice document.
 * Preserves persisted historical totals without overwriting them.
 */
export function enrichSaleInvoice(invoiceDoc) {
  const plain = typeof invoiceDoc.toObject === 'function' ? invoiceDoc.toObject() : { ...invoiceDoc };
  const computed = computeSaleInvoiceTotals({
    items: plain.items || [],
    discountAmount: plain.discountAmount || 0,
    amountPaid: plain.amountPaid || 0,
    paymentStatus: plain.paymentStatus,
    validate: false,
  });

  const totalAmountVal = round2(Number(plain.totalAmount ?? plain.total ?? computed.totalAmount) || 0);
  const taxAmountVal = plain.taxAmount !== undefined && plain.taxAmount !== null
    ? round2(Number(plain.taxAmount))
    : computed.taxAmount;
  const baseAmountVal = round2(totalAmountVal - taxAmountVal);
  const amountPaidVal = round2(Number(plain.amountPaid || 0));
  const amountDueVal = plain.amountDue !== undefined && plain.amountDue !== null
    ? round2(Number(plain.amountDue))
    : round2(totalAmountVal - amountPaidVal);
  const cgstAmountVal = round2(taxAmountVal / 2);
  const sgstAmountVal = round2(taxAmountVal - cgstAmountVal);

  plain.baseAmount = baseAmountVal;
  plain.summary = {
    items: computed.items,
    baseAmount: baseAmountVal,
    taxAmount: taxAmountVal,
    cgstAmount: cgstAmountVal,
    sgstAmount: sgstAmountVal,
    totalAmount: totalAmountVal,
    totalQuantity: computed.totalQuantity,
    amountPaid: amountPaidVal,
    amountDue: amountDueVal,
    amountInWords: priceToWords(totalAmountVal),
  };

  return plain;
}

/**
 * Group persisted invoice line items by (HSN/SAC code, taxRate) for GST Tax Summary rendering.
 * Never mutates the input invoice; preserves stored totals when discount was metadata-only.
 */
export function buildInvoiceGstSummaryRows({
  items = [],
  defaultHsnCode = '',
  discountAmount = 0,
  baseAmount = 0,
  taxAmount = 0,
} = {}) {
  const fallbackHsn = typeof defaultHsnCode === 'string' && defaultHsnCode.trim()
    ? defaultHsnCode.trim().toUpperCase()
    : 'N/A';

  if (!Array.isArray(items) || items.length === 0) {
    const cgst = round2(taxAmount / 2);
    const sgst = round2(taxAmount - cgst);
    const effRate = baseAmount > 0 ? round2((taxAmount / baseAmount) * 100) : 0;
    return [
      {
        hsnCode: fallbackHsn,
        taxRate: effRate,
        halfRate: round2(effRate / 2),
        taxableAmount: round2(baseAmount),
        cgst,
        sgst,
        totalTax: round2(taxAmount),
      },
    ];
  }

  const itemBases = items.map((item) => {
    const qty = Number(item.quantity ?? item.qty ?? 1);
    const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
    const itemDisc = Number(item.discount || 0);
    return item.subtotal !== undefined ? round2(item.subtotal) : round2(qty * unitPrice - itemDisc);
  });
  const itemsNetSum = round2(itemBases.reduce((s, b) => s + b, 0));
  const discVal = round2(Number(discountAmount || 0));
  const discountDeductedFromBase = discVal > 0 && Math.abs((itemsNetSum - discVal) - baseAmount) < 0.05;

  let remainingDisc = discountDeductedFromBase ? discVal : 0;
  const groups = new Map();

  items.forEach((item, idx) => {
    const rawHsn = typeof item.hsnCode === 'string' ? item.hsnCode.trim().toUpperCase() : '';
    const hsnCode = rawHsn || fallbackHsn;
    const itemBase = itemBases[idx];

    let allocatedDisc = 0;
    if (discountDeductedFromBase && itemsNetSum > 0) {
      if (idx === items.length - 1) {
        allocatedDisc = round2(remainingDisc);
      } else {
        allocatedDisc = round2((itemBase / itemsNetSum) * discVal);
        if (allocatedDisc > remainingDisc) allocatedDisc = round2(remainingDisc);
      }
      remainingDisc = round2(remainingDisc - allocatedDisc);
    }

    const taxableAmount = round2(Math.max(0, itemBase - allocatedDisc));
    const hasExplicitRate = item.taxRate !== undefined && item.taxRate !== null && item.taxRate !== '';
    const taxRate = hasExplicitRate
      ? Number(item.taxRate)
      : (baseAmount > 0 && taxAmount > 0 ? round2((taxAmount / baseAmount) * 100) : 0);
    const itemTax = round2(taxableAmount * (taxRate / 100));

    const key = `${hsnCode}__${taxRate}`;
    const existing = groups.get(key) || {
      hsnCode,
      taxRate,
      halfRate: round2(taxRate / 2),
      taxableAmount: 0,
      totalTax: 0,
    };
    existing.taxableAmount = round2(existing.taxableAmount + taxableAmount);
    existing.totalTax = round2(existing.totalTax + itemTax);
    groups.set(key, existing);
  });

  return [...groups.values()].map((g) => {
    const cgst = round2(g.totalTax / 2);
    const sgst = round2(g.totalTax - cgst);
    return {
      hsnCode: g.hsnCode,
      taxRate: g.taxRate,
      halfRate: g.halfRate,
      taxableAmount: g.taxableAmount,
      cgst,
      sgst,
      totalTax: g.totalTax,
    };
  });
}

/**
 * Compute Purchase Order subtotal, tax, and total from line items.
 */
export function computePurchaseOrderTotals({ items = [] } = {}) {
  let subtotal = 0;
  let taxAmount = 0;

  (items || []).forEach((item) => {
    const qty = Number(item.quantity || 0);
    const price = Number(item.price || 0);
    const taxRate = item.taxRate !== undefined && item.taxRate !== null && item.taxRate !== ''
      ? Number(item.taxRate)
      : 18;
    const itemSubtotal = qty * price;
    subtotal += itemSubtotal;
    taxAmount += itemSubtotal * (taxRate / 100);
  });

  return {
    subtotal,
    taxAmount,
    totalAmount: subtotal + taxAmount,
  };
}

/**
 * Compute Purchase Entry line totals, charges, grand total, amount due, and payment status.
 */
export function computePurchaseEntryTotals({
  items = [],
  transportationCharges = 0,
  packingCharges = 0,
  loadingUnloadingCharges = 0,
  otherCharges = 0,
  amountPaid = 0,
  paymentStatus,
} = {}) {
  let subTotal = 0;
  let totalDiscount = 0;
  let taxTotal = 0;

  const updatedItems = (items || []).map((item) => {
    const qty = Number(item.quantity || 0);
    const price = Number(item.price || 0);
    const discountVal = Number(item.discountValue || 0);
    const discountType = item.discountType || 'percentage';
    const taxRate = item.taxRate !== undefined && item.taxRate !== null && item.taxRate !== ''
      ? Number(item.taxRate)
      : 0;

    const itemSubtotal = qty * price;
    const discAmt = discountType === 'percentage'
      ? itemSubtotal * (discountVal / 100)
      : discountVal;

    const taxableAmount = Math.max(0, itemSubtotal - discAmt);
    const itemTaxAmount = taxableAmount * (taxRate / 100);
    const totalItemAmount = taxableAmount + itemTaxAmount;

    subTotal += itemSubtotal;
    totalDiscount += discAmt;
    taxTotal += itemTaxAmount;

    return {
      ...item,
      quantity: qty,
      price,
      discountType,
      discountValue: discountVal,
      discountAmount: discAmt,
      taxRate,
      taxAmount: itemTaxAmount,
      totalItemAmount,
    };
  });

  const additionalChargesTotal =
    Number(transportationCharges || 0) +
    Number(packingCharges || 0) +
    Number(loadingUnloadingCharges || 0) +
    Number(otherCharges || 0);

  const grandTotal = subTotal - totalDiscount + taxTotal + additionalChargesTotal;
  const paidNum = Math.max(0, Math.min(Number(amountPaid || 0), grandTotal));
  const rawDue = grandTotal - paidNum;
  const amountDue = rawDue >= 0 ? rawDue : 0;

  let resolvedStatus;
  if (grandTotal <= 0) {
    resolvedStatus = paymentStatus || 'Unpaid';
  } else if (paidNum <= 0) {
    resolvedStatus = 'Unpaid';
  } else if (paidNum >= grandTotal) {
    resolvedStatus = 'Paid';
  } else {
    resolvedStatus = 'Partial';
  }

  return {
    items: updatedItems,
    subTotal,
    totalDiscount,
    taxTotal,
    additionalChargesTotal,
    grandTotal,
    amountPaid: paidNum,
    amountDue,
    paymentStatus: resolvedStatus,
    amountInWords: priceToWords(grandTotal),
  };
}

const QUOTATION_HSN_SAC_REGEX = /^\d{4,8}$/;
const QUOTATION_MAX_UNIT_LENGTH = 30;

/**
 * Compute Quotation line items, pre-GST document discount allocation, GST, and grand total.
 * Pass validate=true on create/update/preview; validate=false only for read-only historical helpers.
 */
export function computeQuotationTotals({
  items = [],
  taxRate = 18,
  discountAmount = 0,
  isInterState = false,
  validate = false,
} = {}) {
  if (validate && typeof isInterState !== 'boolean') {
    const err = new Error('isInterState must be a boolean.');
    err.statusCode = 400;
    throw err;
  }
  const interStateFlag = Boolean(isInterState);

  if (validate && (!Array.isArray(items) || items.length === 0)) {
    const err = new Error('Quotation must contain at least one item.');
    err.statusCode = 400;
    throw err;
  }

  let safeTaxRate = 18;
  if (taxRate !== undefined && taxRate !== null && taxRate !== '') {
    const parsedTopRate = validate
      ? parseStrictNumber(taxRate, 'Tax rate')
      : Number(taxRate);
    if (validate && (parsedTopRate < 0 || parsedTopRate > 100)) {
      const err = new Error('Tax rate must be between 0 and 100.');
      err.statusCode = 400;
      throw err;
    }
    safeTaxRate = Number.isFinite(parsedTopRate) ? parsedTopRate : 18;
  }

  const baseItems = (Array.isArray(items) ? items : []).map((item, idx) => {
    const rowLabel = `Item #${idx + 1}`;
    const rawService = item?.service ?? (validate ? '' : item?.name);
    const service = typeof rawService === 'string' ? rawService.trim() : '';
    if (validate && !service) {
      const err = new Error(`${rowLabel}: Service name is required.`);
      err.statusCode = 400;
      throw err;
    }

    const qty = validate
      ? parseStrictNumber(item?.quantity, `${rowLabel}: Quantity`)
      : Number(item?.quantity ?? 1);
    if (validate && qty <= 0) {
      const err = new Error(`${rowLabel}: Quantity must be greater than zero.`);
      err.statusCode = 400;
      throw err;
    }

    const rawRate = item?.rate !== undefined ? item.rate : (validate ? undefined : item?.price);
    const rate = validate
      ? parseStrictNumber(rawRate, `${rowLabel}: Rate`)
      : Number(rawRate ?? 0);
    if (validate && rate < 0) {
      const err = new Error(`${rowLabel}: Rate cannot be negative.`);
      err.statusCode = 400;
      throw err;
    }

    const lineGross = round2(qty * rate);
    const itemDiscount = round2(
      validate
        ? parseStrictNumber(item?.discount, `${rowLabel}: Discount`, { allowEmpty: true, defaultValue: 0 })
        : Number(item?.discount || 0)
    );
    if (validate && (itemDiscount < 0 || itemDiscount > lineGross)) {
      const err = new Error(`${rowLabel}: Discount must be between 0 and line amount (${lineGross.toFixed(2)}).`);
      err.statusCode = 400;
      throw err;
    }

    const rawItemTax = item?.taxRate;
    const hasExplicitItemTax =
      rawItemTax !== undefined &&
      rawItemTax !== null &&
      !(typeof rawItemTax === 'string' && rawItemTax.trim() === '');
    const itemTaxRate = hasExplicitItemTax
      ? (validate ? parseStrictNumber(rawItemTax, `${rowLabel}: Tax rate`) : Number(rawItemTax))
      : safeTaxRate;
    if (validate && (itemTaxRate < 0 || itemTaxRate > 100)) {
      const err = new Error(`${rowLabel}: Tax rate must be between 0 and 100.`);
      err.statusCode = 400;
      throw err;
    }

    let hsnCode = '';
    if (item?.hsnCode !== undefined && item?.hsnCode !== null && item?.hsnCode !== '') {
      if (validate && typeof item.hsnCode !== 'string') {
        const err = new Error(`${rowLabel}: HSN/SAC code must be a string.`);
        err.statusCode = 400;
        throw err;
      }
      hsnCode = String(item.hsnCode).trim().toUpperCase();
      if (validate && hsnCode && !QUOTATION_HSN_SAC_REGEX.test(hsnCode)) {
        const err = new Error(`${rowLabel}: Invalid HSN/SAC code. Expected 4 to 8 numeric digits.`);
        err.statusCode = 400;
        throw err;
      }
    }

    let unit = 'Pcs';
    if (item?.unit !== undefined && item?.unit !== null && item?.unit !== '') {
      if (validate && typeof item.unit !== 'string') {
        const err = new Error(`${rowLabel}: Unit must be a string.`);
        err.statusCode = 400;
        throw err;
      }
      const trimmedUnit = String(item.unit).trim();
      if (validate && trimmedUnit.length > QUOTATION_MAX_UNIT_LENGTH) {
        const err = new Error(`${rowLabel}: Unit cannot exceed ${QUOTATION_MAX_UNIT_LENGTH} characters.`);
        err.statusCode = 400;
        throw err;
      }
      unit = trimmedUnit || 'Pcs';
    }

    const description = typeof item?.description === 'string' ? item.description.trim() : '';
    const itemSubtotal = round2(Math.max(0, lineGross - itemDiscount));

    return {
      ...(item?.productRef ? { productRef: item.productRef } : {}),
      service,
      description,
      hsnCode,
      quantity: qty,
      unit,
      rate: round2(rate),
      discount: itemDiscount,
      taxRate: itemTaxRate,
      itemSubtotal,
    };
  });

  const subtotal = round2(baseItems.reduce((sum, item) => sum + item.itemSubtotal, 0));

  const docDiscount = round2(
    validate
      ? parseStrictNumber(discountAmount, 'Document discount', { allowEmpty: true, defaultValue: 0 })
      : Number(discountAmount || 0)
  );
  if (validate && (docDiscount < 0 || docDiscount > subtotal)) {
    const err = new Error(`Document discount must be between 0 and subtotal (${subtotal.toFixed(2)}).`);
    err.statusCode = 400;
    throw err;
  }

  let lastPositiveIdx = -1;
  for (let i = baseItems.length - 1; i >= 0; i--) {
    if (baseItems[i].itemSubtotal > 0) {
      lastPositiveIdx = i;
      break;
    }
  }

  let remainingDiscount = docDiscount;
  let gstTotal = 0;

  const computedItems = baseItems.map((item, idx) => {
    let allocatedDiscount = 0;
    if (docDiscount > 0 && subtotal > 0 && item.itemSubtotal > 0) {
      if (idx === lastPositiveIdx) {
        allocatedDiscount = round2(Math.min(remainingDiscount, item.itemSubtotal));
      } else {
        allocatedDiscount = round2((item.itemSubtotal / subtotal) * docDiscount);
        if (allocatedDiscount > remainingDiscount) allocatedDiscount = round2(remainingDiscount);
        if (allocatedDiscount > item.itemSubtotal) allocatedDiscount = round2(item.itemSubtotal);
      }
      remainingDiscount = round2(remainingDiscount - allocatedDiscount);
    }

    const itemTaxableAmount = round2(Math.max(0, item.itemSubtotal - allocatedDiscount));
    const itemGst = round2(itemTaxableAmount * (item.taxRate / 100));
    const itemTotal = round2(itemTaxableAmount + itemGst);

    gstTotal = round2(gstTotal + itemGst);

    return {
      ...(item.productRef ? { productRef: item.productRef } : {}),
      service: item.service,
      ...(item.description ? { description: item.description } : {}),
      ...(item.hsnCode ? { hsnCode: item.hsnCode } : {}),
      quantity: item.quantity,
      unit: item.unit,
      rate: item.rate,
      discount: item.discount,
      taxRate: item.taxRate,
      itemSubtotal: item.itemSubtotal,
      allocatedDiscount,
      taxableAmount: itemTaxableAmount,
      itemGst,
      itemTotal,
    };
  });

  const taxableAmount = round2(Math.max(0, subtotal - docDiscount));
  const roundedGstTotal = round2(gstTotal);
  const grandTotal = round2(taxableAmount + roundedGstTotal);

  const cgstAmount = interStateFlag ? 0 : round2(roundedGstTotal / 2);
  const sgstAmount = interStateFlag ? 0 : round2(roundedGstTotal - cgstAmount);
  const igstAmount = interStateFlag ? roundedGstTotal : 0;

  const uniqueTaxRates = new Set(computedItems.map((item) => item.taxRate));
  const resolvedTaxRate = uniqueTaxRates.size === 1 ? [...uniqueTaxRates][0] : null;

  return {
    items: computedItems,
    subtotal,
    amount: subtotal,
    discountAmount: docDiscount,
    taxableAmount,
    gstTotal: roundedGstTotal,
    cgstAmount,
    sgstAmount,
    igstAmount,
    grandTotal,
    taxRate: resolvedTaxRate,
    isInterState: interStateFlag,
    amountInWords: priceToWords(grandTotal, 'INR', { includePaise: true }),
  };
}

/**
 * Read-only normalizer for Quotation documents (including legacy Atlas docs).
 * Never mutates the source object and never recalculates or fabricates historical GST/totals.
 */
export function normalizeQuotationForResponse(rawDoc) {
  if (!rawDoc) return rawDoc;
  const raw = typeof rawDoc.toObject === 'function'
    ? rawDoc.toObject({ getters: false, virtuals: false })
    : { ...rawDoc };

  const hasCompanyId = Boolean(raw.companyId);
  const hasGrandTotal = raw.grandTotal !== undefined && raw.grandTotal !== null;
  const hasGstTotal = raw.gstTotal !== undefined && raw.gstTotal !== null;
  const isLegacy = !hasCompanyId || !hasGrandTotal || !hasGstTotal;

  const rawSubtotal = raw.subtotal !== undefined && raw.subtotal !== null ? Number(raw.subtotal) : NaN;
  const fallbackSubtotal = raw.amount !== undefined && raw.amount !== null
    ? Number(raw.amount)
    : (raw.totalAmount !== undefined && raw.totalAmount !== null ? Number(raw.totalAmount) : 0);
  const resolvedSubtotal =
    isLegacy && (!Number.isFinite(rawSubtotal) || rawSubtotal === 0) && fallbackSubtotal > 0
      ? fallbackSubtotal
      : (Number.isFinite(rawSubtotal) ? rawSubtotal : fallbackSubtotal);

  const resolvedGstTotal = hasGstTotal
    ? Number(raw.gstTotal)
    : (raw.taxAmount !== undefined && raw.taxAmount !== null ? Number(raw.taxAmount) : 0);

  const resolvedGrandTotal = hasGrandTotal
    ? Number(raw.grandTotal)
    : (raw.totalAmount !== undefined && raw.totalAmount !== null
        ? Number(raw.totalAmount)
        : (raw.amount !== undefined && raw.amount !== null ? Number(raw.amount) : 0));

  const discountVal = raw.discountAmount !== undefined && raw.discountAmount !== null
    ? Number(raw.discountAmount)
    : 0;

  const resolvedTaxableAmount = raw.taxableAmount !== undefined && raw.taxableAmount !== null
    ? Number(raw.taxableAmount)
    : Math.max(0, round2(resolvedSubtotal - discountVal));

  const normalizedItems = Array.isArray(raw.items)
    ? raw.items.map((item) => {
        const plainItem = typeof item?.toObject === 'function'
          ? item.toObject({ getters: false, virtuals: false })
          : { ...item };
        const qty = plainItem.quantity !== undefined && plainItem.quantity !== null ? Number(plainItem.quantity) : 1;
        const rate = plainItem.rate !== undefined && plainItem.rate !== null
          ? Number(plainItem.rate)
          : (plainItem.price !== undefined && plainItem.price !== null ? Number(plainItem.price) : 0);
        const itemDiscount = plainItem.discount !== undefined && plainItem.discount !== null ? Number(plainItem.discount) : 0;
        const itemSubtotal = plainItem.itemSubtotal !== undefined && plainItem.itemSubtotal !== null
          ? Number(plainItem.itemSubtotal)
          : (plainItem.amount !== undefined && plainItem.amount !== null
              ? Number(plainItem.amount)
              : Math.max(0, round2(qty * rate - itemDiscount)));

        return {
          ...plainItem,
          service: plainItem.service || plainItem.name || '',
          rate,
          itemSubtotal,
        };
      })
    : [];

  return {
    ...raw,
    clientName: raw.clientName || raw.customerName || '',
    clientEmail: raw.clientEmail || raw.customerEmail || '',
    clientPhone: raw.clientPhone || raw.customerPhone || '',
    clientAddress: raw.clientAddress || raw.customerAddress || '',
    subtotal: resolvedSubtotal,
    taxableAmount: resolvedTaxableAmount,
    gstTotal: resolvedGstTotal,
    grandTotal: resolvedGrandTotal,
    isInterState: Boolean(raw.isInterState),
    items: normalizedItems,
    isLegacy,
  };
}

export function checkDateInPeriod(dateValue, period) {
  if (!dateValue) return false;
  const dateObj = new Date(dateValue);
  if (isNaN(dateObj.getTime())) return false;
  const now = new Date();

  if (period === 'This Month') {
    return dateObj.getMonth() === now.getMonth() && dateObj.getFullYear() === now.getFullYear();
  }
  if (period === 'Last 30 Days') {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(now.getDate() - 30);
    return dateObj >= thirtyDaysAgo && dateObj <= now;
  }
  if (period === 'This Quarter') {
    const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const quarterStart = new Date(now.getFullYear(), quarterStartMonth, 1);
    return dateObj >= quarterStart && dateObj <= now;
  }
  if (period === 'This Year') {
    return dateObj.getFullYear() === now.getFullYear();
  }
  return true;
}

export function checkDateInPreviousPeriod(dateValue, period) {
  if (!dateValue) return false;
  const dateObj = new Date(dateValue);
  if (isNaN(dateObj.getTime())) return false;
  const now = new Date();

  if (period === 'This Month') {
    const prevMonth = now.getMonth() === 0 ? 11 : now.getMonth() - 1;
    const prevYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    return dateObj.getMonth() === prevMonth && dateObj.getFullYear() === prevYear;
  }
  if (period === 'Last 30 Days') {
    const sixtyDaysAgo = new Date();
    sixtyDaysAgo.setDate(now.getDate() - 60);
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(now.getDate() - 30);
    return dateObj >= sixtyDaysAgo && dateObj < thirtyDaysAgo;
  }
  if (period === 'This Quarter') {
    const currentQStart = Math.floor(now.getMonth() / 3) * 3;
    const prevQStartMonth = currentQStart - 3 < 0 ? 9 : currentQStart - 3;
    const prevQYear = currentQStart - 3 < 0 ? now.getFullYear() - 1 : now.getFullYear();
    const prevQStart = new Date(prevQYear, prevQStartMonth, 1);
    const prevQEnd = new Date(prevQYear, prevQStartMonth + 3, 0);
    return dateObj >= prevQStart && dateObj <= prevQEnd;
  }
  if (period === 'This Year') {
    return dateObj.getFullYear() === now.getFullYear() - 1;
  }
  return false;
}

export function getPeriodDateRangeLabel(period) {
  const now = new Date();
  const fmt = (d) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  if (period === 'This Month') {
    return `${fmt(new Date(now.getFullYear(), now.getMonth(), 1))} — ${fmt(new Date(now.getFullYear(), now.getMonth() + 1, 0))}`;
  }
  if (period === 'Last 30 Days') {
    const start = new Date();
    start.setDate(now.getDate() - 30);
    return `${fmt(start)} — ${fmt(now)}`;
  }
  if (period === 'This Quarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    return `${fmt(new Date(now.getFullYear(), qStartMonth, 1))} — ${fmt(now)}`;
  }
  if (period === 'This Year') {
    return `01 Jan ${now.getFullYear()} — 31 Dec ${now.getFullYear()}`;
  }
  return 'All Time Consolidated Record';
}

const matchesCompany = (doc, companyId) => {
  if (!companyId) return true;
  const docCompanyId = doc.companyId?._id || doc.companyId;
  return String(docCompanyId || '') === String(companyId);
};

/**
 * Compute Dashboard KPIs, category breakdown, 6-month cash flow chart, and recent activity.
 */
export function computeDashboardData({
  invoices = [],
  expenses = [],
  purchaseEntries = [],
  companyId = '',
  timePeriod = 'All Time',
}) {
  const companyInvoices = invoices.filter((inv) => matchesCompany(inv, companyId));
  const companyExpenses = expenses.filter((exp) => matchesCompany(exp, companyId));
  const companyPurchases = purchaseEntries.filter((pr) => matchesCompany(pr, companyId));

  const filteredInvoices = companyInvoices.filter((inv) => checkDateInPeriod(inv.invoiceDate || inv.createdAt, timePeriod));
  const filteredExpenses = companyExpenses.filter((exp) => checkDateInPeriod(exp.date || exp.createdAt, timePeriod));
  const filteredPurchases = companyPurchases.filter((pr) => checkDateInPeriod(pr.purchaseDate || pr.createdAt, timePeriod));

  let totalSales = 0;
  let salesPaid = 0;
  let salesDue = 0;
  filteredInvoices.forEach((inv) => {
    totalSales += inv.totalAmount || 0;
    salesPaid += inv.amountPaid || 0;
    salesDue += inv.amountDue || 0;
  });

  let expensesPaid = 0;
  let expensesPending = 0;
  filteredExpenses.forEach((exp) => {
    if (exp.paymentStatus === 'Paid') expensesPaid += exp.amount || 0;
    else expensesPending += exp.amount || 0;
  });

  let purchasePending = 0;
  let totalPurchasesBilled = 0;
  filteredPurchases.forEach((pr) => {
    purchasePending += pr.amountDue || 0;
    totalPurchasesBilled += pr.grandTotal || pr.totalAmount || 0;
  });

  const netProfit = totalSales - (expensesPaid + expensesPending + totalPurchasesBilled);

  const categoryMap = {};
  filteredExpenses.forEach((exp) => {
    const cat = exp.category?.name || 'Unclassified';
    categoryMap[cat] = (categoryMap[cat] || 0) + (exp.amount || 0);
  });
  const expenseData = Object.keys(categoryMap).map((name) => ({ name, value: categoryMap[name] }));

  const now = new Date();
  const buildMonthBucket = (year, monthIndex) => {
    const d = new Date(year, monthIndex, 1);
    const monthName = d.toLocaleString('default', { month: 'short' });
    return {
      month: `${monthName} ${year.toString().slice(-2)}`,
      year,
      monthIndex,
      Sales: 0,
      Expenses: 0,
    };
  };

  let startMonth = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  let endMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  if (timePeriod === 'This Year') {
    startMonth = new Date(now.getFullYear(), 0, 1);
  } else if (timePeriod === 'This Quarter') {
    const qStart = Math.floor(now.getMonth() / 3) * 3;
    startMonth = new Date(now.getFullYear(), qStart, 1);
    endMonth = new Date(now.getFullYear(), qStart + 2, 1);
  } else if (timePeriod === 'All Time') {
    const allDates = [
      ...filteredInvoices.map((inv) => new Date(inv.invoiceDate || inv.createdAt)),
      ...filteredExpenses.map((exp) => new Date(exp.date || exp.createdAt)),
      ...filteredPurchases.map((pr) => new Date(pr.purchaseDate || pr.createdAt)),
    ].filter((d) => !isNaN(d.getTime()));

    if (allDates.length > 0) {
      const minDate = new Date(Math.min(...allDates));
      const maxDate = new Date(Math.max(...allDates));
      const minMonth = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
      const maxMonth = new Date(maxDate.getFullYear(), maxDate.getMonth(), 1);
      if (maxMonth > endMonth) endMonth = maxMonth;
      startMonth = minMonth < startMonth ? minMonth : startMonth;
    }
  }

  const months = [];
  const cursor = new Date(startMonth);
  let bucketCount = 0;
  while (cursor <= endMonth && bucketCount < 120) {
    months.push(buildMonthBucket(cursor.getFullYear(), cursor.getMonth()));
    cursor.setMonth(cursor.getMonth() + 1);
    bucketCount++;
  }

  const chartInvoices = timePeriod === 'All Time' || timePeriod === 'This Year' || timePeriod === 'This Quarter'
    ? filteredInvoices
    : companyInvoices;
  const chartExpenses = timePeriod === 'All Time' || timePeriod === 'This Year' || timePeriod === 'This Quarter'
    ? filteredExpenses
    : companyExpenses;
  const chartPurchases = timePeriod === 'All Time' || timePeriod === 'This Year' || timePeriod === 'This Quarter'
    ? filteredPurchases
    : companyPurchases;

  const findMonthBucket = (dateVal) => {
    if (!dateVal) return null;
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return null;
    return months.find((m) => m.monthIndex === d.getMonth() && m.year === d.getFullYear()) || null;
  };

  chartInvoices.forEach((inv) => {
    const bucket = findMonthBucket(inv.invoiceDate || inv.createdAt);
    if (bucket) bucket.Sales += inv.totalAmount || 0;
  });

  chartExpenses.forEach((exp) => {
    const bucket = findMonthBucket(exp.date || exp.createdAt);
    if (bucket) bucket.Expenses += exp.amount || 0;
  });

  chartPurchases.forEach((pr) => {
    const bucket = findMonthBucket(pr.purchaseDate || pr.createdAt);
    if (bucket) bucket.Expenses += pr.grandTotal || pr.totalAmount || 0;
  });

  const cashFlowData = months.map(({ month, Sales, Expenses }) => ({ month, Sales, Expenses }));

  const recentActivity = [
    ...companyInvoices.map((inv) => ({
      id: inv._id,
      type: 'Sale',
      title: `Invoice ${inv.invoiceNumber}`,
      subtitle: inv.customerName || 'Direct Customer',
      amount: inv.totalAmount || 0,
      date: new Date(inv.invoiceDate || inv.createdAt),
      status: inv.paymentStatus || 'Unpaid',
      path: '/sales',
    })),
    ...companyExpenses.map((exp) => ({
      id: exp._id,
      type: 'Expense',
      title: exp.title,
      subtitle: exp.category?.name || 'Operational Cost',
      amount: exp.amount || 0,
      date: new Date(exp.date || exp.createdAt),
      status: exp.paymentStatus || 'Paid',
      path: '/expenses',
    })),
    ...companyPurchases.map((pr) => ({
      id: pr._id,
      type: 'Purchase',
      title: pr.purchaseVoucherNumber || 'Purchase Entry',
      subtitle: pr.supplierName || pr.vendor?.name || 'Supplier',
      amount: pr.grandTotal || pr.totalAmount || 0,
      date: new Date(pr.purchaseDate || pr.createdAt),
      status: pr.paymentStatus || 'Unpaid',
      path: '/purchases',
    })),
  ]
    .sort((a, b) => b.date - a.date)
    .slice(0, 5);

  return {
    stats: {
      totalSales,
      salesPaid,
      salesDue,
      expensesPaid,
      expensesPending,
      purchasePending,
      totalInvoices: filteredInvoices.length,
      totalExpenses: filteredExpenses.length,
      netProfit,
    },
    expenseData,
    cashFlowData,
    recentActivity,
  };
}

/**
 * Compute Analytics KPIs, cash flow timeline, donut breakdown, top categories, and transaction ledger.
 */
export function computeAnalyticsData({
  invoices = [],
  expenses = [],
  purchaseEntries = [],
  companyId = '',
  activeCompanyName = '—',
  timePeriod = 'All Time',
  txFilter = 'All',
  searchTerm = '',
}) {
  const companyInvoices = invoices.filter((inv) => matchesCompany(inv, companyId));
  const companyExpenses = expenses.filter((exp) => matchesCompany(exp, companyId));
  const companyPurchases = purchaseEntries.filter((pr) => matchesCompany(pr, companyId));

  let currentInflow = 0;
  let currentOutflow = 0;
  let prevInflow = 0;
  let prevOutflow = 0;

  companyInvoices.forEach((inv) => {
    const date = inv.invoiceDate || inv.createdAt;
    const amount = inv.totalAmount || 0;
    if (checkDateInPeriod(date, timePeriod)) currentInflow += amount;
    else if (checkDateInPreviousPeriod(date, timePeriod)) prevInflow += amount;
  });

  companyExpenses.forEach((exp) => {
    const date = exp.date || exp.createdAt;
    const amount = exp.amount || 0;
    if (checkDateInPeriod(date, timePeriod)) currentOutflow += amount;
    else if (checkDateInPreviousPeriod(date, timePeriod)) prevOutflow += amount;
  });

  companyPurchases.forEach((pr) => {
    const date = pr.purchaseDate || pr.createdAt;
    const amount = pr.grandTotal || pr.totalAmount || 0;
    if (checkDateInPeriod(date, timePeriod)) currentOutflow += amount;
    else if (checkDateInPreviousPeriod(date, timePeriod)) prevOutflow += amount;
  });

  const netCashFlow = currentInflow - currentOutflow;
  const prevNetCashFlow = prevInflow - prevOutflow;

  const calcGrowth = (curr, prev) => {
    if (prev === 0) return curr > 0 ? 100 : 0;
    return Number((((curr - prev) / prev) * 100).toFixed(1));
  };

  const stats = {
    inflow: currentInflow,
    outflow: currentOutflow,
    totalFlow: currentInflow + currentOutflow,
    netCashFlow,
    closingBalance: netCashFlow,
    openingBalance: 0,
    inflowGrowth: calcGrowth(currentInflow, prevInflow),
    outflowGrowth: calcGrowth(currentOutflow, prevOutflow),
    netGrowth: calcGrowth(netCashFlow, prevNetCashFlow),
  };

  const now = new Date();
  let cashFlowTimeline = [];

  if (timePeriod === 'This Month' || timePeriod === 'Last 30 Days') {
    const daysCount = timePeriod === 'This Month'
      ? new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
      : 30;
    const dataset = [];
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      if (timePeriod === 'This Month' && d.getMonth() !== now.getMonth()) continue;
      dataset.push({
        label: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        dateObj: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
        Inflow: 0,
        Outflow: 0,
      });
    }

    const matchDay = (dateVal) => {
      const d = new Date(dateVal);
      return dataset.find(
        (pt) =>
          pt.dateObj.getDate() === d.getDate() &&
          pt.dateObj.getMonth() === d.getMonth() &&
          pt.dateObj.getFullYear() === d.getFullYear()
      );
    };

    companyInvoices.forEach((inv) => {
      const m = matchDay(inv.invoiceDate || inv.createdAt);
      if (m) m.Inflow += inv.totalAmount || 0;
    });
    companyExpenses.forEach((exp) => {
      const m = matchDay(exp.date || exp.createdAt);
      if (m) m.Outflow -= exp.amount || 0;
    });
    companyPurchases.forEach((pr) => {
      const m = matchDay(pr.purchaseDate || pr.createdAt);
      if (m) m.Outflow -= pr.grandTotal || pr.totalAmount || 0;
    });

    cashFlowTimeline = dataset.map((item) => ({
      name: item.label,
      Inflow: item.Inflow,
      Outflow: item.Outflow,
      'Net Cash Flow': item.Inflow + item.Outflow,
    }));
  } else {
    let oldestDate = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    const allDates = [
      ...companyInvoices.map((inv) => new Date(inv.invoiceDate || inv.createdAt)),
      ...companyExpenses.map((exp) => new Date(exp.date || exp.createdAt)),
      ...companyPurchases.map((pr) => new Date(pr.purchaseDate || pr.createdAt)),
    ].filter((d) => !isNaN(d.getTime()));

    if (allDates.length > 0) {
      const minDate = new Date(Math.min(...allDates));
      oldestDate = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
    }

    const dataset = [];
    const current = new Date(oldestDate);
    let timelineCount = 0;
    while (current <= now && timelineCount < 120) {
      dataset.push({
        monthName: current.toLocaleString('default', { month: 'short' }),
        year: current.getFullYear(),
        monthIndex: current.getMonth(),
        Inflow: 0,
        Outflow: 0,
      });
      current.setMonth(current.getMonth() + 1);
      timelineCount++;
    }

    companyInvoices.forEach((inv) => {
      const d = new Date(inv.invoiceDate || inv.createdAt);
      const m = dataset.find((pt) => pt.monthIndex === d.getMonth() && pt.year === d.getFullYear());
      if (m) m.Inflow += inv.totalAmount || 0;
    });
    companyExpenses.forEach((exp) => {
      const d = new Date(exp.date || exp.createdAt);
      const m = dataset.find((pt) => pt.monthIndex === d.getMonth() && pt.year === d.getFullYear());
      if (m) m.Outflow -= exp.amount || 0;
    });
    companyPurchases.forEach((pr) => {
      const d = new Date(pr.purchaseDate || pr.createdAt);
      const m = dataset.find((pt) => pt.monthIndex === d.getMonth() && pt.year === d.getFullYear());
      if (m) m.Outflow -= pr.grandTotal || pr.totalAmount || 0;
    });

    cashFlowTimeline = dataset.map((item) => ({
      name: `${item.monthName} ${item.year.toString().slice(-2)}`,
      Inflow: item.Inflow,
      Outflow: item.Outflow,
      'Net Cash Flow': item.Inflow + item.Outflow,
    }));
  }

  const totalFlow = currentInflow + currentOutflow;
  const donutData = totalFlow === 0
    ? []
    : [
        { name: 'Inflow', value: currentInflow, color: '#10b981', pct: ((currentInflow / totalFlow) * 100).toFixed(1) },
        { name: 'Outflow', value: currentOutflow, color: '#ef4444', pct: ((currentOutflow / totalFlow) * 100).toFixed(1) },
      ];

  const categoriesMap = {};
  companyExpenses.forEach((exp) => {
    if (checkDateInPeriod(exp.date || exp.createdAt, timePeriod)) {
      const catName = exp.category?.name || 'Operations';
      categoriesMap[catName] = (categoriesMap[catName] || 0) + (exp.amount || 0);
    }
  });
  companyPurchases.forEach((pr) => {
    if (checkDateInPeriod(pr.purchaseDate || pr.createdAt, timePeriod)) {
      const amount = pr.grandTotal || pr.totalAmount || 0;
      categoriesMap.Procurements = (categoriesMap.Procurements || 0) + amount;
    }
  });

  const totalOut = currentOutflow || 1;
  const topCategories = Object.keys(categoriesMap)
    .map((name) => ({ name, amount: categoriesMap[name] }))
    .sort((a, b) => b.amount - a.amount)
    .map((item) => ({
      ...item,
      pct: Number(((item.amount / totalOut) * 100).toFixed(1)),
    }))
    .slice(0, 5);

  const feed = [
    ...companyInvoices.map((inv) => ({
      id: inv._id,
      type: 'Inflow',
      category: 'Sales Revenue',
      description: `Invoice ${inv.invoiceNumber}`,
      account: inv.companyId?.companyName || activeCompanyName,
      amount: inv.totalAmount || 0,
      date: new Date(inv.invoiceDate || inv.createdAt),
      method: 'Bank Transfer',
      status: inv.paymentStatus || 'Pending',
    })),
    ...companyExpenses.map((exp) => ({
      id: exp._id,
      type: 'Outflow',
      category: exp.category?.name || 'Office Supplies',
      description: exp.title,
      account: exp.companyId?.companyName || exp.paymentMethod || '—',
      amount: exp.amount || 0,
      date: new Date(exp.date || exp.createdAt),
      method: exp.paymentMethod || 'UPI',
      status: exp.paymentStatus || 'Paid',
    })),
    ...companyPurchases.map((pr) => ({
      id: pr._id,
      type: 'Outflow',
      category: 'Procurements',
      description: pr.purchaseVoucherNumber || 'Purchase Entry',
      account: pr.companyId?.companyName || pr.paymentMode || '—',
      amount: pr.grandTotal || pr.totalAmount || 0,
      date: new Date(pr.purchaseDate || pr.createdAt),
      method: pr.paymentMode || 'NEFT',
      status: pr.paymentStatus || 'Pending',
    })),
  ].sort((a, b) => b.date - a.date);

  const query = (searchTerm || '').toLowerCase().trim();
  const consolidatedTransactions = feed.filter((tx) => {
    if (txFilter === 'Inflow' && tx.type !== 'Inflow') return false;
    if (txFilter === 'Outflow' && tx.type !== 'Outflow') return false;
    if (query) {
      return (
        tx.description.toLowerCase().includes(query) ||
        tx.category.toLowerCase().includes(query) ||
        tx.account.toLowerCase().includes(query)
      );
    }
    return true;
  });

  return {
    stats,
    dateRangeLabel: getPeriodDateRangeLabel(timePeriod),
    cashFlowTimeline,
    donutData,
    topCategories,
    consolidatedTransactions,
  };
}

/**
 * Filter and aggregate Expenses, Purchase Entries, and Sales Invoices for Reports.
 */
export function computeReportsData({
  expenses = [],
  purchaseEntries = [],
  invoices = [],
  companyId = '',
  searchTerm = '',
  fromDate = '',
  toDate = '',
}) {
  const query = (searchTerm || '').toLowerCase().trim();
  const fromStart = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
  const toEnd = toDate ? new Date(`${toDate}T23:59:59`) : null;

  const checkDateInRange = (dateValue) => {
    if (!dateValue) return true;
    const dateObj = new Date(dateValue);
    if (fromStart && dateObj < fromStart) return false;
    if (toEnd && dateObj > toEnd) return false;
    return true;
  };

  const filteredExpenses = expenses
    .filter((exp) => {
      if (!matchesCompany(exp, companyId)) return false;
      const matchSearch =
        !query ||
        (exp.title && exp.title.toLowerCase().includes(query)) ||
        (exp.category?.name && exp.category.name.toLowerCase().includes(query)) ||
        (exp.paidTo && exp.paidTo.toLowerCase().includes(query)) ||
        (exp.notes && exp.notes.toLowerCase().includes(query));
      return matchSearch && checkDateInRange(exp.date);
    })
    .map((exp) => {
      const plain = typeof exp.toObject === 'function' ? exp.toObject() : { ...exp };
      plain.amountInWords = priceToWords(plain.amount || 0);
      return plain;
    });

  const expenseTotal = filteredExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  const expensePaid = filteredExpenses
    .filter((e) => e.paymentStatus === 'Paid')
    .reduce((sum, e) => sum + (e.amount || 0), 0);
  const expenseRemaining = filteredExpenses
    .filter((e) => e.paymentStatus !== 'Paid')
    .reduce((sum, e) => sum + (e.amount || 0), 0);

  const filteredPurchases = purchaseEntries
    .filter((entry) => {
      if (!matchesCompany(entry, companyId)) return false;
      const matchSearch =
        !query ||
        (entry.invoiceNumber && entry.invoiceNumber.toLowerCase().includes(query)) ||
        (entry.supplierName && entry.supplierName.toLowerCase().includes(query)) ||
        (entry.vendor?.name && entry.vendor.name.toLowerCase().includes(query)) ||
        (entry.purchaseVoucherNumber && entry.purchaseVoucherNumber.toLowerCase().includes(query));
      return matchSearch && checkDateInRange(entry.purchaseDate || entry.createdAt);
    })
    .map((entry) => {
      const plain = typeof entry.toObject === 'function' ? entry.toObject() : { ...entry };
      plain.amountInWords = priceToWords(plain.grandTotal || plain.totalAmount || 0);
      return plain;
    });

  const purchaseTotal = filteredPurchases.reduce((sum, p) => sum + (p.grandTotal || p.totalAmount || 0), 0);
  const purchasePaid = filteredPurchases.reduce((sum, p) => sum + (p.amountPaid || 0), 0);
  const purchaseRemaining = filteredPurchases.reduce((sum, p) => sum + (p.amountDue || 0), 0);

  const filteredInvoices = invoices
    .filter((inv) => {
      if (!matchesCompany(inv, companyId)) return false;
      const matchSearch =
        !query ||
        (inv.invoiceNumber && inv.invoiceNumber.toLowerCase().includes(query)) ||
        (inv.customerName && inv.customerName.toLowerCase().includes(query)) ||
        (inv.customerCompany && inv.customerCompany.toLowerCase().includes(query));
      return matchSearch && checkDateInRange(inv.invoiceDate || inv.createdAt);
    })
    .map(enrichSaleInvoice);

  const salesTotal = filteredInvoices.reduce((sum, s) => sum + (s.totalAmount || 0), 0);
  const salesTax = filteredInvoices.reduce((sum, s) => sum + (s.taxAmount || 0), 0);
  const salesNet = salesTotal - salesTax;

  return {
    filteredExpenses,
    expenseMetrics: { total: expenseTotal, paid: expensePaid, remaining: expenseRemaining },
    filteredPurchases,
    purchaseMetrics: { total: purchaseTotal, paid: purchasePaid, remaining: purchaseRemaining },
    filteredInvoices,
    salesMetrics: { total: salesTotal, tax: salesTax, net: salesNet },
  };
}

/**
 * Aggregate full profile KPIs and transaction records for a single Vendor.
 */
export function computeVendorDetailsSummary({
  vendor,
  purchaseEntries = [],
  purchaseOrders = [],
  supplierLedger = [],
  expenses = [],
  companyId = '',
}) {
  const vendorNameLower = (vendor?.name || '').trim().toLowerCase();

  const filteredEntries = purchaseEntries
    .filter((entry) => matchesCompany(entry, companyId))
    .map((entry) => {
      const plain = typeof entry.toObject === 'function' ? entry.toObject() : { ...entry };
      plain.amountInWords = priceToWords(plain.grandTotal || plain.totalAmount || 0);
      return plain;
    });

  const filteredOrders = purchaseOrders
    .filter((po) => matchesCompany(po, companyId))
    .map((po) => {
      const plain = typeof po.toObject === 'function' ? po.toObject() : { ...po };
      plain.amountInWords = priceToWords(plain.totalAmount || 0);
      return plain;
    });

  const filteredExpenses = expenses
    .filter((exp) => matchesCompany(exp, companyId))
    .filter((exp) => vendorNameLower && (exp.paidTo || '').trim().toLowerCase() === vendorNameLower)
    .map((exp) => {
      const plain = typeof exp.toObject === 'function' ? exp.toObject() : { ...exp };
      plain.amountInWords = priceToWords(plain.amount || 0);
      return plain;
    });

  const entryIds = new Set(filteredEntries.map((e) => String(e._id)));
  const filteredLedger = companyId
    ? supplierLedger.filter((item) => !item.purchaseEntry || entryIds.has(String(item.purchaseEntry?._id || item.purchaseEntry)))
    : supplierLedger;

  const totalBilled = filteredEntries.reduce((sum, e) => sum + (e.grandTotal || e.totalAmount || 0), 0);
  const totalPaid = filteredEntries.reduce((sum, e) => sum + (e.amountPaid || 0), 0);
  const totalDue = filteredEntries.reduce((sum, e) => sum + (e.amountDue || 0), 0);
  const totalExpensePaidToVendor = filteredExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  const ledgerBalance = filteredLedger.length > 0
    ? (filteredLedger[filteredLedger.length - 1]?.balance ?? totalDue)
    : totalDue;

  return {
    vendor,
    summary: {
      totalBilled,
      totalPaid,
      totalDue,
      ledgerBalance,
      totalExpensePaidToVendor,
      purchaseEntryCount: filteredEntries.length,
      purchaseOrderCount: filteredOrders.length,
      expenseCount: filteredExpenses.length,
      totalTransactions: filteredEntries.length + filteredOrders.length + filteredExpenses.length,
    },
    purchaseEntries: filteredEntries,
    purchaseOrders: filteredOrders,
    supplierLedger: filteredLedger,
    expenses: filteredExpenses,
  };
}

export function computeCustomerDetailsSummary({
  customer,
  saleInvoices = [],
  quotations = [],
  companyId = '',
  allowEmailFallback = false,
  allowNameFallback = false,
}) {
  const custEmailLower = (customer?.email || '').trim().toLowerCase();
  const custNameLower = (customer?.name || '').trim().toLowerCase();
  const custIdStr = customer?._id ? String(customer._id) : '';

  const filteredInvoices = saleInvoices
    .filter((inv) => matchesCompany(inv, companyId))
    .filter((inv) => {
      const invCustId = inv.customer?._id || inv.customer;
      if (invCustId) {
        return Boolean(custIdStr && String(invCustId) === custIdStr);
      }
      const invEmail = (inv.customerEmail || '').trim().toLowerCase();
      if (invEmail) {
        return Boolean(allowEmailFallback && custEmailLower && invEmail === custEmailLower);
      }
      if (allowNameFallback && custNameLower) {
        const invName = (inv.customerName || '').trim().toLowerCase();
        return invName === custNameLower;
      }
      return false;
    })
    .map(enrichSaleInvoice);

  const filteredQuotations = quotations
    .filter((q) => matchesCompany(q, companyId))
    .filter((q) => {
      const qEmail = (q.clientEmail || '').trim().toLowerCase();
      if (qEmail) {
        return Boolean(allowEmailFallback && custEmailLower && qEmail === custEmailLower);
      }
      if (allowNameFallback && custNameLower) {
        const qName = (q.clientName || '').trim().toLowerCase();
        return qName === custNameLower;
      }
      return false;
    })
    .map((q) => (typeof q.toObject === 'function' ? q.toObject() : { ...q }));

  const totalInvoiced = filteredInvoices.reduce((sum, inv) => sum + (inv.totalAmount || 0), 0);
  const totalReceived = filteredInvoices.reduce((sum, inv) => sum + (inv.amountPaid || 0), 0);
  const totalDue = filteredInvoices.reduce((sum, inv) => sum + (inv.amountDue || 0), 0);

  return {
    customer,
    summary: {
      totalInvoiced,
      totalReceived,
      totalDue,
      invoiceCount: filteredInvoices.length,
      quotationCount: filteredQuotations.length,
      totalTransactions: filteredInvoices.length + filteredQuotations.length,
    },
    invoices: filteredInvoices,
    quotations: filteredQuotations,
  };
}
