import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Button from '@mui/material/Button';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import SwapHorizRoundedIcon from '@mui/icons-material/SwapHorizRounded';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import HourglassEmptyRoundedIcon from '@mui/icons-material/HourglassEmptyRounded';
import { api, ApiError } from '../../api/client';
import type { Store } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { formatMoney } from '../../pos/format';
import { currencySymbol, formatDateTime } from '../../regional';
import { MetricCard } from '../SummaryCards';
import { InlineSelectFilter } from '../InlineSelectFilter';
import { ReportTable } from './ReportTable';
import { DateRangeBar, ExportButton, PrintButton } from './ReportKit';
import { printTransaction } from './printTransaction';
import { exportReport, qtyText, sumOf, type DateRange, type ReportColumn } from './reportUtils';

interface Line {
  name: string;
  qty: number;
  price: number;
  amount: number;
}

type Status = 'exchanged' | 'pending' | 'refunded';

/** GET /reports/exchanges — one return settled as a replacement. */
interface ExchangeRow {
  id: number;
  return_number: string;
  return_date: string;
  status: Status;
  reason: string | null;
  store_name: string | null;
  store_code: string | null;
  register_name: string | null;
  cashier_name: string | null;
  approved_by: string | null;
  customer_name: string | null;
  original_invoice: string | null;
  credit: number;
  returned_items: Line[];
  new_invoice: string | null;
  new_sale_date: string | null;
  new_total: number | null;
  new_items: Line[];
  extra_payments: { method: string; amount: number }[];
  extra_paid: number;
  change_given: number;
  difference: number | null;
  refunded_method: string | null;
  refunded_at: string | null;
}

const STATUS_META: Record<Status, { label: string; css: string }> = {
  exchanged: { label: 'Exchanged', css: 'var(--mui-palette-success-main)' },
  pending: { label: 'Credit not used', css: 'var(--mui-palette-warning-main)' },
  refunded: { label: 'Refunded instead', css: 'var(--mui-palette-info-main)' },
};

function StatusTag({ status }: { status: Status }) {
  const m = STATUS_META[status];
  return (
    <Box component="span" sx={{ px: 0.85, py: 0.15, borderRadius: 999, fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap', color: m.css, bgcolor: `color-mix(in srgb, ${m.css} 13%, transparent)` }}>
      {m.label}
    </Box>
  );
}

const itemsText = (lines: Line[]) => lines.map((l) => `${qtyText(l.qty)} × ${l.name}`).join(', ');

/** "+₱38.00 paid" / "₱20.00 change" / "Even" — how the difference between the credit and the replacement was settled. */
function differenceText(r: ExchangeRow, money: (v: number) => string): string {
  if (r.difference === null) return '—';
  if (Math.abs(r.difference) < 0.005) return 'Even swap';
  return r.difference > 0 ? `+${money(r.difference)} paid` : `${money(-r.difference)} back`;
}

/**
 * Return and replace, as pairs: what came back next to what replaced it,
 * and how the difference was settled — plus credits issued but not yet
 * spent, and credits paid out as money instead.
 */
export function ExchangesReport({
  title,
  stores,
  storeId,
  range,
  onRangeChange,
  methodName,
}: {
  title: string;
  stores: Store[];
  storeId: string;
  range: DateRange;
  onRangeChange: (r: DateRange) => void;
  methodName: (code: string) => string;
}) {
  const { user } = useAuth();
  const notify = useSnackbar();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const money = (v: number) => `${symbol}${formatMoney(v)}`;
  const multiStore = stores.length > 1 && !storeId;

  const [rows, setRows] = useState<ExchangeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<ExchangeRow | null>(null);

  useEffect(() => {
    const p = new URLSearchParams();
    if (storeId) p.set('store_id', storeId);
    if (range.from) p.set('from', range.from);
    if (range.to) p.set('to', range.to);
    let live = true;
    setLoading(true);
    api
      .get<ExchangeRow[]>(`/reports/exchanges?${p.toString()}`)
      .then((r) => live && setRows(r))
      .catch((err) => {
        if (!live) return;
        setRows([]);
        notify(err instanceof ApiError ? err.message : 'Could not load the report', 'error');
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, range]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!status || r.status === status) &&
        (!q ||
          [r.return_number, r.original_invoice, r.new_invoice, r.customer_name, r.reason, r.cashier_name, ...r.returned_items.map((l) => l.name), ...r.new_items.map((l) => l.name)].some(
            (v) => v?.toLowerCase().includes(q)
          ))
    );
  }, [rows, status, search]);

  const exchanged = shown.filter((r) => r.status === 'exchanged');
  const pending = shown.filter((r) => r.status === 'pending');
  const extra = sumOf(exchanged, (r) => Math.max(r.extra_paid, 0));
  const changeBack = sumOf(exchanged, (r) => r.change_given);
  const cards = [
    { icon: <SwapHorizRoundedIcon sx={{ fontSize: 18 }} />, label: 'Exchanges', value: exchanged.length.toLocaleString(), caption: `${money(sumOf(exchanged, (r) => r.credit))} of goods swapped` },
    { icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Items returned', value: qtyText(sumOf(shown, (r) => sumOf(r.returned_items, (l) => l.qty))), caption: `${shown.length} return${shown.length === 1 ? '' : 's'} as credit` },
    { icon: <PaymentsOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Extra collected', value: money(extra), caption: changeBack > 0 ? `${money(changeBack)} given back as change` : 'No change given back' },
    { icon: <HourglassEmptyRoundedIcon sx={{ fontSize: 18 }} />, label: 'Credit not used', value: money(sumOf(pending, (r) => r.credit)), caption: `${pending.length} waiting for a replacement` },
  ];

  const columns: ReportColumn<ExchangeRow>[] = [
    {
      key: 'return_date',
      label: 'Date & time',
      value: (r) => formatDateTime(r.return_date, currency),
      render: (r) => <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(r.return_date, currency)}</Typography>,
    },
    {
      key: 'return_number',
      label: 'Return',
      value: (r) => r.return_number,
      render: (r) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
            {r.return_number}
          </Typography>
          {r.original_invoice && (
            <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
              from {r.original_invoice}
            </Typography>
          )}
        </Box>
      ),
    },
    ...(multiStore
      ? [{ key: 'store', label: 'Branch', value: (r: ExchangeRow) => [r.store_name, r.register_name].filter(Boolean).join(' · ') } as ReportColumn<ExchangeRow>]
      : []),
    { key: 'cashier_name', label: 'Cashier', value: (r) => r.cashier_name ?? '' },
    {
      key: 'returned',
      label: 'Returned',
      value: (r) => itemsText(r.returned_items),
      render: (r) => (
        <Typography variant="body2" noWrap sx={{ maxWidth: 220 }} title={itemsText(r.returned_items)}>
          {itemsText(r.returned_items) || '—'}
        </Typography>
      ),
    },
    {
      key: 'replaced',
      label: 'Replaced with',
      value: (r) => itemsText(r.new_items),
      render: (r) => (
        <Box sx={{ maxWidth: 240 }}>
          <Typography variant="body2" noWrap title={itemsText(r.new_items)}>
            {r.status === 'exchanged' ? itemsText(r.new_items) : '—'}
          </Typography>
          {r.new_invoice && (
            <Typography variant="caption" color="text.secondary">
              {r.new_invoice}
            </Typography>
          )}
        </Box>
      ),
    },
    { key: 'credit', label: 'Credit', kind: 'money' },
    { key: 'new_total', label: 'Replacement', kind: 'money', value: (r) => r.new_total ?? '' },
    {
      key: 'difference',
      label: 'Difference',
      value: (r) => differenceText(r, money),
      render: (r) => (
        <Typography
          variant="body2"
          sx={{ fontWeight: 700, whiteSpace: 'nowrap', color: r.difference === null ? 'text.secondary' : r.difference > 0.005 ? 'success.main' : r.difference < -0.005 ? 'warning.main' : 'text.primary' }}
        >
          {differenceText(r, money)}
        </Typography>
      ),
    },
    { key: 'status', label: 'Status', value: (r) => STATUS_META[r.status].label, render: (r) => <StatusTag status={r.status} /> },
  ];

  async function onExport(format: 'xlsx' | 'csv' | 'pdf') {
    try {
      const extraCols: ReportColumn<ExchangeRow>[] =
        format === 'pdf'
          ? []
          : [
              { key: 'reason', label: 'Reason', value: (r) => r.reason ?? '' },
              { key: 'customer_name', label: 'Customer', value: (r) => r.customer_name ?? '' },
              { key: 'approved_by', label: 'Approved by', value: (r) => r.approved_by ?? '' },
              { key: 'extra_paid', label: 'Paid extra', kind: 'money', value: (r) => (r.status === 'exchanged' ? Math.max(r.extra_paid, 0) : '') },
              { key: 'change_given', label: 'Change given', kind: 'money', value: (r) => (r.status === 'exchanged' ? r.change_given : '') },
              {
                key: 'paid_by',
                label: 'Extra paid by',
                value: (r) => r.extra_payments.map((p) => `${methodName(p.method)} ${formatMoney(p.amount)}`).join(' + '),
              },
            ];
      await exportReport(format, {
        title,
        subtitle: stores.find((s) => String(s.id) === storeId)?.name ?? 'All branches',
        range,
        filters: [status ? `Status: ${STATUS_META[status as Status].label}` : '', search.trim() ? `Search: "${search.trim()}"` : ''].filter(Boolean),
        stats: cards.map((c) => ({ label: c.label, value: c.value })),
        columns: [...columns, ...extraCols] as ReportColumn<unknown>[],
        rows: shown,
        totals: { credit: sumOf(shown, (r) => r.credit), new_total: sumOf(exchanged, (r) => r.new_total ?? 0) },
        printedBy: user?.name ?? null,
        currency,
      });
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not prepare the export', 'error');
    }
  }

  return (
    <>
      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-start' }, gap: 1.5 }}>
        <DateRangeBar range={range} onChange={onRangeChange} />
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0, mb: 2 }}>
          <PrintButton onPrint={() => onExport('pdf')} disabled={loading || shown.length === 0} />
          <ExportButton onExport={onExport} disabled={loading || shown.length === 0} />
        </Stack>
      </Stack>

      <Stack direction="row" spacing={1.5} sx={{ mb: 2, flexWrap: 'wrap', alignItems: 'flex-end' }} useFlexGap>
        <TextField
          size="small"
          placeholder="Search return, invoice, item or customer"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ minWidth: 280, flex: { xs: 1, md: 'none' } }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
        />
        <InlineSelectFilter
          label="Status"
          value={status}
          onChange={setStatus}
          minWidth={180}
          options={[
            { value: '', label: 'All' },
            { value: 'exchanged', label: 'Exchanged' },
            { value: 'pending', label: 'Credit not used' },
            { value: 'refunded', label: 'Refunded instead' },
          ]}
        />
      </Stack>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, gap: 1.5, mb: 2.5 }}>
        {cards.map((c) => (
          <MetricCard key={c.label} icon={c.icon} label={c.label} value={loading ? '–' : c.value} caption={loading ? undefined : c.caption} />
        ))}
      </Box>

      {shown.length > 0 && !loading && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Click an exchange to see what came back and what went out.
        </Typography>
      )}

      <ReportTable<ExchangeRow>
        columns={columns}
        rows={shown}
        rowKey={(r) => r.id}
        loading={loading}
        totals={{ credit: sumOf(shown, (r) => r.credit), new_total: sumOf(exchanged, (r) => r.new_total ?? 0) }}
        emptyLabel="No returns were settled as an exchange in this period."
        onRowClick={setOpen}
      />

      <ExchangeDrawer row={open} onClose={() => setOpen(null)} money={money} methodName={methodName} />
    </>
  );
}

function LineList({ title, subtitle, lines, tone }: { title: string; subtitle: string | null; lines: Line[]; tone: 'in' | 'out' }) {
  return (
    <Box sx={{ mb: 2 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', mb: 0.75 }}>
        <Typography variant="caption" sx={{ fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: tone === 'in' ? 'warning.main' : 'success.main' }}>
          {title}
        </Typography>
        {subtitle && (
          <Typography variant="caption" color="text.secondary">
            {subtitle}
          </Typography>
        )}
      </Stack>
      <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '12px', overflow: 'hidden' }}>
        {lines.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, py: 1 }}>
            Nothing yet.
          </Typography>
        ) : (
          lines.map((l, i) => (
            <Stack key={i} direction="row" spacing={1.5} sx={{ px: 1.5, py: 1, borderTop: i === 0 ? 0 : '1px solid', borderColor: 'divider' }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {l.name}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {qtyText(l.qty)} × {formatMoney(l.price)}
                </Typography>
              </Box>
              <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {formatMoney(l.amount)}
              </Typography>
            </Stack>
          ))
        )}
      </Box>
    </Box>
  );
}

/** One exchange: what came back, what replaced it, how the difference was settled. */
function ExchangeDrawer({ row, onClose, money, methodName }: { row: ExchangeRow | null; onClose: () => void; money: (v: number) => string; methodName: (c: string) => string }) {
  const { user } = useAuth();
  const r = row;

  const settlement = (x: ExchangeRow): [string, string][] => {
    if (x.status === 'pending') return [['Credit waiting', money(x.credit)]];
    if (x.status === 'refunded') return [[`Paid out instead${x.refunded_method ? ` · ${methodName(x.refunded_method)}` : ''}`, money(x.credit)]];
    const out: [string, string][] = [
      ['Credit from the return', money(x.credit)],
      ['Replacement total', money(x.new_total ?? 0)],
    ];
    x.extra_payments.forEach((p) => out.push([`Paid extra · ${methodName(p.method)}`, money(p.amount)]));
    if (x.change_given > 0) out.push(['Change given back', money(x.change_given)]);
    return out;
  };

  function print() {
    if (!r) return;
    printTransaction({
      title: `Exchange ${r.return_number}`,
      status: STATUS_META[r.status].label,
      statusTone: r.status === 'exchanged' ? 'ok' : 'bad',
      date: formatDateTime(r.return_date, user?.currency),
      info: [
        ['Branch', [r.store_name, r.store_code ? `(${r.store_code})` : null].filter(Boolean).join(' ')],
        ['Terminal', r.register_name],
        ['Cashier', r.cashier_name],
        ['Customer', r.customer_name ?? 'Walk-in'],
        ['Reason', r.reason],
        ['Approved by', r.approved_by ?? 'Not required'],
        ['Original sale', r.original_invoice],
        ['Replacement sale', r.new_invoice ? `${r.new_invoice}${r.new_sale_date ? ` · ${formatDateTime(r.new_sale_date, user?.currency)}` : ''}` : null],
      ],
      lines: [
        ...r.returned_items.map((l) => ({ name: `RETURNED · ${l.name}`, detail: `${qtyText(l.qty)} × ${formatMoney(l.price)}`, amount: -l.amount })),
        ...r.new_items.map((l) => ({ name: `REPLACED WITH · ${l.name}`, detail: `${qtyText(l.qty)} × ${formatMoney(l.price)}`, amount: l.amount })),
      ],
      totals: settlement(r),
      grandLabel: r.status === 'exchanged' ? (r.difference !== null && r.difference < 0 ? 'Customer got back' : 'Customer paid extra') : 'Credit',
      grand: r.status === 'exchanged' ? Math.abs(r.difference ?? 0) : r.credit,
      printedBy: user?.name ?? null,
      currency: user?.currency,
    });
  }

  return (
    <Drawer anchor="right" open={row !== null} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 } } } }}>
      {r && (
        <Stack sx={{ height: '100%' }}>
          <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', p: 2.25, borderBottom: '1px solid', borderColor: 'divider', gap: 1 }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 800, fontSize: 18 }}>{r.return_number}</Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5, flexWrap: 'wrap' }} useFlexGap>
                <StatusTag status={r.status} />
                <Typography variant="caption" color="text.secondary">
                  {formatDateTime(r.return_date, user?.currency)}
                </Typography>
              </Stack>
            </Box>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexShrink: 0 }}>
              <Button size="small" variant="outlined" startIcon={<PrintOutlinedIcon />} onClick={print}>
                Print
              </Button>
              <IconButton size="small" onClick={onClose} aria-label="Close">
                <CloseIcon fontSize="small" />
              </IconButton>
            </Stack>
          </Stack>

          <Box sx={{ flex: 1, overflowY: 'auto', p: 2.25 }}>
            <Stack spacing={0.5} sx={{ mb: 2.5 }}>
              {[
                ['Branch', [r.store_name, r.store_code ? `(${r.store_code})` : null].filter(Boolean).join(' ')],
                ['Terminal', r.register_name],
                ['Cashier', r.cashier_name],
                ['Customer', r.customer_name ?? 'Walk-in'],
                ['Reason', r.reason],
                ['Approved by', r.approved_by ?? 'Not required'],
              ].map(([k, v]) => (
                <Stack key={k} direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
                  <Typography variant="body2" color="text.secondary">
                    {k}
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, textAlign: 'right' }}>
                    {v || '—'}
                  </Typography>
                </Stack>
              ))}
            </Stack>

            <LineList title="Came back" subtitle={r.original_invoice ? `from ${r.original_invoice}` : null} lines={r.returned_items} tone="in" />
            {r.status === 'exchanged' ? (
              <LineList
                title="Went out instead"
                subtitle={r.new_invoice ? `${r.new_invoice}${r.new_sale_date ? ` · ${formatDateTime(r.new_sale_date, user?.currency)}` : ''}` : null}
                lines={r.new_items}
                tone="out"
              />
            ) : (
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {r.status === 'pending'
                  ? 'The customer has not picked a replacement yet — the credit is waiting at this branch (POS → Returns → open credits).'
                  : `The customer took money back instead${r.refunded_at ? `, on ${formatDateTime(r.refunded_at, user?.currency)}` : ''}.`}
              </Typography>
            )}

            <Stack spacing={0.5}>
              {settlement(r).map(([k, v]) => (
                <Stack key={k} direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">
                    {k}
                  </Typography>
                  <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {v}
                  </Typography>
                </Stack>
              ))}
              {r.status === 'exchanged' && (
                <Stack direction="row" sx={{ justifyContent: 'space-between', pt: 0.5, borderTop: '1px dashed', borderColor: 'divider' }}>
                  <Typography sx={{ fontWeight: 800 }}>Difference</Typography>
                  <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{differenceText(r, money)}</Typography>
                </Stack>
              )}
            </Stack>
          </Box>
        </Stack>
      )}
    </Drawer>
  );
}
