import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Divider from '@mui/material/Divider';
import type { Reading } from '../api/types';
import { formatMoney } from '../pos/format';
import { formatDateTime } from '../regional';

// The X/Z reading laid out the way it prints — shared by Back Office →
// Cash Drawers → X/Z Readings and the POS's own end-of-day close.

function Line({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.3, fontWeight: bold ? 700 : 400 }}>
      <span>{label}</span>
      <span>{value}</span>
    </Stack>
  );
}

/** The reading itself, laid out the way it prints. */
export function ReadingBody({ reading }: { reading: Reading }) {
  const money = (v: string | number) => formatMoney(Number(v));

  return (
    <Box sx={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13, maxWidth: 560 }}>
      <Line label="Terminal" value={reading.register_name ?? `#${reading.register_id}`} />
      <Line label="MIN" value={reading.min_no ?? '—'} />
      <Line label="Serial No" value={reading.pos_serial_no ?? '—'} />
      <Line label="PTU No" value={reading.ptu_number ?? '—'} />
      <Line label="Z Counter" value={String(reading.z_counter)} />
      <Line label="Reset Counter" value={String(reading.reset_counter)} />
      <Divider sx={{ my: 1 }} />

      <Line label="Covers From" value={formatDateTime(reading.covers_from)} />
      <Line label="Covers To" value={formatDateTime(reading.covers_to)} />
      <Line label="Beginning Invoice" value={reading.beginning_invoice_number ?? '—'} />
      <Line label="Ending Invoice" value={reading.ending_invoice_number ?? '—'} />
      <Divider sx={{ my: 1 }} />

      <Line label="Transactions" value={String(reading.transaction_count)} />
      <Line label="Gross Sales" value={money(reading.gross_sales)} />
      <Line label="Less Discounts" value={`-${money(reading.discount_total)}`} />
      <Line label="Net Sales" value={money(reading.net_sales)} bold />
      <Divider sx={{ my: 1 }} />

      <Line label="VATable Sales" value={money(reading.vatable_sales)} />
      <Line label="VAT Amount" value={money(reading.vat_amount)} />
      <Line label="VAT-Exempt Sales" value={money(reading.vat_exempt_sales)} />
      <Line label="Zero-Rated Sales" value={money(reading.zero_rated_sales)} />
      <Line label="Non-VAT Sales" value={money(reading.non_vat_sales)} />
      <Divider sx={{ my: 1 }} />

      <Line label="Senior Citizen Disc." value={money(reading.sc_discount_total)} />
      <Line label="PWD Discount" value={money(reading.pwd_discount_total)} />
      <Line label="5% BNPC Discount" value={money(reading.bnpc_discount_total)} />
      <Line label="Other Discounts" value={money(reading.other_discount_total)} />
      <Divider sx={{ my: 1 }} />

      <Line label={`Voids (${reading.void_count})`} value={money(reading.void_total)} />
      <Line label={`Returns (${reading.return_count})`} value={money(reading.return_total)} />
      <Divider sx={{ my: 1 }} />

      <Line label="Beginning Grand Total" value={money(reading.beginning_grand_total)} />
      <Line label="Ending Grand Total" value={money(reading.ending_grand_total)} bold />
    </Box>
  );
}
