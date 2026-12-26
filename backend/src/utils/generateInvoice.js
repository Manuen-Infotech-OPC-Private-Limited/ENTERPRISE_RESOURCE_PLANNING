import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType, WidthType } from 'docx';
import CompanySetting from '../models/CompanySetting.js';
import { priceToWords } from './calculations.js';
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
  const totalAmountVal = Number(invoice.totalAmount) || 0;
  const taxAmountVal =
    invoice.taxAmount !== undefined && invoice.taxAmount !== null
      ? Number(invoice.taxAmount)
      : (totalAmountVal * 18) / 118;
  const cgstVal = taxAmountVal / 2;
  const sgstVal = taxAmountVal / 2;
  const baseAmountVal = totalAmountVal - taxAmountVal;
  const totalQuantity = (invoice.items || []).reduce((s, i) => s + (i.quantity || 1), 0);

  const isPO = isPurchaseOrderDoc(invoice);
  const clientName = (invoice.customerName || invoice.client || 'N/A').toUpperCase();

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
                          new Paragraph({ text: invoice.customerAddress || 'N/A' }),
                          new Paragraph({ text: `Phone: ${invoice.customerPhone || 'N/A'}` }),
                          new Paragraph({ text: `GST No: ${invoice.customerGst || 'N/A'}` }),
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
                          new Paragraph({ text: settings.address }),
                          new Paragraph({ text: `Mobile: ${settings.mobile}` }),
                          new Paragraph({ text: `GST No: ${settings.gstNumber}` }),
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
                      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Total Cost', bold: true })] })], shading: { fill: 'E8E5D3' } }),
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
                        new TableCell({ children: [new Paragraph(`${Number(item.unitPrice || item.price || 0).toLocaleString()}/-`)] }),
                        new TableCell({ children: [new Paragraph(`${item.taxRate ?? 18}%`)] }),
                        new TableCell({ children: [new Paragraph(`${Number(itemTotal).toLocaleString()}/-`)] }),
                      ]
                    : [
                        new TableCell({ children: [new Paragraph(String(idx + 1))] }),
                        new TableCell({ children: [new Paragraph(item.description || item.name || 'Item')] }),
                        new TableCell({ children: [new Paragraph(item.hsnCode || settings.defaultHsnCode)] }),
                        new TableCell({ children: [new Paragraph(`${item.quantity} Months`)] }),
                        new TableCell({ children: [new Paragraph(`${Number(item.subtotal ?? itemTotal).toLocaleString()}/-`)] }),
                      ],
                });
              }),
              ...(isPO
                ? [
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Subtotal:', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${Number(totalAmountVal - taxAmountVal).toLocaleString()}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Tax (GST Amt):', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${Number(taxAmountVal).toLocaleString()}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Grand Total Cost:', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${totalAmountVal.toLocaleString()}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                  ]
                : [
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph('CGST')] }),
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph(`${cgstVal.toLocaleString()}/-`)] }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph('SGST')] }),
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph('')] }),
                        new TableCell({ children: [new Paragraph(`${sgstVal.toLocaleString()}/-`)] }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Total:', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph('')], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${totalQuantity} Months`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: `${totalAmountVal.toLocaleString()}/-`, bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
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
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'HSN', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Amount', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'CGST', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'SGST', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                        new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Total Tax Amount', bold: true })] })], shading: { fill: 'E8E5D3' } }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        new TableCell({ children: [new Paragraph(settings.defaultHsnCode)] }),
                        new TableCell({ children: [new Paragraph(`${baseAmountVal.toLocaleString()}/-`)] }),
                        new TableCell({ children: [new Paragraph(`${cgstVal.toLocaleString()}/-`)] }),
                        new TableCell({ children: [new Paragraph(`${sgstVal.toLocaleString()}/-`)] }),
                        new TableCell({ children: [new Paragraph(`${taxAmountVal.toLocaleString()}/-`)] }),
                      ],
                    }),
                  ],
                }),
                new Paragraph({ text: '' }),
              ]
            : []),

          new Paragraph({ children: [new TextRun({ text: `${isPO ? 'Amount in Words:' : 'Total Amount (in words):'} ${priceToWords(totalAmountVal, settings.currency)}`, bold: true })] }),
          new Paragraph({ text: '' }),

          new Paragraph({ children: [new TextRun({ text: isPO ? 'Payment Bank Details' : "Company's Bank Details", bold: true })] }),
          ...(isPO && invoice.supplierBankName
            ? [
                new Paragraph({ text: `A/c Holder's Name : ${invoice.supplierAccountHolderName || clientName}` }),
                new Paragraph({ text: `Bank Name : ${invoice.supplierBankName}` }),
                new Paragraph({ text: `Account No : ${invoice.supplierAccountNumber}` }),
                new Paragraph({ text: `Branch & IFS Code : ${invoice.supplierIfscCode}` }),
              ]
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
