import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import Alert from '@mui/material/Alert';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import CircularProgress from '@mui/material/CircularProgress';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import Button from '@mui/material/Button';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import PointOfSaleOutlinedIcon from '@mui/icons-material/PointOfSaleOutlined';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import SavingsOutlinedIcon from '@mui/icons-material/SavingsOutlined';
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
import { exportReport, num, qtyText, sumOf, type DateRange, type ReportColumn } from './reportUtils';

/** GET /reports/sales-detail — one sale. `payments` is "cash:500.00|gcash:120.00". */
interface SaleRow {
  id: number;
  invoice_number: string;
  transaction_no: string | null;
  sale_date: string;
  status: 'completed' | 'voided';
  store_name: string | null;
  store_code: string | null;
  register_name: string | null;
  cashier_name: string | null;
  customer_name: string | null;
  subtotal: string;
  discount_total: string;
  tax_total: string;
  total: string;
  change_due: string;
  units: string;
  line_count: string;
  payments: string | null;
  refunded: string;
}

/** GET /reports/sales-items — one line sold. */
interface ItemRow {
  id: number;
  sale_id: number;
  invoice_number: string;
  sale_date: string;
  status: 'completed' | 'voided';
  store_name: string | null;
  store_code: string | null;
  cashier_name: string | null;
  customer_name: string | null;
  product_id: number | null;
  product_name: string;
  product_sku: string | null;
  category_name: string;
  quantity: string;
  unit_price: string;
  discount: string;
  discount_type: string | null;
  tax_type: string | null;
  tax_amount: string;
  line_total: string;
  unit_cost: string | null;
}

/** GET /reports/payment-details — one payment, with every reference the cashier typed. */
interface PayRow {
  id: number;
  sale_id: number;
  method: string;
  amount: string;
  reference: string | null;
  reference_2: string | null;
  reference_3: string | null;
  reference_4: string | null;
  paid_at: string;
  invoice_number: string;
  sale_date: string;
  status: 'completed' | 'voided';
  customer_name: string | null;
  change_due: string;
  store_name: string | null;
  store_code: string | null;
  register_name: string | null;
  cashier_name: string | null;
}

/** A payment's references, in order, empty ones left out. */
const refsOf = (p: Pick<PayRow, 'reference' | 'reference_2' | 'reference_3' | 'reference_4'>) =>
  [p.reference, p.reference_2, p.reference_3, p.reference_4].filter((r): r is string => !!r && r.trim() !== '');

const parsePayments = (raw: string | null) =>
  (raw ?? '')
    .split('|')
    .filter(Boolean)
    .map((p) => {
      const [method, amount] = p.split(':');
      return { method, amount: num(amount) };
    });

function StatusTag({ status }: { status: 'completed' | 'voided' }) {
  const css = status === 'voided' ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-success-main)';
  return (
    <Box component="span" sx={{ px: 0.85, py: 0.15, borderRadius: 999, fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap', color: css, bgcolor: `color-mix(in srgb, ${css} 13%, transparent)` }}>
      {status === 'voided' ? 'Voided' : 'Completed'}
    </Box>
  );
}

/**
 * The detailed sales reports: every sale (one row per transaction, click
 * one for its lines) or every item sold (one row per line — the one to
 * take into a spreadsheet). Its own filters on top of the branch and
 * dates: search, cashier, payment method and status.
 */
export function SalesDetailReport({
  kind,
  title,
  stores,
  storeId,
  range,
  onRangeChange,
  methodName,
}: {
  kind: 'sales' | 'items' | 'payments';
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
  const money = (v: unknown) => `${symbol}${formatMoney(num(v))}`;
  const multiStore = stores.length > 1 && !storeId;

  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  // Reference-number search (payments only): approval code, trace no., last 4 digits…
  const [refSearch, setRefSearch] = useState('');
  const [ref, setRef] = useState('');
  const [cashierId, setCashierId] = useState('');
  const [method, setMethod] = useState('');
  const [status, setStatus] = useState('completed');
  const [cashiers, setCashiers] = useState<AdminUser[]>([]);
  const [methodCodes, setMethodCodes] = useState<string[]>([]);
  const [rows, setRows] = useState<unknown[]>([]);
  const [loading, setLoading] = useState(true);
  const [truncated, setTruncated] = useState(false);
  const [openSale, setOpenSale] = useState<SaleRow | null>(null);

  useEffect(() => {
    // Only people who ring up sales (not baggers or admins) — and no users.view needed.
    api.get<AdminUser[]>(`/reports/cashiers${storeId ? `?store_id=${storeId}` : ''}`).then(setCashiers).catch(() => setCashiers([]));
    api
      .get<{ code: string }[]>('/payment-methods?per_page=50')
      .then((m) => setMethodCodes(m.map((x) => x.code.toLowerCase())))
      .catch(() => setMethodCodes(['cash']));
  }, [storeId]);

  // Search waits for a pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    const t = setTimeout(() => setRef(refSearch.trim()), 300);
    return () => clearTimeout(t);
  }, [refSearch]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (storeId) p.set('store_id', storeId);
    if (range.from) p.set('from', range.from);
    if (range.to) p.set('to', range.to);
    if (cashierId) p.set('cashier_id', cashierId);
    if (method) p.set('method', method);
    if (status) p.set('status', status);
    if (q) p.set('q', q);
    if (ref && kind === 'payments') p.set('ref', ref);
    return p.toString();
  }, [storeId, range, cashierId, method, status, q, ref, kind]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    api
      .getPaged<unknown>(`/reports/${kind === 'sales' ? 'sales-detail' : kind === 'payments' ? 'payment-details' : 'sales-items'}?${query}`)
      .then((r) => {
        if (!live) return;
        setRows(r.data);
        setTruncated(Boolean((r.meta as unknown as { truncated?: boolean } | undefined)?.truncated));
      })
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
  }, [kind, query]);

  const view = useMemo(() => {
    if (kind === 'sales') {
      const r = rows as SaleRow[];
      const completed = r.filter((x) => x.status === 'completed');
      const net = sumOf(completed, (x) => x.total);
      const refunded = sumOf(r, (x) => x.refunded);
      const columns: ReportColumn<SaleRow>[] = [
        {
          key: 'sale_date',
          label: 'Date & time',
          value: (x) => formatDateTime(x.sale_date, currency),
          render: (x) => <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(x.sale_date, currency)}</Typography>,
        },
        {
          key: 'invoice_number',
          label: 'Invoice',
          value: (x) => x.invoice_number,
          render: (x) => (
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                {x.invoice_number}
              </Typography>
              {x.transaction_no && (
                <Typography variant="caption" color="text.secondary">
                  Txn {x.transaction_no}
                </Typography>
              )}
            </Box>
          ),
        },
        ...(multiStore
          ? [{ key: 'store', label: 'Branch', value: (x: SaleRow) => [x.store_name, x.register_name].filter(Boolean).join(' · ') } as ReportColumn<SaleRow>]
          : [{ key: 'register_name', label: 'Terminal', value: (x: SaleRow) => x.register_name ?? '' } as ReportColumn<SaleRow>]),
        { key: 'cashier_name', label: 'Cashier', value: (x) => x.cashier_name ?? '' },
        { key: 'customer_name', label: 'Customer', value: (x) => x.customer_name ?? '' },
        { key: 'units', label: 'Items', kind: 'number' },
        { key: 'subtotal', label: 'Subtotal', kind: 'money' },
        { key: 'discount_total', label: 'Discount', kind: 'money' },
        { key: 'tax_total', label: 'VAT', kind: 'money' },
        { key: 'total', label: 'Total', kind: 'money', render: (x) => <b>{formatMoney(num(x.total))}</b> },
        {
          key: 'payments',
          label: 'Paid by',
          value: (x) => parsePayments(x.payments).map((p) => `${methodName(p.method)} ${formatMoney(p.amount)}`).join(' + '),
          render: (x) => (
            <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
              {parsePayments(x.payments)
                .map((p) => methodName(p.method))
                .join(' + ') || '—'}
            </Typography>
          ),
        },
        {
          key: 'refunded',
          label: 'Refunded',
          kind: 'money',
          render: (x) => (num(x.refunded) > 0 ? <Typography component="span" sx={{ fontWeight: 700, color: 'warning.main' }}>{formatMoney(num(x.refunded))}</Typography> : '—'),
        },
        { key: 'status', label: 'Status', value: (x) => (x.status === 'voided' ? 'Voided' : 'Completed'), render: (x) => <StatusTag status={x.status} /> },
      ];
      return {
        columns: columns as ReportColumn<unknown>[],
        totals: {
          units: sumOf(r, (x) => x.units),
          subtotal: sumOf(r, (x) => x.subtotal),
          discount_total: sumOf(r, (x) => x.discount_total),
          tax_total: sumOf(r, (x) => x.tax_total),
          total: sumOf(r, (x) => x.total),
          refunded,
        },
        rowKey: (x: unknown) => (x as SaleRow).id,
        cards: [
          { icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Transactions', value: r.length.toLocaleString(), caption: r.length - completed.length > 0 ? `${r.length - completed.length} voided` : 'All completed' },
          { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Net sales', value: money(net), caption: 'Completed sales' },
          { icon: <ShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Average sale', value: completed.length ? money(net / completed.length) : '—', caption: `${qtyText(sumOf(completed, (x) => x.units))} items sold` },
          { icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Refunded', value: money(refunded), caption: refunded > 0 ? `After refunds ${money(net - refunded)}` : 'Nothing refunded' },
        ],
        empty: 'No sales match these filters.',
      };
    }

    if (kind === 'payments') {
      const r = rows as PayRow[];
      const completed = r.filter((x) => x.status === 'completed');
      const withRefs = r.filter((x) => refsOf(x).length > 0);
      const nonCash = completed.filter((x) => x.method !== 'cash');
      const columns: ReportColumn<PayRow>[] = [
        {
          key: 'sale_date',
          label: 'Date & time',
          value: (x) => formatDateTime(x.paid_at ?? x.sale_date, currency),
          render: (x) => <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(x.paid_at ?? x.sale_date, currency)}</Typography>,
        },
        { key: 'invoice_number', label: 'Invoice', render: (x) => <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{x.invoice_number}</Typography> },
        ...(multiStore
          ? [{ key: 'store', label: 'Branch', value: (x: PayRow) => [x.store_name, x.register_name].filter(Boolean).join(' · ') } as ReportColumn<PayRow>]
          : [{ key: 'register_name', label: 'Terminal', value: (x: PayRow) => x.register_name ?? '' } as ReportColumn<PayRow>]),
        { key: 'cashier_name', label: 'Cashier', value: (x) => x.cashier_name ?? '' },
        { key: 'method', label: 'Method', value: (x) => methodName(x.method), render: (x) => <b>{methodName(x.method)}</b> },
        { key: 'amount', label: 'Amount', kind: 'money', render: (x) => <b>{formatMoney(num(x.amount))}</b> },
        {
          key: 'refs',
          label: 'Reference nos.',
          value: (x) => refsOf(x).join(' · '),
          render: (x) =>
            refsOf(x).length ? (
              <Typography variant="body2" sx={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12.5, whiteSpace: 'nowrap' }}>
                {refsOf(x).join(' · ')}
              </Typography>
            ) : (
              <Typography component="span" variant="body2" color="text.disabled">
                —
              </Typography>
            ),
        },
        { key: 'status', label: 'Status', value: (x) => (x.status === 'voided' ? 'Voided' : 'Completed'), render: (x) => <StatusTag status={x.status} /> },
      ];
      return {
        columns: columns as ReportColumn<unknown>[],
        // The spreadsheet gets each reference in its own column, ready to match against a bank statement.
        exportExtra: [
          { key: 'reference', label: 'Reference 1', value: (x: unknown) => (x as PayRow).reference ?? '' },
          { key: 'reference_2', label: 'Reference 2', value: (x: unknown) => (x as PayRow).reference_2 ?? '' },
          { key: 'reference_3', label: 'Reference 3', value: (x: unknown) => (x as PayRow).reference_3 ?? '' },
          { key: 'reference_4', label: 'Reference 4', value: (x: unknown) => (x as PayRow).reference_4 ?? '' },
          { key: 'customer_name', label: 'Customer', value: (x: unknown) => (x as PayRow).customer_name ?? '' },
        ] as ReportColumn<unknown>[],
        totals: { amount: sumOf(r, (x) => x.amount) },
        rowKey: (x: unknown) => (x as PayRow).id,
        cards: [
          { icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Payments', value: r.length.toLocaleString(), caption: `${new Set(r.map((x) => x.sale_id)).size.toLocaleString()} sales` },
          { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Collected', value: money(sumOf(completed, (x) => x.amount)), caption: 'Completed sales, before change' },
          { icon: <ShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Non-cash', value: money(sumOf(nonCash, (x) => x.amount)), caption: `${nonCash.length} payment${nonCash.length === 1 ? '' : 's'}` },
          { icon: <SavingsOutlinedIcon sx={{ fontSize: 18 }} />, label: 'With references', value: withRefs.length.toLocaleString(), caption: nonCash.length ? `${nonCash.filter((x) => refsOf(x).length === 0).length} non-cash without one` : ' ' },
        ],
        empty: 'No payments match these filters.',
      };
    }

    const r = rows as ItemRow[];
    const lineCost = (x: ItemRow) => (x.unit_cost === null ? null : num(x.unit_cost) * num(x.quantity));
    const net = sumOf(r, (x) => num(x.line_total) - num(x.tax_amount));
    const cost = sumOf(r, (x) => lineCost(x) ?? 0);
    const columns: ReportColumn<ItemRow>[] = [
      { key: 'sale_date', label: 'Date & time', value: (x) => formatDateTime(x.sale_date, currency), render: (x) => <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(x.sale_date, currency)}</Typography> },
      { key: 'invoice_number', label: 'Invoice', render: (x) => <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{x.invoice_number}</Typography> },
      {
        key: 'product_name',
        label: 'Product',
        value: (x) => x.product_name,
        render: (x) => (
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {x.product_name}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {[x.product_sku, x.category_name].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        ),
      },
      { key: 'quantity', label: 'Qty', kind: 'number' },
      { key: 'unit_price', label: 'Price', kind: 'money' },
      {
        key: 'discount',
        label: 'Discount',
        kind: 'money',
        render: (x) => (num(x.discount) > 0 ? <Typography component="span" sx={{ color: 'success.main', fontWeight: 600 }}>-{formatMoney(num(x.discount))}</Typography> : '—'),
      },
      { key: 'tax_amount', label: 'VAT', kind: 'money' },
      { key: 'line_total', label: 'Line total', kind: 'money', render: (x) => <b>{formatMoney(num(x.line_total))}</b> },
      { key: 'cost', label: 'Cost', kind: 'money', value: (x) => lineCost(x) ?? '' },
      { key: 'status', label: 'Status', value: (x) => (x.status === 'voided' ? 'Voided' : 'Completed'), render: (x) => <StatusTag status={x.status} /> },
    ];
    return {
      columns: columns as ReportColumn<unknown>[],
      exportExtra: [
        { key: 'product_sku', label: 'SKU', value: (x: unknown) => (x as ItemRow).product_sku ?? '' },
        { key: 'category_name', label: 'Category' },
        { key: 'discount_type', label: 'Discount type', value: (x: unknown) => (x as ItemRow).discount_type ?? '' },
        { key: 'store_name', label: 'Branch', value: (x: unknown) => (x as ItemRow).store_name ?? '' },
        { key: 'cashier_name', label: 'Cashier', value: (x: unknown) => (x as ItemRow).cashier_name ?? '' },
        { key: 'customer_name', label: 'Customer', value: (x: unknown) => (x as ItemRow).customer_name ?? '' },
      ] as ReportColumn<unknown>[],
      totals: { quantity: sumOf(r, (x) => x.quantity), discount: sumOf(r, (x) => x.discount), tax_amount: sumOf(r, (x) => x.tax_amount), line_total: sumOf(r, (x) => x.line_total), cost },
      rowKey: (x: unknown) => (x as ItemRow).id,
      cards: [
        { icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Lines', value: r.length.toLocaleString(), caption: `${new Set(r.map((x) => x.sale_id)).size.toLocaleString()} sales` },
        { icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />, label: 'Items sold', value: qtyText(sumOf(r, (x) => x.quantity)), caption: `${new Set(r.map((x) => x.product_id ?? x.product_name)).size.toLocaleString()} different products` },
        { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Sales', value: money(sumOf(r, (x) => x.line_total)), caption: `${money(net)} before VAT` },
        { icon: <SavingsOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Gross profit', value: money(net - cost), caption: net > 0 ? `${(((net - cost) / net) * 100).toFixed(1)}% margin` : ' ' },
      ],
      empty: 'No items sold match these filters.',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, rows, currency, multiStore, methodName]);

  /** From a payment row, open the sale it paid for (the same panel as "Every sale"). */
  function openPaymentSale(p: PayRow) {
    api
      .getPaged<SaleRow>(`/reports/sales-detail?sale_id=${p.sale_id}&status=all`)
      .then((r) => r.data[0] && setOpenSale(r.data[0]))
      .catch(() => notify('Could not open that sale', 'error'));
  }

  async function onExport(format: 'xlsx' | 'csv' | 'pdf') {
    try {
      const extra = 'exportExtra' in view ? (view.exportExtra as ReportColumn<unknown>[]) : [];
      const storeName = stores.find((s) => String(s.id) === storeId)?.name;
      await exportReport(format, {
        title,
        subtitle: storeName ?? 'All branches',
        range,
        filters: [
          cashierId ? `Cashier: ${cashiers.find((c) => String(c.id) === cashierId)?.name ?? cashierId}` : '',
          method ? `Paid by: ${methodName(method)}` : '',
          status === 'all' ? 'Completed and voided' : status === 'voided' ? 'Voided only' : '',
          q ? `Search: "${q}"` : '',
          ref && kind === 'payments' ? `Reference: "${ref}"` : '',
        ].filter(Boolean),
        stats: view.cards.map((c) => ({ label: c.label, value: c.value })),
        // The spreadsheet gets every column; the printout keeps to what fits a page.
        columns: format === 'pdf' ? view.columns : [view.columns[0], view.columns[1], ...extra, ...view.columns.slice(2)],
        rows,
        totals: view.totals as Partial<Record<string, string | number>>,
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
          <PrintButton onPrint={() => onExport('pdf')} disabled={loading || rows.length === 0} />
          <ExportButton onExport={onExport} disabled={loading || rows.length === 0} />
        </Stack>
      </Stack>

      <Stack direction="row" spacing={1.5} sx={{ mb: 2, flexWrap: 'wrap', alignItems: 'flex-end' }} useFlexGap>
        <TextField
          size="small"
          placeholder={kind === 'sales' ? 'Search invoice, transaction or customer' : 'Search invoice or customer'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ minWidth: 260, flex: { xs: 1, md: 'none' } }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
        />
        {kind === 'payments' && (
          <TextField
            size="small"
            placeholder="Reference no. (approval code, trace no.…)"
            value={refSearch}
            onChange={(e) => setRefSearch(e.target.value)}
            sx={{ minWidth: 280, flex: { xs: 1, md: 'none' } }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          />
        )}
        {cashiers.length > 0 && (
          <InlineSelectFilter
            label="Cashier"
            value={cashierId}
            onChange={setCashierId}
            minWidth={170}
            options={[{ value: '', label: 'All cashiers' }, ...cashiers.map((c) => ({ value: String(c.id), label: c.name }))]}
          />
        )}
        <InlineSelectFilter
          label="Paid by"
          value={method}
          onChange={setMethod}
          minWidth={150}
          options={[{ value: '', label: 'Any method' }, ...[...new Set(['cash', ...methodCodes, 'charge'])].map((m) => ({ value: m, label: methodName(m) }))]}
        />
        <InlineSelectFilter
          label="Status"
          value={status}
          onChange={setStatus}
          minWidth={150}
          options={[
            { value: 'completed', label: 'Completed' },
            { value: 'voided', label: 'Voided' },
            { value: 'all', label: 'Completed + voided' },
          ]}
        />
      </Stack>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, gap: 1.5, mb: 2.5 }}>
        {view.cards.map((c) => (
          <MetricCard key={c.label} icon={c.icon} label={c.label} value={loading ? '–' : c.value} caption={loading ? undefined : c.caption} />
        ))}
      </Box>

      {truncated && !loading && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Showing the latest {rows.length.toLocaleString()} {kind === 'sales' ? 'sales' : kind === 'payments' ? 'payments' : 'lines'} only — narrow the dates or add a filter to see the rest.
        </Alert>
      )}
      {kind !== 'items' && rows.length > 0 && !loading && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          {kind === 'payments' ? 'Click a payment to see the sale it paid for.' : 'Click a sale to see what was on it.'}
        </Typography>
      )}

      <ReportTable<unknown>
        columns={view.columns}
        rows={rows}
        rowKey={view.rowKey as (row: unknown, i: number) => string | number}
        loading={loading}
        totals={view.totals as Partial<Record<string, number>>}
        emptyLabel={view.empty}
        onRowClick={kind === 'sales' ? (row) => setOpenSale(row as SaleRow) : kind === 'payments' ? (row) => openPaymentSale(row as PayRow) : undefined}
      />

      <SaleLinesDrawer sale={openSale} onClose={() => setOpenSale(null)} money={money} methodName={methodName} />
    </>
  );
}

/** One sale, opened from the detail report: its lines, totals and how it was paid. */
function SaleLinesDrawer({ sale, onClose, money, methodName }: { sale: SaleRow | null; onClose: () => void; money: (v: unknown) => string; methodName: (c: string) => string }) {
  const { user } = useAuth();
  const [lines, setLines] = useState<ItemRow[] | null>(null);
  const [pays, setPays] = useState<PayRow[]>([]);

  useEffect(() => {
    if (!sale) return;
    setLines(null);
    setPays([]);
    // Each payment with its reference numbers (the summary row only carries method:amount).
    api
      .get<PayRow[]>(`/reports/payment-details?sale_id=${sale.id}&status=all`)
      .then(setPays)
      .catch(() => setPays([]));
    api
      .get<ItemRow[]>(`/reports/sales-items?sale_id=${sale.id}&status=all`)
      .then(setLines)
      .catch(() => setLines([]));
  }, [sale]);

  const s = sale;

  function print() {
    if (!s || !lines) return;
    printTransaction({
      title: s.invoice_number,
      status: s.status === 'voided' ? 'Voided' : 'Completed',
      statusTone: s.status === 'voided' ? 'bad' : 'ok',
      date: formatDateTime(s.sale_date, user?.currency),
      info: [
        ['Branch', [s.store_name, s.store_code ? `(${s.store_code})` : null].filter(Boolean).join(' ')],
        ['Terminal', s.register_name],
        ['Cashier', s.cashier_name],
        ['Customer', s.customer_name ?? 'Walk-in'],
        ['Transaction no.', s.transaction_no],
      ],
      lines: lines.map((l) => ({
        name: l.product_name,
        detail: `${qtyText(l.quantity)} × ${formatMoney(num(l.unit_price))}${num(l.discount) > 0 ? ` · −${formatMoney(num(l.discount))}${l.discount_type ? ` (${l.discount_type.replace(/_/g, ' ')})` : ''}` : ''}${l.product_sku ? ` · ${l.product_sku}` : ''}`,
        amount: num(l.line_total),
      })),
      totals: [
        ['Subtotal', money(s.subtotal)],
        ['Discount', num(s.discount_total) > 0 ? `−${money(s.discount_total)}` : money(0)],
        ['VAT', money(s.tax_total)],
      ],
      grandLabel: 'Total',
      grand: num(s.total),
      after: [
        ...parsePayments(s.payments).map((p) => [`Paid · ${methodName(p.method)}`, money(p.amount)] as [string, string]),
        ...(num(s.change_due) > 0 ? [['Change', money(s.change_due)] as [string, string]] : []),
        ...(num(s.refunded) > 0 ? [['Refunded since', `−${money(s.refunded)}`] as [string, string]] : []),
      ],
      printedBy: user?.name ?? null,
      currency: user?.currency,
    });
  }

  return (
    <Drawer anchor="right" open={sale !== null} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 460 } } } }}>
      {s && (
        <Stack sx={{ height: '100%' }}>
          <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', p: 2.25, borderBottom: '1px solid', borderColor: 'divider', gap: 1 }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 800, fontSize: 18 }}>{s.invoice_number}</Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5, flexWrap: 'wrap' }} useFlexGap>
                <StatusTag status={s.status} />
                <Typography variant="caption" color="text.secondary">
                  {formatDateTime(s.sale_date, user?.currency)}
                </Typography>
              </Stack>
            </Box>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexShrink: 0 }}>
              <Button size="small" variant="outlined" startIcon={<PrintOutlinedIcon />} disabled={lines === null} onClick={print}>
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
                ['Branch', [s.store_name, s.store_code ? `(${s.store_code})` : null].filter(Boolean).join(' ')],
                ['Terminal', s.register_name],
                ['Cashier', s.cashier_name],
                ['Customer', s.customer_name ?? 'Walk-in'],
                ['Transaction no.', s.transaction_no],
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
              Items
            </Typography>
            {lines === null ? (
              <CircularProgress size={20} />
            ) : (
              <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '12px', overflow: 'hidden', mb: 2.5 }}>
                {lines.map((l, i) => (
                  <Stack key={l.id} direction="row" spacing={1.5} sx={{ px: 1.5, py: 1, borderTop: i === 0 ? 0 : '1px solid', borderColor: 'divider', alignItems: 'flex-start' }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {l.product_name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {qtyText(l.quantity)} × {formatMoney(num(l.unit_price))}
                        {num(l.discount) > 0 ? ` · −${formatMoney(num(l.discount))}${l.discount_type ? ` (${l.discount_type.replace(/_/g, ' ')})` : ''}` : ''}
                      </Typography>
                    </Box>
                    <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                      {formatMoney(num(l.line_total))}
                    </Typography>
                  </Stack>
                ))}
              </Box>
            )}

            <Stack spacing={0.5}>
              {[
                ['Subtotal', money(s.subtotal)],
                ['Discount', num(s.discount_total) > 0 ? `−${money(s.discount_total)}` : money(0)],
                ['VAT', money(s.tax_total)],
              ].map(([k, v]) => (
                <Stack key={k} direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">
                    {k}
                  </Typography>
                  <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {v}
                  </Typography>
                </Stack>
              ))}
              <Stack direction="row" sx={{ justifyContent: 'space-between', pt: 0.5, borderTop: '1px dashed', borderColor: 'divider' }}>
                <Typography sx={{ fontWeight: 800 }}>Total</Typography>
                <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(s.total)}</Typography>
              </Stack>
              {(pays.length ? pays.map((p) => ({ method: p.method, amount: num(p.amount), refs: refsOf(p) })) : parsePayments(s.payments).map((p) => ({ ...p, refs: [] as string[] }))).map((p, i) => (
                <Box key={i}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                    <Typography variant="body2" color="text.secondary">
                      Paid · {methodName(p.method)}
                    </Typography>
                    <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {money(p.amount)}
                    </Typography>
                  </Stack>
                  {p.refs.length > 0 && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', pl: 1.5, fontFamily: 'ui-monospace, Consolas, monospace' }}>
                      Ref {p.refs.join(' · ')}
                    </Typography>
                  )}
                </Box>
              ))}
              {num(s.change_due) > 0 && (
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">
                    Change
                  </Typography>
                  <Typography variant="body2">{money(s.change_due)}</Typography>
                </Stack>
              )}
              {num(s.refunded) > 0 && (
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2" sx={{ color: 'warning.main', fontWeight: 700 }}>
                    Refunded since
                  </Typography>
                  <Typography variant="body2" sx={{ color: 'warning.main', fontWeight: 700 }}>
                    −{money(s.refunded)}
                  </Typography>
                </Stack>
              )}
            </Stack>
          </Box>
        </Stack>
      )}
    </Drawer>
  );
}
