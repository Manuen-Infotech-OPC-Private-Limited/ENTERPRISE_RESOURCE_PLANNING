import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { priceToWords, buildInvoiceGstSummaryRows } from './calculations.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const escapeHtml = (value) => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const formatDateDMY = (value) => {
  if (!value) return 'N/A';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'N/A';
  return parsed.toLocaleDateString('en-GB');
};

const formatWholeMoney = (val) => `${Number(val || 0).toLocaleString('en-IN')}/-`;

const formatFixedMoney = (val) =>
  Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const resolveImageDataUri = (imgUrl) => {
  if (!imgUrl || typeof imgUrl !== 'string') return null;
  const trimmed = imgUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const cleanRel = trimmed.replace(/^[/\\]+/, '');
  const candidates = [
    path.resolve(process.cwd(), cleanRel),
    path.resolve(BACKEND_ROOT, cleanRel),
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME_BY_EXT[ext] || 'image/png';
      const base64 = fs.readFileSync(filePath).toString('base64');
      return `data:${mime};base64,${base64}`;
    }
  }
  return null;
};

const renderFallbackBrandSvg = (companyName = '') => {
  const safeName = escapeHtml(companyName || '');
  return `
    <div class="brand-fallback">
      <svg width="36" height="36" viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect width="36" height="36" rx="4" fill="#002e6e" />
        <circle cx="18" cy="11" r="4" fill="#2fa64f" />
        <polygon points="9,28 18,17 27,28" fill="#ffffff" />
        <rect x="16" y="21" width="4" height="8" fill="#2fa64f" />
      </svg>
      <div>
        <div class="brand-name">${safeName}</div>
        <div class="brand-bar-blue"></div>
        <div class="brand-bar-green"></div>
      </div>
    </div>
  `;
};

const renderCompanyHeader = (settings = {}, metaRows = []) => {
  const squareSrc = resolveImageDataUri(settings.logoSquareUrl);
  const nameSrc = resolveImageDataUri(settings.logoUrl);

  let brandingHtml = '';
  if (squareSrc && nameSrc) {
    brandingHtml = `
      <div class="brand-logos">
        <img src="${escapeHtml(squareSrc)}" alt="Company Logo" class="logo-square" />
        <img src="${escapeHtml(nameSrc)}" alt="Brand Logo" class="logo-wide" />
      </div>
    `;
  } else if (squareSrc) {
    brandingHtml = `
      <div class="brand-logos">
        <img src="${escapeHtml(squareSrc)}" alt="Company Logo" class="logo-square" />
        <div class="brand-name">${escapeHtml(settings.companyName || '')}</div>
      </div>
    `;
  } else if (nameSrc) {
    brandingHtml = `
      <div class="brand-logos">
        <img src="${escapeHtml(nameSrc)}" alt="Brand Logo" class="logo-wide" />
      </div>
    `;
  } else {
    brandingHtml = renderFallbackBrandSvg(settings.companyName || '');
  }

  const metaHtml = metaRows
    .filter((row) => row && row.label)
    .map(
      (row) => `
      <div class="meta-line">
        <span class="meta-label">${escapeHtml(row.label)}:</span>
        <span class="meta-value">${escapeHtml(row.value || 'N/A')}</span>
      </div>
    `
    )
    .join('');

  return `
    <div class="doc-header">
      <div class="doc-brand">${brandingHtml}</div>
      <div class="doc-meta">${metaHtml}</div>
    </div>
  `;
};

const SHARED_STYLES = `
  @page {
    size: A4;
    margin: 10mm;
  }
  * {
    box-sizing: border-box;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #0f172a;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 10.5px;
    line-height: 1.45;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet {
    width: 100%;
    max-width: 780px;
    margin: 0 auto;
    background: #FAF9F5;
    border: 1px solid #cbd5e1;
    padding: 28px 30px;
  }
  .doc-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding-bottom: 12px;
  }
  .brand-logos {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .logo-square {
    width: 72px;
    height: 72px;
    object-fit: contain;
  }
  .logo-wide {
    height: 72px;
    max-width: 240px;
    object-fit: contain;
  }
  .brand-fallback {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .brand-name {
    font-size: 16px;
    font-weight: 900;
    color: #002e6e;
    text-transform: uppercase;
    letter-spacing: -0.01em;
  }
  .brand-bar-blue {
    height: 2px;
    width: 120px;
    background: #002e6e;
    margin-top: 4px;
  }
  .brand-bar-green {
    height: 2px;
    width: 120px;
    background: #2fa64f;
    margin-top: 2px;
  }
  .doc-meta {
    text-align: right;
    font-size: 10px;
    font-weight: 700;
    color: #0f172a;
    line-height: 1.6;
  }
  .meta-label {
    font-weight: 700;
    margin-right: 4px;
  }
  .doc-title {
    text-align: center;
    font-size: 22px;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    margin: 10px 0 16px;
  }
  .doc-title--cyan { color: #00b4d8; }
  .doc-title--navy { color: #1a365d; border-bottom: 1.5px solid #0f172a; padding-bottom: 8px; }
  .doc-title--voucher { color: #002e6e; border-bottom: 1.5px solid #0f172a; padding-bottom: 8px; }

  .two-col {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px;
    margin-bottom: 16px;
  }
  .party-box {
    border: 1px solid #cccccc;
    background: #ffffff;
  }
  .party-box__hdr {
    background: #e8e5d3;
    border-bottom: 1px solid #cccccc;
    padding: 4px 10px;
    font-size: 9px;
    font-weight: 800;
    text-transform: uppercase;
    color: #000000;
    letter-spacing: 0.03em;
  }
  .party-box__body {
    padding: 9px 10px;
    font-size: 10px;
    color: #333333;
    line-height: 1.5;
  }
  .party-box__name {
    font-weight: 800;
    color: #000000;
    text-transform: uppercase;
    margin-bottom: 3px;
    font-size: 10.5px;
  }
  .info-strip {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px;
    margin-bottom: 16px;
    font-size: 10px;
  }
  .info-card {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    padding: 10px 12px;
  }
  .info-heading {
    font-size: 10px;
    font-weight: 800;
    text-transform: uppercase;
    color: #0f172a;
    margin: 0 0 4px;
  }

  table.grid {
    width: 100%;
    border-collapse: collapse;
    background: #ffffff;
    border: 1px solid #000000;
    margin-bottom: 14px;
    font-size: 9.5px;
    color: #000000;
  }
  table.grid th,
  table.grid td {
    border: 1px solid #000000;
    padding: 6px 7px;
    vertical-align: top;
  }
  table.grid thead th {
    background: #e8e5d3;
    font-weight: 800;
    font-size: 8.5px;
    text-transform: uppercase;
    letter-spacing: 0.02em;
  }
  table.grid tr {
    page-break-inside: avoid;
  }
  table.grid tr.summary-shaded td {
    background: #e8e5d3;
    font-weight: 800;
  }
  .text-left { text-align: left; }
  .text-center { text-align: center; }
  .text-right { text-align: right; }
  .font-bold { font-weight: 700; }
  .text-green { color: #16a34a; font-weight: 700; }
  .text-amber { color: #d97706; font-weight: 700; }
  .text-red { color: #dc2626; font-weight: 700; }
  .sub-meta {
    display: block;
    font-size: 8px;
    color: #475569;
    margin-top: 2px;
  }

  .section-label {
    font-size: 9.5px;
    font-weight: 800;
    color: #000000;
    margin: 8px 0 4px;
  }

  .footer-split {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
    padding-top: 12px;
    border-top: 1px solid #cbd5e1;
    margin-top: 8px;
    font-size: 9.5px;
    page-break-inside: avoid;
  }
  .footer-split--right-border {
    border-left: 1px solid #cbd5e1;
    padding-left: 16px;
  }
  .bank-block h5 {
    margin: 0 0 4px;
    font-size: 9.5px;
    font-weight: 800;
    text-transform: uppercase;
    color: #000000;
  }
  .bank-block p {
    margin: 2px 0;
    color: #1e293b;
  }
  .muted-lbl {
    color: #64748b;
    font-weight: 600;
  }
  .words-block {
    margin-top: 8px;
    font-size: 9.5px;
    page-break-inside: avoid;
  }
  .note-box {
    border: 1px solid #000000;
    background: #ffffff;
    margin-top: 14px;
    page-break-inside: avoid;
  }
  .note-box__hdr {
    background: #e8e5d3;
    border-bottom: 1px solid #000000;
    text-align: center;
    padding: 4px 8px;
    font-size: 9px;
    font-weight: 800;
  }
  .note-box__body {
    padding: 8px 14px;
    text-align: center;
    font-size: 9px;
    font-style: italic;
    color: #333333;
    white-space: pre-line;
  }
  .signatures {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    margin-top: 48px;
    padding: 0 8px;
    page-break-inside: avoid;
  }
  .sig-col {
    width: 170px;
    text-align: center;
    font-size: 9px;
    font-weight: 700;
    color: #475569;
  }
  .sig-line {
    border-top: 1px solid #64748b;
    margin-bottom: 5px;
  }
  .status-cards {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
    margin-top: 10px;
    page-break-inside: avoid;
  }
  .status-card {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    padding: 9px 12px;
    font-size: 9.5px;
    line-height: 1.6;
  }
  .preline {
    white-space: pre-line;
  }
`;

const wrapDocumentHtml = ({ title, bodyHtml }) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>${SHARED_STYLES}</style>
</head>
<body>
  <div class="sheet">
    ${bodyHtml}
  </div>
</body>
</html>`;

/**
 * 1. Sales Tax Invoice HTML (Single Source of Truth for Preview & PDF)
 */
export function buildTaxInvoiceHtml(invoice, settings) {
  const formattedDate = formatDateDMY(invoice.invoiceDate || invoice.date || invoice.createdAt);
  const totalAmountVal = Number(invoice.totalAmount) || 0;
  const taxAmountVal =
    invoice.taxAmount !== undefined && invoice.taxAmount !== null
      ? Number(invoice.taxAmount)
      : (totalAmountVal * 18) / 118;
  const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
  const cgstVal = round2(taxAmountVal / 2);
  const sgstVal = round2(taxAmountVal - cgstVal);
  const baseAmountVal = totalAmountVal - taxAmountVal;
  const amountPaidVal = Number(invoice.amountPaid) || 0;
  const amountDueVal =
    invoice.amountDue !== undefined && invoice.amountDue !== null
      ? Number(invoice.amountDue)
      : totalAmountVal - amountPaidVal;

  const items = invoice.items || [];
  const totalQuantity = items.reduce((sum, item) => sum + Number(item.quantity ?? item.qty ?? 1), 0);
  const unitSet = new Set(items.map((item) => (typeof item.unit === 'string' ? item.unit.trim() : '')).filter(Boolean));
  const commonUnit = unitSet.size === 1 && items.every((item) => (item.unit || '').trim() === [...unitSet][0])
    ? [...unitSet][0]
    : '';
  const formatQtyWithUnit = (qty, unit) => {
    const cleanUnit = typeof unit === 'string' ? unit.trim() : '';
    return cleanUnit ? `${qty} ${cleanUnit}` : String(qty);
  };

  const explicitRates = items
    .map((item) => (item.taxRate !== undefined && item.taxRate !== null && item.taxRate !== '' ? Number(item.taxRate) : null))
    .filter((r) => r !== null && Number.isFinite(r));
  const uniqueRates = [...new Set(explicitRates)];

  let halfGstLabel;
  if (taxAmountVal <= 0) {
    halfGstLabel = '0%';
  } else if (uniqueRates.length === 1) {
    halfGstLabel = `${Number((uniqueRates[0] / 2).toFixed(2))}%`;
  } else if (uniqueRates.length > 1) {
    halfGstLabel = 'Mixed';
  } else if (baseAmountVal > 0) {
    const eff = Math.round(((taxAmountVal / baseAmountVal) * 100) * 100) / 100;
    halfGstLabel = `${Number((eff / 2).toFixed(2))}%`;
  } else {
    halfGstLabel = '0%';
  }

  const discountAmountVal = Number(invoice.discountAmount || 0);
  const itemsNetSum = items.reduce((sum, item) => {
    const qty = Number(item.quantity ?? item.qty ?? 1);
    const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
    const itemDisc = Number(item.discount || 0);
    return sum + (item.subtotal !== undefined ? Number(item.subtotal) : qty * unitPrice - itemDisc);
  }, 0);
  const discountDeductedFromBase =
    discountAmountVal > 0 && Math.abs((itemsNetSum - discountAmountVal) - baseAmountVal) < 0.05;

  const gstSummaryRows = buildInvoiceGstSummaryRows({
    items,
    defaultHsnCode: settings.defaultHsnCode,
    discountAmount: discountAmountVal,
    baseAmount: baseAmountVal,
    taxAmount: taxAmountVal,
  });

  const itemRowsHtml = items
    .map((item, idx) => {
      const qty = Number(item.quantity ?? item.qty ?? 1);
      const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
      const itemDisc = Number(item.discount || 0);
      const itemBase = item.subtotal !== undefined ? Number(item.subtotal) : qty * unitPrice - itemDisc;
      const desc = item.description || item.name || 'Item';
      return `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td class="text-left">${escapeHtml(desc)}</td>
          <td class="text-center">${escapeHtml(item.hsnCode || settings.defaultHsnCode || 'N/A')}</td>
          <td class="text-center">${escapeHtml(formatQtyWithUnit(qty, item.unit))}</td>
          <td class="text-right font-bold">${escapeHtml(formatWholeMoney(itemBase))}</td>
        </tr>
      `;
    })
    .join('');

  const discountRowHtml =
    discountDeductedFromBase
      ? `
      <tr>
        <td></td>
        <td class="text-left font-bold">Invoice Discount</td>
        <td></td>
        <td></td>
        <td class="text-right font-bold">-${escapeHtml(formatWholeMoney(discountAmountVal))}</td>
      </tr>
    `
      : '';

  const paymentRowsHtml =
    amountPaidVal > 0
      ? `
      <tr>
        <td class="text-left text-green" colspan="4">Amount Paid:</td>
        <td class="text-right text-green">-${escapeHtml(formatWholeMoney(amountPaidVal))}</td>
      </tr>
      <tr class="summary-shaded">
        <td class="text-left text-red" colspan="4">Amount Due:</td>
        <td class="text-right text-red">${escapeHtml(formatWholeMoney(amountDueVal))}</td>
      </tr>
    `
      : '';

  const bodyHtml = `
    ${renderCompanyHeader(settings, [
    { label: 'Date', value: formattedDate },
    { label: 'Invoice No', value: invoice.invoiceNumber || 'N/A' },
  ])}

    <div class="doc-title doc-title--cyan">${escapeHtml(invoice.titleText || 'INVOICE')}</div>

    <div class="two-col">
      <div class="party-box">
        <div class="party-box__hdr">FROM</div>
        <div class="party-box__body">
          <div class="party-box__name">${escapeHtml(settings.companyName || '')}</div>
          <div class="preline">${escapeHtml(settings.address || 'N/A')}</div>
          <div>Mobile No : ${escapeHtml(settings.mobile || settings.phone || 'N/A')}</div>
          <div>GST No : ${escapeHtml(settings.gstNumber || 'N/A')}</div>
        </div>
      </div>

      <div class="party-box">
        <div class="party-box__hdr">BILL TO</div>
        <div class="party-box__body">
          <div class="party-box__name">${escapeHtml(invoice.customerName || invoice.client || 'N/A')}</div>
          <div class="preline">${escapeHtml(invoice.customerAddress || 'N/A')}</div>
          <div>GST NO : ${escapeHtml(invoice.customerGst || 'N/A')}</div>
          <div>Phone No : ${escapeHtml(invoice.customerPhone || 'N/A')}</div>
          ${invoice.customerEmail ? `<div>Email : ${escapeHtml(invoice.customerEmail)}</div>` : ''}
        </div>
      </div>
    </div>

    <table class="grid">
      <thead>
        <tr>
          <th class="text-center" style="width:42px;">S NO</th>
          <th class="text-left">Description of Services</th>
          <th class="text-center" style="width:90px;">HSN Code</th>
          <th class="text-center" style="width:85px;">Quantity</th>
          <th class="text-right" style="width:105px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}
        ${discountRowHtml}
        <tr>
          <td></td>
          <td class="text-left font-bold">CGST (${escapeHtml(halfGstLabel)})</td>
          <td></td>
          <td></td>
          <td class="text-right font-bold">${escapeHtml(formatWholeMoney(cgstVal))}</td>
        </tr>
        <tr>
          <td></td>
          <td class="text-left font-bold">SGST (${escapeHtml(halfGstLabel)})</td>
          <td></td>
          <td></td>
          <td class="text-right font-bold">${escapeHtml(formatWholeMoney(sgstVal))}</td>
        </tr>
        <tr class="summary-shaded">
          <td class="text-left" colspan="3">Total:</td>
          <td class="text-center">${escapeHtml(formatQtyWithUnit(totalQuantity, commonUnit))}</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(totalAmountVal))}</td>
        </tr>
        ${paymentRowsHtml}
      </tbody>
    </table>

    <div class="section-label">GST Tax Summary</div>
    <table class="grid">
      <thead>
        <tr>
          <th class="text-center" style="width:95px;">HSN / SAC</th>
          <th class="text-center" style="width:62px;">GST %</th>
          <th class="text-right">Taxable Value</th>
          <th class="text-right">CGST</th>
          <th class="text-right">SGST</th>
          <th class="text-right">Total Tax Amount</th>
        </tr>
      </thead>
      <tbody>
        ${gstSummaryRows
          .map(
            (row) => `
        <tr>
          <td class="text-center">${escapeHtml(row.hsnCode)}</td>
          <td class="text-center">${escapeHtml(`${row.taxRate}%`)}</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(row.taxableAmount))}</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(row.cgst))} (${escapeHtml(`${row.halfRate}%`)})</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(row.sgst))} (${escapeHtml(`${row.halfRate}%`)})</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(row.totalTax))}</td>
        </tr>`
          )
          .join('')}
        <tr class="summary-shaded">
          <td class="text-center" colspan="2">Total</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(baseAmountVal))}</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(cgstVal))}</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(sgstVal))}</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(taxAmountVal))}</td>
        </tr>
      </tbody>
    </table>

    <div class="footer-split">
      <div class="bank-block">
        <h5>Company's Bank Details</h5>
        <p><span class="muted-lbl">A/c Holder's Name :</span> <strong>${escapeHtml(settings.accountHolderName || 'N/A')}</strong></p>
        <p><span class="muted-lbl">Bank Name :</span> <strong>${escapeHtml(settings.bankName || 'N/A')}</strong></p>
        <p><span class="muted-lbl">Account No :</span> <strong>${escapeHtml(settings.accountNumber || 'N/A')}</strong></p>
        <p><span class="muted-lbl">Branch &amp; IFS Code :</span> <strong>${escapeHtml(settings.ifscCode || 'N/A')}</strong></p>
      </div>
      <div class="footer-split--right-border">
        <div class="muted-lbl">Total Amount (in words):</div>
        <div class="font-bold" style="margin-top:4px;">${escapeHtml(priceToWords(totalAmountVal, settings.currency))}</div>
      </div>
    </div>

    ${settings.noteText
      ? `
      <div class="note-box">
        <div class="note-box__hdr">Note</div>
        <div class="note-box__body">${escapeHtml(settings.noteText)}</div>
      </div>
    `
      : ''
    }
  `;

  return wrapDocumentHtml({
    title: `Invoice ${invoice.invoiceNumber || ''}`.trim(),
    bodyHtml,
  });
}

/**
 * 2. Purchase Order / Purchase Voucher HTML (Single Source of Truth for Preview & PDF)
 */
export function buildPurchaseOrderHtml(poData, settings) {
  const formattedDate = formatDateDMY(poData.createdAt || poData.date);
  const vendor = poData.vendor && typeof poData.vendor === 'object' ? poData.vendor : {};

  const totalAmountVal = Number(poData.totalAmount) || 0;
  const taxAmountVal =
    poData.taxAmount !== undefined && poData.taxAmount !== null
      ? Number(poData.taxAmount)
      : 0;
  const subTotalVal = totalAmountVal - taxAmountVal;

  const vendorName = vendor.name || poData.customerName || 'Vendor';
  const vendorAddress = vendor.address || poData.customerAddress || 'N/A';
  const vendorShipping = vendor.shippingAddressText || poData.customerShippingAddress || '';
  const vendorPhone = vendor.phone || poData.customerPhone || 'N/A';
  const vendorEmail = vendor.email || poData.customerEmail || '';
  const vendorContact = vendor.contactPerson || poData.customerContact || '';
  const vendorGst = vendor.gstNumber || poData.customerGst || 'N/A';
  const vendorPan = vendor.panNumber || poData.customerPan || '';
  const paymentTerms = vendor.paymentTerms || poData.paymentTerms || '';

  const supplierBankName = vendor.bankName || poData.supplierBankName || '';
  const supplierHolder = vendor.accountHolderName || poData.supplierAccountHolderName || vendorName;
  const supplierAccount = vendor.accountNumber || poData.supplierAccountNumber || '';
  const supplierIfsc = vendor.ifscCode || poData.supplierIfscCode || '';
  const hasSupplierBank = Boolean(supplierBankName || supplierAccount);

  const linkedEntry = poData.linkedEntry || null;

  const itemsHtml = (poData.items || [])
    .map((item, idx) => {
      const qty = Number(item.quantity ?? item.qty ?? 1);
      const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
      const taxRate = item.taxRate !== undefined && item.taxRate !== null ? Number(item.taxRate) : 18;
      const rowTotal = item.total !== undefined ? Number(item.total) : qty * unitPrice;
      return `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td class="text-left font-bold">${escapeHtml(item.name || item.description || 'Item')}</td>
          <td class="text-center">${escapeHtml(qty)}</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(unitPrice))}</td>
          <td class="text-center">${escapeHtml(`${taxRate}%`)}</td>
          <td class="text-right font-bold">${escapeHtml(formatWholeMoney(rowTotal))}</td>
        </tr>
      `;
    })
    .join('');

  const linkedPaymentHtml = linkedEntry
    ? `
      <tr>
        <td colspan="5" class="text-right text-green">Amount Paid (${escapeHtml(linkedEntry.paymentMode || 'Cash')}):</td>
        <td class="text-right text-green">-${escapeHtml(formatWholeMoney(linkedEntry.amountPaid || 0))}</td>
      </tr>
      <tr class="summary-shaded">
        <td colspan="5" class="text-right text-red">Outstanding Due:</td>
        <td class="text-right text-red">${escapeHtml(formatWholeMoney(linkedEntry.amountDue || 0))}</td>
      </tr>
    `
    : '';

  const bodyHtml = `
    ${renderCompanyHeader(settings, [
    { label: 'Date', value: formattedDate },
    { label: 'PO No', value: poData.poNumber || poData.invoiceNumber || 'N/A' },
  ])}

    <div class="doc-title doc-title--voucher">${escapeHtml(poData.titleText || 'PURCHASE ORDER')}</div>

    <div class="two-col">
      <div class="party-box">
        <div class="party-box__hdr">VENDOR / SUPPLIER</div>
        <div class="party-box__body">
          <div class="party-box__name">${escapeHtml(vendorName)}</div>
          ${vendorContact ? `<div>Contact : ${escapeHtml(vendorContact)}</div>` : ''}
          ${vendorEmail ? `<div>Email : ${escapeHtml(vendorEmail)}</div>` : ''}
          <div>Phone No : ${escapeHtml(vendorPhone)}</div>
          <div>GSTIN : ${escapeHtml(vendorGst)}</div>
          ${vendorPan ? `<div>PAN : ${escapeHtml(vendorPan)}</div>` : ''}
          <div class="preline">${escapeHtml(vendorAddress)}</div>
          ${vendorShipping ? `<div class="preline" style="margin-top:4px;"><span class="muted-lbl">Ship To :</span> ${escapeHtml(vendorShipping)}</div>` : ''}
          ${poData.linkedInvoiceNumber ? `<div>Invoice No : <strong>${escapeHtml(poData.linkedInvoiceNumber)}</strong></div>` : ''}
        </div>
      </div>

      <div class="party-box">
        <div class="party-box__hdr">DELIVER TO (CORPORATE BILLING)</div>
        <div class="party-box__body">
          <div class="party-box__name">${escapeHtml(settings.companyName || '')}</div>
          <div class="preline">${escapeHtml(settings.address || 'N/A')}</div>
          <div>Mobile No : ${escapeHtml(settings.mobile || settings.phone || 'N/A')}</div>
          <div>GST No : ${escapeHtml(settings.gstNumber || 'N/A')}</div>
          ${paymentTerms ? `<div>Payment Terms : <strong>${escapeHtml(paymentTerms)}</strong></div>` : ''}
        </div>
      </div>
    </div>

    <table class="grid">
      <thead>
        <tr>
          <th class="text-center" style="width:42px;">S.NO</th>
          <th class="text-left">Description Specs</th>
          <th class="text-center" style="width:58px;">Qty</th>
          <th class="text-right" style="width:90px;">Unit Price</th>
          <th class="text-center" style="width:65px;">GST Rate</th>
          <th class="text-right" style="width:105px;">Taxable Amt</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
        <tr>
          <td colspan="5" class="text-right font-bold">Subtotal (Pre-Tax):</td>
          <td class="text-right font-bold">${escapeHtml(formatWholeMoney(subTotalVal))}</td>
        </tr>
        <tr>
          <td colspan="5" class="text-right font-bold">Tax (GST Amt):</td>
          <td class="text-right font-bold">${escapeHtml(formatWholeMoney(taxAmountVal))}</td>
        </tr>
        <tr class="summary-shaded">
          <td colspan="5" class="text-right">Grand Total (Incl. Tax):</td>
          <td class="text-right">${escapeHtml(formatWholeMoney(totalAmountVal))}</td>
        </tr>
        ${linkedPaymentHtml}
      </tbody>
    </table>

    <div class="footer-split">
      <div class="bank-block">
        <h5>Supplier Bank Details</h5>
        ${hasSupplierBank
      ? `
          <p><span class="muted-lbl">A/c Holder's Name :</span> <strong>${escapeHtml(supplierHolder || 'N/A')}</strong></p>
          <p><span class="muted-lbl">Bank Name :</span> <strong>${escapeHtml(supplierBankName || 'N/A')}</strong></p>
          <p><span class="muted-lbl">Account No :</span> <strong>${escapeHtml(supplierAccount || 'N/A')}</strong></p>
          <p><span class="muted-lbl">Branch &amp; IFS Code :</span> <strong>${escapeHtml(supplierIfsc || 'N/A')}</strong></p>
        `
      : `<p class="muted-lbl">Not provided</p>`
    }
      </div>

      <div class="footer-split--right-border">
        <div class="muted-lbl">Amount in Words:</div>
        <div class="font-bold" style="margin-top:4px;">${escapeHtml(priceToWords(totalAmountVal, settings.currency))}</div>
        <div style="margin-top:24px;">
          <div class="muted-lbl" style="text-transform:uppercase; font-size:8.5px;">Corporate Authorizations</div>
          <div style="margin-top:26px; border-top:1px dashed #94a3b8; width:170px; padding-top:4px; font-weight:700;">
            ${escapeHtml(settings.companyName || 'Authorized Signatory')}
          </div>
        </div>
      </div>
    </div>
  `;

  return wrapDocumentHtml({
    title: `Purchase Order ${poData.poNumber || poData.invoiceNumber || ''}`.trim(),
    bodyHtml,
  });
}

/**
 * 3. Goods Received Note (GRN) / Purchase Voucher HTML
 */
export function buildPurchaseVoucherHtml(purchaseEntry, settings) {
  const formattedVoucherDate = formatDateDMY(purchaseEntry.purchaseDate || purchaseEntry.createdAt);
  const formattedDueDate = purchaseEntry.dueDate ? formatDateDMY(purchaseEntry.dueDate) : 'Immediate / N/A';
  const vendor = purchaseEntry.vendor && typeof purchaseEntry.vendor === 'object' ? purchaseEntry.vendor : {};

  let computedTaxTotal = 0;
  let computedTaxableTotal = 0;

  const itemRowsHtml = (purchaseEntry.items || [])
    .map((item, idx) => {
      const qty = Number(item.quantity) || 1;
      const unit = item.unit || 'Pcs';
      const basePrice = Number(item.price) || 0;
      const discAmt = Number(item.discountAmount) || 0;
      const taxRate = Number(item.taxRate) || 0;
      const taxableLineAmount = Math.max(0, qty * basePrice - discAmt);
      const taxableUnitRate = qty > 0 ? taxableLineAmount / qty : basePrice;
      const rateInclTax = taxableUnitRate * (1 + taxRate / 100);
      const itemTax =
        item.taxAmount !== undefined ? Number(item.taxAmount) : taxableLineAmount * (taxRate / 100);

      computedTaxableTotal += taxableLineAmount;
      computedTaxTotal += itemTax;

      const subParts = [
        item.description || null,
        discAmt > 0 ? `Disc: -${formatFixedMoney(discAmt)}` : null,
        taxRate > 0 ? `GST ${taxRate}%` : null,
      ].filter(Boolean);

      return `
        <tr>
          <td class="text-center">${idx + 1}</td>
          <td class="text-left">
            <span class="font-bold">${escapeHtml(item.name || 'Item')}</span>
            ${subParts.length > 0 ? `<span class="sub-meta">${escapeHtml(subParts.join(' • '))}</span>` : ''}
          </td>
          <td class="text-center">${escapeHtml(item.code || '—')}</td>
          <td class="text-center font-bold">${escapeHtml(`${qty} ${unit}`)}</td>
          <td class="text-right">${escapeHtml(formatFixedMoney(rateInclTax))}</td>
          <td class="text-right">${escapeHtml(formatFixedMoney(taxableUnitRate))}</td>
          <td class="text-center">${escapeHtml(unit)}</td>
          <td class="text-right font-bold">${escapeHtml(formatFixedMoney(taxableLineAmount))}</td>
        </tr>
      `;
    })
    .join('');

  const displayTaxTotal = Number(purchaseEntry.taxTotal ?? computedTaxTotal) || 0;
  const displayCharges = Number(purchaseEntry.additionalChargesTotal) || 0;
  const displayGrandTotal = Number(purchaseEntry.grandTotal || purchaseEntry.totalAmount || 0);
  const statusClass =
    purchaseEntry.paymentStatus === 'Paid'
      ? 'text-green'
      : purchaseEntry.paymentStatus === 'Partial'
        ? 'text-amber'
        : 'text-red';

  const bodyHtml = `
    ${renderCompanyHeader(settings, [
    { label: 'Received Date', value: formattedVoucherDate },
    { label: 'Supplier Ref', value: purchaseEntry.invoiceNumber || 'N/A' },
  ])}

    <div class="doc-title doc-title--navy">GOODS RECEIVED NOTE</div>

    <div class="info-strip">
      <div>
        <div class="info-heading">VENDOR DETAILS:</div>
        <div class="font-bold">${escapeHtml((purchaseEntry.supplierName || vendor.name || 'N/A').toUpperCase())}</div>
        ${purchaseEntry.supplierGSTIN || vendor.gstNumber ? `<div>GSTIN: ${escapeHtml(purchaseEntry.supplierGSTIN || vendor.gstNumber)}</div>` : ''}
        <div>Email: ${escapeHtml(purchaseEntry.supplierEmail || vendor.email || 'N/A')}</div>
        ${purchaseEntry.supplierAddress || vendor.address ? `<div class="preline">${escapeHtml(purchaseEntry.supplierAddress || vendor.address)}</div>` : ''}
      </div>

      <div>
        <div class="info-heading">DELIVERED TO (RECEIVER):</div>
        <div class="font-bold">${escapeHtml((settings.companyName || '').toUpperCase())}</div>
        <div>GSTIN: ${escapeHtml(settings.gstNumber || 'N/A')}</div>
        <div>PO Reference: ${escapeHtml(purchaseEntry.poRef?.poNumber || 'Direct Purchase / No PO')}</div>
      </div>
    </div>

    <table class="grid">
      <thead>
        <tr>
          <th class="text-center" style="width:30px;">Sl<br/>No.</th>
          <th class="text-left">Description of Goods</th>
          <th class="text-center" style="width:66px;">HSN/SAC</th>
          <th class="text-center" style="width:58px;">Quantity</th>
          <th class="text-right" style="width:76px;">Rate<br/>(Incl. of Tax)</th>
          <th class="text-right" style="width:66px;">Rate</th>
          <th class="text-center" style="width:36px;">per</th>
          <th class="text-right" style="width:76px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}
        <tr>
          <td colspan="7" class="text-right">Taxable Amount (Subtotal):</td>
          <td class="text-right font-bold">${escapeHtml(formatFixedMoney(computedTaxableTotal))}</td>
        </tr>
        ${displayTaxTotal > 0
      ? `
          <tr>
            <td colspan="7" class="text-right">Total GST / Tax:</td>
            <td class="text-right font-bold">${escapeHtml(formatFixedMoney(displayTaxTotal))}</td>
          </tr>
        `
      : ''
    }
        ${displayCharges > 0
      ? `
          <tr>
            <td colspan="7" class="text-right">Additional Charges:</td>
            <td class="text-right font-bold">${escapeHtml(formatFixedMoney(displayCharges))}</td>
          </tr>
        `
      : ''
    }
        <tr class="summary-shaded">
          <td colspan="7" class="text-right">TOTAL INVOICE VALUE:</td>
          <td class="text-right">${escapeHtml(formatFixedMoney(displayGrandTotal))}</td>
        </tr>
      </tbody>
    </table>

    <div class="status-cards">
      <div class="status-card">
        <div><strong>PAYMENT STATUS:</strong> <span class="${statusClass}">${escapeHtml(purchaseEntry.paymentStatus || 'Unpaid')}</span></div>
        <div><span class="muted-lbl">Due Date:</span> <strong>${escapeHtml(formattedDueDate)}</strong></div>
      </div>
      <div class="status-card">
        <div><strong>BALANCES OUTSTANDING BREAKDOWN:</strong></div>
        <div><span class="muted-lbl">Amount Paid:</span> <strong>${escapeHtml(formatWholeMoney(purchaseEntry.amountPaid || 0))}</strong></div>
        <div><span class="muted-lbl">Amount Due :</span> <span class="text-red">${escapeHtml(formatWholeMoney(purchaseEntry.amountDue || 0))}</span></div>
      </div>
    </div>

    <div class="words-block">
      <div class="muted-lbl">Grand Total (in words):</div>
      <div class="font-bold" style="margin-top:2px;">${escapeHtml(priceToWords(displayGrandTotal, settings.currency))}</div>
    </div>

    <div class="signatures">
      <div class="sig-col">
        <div class="sig-line"></div>
        Prepared / Received By
      </div>
      <div class="sig-col">
        <div class="sig-line"></div>
        Authorized Signatory
      </div>
    </div>
  `;

  return wrapDocumentHtml({
    title: `Purchase Voucher ${purchaseEntry.purchaseVoucherNumber || ''}`.trim(),
    bodyHtml,
  });
}

/**
 * 4. Expense Debit Payment Voucher HTML
 */
export function buildExpenseVoucherHtml(expense, settings) {
  const formattedDate = formatDateDMY(expense.date || expense.createdAt);
  const voucherNo = expense.voucherNo || `EXP-${String(expense._id || '').slice(-6).toUpperCase()}`;
  const categoryName = expense.category?.name || 'Uncategorized';
  const statusClass = expense.paymentStatus === 'Paid' ? 'text-green' : 'text-amber';
  const amountVal = Number(expense.amount) || 0;

  const bodyHtml = `
    ${renderCompanyHeader(settings, [
    { label: 'Date', value: formattedDate },
    { label: 'Voucher No', value: voucherNo },
  ])}

    <div class="doc-title doc-title--voucher">DEBIT PAYMENT VOUCHER</div>

    <div class="info-card" style="margin-bottom:16px;">
      <div class="info-strip" style="margin-bottom:0;">
        <div>
          <div><span class="muted-lbl">Paid Out To:</span> <strong>${escapeHtml(expense.paidTo || 'N/A')}</strong></div>
          <div><span class="muted-lbl">Expense Category:</span> ${escapeHtml(categoryName)}</div>
          <div><span class="muted-lbl">Expense Title:</span> ${escapeHtml(expense.title || 'N/A')}</div>
        </div>
        <div>
          <div><span class="muted-lbl">Payment Method:</span> ${escapeHtml(expense.paymentMethod || 'N/A')}</div>
          <div><span class="muted-lbl">Payment Status:</span> <span class="${statusClass}">${escapeHtml(expense.paymentStatus || 'Pending')}</span></div>
          <div><span class="muted-lbl">Custom Notes:</span> <em>${escapeHtml(expense.notes || 'No comments logged.')}</em></div>
        </div>
      </div>
    </div>

    <table class="grid">
      <thead>
        <tr>
          <th class="text-center" style="width:45px;">S.No</th>
          <th class="text-left">Particulars Description</th>
          <th class="text-right" style="width:130px;">Debit Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="text-center">1</td>
          <td class="text-left">${escapeHtml(expense.title || 'Expense')} [${escapeHtml(categoryName)}]</td>
          <td class="text-right font-bold">${escapeHtml(formatFixedMoney(amountVal))}</td>
        </tr>
        <tr class="summary-shaded">
          <td></td>
          <td class="text-right">Grand Total Payout:</td>
          <td class="text-right">${escapeHtml(formatFixedMoney(amountVal))}</td>
        </tr>
      </tbody>
    </table>

    <div class="words-block">
      <div class="muted-lbl">Total Amount (in words):</div>
      <div class="font-bold" style="margin-top:2px;">${escapeHtml(priceToWords(amountVal, settings.currency))}</div>
    </div>

    <div class="signatures">
      <div class="sig-col">
        <div class="sig-line"></div>
        Prepared By
      </div>
      <div class="sig-col">
        <div class="sig-line"></div>
        Authorized Signatory
      </div>
    </div>
  `;

  return wrapDocumentHtml({
    title: `Expense Voucher ${voucherNo}`,
    bodyHtml,
  });
}
