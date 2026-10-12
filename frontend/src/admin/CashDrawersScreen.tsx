import { useCallback, useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import ListSubheader from '@mui/material/ListSubheader';
import Tab from '@mui/material/Tab';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import GridOnOutlinedIcon from '@mui/icons-material/GridOnOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import PointOfSaleOutlinedIcon from '@mui/icons-material/PointOfSaleOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import TrendingDownOutlinedIcon from '@mui/icons-material/TrendingDownOutlined';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import BalanceOutlinedIcon from '@mui/icons-material/BalanceOutlined';
import LocalAtmOutlinedIcon from '@mui/icons-material/LocalAtmOutlined';
import { api, ApiError } from '../api/client';
import type { CashSessionRow, CashSessionsSummary, Register, Store } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useSnackbar } from '../Snackbar';
import { formatMoney } from '../pos/format';
import { currencySymbol, formatDateTime, companyToday, companyDaysAgo } from '../regional';
import { useRouteState } from '../routing';
import { DataTable, type Column } from './DataTable';
import { InlineSelectFilter } from './InlineSelectFilter';
import { ListToolbar } from './ListToolbar';
import { useList } from './useList';
import { SectionTabs } from './SectionTabs';
import { ReadingsTab } from './ReadingsTab';
import { FilterCard, MetricCard } from './SummaryCards';
import { DrawerOutcomeBadge } from './CashDrawerBadges';
import { CashDrawerDetailDrawer } from './CashDrawerDetailDrawer';
import { exportCsv, exportExcel, exportFileName, type ExportColumn } from './exportTable';
import { printReport } from './printReport';
import { storeLabel } from '../storeLabel';

type CashTab = 'sessions' | 'readings';
const CASH_TABS: CashTab[] = ['sessions', 'readings'];
const CASH_TAB_LABELS: Record<CashTab, string> = { sessions: 'Drawer Sessions', readings: 'X/Z Readings' };

/**
 * Two halves of the same job: reconciling a drawer's cash, and producing
 * the X/Z readings BIR expects at close. They share this section because
 * a cashier does them in one sitting at the end of a shift — the count
 * and the reading are the same ritual.
 */
export function CashDrawersScreen() {
  const { hasPermission } = useAuth();
  const tabs = CASH_TABS.filter((t) => hasPermission(t === 'readings' ? 'readings.view' : 'cash-sessions.view'));
  const [tab, setTab] = useRouteState<CashTab>(2, CASH_TABS, tabs[0] ?? 'sessions', (t) => `/admin/cash/${t}`);

  return (
    <div>
      <SectionTabs value={tab} onChange={setTab}>
        {tabs.map((t) => (
          <Tab key={t} value={t} label={CASH_TAB_LABELS[t]} />
        ))}
      </SectionTabs>

      {tab === 'sessions' && hasPermission('cash-sessions.view') && <CashDrawersBody />}
      {tab === 'readings' && hasPermission('readings.view') && <ReadingsTab />}
    </div>
  );
}

const RANGES: { label: string; days: number | null }[] = [
  { label: 'Today', days: 0 },
  { label: 'Last 7 days', days: 6 },
  { label: 'Last 30 days', days: 29 },
  { label: 'All time', days: null },
];

type Outcome = '' | 'open' | 'short' | 'over' | 'balanced';
const OUTCOME_LABEL: Record<Exclude<Outcome, ''>, string> = { open: 'Open now', short: 'Short', over: 'Over', balanced: 'Balanced' };

const n = (v: string | number | null | undefined) => {
  const x = typeof v === 'number' ? v : parseFloat(v ?? '');
  return Number.isFinite(x) ? x : 0;
};

/**
 * Every drawer: who opened it, what should have been in it, what was
 * counted, and whether it came out short or over. Cash in and out
 * (petty cash, a change-fund top-up) is recorded from a drawer's details
 * while it is still open — the one drawer operation that isn't a sale,
 * so it sits in front of whoever is already watching the money.
 */
function CashDrawersBody() {
  const { user } = useAuth();
  const notify = useSnackbar();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const money = (v: string | number | null | undefined) => (v === null || v === undefined ? '—' : `${symbol}${formatMoney(n(v))}`);
  const signed = (v: string | number | null) => (v === null ? '—' : n(v) > 0 ? `+${money(v)}` : money(v));

  const [stores, setStores] = useState<Store[]>([]);
  const [registers, setRegisters] = useState<Register[]>([]);
  const [storeFilter, setStoreFilter] = useState('');
  const [registerFilter, setRegisterFilter] = useState('');
  const [outcome, setOutcome] = useState<Outcome>('');
  const [dateFrom, setDateFrom] = useState(companyDaysAgo(6));
  const [dateTo, setDateTo] = useState(companyToday());
  const [summary, setSummary] = useState<CashSessionsSummary | null>(null);
  const [selected, setSelected] = useState<CashSessionRow | null>(null);
  const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false);

  const filters = { store_id: storeFilter, register_id: registerFilter, outcome, date_from: dateFrom, date_to: dateTo };
  const { data, meta, loading, error, page, setPage, perPage, setPerPage, sort, setSort, q, setQ, reload } = useList<CashSessionRow>('/cash-sessions/directory', filters);

  useEffect(() => {
    api.get<Store[]>('/stores?per_page=100').then(setStores).catch(() => setStores([]));
    api.get<Register[]>('/registers?per_page=200').then(setRegisters).catch(() => setRegisters([]));
  }, []);

  // Summary cards: everything but the outcome (each card counts its own).
  const summaryQuery = useMemo(() => {
    const p = new URLSearchParams();
    Object.entries({ store_id: storeFilter, register_id: registerFilter, date_from: dateFrom, date_to: dateTo, q: q.trim() }).forEach(([k, v]) => v && p.set(k, v));
    return p.toString();
  }, [storeFilter, registerFilter, dateFrom, dateTo, q]);

  const loadSummary = useCallback(() => {
    api
      .get<CashSessionsSummary>(`/cash-sessions/directory/summary?${summaryQuery}`)
      .then(setSummary)
      .catch(() => setSummary(null));
  }, [summaryQuery]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  function refreshAll() {
    reload();
    loadSummary();
  }

  const storeName = stores.find((s) => String(s.id) === storeFilter)?.name;
  const multiStore = stores.length > 1;
  // Terminal names repeat across branches ("Register 1" in each), so the branch rides along when there's more than one.
  const terminalOptions = registers
    .filter((r) => !storeFilter || String(r.store_id) === storeFilter)
    .map((r) => {
      const store = stores.find((s) => s.id === r.store_id)?.name;
      return { value: String(r.id), label: multiStore && !storeFilter && store ? `${r.name} · ${store}` : r.name };
    });

  const activeRange = RANGES.find((r) =>
    r.days === null ? !dateFrom && !dateTo : dateTo === companyToday() && dateFrom === companyDaysAgo(r.days)
  );
  function applyRange(days: number | null) {
    if (days === null) {
      setDateFrom('');
      setDateTo('');
    } else {
      setDateFrom(companyDaysAgo(days));
      setDateTo(companyToday());
    }
  }
  const toggleOutcome = (o: Exclude<Outcome, ''>) => setOutcome(outcome === o ? '' : o);
  const rangeLabel = activeRange?.label ?? 'Selected dates';

  // ── Export ─────────────────────────────────────────────────────
  const terminalName = terminalOptions.find((t) => t.value === registerFilter)?.label;
  const filterLabels = [
    outcome === 'open' ? 'Open drawers (any date)' : dateFrom || dateTo ? `Opened: ${dateFrom || '…'} to ${dateTo || '…'}` : 'All dates',
    terminalName ? `Terminal: ${terminalName}` : '',
    outcome && outcome !== 'open' ? `Showing: ${OUTCOME_LABEL[outcome]}` : '',
    q.trim() ? `Search: "${q.trim()}"` : '',
  ].filter(Boolean);

  const outcomeText = (s: CashSessionRow) => (s.status === 'open' ? 'Open' : n(s.difference) < 0 ? 'Short' : n(s.difference) > 0 ? 'Over' : 'Balanced');

  const exportColumns: ExportColumn<CashSessionRow>[] = [
    { header: 'Opened', width: 20, value: (s) => formatDateTime(s.opened_at, currency) },
    { header: 'Closed', width: 20, value: (s) => (s.closed_at ? formatDateTime(s.closed_at, currency) : '') },
    { header: 'Branch', width: 20, value: (s) => s.store_name ?? '' },
    { header: 'Terminal', width: 16, value: (s) => s.register_name ?? '' },
    { header: 'Cashier', width: 20, value: (s) => s.cashier_name ?? '' },
    { header: 'Opening', width: 13, kind: 'money', value: (s) => n(s.opening_balance) },
    { header: 'Expected', width: 13, kind: 'money', value: (s) => n(s.expected_balance) },
    { header: 'Counted', width: 13, kind: 'money', value: (s) => (s.closing_balance === null ? '' : n(s.closing_balance)) },
    { header: 'Difference', width: 13, kind: 'money', value: (s) => (s.difference === null ? '' : n(s.difference)) },
    { header: 'Status', width: 11, value: outcomeText },
    { header: 'Notes', width: 30, value: (s) => s.notes ?? '' },
  ];

  async function runExport(kind: 'xlsx' | 'csv' | 'pdf') {
    setExportAnchor(null);
    setExporting(true);
    try {
      const params = new URLSearchParams(summaryQuery);
      if (outcome) params.set('outcome', outcome);
      params.set('all', '1');
      if (sort) params.set('sort', sort);
      const rows = await api.get<CashSessionRow[]>(`/cash-sessions/directory?${params.toString()}`);
      const name = exportFileName('cash-drawers', storeName ?? 'all-branches');
      const where = storeName ?? (multiStore ? 'All branches' : (stores[0]?.name ?? 'Cash drawers'));
      if (kind === 'csv') exportCsv(rows, exportColumns, name);
      else if (kind === 'xlsx') await exportExcel(rows, exportColumns, name, 'Cash drawers', [summary?.company_name ?? 'Cash drawers', `Cash drawers · ${where}`, filterLabels.join(' · ')]);
      else {
        const closed = rows.filter((s) => s.status === 'closed');
        const short = closed.reduce((t, s) => t + Math.min(0, n(s.difference)), 0);
        const over = closed.reduce((t, s) => t + Math.max(0, n(s.difference)), 0);
        printReport({
          title: 'Cash drawer report',
          companyName: summary?.company_name ?? null,
          subtitle: where,
          filters: filterLabels,
          stats: [
            { label: 'Drawers', value: String(rows.length) },
            { label: 'Counted', value: money(closed.reduce((t, s) => t + n(s.closing_balance), 0)) },
            { label: 'Short', value: money(short) },
            { label: 'Over', value: `+${money(over)}` },
          ],
          columns: [
            { header: 'Opened', value: (s) => formatDateTime(s.opened_at, currency) },
            { header: 'Terminal', value: (s) => [s.register_name, multiStore ? s.store_name : null].filter(Boolean).join(' · ') },
            { header: 'Cashier', value: (s) => s.cashier_name ?? '' },
            { header: 'Opening', align: 'right', value: (s) => money(s.opening_balance) },
            { header: 'Expected', align: 'right', value: (s) => money(s.expected_balance) },
            { header: 'Counted', align: 'right', value: (s) => (s.closing_balance === null ? '—' : money(s.closing_balance)) },
            { header: 'Difference', align: 'right', bold: true, value: (s) => signed(s.difference) },
            { header: 'Status', value: outcomeText },
          ],
          rows,
          footer: ['Counted by: ____________________', 'Checked by: ____________________'],
          printedBy: user?.name ?? null,
          currency,
        });
      }
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not prepare the export', 'error');
    } finally {
      setExporting(false);
    }
  }

  // ── Table ──────────────────────────────────────────────────────
  const columns: Column<CashSessionRow>[] = [
    {
      key: 'register',
      label: 'Terminal',
      render: (s) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {s.register_name ?? `#${s.register_id}`}
          </Typography>
          {multiStore && (
            <Typography variant="caption" color="text.secondary">
              {s.store_name ?? '—'}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      key: 'opened_at',
      label: 'Shift',
      sortKey: 'opened_at',
      render: (s) => (
        <Box sx={{ whiteSpace: 'nowrap' }}>
          <Typography variant="body2">{formatDateTime(s.opened_at, currency)}</Typography>
          <Typography variant="caption" color="text.secondary">
            {s.closed_at ? `Closed ${formatDateTime(s.closed_at, currency)}` : 'Still open'}
          </Typography>
        </Box>
      ),
    },
    { key: 'cashier', label: 'Cashier', render: (s) => s.cashier_name ?? <Typography variant="body2" color="text.disabled">—</Typography> },
    { key: 'opening', label: 'Opening', align: 'right', render: (s) => <Box sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{money(s.opening_balance)}</Box> },
    {
      key: 'expected',
      label: 'Expected',
      align: 'right',
      render: (s) => (
        <Box sx={{ whiteSpace: 'nowrap' }}>
          <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
            {money(s.expected_balance)}
          </Typography>
          {s.status === 'open' && (
            <Typography variant="caption" color="text.secondary">
              so far
            </Typography>
          )}
        </Box>
      ),
    },
    {
      key: 'closing_balance',
      label: 'Counted',
      align: 'right',
      sortKey: 'closing_balance',
      render: (s) =>
        s.closing_balance === null ? (
          <Typography variant="body2" color="text.disabled">
            —
          </Typography>
        ) : (
          <Box sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{money(s.closing_balance)}</Box>
        ),
    },
    {
      key: 'difference',
      label: 'Difference',
      align: 'right',
      sortKey: 'difference',
      render: (s) => {
        if (s.difference === null) return <Typography variant="body2" color="text.disabled">—</Typography>;
        const d = n(s.difference);
        // Short is money that left, so it's red; over is still worth a look, so amber.
        return (
          <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: d < 0 ? 'error.main' : d > 0 ? 'warning.main' : 'text.primary' }}>
            {signed(s.difference)}
          </Typography>
        );
      },
    },
    { key: 'status', label: 'Status', render: (s) => <DrawerOutcomeBadge status={s.status} difference={s.difference} /> },
  ];

  const filtered = outcome || q || registerFilter;

  return (
    <div>
      {/* ── Heading ─────────────────────────────────────────────── */}
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1.5, mb: 2 }}>
        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 18 }}>{storeName ?? (multiStore ? 'All branches' : (stores[0]?.name ?? 'Cash drawers'))}</Typography>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'text.secondary' }}>
            <PointOfSaleOutlinedIcon sx={{ fontSize: 16 }} />
            <Typography variant="body2">Every drawer opened at the POS: what should be in it, what was counted, and any shortage.</Typography>
          </Stack>
        </Box>
        {multiStore && (
          <InlineSelectFilter
            label="Branch"
            value={storeFilter}
            onChange={(v) => {
              setStoreFilter(v);
              setRegisterFilter('');
            }}
            minWidth={220}
            options={[{ value: '', label: 'All branches' }, ...stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))]}
          />
        )}
      </Stack>

      {/* ── Figures and outcomes ────────────────────────────────── */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(3, 1fr)', lg: 'repeat(6, 1fr)' }, gap: 1.5, mb: 2 }}>
        <MetricCard
          icon={<LocalAtmOutlinedIcon sx={{ fontSize: 18 }} />}
          label="Cash counted"
          value={summary ? money(summary.counted_total) : '–'}
          caption={summary ? `${summary.closed_count} closed drawer${summary.closed_count === 1 ? '' : 's'} · ${rangeLabel.toLowerCase()}` : undefined}
        />
        <MetricCard
          icon={<BalanceOutlinedIcon sx={{ fontSize: 18 }} />}
          label="Net difference"
          value={summary ? signed(summary.net_difference) : '–'}
          caption="Over minus short"
        />
        <FilterCard
          label="Open now"
          hint={summary && summary.open_count > 0 ? `${money(summary.open_float)} opening cash` : 'No drawer open'}
          count={summary?.open_count ?? null}
          unit="drawers"
          css="var(--mui-palette-success-main)"
          icon={<LockOpenOutlinedIcon sx={{ fontSize: 18 }} />}
          selected={outcome === 'open'}
          onClick={() => toggleOutcome('open')}
        />
        <FilterCard
          label="Short"
          hint={summary && summary.short_count > 0 ? `${money(summary.short_total)} missing` : 'Counted less than expected'}
          count={summary?.short_count ?? null}
          unit="drawers"
          css="var(--mui-palette-error-main)"
          icon={<TrendingDownOutlinedIcon sx={{ fontSize: 18 }} />}
          selected={outcome === 'short'}
          onClick={() => toggleOutcome('short')}
        />
        <FilterCard
          label="Over"
          hint={summary && summary.over_count > 0 ? `+${money(summary.over_total)} extra` : 'Counted more than expected'}
          count={summary?.over_count ?? null}
          unit="drawers"
          css="var(--mui-palette-warning-main)"
          icon={<TrendingUpOutlinedIcon sx={{ fontSize: 18 }} />}
          selected={outcome === 'over'}
          onClick={() => toggleOutcome('over')}
        />
        <FilterCard
          label="Balanced"
          hint="Counted exactly right"
          count={summary?.balanced_count ?? null}
          unit="drawers"
          css="var(--mui-palette-text-secondary)"
          icon={<CheckCircleOutlineOutlinedIcon sx={{ fontSize: 18 }} />}
          selected={outcome === 'balanced'}
          onClick={() => toggleOutcome('balanced')}
        />
      </Box>

      <ListToolbar
        search={q}
        onSearchChange={setQ}
        onRefresh={refreshAll}
        refreshing={loading}
        extra={
          <InlineSelectFilter
            label="Terminal"
            compactOnMobile
            value={registerFilter}
            onChange={setRegisterFilter}
            minWidth={180}
            options={[{ value: '', label: 'All terminals' }, ...terminalOptions]}
          />
        }
        actions={
          <Button variant="outlined" startIcon={<FileDownloadOutlinedIcon />} endIcon={<ExpandMoreIcon />} disabled={exporting} onClick={(e) => setExportAnchor(e.currentTarget)}>
            {exporting ? 'Preparing…' : 'Export'}
          </Button>
        }
      />

      <Menu
        anchorEl={exportAnchor}
        open={!!exportAnchor}
        onClose={() => setExportAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <ListSubheader sx={{ lineHeight: '32px' }}>Spreadsheet</ListSubheader>
        <MenuItem onClick={() => runExport('xlsx')}>
          <ListItemIcon>
            <GridOnOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary="Excel (.xlsx)" secondary="Every drawer with its count and difference" />
        </MenuItem>
        <MenuItem onClick={() => runExport('csv')}>
          <ListItemIcon>
            <DescriptionOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary="CSV" secondary="For other systems and Google Sheets" />
        </MenuItem>
        <ListSubheader sx={{ lineHeight: '32px' }}>Print / PDF</ListSubheader>
        <MenuItem onClick={() => runExport('pdf')}>
          <ListItemIcon>
            <PrintOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText primary="Cash drawer report" secondary="With totals and sign-off lines" />
        </MenuItem>
      </Menu>

      {/* ── Dates (an open drawer shows whatever day it was opened) ─ */}
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ mb: 1.5, alignItems: { md: 'center' } }}>
        <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap' }} useFlexGap>
          {RANGES.map((r) => (
            <Chip
              key={r.label}
              label={r.label}
              clickable
              disabled={outcome === 'open'}
              onClick={() => applyRange(r.days)}
              color={activeRange?.label === r.label ? 'primary' : 'default'}
              variant={activeRange?.label === r.label ? 'filled' : 'outlined'}
              sx={{ fontWeight: 600 }}
            />
          ))}
        </Stack>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <TextField
            id="drawers-from"
            type="date"
            size="small"
            label="From"
            disabled={outcome === 'open'}
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: dateTo || undefined } }}
          />
          <TextField
            id="drawers-to"
            type="date"
            size="small"
            label="To"
            disabled={outcome === 'open'}
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: dateFrom || undefined } }}
          />
        </Stack>
      </Stack>

      {outcome && (
        <Stack direction="row" spacing={1} sx={{ mb: 1.5, alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary">
            Filtered:
          </Typography>
          <Chip size="small" label={outcome === 'open' ? 'Open now (any date)' : OUTCOME_LABEL[outcome]} onDelete={() => setOutcome('')} />
        </Stack>
      )}

      <DataTable
        columns={columns}
        rows={data}
        rowKey={(s) => s.id}
        loading={loading}
        error={error}
        meta={meta}
        page={page}
        onPageChange={setPage}
        perPage={perPage}
        onPerPageChange={setPerPage}
        sort={sort}
        onSortChange={setSort}
        emptyLabel={
          outcome === 'open' ? 'No drawer is open right now.' : filtered ? 'No drawers match these filters.' : 'No drawers for these dates. A drawer appears here once it is opened at the POS.'
        }
        rowActions={(s) => (
          <Tooltip title="Open">
            <IconButton size="small" aria-label={`Open ${s.register_name ?? 'drawer'}`} onClick={() => setSelected(s)}>
              <VisibilityOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      />

      <CashDrawerDetailDrawer session={selected} onClose={() => setSelected(null)} onChanged={refreshAll} />
    </div>
  );
}
