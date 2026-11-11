import type { BinLocation, PhysicalInventoryBinDetail } from '../../api/types';
import { formatDate, formatDateTime } from '../../regional';
import { poBarcodeSvg } from '../barcodeSvg';
import { escapeHtml, printHtml } from '../printDocument';
import { qtyLabel } from './piUtils';

const esc = escapeHtml;

const BASE_STYLE = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1c2430; font-size: 11.5px; line-height: 1.4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .mono { font-family: Consolas, "Courier New", monospace; }
  .muted { color: #5b6677; }
`;

/** A bin code as a scannable Code 128 barcode, or the code in large type if it can't be drawn. */
function barcode(code: string, height: number): string {
  try {
    return poBarcodeSvg(code, height);
  } catch {
    return `<div class="mono" style="font-size:18px;font-weight:800">${esc(code)}</div>`;
  }
}

/**
 * One bin's count sheet on A4: its barcode, every line numbered as
 * counted, and — once an auditor has been through it — the audited
 * quantity beside the counted one. Struck-out lines are printed struck
 * through so the paper trail matches the screen.
 */
export function printCountSheet(sheet: PhysicalInventoryBinDetail, storeName: string | null, currency: string | null | undefined): void {
  const audited = sheet.lines.some((l) => l.audited_quantity !== null || l.counted_quantity === null || l.is_removed);
  const rows = sheet.lines
    .map(
      (l) => `
      <tr class="${l.is_removed ? 'removed' : ''}">
        <td class="c">${l.line_no}</td>
        <td class="mono">${esc(l.sku ?? '')}</td>
        <td>${esc(l.product_name)}${l.is_removed ? ' <b>(removed)</b>' : ''}</td>
        <td class="r">${l.counted_quantity === null ? '<span class="muted">added in audit</span>' : esc(qtyLabel(l.counted_quantity, l.unit_decimal_places))}</td>
        ${audited ? `<td class="r">${l.audited_quantity !== null ? esc(qtyLabel(l.audited_quantity, l.unit_decimal_places)) : ''}</td>` : ''}
        <td class="c">${esc(l.unit ?? '')}</td>
        <td>${esc(l.counted_by_name ?? l.audited_by_name ?? '')}</td>
      </tr>`
    )
    .join('');
  // Blank lines to write on when the sheet is taken to the shelf by hand.
  const blanks = sheet.lines.length < 25 ? Array.from({ length: 25 - sheet.lines.length }, (_, i) => `<tr class="blank"><td class="c muted">${sheet.lines.length + i + 1}</td><td></td><td></td><td></td>${audited ? '<td></td>' : ''}<td></td><td></td></tr>`).join('') : '';

  printHtml(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Count sheet ${esc(sheet.code)} · ${esc(sheet.reference)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  ${BASE_STYLE}
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #1c2430; padding-bottom: 10px; margin-bottom: 10px; }
  .head h1 { margin: 0; font-size: 20px; letter-spacing: .03em; }
  .bin { font-size: 26px; font-weight: 900; }
  .barcode svg { max-width: 240px; height: auto; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #d5dbe3; border-radius: 6px; margin-bottom: 10px; }
  .meta div { padding: 6px 9px; border-right: 1px solid #d5dbe3; }
  .meta div:last-child { border-right: 0; }
  .meta b { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: .06em; color: #5b6677; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #eef1f5; font-size: 9.5px; text-transform: uppercase; letter-spacing: .05em; text-align: left; padding: 6px; border-bottom: 1px solid #c6ced9; }
  td { padding: 6px; border-bottom: 1px solid #e3e7ed; }
  tr.blank td { height: 22px; }
  tr.removed td { text-decoration: line-through; color: #8a94a3; }
  tr { page-break-inside: avoid; }
  .r { text-align: right; } .c { text-align: center; }
  .sign { display: grid; grid-template-columns: repeat(3, 1fr); gap: 32px; margin-top: 36px; }
  .sign div { border-top: 1px solid #1c2430; padding-top: 4px; }
</style></head>
<body>
  <div class="head">
    <div>
      <h1>COUNT SHEET</h1>
      <div class="muted">${esc(sheet.reference)} · ${esc(storeName ?? '')}</div>
      <div class="bin mono">${esc(sheet.code)}</div>
      ${sheet.description ? `<div>${esc(sheet.description)}</div>` : ''}
    </div>
    <div class="barcode">${barcode(sheet.code, 44)}</div>
  </div>
  <div class="meta">
    <div><b>Status</b>${sheet.status === 'closed' ? 'Closed' : 'Open'}</div>
    <div><b>Opened</b>${esc(sheet.opened_at ? formatDateTime(sheet.opened_at, currency) : '—')}${sheet.opened_by_name ? ` · ${esc(sheet.opened_by_name)}` : ''}</div>
    <div><b>Closed</b>${esc(sheet.closed_at ? formatDateTime(sheet.closed_at, currency) : '—')}${sheet.closed_by_name ? ` · ${esc(sheet.closed_by_name)}` : ''}</div>
    <div><b>Lines · units</b>${sheet.line_count} · ${esc(qtyLabel(sheet.units, 4))}</div>
  </div>
  <table>
    <thead><tr>
      <th class="c" style="width:34px">#</th><th style="width:110px">Code</th><th>Description</th>
      <th class="r" style="width:80px">Counted</th>${audited ? '<th class="r" style="width:80px">Audited</th>' : ''}
      <th class="c" style="width:44px">Unit</th><th style="width:120px">By</th>
    </tr></thead>
    <tbody>${rows}${blanks}</tbody>
  </table>
  <div class="sign">
    <div><b>Counted by</b></div>
    <div><b>Checked by</b></div>
    <div><b>Date</b> <span class="muted">${esc(formatDate(new Date().toISOString(), currency))}</span></div>
  </div>
</body></html>`);
}

/** Barcode labels for bins — three across an A4 page, for sticking on the shelves. */
export function printBinLabels(bins: BinLocation[]): void {
  const labels = bins
    .map(
      (b) => `
      <div class="label">
        <div class="code mono">${esc(b.code)}</div>
        <div class="barcode">${barcode(b.code, 52)}</div>
        <div class="desc">${esc(b.description ?? '')}</div>
      </div>`
    )
    .join('');

  printHtml(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Bin labels</title>
<style>
  @page { size: A4; margin: 10mm; }
  ${BASE_STYLE}
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; }
  .label { border: 1px dashed #9aa4b2; border-radius: 6px; padding: 4mm; text-align: center; page-break-inside: avoid; height: 42mm; overflow: hidden; }
  .code { font-size: 20px; font-weight: 900; }
  .barcode { line-height: 0; margin: 2mm 0; }
  .barcode svg { max-width: 100%; height: auto; }
  .desc { font-size: 10.5px; color: #5b6677; }
</style></head>
<body><div class="grid">${labels}</div></body></html>`);
}
