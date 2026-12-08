import type { StockTransferDetail } from '../../api/types';
import { formatDateTime } from '../../regional';
import { escapeHtml as esc, PRINT_BASE_CSS, printHtml } from '../printDocument';
import { qty, TRANSFER_STATUS_META } from './transferUtils';

/**
 * The transfer slip that travels with the goods: from / to, every line
 * with what was sent, and — once received — what arrived and any
 * shortage. A draft prints with a "Received" column left blank for the
 * receiving branch to fill in by hand.
 */
export function printStockTransfer(t: StockTransferDetail, currency: string | null | undefined): void {
  const received = t.status === 'received';
  const rows = t.items
    .map(
      (item, i) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td class="mono">${esc(item.sku)}</td>
        <td>${esc(item.product_name)}</td>
        <td class="c">${esc(item.unit ?? '')}</td>
        <td class="r">${esc(qty(item.quantity))}</td>
        <td class="r">${received ? esc(qty(item.received_quantity)) : ''}</td>
        <td class="r">${received && (item.shortage ?? 0) > 0 ? esc(qty(item.shortage)) : ''}</td>
      </tr>`
    )
    .join('');
  const totalSent = t.items.reduce((sum, i) => sum + i.quantity, 0);
  const when = (label: string, at: string | null, by: string | null) =>
    at ? `<div><b>${label}</b>${esc(formatDateTime(at, currency))}${by ? `<br>${esc(by)}` : ''}</div>` : `<div><b>${label}</b>—</div>`;

  printHtml(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${esc(t.reference)}</title>
<style>
  ${PRINT_BASE_CSS}
  .head { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 12px; border-bottom: 2px solid #1c2430; }
  .head h1 { margin: 0; font-size: 18px; }
  .doc { text-align: right; }
  .doc .title { font-size: 20px; font-weight: 800; letter-spacing: .04em; margin: 0; }
  .route { display: grid; grid-template-columns: 1fr auto 1fr; gap: 12px; align-items: center; margin: 14px 0; }
  .box { border: 1px solid #d5dbe3; border-radius: 6px; padding: 10px 12px; }
  .box h3 { margin: 0 0 4px; font-size: 9.5px; text-transform: uppercase; letter-spacing: .08em; color: #5b6677; }
  .box .name { font-size: 14px; font-weight: 700; }
  .arrow { font-size: 22px; color: #5b6677; }
  .meta { display: grid; grid-template-columns: repeat(3, 1fr); margin-bottom: 14px; border: 1px solid #d5dbe3; border-radius: 6px; }
  .meta div { padding: 7px 10px; border-right: 1px solid #d5dbe3; }
  .meta div:last-child { border-right: 0; }
  .meta b { display: block; font-size: 9.5px; text-transform: uppercase; letter-spacing: .06em; color: #5b6677; }
  .notes { margin-top: 12px; }
  .sign { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px; margin-top: 48px; page-break-inside: avoid; }
  .sign div { border-top: 1px solid #1c2430; padding-top: 5px; }
</style>
</head>
<body>
  <div class="head">
    <h1>${esc(t.company_name ?? '')}</h1>
    <div class="doc">
      <p class="title">STOCK TRANSFER</p>
      <div class="mono" style="font-size:14px;font-weight:700">${esc(t.reference)}</div>
      <div class="muted">${esc(TRANSFER_STATUS_META[t.status].label)}</div>
    </div>
  </div>
  <div class="route">
    <div class="box"><h3>From</h3><div class="name">${esc(t.from_store_name ?? '')}</div></div>
    <div class="arrow">&rarr;</div>
    <div class="box"><h3>To</h3><div class="name">${esc(t.to_store_name ?? '')}</div></div>
  </div>
  <div class="meta">
    ${when('Prepared', t.created_at, t.created_by_name)}
    ${when('Sent', t.sent_at, t.sent_by_name)}
    ${when('Received', t.received_at, t.received_by_name)}
  </div>
  <table>
    <thead><tr><th class="c">#</th><th>SKU</th><th>Product</th><th class="c">Unit</th><th class="r">Sent</th><th class="r">Received</th><th class="r">Short</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="4">${t.items.length} line${t.items.length === 1 ? '' : 's'}</td><td class="r">${esc(qty(totalSent))}</td><td class="r">${received ? esc(qty(t.units_received)) : ''}</td><td></td></tr></tfoot>
  </table>
  ${t.notes ? `<div class="notes"><b>Notes:</b> ${esc(t.notes)}</div>` : ''}
  ${t.receive_notes ? `<div class="notes"><b>Receiving notes:</b> ${esc(t.receive_notes)}</div>` : ''}
  <div class="sign">
    <div>Prepared by</div>
    <div>Delivered by</div>
    <div>Received by</div>
  </div>
</body>
</html>`);
}
