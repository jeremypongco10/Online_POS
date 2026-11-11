import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type {
  BaggerSales,
  CashierSales,
  CategorySales,
  DailySales,
  HourlySalesRow,
  MonthlySales,
  PaymentMethodOption,
  PaymentMethodSales,
  ProductSales,
  ProfitRow,
  ReturnsByBranchRow,
  ReturnsByCashierRow,
  ReturnsByProductRow,
  ReturnsSummaryReport,
  ReturnsVoidsBookRow,
  SalesAggregate,
  SalesBookRow,
  Store,
  StoreSales,
  VatSummary,
} from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { formatMoney } from '../../pos/format';
import { currencySymbol, formatDate, isPhilippineRegime } from '../../regional';
import { MetricCard } from '../SummaryCards';
import { ReportTable } from './ReportTable';
import { DateRangeBar, ExportButton, ReportHeader, ReportPicker, ShareBar, type ReportOption } from './ReportKit';
import { defaultRange, exportReport, hourLabel, iso, num, qtyText, sumOf, WEEKDAYS, type DateRange, type ReportColumn } from './reportUtils';
import { HoursHeatmap } from './HoursHeatmap';
import { SalesDetailReport } from './SalesDetailReport';
import { CancelledSalesReport } from './CancelledSalesReport';
import { ExchangesReport } from './ExchangesReport';
import { QuotationsReport } from './QuotationsReport';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import SwapHorizRoundedIcon from '@mui/icons-material/SwapHorizRounded';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import CalendarViewDayOutlinedIcon from '@mui/icons-material/CalendarViewDayOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import LocalMallOutlinedIcon from '@mui/icons-material/LocalMallOutlined';
import EmojiEventsOutlinedIcon from '@mui/icons-material/EmojiEventsOutlined';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import PointOfSaleOutlinedIcon from '@mui/icons-material/PointOfSaleOutlined';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import AccountBalanceOutlinedIcon from '@mui/icons-material/AccountBalanceOutlined';
import WorkspacePremiumOutlinedIcon from '@mui/icons-material/WorkspacePremiumOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import PercentOutlinedIcon from '@mui/icons-material/PercentOutlined';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import SavingsOutlinedIcon from '@mui/icons-material/SavingsOutlined';

type ReportType =
  | 'detail-sales'
  | 'detail-items'
  | 'detail-payments'
  | 'detail-cancelled'
  | 'summary'
  | 'daily'
  | 'monthly'
  | 'hours'
  | 'profit-product'
  | 'profit-category'
  | 'profit-store'
  | 'store'
  | 'cashier'
  | 'bagger'
  | 'products'
  | 'categories'
  | 'payment-methods'
  | 'returns-summary'
  | 'returns-cashier'
  | 'returns-branch'
  | 'returns-product'
  | 'returns-exchanges'
  | 'vat'
  | 'sales-book'
  | 'returns-book'
  | 'quotations';

/** The transaction-level reports — their own component, filters and drill-down (SalesDetailReport). */
const DETAIL: ReportType[] = ['detail-sales', 'detail-items', 'detail-payments', 'detail-cancelled', 'returns-exchanges', 'quotations'];

const PROFIT_GROUP: Partial<Record<ReportType, string>> = { 'profit-product': 'product', 'profit-category': 'category', 'profit-store': 'store' };
/** BIR registers — Philippine only; hidden for a GST company. */
const BIR_ONLY: ReportType[] = ['sales-book', 'returns-book'];

/** Reports that already compare every branch, so the branch picker has nothing to do. */
const ALL_BRANCHES: ReportType[] = ['store', 'profit-store', 'returns-branch'];

const ic = (Icon: typeof InsightsOutlinedIcon) => <Icon />;

const GROUPS: { label: string; options: ReportOption<ReportType>[] }[] = [
  {
    label: 'Overview',
    options: [
      { value: 'summary', label: 'Summary', icon: ic(InsightsOutlinedIcon) },
      { value: 'daily', label: 'Daily trend', icon: ic(CalendarViewDayOutlinedIcon) },
      { value: 'monthly', label: 'Monthly trend', icon: ic(CalendarMonthOutlinedIcon) },
      { value: 'hours', label: 'Busy hours', icon: ic(ScheduleOutlinedIcon) },
    ],
  },
  {
    label: 'Detail',
    options: [
      { value: 'detail-sales', label: 'Every sale', icon: ic(ReceiptLongOutlinedIcon) },
      { value: 'detail-items', label: 'Every item sold', icon: ic(Inventory2OutlinedIcon) },
      { value: 'detail-payments', label: 'Every payment', icon: ic(PaymentsOutlinedIcon) },
      { value: 'detail-cancelled', label: 'Cancelled sales', icon: ic(BlockOutlinedIcon) },
    ],
  },
  {
    label: 'Profit',
    options: [
      { value: 'profit-product', label: 'By product', icon: ic(TrendingUpOutlinedIcon) },
      { value: 'profit-category', label: 'By category', icon: ic(CategoryOutlinedIcon) },
      { value: 'profit-store', label: 'By branch', icon: ic(StorefrontOutlinedIcon) },
    ],
  },
  {
    label: 'Breakdown',
    options: [
      { value: 'store', label: 'By branch', icon: ic(StorefrontOutlinedIcon) },
      { value: 'cashier', label: 'By cashier', icon: ic(BadgeOutlinedIcon) },
      { value: 'bagger', label: 'Salesman commission', icon: ic(LocalMallOutlinedIcon) },
      { value: 'products', label: 'Top products', icon: ic(EmojiEventsOutlinedIcon) },
      { value: 'categories', label: 'By category', icon: ic(CategoryOutlinedIcon) },
      { value: 'payment-methods', label: 'Payment methods', icon: ic(PaymentsOutlinedIcon) },
    ],
  },
  {
    label: 'Returns',
    options: [
      { value: 'returns-summary', label: 'Summary', icon: ic(AssignmentReturnOutlinedIcon) },
      { value: 'returns-product', label: 'By product', icon: ic(Inventory2OutlinedIcon) },
      { value: 'returns-cashier', label: 'By cashier', icon: ic(BadgeOutlinedIcon) },
      { value: 'returns-branch', label: 'By branch', icon: ic(StorefrontOutlinedIcon) },
      { value: 'returns-exchanges', label: 'Exchanges', icon: ic(SwapHorizRoundedIcon) },
    ],
  },
  {
    label: 'Quotations',
    options: [{ value: 'quotations', label: 'Quotes to sales', icon: ic(RequestQuoteOutlinedIcon) }],
  },
  {
    label: 'BIR & tax',
    options: [
      { value: 'vat', label: 'VAT summary', icon: ic(ReceiptLongOutlinedIcon) },
      { value: 'sales-book', label: 'Sales Book (BIR)', icon: ic(MenuBookOutlinedIcon) },
      { value: 'returns-book', label: 'Returns & voids book', icon: ic(BlockOutlinedIcon) },
    ],
  },
];

const INFO: Record<ReportType, { title: string; description: string }> = {
  summary: { title: 'Sales summary', description: 'What came in for the period: sales, discounts, tax and the day-by-day picture.' },
  daily: { title: 'Daily trend', description: 'Sales for each day, to spot your busy and quiet days.' },
  monthly: { title: 'Monthly trend', description: 'Sales month by month, to see how the business is growing.' },
  'detail-sales': { title: 'Sales detail', description: 'Every sale with its time, cashier, customer, items, discount, VAT, payment and any refund — click one to see its items.' },
  'detail-cancelled': { title: 'Cancelled sales', description: 'Every sale cancelled at the POS before it was paid: when, where, by whom, why, who approved it — click one to see what was in the cart.' },
  'detail-payments': { title: 'Payments detail', description: 'Every payment with its method, amount and the reference numbers typed at the till (approval code, trace no., last 4 digits) — for matching GCash and card settlements.' },
  'detail-items': { title: 'Items sold detail', description: 'Every line on every sale: product, quantity, price, discount, VAT and cost — ready for a spreadsheet.' },
  hours: { title: 'Busy hours', description: 'When customers buy, by day and hour — for scheduling cashiers and baggers.' },
  'profit-product': { title: 'Profit by product', description: 'What each product actually earns: sales before VAT, minus what it cost you.' },
  'profit-category': { title: 'Profit by category', description: 'Which kinds of products make you the most money, and their margins.' },
  'profit-store': { title: 'Profit by branch', description: 'How much each branch earns after the cost of what it sold.' },
  'returns-product': { title: 'Returns by product', description: 'What comes back most, why, and how often against what sold.' },
  'returns-summary': { title: 'Returns summary', description: 'Refunds day by day, why things came back, and how the money was given back.' },
  'returns-cashier': { title: 'Returns by cashier', description: 'Who handed out refunds and who approved them, against what each cashier sold.' },
  'returns-exchanges': { title: 'Exchanges (return & replace)', description: 'Each exchange as a pair: what came back, what replaced it, and whether the customer paid extra or got change — plus credits not used yet.' },
  quotations: { title: 'Quotations', description: 'How many quotes became sales: what was quoted, what the customer came back and paid, what is still open or expired — by branch and by the staff who prepared them.' },
  'returns-branch': { title: 'Returns by branch', description: 'How much each branch refunded, against what it sold.' },
  'returns-book': { title: 'Returns & voids book', description: 'Every refund, return and voided sale in one dated list, kept beside the Sales Book.' },
  store: { title: 'Sales by branch', description: 'How every branch compares, side by side.' },
  cashier: { title: 'Sales by cashier', description: 'Who rang up what — sales count and value per cashier.' },
  bagger: { title: 'Salesman commission', description: 'Sales each salesman helped with, less returns, and their 1% commission.' },
  products: { title: 'Top products', description: 'Your best sellers by quantity, with the revenue each brings in.' },
  categories: { title: 'Sales by category', description: 'Which kinds of products earn the most.' },
  'payment-methods': { title: 'Payment methods', description: 'How customers paid — cash, GCash, cards and the rest.' },
  vat: { title: 'VAT summary', description: 'VATable, VAT-exempt, zero-rated and non-VAT sales, for your tax return.' },
  'sales-book': { title: 'Sales Book (BIR)', description: 'Every invoice with its VAT breakdown — the sales journal BIR asks for.' },
};

const ENDPOINT: Record<ReportType, string> = {
  summary: '/reports/sales-summary',
  daily: '/reports/daily-sales',
  monthly: '/reports/monthly-sales',
  store: '/reports/store-sales',
  cashier: '/reports/cashier-sales',
  bagger: '/reports/bagger-performance',
  products: '/reports/product-sales',
  categories: '/reports/category-sales',
  'payment-methods': '/reports/payment-methods',
  vat: '/reports/vat-summary',
  'sales-book': '/reports/sales-book',
  hours: '/reports/hourly-sales',
  'detail-sales': '/reports/sales-detail',
  'detail-items': '/reports/sales-items',
  'detail-payments': '/reports/payment-details',
  'detail-cancelled': '/reports/cancelled-sales',
  quotations: '/reports/quotations',
  'returns-exchanges': '/reports/exchanges',
  'profit-product': '/reports/profit',
  'profit-category': '/reports/profit',
  'profit-store': '/reports/profit',
  'returns-product': '/reports/returns-by-product',
  'returns-summary': '/reports/returns-summary',
  'returns-cashier': '/reports/returns-by-cashier',
  'returns-branch': '/reports/returns-by-branch',
  'returns-book': '/reports/returns-voids-book',
};

/** The same number of days just before this range — what "vs previous period" compares against. */
function previousRange(r: DateRange): DateRange | null {
  if (!r.from || !r.to) return null;
  const from = new Date(`${r.from}T00:00:00`);
  const to = new Date(`${r.to}T00:00:00`);
  const days = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  if (days < 1) return null;
  return { from: iso(new Date(from.getTime() - days * 86_400_000)), to: iso(new Date(from.getTime() - 86_400_000)) };
}

/** "↑ 12% vs previous 7 days" — or nothing when there is no earlier figure to compare with. */
function change(now: number, before: number | null | undefined, days: number): string | null {
  if (before === null || before === undefined || before === 0) return null;
  const pct = ((now - before) / Math.abs(before)) * 100;
  const arrow = pct > 0.05 ? '↑' : pct < -0.05 ? '↓' : '→';
  return `${arrow} ${Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0)}% vs previous ${days} day${days === 1 ? '' : 's'}`;
}

/** The five figures every sales aggregate carries, as report columns. */
function aggregateColumns<T extends SalesAggregate>(): ReportColumn<T>[] {
  return [
    { key: 'sale_count', label: 'Sales', kind: 'number' },
    { key: 'subtotal', label: 'Subtotal', kind: 'money' },
    { key: 'discount_total', label: 'Discount', kind: 'money' },
    { key: 'tax_total', label: 'Tax', kind: 'money' },
    { key: 'total', label: 'Net sales', kind: 'money', render: (r) => <b>{formatMoney(num(r.total))}</b> },
  ];
}

function aggregateTotals<T extends SalesAggregate>(rows: T[]) {
  return {
    sale_count: sumOf(rows, (r) => r.sale_count),
    subtotal: sumOf(rows, (r) => r.subtotal),
    discount_total: sumOf(rows, (r) => r.discount_total),
    tax_total: sumOf(rows, (r) => r.tax_total),
    total: sumOf(rows, (r) => r.total),
  };
}

/** A titled list of labelled bars with counts — the reasons and refund methods on the returns summary. */
function SplitList({ title, rows, money }: { title: string; rows: { label: string; count: number; amount: number }[]; money: (v: unknown) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.amount));
  return (
    <Box sx={{ p: 1.75, border: '1px solid', borderColor: 'divider', borderRadius: '14px', bgcolor: 'background.paper' }}>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'block', mb: 1.25 }}>
        {title}
      </Typography>
      <Stack spacing={1.25}>
        {rows.map((r) => (
          <Box key={r.label}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', mb: 0.5 }}>
              <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }} noWrap>
                {r.label}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {r.count}×
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                {money(r.amount)}
              </Typography>
            </Stack>
            <Box sx={{ height: 7, borderRadius: 999, bgcolor: 'action.hover', overflow: 'hidden' }}>
              <Box sx={{ height: '100%', width: `${(r.amount / max) * 100}%`, borderRadius: 999, bgcolor: 'warning.main' }} />
            </Box>
          </Box>
        ))}
      </Stack>
    </Box>
  );
}

/** Every sales report, from the period overview down to the BIR sales book. */
export function SalesReportsScreen() {
  const { user } = useAuth();
  const notify = useSnackbar();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const money = (v: unknown) => `${symbol}${formatMoney(num(v))}`;

  const [stores, setStores] = useState<Store[]>([]);
  const [methods, setMethods] = useState<PaymentMethodOption[]>([]);
  const [storeId, setStoreId] = useState('');
  const [range, setRange] = useState<DateRange>(defaultRange);
  const [reportType, setReportType] = useState<ReportType>('summary');
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<unknown[]>([]);
  const [summary, setSummary] = useState<SalesAggregate | null>(null);
  const [vat, setVat] = useState<VatSummary | null>(null);
  const [previous, setPrevious] = useState<SalesAggregate | null>(null);
  const [returnsSplit, setReturnsSplit] = useState<Pick<ReturnsSummaryReport, 'reasons' | 'methods'> | null>(null);

  useEffect(() => {
    api.get<Store[]>('/stores?per_page=100').then(setStores).catch(() => setStores([]));
    api.get<PaymentMethodOption[]>('/payment-methods?per_page=50').then(setMethods).catch(() => setMethods([]));
  }, []);

  useEffect(() => {
    const query = new URLSearchParams();
    if (storeId && !ALL_BRANCHES.includes(reportType)) query.set('store_id', storeId);
    if (PROFIT_GROUP[reportType]) query.set('group', PROFIT_GROUP[reportType]!);
    if (range.from) query.set('from', range.from);
    if (range.to) query.set('to', range.to);
    const qs = query.toString();

    let cancelled = false;
    setLoading(true);
    setSummary(null);
    setVat(null);
    setPrevious(null);
    setReturnsSplit(null);
    setRows([]);

    const done = () => !cancelled && setLoading(false);
    if (DETAIL.includes(reportType)) {
      setLoading(false);
      return;
    }
    if (reportType === 'summary') {
      // The overview also shows the period day by day.
      // …and how it compares with the same number of days just before.
      const prev = previousRange(range);
      const prevQuery = new URLSearchParams(query);
      if (prev) {
        prevQuery.set('from', prev.from);
        prevQuery.set('to', prev.to);
      }
      Promise.all([
        api.get<SalesAggregate>(`${ENDPOINT.summary}?${qs}`),
        api.get<DailySales[]>(`${ENDPOINT.daily}?${qs}`),
        prev ? api.get<SalesAggregate>(`${ENDPOINT.summary}?${prevQuery.toString()}`).catch(() => null) : Promise.resolve(null),
      ])
        .then(([s, daily, before]) => {
          if (cancelled) return;
          setSummary(s);
          setRows(daily);
          setPrevious(before);
        })
        .catch(() => undefined)
        .finally(done);
    } else if (reportType === 'returns-summary') {
      api
        .get<ReturnsSummaryReport>(`${ENDPOINT['returns-summary']}?${qs}`)
        .then((r) => {
          if (cancelled) return;
          setRows(r.days);
          setReturnsSplit({ reasons: r.reasons, methods: r.methods });
        })
        .catch(() => undefined)
        .finally(done);
    } else if (reportType === 'vat') {
      api
        .get<VatSummary>(`${ENDPOINT.vat}?${qs}`)
        .then((v) => !cancelled && setVat(v))
        .catch(() => undefined)
        .finally(done);
    } else {
      api
        .get<unknown[]>(`${ENDPOINT[reportType]}?${qs}`)
        .then((r) => !cancelled && setRows(r))
        .catch(() => undefined)
        .finally(done);
    }
    return () => {
      cancelled = true;
    };
  }, [storeId, range, reportType]);

  function changeReport(next: ReportType) {
    // Cleared in the same update, so new columns never render against the old report's rows.
    setRows([]);
    setSummary(null);
    setVat(null);
    setPrevious(null);
    setReportType(next);
  }

  const methodName = (code: string) =>
    methods.find((m) => m.code.toLowerCase() === code.toLowerCase())?.name ?? (code === 'cash' ? 'Cash' : code === 'exchange' ? 'Exchange credit' : code === 'charge' ? 'Charged to account' : code.toUpperCase());
  const storeName = stores.find((s) => String(s.id) === storeId)?.name;
  const subtitle = ALL_BRANCHES.includes(reportType) ? 'All branches' : (storeName ?? 'All branches');
  const prevDays = (() => {
    const p = previousRange(range);
    return p ? Math.round((new Date(`${range.to}T00:00:00`).getTime() - new Date(`${range.from}T00:00:00`).getTime()) / 86_400_000) + 1 : 0;
  })();
  // Outside the Philippines (GST) the tax summary is a GST summary, and the BIR registers don't apply.
  const ph = isPhilippineRegime(user?.tax_system);
  useEffect(() => {
    if (!ph && BIR_ONLY.includes(reportType)) setReportType('summary');
  }, [ph, reportType]);
  const info =
    reportType === 'vat' && !ph
      ? { title: 'GST summary', description: 'Taxable, GST-free and non-taxable sales, and the GST collected — for your GST return.' }
      : INFO[reportType];
  const groups = GROUPS.map((g) => ({
    ...g,
    label: g.label === 'BIR & tax' && !ph ? 'Tax' : g.label,
    options: g.options.filter((o) => (stores.length > 1 || !ALL_BRANCHES.includes(o.value)) && (ph || !BIR_ONLY.includes(o.value))),
  }));

  // ── Per-report columns, totals and cards ───────────────────────
  const view = useMemo(() => {
    const share = <T,>(pick: (r: T) => unknown, all: T[]): ReportColumn<T> => {
      const total = sumOf(all, pick);
      return { key: 'share', label: 'Share', screenOnly: true, render: (r) => <ShareBar value={num(pick(r))} total={total} /> };
    };
    const avg = (total: number, count: number) => (count > 0 ? money(total / count) : '—');

    switch (reportType) {
      case 'summary': {
        const r = rows as DailySales[];
        return {
          columns: [{ key: 'date', label: 'Date', value: (d: DailySales) => formatDate(d.date, currency) }, ...aggregateColumns<DailySales>(), share<DailySales>((d) => d.total, r)] as ReportColumn<unknown>[],
          totals: aggregateTotals(r),
          rowKey: (d: unknown) => (d as DailySales).date,
          cards: summary
            ? [
                {
                  icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />,
                  label: 'Net sales',
                  value: money(summary.total),
                  caption: change(num(summary.total), previous ? num(previous.total) : null, prevDays) ?? `${summary.sale_count.toLocaleString()} sales`,
                },
                {
                  icon: <ShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />,
                  label: 'Average sale',
                  value: avg(num(summary.total), Number(summary.sale_count)),
                  caption:
                    change(
                      Number(summary.sale_count) > 0 ? num(summary.total) / Number(summary.sale_count) : 0,
                      previous && Number(previous.sale_count) > 0 ? num(previous.total) / Number(previous.sale_count) : null,
                      prevDays
                    ) ?? `${summary.sale_count.toLocaleString()} sales`,
                },
                {
                  icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />,
                  label: 'After returns',
                  value: money(num(summary.total) - num(summary.refund_total)),
                  caption: num(summary.refund_total) > 0 ? `${money(summary.refund_total)} refunded · ${summary.return_count ?? 0} return${summary.return_count === 1 ? '' : 's'}` : 'No refunds in the period',
                },
                { icon: <LocalOfferOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Discounts', value: money(summary.discount_total), caption: `Off ${money(summary.subtotal)} before discounts` },
                { icon: <AccountBalanceOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Tax', value: money(summary.tax_total), caption: 'Collected in the period' },
              ]
            : null,
          empty: 'No sales in this period.',
        };
      }
      case 'daily':
      case 'monthly': {
        const isDaily = reportType === 'daily';
        const r = rows as (DailySales & MonthlySales)[];
        const best = [...r].sort((a, b) => num(b.total) - num(a.total))[0];
        const total = sumOf(r, (x) => x.total);
        const label = (x: DailySales & MonthlySales) => (isDaily ? formatDate(x.date, currency) : x.month);
        return {
          columns: [
            { key: isDaily ? 'date' : 'month', label: isDaily ? 'Date' : 'Month', value: label },
            ...aggregateColumns<DailySales & MonthlySales>(),
            share<DailySales & MonthlySales>((x) => x.total, r),
          ] as ReportColumn<unknown>[],
          totals: aggregateTotals(r),
          rowKey: (x: unknown) => (isDaily ? (x as DailySales).date : (x as MonthlySales).month),
          cards: [
            { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Net sales', value: money(total), caption: `${sumOf(r, (x) => x.sale_count).toLocaleString()} sales` },
            { icon: <CalendarViewDayOutlinedIcon sx={{ fontSize: 18 }} />, label: isDaily ? 'Average per day' : 'Average per month', value: avg(total, r.length), caption: `${r.length} ${isDaily ? 'days' : 'months'} with sales` },
            { icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 18 }} />, label: isDaily ? 'Best day' : 'Best month', value: best ? money(best.total) : '—', caption: best ? label(best) : ' ' },
          ],
          empty: 'No sales in this period.',
        };
      }
      case 'bagger': {
        const r = rows as BaggerSales[];
        const nameOf = (x: BaggerSales) => x.bagger_name ?? `#${x.bagger_id}`;
        const rate = r[0]?.commission_rate ?? 0.01;
        const ratePct = `${+(rate * 100).toFixed(2)}%`;
        const base = sumOf(r, (x) => x.commission_base);
        const commission = sumOf(r, (x) => x.commission);
        const top = [...r].sort((a, b) => num(b.commission) - num(a.commission))[0];
        return {
          columns: [
            { key: 'name', label: 'Salesman', value: nameOf, render: (x: BaggerSales) => <b>{nameOf(x)}</b> },
            { key: 'sale_count', label: 'Sales', kind: 'number' },
            { key: 'total', label: 'Net sales', kind: 'money' },
            { key: 'refund_total', label: 'Returns', kind: 'money', render: (x: BaggerSales) => (num(x.refund_total) > 0 ? `−${formatMoney(num(x.refund_total))}` : '—') },
            { key: 'commission_base', label: 'Sales after returns', kind: 'money' },
            { key: 'commission', label: `Commission (${ratePct})`, kind: 'money', render: (x: BaggerSales) => <b>{formatMoney(num(x.commission))}</b> },
          ] as ReportColumn<unknown>[],
          exportExtra: [{ key: 'return_count', label: 'Returns (count)', kind: 'number' }] as ReportColumn<unknown>[],
          totals: {
            sale_count: sumOf(r, (x) => x.sale_count),
            total: sumOf(r, (x) => x.total),
            refund_total: sumOf(r, (x) => x.refund_total),
            commission_base: base,
            commission,
          },
          rowKey: (x: unknown) => (x as BaggerSales).bagger_id,
          cards: [
            { icon: <SavingsOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Commission to pay', value: money(commission), caption: `${ratePct} of ${money(base)} sales after returns` },
            { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Salesman sales', value: money(sumOf(r, (x) => x.total)), caption: `${sumOf(r, (x) => x.sale_count).toLocaleString()} sales · ${r.length} salesm${r.length === 1 ? 'an' : 'en'}` },
            { icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Top salesman', value: top ? nameOf(top) : '—', caption: top ? `${money(top.commission)} commission` : ' ' },
          ],
          empty: 'No sales with a salesman in this period.',
        };
      }
      case 'store':
      case 'cashier': {
        const r = rows as (StoreSales & CashierSales)[];
        const nameOf = (x: StoreSales & CashierSales) => (reportType === 'store' ? (x.store_name ?? `#${x.store_id}`) : (x.cashier_name ?? `#${x.user_id}`));
        const top = [...r].sort((a, b) => num(b.total) - num(a.total))[0];
        const total = sumOf(r, (x) => x.total);
        const count = sumOf(r, (x) => x.sale_count);
        const who = reportType === 'store' ? 'Branch' : 'Cashier';
        return {
          columns: [
            { key: 'name', label: who, value: nameOf, render: (x: StoreSales & CashierSales) => <b>{nameOf(x)}</b> },
            ...aggregateColumns<StoreSales & CashierSales>(),
            share<StoreSales & CashierSales>((x) => x.total, r),
          ] as ReportColumn<unknown>[],
          totals: aggregateTotals(r),
          rowKey: (_x: unknown, i: number) => i,
          cards: [
            { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Net sales', value: money(total), caption: `${count.toLocaleString()} sales` },
            { icon: <ShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Average sale', value: avg(total, count), caption: `Across ${r.length} ${who.toLowerCase()}${r.length === 1 ? '' : reportType === 'store' ? 'es' : 's'}` },
            { icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 18 }} />, label: `Top ${who.toLowerCase()}`, value: top ? nameOf(top) : '—', caption: top ? money(top.total) : ' ' },
          ],
          empty: 'No sales in this period.',
        };
      }
      case 'products': {
        const r = rows as ProductSales[];
        const revenue = sumOf(r, (x) => x.total_revenue);
        return {
          columns: [
            { key: 'rank', label: '#', value: (x: ProductSales) => r.indexOf(x) + 1, render: (x: ProductSales) => <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 700 }}>{r.indexOf(x) + 1}</Typography> },
            {
              key: 'product_name',
              label: 'Product',
              value: (x: ProductSales) => x.product_name ?? `#${x.product_id}`,
              render: (x: ProductSales) => (
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {x.product_name ?? `#${x.product_id}`}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {x.product_sku}
                  </Typography>
                </Box>
              ),
            },
            { key: 'order_count', label: 'Sales', kind: 'number' },
            { key: 'total_quantity', label: 'Qty sold', kind: 'number' },
            { key: 'total_revenue', label: 'Revenue', kind: 'money', render: (x: ProductSales) => <b>{formatMoney(num(x.total_revenue))}</b> },
            share<ProductSales>((x) => x.total_revenue, r),
          ] as ReportColumn<unknown>[],
          exportExtra: [{ key: 'product_sku', label: 'SKU', value: (x: unknown) => (x as ProductSales).product_sku }] as ReportColumn<unknown>[],
          totals: { total_quantity: sumOf(r, (x) => x.total_quantity), total_revenue: revenue },
          rowKey: (x: unknown) => (x as ProductSales).product_id,
          cards: [
            { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Revenue', value: money(revenue), caption: `${r.length} products sold` },
            { icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />, label: 'Units sold', value: qtyText(sumOf(r, (x) => x.total_quantity)), caption: 'All products' },
            { icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Best seller', value: r[0]?.product_name ?? '—', caption: r[0] ? `${qtyText(r[0].total_quantity)} sold · ${money(r[0].total_revenue)}` : ' ' },
          ],
          empty: 'No products sold in this period.',
        };
      }
      case 'categories': {
        const r = rows as CategorySales[];
        const revenue = sumOf(r, (x) => x.total_revenue);
        const top = [...r].sort((a, b) => num(b.total_revenue) - num(a.total_revenue))[0];
        return {
          columns: [
            { key: 'category_name', label: 'Category', value: (x: CategorySales) => x.category_name ?? 'Uncategorized', render: (x: CategorySales) => <b>{x.category_name ?? 'Uncategorized'}</b> },
            { key: 'total_quantity', label: 'Qty sold', kind: 'number' },
            { key: 'total_revenue', label: 'Revenue', kind: 'money' },
            share<CategorySales>((x) => x.total_revenue, r),
          ] as ReportColumn<unknown>[],
          totals: { total_quantity: sumOf(r, (x) => x.total_quantity), total_revenue: revenue },
          rowKey: (x: unknown) => (x as CategorySales).category_id ?? 'none',
          cards: [
            { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Revenue', value: money(revenue), caption: `${r.length} categories` },
            { icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />, label: 'Units sold', value: qtyText(sumOf(r, (x) => x.total_quantity)), caption: 'All categories' },
            { icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Top category', value: top ? (top.category_name ?? 'Uncategorized') : '—', caption: top ? money(top.total_revenue) : ' ' },
          ],
          empty: 'No sales in this period.',
        };
      }
      case 'payment-methods': {
        const r = rows as PaymentMethodSales[];
        const amount = sumOf(r, (x) => x.total_amount);
        const top = [...r].sort((a, b) => num(b.total_amount) - num(a.total_amount))[0];
        return {
          columns: [
            { key: 'method', label: 'Method', value: (x: PaymentMethodSales) => methodName(x.method), render: (x: PaymentMethodSales) => <b>{methodName(x.method)}</b> },
            { key: 'payment_count', label: 'Payments', kind: 'number' },
            { key: 'total_amount', label: 'Amount', kind: 'money' },
            share<PaymentMethodSales>((x) => x.total_amount, r),
          ] as ReportColumn<unknown>[],
          totals: { payment_count: sumOf(r, (x) => x.payment_count), total_amount: amount },
          rowKey: (x: unknown) => (x as PaymentMethodSales).method,
          cards: [
            { icon: <PaymentsOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Collected', value: money(amount), caption: `${sumOf(r, (x) => x.payment_count).toLocaleString()} payments` },
            { icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Most used', value: top ? methodName(top.method) : '—', caption: top && amount > 0 ? `${((num(top.total_amount) / amount) * 100).toFixed(0)}% of the money` : ' ' },
          ],
          empty: 'No payments in this period.',
        };
      }
      case 'vat': {
        const lines = vat
          ? [
              { label: ph ? 'VATable sales' : 'Taxable sales', amount: vat.vatable_sales },
              { label: ph ? 'VAT amount' : 'GST amount', amount: vat.vat_amount },
              { label: ph ? 'VAT-exempt sales' : 'Exempt sales', amount: vat.vat_exempt_sales },
              { label: ph ? 'Zero-rated sales' : 'GST-free (zero-rated) sales', amount: vat.zero_rated_sales },
              { label: ph ? 'Non-VAT sales' : 'Non-taxable sales', amount: vat.non_vat_sales },
            ]
          : [];
        return {
          columns: [
            { key: 'label', label: 'Line', render: (x: { label: string }) => <b>{x.label}</b> },
            { key: 'amount', label: 'Amount', kind: 'money' },
          ] as ReportColumn<unknown>[],
          tableRows: lines as unknown[],
          totals: vat ? { amount: vat.total_sales, label: 'Total sales' } : undefined,
          rowKey: (x: unknown) => (x as { label: string }).label,
          cards: vat
            ? [
                { icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />, label: ph ? 'VATable sales' : 'Taxable sales', value: money(vat.vatable_sales), caption: ph ? 'Before VAT' : 'Before GST' },
                { icon: <AccountBalanceOutlinedIcon sx={{ fontSize: 18 }} />, label: ph ? 'VAT amount' : 'GST amount', value: money(vat.vat_amount), caption: ph ? 'Output VAT' : 'GST collected' },
                { icon: <LocalOfferOutlinedIcon sx={{ fontSize: 18 }} />, label: ph ? 'VAT-exempt' : 'Exempt', value: money(vat.vat_exempt_sales), caption: ph ? 'Incl. SC/PWD sales' : 'No GST charged' },
                { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Total sales', value: money(vat.total_sales), caption: `Zero-rated ${money(vat.zero_rated_sales)} · Non-VAT ${money(vat.non_vat_sales)}` },
              ]
            : null,
          empty: 'No sales in this period.',
        };
      }
      case 'detail-sales':
      case 'detail-items':
      case 'detail-payments':
      case 'detail-cancelled':
      case 'returns-exchanges':
      case 'quotations':
        return { columns: [] as ReportColumn<unknown>[], rowKey: (_x: unknown, i: number) => i, cards: null, empty: '' };
      case 'hours': {
        const r = rows as HourlySalesRow[];
        const byHour = new Map<number, { hour: number; sale_count: number; total: number }>();
        r.forEach((x) => {
          const h = num(x.hour);
          const cur = byHour.get(h) ?? { hour: h, sale_count: 0, total: 0 };
          cur.sale_count += num(x.sale_count);
          cur.total += num(x.total);
          byHour.set(h, cur);
        });
        const hourRows = [...byHour.values()].sort((a, b) => a.hour - b.hour);
        const byDay = WEEKDAYS.map((d) => ({ ...d, total: sumOf(r.filter((x) => num(x.weekday) === d.dow), (x) => x.total) }));
        const busiestHour = [...hourRows].sort((a, b) => b.total - a.total)[0];
        const busiestDay = [...byDay].sort((a, b) => b.total - a.total)[0];
        const quietHour = [...hourRows].sort((a, b) => a.total - b.total)[0];
        const total = sumOf(hourRows, (x) => x.total);
        type HourRow = (typeof hourRows)[number];
        return {
          columns: [
            { key: 'hour', label: 'Hour', value: (x: HourRow) => `${hourLabel(x.hour)}–${hourLabel((x.hour + 1) % 24)}`, render: (x: HourRow) => <b>{`${hourLabel(x.hour)}–${hourLabel((x.hour + 1) % 24)}`}</b> },
            { key: 'sale_count', label: 'Sales', kind: 'number' },
            { key: 'total', label: 'Net sales', kind: 'money' },
            { key: 'avg', label: 'Average sale', kind: 'money', value: (x: HourRow) => (x.sale_count ? x.total / x.sale_count : 0) },
            share<HourRow>((x) => x.total, hourRows),
          ] as ReportColumn<unknown>[],
          tableRows: hourRows as unknown[],
          totals: { sale_count: sumOf(hourRows, (x) => x.sale_count), total },
          rowKey: (x: unknown) => (x as HourRow).hour,
          cards: [
            { icon: <ScheduleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Busiest hour', value: busiestHour ? `${hourLabel(busiestHour.hour)}–${hourLabel((busiestHour.hour + 1) % 24)}` : '—', caption: busiestHour ? `${money(busiestHour.total)} · ${busiestHour.sale_count} sales` : ' ' },
            { icon: <CalendarViewDayOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Busiest day', value: busiestDay && busiestDay.total > 0 ? busiestDay.label : '—', caption: busiestDay && busiestDay.total > 0 ? money(busiestDay.total) : ' ' },
            { icon: <ShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Quietest hour', value: quietHour ? `${hourLabel(quietHour.hour)}–${hourLabel((quietHour.hour + 1) % 24)}` : '—', caption: quietHour ? `${money(quietHour.total)} · ${quietHour.sale_count} sales` : ' ' },
          ],
          empty: 'No sales in this period.',
        };
      }
      case 'profit-product':
      case 'profit-category':
      case 'profit-store': {
        const r = rows as ProfitRow[];
        const net = sumOf(r, (x) => x.net_revenue);
        const cost = sumOf(r, (x) => x.cost);
        const profit = sumOf(r, (x) => x.profit);
        const margin = (p: number, n: number) => (n > 0 ? `${((p / n) * 100).toFixed(1)}%` : '—');
        const best = r[0];
        const what = reportType === 'profit-product' ? 'Product' : reportType === 'profit-category' ? 'Category' : 'Branch';
        return {
          columns: [
            {
              key: 'name',
              label: what,
              value: (x: ProfitRow) => (x.code ? `${x.name} (${x.code})` : x.name),
              render: (x: ProfitRow) => (
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {x.code ? `${x.name} (${x.code})` : x.name}
                  </Typography>
                  {x.sku && (
                    <Typography variant="caption" color="text.secondary">
                      {x.sku}
                    </Typography>
                  )}
                </Box>
              ),
            },
            { key: 'quantity', label: 'Qty sold', kind: 'number' },
            { key: 'net_revenue', label: 'Sales before VAT', kind: 'money' },
            { key: 'cost', label: 'Cost', kind: 'money' },
            {
              key: 'profit',
              label: 'Profit',
              kind: 'money',
              render: (x: ProfitRow) => (
                <Typography component="span" sx={{ fontWeight: 800, color: num(x.profit) < 0 ? 'error.main' : 'text.primary' }}>
                  {formatMoney(num(x.profit))}
                </Typography>
              ),
            },
            {
              key: 'margin',
              label: 'Margin',
              align: 'right',
              value: (x: ProfitRow) => margin(num(x.profit), num(x.net_revenue)),
              render: (x: ProfitRow) => {
                const m = num(x.net_revenue) > 0 ? (num(x.profit) / num(x.net_revenue)) * 100 : null;
                return (
                  <Typography component="span" sx={{ fontWeight: 700, color: m === null ? 'text.disabled' : m < 0 ? 'error.main' : m < 10 ? 'warning.main' : 'success.main' }}>
                    {m === null ? '—' : `${m.toFixed(1)}%`}
                  </Typography>
                );
              },
            },
          ] as ReportColumn<unknown>[],
          exportExtra: reportType === 'profit-product' ? ([{ key: 'sku', label: 'SKU', value: (x: unknown) => (x as ProfitRow).sku ?? '' }] as ReportColumn<unknown>[]) : [],
          totals: { quantity: sumOf(r, (x) => x.quantity), net_revenue: net, cost, profit, margin: margin(profit, net) },
          rowKey: (x: unknown, i: number) => `${(x as ProfitRow).product_id ?? (x as ProfitRow).category_id ?? (x as ProfitRow).store_id ?? 'x'}-${i}`,
          cards: [
            { icon: <SavingsOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Gross profit', value: money(profit), caption: `From ${money(net)} sales before VAT` },
            { icon: <PercentOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Margin', value: margin(profit, net), caption: 'Profit ÷ sales before VAT' },
            { icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />, label: 'Cost of goods sold', value: money(cost), caption: 'What the items sold cost you' },
            { icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 18 }} />, label: `Top ${what.toLowerCase()}`, value: best ? best.name : '—', caption: best ? `${money(best.profit)} profit` : ' ' },
          ],
          notes: {
            estimated: sumOf(r, (x) => x.estimated_lines),
            noCost: sumOf(r, (x) => x.no_cost_lines),
          },
          empty: 'No sales in this period.',
        };
      }
      case 'returns-summary': {
        type Day = ReturnsSummaryReport['days'][number];
        const r = rows as Day[];
        const refunded = sumOf(r, (x) => x.refund_total);
        const count = sumOf(r, (x) => x.return_count);
        const cash = sumOf(r, (x) => x.cash_total);
        const topReason = returnsSplit?.reasons[0];
        return {
          columns: [
            { key: 'date', label: 'Date', value: (x: Day) => formatDate(x.date, currency) },
            { key: 'return_count', label: 'Returns', kind: 'number' },
            { key: 'units', label: 'Units back', kind: 'number' },
            { key: 'cash_total', label: 'Cash', kind: 'money' },
            { key: 'other', label: 'Other methods', kind: 'money', value: (x: Day) => num(x.refund_total) - num(x.cash_total) },
            { key: 'refund_total', label: 'Refunded', kind: 'money', render: (x: Day) => <b>{formatMoney(num(x.refund_total))}</b> },
            share<Day>((x) => x.refund_total, r),
          ] as ReportColumn<unknown>[],
          totals: { return_count: count, units: sumOf(r, (x) => x.units), cash_total: cash, other: refunded - cash, refund_total: refunded },
          rowKey: (x: unknown) => (x as Day).date,
          cards: [
            { icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Refunded', value: money(refunded), caption: `${count.toLocaleString()} return${count === 1 ? '' : 's'}` },
            { icon: <PaymentsOutlinedIcon sx={{ fontSize: 18 }} />, label: 'In cash', value: money(cash), caption: refunded > 0 ? `${((cash / refunded) * 100).toFixed(0)}% out of the drawers` : ' ' },
            { icon: <ShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Average refund', value: count ? money(refunded / count) : '—', caption: 'Per return' },
            { icon: <WarningAmberOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Top reason', value: topReason?.reason ?? '—', caption: topReason ? `${topReason.return_count} returns · ${money(topReason.refund_total)}` : ' ' },
          ],
          empty: 'Nothing was returned in this period.',
        };
      }
      case 'returns-cashier': {
        const r = rows as ReturnsByCashierRow[];
        const refunded = sumOf(r, (x) => x.refund_total);
        const rate = (x: ReturnsByCashierRow) => (x.sales_total > 0 ? (num(x.refund_total) / x.sales_total) * 100 : null);
        const top = [...r].sort((a, b) => (rate(b) ?? 0) - (rate(a) ?? 0))[0];
        return {
          columns: [
            { key: 'cashier_name', label: 'Cashier', value: (x: ReturnsByCashierRow) => x.cashier_name ?? `#${x.user_id}`, render: (x: ReturnsByCashierRow) => <b>{x.cashier_name ?? `#${x.user_id}`}</b> },
            { key: 'sales_total', label: 'Sold', kind: 'money' },
            { key: 'return_count', label: 'Returns', kind: 'number' },
            { key: 'refund_total', label: 'Refunded', kind: 'money', render: (x: ReturnsByCashierRow) => <b>{formatMoney(num(x.refund_total))}</b> },
            {
              key: 'rate',
              label: 'Of sales',
              align: 'right',
              value: (x: ReturnsByCashierRow) => {
                const v = rate(x);
                return v === null ? '' : `${v.toFixed(1)}%`;
              },
              render: (x: ReturnsByCashierRow) => {
                const v = rate(x);
                return (
                  <Typography component="span" sx={{ fontWeight: 700, color: v === null ? 'text.disabled' : v >= 5 ? 'error.main' : v >= 2 ? 'warning.main' : 'text.primary' }}>
                    {v === null ? '—' : `${v.toFixed(1)}%`}
                  </Typography>
                );
              },
            },
            {
              key: 'approvers',
              label: 'Approved by',
              value: (x: ReturnsByCashierRow) => [x.approvers, num(x.self_approved) ? `${num(x.self_approved)} without another approver` : ''].filter(Boolean).join(' · '),
              render: (x: ReturnsByCashierRow) => (
                <Box>
                  <Typography variant="body2">{x.approvers ?? '—'}</Typography>
                  {num(x.self_approved) > 0 && (
                    <Typography variant="caption" sx={{ color: 'warning.main', fontWeight: 700 }}>
                      {num(x.self_approved)} without another approver
                    </Typography>
                  )}
                </Box>
              ),
            },
          ] as ReportColumn<unknown>[],
          exportExtra: [
            { key: 'cash_total', label: 'Refunded in cash', kind: 'money' },
            { key: 'units', label: 'Units back', kind: 'number' },
          ] as ReportColumn<unknown>[],
          totals: { sales_total: sumOf(r, (x) => x.sales_total), return_count: sumOf(r, (x) => x.return_count), refund_total: refunded },
          rowKey: (x: unknown) => (x as ReturnsByCashierRow).user_id,
          cards: [
            { icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Refunded', value: money(refunded), caption: `By ${r.length} cashier${r.length === 1 ? '' : 's'}` },
            { icon: <WarningAmberOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Highest rate', value: top && rate(top) !== null ? (top.cashier_name ?? '—') : '—', caption: top && rate(top) !== null ? `${rate(top)!.toFixed(1)}% of their sales refunded` : ' ' },
            { icon: <BadgeOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Without another approver', value: sumOf(r, (x) => x.self_approved).toLocaleString(), caption: 'Approval off, or approved themselves' },
          ],
          empty: 'Nothing was returned in this period.',
        };
      }
      case 'returns-branch': {
        const r = rows as ReturnsByBranchRow[];
        const refunded = sumOf(r, (x) => x.refund_total);
        const sold = sumOf(r, (x) => x.sales_total);
        const rate = (x: ReturnsByBranchRow) => (x.sales_total > 0 ? (num(x.refund_total) / x.sales_total) * 100 : null);
        const label = (x: ReturnsByBranchRow) => (x.store_code ? `${x.store_name} (${x.store_code})` : (x.store_name ?? `#${x.store_id}`));
        return {
          columns: [
            { key: 'store_name', label: 'Branch', value: label, render: (x: ReturnsByBranchRow) => <b>{label(x)}</b> },
            { key: 'sales_total', label: 'Sold', kind: 'money' },
            { key: 'return_count', label: 'Returns', kind: 'number' },
            { key: 'units', label: 'Units back', kind: 'number' },
            { key: 'refund_total', label: 'Refunded', kind: 'money', render: (x: ReturnsByBranchRow) => <b>{formatMoney(num(x.refund_total))}</b> },
            {
              key: 'rate',
              label: 'Of sales',
              align: 'right',
              value: (x: ReturnsByBranchRow) => {
                const v = rate(x);
                return v === null ? '' : `${v.toFixed(1)}%`;
              },
            },
            share<ReturnsByBranchRow>((x) => x.refund_total, r),
          ] as ReportColumn<unknown>[],
          totals: { sales_total: sold, return_count: sumOf(r, (x) => x.return_count), units: sumOf(r, (x) => x.units), refund_total: refunded, rate: sold > 0 ? `${((refunded / sold) * 100).toFixed(1)}%` : '' },
          rowKey: (x: unknown) => (x as ReturnsByBranchRow).store_id,
          cards: [
            { icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Refunded', value: money(refunded), caption: sold > 0 ? `${((refunded / sold) * 100).toFixed(1)}% of ${money(sold)} sold` : ' ' },
            { icon: <StorefrontOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Most refunded', value: r[0] ? label(r[0]) : '—', caption: r[0] ? money(r[0].refund_total) : ' ' },
          ],
          empty: 'Nothing was returned in this period.',
        };
      }
      case 'returns-product': {
        const r = rows as ReturnsByProductRow[];
        const refunded = sumOf(r, (x) => x.refund_total);
        const top = r[0];
        const rate = (x: ReturnsByProductRow) => (x.sold && x.sold > 0 ? (num(x.quantity) / x.sold) * 100 : null);
        return {
          columns: [
            {
              key: 'product_name',
              label: 'Product',
              render: (x: ReturnsByProductRow) => (
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {x.product_name}
                  </Typography>
                  {x.sku && (
                    <Typography variant="caption" color="text.secondary">
                      {x.sku}
                    </Typography>
                  )}
                </Box>
              ),
            },
            { key: 'return_count', label: 'Returns', kind: 'number' },
            { key: 'quantity', label: 'Qty back', kind: 'number' },
            {
              key: 'rate',
              label: 'Of sold',
              align: 'right',
              value: (x: ReturnsByProductRow) => {
                const v = rate(x);
                return v === null ? '' : `${v.toFixed(1)}%`;
              },
              render: (x: ReturnsByProductRow) => {
                const v = rate(x);
                return (
                  <Typography component="span" sx={{ fontWeight: 700, color: v === null ? 'text.disabled' : v >= 10 ? 'error.main' : v >= 3 ? 'warning.main' : 'text.primary' }}>
                    {v === null ? '—' : `${v.toFixed(1)}%`}
                  </Typography>
                );
              },
            },
            { key: 'reasons', label: 'Reasons', value: (x: ReturnsByProductRow) => x.reasons ?? '' },
            { key: 'refund_total', label: 'Refunded', kind: 'money', render: (x: ReturnsByProductRow) => <b>{formatMoney(num(x.refund_total))}</b> },
          ] as ReportColumn<unknown>[],
          totals: { return_count: sumOf(r, (x) => x.return_count), quantity: sumOf(r, (x) => x.quantity), refund_total: refunded },
          rowKey: (x: unknown, i: number) => `${(x as ReturnsByProductRow).product_id ?? 'c'}-${i}`,
          cards: [
            { icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Refunded', value: money(refunded), caption: `${r.length} product${r.length === 1 ? '' : 's'} came back` },
            { icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />, label: 'Units back', value: qtyText(sumOf(r, (x) => x.quantity)), caption: 'Returned in the period' },
            { icon: <WorkspacePremiumOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Most returned', value: top ? top.product_name : '—', caption: top ? `${money(top.refund_total)} · ${top.reasons ?? 'no reason given'}` : ' ' },
          ],
          empty: 'Nothing was returned in this period.',
        };
      }
      case 'returns-book': {
        const r = rows as ReturnsVoidsBookRow[];
        const returns = r.filter((x) => x.kind === 'return');
        const voids = r.filter((x) => x.kind === 'void');
        return {
          columns: [
            { key: 'date', label: 'Date', value: (x: ReturnsVoidsBookRow) => x.date.slice(0, 16).replace('T', ' ') },
            { key: 'kind', label: 'Type', value: (x: ReturnsVoidsBookRow) => (x.kind === 'return' ? 'Return / refund' : 'Voided sale') },
            { key: 'document', label: 'Document #', render: (x: ReturnsVoidsBookRow) => <b>{x.document}</b> },
            { key: 'invoice_number', label: 'Invoice', value: (x: ReturnsVoidsBookRow) => x.invoice_number ?? '' },
            { key: 'store_name', label: 'Branch', value: (x: ReturnsVoidsBookRow) => x.store_name ?? '' },
            { key: 'cashier_name', label: 'By', value: (x: ReturnsVoidsBookRow) => x.cashier_name ?? '' },
            { key: 'approved_by', label: 'Approved by', value: (x: ReturnsVoidsBookRow) => x.approved_by ?? '' },
            { key: 'reason', label: 'Reason', value: (x: ReturnsVoidsBookRow) => x.reason ?? '' },
            { key: 'refund_method', label: 'Refund by', value: (x: ReturnsVoidsBookRow) => (x.refund_method ? methodName(x.refund_method) : '') },
            { key: 'amount', label: 'Amount', kind: 'money', render: (x: ReturnsVoidsBookRow) => <b>{formatMoney(num(x.amount))}</b> },
          ] as ReportColumn<unknown>[],
          hideOnScreen: ['invoice_number', 'store_name'],
          totals: { amount: sumOf(r, (x) => x.amount) },
          rowKey: (x: unknown, i: number) => `${(x as ReturnsVoidsBookRow).kind}-${(x as ReturnsVoidsBookRow).document}-${i}`,
          cards: [
            { icon: <AssignmentReturnOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Returns & refunds', value: money(sumOf(returns, (x) => x.amount)), caption: `${returns.length} document${returns.length === 1 ? '' : 's'}` },
            { icon: <BlockOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Voided sales', value: money(sumOf(voids, (x) => x.amount)), caption: `${voids.length} invoice${voids.length === 1 ? '' : 's'}` },
            { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Total taken back', value: money(sumOf(r, (x) => x.amount)), caption: 'Returns plus voids' },
          ],
          empty: 'No returns or voided sales in this period.',
        };
      }
      case 'sales-book': {
        const r = rows as SalesBookRow[];
        return {
          columns: [
            { key: 'sale_date', label: 'Date', value: (x: SalesBookRow) => x.sale_date.slice(0, 16).replace('T', ' ') },
            { key: 'invoice_number', label: 'Invoice #', render: (x: SalesBookRow) => <b>{x.invoice_number}</b> },
            { key: 'customer_name', label: 'Customer', value: (x: SalesBookRow) => x.customer_name ?? '' },
            { key: 'customer_tin', label: 'TIN', value: (x: SalesBookRow) => x.customer_tin ?? '' },
            { key: 'customer_address', label: 'Address', value: (x: SalesBookRow) => x.customer_address ?? '' },
            { key: 'business_style', label: 'Business style', value: (x: SalesBookRow) => x.business_style ?? '' },
            { key: 'vatable_sales', label: 'VATable', kind: 'money' },
            { key: 'vat_amount', label: 'VAT', kind: 'money' },
            { key: 'vat_exempt_sales', label: 'VAT-exempt', kind: 'money' },
            { key: 'zero_rated_sales', label: 'Zero-rated', kind: 'money' },
            { key: 'non_vat_sales', label: 'Non-VAT', kind: 'money' },
            { key: 'discount_total', label: 'Discount', kind: 'money' },
            { key: 'total', label: 'Total', kind: 'money', render: (x: SalesBookRow) => <b>{formatMoney(num(x.total))}</b> },
          ] as ReportColumn<unknown>[],
          hideOnScreen: ['customer_address', 'business_style', 'non_vat_sales'],
          totals: {
            vatable_sales: sumOf(r, (x) => x.vatable_sales),
            vat_amount: sumOf(r, (x) => x.vat_amount),
            vat_exempt_sales: sumOf(r, (x) => x.vat_exempt_sales),
            zero_rated_sales: sumOf(r, (x) => x.zero_rated_sales),
            non_vat_sales: sumOf(r, (x) => x.non_vat_sales),
            discount_total: sumOf(r, (x) => x.discount_total),
            total: sumOf(r, (x) => x.total),
          },
          rowKey: (x: unknown) => (x as SalesBookRow).invoice_number,
          cards: [
            { icon: <MenuBookOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Invoices', value: r.length.toLocaleString(), caption: r.length ? `${r[r.length - 1]?.invoice_number ?? ''} – ${r[0]?.invoice_number ?? ''}` : ' ' },
            { icon: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />, label: 'VATable', value: money(sumOf(r, (x) => x.vatable_sales)), caption: `VAT ${money(sumOf(r, (x) => x.vat_amount))}` },
            { icon: <LocalOfferOutlinedIcon sx={{ fontSize: 18 }} />, label: 'VAT-exempt', value: money(sumOf(r, (x) => x.vat_exempt_sales)), caption: `Zero-rated ${money(sumOf(r, (x) => x.zero_rated_sales))}` },
            { icon: <PointOfSaleOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Total', value: money(sumOf(r, (x) => x.total)), caption: `After ${money(sumOf(r, (x) => x.discount_total))} discounts` },
          ],
          empty: 'No invoices in this period.',
        };
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType, rows, summary, vat, previous, returnsSplit, methods, currency, ph]);

  const tableRows = ('tableRows' in view && view.tableRows) || rows;
  const hidden = 'hideOnScreen' in view ? (view.hideOnScreen as string[]) : [];
  const screenColumns = view.columns.filter((c) => !hidden.includes(c.key));

  async function onExport(format: 'xlsx' | 'csv' | 'pdf') {
    try {
      const extra = 'exportExtra' in view ? (view.exportExtra as ReportColumn<unknown>[]) : [];
      // Extra export columns (SKU) go right after the name column.
      const at = view.columns.findIndex((c) => c.key === 'product_name' || c.key === 'name') + 1 || 2;
      const columns = [...view.columns.slice(0, at), ...extra, ...view.columns.slice(at)].map((c) => (c.key === 'rank' ? { ...c, render: undefined } : c));
      await exportReport(format, {
        title: info.title,
        subtitle,
        range,
        stats: (view.cards ?? []).map((c) => ({ label: c.label, value: c.value })),
        columns:
          format === 'pdf' && reportType === 'sales-book'
            ? columns.filter((c) => !['customer_address', 'business_style'].includes(c.key))
            : format === 'pdf' && reportType === 'returns-book'
              ? columns.filter((c) => c.key !== 'store_name')
              : columns,
        rows: tableRows as unknown[],
        totals: view.totals as Record<string, string | number> | undefined,
        printedBy: user?.name ?? null,
        currency,
      });
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not prepare the export', 'error');
    }
  }

  return (
    <div>
      <ReportPicker
        // "By branch" compares branches — nothing to compare with only one.
        groups={groups}
        value={reportType}
        onChange={changeReport}
      />

      <ReportHeader
        title={info.title}
        description={info.description}
        stores={stores}
        storeId={storeId}
        onStoreChange={setStoreId}
        hideStore={ALL_BRANCHES.includes(reportType)}
      />

      {reportType === 'returns-exchanges' ? (
        <ExchangesReport title={info.title} stores={stores} storeId={storeId} range={range} onRangeChange={setRange} methodName={methodName} />
      ) : reportType === 'quotations' ? (
        <QuotationsReport title={info.title} stores={stores} storeId={storeId} range={range} onRangeChange={setRange} />
      ) : reportType === 'detail-cancelled' ? (
        <CancelledSalesReport title={info.title} stores={stores} storeId={storeId} range={range} onRangeChange={setRange} />
      ) : DETAIL.includes(reportType) ? (
        <SalesDetailReport
          key={reportType}
          kind={reportType === 'detail-sales' ? 'sales' : reportType === 'detail-payments' ? 'payments' : 'items'}
          title={info.title}
          stores={stores}
          storeId={storeId}
          range={range}
          onRangeChange={setRange}
          methodName={methodName}
        />
      ) : (
      <>
      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-start' }, gap: 1.5 }}>
        <DateRangeBar range={range} onChange={setRange} />
        <Box sx={{ flexShrink: 0, mb: 2 }}>
          <ExportButton onExport={onExport} disabled={loading || (tableRows as unknown[]).length === 0} />
        </Box>
      </Stack>

      {view.cards && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: `repeat(${Math.min(view.cards.length, 3)}, 1fr)`, lg: `repeat(${Math.min(view.cards.length, 5)}, 1fr)` }, gap: 1.5, mb: 2.5 }}>
          {view.cards.map((c) => (
            <MetricCard key={c.label} icon={c.icon} label={c.label} value={loading ? '–' : c.value} caption={loading ? undefined : c.caption} />
          ))}
        </Box>
      )}

      {reportType === 'hours' && !loading && rows.length > 0 && <HoursHeatmap rows={rows as HourlySalesRow[]} money={money} />}

      {reportType === 'returns-summary' && !loading && returnsSplit && returnsSplit.reasons.length > 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2, mb: 2.5 }}>
          <SplitList title="Why things came back" rows={returnsSplit.reasons.map((x) => ({ label: x.reason, count: num(x.return_count), amount: num(x.refund_total) }))} money={money} />
          <SplitList title="How refunds were given" rows={returnsSplit.methods.map((x) => ({ label: methodName(x.method), count: num(x.return_count), amount: num(x.refund_total) }))} money={money} />
        </Box>
      )}

      {'notes' in view && view.notes && !loading && (view.notes.estimated > 0 || view.notes.noCost > 0) && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {view.notes.estimated > 0 && (
            <>
              {view.notes.estimated.toLocaleString()} line{view.notes.estimated === 1 ? ' was' : 's were'} sold before costs were saved on each sale, so today's cost was used for {view.notes.estimated === 1 ? 'it' : 'them'}.{' '}
            </>
          )}
          {view.notes.noCost > 0 && (
            <>
              {view.notes.noCost.toLocaleString()} line{view.notes.noCost === 1 ? ' has' : 's have'} no cost entered, so {view.notes.noCost === 1 ? 'its' : 'their'} whole price counts as profit. Add the cost in Products,
              using the product's Prices button.
            </>
          )}
        </Alert>
      )}

      {reportType === 'summary' && (
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'block', mb: 1 }}>
          Day by day
        </Typography>
      )}

      <ReportTable<unknown>
        columns={screenColumns}
        rows={tableRows as unknown[]}
        rowKey={view.rowKey as (row: unknown, i: number) => string | number}
        loading={loading}
        totals={view.totals as Record<string, number | string> | undefined}
        emptyLabel={view.empty}
      />
      </>
      )}
    </div>
  );
}
