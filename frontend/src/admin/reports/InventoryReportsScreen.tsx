import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type {
  Category,
  CurrentStockRow,
  DashboardData,
  InventoryValuation,
  PurchasesBySupplierRow,
  StockAdjustmentRow,
  StockMovementRow,
  StockTransferRow,
  StockVelocityRow,
  Store,
} from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { formatMoney } from '../../pos/format';
import { currencySymbol, formatDate, formatDateTime } from '../../regional';
import { MetricCard } from '../SummaryCards';
import { InlineSelectFilter } from '../InlineSelectFilter';
import { MOVEMENT_META, type MovementType } from '../inventoryUtils';
import { MovementTypeBadge } from '../InventoryBadges';
import { ReportTable } from './ReportTable';
import { CreatePurchaseOrdersDialog, type ReorderCandidate } from './CreatePurchaseOrdersDialog';
import { DateRangeBar, ExportButton, ReportHeader, ReportPicker, ShareBar, type ReportOption } from './ReportKit';
import { defaultRange, exportReport, num, qtyText, sumOf, type DateRange, type ReportColumn } from './reportUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import Tooltip from '@mui/material/Tooltip';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import SyncAltOutlinedIcon from '@mui/icons-material/SyncAltOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import RemoveShoppingCartOutlinedIcon from '@mui/icons-material/RemoveShoppingCartOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import AddShoppingCartOutlinedIcon from '@mui/icons-material/AddShoppingCartOutlined';
import HourglassBottomOutlinedIcon from '@mui/icons-material/HourglassBottomOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import PendingActionsOutlinedIcon from '@mui/icons-material/PendingActionsOutlined';

type LowStockRow = DashboardData['low_stock'][number];
type ReportType = 'valuation' | 'current-stock' | 'low-stock' | 'reorder' | 'slow' | 'movement' | 'adjustments' | 'transfers' | 'purchases';

const GROUPS: { label: string; options: ReportOption<ReportType>[] }[] = [
  {
    label: 'Stock now',
    options: [
      { value: 'valuation', label: 'Valuation', icon: <AccountBalanceWalletOutlinedIcon /> },
      { value: 'current-stock', label: 'Current stock', icon: <Inventory2OutlinedIcon /> },
      { value: 'low-stock', label: 'Low stock', icon: <WarningAmberOutlinedIcon /> },
    ],
  },
  {
    label: 'Plan',
    options: [
      { value: 'reorder', label: 'Reorder suggestions', icon: <AddShoppingCartOutlinedIcon /> },
      { value: 'slow', label: 'Slow-moving stock', icon: <HourglassBottomOutlinedIcon /> },
    ],
  },
  {
    label: 'Movement',
    options: [
      { value: 'movement', label: 'Movement summary', icon: <SyncAltOutlinedIcon /> },
      { value: 'adjustments', label: 'Adjustments', icon: <TuneOutlinedIcon /> },
      { value: 'transfers', label: 'Transfers', icon: <SwapHorizOutlinedIcon /> },
    ],
  },
  {
    label: 'Purchasing',
    options: [{ value: 'purchases', label: 'Purchases by supplier', icon: <LocalShippingOutlinedIcon /> }],
  },
];

const INFO: Record<ReportType, { title: string; description: string }> = {
  valuation: { title: 'Inventory valuation', description: 'What the stock on your shelves is worth at cost, branch by branch.' },
  'current-stock': { title: 'Current stock', description: 'Every product on hand, with its reorder level and value at cost.' },
  'low-stock': { title: 'Low stock', description: 'Products at or below their reorder level — your reorder list.' },
  movement: { title: 'Movement summary', description: 'Stock in and out for the period, by kind of movement.' },
  adjustments: { title: 'Stock adjustments', description: 'Every manual correction: counts, damages, expiries and the reasons given.' },
  transfers: { title: 'Stock transfers', description: 'Stock moved between branches, in and out.' },
  reorder: { title: 'Reorder suggestions', description: 'What will run out soon at the pace it sells, and how much more to order to cover the next 30 days — after what is already on approved purchase orders.' },
  slow: { title: 'Slow-moving stock', description: "Stock on your shelves that hasn't sold in a while, and the money tied up in it." },
  purchases: { title: 'Purchases by supplier', description: 'What you ordered from each supplier, what has arrived, and how long deliveries take.' },
};

const SLOW_DAYS = ['30', '60', '90', '180'];
const COVER_DAYS = ['7', '14', '30'];

const DATED: ReportType[] = ['movement', 'adjustments', 'transfers', 'purchases'];
const PAGED: ReportType[] = ['current-stock', 'adjustments', 'transfers'];
const PAGE_SIZE = 50;

/** Stock reports — what you hold and what it's worth, and how it moved. */
export function InventoryReportsScreen() {
  const { user, hasPermission } = useAuth();
  const notify = useSnackbar();
  const currency = user?.currency;
  const [poOpen, setPoOpen] = useState(false);
  const symbol = currencySymbol(currency);
  const money = (v: unknown) => `${symbol}${formatMoney(num(v))}`;

  const [stores, setStores] = useState<Store[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [storeId, setStoreId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [slowDays, setSlowDays] = useState('60');
  const [coverDays, setCoverDays] = useState('14');
  const [range, setRange] = useState<DateRange>(defaultRange);
  const [reportType, setReportType] = useState<ReportType>('valuation');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<unknown[]>([]);
  const [movement, setMovement] = useState<StockMovementRow[]>([]);

  useEffect(() => {
    api.get<Store[]>('/stores?per_page=100').then(setStores).catch(() => setStores([]));
    api.get<Category[]>('/categories?per_page=200').then(setCategories).catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    setPage(1);
  }, [reportType, storeId, categoryId, range]);

  const baseQuery = useMemo(() => {
    const q = new URLSearchParams();
    if (storeId) q.set('store_id', storeId);
    if (categoryId && reportType === 'current-stock') q.set('category_id', categoryId);
    if (DATED.includes(reportType)) {
      if (range.from) q.set('from', range.from);
      if (range.to) q.set('to', range.to);
    }
    if (reportType === 'slow') {
      q.set('mode', 'slow');
      q.set('days', slowDays);
    }
    if (reportType === 'reorder') {
      q.set('mode', 'reorder');
      q.set('days', coverDays);
    }
    return q;
  }, [storeId, categoryId, range, reportType, slowDays, coverDays]);

  const endpoint: Record<ReportType, string> = {
    valuation: '/reports/inventory-valuation',
    'current-stock': '/reports/current-stock',
    'low-stock': '/reports/low-stock',
    movement: '/reports/stock-movement',
    adjustments: '/reports/stock-adjustments',
    transfers: '/reports/stock-transfers',
    reorder: '/reports/stock-velocity',
    slow: '/reports/stock-velocity',
    purchases: '/reports/purchases-by-supplier',
  };

  /** Every page of a paged report (the server caps a page at 100), for exports and the low-stock list. */
  async function fetchAll<T>(type: ReportType): Promise<T[]> {
    const all: T[] = [];
    for (let p = 1; p <= 50; p++) {
      const q = new URLSearchParams(baseQuery);
      q.set('page', String(p));
      q.set('per_page', '100');
      const chunk = await api.get<T[]>(`${endpoint[type]}?${q.toString()}`);
      all.push(...chunk);
      if (chunk.length < 100) break;
    }
    return all;
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setRows([]);

    const load = async () => {
      if (reportType === 'low-stock') return fetchAll<unknown>('low-stock');
      const q = new URLSearchParams(baseQuery);
      if (PAGED.includes(reportType)) {
        q.set('page', String(page));
        q.set('per_page', String(PAGE_SIZE));
      }
      return api.get<unknown[]>(`${endpoint[reportType]}?${q.toString()}`);
    };

    load()
      .then((r) => !cancelled && setRows(r))
      .catch(() => undefined)
      .finally(() => !cancelled && setLoading(false));

    // Adjustments and transfers take their cards from the movement summary, which covers the whole period, not just this page.
    if (reportType === 'adjustments' || reportType === 'transfers') {
      api
        .get<StockMovementRow[]>(`${endpoint.movement}?${baseQuery.toString()}`)
        .then((m) => !cancelled && setMovement(m))
        .catch(() => setMovement([]));
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseQuery, page, reportType]);

  function changeReport(next: ReportType) {
    setRows([]);
    setReportType(next);
  }

  const storeLabel = (id: number) => stores.find((s) => s.id === id)?.name ?? `#${id}`;
  const storeName = stores.find((s) => String(s.id) === storeId)?.name;
  const categoryName = categories.find((c) => String(c.id) === categoryId)?.name;
  const info = INFO[reportType];
  const typeLabel = (t: string) => MOVEMENT_META[t as MovementType]?.label ?? t.replace('_', ' ');
  const moved = (t: string) => movement.find((m) => m.type === t);

  const view = useMemo(() => {
    switch (reportType) {
      case 'valuation': {
        const r = rows as InventoryValuation[];
        const total = sumOf(r, (x) => x.total_cost_value);
        return {
          columns: [
            { key: 'store', label: 'Branch', value: (x: InventoryValuation) => storeLabel(x.store_id), render: (x: InventoryValuation) => <b>{storeLabel(x.store_id)}</b> },
            { key: 'product_count', label: 'Products', kind: 'number' },
            { key: 'total_cost_value', label: 'Value at cost', kind: 'money' },
            { key: 'share', label: 'Share', screenOnly: true, render: (x: InventoryValuation) => <ShareBar value={num(x.total_cost_value)} total={total} /> },
          ] as ReportColumn<unknown>[],
          totals: { product_count: sumOf(r, (x) => x.product_count), total_cost_value: total },
          rowKey: (x: unknown) => (x as InventoryValuation).store_id,
          cards: [
            { icon: <AccountBalanceWalletOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Stock value', value: money(total), caption: 'At cost price' },
            { icon: <StorefrontOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Branches', value: String(r.length), caption: r.length ? `Avg ${money(total / r.length)} each` : ' ' },
            { icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />, label: 'Product lines', value: sumOf(r, (x) => x.product_count).toLocaleString(), caption: 'Stocked across branches' },
          ],
          empty: 'No stock on record.',
        };
      }
      case 'current-stock': {
        return {
          columns: [
            { key: 'product_name', label: 'Product', render: (x: CurrentStockRow) => <b>{x.product_name}</b> },
            { key: 'sku', label: 'SKU' },
            ...(storeId ? [] : [{ key: 'store', label: 'Branch', value: (x: CurrentStockRow) => storeLabel(x.store_id) }]),
            { key: 'quantity', label: 'On hand', kind: 'number', value: (x: CurrentStockRow) => num(x.quantity), render: (x: CurrentStockRow) => `${qtyText(x.quantity)} ${x.unit ?? ''}`.trim() },
            { key: 'reorder_level', label: 'Reorder at', kind: 'number' },
            { key: 'cost_value', label: 'Value at cost', kind: 'money' },
          ] as ReportColumn<unknown>[],
          rowKey: (x: unknown) => (x as CurrentStockRow).id,
          cards: null,
          empty: 'No stock on record for these filters.',
        };
      }
      case 'low-stock': {
        const r = rows as LowStockRow[];
        const out = r.filter((x) => num(x.quantity) <= 0).length;
        return {
          columns: [
            { key: 'product_name', label: 'Product', render: (x: LowStockRow) => <b>{x.product_name}</b> },
            { key: 'sku', label: 'SKU' },
            ...(storeId ? [] : [{ key: 'store', label: 'Branch', value: (x: LowStockRow) => storeLabel(x.store_id) }]),
            {
              key: 'quantity',
              label: 'On hand',
              kind: 'number',
              render: (x: LowStockRow) => (
                <Typography component="span" sx={{ fontWeight: 800, color: num(x.quantity) <= 0 ? 'error.main' : 'warning.main' }}>
                  {qtyText(x.quantity)}
                </Typography>
              ),
            },
            { key: 'reorder_level', label: 'Reorder at', kind: 'number' },
            { key: 'short', label: 'Short by', kind: 'number', value: (x: LowStockRow) => Math.max(0, num(x.reorder_level) - num(x.quantity)) },
          ] as ReportColumn<unknown>[],
          rowKey: (x: unknown) => (x as LowStockRow).id,
          cards: [
            { icon: <WarningAmberOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Running low', value: r.length.toLocaleString(), caption: 'At or below reorder level' },
            { icon: <RemoveShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Out of stock', value: out.toLocaleString(), caption: 'Nothing on hand' },
            { icon: <StorefrontOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Branches affected', value: new Set(r.map((x) => x.store_id)).size.toLocaleString(), caption: storeName ?? 'All branches' },
          ],
          empty: 'Nothing is below its reorder level.',
        };
      }
      case 'reorder': {
        const r = rows as StockVelocityRow[];
        const cost = sumOf(r, (x) => x.suggested_cost);
        const out = r.filter((x) => num(x.quantity) <= 0).length;
        return {
          columns: [
            {
              key: 'product_name',
              label: 'Product',
              render: (x: StockVelocityRow) => (
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {x.product_name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {[x.sku, storeId ? null : x.store_name].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
              ),
            },
            { key: 'quantity', label: 'On hand', kind: 'number' },
            { key: 'per_day', label: 'Sells / day', kind: 'number', value: (x: StockVelocityRow) => x.per_day ?? 0 },
            {
              key: 'days_cover',
              label: 'Runs out in',
              align: 'right',
              value: (x: StockVelocityRow) => (x.days_cover === null || x.days_cover === undefined ? 'At reorder level' : `${x.days_cover} days`),
              render: (x: StockVelocityRow) => (
                <Typography component="span" sx={{ fontWeight: 800, color: num(x.quantity) <= 0 || (x.days_cover ?? 99) < 3 ? 'error.main' : 'warning.main' }}>
                  {num(x.quantity) <= 0 ? 'Out now' : x.days_cover === null || x.days_cover === undefined ? 'At reorder level' : `${x.days_cover} days`}
                </Typography>
              ),
            },
            { key: 'on_order', label: 'On order', kind: 'number', value: (x: StockVelocityRow) => x.on_order ?? 0, render: (x: StockVelocityRow) => (num(x.on_order) > 0 ? qtyText(x.on_order) : '—') },
            {
              key: 'in_draft',
              label: 'In draft',
              kind: 'number',
              value: (x: StockVelocityRow) => x.in_draft ?? 0,
              render: (x: StockVelocityRow) =>
                num(x.in_draft) > 0 ? (
                  <Typography component="span" variant="body2" sx={{ color: 'warning.main', fontWeight: 700 }} title="On a draft purchase order not yet approved — approve or cancel it rather than ordering again">
                    {qtyText(x.in_draft)}
                  </Typography>
                ) : (
                  '—'
                ),
            },
            { key: 'suggested_qty', label: 'Order', kind: 'number', render: (x: StockVelocityRow) => <b>{qtyText(x.suggested_qty)}</b> },
            { key: 'suggested_cost', label: 'At cost', kind: 'money' },
          ] as ReportColumn<unknown>[],
          exportExtra: [
            { key: 'sku', label: 'SKU', value: (x: unknown) => (x as StockVelocityRow).sku ?? '' },
            { key: 'store_name', label: 'Branch', value: (x: unknown) => (x as StockVelocityRow).store_name },
          ] as ReportColumn<unknown>[],
          totals: { suggested_cost: cost },
          rowKey: (x: unknown) => `${(x as StockVelocityRow).product_id}-${(x as StockVelocityRow).store_id}`,
          cards: [
            { icon: <AddShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'To reorder', value: r.length.toLocaleString(), caption: `Run out within ${coverDays} days` },
            { icon: <AccountBalanceWalletOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Order cost', value: money(cost), caption: 'For 30 days of selling' },
            { icon: <RemoveShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Already out', value: out.toLocaleString(), caption: 'Nothing on hand' },
          ],
          empty: `Nothing runs out within ${coverDays} days at the current pace.`,
        };
      }
      case 'slow': {
        const r = rows as StockVelocityRow[];
        const tied = sumOf(r, (x) => x.cost_value);
        const never = r.filter((x) => !x.last_sold).length;
        return {
          columns: [
            {
              key: 'product_name',
              label: 'Product',
              render: (x: StockVelocityRow) => (
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {x.product_name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {[x.sku, x.category_name, storeId ? null : x.store_name].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
              ),
            },
            { key: 'quantity', label: 'On hand', kind: 'number' },
            {
              key: 'last_sold',
              label: 'Last sold',
              value: (x: StockVelocityRow) => (x.last_sold ? formatDate(x.last_sold, currency) : 'Never'),
              render: (x: StockVelocityRow) =>
                x.last_sold ? (
                  <Box>
                    <Typography variant="body2">{formatDate(x.last_sold, currency)}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {x.days_since} days ago
                    </Typography>
                  </Box>
                ) : (
                  <Typography variant="body2" sx={{ fontWeight: 700, color: 'warning.main' }}>
                    Never
                  </Typography>
                ),
            },
            { key: 'cost_value', label: 'Tied up (at cost)', kind: 'money', render: (x: StockVelocityRow) => <b>{formatMoney(num(x.cost_value))}</b> },
          ] as ReportColumn<unknown>[],
          exportExtra: [
            { key: 'sku', label: 'SKU', value: (x: unknown) => (x as StockVelocityRow).sku ?? '' },
            { key: 'store_name', label: 'Branch', value: (x: unknown) => (x as StockVelocityRow).store_name },
          ] as ReportColumn<unknown>[],
          totals: { quantity: sumOf(r, (x) => x.quantity), cost_value: tied },
          rowKey: (x: unknown) => `${(x as StockVelocityRow).product_id}-${(x as StockVelocityRow).store_id}`,
          cards: [
            { icon: <AccountBalanceWalletOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Money tied up', value: money(tied), caption: `Not sold in ${slowDays}+ days` },
            { icon: <HourglassBottomOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Slow items', value: r.length.toLocaleString(), caption: 'Still on the shelf' },
            { icon: <RemoveShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Never sold', value: never.toLocaleString(), caption: 'No sale on record' },
          ],
          empty: `Everything in stock has sold in the last ${slowDays} days.`,
        };
      }
      case 'purchases': {
        const r = rows as PurchasesBySupplierRow[];
        const received = sumOf(r, (x) => x.received_total);
        const open = sumOf(r, (x) => x.open_total);
        const top = r[0];
        return {
          columns: [
            { key: 'supplier_name', label: 'Supplier', value: (x: PurchasesBySupplierRow) => x.supplier_name ?? `#${x.supplier_id}`, render: (x: PurchasesBySupplierRow) => <b>{x.supplier_name ?? `#${x.supplier_id}`}</b> },
            { key: 'order_count', label: 'Orders', kind: 'number' },
            { key: 'received_total', label: 'Received', kind: 'money' },
            {
              key: 'open_total',
              label: 'Still open',
              kind: 'money',
              render: (x: PurchasesBySupplierRow) =>
                num(x.open_count) > 0 ? (
                  <Typography component="span" sx={{ fontWeight: 700, color: 'warning.main' }}>
                    {formatMoney(num(x.open_total))} ({num(x.open_count)})
                  </Typography>
                ) : (
                  '—'
                ),
            },
            {
              key: 'avg_lead_days',
              label: 'Delivery time',
              align: 'right',
              value: (x: PurchasesBySupplierRow) => (x.avg_lead_days === null ? '' : `${num(x.avg_lead_days).toFixed(1)} days`),
            },
            { key: 'last_order', label: 'Last order', value: (x: PurchasesBySupplierRow) => (x.last_order ? formatDate(x.last_order, currency) : '') },
            { key: 'share', label: 'Share', screenOnly: true, render: (x: PurchasesBySupplierRow) => <ShareBar value={num(x.received_total)} total={received} /> },
          ] as ReportColumn<unknown>[],
          totals: { order_count: sumOf(r, (x) => x.order_count), received_total: received, open_total: open },
          rowKey: (x: unknown, i: number) => `${(x as PurchasesBySupplierRow).supplier_id}-${i}`,
          cards: [
            { icon: <LocalShippingOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Received', value: money(received), caption: `From ${r.length} supplier${r.length === 1 ? '' : 's'}` },
            { icon: <PendingActionsOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Still on order', value: money(open), caption: `${sumOf(r, (x) => x.open_count)} open order${sumOf(r, (x) => x.open_count) === 1 ? '' : 's'}` },
            { icon: <StorefrontOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Top supplier', value: top ? (top.supplier_name ?? '—') : '—', caption: top ? money(top.received_total) : ' ' },
          ],
          empty: 'No purchase orders in this period.',
        };
      }
      case 'movement': {
        const r = rows as StockMovementRow[];
        const inUnits = sumOf(r.filter((x) => num(x.net_quantity) > 0), (x) => x.net_quantity);
        const outUnits = -sumOf(r.filter((x) => num(x.net_quantity) < 0), (x) => x.net_quantity);
        return {
          columns: [
            { key: 'type', label: 'Movement', value: (x: StockMovementRow) => typeLabel(x.type), render: (x: StockMovementRow) => <MovementTypeBadge type={x.type as MovementType} /> },
            { key: 'movement_count', label: 'Movements', kind: 'number' },
            {
              key: 'net_quantity',
              label: 'Net units',
              kind: 'number',
              render: (x: StockMovementRow) => (
                <Typography component="span" sx={{ fontWeight: 800, color: num(x.net_quantity) >= 0 ? 'success.main' : 'error.main' }}>
                  {num(x.net_quantity) > 0 ? '+' : ''}
                  {qtyText(x.net_quantity)}
                </Typography>
              ),
            },
          ] as ReportColumn<unknown>[],
          totals: { movement_count: sumOf(r, (x) => x.movement_count), net_quantity: sumOf(r, (x) => x.net_quantity) },
          rowKey: (x: unknown) => (x as StockMovementRow).type,
          cards: [
            { icon: <SyncAltOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Movements', value: sumOf(r, (x) => x.movement_count).toLocaleString(), caption: 'Every stock change' },
            { icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />, label: 'Units in', value: `+${qtyText(inUnits)}`, caption: 'Purchases, returns, transfers in' },
            { icon: <RemoveShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Units out', value: `−${qtyText(outUnits)}`, caption: 'Sales, transfers out, write-offs' },
          ],
          empty: 'No stock moved in this period.',
        };
      }
      case 'adjustments': {
        const adj = moved('adjustment');
        return {
          columns: [
            { key: 'created_at', label: 'Date', value: (x: StockAdjustmentRow) => formatDateTime(x.created_at, currency) },
            { key: 'product_name', label: 'Product', render: (x: StockAdjustmentRow) => <b>{x.product_name}</b> },
            { key: 'sku', label: 'SKU' },
            ...(storeId ? [] : [{ key: 'store', label: 'Branch', value: (x: StockAdjustmentRow) => storeLabel(x.store_id) }]),
            {
              key: 'quantity',
              label: 'Change',
              kind: 'number',
              render: (x: StockAdjustmentRow) => (
                <Typography component="span" sx={{ fontWeight: 800, color: num(x.quantity) >= 0 ? 'success.main' : 'error.main' }}>
                  {num(x.quantity) > 0 ? '+' : ''}
                  {qtyText(x.quantity)}
                </Typography>
              ),
            },
            { key: 'balance_after', label: 'Balance after', kind: 'number' },
            { key: 'notes', label: 'Reason / notes', value: (x: StockAdjustmentRow) => x.notes ?? '' },
          ] as ReportColumn<unknown>[],
          rowKey: (x: unknown) => (x as StockAdjustmentRow).id,
          cards: [
            { icon: <TuneOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Adjustments', value: adj ? num(adj.movement_count).toLocaleString() : '0', caption: 'In the period' },
            { icon: <Inventory2OutlinedIcon sx={{ fontSize: 18 }} />, label: 'Net units', value: adj ? `${num(adj.net_quantity) > 0 ? '+' : ''}${qtyText(adj.net_quantity)}` : '0', caption: 'Added minus removed' },
          ],
          empty: 'No adjustments in this period.',
        };
      }
      case 'transfers': {
        const tin = moved('transfer_in');
        const tout = moved('transfer_out');
        return {
          columns: [
            { key: 'created_at', label: 'Date', value: (x: StockTransferRow) => formatDateTime(x.created_at, currency) },
            { key: 'product_name', label: 'Product', render: (x: StockTransferRow) => <b>{x.product_name}</b> },
            { key: 'store_name', label: 'Branch' },
            { key: 'type', label: 'Direction', value: (x: StockTransferRow) => (x.type === 'transfer_in' ? 'In' : 'Out'), render: (x: StockTransferRow) => <MovementTypeBadge type={x.type as MovementType} /> },
            { key: 'quantity', label: 'Qty', kind: 'number', value: (x: StockTransferRow) => Math.abs(num(x.quantity)) },
            { key: 'balance_after', label: 'Balance after', kind: 'number' },
          ] as ReportColumn<unknown>[],
          rowKey: (x: unknown) => (x as StockTransferRow).id,
          cards: [
            { icon: <SwapHorizOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Transfers in', value: tin ? `+${qtyText(tin.net_quantity)}` : '0', caption: tin ? `${num(tin.movement_count)} movements` : ' ' },
            { icon: <SwapHorizOutlinedIcon sx={{ fontSize: 18 }} />, label: 'Transfers out', value: tout ? qtyText(Math.abs(num(tout.net_quantity))) : '0', caption: tout ? `${num(tout.movement_count)} movements` : ' ' },
          ],
          empty: 'No transfers in this period.',
        };
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType, rows, movement, stores, storeId, currency, slowDays, coverDays]);

  async function onExport(format: 'xlsx' | 'csv' | 'pdf') {
    try {
      const all = PAGED.includes(reportType) ? await fetchAll<unknown>(reportType) : rows;
      await exportReport(format, {
        title: info.title,
        subtitle: storeName ?? 'All branches',
        range: DATED.includes(reportType) ? range : { from: '', to: '' },
        filters: [
          categoryName && reportType === 'current-stock' ? `Category: ${categoryName}` : '',
          reportType === 'slow' ? `Not sold in ${slowDays}+ days` : '',
          reportType === 'reorder' ? `Runs out within ${coverDays} days · order covers 30 days` : '',
          DATED.includes(reportType) ? '' : 'As of now',
        ].filter(Boolean),
        stats: (view.cards ?? []).map((c) => ({ label: c.label, value: c.value })),
        columns: 'exportExtra' in view && view.exportExtra ? [view.columns[0], ...(view.exportExtra as ReportColumn<unknown>[]), ...view.columns.slice(1)] : view.columns,
        rows: all,
        totals: 'totals' in view ? (view.totals as Partial<Record<string, number>>) : undefined,
        printedBy: user?.name ?? null,
        currency,
      });
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not prepare the export', 'error');
    }
  }

  const paged = PAGED.includes(reportType);

  // What "Create purchase orders" offers: this branch's rows of the reorder or low-stock list.
  const orderable = (reportType === 'reorder' || reportType === 'low-stock') && hasPermission('purchases.create');
  const candidates = useMemo<ReorderCandidate[]>(() => {
    if (!storeId || (reportType !== 'reorder' && reportType !== 'low-stock')) return [];
    if (reportType === 'reorder') {
      return (rows as StockVelocityRow[])
        .filter((x) => String(x.store_id) === storeId)
        .map((x) => ({
          product_id: x.product_id,
          name: x.product_name,
          sku: x.sku,
          on_hand: num(x.quantity),
          quantity: Math.ceil(num(x.suggested_qty)),
          note: num(x.in_draft) > 0 ? `${qtyText(x.in_draft)} already on a draft order` : undefined,
          skip: num(x.in_draft) > 0,
        }));
    }
    // Low stock: enough to get back up to the reorder level, or one reorder level's worth when it sits right on it.
    return (rows as LowStockRow[])
      .filter((x) => String(x.store_id) === storeId)
      .map((x) => {
        const level = num(x.reorder_level);
        const short = level - num(x.quantity);
        return { product_id: x.product_id, name: x.product_name, sku: x.sku, on_hand: num(x.quantity), quantity: Math.max(1, Math.ceil(short > 0 ? short : level)) };
      });
  }, [rows, storeId, reportType]);

  return (
    <div>
      <ReportPicker groups={GROUPS} value={reportType} onChange={changeReport} />
      <ReportHeader title={info.title} description={info.description} stores={stores} storeId={storeId} onStoreChange={setStoreId} />

      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-start' }, gap: 1.5 }}>
        {DATED.includes(reportType) ? (
          <DateRangeBar range={range} onChange={setRange} />
        ) : (
          <Stack direction="row" spacing={1.5} sx={{ mb: 2, alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'text.secondary' }}>
              <ScheduleOutlinedIcon sx={{ fontSize: 17 }} />
              <Typography variant="body2">Stock as it stands right now.</Typography>
            </Stack>
            {reportType === 'slow' && (
              <InlineSelectFilter label="Not sold in" value={slowDays} onChange={setSlowDays} minWidth={150} options={SLOW_DAYS.map((d) => ({ value: d, label: `${d}+ days` }))} />
            )}
            {reportType === 'reorder' && (
              <InlineSelectFilter label="Runs out within" value={coverDays} onChange={setCoverDays} minWidth={150} options={COVER_DAYS.map((d) => ({ value: d, label: `${d} days` }))} />
            )}
            {reportType === 'current-stock' && (
              <InlineSelectFilter
                label="Category"
                value={categoryId}
                onChange={setCategoryId}
                minWidth={180}
                options={[{ value: '', label: 'All categories' }, ...categories.map((c) => ({ value: String(c.id), label: c.name }))]}
              />
            )}
          </Stack>
        )}
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0, mb: 2 }}>
          {orderable && (
            <Tooltip title={storeId ? '' : 'Pick a branch first: a purchase order is for one branch'}>
              <span>
                <Button variant="contained" startIcon={<AddShoppingCartOutlinedIcon />} onClick={() => setPoOpen(true)} disabled={loading || candidates.length === 0}>
                  Create purchase orders
                </Button>
              </span>
            </Tooltip>
          )}
          <ExportButton onExport={onExport} disabled={loading || rows.length === 0} />
        </Stack>
      </Stack>

      {view.cards && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: `repeat(${view.cards.length}, 1fr)` }, gap: 1.5, mb: 2.5 }}>
          {view.cards.map((c) => (
            <MetricCard key={c.label} icon={c.icon} label={c.label} value={loading ? '–' : c.value} caption={loading ? undefined : c.caption} />
          ))}
        </Box>
      )}

      <ReportTable<unknown>
        columns={view.columns}
        rows={rows}
        rowKey={view.rowKey as (row: unknown, i: number) => string | number}
        loading={loading}
        totals={'totals' in view ? (view.totals as Partial<Record<string, number>>) : undefined}
        emptyLabel={view.empty}
        footer={
          paged && (page > 1 || rows.length === PAGE_SIZE) ? (
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'flex-end', pt: 1.5 }}>
              <Typography variant="body2" color="text.secondary">
                Page {page} · {PAGE_SIZE} per page
              </Typography>
              <Button size="small" variant="outlined" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button size="small" variant="outlined" disabled={rows.length < PAGE_SIZE || loading} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </Stack>
          ) : undefined
        }
      />
      <CreatePurchaseOrdersDialog
        open={poOpen}
        storeId={storeId}
        storeName={storeName ?? ''}
        source={reportType === 'reorder' ? 'reorder suggestions' : 'low stock'}
        candidates={candidates}
        currencySymbol={symbol}
        onClose={() => setPoOpen(false)}
      />
    </div>
  );
}
