import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType, WidthType } from 'docx';
import CompanySetting from '../models/CompanySetting.js';
import { priceToWords, buildInvoiceGstSummaryRows } from './calculations.js';
import {
  buildTaxInvoiceHtml,
  buildPurchaseOrderHtml,
  buildPurchaseVoucherHtml,
  buildExpenseVoucherHtml,
} from './documentTemplates.js';
import { htmlToPdfBuffer } from './pdfRenderer.js';

/** Fetch settings from DB; fail explicitly if no company profile has been configured */
async function getSettings(companyId = null) {
  let settings;
  if (companyId) {
    try {
      settings = await CompanySetting.findById(companyId);
    } catch (err) {
      console.error('Error finding company settings by ID:', err);
    }
  }
  if (!settings) {
    settings = await CompanySetting.findOne();
  }
  if (!settings) {
    throw new Error('No company profile configured. Please create a company profile in Settings first.');
  }
  return settings;
}

const isPurchaseOrderDoc = (doc = {}) =>
  doc.titleText === 'PURCHASE ORDER' || doc.titleText === 'PURCHASE VOUCHER';

// ─────────────────────────────────────────────────────────────
// HTML GENERATORS (Single Source of Truth for Preview & PDF)
// ─────────────────────────────────────────────────────────────

export async function generateInvoiceHtml(invoice) {
  const settings = await getSettings(invoice.companyId);
  if (isPurchaseOrderDoc(invoice)) {
    return buildPurchaseOrderHtml(invoice, settings);
  }
  return buildTaxInvoiceHtml(invoice, settings);
}

export async function generatePurchaseOrderHtml(poData) {
  const settings = await getSettings(poData.companyId);
  return buildPurchaseOrderHtml(poData, settings);
}

export async function generatePurchaseVoucherHtml(purchaseEntry) {
  const settings = await getSettings(purchaseEntry.companyId);
  return buildPurchaseVoucherHtml(purchaseEntry, settings);
}

export async function generateExpenseVoucherHtml(expense) {
  const settings = await getSettings(expense.companyId);
  return buildExpenseVoucherHtml(expense, settings);
}

// ─────────────────────────────────────────────────────────────
// BUFFER GENERATORS (PDF via Puppeteer, DOCX via docx)
// ─────────────────────────────────────────────────────────────

async function generateInvoiceDocxBuffer(invoice, settings) {
  const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
  const fmtIn = (n) => Number(n || 0).toLocaleString('en-IN');
  const totalAmountVal = Number(invoice.totalAmount) || 0;
  const taxAmountVal =
    invoice.taxAmount !== undefined && invoice.taxAmount !== null
      ? Number(invoice.taxAmount)
      : (totalAmountVal * 18) / 118;
  const cgstVal = round2(taxAmountVal / 2);
  const sgstVal = round2(taxAmountVal - cgstVal);
  const baseAmountVal = totalAmountVal - taxAmountVal;
  const invItems = invoice.items || [];
  const totalQuantity = invItems.reduce((s, i) => s + Number(i.quantity ?? i.qty ?? 1), 0);
  const invUnitSet = new Set(invItems.map((item) => (typeof item.unit === 'string' ? item.unit.trim() : '')).filter(Boolean));
  const invCommonUnit = invUnitSet.size === 1 && invItems.every((item) => (item.unit || '').trim() === [...invUnitSet][0])
    ? [...invUnitSet][0]
    : '';
  const fmtQtyUnit = (qty, unit) => {
    const cleanUnit = typeof unit === 'string' ? unit.trim() : '';
    return cleanUnit ? `${qty} ${cleanUnit}` : String(qty);
  };
  const invExplicitRates = invItems
    .map((item) => (item.taxRate !== undefined && item.taxRate !== null && item.taxRate !== '' ? Number(item.taxRate) : null))
    .filter((r) => r !== null && Number.isFinite(r));
  const invUniqueRates = [...new Set(invExplicitRates)];
  let invHalfGstLabel;
  if (taxAmountVal <= 0) {
    invHalfGstLabel = '0%';
  } else if (invUniqueRates.length === 1) {
    invHalfGstLabel = `${Number((invUniqueRates[0] / 2).toFixed(2))}%`;
  } else if (invUniqueRates.length > 1) {
    invHalfGstLabel = 'Mixed';
  } else if (baseAmountVal > 0) {
    const eff = Math.round(((taxAmountVal / baseAmountVal) * 100) * 100) / 100;
    invHalfGstLabel = `${Number((eff / 2).toFixed(2))}%`;
  } else {
    invHalfGstLabel = '0%';
  }
  const invDiscountVal = Number(invoice.discountAmount || 0);
  const invItemsNetSum = invItems.reduce((sum, item) => {
    const qty = Number(item.quantity ?? item.qty ?? 1);
    const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
    const itemDisc = Number(item.discount || 0);
    return sum + (item.subtotal !== undefined ? Number(item.subtotal) : qty * unitPrice - itemDisc);
  }, 0);
  const invDiscountDeductedFromBase =
    invDiscountVal > 0 && Math.abs((invItemsNetSum - invDiscountVal) - baseAmountVal) < 0.05;
  const invPaidVal = Number(invoice.amountPaid || 0);
  const invDueVal = invoice.amountDue !== undefined && invoice.amountDue !== null
    ? Number(invoice.amountDue)
    : Math.max(0, totalAmountVal - invPaidVal);

  const isPO = isPurchaseOrderDoc(invoice);
  const clientName = (invoice.customerName || invoice.client || 'N/A').toUpperCase();
  const poVendor = invoice.vendor && typeof invoice.vendor === 'object' ? invoice.vendor : {};
  const poContact = poVendor.contactPerson || invoice.customerContact || '';
  const poEmail = poVendor.email || invoice.customerEmail || '';
  const poPan = poVendor.panNumber || invoice.customerPan || '';
  const poShipping = poVendor.shippingAddressText || invoice.customerShippingAddress || '';
  const poPaymentTerms = poVendor.paymentTerms || invoice.paymentTerms || '';
  const poLinkedEntry = invoice.linkedEntry || null;
  const poHasSupplierBank = Boolean(invoice.supplierBankName || invoice.supplierAccountNumber);
  const poDateStr = invoice.createdAt || invoice.date
    ? new Date(invoice.createdAt || invoice.date).toLocaleDateString('en-GB')
    : 'N/A';

  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: settings.companyName, bold: true, size: 28, color: '002e6e' })],
          }),
          new Paragraph({ text: '' }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: invoice.titleText || (isPO ? 'PURCHASE ORDER' : 'INVOICE'), bold: true, size: 40, color: '00b4d8' })],
          }),
          ...(isPO
            ? [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({ text: `PO No: ${invoice.poNumber || invoice.invoiceNumber || 'N/A'}   |   Date: ${poDateStr}`, bold: true, size: 20, color: '334155' }),
                  ],
                }),
              ]
            : []),
          new Paragraph({ text: '' }),

          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: isPO ? 'VENDOR / SUPPLIER' : 'FROM', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: isPO ? 'DELIVER TO (CORPORATE BILLING)' : 'BILL TO', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({
                    children: isPO
                      ? [
                          new Paragraph({ children: [new TextRun({ text: clientName, bold: true })] }),
                          ...(poContact ? [new Paragraph({ text: `Contact: ${poContact}` })] : []),
                          ...(poEmail ? [new Paragraph({ text: `Email: ${poEmail}` })] : []),
                          new Paragraph({ text: `Phone: ${invoice.customerPhone || 'N/A'}` }),
                          new Paragraph({ text: `GSTIN: ${invoice.customerGst || 'N/A'}` }),
                          ...(poPan ? [new Paragraph({ text: `PAN: ${poPan}` })] : []),
                          new Paragraph({ text: invoice.customerAddress || 'N/A' }),
                          ...(poShipping ? [new Paragraph({ text: `Ship To: ${poShipping}` })] : []),
                          ...(invoice.linkedInvoiceNumber ? [new Paragraph({ children: [new TextRun({ text: `Invoice No: ${invoice.linkedInvoiceNumber}`, bold: true })] })] : []),
                        ]
                      : [
                          new Paragraph({ children: [new TextRun({ text: settings.companyName, bold: true })] }),
                          new Paragraph({ text: settings.address }),
                          new Paragraph({ text: `Mobile: ${settings.mobile}` }),
                          new Paragraph({ text: `GST No: ${settings.gstNumber}` }),
                        ],
                  }),
                  new TableCell({
                    children: isPO
                      ? [
                          new Paragraph({ children: [new TextRun({ text: settings.companyName.toUpperCase(), bold: true })] }),
                          new Paragraph({ text: settings.address || 'N/A' }),
                          new Paragraph({ text: `Mobile: ${settings.mobile || settings.phone || 'N/A'}` }),
                          new Paragraph({ text: `GST No: ${settings.gstNumber || 'N/A'}` }),
                          ...(poPaymentTerms ? [new Paragraph({ children: [new TextRun({ text: `Payment Terms: ${poPaymentTerms}`, bold: true })] })] : []),
                        ]
                      : [
                          new Paragraph({ children: [new TextRun({ text: clientName, bold: true })] }),
                          new Paragraph({ text: invoice.customerAddress || 'N/A' }),
                          new Paragraph({ text: `GST NO: ${invoice.customerGst || 'N/A'}` }),
                          new Paragraph({ text: `Phone: ${invoice.customerPhone || 'N/A'}` }),
                        ],
                  }),
                ],
              }),
            ],
          }),
          new Paragraph({ text: '' }),

          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: isPO
                  ? [
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'S NO', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Description Specs', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Qty', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Unit Price', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'GST Rate', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Taxable Amt', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                    ]
                  : [
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'S NO', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Description of Services', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'HSN Code', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Quantity', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Amount', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                    ],
              }),
              ...(invoice.items || []).map((item, idx) => {
                const itemTotal = Number(item.total) || (item.quantity || 1) * (item.unitPrice || item.price || 0);
                return new TableRow({
                  children: isPO
                    ? [
                        new TableCell({ children: [new Paragraph(String(idx + 1))] }),
                        new TableCell({ children: [new Paragraph(item.description || item.name || 'Item')] }),
                        new TableCell({ children: [new Paragraph(String(item.quantity || 1))] }),
                        new TableCell({ children: [new Paragraph(`${fmtIn(item.unitPrice || item.price || 0)}/-`)] }),
                        new TableCell({ children: [new Paragraph(`${item.taxRate ?? 18}%`)] }),
                        new TableCell({ children: [new Paragraph(`${fmtIn(itemTotal)}/-`)] }),
                      ]
                    : [
                        new TableCell({ children: [new Paragraph(String(idx + 1))] }),
                        new TableCell({ children: [new Paragraph(item.description || item.name || 'Item')] }),
                        new TableCell({ children: [new Paragraph(item.hsnCode || settings.defaultHsnCode || 'N/A')] }),
                        new TableCell({ children: [new Paragraph(fmtQtyUnit(item.quantity ?? item.qty ?? 1, item.unit))] }),
                        new TableCell({ children: [new Paragraph(`${fmtIn(item.subtotal ?? itemTotal)}/-`)] }),
                      ],
                });
              }),
              ...(isPO
                ? [
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Subtotal (Pre-Tax):', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(totalAmountVal - taxAmountVal)}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Tax (GST Amt):', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(taxAmountVal)}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Grand Total (Incl. Tax):', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(totalAmountVal)}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                    ...(poLinkedEntry
                      ? [
                          new TableRow({
                            children: [
                              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `Amount Paid (${poLinkedEntry.paymentMode || 'Cash'}):`, bold: true, color: '15803d' })] })] }),
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `-${fmtIn(poLinkedEntry.amountPaid || 0)}/-`, bold: true, color: '15803d' })] })] }),
                            ],
                          }),
                          new TableRow({
                            children: [
                              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Outstanding Due:', bold: true, color: 'b91c1c' })] })], shading: { fill: 'E8E5D3' } }),
                              new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                              new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                              new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                              new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(poLinkedEntry.amountDue || 0)}/-`, bold: true, color: 'b91c1c' })] })], shading: { fill: 'E8E5D3' } }),
                            ],
                          }),
                        ]
                      : []),
                  ]
                : [
                    ...(invDiscountDeductedFromBase
                      ? [
                          new TableRow({
                            children: [
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph('Invoice Discount')] }),
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph(`-${fmtIn(invDiscountVal)}/-`)] }),
                            ],
                          }),
                        ]
                      : []),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph(`CGST (${invHalfGstLabel})`)] }),
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph(`${fmtIn(cgstVal)}/-`)] }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph(`SGST (${invHalfGstLabel})`)] }),
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph(`${fmtIn(sgstVal)}/-`)] }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Total:', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: fmtQtyUnit(totalQuantity, invCommonUnit), bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(totalAmountVal)}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                    ...(invPaidVal > 0
                      ? [
                          new TableRow({
                            children: [
                              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Amount Paid:', bold: true, color: '15803d' })] })] }),
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph('')] }),
                              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `-${fmtIn(invPaidVal)}/-`, bold: true, color: '15803d' })] })] }),
                            ],
                          }),
                          new TableRow({
                            children: [
                              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Amount Due:', bold: true, color: 'b91c1c' })] })], shading: { fill: 'E8E5D3' } }),
                              new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                              new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                              new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                              new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(invDueVal)}/-`, bold: true, color: 'b91c1c' })] })], shading: { fill: 'E8E5D3' } }),
                            ],
                          }),
                        ]
                      : []),
                  ]),
            ],
          }),
          new Paragraph({ text: '' }),

          ...(!isPO
            ? [
                new Paragraph({ children: [new TextRun({ text: 'GST Tax Summary', bold: true, size: 20 })] }),
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: [
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'HSN / SAC', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'GST %', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Taxable Value', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'CGST', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'SGST', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Total Tax Amount', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                    ...buildInvoiceGstSummaryRows({
                      items: invItems,
                      defaultHsnCode: settings.defaultHsnCode,
                      discountAmount: invDiscountVal,
                      baseAmount: baseAmountVal,
                      taxAmount: taxAmountVal,
                    }).map(
                      (row) =>
                        new TableRow({
                          children: [
                            new TableCell({ children: [new Paragraph(row.hsnCode)] }),
                            new TableCell({ children: [new Paragraph(`${row.taxRate}%`)] }),
                            new TableCell({ children: [new Paragraph(`${fmtIn(row.taxableAmount)}/-`)] }),
                            new TableCell({ children: [new Paragraph(`${fmtIn(row.cgst)}/- (${row.halfRate}%)`)] }),
                            new TableCell({ children: [new Paragraph(`${fmtIn(row.sgst)}/- (${row.halfRate}%)`)] }),
                            new TableCell({ children: [new Paragraph(`${fmtIn(row.totalTax)}/-`)] }),
                          ],
                        })
                    ),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Total', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(baseAmountVal)}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(cgstVal)}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(sgstVal)}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${fmtIn(taxAmountVal)}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                  ],
                }),
                new Paragraph({ text: '' }),
              ]
            : []),

          new Paragraph({ children: [new TextRun({ text: `${isPO ? 'Amount in Words:' : 'Total Amount (in words):'} ${priceToWords(totalAmountVal, settings.currency)}`, bold: true })] }),
          new Paragraph({ text: '' }),

          new Paragraph({ children: [new TextRun({ text: isPO ? 'Supplier Bank Details' : "Company's Bank Details", bold: true })] }),
          ...(isPO
            ? (poHasSupplierBank
                ? [
                    new Paragraph({ text: `A/c Holder's Name : ${invoice.supplierAccountHolderName || clientName || 'N/A'}` }),
                    new Paragraph({ text: `Bank Name : ${invoice.supplierBankName || 'N/A'}` }),
                    new Paragraph({ text: `Account No : ${invoice.supplierAccountNumber || 'N/A'}` }),
                    new Paragraph({ text: `Branch & IFS Code : ${invoice.supplierIfscCode || 'N/A'}` }),
                  ]
                : [new Paragraph({ text: 'Not provided' })])
            : [
                new Paragraph({ text: `A/c Holder's Name : ${settings.accountHolderName}` }),
                new Paragraph({ text: `Bank Name : ${settings.bankName}` }),
                new Paragraph({ text: `Account No : ${settings.accountNumber}` }),
                new Paragraph({ text: `Branch & IFS Code : ${settings.ifscCode}` }),
              ]),
          new Paragraph({ text: '' }),

          ...(!isPO && settings.noteText
            ? [
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: [
                    new TableRow({ children: [new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Note', bold: true })], alignment: AlignmentType.CENTER })], shading: { fill: 'E8E5D3' } })] }),
                    new TableRow({ children: [new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: settings.noteText, italic: true })], alignment: AlignmentType.CENTER })] })] }),
                  ],
                }),
              ]
            : []),

          ...(isPO
            ? [
                new Paragraph({ text: '' }),
                new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Corporate Authorizations', bold: true, size: 18, color: '555555' })] }),
                new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Authorized Signatory', size: 16, color: '333333' })] }),
                new Paragraph({ text: '' }),
                new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: '___________________________________', color: '94a3b8' })] }),
                new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: settings.companyName.toUpperCase(), bold: true, size: 17, color: '000000' })] }),
              ]
            : []),
        ],
      },
    ],
  });

  return Packer.toBuffer(doc);
}

/**
 * Generate an invoice / PO Buffer (PDF via Puppeteer, or DOCX)
 */
export async function generateInvoiceBuffer(invoice, format = 'pdf') {
  const settings = await getSettings(invoice.companyId);
  if (format === 'docx') {
    return generateInvoiceDocxBuffer(invoice, settings);
  }
  const html = isPurchaseOrderDoc(invoice)
    ? buildPurchaseOrderHtml(invoice, settings)
    : buildTaxInvoiceHtml(invoice, settings);
  return htmlToPdfBuffer(html);
}

export async function generatePurchaseOrderBuffer(poData, format = 'pdf') {
  const settings = await getSettings(poData.companyId);
  if (format === 'docx') {
    return generateInvoiceDocxBuffer(poData, settings);
  }
  const html = buildPurchaseOrderHtml(poData, settings);
  return htmlToPdfBuffer(html);
}

export async function generatePurchaseVoucherBuffer(purchaseEntry) {
  const html = await generatePurchaseVoucherHtml(purchaseEntry);
  return htmlToPdfBuffer(html);
}

export async function generateExpenseVoucherBuffer(expense) {
  const html = await generateExpenseVoucherHtml(expense);
  return htmlToPdfBuffer(html);
}

export default generateInvoiceBuffer;
