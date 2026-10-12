import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type { CashVarianceRow, LoyaltyPointsReport, ReceivableRow, Store, VoidLogRow, VoidSummaryRow } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { formatMoney } from '../../pos/format';
import { currencySymbol, formatDate, formatDateTime } from '../../regional';
import { MetricCard } from '../SummaryCards';
import { ReportTable } from './ReportTable';
import { DateRangeBar, ExportButton, ReportHeader, ReportPicker, type ReportOption } from './ReportKit';
import { defaultRange, exportReport, num, sumOf, type DateRange, type ReportColumn } from './reportUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import BalanceOutlinedIcon from '@mui/icons-material/BalanceOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import LoyaltyOutlinedIcon from '@mui/icons-material/LoyaltyOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import TrendingDownOutlinedIcon from '@mui/icons-material/TrendingDownOutlined';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import PeopleOutlineOutlinedIcon from '@mui/icons-material/PeopleOutlineOutlined';
import StarOutlineOutlinedIcon from '@mui/icons-material/StarOutlineOutlined';

type ReportType = 'voids' | 'void-log' | 'cash-variance' | 'receivables' | 'loyalty';

const GROUPS: { label: string; options: ReportOption<ReportType>[] }[] = [
  {
    label: 'Cashiers',
    options: [
      { value: 'voids', label: 'Voids & reprints', icon: <BlockOutlinedIcon /> },
      { value: 'void-log', label: 'Void log', icon: <ListAltOutlinedIcon /> },
      { value: 'cash-variance', label: 'Cash short / over', icon: <BalanceOutlinedIcon /> },
    ],
  },
  {
    label: 'Customers',
    options: [
      { value: 'receivables', label: 'Receivables aging', icon: <AccountBalanceWalletOutlinedIcon /> },
      { value: 'loyalty', label: 'Loyalty points', icon: <LoyaltyOutlinedIcon /> },
    ],
  },
];

const INFO: Record<ReportType, { title: string; description: string }> = {
  voids: { title: 'Voids & reprints by cashier', description: 'Items voided, sales cancelled or voided, and receipts reprinted — beside what each cashier sold.' },
  'void-log': { title: 'Void log', description: 'Every void, newest first: what, how much, why, and who approved it.' },
  'cash-variance': { title: 'Cash short / over by cashier', description: 'How often each cashier’s drawer count came out short or over, across all their shifts.' },
  receivables: { title: 'Receivables aging', description: 'Everyone who owes, how much, and how long it has been owed — your collection list.' },
  loyalty: { title: 'Loyalty points', description: 'Points customers earned and used in the period, and what they still hold.' },
};

const ENDPOINT: Record<ReportType, string> = {
  voids: '/reports/void-summary',
  'void-log': '/reports/void-log',
  'cash-variance': '/reports/cash-variance',
  receivables: '/reports/receivables',
  loyalty: '/reports/loyalty-points',
};

/** Reports about the whole company — utang and points belong to the customer, not a branch. */
const COMPANY_WIDE: ReportType[] = ['receivables', 'loyalty'];
const UNDATED: ReportType[] = ['receivables'];

const VOID_KIND: Record<VoidLogRow['action'], string> = { 'item-void': 'Item void', 'cart-void': 'Cancelled sale', void: 'Voided sale' };

/** Reports about people: cashiers' voids and drawer counts, and what customers owe and hold. */
export function PeopleReportsScreen() {
  const { user } = useAuth();
  const notify = useSnackbar();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const money = (v: unknown) => `${symbol}${formatMoney(num(v))}`;
  const signed = (v: unknown) => (num(v) > 0 ? `+${money(v)}` : money(v));

  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState('');
  const [range, setRange] = useState<DateRange>(defaultRange);
  const [reportType, setReportType] = useState<ReportType>('voids');
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<unknown[]>([]);
  const [loyalty, setLoyalty] = useState<LoyaltyPointsReport | null>(null);

  useEffect(() => {
    api.get<Store[]>('/stores?per_page=100').then(setStores).catch(() => setStores([]));
  }, []);

  useEffect(() => {
    const q = new URLSearchParams();
    if (storeId && !COMPANY_WIDE.includes(reportType)) q.set('store_id', storeId);
    if (!UNDATED.includes(reportType)) {
      if (range.from) q.set('from', range.from);
      if (range.to) q.set('to', range.to);
    }
    let cancelled = false;
    setLoading(true);
    setRows([]);
    setLoyalty(null);
    const done = () => !cancelled && setLoading(false);
    if (reportType === 'loyalty') {
      api
        .get<LoyaltyPointsReport>(`${ENDPOINT.loyalty}?${q.toString()}`)
        .then((r) => {
          if (cancelled) return;
          setLoyalty(r);
          setRows(r.rows);
        })
        .catch(() => undefined)
        .finally(done);
    } else {
      api
        .get<unknown[]>(`${ENDPOINT[reportType]}?${q.toString()}`)
        .then((r) => !cancelled && setRows(r))
        .catch(() => undefined)
        .finally(done);
    }
    return () => {
      cancelled = true;
    };
  }, [storeId, range, reportType]);

  function changeReport(next: ReportType) {
    setRows([]);
    setLoyalty(null);
    setReportType(next);
  }

  const storeName = stores.find((s) => String(s.id) === storeId)?.name;
  const subtitle = COMPANY_WIDE.includes(reportType) ? 'All branches' : (storeName ?? 'All branches');
  const info = INFO[reportType];

  const view = useMemo(() => {
    switch (reportType) {
      case 'voids': {
        const r = rows as VoidSummaryRow[];
        const total = sumOf(r, (x) => x.void_total);
        const sold = sumOf(r, (x) => x.sales_total);
        const rate = (x: VoidSummaryRow) => (x.sales_total > 0 ? (x.void_total / x.sales_total) * 100 : null);
        const top = r[0];
        return {
          columns: [
            { key: 'cashier_name', label: 'Cashier', value: (x: VoidSummaryRow) => x.cashier_name ?? `#${x.user_id}`, render: (x: VoidSummaryRow) => <b>{x.cashier_name ?? `#${x.user_id}`}</b> },
            { key: 'sales_total', label: 'Sold', kind: 'money' },
            { key: 'item_voids', label: 'Item voids', kind: 'number', render: (x: VoidSummaryRow) => (x.item_voids ? `${x.item_voids} · ${formatMoney(x.item_void_amount)}` : '—') },
            { key: 'cancels', label: 'Cancelled sales', kind: 'number', render: (x: VoidSummaryRow) => (x.cancels ? `${x.cancels} · ${formatMoney(x.cancel_amount)}` : '—') },
            { key: 'sale_voids', label: 'Voided sales', kind: 'number', render: (x: VoidSummaryRow) => (x.sale_voids ? `${x.sale_voids} · ${formatMoney(x.sale_void_amount)}` : '—') },
            { key: 'reprints', label: 'Reprints', kind: 'number' },
            { key: 'void_total', label: 'Voided total', kind: 'money', render: (x: VoidSummaryRow) => <b>{formatMoney(x.void_total)}</b> },
            {
              key: 'rate',
              label: 'Of sales',
              align: 'right',
              value: (x: VoidSummaryRow) => {
                const v = rate(x);
                return v === null ? '' : `${v.toFixed(1)}%`;
              },
              render: (x: VoidSummaryRow) => {
                const v = rate(x);
                return (
                  <Typography component="span" sx={{ fontWeight: 700, color: v === null ? 'text.disabled' : v >= 5 ? 'error.main' : v >= 2 ? 'warning.main' : 'text.primary' }}>
                    {v === null ? '—' : `${v.toFixed(1)}%`}
                  </Typography>
                );
              },
            },
          ] as ReportColumn<unknown>[],
          exportExtra: [
            { key: 'item_void_amount', label: 'Item voids (₱)', kind: 'money' },
            { key: 'cancel_amount', label: 'Cancelled (₱)', kind: 'money' },
            { key: 'sale_void_amount', label: 'Voided sales (₱)', kind: 'money' },
            { key: 'approved', label: 'Supervisor-approved', kind: 'number' },
          ] as ReportColumn<unknown>[],
          totals: {
            sales_total: sold,
            item_voids: sumOf(r, (x) => x.item_voids),
            cancels: sumOf(r, (x) => x.cancels),
            sale_voids: sumOf(r, (x) => x.sale_voids),
            reprints: sumOf(r, (x) => x.reprints),
            void_total: total,
          },
          rowKey: (x: unknown) => (x as VoidSummaryRow).user_id,
          cards: [
            { icon: <BlockOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Voided', value: money(total), caption: sold > 0 ? `${((total / sold) * 100).toFixed(1)}% of ${money(sold)} sold` : 'In the period' },
            { icon: <WarningAmberOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Most voids', value: top && top.void_total > 0 ? (top.cashier_name ?? '—') : '—', caption: top && top.void_total > 0 ? money(top.void_total) : ' ' },
            { icon: <PrintOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Reprints', value: sumOf(r, (x) => x.reprints).toLocaleString(), caption: 'Receipts printed again' },
          ],
          empty: 'No voids or reprints in this period.',
        };
      }
      case 'void-log': {
        const r = rows as VoidLogRow[];
        return {
          columns: [
            { key: 'created_at', label: 'When', value: (x: VoidLogRow) => formatDateTime(x.created_at, currency) },
            { key: 'action', label: 'What', value: (x: VoidLogRow) => VOID_KIND[x.action], render: (x: VoidLogRow) => <b>{VOID_KIND[x.action]}</b> },
            { key: 'entity_label', label: 'Item / sale', value: (x: VoidLogRow) => x.invoice_number ?? x.entity_label ?? '' },
            { key: 'cashier_name', label: 'Cashier', value: (x: VoidLogRow) => x.cashier_name ?? '' },
            {
              key: 'approved_by',
              label: 'Approved by',
              value: (x: VoidLogRow) => x.approved_by ?? '',
              render: (x: VoidLogRow) => x.approved_by ?? <Typography variant="body2" color="text.disabled">No approval</Typography>,
            },
            { key: 'reason', label: 'Reason', value: (x: VoidLogRow) => x.reason ?? '' },
            { key: 'amount', label: 'Amount', kind: 'money', render: (x: VoidLogRow) => <b>{formatMoney(num(x.amount))}</b> },
          ] as ReportColumn<unknown>[],
          totals: { amount: sumOf(r, (x) => x.amount) },
          rowKey: (x: unknown) => (x as VoidLogRow).id,
          cards: [
            { icon: <ListAltOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Voids', value: r.length.toLocaleString(), caption: r.length === 500 ? 'Latest 500 shown' : 'In the period' },
            { icon: <BlockOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Amount', value: money(sumOf(r, (x) => x.amount)), caption: 'Taken off sales' },
            { icon: <WarningAmberOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Without approval', value: r.filter((x) => !x.approved_by).length.toLocaleString(), caption: 'Done by the cashier alone' },
          ],
          empty: 'No voids in this period.',
        };
      }
      case 'cash-variance': {
        const r = rows as CashVarianceRow[];
        const short = sumOf(r, (x) => x.short_total);
        const over = sumOf(r, (x) => x.over_total);
        const worst = [...r].sort((a, b) => num(a.short_total) - num(b.short_total))[0];
        return {
          columns: [
            { key: 'cashier_name', label: 'Cashier', value: (x: CashVarianceRow) => x.cashier_name ?? `#${x.user_id}`, render: (x: CashVarianceRow) => <b>{x.cashier_name ?? `#${x.user_id}`}</b> },
            { key: 'shifts', label: 'Shifts', kind: 'number' },
            {
              key: 'short_total',
              label: 'Short',
              kind: 'money',
              render: (x: CashVarianceRow) =>
                num(x.short_count) > 0 ? (
                  <Typography component="span" sx={{ fontWeight: 700, color: 'error.main' }}>
                    {formatMoney(num(x.short_total))} ({num(x.short_count)}×)
                  </Typography>
                ) : (
                  '—'
                ),
            },
            {
              key: 'over_total',
              label: 'Over',
              kind: 'money',
              render: (x: CashVarianceRow) =>
                num(x.over_count) > 0 ? (
                  <Typography component="span" sx={{ fontWeight: 700, color: 'warning.main' }}>
                    +{formatMoney(num(x.over_total))} ({num(x.over_count)}×)
                  </Typography>
                ) : (
                  '—'
                ),
            },
            { key: 'worst_short', label: 'Biggest short', kind: 'money', value: (x: CashVarianceRow) => Math.min(0, num(x.worst_short)) },
            {
              key: 'net',
              label: 'Net',
              kind: 'money',
              render: (x: CashVarianceRow) => (
                <Typography component="span" sx={{ fontWeight: 800, color: num(x.net) < 0 ? 'error.main' : num(x.net) > 0 ? 'warning.main' : 'text.primary' }}>
                  {num(x.net) > 0 ? '+' : ''}
                  {formatMoney(num(x.net))}
                </Typography>
              ),
            },
          ] as ReportColumn<unknown>[],
          exportExtra: [
            { key: 'short_count', label: 'Times short', kind: 'number' },
            { key: 'over_count', label: 'Times over', kind: 'number' },
          ] as ReportColumn<unknown>[],
          totals: { shifts: sumOf(r, (x) => x.shifts), short_total: short, over_total: over, net: short + over },
          rowKey: (x: unknown) => (x as CashVarianceRow).user_id,
          cards: [
            { icon: <TrendingDownOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Total short', value: money(short), caption: `${sumOf(r, (x) => x.short_count)} shift${sumOf(r, (x) => x.short_count) === 1 ? '' : 's'}` },
            { icon: <TrendingUpOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Total over', value: signed(over), caption: `${sumOf(r, (x) => x.over_count)} shift${sumOf(r, (x) => x.over_count) === 1 ? '' : 's'}` },
            { icon: <WarningAmberOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Most short', value: worst && num(worst.short_total) < 0 ? (worst.cashier_name ?? '—') : '—', caption: worst && num(worst.short_total) < 0 ? money(worst.short_total) : 'Nobody came up short' },
          ],
          empty: 'No drawers were closed in this period.',
        };
      }
      case 'receivables': {
        const r = rows as ReceivableRow[];
        const total = sumOf(r, (x) => x.balance);
        const old = sumOf(r, (x) => x.days_61_90) + sumOf(r, (x) => x.over_90);
        const aged = (key: 'current' | 'days_31_60' | 'days_61_90' | 'over_90', color?: string) => ({
          key,
          kind: 'money' as const,
          render: (x: ReceivableRow) =>
            x[key] > 0 ? (
              <Typography component="span" sx={{ fontWeight: 700, color }}>
                {formatMoney(x[key])}
              </Typography>
            ) : (
              <Typography component="span" color="text.disabled">
                —
              </Typography>
            ),
        });
        return {
          columns: [
            {
              key: 'name',
              label: 'Customer',
              render: (x: ReceivableRow) => (
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {x.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {[x.mobile, x.customer_code].filter(Boolean).join(' · ') || 'No mobile number'}
                  </Typography>
                </Box>
              ),
            },
            { key: 'balance', label: 'Owes', kind: 'money', render: (x: ReceivableRow) => <b>{formatMoney(x.balance)}</b> },
            { ...aged('current'), label: '0–30 days' },
            { ...aged('days_31_60', 'info.main'), label: '31–60' },
            { ...aged('days_61_90', 'warning.main'), label: '61–90' },
            { ...aged('over_90', 'error.main'), label: '90+' },
            { key: 'credit_limit', label: 'Limit', kind: 'money' },
            { key: 'last_payment', label: 'Last paid', value: (x: ReceivableRow) => (x.last_payment ? formatDate(x.last_payment, currency) : 'Never') },
          ] as ReportColumn<unknown>[],
          exportExtra: [{ key: 'mobile', label: 'Mobile', value: (x: unknown) => (x as ReceivableRow).mobile ?? '' }] as ReportColumn<unknown>[],
          totals: {
            balance: total,
            current: sumOf(r, (x) => x.current),
            days_31_60: sumOf(r, (x) => x.days_31_60),
            days_61_90: sumOf(r, (x) => x.days_61_90),
            over_90: sumOf(r, (x) => x.over_90),
          },
          rowKey: (x: unknown) => (x as ReceivableRow).customer_id,
          cards: [
            { icon: <AccountBalanceWalletOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Customer balances', value: money(total), caption: `${r.length} customer${r.length === 1 ? '' : 's'}` },
            { icon: <ScheduleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Over 60 days', value: money(old), caption: total > 0 ? `${((old / total) * 100).toFixed(0)}% of what is owed` : ' ' },
            { icon: <WarningAmberOutlinedIcon sx={{ fontSize: 18 }} />, label: '90+ days', value: money(sumOf(r, (x) => x.over_90)), caption: 'Hardest to collect' },
          ],
          empty: 'Nobody owes you anything right now.',
        };
      }
      case 'loyalty': {
        type Row = LoyaltyPointsReport['rows'][number];
        const r = rows as Row[];
        const earned = sumOf(r, (x) => x.earned);
        const used = sumOf(r, (x) => x.used);
        return {
          columns: [
            {
              key: 'name',
              label: 'Customer',
              render: (x: Row) => (
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {x.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {x.card_number ? `Card ${x.card_number}` : (x.customer_code ?? '')}
                  </Typography>
                </Box>
              ),
            },
            { key: 'earned', label: 'Earned', kind: 'number' },
            { key: 'used', label: 'Used', kind: 'number' },
            { key: 'points_now', label: 'Holds now', kind: 'number', render: (x: Row) => <b>{num(x.points_now).toLocaleString()}</b> },
            { key: 'last_activity', label: 'Last activity', value: (x: Row) => (x.last_activity ? formatDate(x.last_activity, currency) : '') },
          ] as ReportColumn<unknown>[],
          exportExtra: [{ key: 'card_number', label: 'Card', value: (x: unknown) => (x as Row).card_number ?? '' }] as ReportColumn<unknown>[],
          totals: { earned, used },
          rowKey: (x: unknown, i: number) => `${(x as Row).customer_id}-${(x as Row).card_number ?? ''}-${i}`,
          cards: [
            { icon: <StarOutlineOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Points earned', value: earned.toLocaleString(), caption: `${used.toLocaleString()} used in the period` },
            { icon: <LoyaltyOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Still held', value: loyalty ? loyalty.outstanding.toLocaleString() : '–', caption: 'On every card, all time' },
            { icon: <PeopleOutlineOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Active members', value: r.length.toLocaleString(), caption: 'Earned or used points' },
          ],
          empty: 'No points earned or used in this period.',
        };
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType, rows, loyalty, currency]);

  async function onExport(format: 'xlsx' | 'csv' | 'pdf') {
    try {
      const extra = 'exportExtra' in view ? (view.exportExtra as ReportColumn<unknown>[]) : [];
      await exportReport(format, {
        title: info.title,
        subtitle,
        range: UNDATED.includes(reportType) ? { from: '', to: '' } : range,
        filters: UNDATED.includes(reportType) ? ['As of now'] : [],
        stats: view.cards.map((c) => ({ label: c.label, value: c.value })),
        columns: format === 'pdf' ? view.columns : [view.columns[0], ...extra, ...view.columns.slice(1)],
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
    <div>
      <ReportPicker groups={GROUPS} value={reportType} onChange={changeReport} />
      <ReportHeader title={info.title} description={info.description} stores={stores} storeId={storeId} onStoreChange={setStoreId} hideStore={COMPANY_WIDE.includes(reportType)} />

      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-start' }, gap: 1.5 }}>
        {UNDATED.includes(reportType) ? (
          <Stack direction="row" spacing={0.75} sx={{ mb: 2, alignItems: 'center', color: 'text.secondary' }}>
            <ScheduleOutlinedIcon sx={{ fontSize: 17 }} />
            <Typography variant="body2">What is owed right now. Payments clear the oldest charges first.</Typography>
          </Stack>
        ) : (
          <DateRangeBar range={range} onChange={setRange} />
        )}
        <Box sx={{ flexShrink: 0, mb: 2 }}>
          <ExportButton onExport={onExport} disabled={loading || rows.length === 0} />
        </Box>
      </Stack>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: `repeat(${view.cards.length}, 1fr)` }, gap: 1.5, mb: 2.5 }}>
        {view.cards.map((c) => (
          <MetricCard key={c.label} icon={c.icon} label={c.label} value={loading ? '–' : c.value} caption={loading ? undefined : c.caption} />
        ))}
      </Box>

      {(reportType === 'voids' || reportType === 'void-log') && storeId && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Showing cashiers assigned to {storeName}. Company Admins aren't assigned to a branch, so their voids show under All branches.
        </Typography>
      )}

      <ReportTable<unknown>
        columns={view.columns}
        rows={rows}
        rowKey={view.rowKey as (row: unknown, i: number) => string | number}
        loading={loading}
        totals={view.totals as Partial<Record<string, number | string>>}
        emptyLabel={view.empty}
      />
    </div>
  );
}
