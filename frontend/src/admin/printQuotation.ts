import { assetUrl } from '../api/client';
import type { QuotationDetail } from '../api/types';
import { formatMoney } from '../pos/format';
import { currencySymbol, formatDate, formatDateTime, taxLineLabel } from '../regional';
import { formatQty, num } from './purchaseOrderUtils';
import { QUOTE_STATUS_META } from './quotationUtils';
import { escapeHtml, printHtml } from './printDocument';
import { poBarcodeSvg } from './barcodeSvg';

const esc = escapeHtml;

const line = (value: string | null | undefined) => (value ? `<div>${esc(value)}</div>` : '');

/**
 * The quotation as a standalone A4 document, printed from a hidden iframe
 * like the purchase order (see printPurchaseOrder for why). "Save as PDF"
 * in the browser's print dialog is how it gets emailed to a customer.
 */
export function buildQuotationHtml(quote: QuotationDetail, currency: string | null | undefined, taxSystem?: string | null): string {
  const symbol = currencySymbol(currency);
  const money = (v: string | number) => `${esc(symbol)}${formatMoney(num(v))}`;
  const company = quote.company;
  const store = quote.store;
  const status = quote.is_expired ? 'Expired' : QUOTE_STATUS_META[quote.status].label;
  const watermark = quote.status === 'draft' ? 'DRAFT' : quote.status === 'cancelled' ? 'CANCELLED' : quote.is_expired ? 'EXPIRED' : '';
  const logo = company?.logo_path ? `<img class="logo" src="${esc(assetUrl(company.logo_path))}" alt="">` : '';
  const tax = taxLineLabel(taxSystem);
  // Scanned at the POS to ring the quote up (ProductSearch's QT- handling).
  // Only an open quote gets one — a converted or cancelled quote can't be
  // loaded, so a barcode on it would only invite a failed scan.
  const scannable = quote.status === 'draft' || quote.status === 'sent';
  let barcode = '';
  if (scannable) {
    try {
      barcode = `<div class="barcode">${poBarcodeSvg(quote.quote_number)}</div>`;
    } catch {
      barcode = '';
    }
  }

  const hasDiscount = quote.items.some((item) => num(item.discount) > 0);
  const rows = quote.items
    .map(
      (item, i) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td class="mono">${esc(item.product_sku ?? '')}</td>
        <td>${esc(item.product_name ?? `Product #${item.product_id}`)}</td>
        <td class="r">${esc(formatQty(item.quantity))}</td>
        <td class="c">${esc(item.unit_abbreviation ?? '')}</td>
        <td class="r">${money(item.unit_price)}</td>
        ${hasDiscount ? `<td class="r">${num(item.discount) > 0 ? money(item.discount) : '—'}</td>` : ''}
        <td class="r">${money(item.line_total)}</td>
      </tr>`
    )
    .join('');

  const totalQty = quote.items.reduce((sum, item) => sum + num(item.quantity), 0);
  const grossBeforeDiscount = num(quote.total) + num(quote.discount_total);
  const taxTotal = num(quote.tax_total);

  const customerLines = [
    line(quote.customer_address),
    line([quote.customer_phone, quote.customer_email].filter(Boolean).join(' · ')),
  ].join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(quote.quote_number)}${quote.customer_name ? ` - ${esc(quote.customer_name)}` : ''}</title>
<style>
  @page { size: A4; margin: 14mm 14mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1c2430; font-size: 11.5px; line-height: 1.45; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; padding-bottom: 14px; border-bottom: 2px solid #1c2430; }
  .brand { display: flex; gap: 12px; align-items: flex-start; }
  .logo { max-height: 56px; max-width: 140px; object-fit: contain; }
  .brand h1 { margin: 0 0 2px; font-size: 18px; }
  .brand .legal { font-weight: 600; color: #4a5566; }
  .muted { color: #5b6677; }
  .doc { text-align: right; }
  .doc .title { font-size: 22px; font-weight: 800; letter-spacing: .04em; margin: 0; }
  .doc .number { font-family: Consolas, "Courier New", monospace; font-size: 15px; font-weight: 700; margin-top: 4px; }
  .doc .barcode { margin-top: 8px; line-height: 0; }
  .doc .barcode svg { display: inline-block; max-width: 220px; height: auto; }
  .badge { display: inline-block; margin-top: 6px; padding: 2px 10px; border-radius: 999px; border: 1px solid #1c2430; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0; margin: 14px 0; border: 1px solid #d5dbe3; border-radius: 6px; overflow: hidden; }
  .meta div { padding: 7px 10px; border-right: 1px solid #d5dbe3; }
  .meta div:last-child { border-right: 0; }
  .meta b { display: block; font-size: 9.5px; text-transform: uppercase; letter-spacing: .06em; color: #5b6677; font-weight: 700; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 16px; }
  .box { border: 1px solid #d5dbe3; border-radius: 6px; padding: 10px 12px; }
  .box h3 { margin: 0 0 6px; font-size: 9.5px; text-transform: uppercase; letter-spacing: .08em; color: #5b6677; }
  .box .name { font-size: 13px; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; }
  thead th { background: #eef1f5; font-size: 9.5px; text-transform: uppercase; letter-spacing: .05em; color: #3d4757; text-align: left; padding: 7px 8px; border-bottom: 1px solid #c6ced9; }
  tbody td { padding: 7px 8px; border-bottom: 1px solid #e3e7ed; vertical-align: top; }
  tfoot td { padding: 8px; font-weight: 700; background: #eef1f5; border-top: 1px solid #c6ced9; }
  tr { page-break-inside: avoid; }
  .r { text-align: right; white-space: nowrap; }
  .c { text-align: center; }
  thead th.r { text-align: right; }
  thead th.c { text-align: center; }
  .mono { font-family: Consolas, "Courier New", monospace; font-size: 10.5px; }
  .bottom { display: flex; justify-content: space-between; gap: 24px; margin-top: 14px; }
  .notes { flex: 1; }
  .notes h3 { margin: 0 0 4px; font-size: 9.5px; text-transform: uppercase; letter-spacing: .08em; color: #5b6677; }
  .notes .text { white-space: pre-wrap; }
  .totals { width: 270px; }
  .totals div { display: flex; justify-content: space-between; padding: 3px 0; }
  .totals .sub { color: #5b6677; }
  .totals .grand { border-top: 2px solid #1c2430; margin-top: 4px; padding-top: 8px; font-size: 15px; font-weight: 800; }
  .validity { margin-top: 16px; padding: 8px 12px; border-left: 3px solid #1c2430; background: #f5f7fa; }
  .sign { display: grid; grid-template-columns: repeat(2, 1fr); gap: 48px; margin-top: 48px; page-break-inside: avoid; }
  .sign div { border-top: 1px solid #1c2430; padding-top: 5px; }
  .sign b { display: block; }
  .foot { margin-top: 28px; font-size: 9.5px; color: #7a8595; display: flex; justify-content: space-between; gap: 16px; }
  .watermark { position: fixed; top: 42%; left: 0; right: 0; text-align: center; font-size: 110px; font-weight: 900; color: rgba(200, 30, 30, .08); transform: rotate(-24deg); pointer-events: none; letter-spacing: .08em; }
</style>
</head>
<body>
  ${watermark ? `<div class="watermark">${watermark}</div>` : ''}
  <div class="head">
    <div class="brand">
      ${logo}
      <div>
        <h1>${esc(company?.trade_name ?? '')}</h1>
        ${company?.legal_name && company.legal_name !== company.trade_name ? `<div class="legal">${esc(company.legal_name)}</div>` : ''}
        <div class="muted">
          ${line(company?.address)}
          ${line([company?.phone, company?.email].filter(Boolean).join(' · '))}
          ${company?.tax_id ? `<div>TIN: ${esc(company.tax_id)}</div>` : ''}
        </div>
      </div>
    </div>
    <div class="doc">
      <p class="title">QUOTATION</p>
      <div class="number">${esc(quote.quote_number)}</div>
      <span class="badge">${esc(status)}</span>
      ${barcode}
    </div>
  </div>

  <div class="meta">
    <div><b>Quote date</b>${esc(formatDate(quote.quote_date, currency))}</div>
    <div><b>Valid until</b>${esc(quote.valid_until ? formatDate(quote.valid_until, currency) : 'Not set')}</div>
    <div><b>Prepared by</b>${esc(quote.created_by_name ?? '—')}</div>
    <div><b>Items</b>${quote.items.length} line${quote.items.length === 1 ? '' : 's'} · ${esc(formatQty(totalQty))} units</div>
  </div>

  <div class="parties">
    <div class="box">
      <h3>Quoted to</h3>
      <div class="name">${esc(quote.customer_name || 'Walk-in customer')}</div>
      <div class="muted">${customerLines}</div>
    </div>
    <div class="box">
      <h3>From branch</h3>
      <div class="name">${esc(store?.name ?? quote.store_name ?? '')}${store?.code ? ` <span class="muted">(${esc(store.code)})</span>` : ''}</div>
      <div class="muted">
        ${line(store?.address)}
        ${line([store?.phone, store?.email].filter(Boolean).join(' · '))}
      </div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="c" style="width:28px">#</th>
        <th style="width:90px">SKU</th>
        <th>Description</th>
        <th class="r" style="width:56px">Qty</th>
        <th class="c" style="width:44px">Unit</th>
        <th class="r" style="width:84px">Unit price</th>
        ${hasDiscount ? '<th class="r" style="width:80px">Discount</th>' : ''}
        <th class="r" style="width:96px">Amount</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
    <tfoot>
      <tr>
        <td colspan="3" class="r">Total quantity</td>
        <td class="r">${esc(formatQty(totalQty))}</td>
        <td colspan="${hasDiscount ? 4 : 3}"></td>
      </tr>
    </tfoot>
  </table>

  <div class="bottom">
    <div class="notes">
      ${quote.notes ? `<h3>Notes &amp; terms</h3><div class="text">${esc(quote.notes)}</div>` : ''}
    </div>
    <div class="totals">
      ${num(quote.discount_total) > 0 ? `<div class="sub"><span>Before discounts</span><span>${money(grossBeforeDiscount)}</span></div><div class="sub"><span>Discounts</span><span>−${money(quote.discount_total)}</span></div>` : ''}
      ${taxTotal > 0 ? `<div class="sub"><span>Net of ${esc(tax)}</span><span>${money(quote.subtotal)}</span></div><div class="sub"><span>${esc(tax)}</span><span>${money(taxTotal)}</span></div>` : ''}
      <div class="grand"><span>Total</span><span>${money(quote.total)}</span></div>
    </div>
  </div>

  <div class="validity">
    Prices are ${taxTotal > 0 ? `inclusive of ${esc(tax)} and ` : ''}valid ${quote.valid_until ? `until <b>${esc(formatDate(quote.valid_until, currency))}</b>` : 'while stocks last'}, subject to stock availability.
  </div>

  <div class="sign">
    <div><b>Prepared by</b><span class="muted">${esc(quote.created_by_name ?? '')}</span></div>
    <div><b>Conforme</b><span class="muted">Customer's signature over printed name, and date</span></div>
  </div>

  <div class="foot">
    <span>${esc(company?.trade_name ?? '')} · ${esc(quote.quote_number)} · This is a quotation, not an official receipt or invoice.</span>
    <span>Printed ${esc(formatDateTime(new Date(), currency))}</span>
  </div>
</body>
</html>`;
}

export function printQuotation(quote: QuotationDetail, currency: string | null | undefined, taxSystem?: string | null): void {
  printHtml(buildQuotationHtml(quote, currency, taxSystem));
}
