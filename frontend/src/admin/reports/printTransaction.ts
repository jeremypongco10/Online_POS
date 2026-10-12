import { formatMoney } from '../../pos/format';
import { currencySymbol, formatDateTime } from '../../regional';
import { escapeHtml as esc, PRINT_BASE_CSS, printHtml } from '../printDocument';

export interface PrintLine {
  name: string;
  /** "2 × 22.25 · −5.00 · 4800000001083" */
  detail: string;
  amount: number;
  /** Shown crossed out with a note (a line voided before a cancel). */
  struck?: string;
}

export interface PrintTransactionSpec {
  title: string;
  /** A short status shown beside the title ("Completed", "Cancelled — not paid"). */
  status: string;
  statusTone: 'ok' | 'bad';
  date: string;
  info: [string, string | null | undefined][];
  lines: PrintLine[];
  /** A note in place of the lines, when there are none to show. */
  linesNote?: string;
  totals: [string, string][];
  grandLabel: string;
  grand: number;
  after?: [string, string][];
  printedBy: string | null;
  currency: string | null | undefined;
}

const CSS = `
  ${PRINT_BASE_CSS}
  @page { size: A4; margin: 16mm; }
  .wrap { max-width: 520px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding-bottom: 10px; border-bottom: 2px solid #1c2430; margin-bottom: 12px; }
  .head h1 { margin: 0; font-size: 19px; }
  .tag { display: inline-block; margin-top: 4px; padding: 1px 9px; border-radius: 999px; font-size: 10px; font-weight: 700; }
  .tag.ok { color: #1e7d46; background: #e4f3ea; }
  .tag.bad { color: #b42318; background: #fbe7e5; }
  .info { margin-bottom: 14px; }
  .info td { padding: 2px 0; border: 0; }
  .info td:first-child { color: #5b6677; width: 130px; }
  .info td:last-child { font-weight: 600; }
  .lines td { padding: 6px 0; }
  .lines .d { font-size: 10px; color: #5b6677; }
  .lines .struck { text-decoration: line-through; color: #8a94a3; }
  .lines .note { font-size: 9px; font-weight: 800; color: #b42318; text-transform: uppercase; letter-spacing: .04em; }
  .sum { margin-top: 10px; }
  .sum td { padding: 2px 0; border: 0; }
  .sum .grand td { font-size: 14px; font-weight: 800; border-top: 1px dashed #8a94a3; padding-top: 6px; }
  .foot { margin-top: 24px; font-size: 9.5px; color: #7a8595; display: flex; justify-content: space-between; }
`;

/** One sale or cancelled sale on a page — for a file, a manager's sign-off or an incident report. */
export function printTransaction(spec: PrintTransactionSpec): void {
  const symbol = currencySymbol(spec.currency);
  const money = (v: number) => `${esc(symbol)}${formatMoney(v)}`;
  const lines = spec.lines
    .map(
      (l) => `<tr>
        <td><div class="${l.struck ? 'struck' : ''}">${esc(l.name)}</div><div class="d">${esc(l.detail)}</div></td>
        <td class="r">${l.struck ? `<div class="note">${esc(l.struck)}</div>` : ''}<div class="${l.struck ? 'struck' : ''}"><b>${money(l.amount)}</b></div></td>
      </tr>`,
    )
    .join('');
  const rows = (pairs: [string, string][]) => pairs.map(([k, v]) => `<tr><td class="muted">${esc(k)}</td><td class="r">${esc(v)}</td></tr>`).join('');

  printHtml(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${esc(spec.title)} - ${esc(spec.date)}</title><style>${CSS}</style></head>
<body><div class="wrap">
  <div class="head">
    <div><h1>${esc(spec.title)}</h1><span class="tag ${spec.statusTone}">${esc(spec.status)}</span></div>
    <div class="r muted">${esc(spec.date)}</div>
  </div>
  <table class="info">${spec.info.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v || '—')}</td></tr>`).join('')}</table>
  <table class="lines">
    <thead><tr><th>Item</th><th class="r">Amount</th></tr></thead>
    <tbody>${lines || `<tr><td colspan="2" class="muted">${esc(spec.linesNote ?? 'No items.')}</td></tr>`}</tbody>
  </table>
  <table class="sum">
    ${rows(spec.totals)}
    <tr class="grand"><td>${esc(spec.grandLabel)}</td><td class="r">${money(spec.grand)}</td></tr>
    ${rows(spec.after ?? [])}
  </table>
  <div class="foot">
    <span>${spec.printedBy ? `Printed by ${esc(spec.printedBy)}` : ''}</span>
    <span>Printed ${esc(formatDateTime(new Date(), spec.currency))}</span>
  </div>
</div></body>
</html>`);
}
