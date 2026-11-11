import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import SearchIcon from '@mui/icons-material/Search';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import HourglassEmptyRoundedIcon from '@mui/icons-material/HourglassEmptyRounded';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import { api, ApiError } from '../../api/client';
import type { Store } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { formatMoney } from '../../pos/format';
import { currencySymbol, formatDate } from '../../regional';
import { MetricCard } from '../SummaryCards';
import { InlineSelectFilter } from '../InlineSelectFilter';
import { ReportTable } from './ReportTable';
import { DateRangeBar, ExportButton, PrintButton, ShareBar } from './ReportKit';
import { exportReport, sumOf, type DateRange, type ReportColumn } from './reportUtils';

type Outcome = 'converted' | 'open' | 'expired' | 'cancelled';

/** GET /reports/quotations — one quotation and how it ended. */
interface QuoteRow {
  id: number;
  quote_number: string;
  quote_date: string;
  valid_until: string | null;
  status: string;
  outcome: Outcome;
  customer_name: string | null;
  store_id: number;
  store_name: string | null;
  store_code: string | null;
  user_id: number | null;
  created_by_name: string | null;
  item_count: number;
  total: number;
  discount_total: number;
  converted_at: string | null;
  days_to_convert: number | null;
  invoice_number: string | null;
  sale_total: number | null;
  /** Set only when the quote was paid at a different branch from the one that made it. */
  sale_store_name: string | null;
}

/** One branch or staff member's quotes, totalled. */
interface GroupRow {
  key: string;
  name: string;
  quotes: number;
  value: number;
  converted: number;
  converted_value: number;
  open: number;
  expired: number;
  cancelled: number;
  rate: number;
  avg_days: number | null;
}

type View = 'quotes' | 'branch' | 'staff';

const OUTCOME_META: Record<Outcome, { label: string; css: string }> = {
  converted: { label: 'Converted', css: 'var(--mui-palette-success-main)' },
  open: { label: 'Open', css: 'var(--mui-palette-info-main)' },
  expired: { label: 'Expired', css: 'var(--mui-palette-warning-main)' },
  cancelled: { label: 'Cancelled', css: 'var(--mui-palette-text-secondary)' },
};

function OutcomeTag({ outcome }: { outcome: Outcome }) {
  const m = OUTCOME_META[outcome];
  return (
    <Box component="span" sx={{ px: 0.85, py: 0.15, borderRadius: 999, fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap', color: m.css, bgcolor: `color-mix(in srgb, ${m.css} 13%, transparent)` }}>
      {m.label}
    </Box>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

function groupBy(rows: QuoteRow[], keyOf: (r: QuoteRow) => string, nameOf: (r: QuoteRow) => string): GroupRow[] {
  const map = new Map<string, GroupRow & { days: number[] }>();
  rows.forEach((r) => {
    const key = keyOf(r);
    const g = map.get(key) ?? { key, name: nameOf(r), quotes: 0, value: 0, converted: 0, converted_value: 0, open: 0, expired: 0, cancelled: 0, rate: 0, avg_days: null, days: [] };
    g.quotes += 1;
    g.value += r.total;
    g[r.outcome] += 1;
    if (r.outcome === 'converted') {
      g.converted_value += r.sale_total ?? r.total;
      if (r.days_to_convert !== null) g.days.push(r.days_to_convert);
    }
    map.set(key, g);
  });
  return [...map.values()]
    .map(({ days, ...g }) => ({
      ...g,
      // Cancelled quotes still count against the rate: they were quoted and not bought.
      rate: g.quotes ? g.converted / g.quotes : 0,
      avg_days: days.length ? days.reduce((a, b) => a + b, 0) / days.length : null,
    }))
    .sort((a, b) => b.value - a.value);
}

/**
 * How quotations turn into sales: how many were made and for how much,
 * how many the customer came back and paid, how many are still open or
 * ran past their valid-until date — overall, by branch, and by the staff
 * member who prepared them.
 */
export function QuotationsReport({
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

  const [rows, setRows] = useState<QuoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>('quotes');
  const [outcome, setOutcome] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    const p = new URLSearchParams();
    if (storeId) p.set('store_id', storeId);
    if (range.from) p.set('from', range.from);
    if (range.to) p.set('to', range.to);
    let live = true;
    setLoading(true);
    api
      .get<QuoteRow[]>(`/reports/quotations?${p.toString()}`)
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
        (!outcome || r.outcome === outcome) &&
        (!q || [r.quote_number, r.customer_name, r.created_by_name, r.invoice_number, r.store_name].some((v) => v?.toLowerCase().includes(q)))
    );
  }, [rows, outcome, search]);

  const byOutcome = (o: Outcome) => shown.filter((r) => r.outcome === o);
  const converted = byOutcome('converted');
  const open = byOutcome('open');
  const expired = byOutcome('expired');
  const cancelled = byOutcome('cancelled');
  const convertedDays = converted.filter((r) => r.days_to_convert !== null);
  const avgDays = convertedDays.length ? sumOf(convertedDays, (r) => r.days_to_convert ?? 0) / convertedDays.length : null;
  const cards = [
    { icon: <RequestQuoteOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Quotations made', value: shown.length.toLocaleString(), caption: `${money(sumOf(shown, (r) => r.total))} quoted` },
    {
      icon: <TaskAltOutlinedIcon sx={{ fontSize: 18 }} />,
      label: 'Converted to sales',
      value: shown.length ? pct(converted.length / shown.length) : '0%',
      caption: `${plural(converted.length, 'quote')} · ${money(sumOf(converted, (r) => r.sale_total ?? r.total))} sold${avgDays !== null ? ` · ${avgDays.toFixed(1)} days avg` : ''}`,
    },
    { icon: <HourglassEmptyRoundedIcon sx={{ fontSize: 18 }} />, label: 'Still open', value: open.length.toLocaleString(), caption: `${money(sumOf(open, (r) => r.total))} waiting on the customer` },
    {
      icon: <EventBusyOutlinedIcon sx={{ fontSize: 18 }} />,
      label: 'Expired unpaid',
      value: expired.length.toLocaleString(),
      caption: `${money(sumOf(expired, (r) => r.total))} · ${plural(cancelled.length, 'cancelled quote')}`,
    },
  ];

  const quoteColumns: ReportColumn<QuoteRow>[] = [
    { key: 'quote_date', label: 'Date', value: (r) => formatDate(r.quote_date, currency), render: (r) => <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>{formatDate(r.quote_date, currency)}</Typography> },
    {
      key: 'quote_number',
      label: 'Quotation',
      value: (r) => r.quote_number,
      render: (r) => (
        <Typography variant="body2" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
          {r.quote_number}
        </Typography>
      ),
    },
    { key: 'customer_name', label: 'Customer', value: (r) => r.customer_name || 'Walk-in customer' },
    ...(multiStore ? [{ key: 'store_name', label: 'Branch', value: (r: QuoteRow) => r.store_name ?? '' } as ReportColumn<QuoteRow>] : []),
    { key: 'created_by_name', label: 'Prepared by', value: (r) => r.created_by_name ?? '' },
    { key: 'item_count', label: 'Items', kind: 'number' },
    { key: 'total', label: 'Quoted', kind: 'money' },
    { key: 'outcome', label: 'Status', value: (r) => OUTCOME_META[r.outcome].label, render: (r) => <OutcomeTag outcome={r.outcome} /> },
    {
      key: 'invoice_number',
      label: 'Sale',
      value: (r) => [r.invoice_number, r.sale_store_name ? `at ${r.sale_store_name}` : null].filter(Boolean).join(' '),
      render: (r) =>
        r.invoice_number ? (
          <Box>
            <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
              {r.invoice_number}
            </Typography>
            {r.sale_store_name && (
              <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                at {r.sale_store_name}
              </Typography>
            )}
          </Box>
        ) : (
          <Typography variant="body2" color="text.secondary">
            {r.outcome === 'open' && r.valid_until ? `valid until ${formatDate(r.valid_until, currency)}` : '—'}
          </Typography>
        ),
    },
    { key: 'sale_total', label: 'Sold', kind: 'money', value: (r) => r.sale_total ?? '' },
    {
      key: 'days_to_convert',
      label: 'Days to convert',
      kind: 'number',
      value: (r) => r.days_to_convert ?? '',
      render: (r) => (r.days_to_convert === null ? '—' : r.days_to_convert === 0 ? 'Same day' : plural(r.days_to_convert, 'day')),
    },
  ];

  const groups = useMemo(
    () =>
      view === 'branch'
        ? groupBy(shown, (r) => String(r.store_id), (r) => r.store_name ?? `Branch #${r.store_id}`)
        : view === 'staff'
          ? groupBy(shown, (r) => String(r.user_id ?? 'none'), (r) => r.created_by_name ?? 'Unknown')
          : [],
    [shown, view]
  );
  const totalValue = sumOf(groups, (g) => g.value);

  const groupColumns: ReportColumn<GroupRow>[] = [
    { key: 'name', label: view === 'branch' ? 'Branch' : 'Prepared by', value: (g) => g.name, render: (g) => <b>{g.name}</b> },
    { key: 'quotes', label: 'Quotes', kind: 'number' },
    { key: 'value', label: 'Quoted', kind: 'money' },
    { key: 'converted', label: 'Converted', kind: 'number' },
    { key: 'converted_value', label: 'Sold', kind: 'money' },
    { key: 'rate', label: 'Conversion', value: (g) => pct(g.rate), render: (g) => <b>{pct(g.rate)}</b> },
    { key: 'open', label: 'Open', kind: 'number' },
    { key: 'expired', label: 'Expired', kind: 'number' },
    { key: 'cancelled', label: 'Cancelled', kind: 'number' },
    { key: 'avg_days', label: 'Avg days to convert', value: (g) => (g.avg_days === null ? '' : g.avg_days.toFixed(1)), render: (g) => (g.avg_days === null ? '—' : g.avg_days.toFixed(1)) },
    { key: 'share', label: 'Share', screenOnly: true, render: (g) => <ShareBar value={g.value} total={totalValue} /> },
  ];

  const quoteTotals = { total: sumOf(shown, (r) => r.total), sale_total: sumOf(converted, (r) => r.sale_total ?? 0) };
  const groupTotals = {
    quotes: sumOf(groups, (g) => g.quotes),
    value: totalValue,
    converted: sumOf(groups, (g) => g.converted),
    converted_value: sumOf(groups, (g) => g.converted_value),
    open: sumOf(groups, (g) => g.open),
    expired: sumOf(groups, (g) => g.expired),
    cancelled: sumOf(groups, (g) => g.cancelled),
  };

  const viewLabel = view === 'branch' ? 'By branch' : view === 'staff' ? 'By staff' : 'Every quotation';
  const empty = loading || shown.length === 0;

  async function onExport(format: 'xlsx' | 'csv' | 'pdf') {
    try {
      const common = {
        title: view === 'quotes' ? title : `${title} — ${viewLabel.toLowerCase()}`,
        subtitle: stores.find((s) => String(s.id) === storeId)?.name ?? 'All branches',
        range,
        filters: [outcome ? `Status: ${OUTCOME_META[outcome as Outcome].label}` : '', search.trim() ? `Search: "${search.trim()}"` : ''].filter(Boolean),
        stats: cards.map((c) => ({ label: c.label, value: c.value })),
        printedBy: user?.name ?? null,
        currency,
      };
      if (view === 'quotes') {
        const extra: ReportColumn<QuoteRow>[] =
          format === 'pdf'
            ? []
            : [
                { key: 'valid_until', label: 'Valid until', value: (r) => (r.valid_until ? formatDate(r.valid_until, currency) : '') },
                { key: 'discount_total', label: 'Discount', kind: 'money' },
              ];
        await exportReport(format, { ...common, columns: [...quoteColumns, ...extra] as ReportColumn<unknown>[], rows: shown, totals: quoteTotals });
      } else {
        await exportReport(format, { ...common, columns: groupColumns as ReportColumn<unknown>[], rows: groups, totals: groupTotals });
      }
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not prepare the export', 'error');
    }
  }

  return (
    <>
      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-start' }, gap: 1.5 }}>
        <DateRangeBar range={range} onChange={onRangeChange} />
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0, mb: 2 }}>
          <PrintButton onPrint={() => onExport('pdf')} disabled={empty} />
          <ExportButton onExport={onExport} disabled={empty} />
        </Stack>
      </Stack>

      <Stack direction="row" spacing={1.5} sx={{ mb: 2, flexWrap: 'wrap', alignItems: 'flex-end' }} useFlexGap>
        <TextField
          size="small"
          placeholder="Search quote, customer, staff or invoice"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ minWidth: 280, flex: { xs: 1, md: 'none' } }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
        />
        <InlineSelectFilter
          label="Show"
          value={view}
          onChange={(v) => setView(v as View)}
          minWidth={180}
          options={[
            { value: 'quotes', label: 'Every quotation' },
            { value: 'branch', label: 'By branch' },
            { value: 'staff', label: 'By staff' },
          ]}
        />
        <InlineSelectFilter
          label="Status"
          value={outcome}
          onChange={setOutcome}
          minWidth={160}
          options={[
            { value: '', label: 'All' },
            { value: 'converted', label: 'Converted' },
            { value: 'open', label: 'Open' },
            { value: 'expired', label: 'Expired' },
            { value: 'cancelled', label: 'Cancelled' },
          ]}
        />
      </Stack>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, gap: 1.5, mb: 2.5 }}>
        {cards.map((c) => (
          <MetricCard key={c.label} icon={c.icon} label={c.label} value={loading ? '–' : c.value} caption={loading ? undefined : c.caption} />
        ))}
      </Box>

      {view === 'quotes' ? (
        <ReportTable<QuoteRow>
          columns={quoteColumns}
          rows={shown}
          rowKey={(r) => r.id}
          loading={loading}
          totals={quoteTotals}
          emptyLabel="No quotations were made in this period."
        />
      ) : (
        <ReportTable<GroupRow>
          key={view}
          columns={groupColumns}
          rows={groups}
          rowKey={(g) => g.key}
          loading={loading}
          totals={groupTotals}
          emptyLabel="No quotations were made in this period."
        />
      )}
    </>
  );
}
