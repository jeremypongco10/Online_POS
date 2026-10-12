import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import TextField from '@mui/material/TextField';
import Skeleton from '@mui/material/Skeleton';
import Alert from '@mui/material/Alert';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import PaidOutlinedIcon from '@mui/icons-material/PaidOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import SavingsOutlinedIcon from '@mui/icons-material/SavingsOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import PointOfSaleOutlinedIcon from '@mui/icons-material/PointOfSaleOutlined';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import AssignmentReturnOutlinedIcon from '@mui/icons-material/AssignmentReturnOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import AddShoppingCartRoundedIcon from '@mui/icons-material/AddShoppingCartRounded';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import AddBoxOutlinedIcon from '@mui/icons-material/AddBoxOutlined';
import PriceChangeOutlinedIcon from '@mui/icons-material/PriceChangeOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import PeopleOutlineOutlinedIcon from '@mui/icons-material/PeopleOutlineOutlined';
import ReceiptOutlinedIcon from '@mui/icons-material/ReceiptOutlined';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useAuth } from '../auth/AuthContext';
import { api, ApiError } from '../api/client';
import { SearchableSelect } from '../admin/SearchableSelect';
import type { DashboardData, PaymentMethodOption, Store } from '../api/types';
import { formatMoney } from '../pos/format';
import { currencySymbol, formatDate, companyToday, companyDaysAgo } from '../regional';
import { METHOD_LABELS } from '../pos/PaymentPanel';
import type { AdminSection } from '../admin/AdminLayout';
import { canAccessPos } from '../auth/posAccess';
import { storeLabel } from '../storeLabel';

/** Series colours, from the theme so they hold up in dark mode too. */
const SERIES = [
  'var(--mui-palette-primary-main)',
  'var(--mui-palette-success-main)',
  'var(--mui-palette-warning-main)',
  'var(--mui-palette-info-main)',
  'var(--mui-palette-secondary-main)',
  'var(--mui-palette-error-main)',
];
const tint = (css: string, pct: number) => `color-mix(in srgb, ${css} ${pct}%, transparent)`;
const REFRESH_MS = 60_000;

const n = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(x) ? x : 0;
};
function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const hourLabel = (h: number) => (h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`);

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** What each number and chart means, shown from the ⓘ beside it. The Help Center's Dashboard topic says the same at more length. */
const INFO = {
  sales: 'Everything rung up in completed sales, VAT included and after discounts. Voided and training sales are left out. Refunds are not taken off here — they have their own number below.',
  transactions: 'How many completed sales (receipts) there were. The small bars show how many per hour.',
  average: 'Net sales divided by transactions: what a typical customer spends per visit.',
  profit: 'Sales before VAT minus what the items sold cost you. Margin is profit as a share of sales before VAT. Items with no cost entered count their whole price as profit. Only people who can see Reports see this.',
  units: 'Every unit sold across all products (a kilo of rice counts as 1 if sold by the kilo). "Named customers" are sales with a customer attached.',
  compare: 'The percentage compares with the same time yesterday — at 11am, yesterday up to 11am — so a morning is never measured against a whole day. For a past date it compares with the whole day before.',
  drawers: 'Cash drawers open right now at any POS, whatever date you are viewing.',
  lowStock: 'Products at or below their reorder level right now. "Out" means nothing left on the shelf.',
  refunds: 'Money given back for returns on this day, however it was refunded, and how many returns.',
  voids: 'Items voided at the till, whole sales cancelled before payment, and completed sales voided, on this day.',
  utang: 'What all customers owe you right now, and how many customers owe something.',
  missingZ: 'Terminals with sales from an earlier day that no Z-reading covers yet. BIR expects one Z per terminal per business day — click to take it.',
  hourly: 'Net sales per hour. Bars are the day you are viewing; the dashed line is the whole day before. The darker bar is the current hour. Point at a bar to read it.',
  trend: 'Net sales for each of the last 14 days, ending on the day you are viewing (the darker bar). Point at a bar for that day and the 14-day average.',
  payments: 'How the money was paid. Cash is what stayed in the drawer — change given back is already taken off. "Charged to account" is what customers will pay later.',
  categories: 'The product categories that brought in the most, VAT included.',
  products: 'The products that brought in the most, with how many were sold.',
  branches: 'How each branch did on this day, with its number of sales.',
  recent: 'The latest completed sales: time, invoice, customer, cashier and how they paid.',
  stock: 'Products at or below their reorder level, most urgent first. Red means out of stock.',
};

/** A small ⓘ that explains the number beside it. */
function InfoTip({ text }: { text: string }) {
  return (
    <Tooltip title={text} arrow enterTouchDelay={0} leaveTouchDelay={6000} slotProps={{ tooltip: { sx: { fontSize: 13, lineHeight: 1.45, maxWidth: 300, p: 1.25 } } }}>
      <Box
        component="span"
        tabIndex={0}
        role="button"
        aria-label={text}
        onClick={(e) => e.stopPropagation()}
        sx={{ display: 'inline-flex', color: 'text.disabled', cursor: 'help', borderRadius: '50%', '&:hover, &:focus-visible': { color: 'text.secondary', outline: 'none' } }}
      >
        <InfoOutlinedIcon sx={{ fontSize: 15 }} />
      </Box>
    </Tooltip>
  );
}

interface Props {
  onNavigate?: (section: AdminSection) => void;
  /** Opens a section on a specific tab (e.g. Products → Add products). */
  onNavigateTab?: (to: { section: AdminSection; tab?: string }) => void;
  onBackToPos?: () => void;
}

interface Shortcut {
  key: string;
  label: string;
  hint: string;
  icon: ReactNode;
  tone: string;
  /** Any one of these lets the user use it. */
  permissions: string[];
  section: AdminSection;
  tab?: string;
}

/** The jobs people come to the Back Office for, each opening the exact tab it names. */
const SHORTCUTS: Shortcut[] = [
  { key: 'add-products', label: 'Add products', hint: 'Scan or type new items', icon: <AddBoxOutlinedIcon />, tone: SERIES[4], permissions: ['products.create'], section: 'products', tab: 'add' },
  { key: 'prices', label: 'Update prices', hint: 'Change prices in bulk', icon: <PriceChangeOutlinedIcon />, tone: SERIES[0], permissions: ['products.update'], section: 'products', tab: 'prices' },
  { key: 'stock', label: 'Adjust stock', hint: 'Counts, damages, transfers', icon: <TuneOutlinedIcon />, tone: SERIES[2], permissions: ['inventory.adjust'], section: 'inventory', tab: 'stock' },
  { key: 'orders', label: 'Purchase orders', hint: 'Order and receive stock', icon: <LocalShippingOutlinedIcon />, tone: SERIES[3], permissions: ['purchases.view'], section: 'purchasing', tab: 'purchase-orders' },
  { key: 'customers', label: 'Customers', hint: 'Points and accounts', icon: <PeopleOutlineOutlinedIcon />, tone: SERIES[1], permissions: ['customers.view'], section: 'customers' },
  { key: 'drawers', label: 'Cash drawers', hint: 'Counts and cash in/out', icon: <PointOfSaleOutlinedIcon />, tone: SERIES[1], permissions: ['cash-sessions.view'], section: 'cash', tab: 'sessions' },
  { key: 'readings', label: 'X/Z readings', hint: 'End-of-day reading', icon: <ReceiptOutlinedIcon />, tone: SERIES[5], permissions: ['readings.view'], section: 'cash', tab: 'readings' },
  { key: 'reports', label: 'Reports', hint: 'Sales, profit and stock', icon: <BarChartOutlinedIcon />, tone: SERIES[0], permissions: ['reports.view'], section: 'reports', tab: 'sales' },
  { key: 'team', label: 'Team', hint: 'Users and roles', icon: <BadgeOutlinedIcon />, tone: SERIES[4], permissions: ['users.view'], section: 'team', tab: 'users' },
];

/**
 * The Back Office home: how the day is going against the same time
 * yesterday, when the money came in, what sold, and what needs a look —
 * refreshed every minute while you watch today.
 */
export function DashboardBody({ onNavigate, onNavigateTab, onBackToPos }: Props) {
  const { user, hasPermission } = useAuth();
  const canView = hasPermission('dashboard.view');
  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState('');
  const [date, setDate] = useState(companyToday());
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [methods, setMethods] = useState<PaymentMethodOption[]>([]);
  const request = useRef(0);

  useEffect(() => {
    if (!user || !canView) return;
    api.get<Store[]>('/stores?is_active=1&per_page=100').then(setStores).catch(() => setStores([]));
    api.get<PaymentMethodOption[]>('/payment-methods?per_page=50').then(setMethods).catch(() => setMethods([]));
  }, [user, canView]);

  const load = useCallback(
    (quiet = false) => {
      if (!user || !canView) return;
      const id = ++request.current;
      if (!quiet) setLoading(true);
      const q = new URLSearchParams({ date });
      if (storeId) q.set('store_id', storeId);
      api
        .get<DashboardData>(`/reports/dashboard?${q.toString()}`)
        .then((d) => {
          if (id !== request.current) return;
          setData(d);
          setError(null);
          setUpdatedAt(new Date());
        })
        .catch((err) => {
          if (id !== request.current) return;
          // A failed background refresh keeps the figures on screen; only a failed first load blanks them.
          setError(err instanceof ApiError ? err.message : 'Could not load the dashboard');
        })
        .finally(() => id === request.current && setLoading(false));
    },
    [user, canView, date, storeId]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Live while watching today: refresh every minute, but not in a hidden tab.
  const isToday = date === companyToday();
  useEffect(() => {
    if (!isToday) return;
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(true), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [isToday, load]);

  if (!user) return null;
  if (!canView)
    return (
      <Stack sx={{ minHeight: 360, alignItems: 'center', justifyContent: 'center', gap: 1, color: 'text.secondary' }}>
        <LockOutlinedIcon sx={{ fontSize: 40 }} />
        <Typography>You don&apos;t have access to the dashboard.</Typography>
      </Stack>
    );

  const symbol = currencySymbol(user.currency);
  const money = (v: unknown) => `${symbol}${formatMoney(n(v))}`;
  const compact = (v: unknown) => {
    const x = n(v);
    const a = Math.abs(x);
    if (a >= 1_000_000) return `${symbol}${(x / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 1)}M`;
    if (a >= 1_000) return `${symbol}${(x / 1_000).toFixed(a >= 10_000 ? 0 : 1)}k`;
    return `${symbol}${Math.round(x)}`;
  };
  const methodName = (code: string) => methods.find((m) => m.code.toLowerCase() === code.toLowerCase())?.name ?? METHOD_LABELS[code] ?? code;
  const multiStore = stores.length > 1;
  const where = storeId ? (stores.find((s) => String(s.id) === storeId)?.name ?? 'this branch') : multiStore ? 'all branches' : (stores[0]?.name ?? 'your store');
  const yesterday = companyDaysAgo(1);

  return (
    <Box sx={{ pb: 3 }}>
      {/* ── Heading ─────────────────────────────────────────────── */}
      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-end' }, gap: 2, mb: 2.5 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontWeight: 800, fontSize: { xs: 22, sm: 26 }, letterSpacing: '-0.02em', lineHeight: 1.2 }}>
            {greeting()}, {user.name.split(/\s+/)[0] || user.name}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {isToday ? `Here's how ${where} is doing today.` : `${where[0].toUpperCase()}${where.slice(1)} on ${formatDate(date, user.currency)}.`}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
          <Chip label="Today" clickable color={isToday ? 'primary' : 'default'} variant={isToday ? 'filled' : 'outlined'} onClick={() => setDate(companyToday())} sx={{ fontWeight: 700 }} />
          <Chip label="Yesterday" clickable color={date === yesterday ? 'primary' : 'default'} variant={date === yesterday ? 'filled' : 'outlined'} onClick={() => setDate(yesterday)} sx={{ fontWeight: 700 }} />
          <TextField
            type="date"
            size="small"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            slotProps={{ htmlInput: { max: companyToday(), 'aria-label': 'Date' } }}
            sx={{ width: 150 }}
          />
          {multiStore && (
            <SearchableSelect
              value={storeId}
              onChange={setStoreId}
              sx={{ minWidth: 200 }}
              options={[{ value: '', label: 'All branches' }, ...stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))]}
            />
          )}
          <Tooltip title={updatedAt ? `Updated ${updatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${isToday ? ' · refreshes every minute' : ''}` : 'Refresh'}>
            <span>
              <IconButton onClick={() => load(true)} disabled={loading} aria-label="Refresh" sx={{ border: '1px solid', borderColor: 'divider' }}>
                <RefreshRoundedIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
      </Stack>

      {error && (
        <Alert
          severity={data ? 'warning' : 'error'}
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => load()}>
              Try again
            </Button>
          }
        >
          {data ? `Couldn't refresh — showing figures from ${updatedAt?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) ?? 'earlier'}. ${error}` : error}
        </Alert>
      )}

      {!data ? (
        loading ? <DashboardSkeleton /> : null
      ) : (
        <Dashboard
          data={data}
          money={money}
          compact={compact}
          methodName={methodName}
          multiStore={multiStore && !storeId}
          onNavigate={onNavigate}
          onOpenReadings={() => (onNavigateTab ? onNavigateTab({ section: 'cash', tab: 'readings' }) : onNavigate?.('cash'))}
          currency={user.currency}
          shortcuts={
            <Shortcuts
              items={SHORTCUTS.filter((s) => s.permissions.some((p) => hasPermission(p)))}
              newSale={onBackToPos && canAccessPos(user) ? onBackToPos : undefined}
              onOpen={(s) => (onNavigateTab ? onNavigateTab({ section: s.section, tab: s.tab }) : onNavigate?.(s.section))}
            />
          }
        />
      )}
    </Box>
  );
}

// ── The board itself ────────────────────────────────────────────────────

function Dashboard({
  data,
  money,
  compact,
  methodName,
  multiStore,
  onNavigate,
  onOpenReadings,
  currency,
  shortcuts,
}: {
  onOpenReadings: () => void;
  shortcuts: ReactNode;
  data: DashboardData;
  money: (v: unknown) => string;
  compact: (v: unknown) => string;
  methodName: (code: string) => string;
  multiStore: boolean;
  onNavigate?: (section: AdminSection) => void;
  currency: string | null | undefined;
}) {
  const f = data.figures;
  const p = data.previous;
  const vs = data.compare_label;

  // Running total through the day, for the sales sparkline.
  const hours = useMemo(() => {
    const byHour = new Map(data.hourly.map((h) => [n(h.hour), h]));
    const last = data.is_today ? data.now_hour : 23;
    const first = data.hourly.length ? Math.min(...data.hourly.map((h) => n(h.hour))) : 0;
    let running = 0;
    const cumulative: number[] = [];
    const counts: number[] = [];
    for (let h = first; h <= last; h++) {
      running += n(byHour.get(h)?.total);
      cumulative.push(running);
      counts.push(n(byHour.get(h)?.sale_count));
    }
    return { cumulative, counts };
  }, [data]);

  const missingZ = data.missing_z ?? 0;
  const margin = f.profit !== null && f.net && f.net > 0 ? (f.profit / f.net) * 100 : null;

  return (
    <Stack spacing={2}>
      {/* ── Headline figures ────────────────────────────────────── */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: `repeat(${f.profit !== null ? 5 : 4}, 1fr)` }, gap: 1.5 }}>
        <Kpi info={INFO.sales} icon={<PaidOutlinedIcon />} tone={SERIES[0]} label="Net sales" value={money(f.sales)} now={f.sales} before={p.sales} vs={vs} spark={hours.cumulative} />
        <Kpi info={INFO.transactions} icon={<ReceiptLongOutlinedIcon />} tone={SERIES[3]} label="Transactions" value={f.transactions.toLocaleString()} now={f.transactions} before={p.transactions} vs={vs} spark={hours.counts} bars />
        <Kpi info={INFO.average} icon={<ShoppingCartOutlinedIcon />} tone={SERIES[4]} label="Average sale" value={money(f.average)} now={f.average} before={p.average} vs={vs} />
        {f.profit !== null && (
          <Kpi
            info={INFO.profit}
            icon={<SavingsOutlinedIcon />}
            tone={SERIES[1]}
            label="Gross profit"
            value={money(f.profit)}
            now={f.profit}
            before={p.profit}
            vs={vs}
            extra={margin !== null ? `${margin.toFixed(1)}% margin` : undefined}
          />
        )}
        <Kpi info={INFO.units} icon={<Inventory2OutlinedIcon />} tone={SERIES[2]} label="Items sold" value={formatQty(f.units)} now={f.units} before={p.units} vs={vs} extra={f.customers ? `${f.customers} named customer${f.customers === 1 ? '' : 's'}` : undefined} />
      </Box>

      {/* ── Things that need a look ─────────────────────────────── */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: `repeat(${missingZ > 0 ? 6 : 5}, 1fr)` }, gap: 1 }}>
        {/* Only when a terminal is missing its Z — first, because it's the one with a deadline. */}
        {missingZ > 0 && (
          <Signal
            info={INFO.missingZ}
            icon={<ReceiptLongOutlinedIcon />}
            tone={SERIES[5]}
            label="Missing Z-reading"
            value={String(missingZ)}
            note={missingZ === 1 ? 'terminal' : 'terminals'}
            alert
            onClick={onOpenReadings}
          />
        )}
        <Signal info={INFO.drawers} icon={<PointOfSaleOutlinedIcon />} tone={SERIES[1]} label="Open drawers" value={String(data.open_drawers)} onClick={() => onNavigate?.('cash')} />
        <Signal
          info={INFO.lowStock}
          icon={<WarningAmberRoundedIcon />}
          tone={data.out_of_stock_count > 0 ? SERIES[5] : SERIES[2]}
          label="Low stock"
          value={String(data.low_stock_count)}
          note={data.out_of_stock_count ? `${data.out_of_stock_count} out` : undefined}
          alert={data.out_of_stock_count > 0}
          onClick={() => onNavigate?.('inventory')}
        />
        <Signal info={INFO.refunds} icon={<AssignmentReturnOutlinedIcon />} tone={SERIES[3]} label="Refunds" value={money(data.refunds.total)} note={data.refunds.count ? `${data.refunds.count}×` : undefined} onClick={() => onNavigate?.('returns')} />
        <Signal info={INFO.voids} icon={<BlockOutlinedIcon />} tone={SERIES[5]} label="Voids" value={String(data.voids)} onClick={() => onNavigate?.('reports')} />
        <Signal
          info={INFO.utang}
          icon={<AccountBalanceWalletOutlinedIcon />}
          tone={SERIES[2]}
          label="Customer balances"
          value={money(data.utang.total)}
          note={data.utang.customers ? `${data.utang.customers} customer${data.utang.customers === 1 ? '' : 's'}` : undefined}
          onClick={() => onNavigate?.('customers')}
        />
      </Box>

      {shortcuts}

      {/* ── When the money came in, and how ─────────────────────── */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '2fr 1fr' }, gap: 2 }}>
        <Panel info={INFO.hourly} title="Sales by hour" hint={`Bars: ${data.is_today ? 'today' : formatDate(data.date, currency)} · line: the day before`}>
          <HourlyChart data={data} money={money} compact={compact} />
        </Panel>
        <Panel info={INFO.payments} title="How customers paid">
          <PaymentDonut rows={data.payment_breakdown} total={f.sales} money={money} methodName={methodName} />
        </Panel>
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '2fr 1fr' }, gap: 2 }}>
        <Panel info={INFO.trend} title="Last 14 days" hint="Net sales per day" action={<PanelLink onClick={() => onNavigate?.('reports')}>Reports</PanelLink>}>
          <TrendChart data={data} money={money} compact={compact} currency={currency} />
        </Panel>
        <Panel info={INFO.categories} title="Top categories">
          <BarList rows={data.categories.map((c) => ({ key: String(c.category_id ?? 'none'), label: c.name, value: n(c.total) }))} money={money} empty="Nothing sold yet." />
        </Panel>
      </Box>

      {/* ── What sold, where ────────────────────────────────────── */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: multiStore ? '1fr 1fr' : '1fr' }, gap: 2 }}>
        <Panel info={INFO.products} title="Top products" action={<PanelLink onClick={() => onNavigate?.('products')}>Products</PanelLink>}>
          <BarList
            rows={data.top_products.map((t) => ({ key: String(t.product_id ?? t.product_name), label: t.product_name ?? 'Item', value: n(t.total_revenue), note: `${formatQty(n(t.total_quantity))} sold` }))}
            money={money}
            empty="Nothing sold yet."
            ranked
          />
        </Panel>
        {multiStore && (
          <Panel info={INFO.branches} title="Branches">
            <BarList
              rows={data.sales_by_store.map((s) => ({
                key: String(s.store_id),
                label: s.store_code ? `${s.store_name} (${s.store_code})` : (s.store_name ?? `#${s.store_id}`),
                value: n(s.total_sales),
                note: `${n(s.transaction_count).toLocaleString()} sales`,
              }))}
              money={money}
              empty="No branch has sold yet."
            />
          </Panel>
        )}
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '2fr 1fr' }, gap: 2 }}>
        <Panel info={INFO.recent} title="Latest sales" action={<PanelLink onClick={() => onNavigate?.('reports')}>All sales</PanelLink>}>
          <RecentSales rows={data.recent_sales} money={money} methodName={methodName} multiStore={multiStore} />
        </Panel>
        <Panel info={INFO.stock} title="Stock alerts" hint={data.low_stock_count ? `${data.low_stock_count} at or below reorder level` : undefined} action={<PanelLink onClick={() => onNavigate?.('inventory')}>Inventory</PanelLink>}>
          <StockAlerts rows={data.low_stock} multiStore={multiStore} />
        </Panel>
      </Box>
    </Stack>
  );
}

const formatQty = (v: number) => (Number.isInteger(v) ? v.toLocaleString() : (Math.round(v * 100) / 100).toLocaleString());

// ── Pieces ──────────────────────────────────────────────────────────────

/** One-click tiles to the jobs people do most; only the ones this role can use. */
function Shortcuts({ items, newSale, onOpen }: { items: Shortcut[]; newSale?: () => void; onOpen: (s: Shortcut) => void }) {
  if (items.length === 0 && !newSale) return null;
  const tile = (key: string, label: string, hint: string, icon: ReactNode, tone: string, onClick: () => void, primary = false) => (
    <Box
      key={key}
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        p: 1.25,
        textAlign: 'left',
        font: 'inherit',
        cursor: 'pointer',
        borderRadius: '12px',
        border: '1px solid',
        borderColor: primary ? tone : 'divider',
        color: primary ? 'var(--mui-palette-primary-contrastText)' : 'text.primary',
        bgcolor: primary ? tone : 'background.paper',
        minWidth: 0,
        transition: 'border-color .15s, transform .15s, box-shadow .15s',
        '&:hover': { borderColor: tone, transform: 'translateY(-1px)', boxShadow: `0 6px 16px ${tint(tone, 18)}` },
        '&:focus-visible': { outline: `2px solid ${tone}`, outlineOffset: 2 },
      }}
    >
      <Box
        sx={{
          width: 36,
          height: 36,
          flexShrink: 0,
          borderRadius: '10px',
          display: 'grid',
          placeItems: 'center',
          color: primary ? 'inherit' : tone,
          bgcolor: primary ? 'rgba(255,255,255,0.18)' : tint(tone, 14),
          '& svg': { fontSize: 20 },
        }}
      >
        {icon}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>
          {label}
        </Typography>
        <Typography variant="caption" sx={{ display: 'block', opacity: primary ? 0.85 : 1, color: primary ? 'inherit' : 'text.secondary' }} noWrap>
          {hint}
        </Typography>
      </Box>
    </Box>
  );
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'block', mb: 1 }}>
        Shortcuts
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 1 }}>
        {newSale && tile('new-sale', 'New sale', 'Open the POS', <AddShoppingCartRoundedIcon />, 'var(--mui-palette-primary-main)', newSale, true)}
        {items.map((s) => tile(s.key, s.label, s.hint, s.icon, s.tone, () => onOpen(s)))}
      </Box>
    </Box>
  );
}

function Panel({ title, hint, info, action, children }: { title: string; hint?: string; info?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ p: 2, border: '1px solid', borderColor: 'divider', borderRadius: '16px', bgcolor: 'background.paper', minWidth: 0 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, mb: 1.5 }}>
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Typography sx={{ fontWeight: 800, fontSize: 15 }}>{title}</Typography>
            {info && <InfoTip text={info} />}
          </Stack>
          {hint && (
            <Typography variant="caption" color="text.secondary">
              {hint}
            </Typography>
          )}
        </Box>
        {action}
      </Stack>
      {children}
    </Box>
  );
}

function PanelLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button size="small" endIcon={<ArrowForwardRoundedIcon />} onClick={onClick} sx={{ flexShrink: 0, fontWeight: 700 }}>
      {children}
    </Button>
  );
}

function Delta({ now, before, vs }: { now: number; before: number | null; vs: string }) {
  if (before === null) return null;
  if (before === 0) {
    return (
      <Typography variant="caption" color="text.secondary">
        {now > 0 ? `Nothing ${vs}` : `Same as ${vs}`}
      </Typography>
    );
  }
  const pct = ((now - before) / Math.abs(before)) * 100;
  const up = pct > 0.05;
  const down = pct < -0.05;
  const css = up ? 'var(--mui-palette-success-main)' : down ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-text-secondary)';
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', minWidth: 0 }}>
      <Box component="span" sx={{ px: 0.75, py: 0.1, borderRadius: 999, fontSize: 12, fontWeight: 800, color: css, bgcolor: tint(css, 12), whiteSpace: 'nowrap' }}>
        {up ? '▲' : down ? '▼' : '•'} {Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0)}%
      </Box>
      <Typography variant="caption" color="text.secondary" noWrap>
        vs {vs}
      </Typography>
    </Stack>
  );
}

function Kpi({
  info,
  icon,
  tone,
  label,
  value,
  now,
  before,
  vs,
  spark,
  bars,
  extra,
}: {
  info?: string;
  icon: ReactNode;
  tone: string;
  label: string;
  value: string;
  now: number;
  before: number | null;
  vs: string;
  spark?: number[];
  bars?: boolean;
  extra?: string;
}) {
  return (
    <Box sx={{ p: 2, border: '1px solid', borderColor: 'divider', borderRadius: '16px', bgcolor: 'background.paper', minWidth: 0, position: 'relative', overflow: 'hidden' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Box sx={{ width: 34, height: 34, borderRadius: '10px', display: 'grid', placeItems: 'center', color: tone, bgcolor: tint(tone, 14), '& svg': { fontSize: 19 } }}>{icon}</Box>
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 700 }} noWrap>
          {label}
        </Typography>
        {info && <InfoTip text={info} />}
      </Stack>
      <Typography sx={{ mt: 1.25, fontWeight: 800, fontSize: 26, lineHeight: 1.1, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }} noWrap>
        {value}
      </Typography>
      <Tooltip title={INFO.compare} arrow placement="bottom-start" slotProps={{ tooltip: { sx: { fontSize: 13, lineHeight: 1.45, maxWidth: 300, p: 1.25 } } }}>
        <Box sx={{ mt: 0.75, minHeight: 22, width: 'fit-content', maxWidth: '100%', cursor: 'help' }}>
          <Delta now={now} before={before} vs={vs} />
        </Box>
      </Tooltip>
      {extra && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
          {extra}
        </Typography>
      )}
      {spark && spark.length > 1 && <Sparkline values={spark} tone={tone} bars={bars} />}
    </Box>
  );
}

function Sparkline({ values, tone, bars }: { values: number[]; tone: string; bars?: boolean }) {
  const max = Math.max(1, ...values);
  const w = 90;
  const h = 30;
  const step = w / Math.max(1, values.length - (bars ? 0 : 1));
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 3) - 1.5).toFixed(1)}`).join(' ');
  return (
    <Box component="svg" viewBox={`0 0 ${w} ${h}`} aria-hidden sx={{ position: 'absolute', right: 14, top: 16, width: 90, height: 30, opacity: 0.9 }}>
      {bars ? (
        values.map((v, i) => <rect key={i} x={i * step + step * 0.15} width={step * 0.7} y={h - (v / max) * (h - 2)} height={(v / max) * (h - 2)} rx={1} fill={tone} opacity={0.75} />)
      ) : (
        <>
          <polygon points={`0,${h} ${pts} ${w},${h}`} fill={tint(tone, 14)} />
          <polyline points={pts} fill="none" stroke={tone} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
        </>
      )}
    </Box>
  );
}

function Signal({ info, icon, tone, label, value, note, alert, onClick }: { info?: string; icon: ReactNode; tone: string; label: string; value: string; note?: string; alert?: boolean; onClick?: () => void }) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        p: 1.25,
        pr: 1.5,
        textAlign: 'left',
        font: 'inherit',
        color: 'text.primary',
        cursor: 'pointer',
        borderRadius: '12px',
        border: '1px solid',
        borderColor: alert ? tint(tone, 45) : 'divider',
        bgcolor: alert ? tint(tone, 7) : 'background.paper',
        minWidth: 0,
        transition: 'border-color .15s, transform .15s',
        '&:hover': { borderColor: tone, transform: 'translateY(-1px)' },
      }}
    >
      <Box sx={{ width: 30, height: 30, flexShrink: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', color: tone, bgcolor: tint(tone, 14), '& svg': { fontSize: 17 } }}>{icon}</Box>
      <Box sx={{ minWidth: 0 }}>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }} noWrap>
            {label}
          </Typography>
          {info && <InfoTip text={info} />}
        </Stack>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline' }}>
          <Typography sx={{ fontWeight: 800, fontSize: 16, fontVariantNumeric: 'tabular-nums' }} noWrap>
            {value}
          </Typography>
          {note && (
            <Typography variant="caption" sx={{ fontWeight: 700, color: alert ? tone : 'text.secondary' }} noWrap>
              {note}
            </Typography>
          )}
        </Stack>
      </Box>
    </Box>
  );
}

/**
 * Column chart drawn in HTML (bars) with an SVG overlay (comparison line),
 * so the bars stay crisp at any width. Hovering a column reads it out.
 */
function ColumnChart({
  labels,
  values,
  compare,
  highlight,
  readout,
  compact,
  height = 220,
  tone = SERIES[0],
}: {
  labels: string[];
  values: number[];
  compare?: number[];
  highlight?: number;
  readout: (i: number) => ReactNode;
  compact: (v: unknown) => string;
  height?: number;
  tone?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(1, ...values, ...(compare ?? [])));
  const count = values.length;
  const every = count > 16 ? 3 : count > 10 ? 2 : 1;
  const linePts = compare?.map((v, i) => `${((i + 0.5) / count) * 100},${100 - (v / max) * 100}`).join(' ');
  const shown = hover ?? highlight ?? null;

  return (
    <Box>
      <Box sx={{ minHeight: 40, mb: 1 }}>{shown !== null ? readout(shown) : null}</Box>
      <Stack direction="row" sx={{ height }}>
        {/* y axis */}
        <Stack sx={{ width: 48, justifyContent: 'space-between', pr: 1, pb: 3, textAlign: 'right' }}>
          {[max, max / 2, 0].map((v) => (
            <Typography key={v} variant="caption" color="text.secondary" sx={{ fontSize: 11, lineHeight: 1 }}>
              {compact(v)}
            </Typography>
          ))}
        </Stack>
        <Stack sx={{ flex: 1, minWidth: 0 }}>
          <Box
            sx={{
              position: 'relative',
              flex: 1,
              borderBottom: '1px solid',
              borderColor: 'divider',
              backgroundImage: 'linear-gradient(to bottom, var(--mui-palette-divider) 1px, transparent 1px)',
              backgroundSize: '100% 50%',
            }}
          >
            <Stack direction="row" sx={{ position: 'absolute', inset: 0, alignItems: 'flex-end', gap: count > 20 ? '2px' : '6px', px: '2px' }} onMouseLeave={() => setHover(null)}>
              {values.map((v, i) => (
                <Box
                  key={i}
                  onMouseEnter={() => setHover(i)}
                  onClick={() => setHover(i)}
                  sx={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', cursor: 'default', borderRadius: '6px', bgcolor: hover === i ? 'action.hover' : 'transparent' }}
                >
                  <Box
                    sx={{
                      width: '100%',
                      height: `${(v / max) * 100}%`,
                      minHeight: v > 0 ? 3 : 0,
                      borderRadius: '6px 6px 2px 2px',
                      bgcolor: i === highlight || i === hover ? tone : tint(tone, 55),
                      transition: 'height .4s ease, background-color .15s',
                    }}
                  />
                </Box>
              ))}
            </Stack>
            {linePts && (
              <Box component="svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}>
                <polyline points={linePts} fill="none" stroke="var(--mui-palette-text-secondary)" strokeWidth={1.5} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              </Box>
            )}
          </Box>
          {/* x axis */}
          <Stack direction="row" sx={{ height: 24, pt: 0.75, gap: count > 20 ? '2px' : '6px', px: '2px' }}>
            {labels.map((l, i) => (
              <Typography key={i} variant="caption" color={i === highlight ? 'text.primary' : 'text.secondary'} sx={{ flex: 1, textAlign: 'center', fontSize: 11, fontWeight: i === highlight ? 800 : 500, whiteSpace: 'nowrap', overflow: 'visible' }}>
                {i % every === 0 || i === highlight ? l : ''}
              </Typography>
            ))}
          </Stack>
        </Stack>
      </Stack>
    </Box>
  );
}

/** A round upper bound for the y axis: 1, 2, 2.5 or 5 times a power of ten. */
function niceMax(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

function Readout({ title, value, note }: { title: string; value: string; note?: string }) {
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
      <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 700 }}>
        {title}
      </Typography>
      <Typography sx={{ fontWeight: 800, fontSize: 20, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
      {note && (
        <Typography variant="caption" color="text.secondary">
          {note}
        </Typography>
      )}
    </Stack>
  );
}

function HourlyChart({ data, money, compact }: { data: DashboardData; money: (v: unknown) => string; compact: (v: unknown) => string }) {
  const today = new Map(data.hourly.map((h) => [n(h.hour), h]));
  const before = new Map(data.hourly_previous.map((h) => [n(h.hour), h]));
  const used = [...today.keys(), ...before.keys()];
  // Trading hours: whatever had sales, and at least 8am–8pm.
  const first = Math.min(8, ...used);
  const last = Math.max(20, ...used);
  const span = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const nowIndex = data.is_today ? span.indexOf(data.now_hour) : -1;

  if (data.hourly.length === 0 && data.hourly_previous.length === 0) return <Empty>No sales yet{data.is_today ? ' today' : ''}.</Empty>;

  return (
    <ColumnChart
      labels={span.map(hourLabel)}
      values={span.map((h) => n(today.get(h)?.total))}
      compare={span.map((h) => n(before.get(h)?.total))}
      highlight={nowIndex >= 0 ? nowIndex : undefined}
      compact={compact}
      readout={(i) => {
        const h = span[i];
        const t = today.get(h);
        return (
          <Readout
            title={`${hourLabel(h)}–${hourLabel((h + 1) % 24)}${i === nowIndex ? ' (now)' : ''}`}
            value={money(t?.total ?? 0)}
            note={`${n(t?.sale_count)} sale${n(t?.sale_count) === 1 ? '' : 's'} · day before ${money(before.get(h)?.total ?? 0)}`}
          />
        );
      }}
    />
  );
}

function TrendChart({ data, money, compact, currency }: { data: DashboardData; money: (v: unknown) => string; compact: (v: unknown) => string; currency: string | null | undefined }) {
  const byDate = new Map(data.trend.map((d) => [d.date, d]));
  const end = new Date(`${data.date}T00:00:00`);
  const days = Array.from({ length: 14 }, (_, i) => iso(new Date(end.getTime() - (13 - i) * 86_400_000)));
  const values = days.map((d) => n(byDate.get(d)?.total));
  const total = values.reduce((a, b) => a + b, 0);
  const withSales = values.filter((v) => v > 0).length;
  const weekday = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-PH', { weekday: 'short' });

  if (total === 0) return <Empty>No sales in the last 14 days.</Empty>;

  return (
    <ColumnChart
      labels={days.map((d) => `${weekday(d)[0]}${new Date(`${d}T00:00:00`).getDate()}`)}
      values={values}
      highlight={13}
      compact={compact}
      tone={SERIES[1]}
      height={200}
      readout={(i) => {
        const d = byDate.get(days[i]);
        return (
          <Readout
            title={`${weekday(days[i])}, ${formatDate(days[i], currency)}`}
            value={money(d?.total ?? 0)}
            note={`${n(d?.sale_count)} sale${n(d?.sale_count) === 1 ? '' : 's'} · 14-day average ${money(withSales ? total / 14 : 0)}`}
          />
        );
      }}
    />
  );
}

function PaymentDonut({ rows, total, money, methodName }: { rows: DashboardData['payment_breakdown']; total: number; money: (v: unknown) => string; methodName: (c: string) => string }) {
  const sum = rows.reduce((t, r) => t + n(r.total_amount), 0);
  if (sum <= 0) return <Empty>No payments yet.</Empty>;
  const R = 15.9155; // circumference 100, so dash lengths read as percentages
  let offset = 25;
  return (
    <Stack spacing={2} sx={{ alignItems: 'center' }}>
      <Box sx={{ position: 'relative', width: 168, height: 168 }}>
        <svg viewBox="0 0 42 42" width="168" height="168" role="img" aria-label="Payment methods">
          <circle cx="21" cy="21" r={R} fill="none" stroke="var(--mui-palette-action-hover)" strokeWidth="5" />
          {rows.map((r, i) => {
            const pct = (n(r.total_amount) / sum) * 100;
            const seg = (
              <circle key={r.method} cx="21" cy="21" r={R} fill="none" stroke={SERIES[i % SERIES.length]} strokeWidth="5" strokeDasharray={`${Math.max(0, pct - 0.6)} ${100 - Math.max(0, pct - 0.6)}`} strokeDashoffset={offset} />
            );
            offset -= pct;
            return seg;
          })}
        </svg>
        <Stack sx={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Typography variant="caption" color="text.secondary">
            Net sales
          </Typography>
          <Typography sx={{ fontWeight: 800, fontSize: 17, fontVariantNumeric: 'tabular-nums' }}>{money(total)}</Typography>
        </Stack>
      </Box>
      <Stack spacing={0.75} sx={{ width: '100%' }}>
        {rows.map((r, i) => (
          <Stack key={r.method} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: SERIES[i % SERIES.length], flexShrink: 0 }} />
            <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
              {methodName(r.method)}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              {money(r.total_amount)}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ width: 40, textAlign: 'right' }}>
              {((n(r.total_amount) / sum) * 100).toFixed(0)}%
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Stack>
  );
}

function BarList({ rows, money, empty, ranked }: { rows: { key: string; label: string; value: number; note?: string }[]; money: (v: unknown) => string; empty: string; ranked?: boolean }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Stack spacing={1.5}>
      {rows.map((r, i) => (
        <Box key={r.key}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', mb: 0.5 }}>
            {ranked && (
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 800, width: 14 }}>
                {i + 1}
              </Typography>
            )}
            <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }} noWrap>
              {r.label}
            </Typography>
            {r.note && (
              <Typography variant="caption" color="text.secondary" noWrap>
                {r.note}
              </Typography>
            )}
            <Typography variant="body2" sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
              {money(r.value)}
            </Typography>
          </Stack>
          <Box sx={{ height: 8, borderRadius: 999, bgcolor: 'action.hover', overflow: 'hidden', ml: ranked ? '22px' : 0 }}>
            <Box sx={{ height: '100%', width: `${(r.value / max) * 100}%`, borderRadius: 999, bgcolor: SERIES[i % SERIES.length], transition: 'width .4s ease' }} />
          </Box>
        </Box>
      ))}
    </Stack>
  );
}

function RecentSales({ rows, money, methodName, multiStore }: { rows: DashboardData['recent_sales']; money: (v: unknown) => string; methodName: (c: string) => string; multiStore: boolean }) {
  if (rows.length === 0) return <Empty>No sales yet.</Empty>;
  return (
    <Box>
      {rows.map((s, i) => (
        <Stack key={s.id} direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 1, borderTop: i === 0 ? 0 : '1px solid', borderColor: 'divider' }}>
          <Typography variant="body2" color="text.secondary" sx={{ width: 62, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
            {new Date(s.sale_date.replace(' ', 'T')).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </Typography>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
              {s.invoice_number}
              {s.customer_name ? ` · ${s.customer_name}` : ''}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
              {[s.cashier_name, multiStore ? s.store_name : null, s.methods ? s.methods.split(',').map(methodName).join(' + ') : null].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
          <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(s.total)}</Typography>
        </Stack>
      ))}
    </Box>
  );
}

function StockAlerts({ rows, multiStore }: { rows: DashboardData['low_stock']; multiStore: boolean }) {
  if (rows.length === 0) return <Empty>All stock levels look good.</Empty>;
  return (
    <Box>
      {rows.map((r, i) => {
        const out = n(r.quantity) <= 0;
        const css = out ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-warning-main)';
        return (
          <Stack key={r.id} direction="row" spacing={1.25} sx={{ alignItems: 'center', py: 1, borderTop: i === 0 ? 0 : '1px solid', borderColor: 'divider' }}>
            <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: css, flexShrink: 0 }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                {r.product_name}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                {[r.sku, multiStore ? r.store_name : null, `reorder at ${formatQty(n(r.reorder_level))}`].filter(Boolean).join(' · ')}
              </Typography>
            </Box>
            <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: 999, fontSize: 12, fontWeight: 800, color: css, bgcolor: tint(css, 12), whiteSpace: 'nowrap' }}>
              {out ? 'Out' : `${formatQty(n(r.quantity))} left`}
            </Box>
          </Stack>
        );
      })}
    </Box>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <Stack sx={{ minHeight: 160, alignItems: 'center', justifyContent: 'center', color: 'text.secondary' }}>
      <Typography variant="body2">{children}</Typography>
    </Stack>
  );
}

function DashboardSkeleton() {
  const card = { borderRadius: '16px' };
  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(5, 1fr)' }, gap: 1.5 }}>
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} variant="rounded" height={132} sx={card} />
        ))}
      </Box>
      <Skeleton variant="rounded" height={56} sx={card} />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '2fr 1fr' }, gap: 2 }}>
        <Skeleton variant="rounded" height={320} sx={card} />
        <Skeleton variant="rounded" height={320} sx={card} />
      </Box>
    </Stack>
  );
}
