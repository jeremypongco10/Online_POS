import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import Alert from '@mui/material/Alert';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import Button from '@mui/material/Button';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import { api, ApiError } from '../../api/client';
import type { AdminUser, Store } from '../../api/types';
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

interface CancelledLine {
  name: string;
  code: string | null;
  qty: number;
  price: number;
  discount: number;
  amount: number;
  voided: boolean;
}

/** GET /reports/cancelled-sales — one cancelled cart. */
interface CancelledRow {
  id: number;
  created_at: string;
  cashier_id: number | null;
  cashier_name: string | null;
  item_count: number;
  amount: number;
  reason: string | null;
  approved_by: string | null;
  store_id: number | null;
  store_name: string | null;
  store_code: string | null;
  register_name: string | null;
  customer_name: string | null;
  lines: CancelledLine[];
  lines_truncated: boolean;
  units: number;
}

/**
 * Sales cancelled at the POS before payment (Cancel Sale) — never a sale,
 * so they're in no other sales report. One row per cancel; click one to
 * see the cart it held. Cancels made before the cart's lines were saved
 * show their count, amount and reason only.
 */
export function CancelledSalesReport({
  title,
  stores,
  storeId,
  range,
  onRangeChange,
}: {
  title: string;
  stores: Store[];
  storeId: string;
  range: DateRange;
  onRangeChange: (r: DateRange) => void;
}) {
  const { user } = useAuth();
  const notify = useSnackbar();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const money = (v: number) => `${symbol}${formatMoney(v)}`;
  const multiStore = stores.length > 1 && !storeId;

  const [rows, setRows] = useState<CancelledRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [cashiers, setCashiers] = useState<AdminUser[]>([]);
  const [cashierId, setCashierId] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<CancelledRow | null>(null);

  useEffect(() => {
    // Only people who ring up sales (not baggers or admins) — and no users.view needed.
    api.get<AdminUser[]>(`/reports/cashiers${storeId ? `?store_id=${storeId}` : ''}`).then(setCashiers).catch(() => setCashiers([]));
  }, [storeId]);

  useEffect(() => {
    const p = new URLSearchParams();
    if (storeId) p.set('store_id', storeId);
    if (range.from) p.set('from', range.from);
    if (range.to) p.set('to', range.to);
    if (cashierId) p.set('cashier_id', cashierId);
    let live = true;
    setLoading(true);
    api
      .get<CancelledRow[]>(`/reports/cancelled-sales?${p.toString()}`)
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
  }, [storeId, range, cashierId]);

  // Search runs over what's loaded: an item, reason, customer or approver.
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.reason, r.customer_name, r.approved_by, r.cashier_name, ...r.lines.map((l) => `${l.name} ${l.code ?? ''}`)].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [rows, search]);

  const columns: ReportColumn<CancelledRow>[] = [
    {
      key: 'created_at',
      label: 'Date & time',
      value: (x) => formatDateTime(x.created_at, currency),
      render: (x) => <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(x.created_at, currency)}</Typography>,
    },
    ...(multiStore
      ? [{ key: 'store', label: 'Branch', value: (x: CancelledRow) => [x.store_name, x.register_name].filter(Boolean).join(' · ') } as ReportColumn<CancelledRow>]
      : [{ key: 'register_name', label: 'Terminal', value: (x: CancelledRow) => x.register_name ?? '' } as ReportColumn<CancelledRow>]),
    { key: 'cashier_name', label: 'Cashier', value: (x) => x.cashier_name ?? '' },
    { key: 'customer_name', label: 'Customer', value: (x) => x.customer_name ?? '' },
    {
      key: 'items',
      label: 'Items',
      value: (x) => x.lines.filter((l) => !l.voided).map((l) => `${qtyText(l.qty)} × ${l.name}`).join(', '),
      render: (x) => {
        const active = x.lines.filter((l) => !l.voided);
        if (active.length === 0) return <Typography variant="body2" color="text.secondary">{x.item_count} item{x.item_count === 1 ? '' : 's'}</Typography>;
        const names = active.slice(0, 2).map((l) => l.name).join(', ');
        return (
          <Typography variant="body2" sx={{ maxWidth: 280 }} noWrap title={active.map((l) => l.name).join(', ')}>
            {names}
            {active.length > 2 && <Box component="span" sx={{ color: 'text.secondary' }}> +{active.length - 2} more</Box>}
          </Typography>
        );
      },
    },
    { key: 'item_count', label: 'Lines', kind: 'number' },
    { key: 'amount', label: 'Amount', kind: 'money', render: (x) => <b>{formatMoney(x.amount)}</b> },
    { key: 'reason', label: 'Reason', value: (x) => x.reason ?? '' },
    {
      key: 'approved_by',
      label: 'Approved by',
      value: (x) => x.approved_by ?? '',
      render: (x) => x.approved_by ?? <Typography component="span" variant="body2" color="text.secondary">Not required</Typography>,
    },
  ];

  const total = sumOf(shown, (x) => x.amount);
  const approved = shown.filter((x) => x.approved_by).length;
  const byCashier = new Map<string, number>();
  shown.forEach((x) => byCashier.set(x.cashier_name ?? '—', (byCashier.get(x.cashier_name ?? '—') ?? 0) + 1));
  const top = [...byCashier.entries()].sort((a, b) => b[1] - a[1])[0];
  const cards = [
    { icon: <BlockOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Cancelled sales', value: shown.length.toLocaleString(), caption: `${sumOf(shown, (x) => x.item_count).toLocaleString()} lines in all` },
    { icon: <PaymentsOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Amount cancelled', value: money(total), caption: shown.length ? `Average ${money(total / shown.length)}` : ' ' },
    { icon: <VerifiedUserOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Supervisor approved', value: `${approved} of ${shown.length}`, caption: approved < shown.length ? `${shown.length - approved} without approval` : 'All approved' },
    { icon: <ShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Most cancels', value: top ? top[0] : '—', caption: top ? `${top[1]} cancelled` : ' ' },
  ];

  async function onExport(format: 'xlsx' | 'csv' | 'pdf') {
    try {
      // The spreadsheet gets one row per item, so the cart can be read there too.
      const itemRows =
        format === 'pdf'
          ? shown
          : shown.flatMap((r) => (r.lines.length ? r.lines.map((l) => ({ ...r, line: l })) : [{ ...r, line: null as CancelledLine | null }]));
      type Exp = CancelledRow & { line?: CancelledLine | null };
      const lineCols: ReportColumn<Exp>[] =
        format === 'pdf'
          ? []
          : [
              { key: 'line_name', label: 'Item', value: (x) => (x.line ? x.line.name : '') },
              { key: 'line_code', label: 'Barcode / SKU', value: (x) => x.line?.code ?? '' },
              { key: 'line_qty', label: 'Qty', kind: 'number', value: (x) => x.line?.qty ?? '' },
              { key: 'line_price', label: 'Price', kind: 'money', value: (x) => x.line?.price ?? '' },
              { key: 'line_discount', label: 'Discount', kind: 'money', value: (x) => x.line?.discount ?? '' },
              { key: 'line_amount', label: 'Line amount', kind: 'money', value: (x) => x.line?.amount ?? '' },
              { key: 'line_voided', label: 'Voided before cancel', value: (x) => (x.line?.voided ? 'Yes' : '') },
            ];
      const base = columns.filter((c) => format === 'pdf' || c.key !== 'items') as ReportColumn<Exp>[];
      await exportReport(format, {
        title,
        subtitle: stores.find((s) => String(s.id) === storeId)?.name ?? 'All branches',
        range,
        filters: [cashierId ? `Cashier: ${cashiers.find((c) => String(c.id) === cashierId)?.name ?? cashierId}` : '', search.trim() ? `Search: "${search.trim()}"` : ''].filter(Boolean),
        stats: cards.map((c) => ({ label: c.label, value: c.value })),
        columns: [...base, ...lineCols] as ReportColumn<unknown>[],
        rows: itemRows,
        totals: format === 'pdf' ? { amount: total } : undefined,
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
          placeholder="Search item, reason, customer or approver"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ minWidth: 280, flex: { xs: 1, md: 'none' } }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
        />
        {cashiers.length > 0 && (
          <InlineSelectFilter
            label="Cashier"
            value={cashierId}
            onChange={setCashierId}
            minWidth={170}
            options={[{ value: '', label: 'All cashiers' }, ...cashiers.map((c) => ({ value: String(c.id), label: c.name }))]}
          />
        )}
      </Stack>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, gap: 1.5, mb: 2.5 }}>
        {cards.map((c) => (
          <MetricCard key={c.label} icon={c.icon} label={c.label} value={loading ? '–' : c.value} caption={loading ? undefined : c.caption} />
        ))}
      </Box>

      {shown.length > 0 && !loading && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Click a cancelled sale to see what was in the cart.
        </Typography>
      )}

      <ReportTable<CancelledRow>
        columns={columns}
        rows={shown}
        rowKey={(x) => x.id}
        loading={loading}
        totals={{ item_count: sumOf(shown, (x) => x.item_count), amount: total }}
        emptyLabel="No sales were cancelled in this period."
        onRowClick={setOpen}
      />

      <CancelledCartDrawer row={open} onClose={() => setOpen(null)} money={money} />
    </>
  );
}

/** One cancelled sale: where and why, and the cart it held. */
function CancelledCartDrawer({ row, onClose, money }: { row: CancelledRow | null; onClose: () => void; money: (v: number) => string }) {
  const { user } = useAuth();
  const r = row;
  const voidedLines = r ? r.lines.filter((l) => l.voided) : [];
  const activeLines = r ? r.lines.filter((l) => !l.voided) : [];

  function print() {
    if (!r) return;
    const voidedTotal = voidedLines.reduce((s, l) => s + l.amount, 0);
    printTransaction({
      title: 'Cancelled sale',
      status: 'Not paid · no receipt',
      statusTone: 'bad',
      date: formatDateTime(r.created_at, user?.currency),
      info: [
        ['Branch', [r.store_name, r.store_code ? `(${r.store_code})` : null].filter(Boolean).join(' ')],
        ['Terminal', r.register_name],
        ['Cashier', r.cashier_name],
        ['Customer', r.customer_name ?? (r.lines.length ? 'Walk-in' : null)],
        ['Reason', r.reason],
        ['Approved by', r.approved_by ?? 'Not required'],
      ],
      lines: [...activeLines, ...voidedLines].map((l) => ({
        name: l.name,
        detail: `${qtyText(l.qty)} × ${formatMoney(l.price)}${l.discount > 0 ? ` · −${formatMoney(l.discount)}` : ''}${l.code ? ` · ${l.code}` : ''}`,
        amount: l.amount,
        struck: l.voided ? 'Voided earlier' : undefined,
      })),
      linesNote: `Cancelled before the POS saved the cart's items — ${r.item_count} item${r.item_count === 1 ? '' : 's'}.`,
      totals: [
        ...(activeLines.length ? [['Items', qtyText(r.units)] as [string, string]] : []),
        ...(voidedLines.length ? [['Voided before the cancel', `${voidedLines.length} line${voidedLines.length === 1 ? '' : 's'} · ${money(voidedTotal)}`] as [string, string]] : []),
      ],
      grandLabel: 'Amount cancelled',
      grand: r.amount,
      printedBy: user?.name ?? null,
      currency: user?.currency,
    });
  }

  return (
    <Drawer anchor="right" open={row !== null} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 460 } } } }}>
      {r && (
        <Stack sx={{ height: '100%' }}>
          <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', p: 2.25, borderBottom: '1px solid', borderColor: 'divider', gap: 1 }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 800, fontSize: 18 }}>Cancelled sale</Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5, flexWrap: 'wrap' }} useFlexGap>
                <Box
                  component="span"
                  sx={{ px: 0.85, py: 0.15, borderRadius: 999, fontSize: 11.5, fontWeight: 700, color: 'error.main', bgcolor: 'color-mix(in srgb, var(--mui-palette-error-main) 13%, transparent)' }}
                >
                  Not paid · no receipt
                </Box>
                <Typography variant="caption" color="text.secondary">
                  {formatDateTime(r.created_at, user?.currency)}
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
                ['Customer', r.customer_name ?? (r.lines.length ? 'Walk-in' : null)],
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

            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'block', mb: 1 }}>
              In the cart
            </Typography>
            {r.lines.length === 0 ? (
              <Alert severity="info" sx={{ mb: 2.5 }}>
                This sale was cancelled before the POS started saving the cart's items, so only its count ({r.item_count}) and amount were kept.
              </Alert>
            ) : (
              <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '12px', overflow: 'hidden', mb: 2.5 }}>
                {[...activeLines, ...voidedLines].map((l, i) => (
                  <Stack
                    key={i}
                    direction="row"
                    spacing={1.5}
                    sx={{ px: 1.5, py: 1, borderTop: i === 0 ? 0 : '1px solid', borderColor: 'divider', alignItems: 'flex-start', opacity: l.voided ? 0.6 : 1 }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, textDecoration: l.voided ? 'line-through' : 'none' }}>
                        {l.name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {qtyText(l.qty)} × {formatMoney(l.price)}
                        {l.discount > 0 ? ` · −${formatMoney(l.discount)}` : ''}
                        {l.code ? ` · ${l.code}` : ''}
                      </Typography>
                    </Box>
                    <Box sx={{ textAlign: 'right' }}>
                      {l.voided && (
                        <Typography sx={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'error.main', lineHeight: 1.2 }}>
                          Voided earlier
                        </Typography>
                      )}
                      <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', textDecoration: l.voided ? 'line-through' : 'none' }}>
                        {formatMoney(l.amount)}
                      </Typography>
                    </Box>
                  </Stack>
                ))}
              </Box>
            )}
            {r.lines_truncated && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: -1.5, mb: 2 }}>
                A very large cart — only its first lines were kept.
              </Typography>
            )}

            <Stack spacing={0.5}>
              {activeLines.length > 0 && (
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">
                    Items
                  </Typography>
                  <Typography variant="body2">{qtyText(r.units)}</Typography>
                </Stack>
              )}
              {voidedLines.length > 0 && (
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">
                    Voided before the cancel
                  </Typography>
                  <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {voidedLines.length} line{voidedLines.length === 1 ? '' : 's'} · {money(voidedLines.reduce((s, l) => s + l.amount, 0))}
                  </Typography>
                </Stack>
              )}
              <Stack direction="row" sx={{ justifyContent: 'space-between', pt: 0.5, borderTop: '1px dashed', borderColor: 'divider' }}>
                <Typography sx={{ fontWeight: 800 }}>Amount cancelled</Typography>
                <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(r.amount)}</Typography>
              </Stack>
            </Stack>
          </Box>
        </Stack>
      )}
    </Drawer>
  );
}
