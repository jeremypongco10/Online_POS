import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type { PhysicalInventory, PhysicalInventoryBinDetail, PhysicalInventoryBinRow, PhysicalInventoryBinStatus, PhysicalInventoryVarianceRow } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { useConfirm } from '../../ConfirmDialog';
import { formatMoney } from '../../pos/format';
import { currencySymbol, formatDateTime } from '../../regional';
import { SectionTabs } from '../SectionTabs';
import { StatCards } from '../StocktakesScreen';
import { InlineSelectFilter } from '../InlineSelectFilter';
import { ReportTable } from '../reports/ReportTable';
import { ExportButton, PrintButton } from '../reports/ReportKit';
import { exportReport, sumOf, type ReportColumn } from '../reports/reportUtils';
import { BinSheetView } from './BinSheetView';
import { BIN_STATUS_META, COUNT_STATUS_META, qtyLabel, StatusBadge, VARIANCE_STATUS_META } from './piUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import InputAdornment from '@mui/material/InputAdornment';
import CircularProgress from '@mui/material/CircularProgress';
import Tab from '@mui/material/Tab';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import QrCodeScannerOutlinedIcon from '@mui/icons-material/QrCodeScannerOutlined';
import DonutLargeOutlinedIcon from '@mui/icons-material/DonutLargeOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import HourglassEmptyRoundedIcon from '@mui/icons-material/HourglassEmptyRounded';
import FormatListNumberedOutlinedIcon from '@mui/icons-material/FormatListNumberedOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import SearchIcon from '@mui/icons-material/Search';

type DetailTab = 'bins' | 'variance';

/**
 * One Physical Inventory: scan a bin label to count it, watch the count's
 * progress bin by bin, and (supervisors) the variance against the stock
 * copied when the count started. Opening a bin hands the screen to its
 * count sheet (BinSheetView) until "Back".
 */
export function PhysicalInventoryDetail({ countId, onBack }: { countId: number; onBack: () => void }) {
  const { user, hasPermission } = useAuth();
  const notify = useSnackbar();
  const confirm = useConfirm();
  const isAuditor = hasPermission('inventory.adjust');

  const [count, setCount] = useState<PhysicalInventory | null>(null);
  const [bins, setBins] = useState<PhysicalInventoryBinRow[] | null>(null);
  const [sheet, setSheet] = useState<PhysicalInventoryBinDetail | null>(null);
  const [tab, setTab] = useState<DetailTab>('bins');
  const [binCode, setBinCode] = useState('');
  const [opening, setOpening] = useState(false);
  const [binFilter, setBinFilter] = useState<'' | PhysicalInventoryBinStatus>('');
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    api.get<PhysicalInventory>(`/physical-inventories/${countId}`).then(setCount).catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load the count'));
    api.get<PhysicalInventoryBinRow[]>(`/physical-inventories/${countId}/bins`).then(setBins).catch(() => setBins([]));
  }, [countId]);
  useEffect(reload, [reload]);

  async function openBin(code: string) {
    if (!code.trim()) return;
    setOpening(true);
    try {
      setSheet(await api.post<PhysicalInventoryBinDetail>(`/physical-inventories/${countId}/bins/open`, { code }));
      setBinCode('');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not open that bin', 'error');
    } finally {
      setOpening(false);
    }
  }

  async function viewBin(row: PhysicalInventoryBinRow) {
    if (row.count_bin_id === null) {
      if (count?.status === 'in_progress' && row.status === 'not_started') openBin(row.code);
      return;
    }
    try {
      setSheet(await api.get<PhysicalInventoryBinDetail>(`/physical-inventories/${countId}/bins/${row.count_bin_id}`));
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not open that bin', 'error');
    }
  }

  async function finish(action: 'complete' | 'cancel') {
    if (!count) return;
    const prompts = {
      complete: {
        title: `Complete ${count.reference}?`,
        message: `The count is locked, and the branch's stock on hand is updated from it: each item found moves by its variance, and anything nobody found in a bin is set to 0. Check the variance report first — this can't be undone.`,
        label: 'Complete & update stock',
      },
      cancel: { title: `Cancel ${count.reference}?`, message: 'The count stays on record as cancelled and can no longer be counted.', label: 'Cancel count' },
    }[action];
    if (!(await confirm(prompts.message, { title: prompts.title, confirmLabel: prompts.label, cancelLabel: 'Go back' }))) return;
    try {
      const after = await api.post<PhysicalInventory>(`/physical-inventories/${countId}/${action}`);
      setCount(after);
      const r = after.result;
      notify(
        action === 'cancel'
          ? `${count.reference} cancelled`
          : r && r.adjusted_items > 0
            ? `${count.reference} completed — stock updated for ${r.adjusted_items} item${r.adjusted_items === 1 ? '' : 's'} (+${r.units_added} / −${r.units_removed} units)`
            : `${count.reference} completed — stock already matched the count`,
      );
      reload();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Something went wrong', 'error');
    }
  }

  if (sheet) {
    return (
      <BinSheetView
        sheet={sheet}
        storeName={count?.store_name ?? null}
        onChange={setSheet}
        onBack={() => {
          setSheet(null);
          reload();
        }}
      />
    );
  }

  if (error) return <Alert severity="error">{error}</Alert>;
  if (!count) {
    return (
      <Stack sx={{ alignItems: 'center', py: 6 }}>
        <CircularProgress size={26} />
      </Stack>
    );
  }

  const counting = count.status === 'in_progress';
  const notStarted = (bins ?? []).filter((b) => b.status === 'not_started').length;
  const shownBins = (bins ?? []).filter((b) => !binFilter || b.status === binFilter);

  return (
    <div>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' }, gap: 1.5, mb: 2 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <IconButton onClick={onBack} aria-label="Back" sx={{ mt: 0.25 }}>
            <ArrowBackIcon />
          </IconButton>
          <Box>
            <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
              <Typography sx={{ fontWeight: 800, fontSize: 20 }}>{count.reference}</Typography>
              <StatusBadge {...COUNT_STATUS_META[count.status]} />
            </Stack>
            <Typography variant="body2" color="text.secondary">
              {count.store_name} · started {formatDateTime(count.created_at, user?.currency)}
              {count.started_by_name ? ` by ${count.started_by_name}` : ''}
              {count.completed_at ? ` · completed ${formatDateTime(count.completed_at, user?.currency)}` : ''}
            </Typography>
            {count.notes && (
              <Typography variant="caption" color="text.secondary">
                {count.notes}
              </Typography>
            )}
          </Box>
        </Stack>
        {counting && isAuditor && (
          <Stack direction="row" spacing={1}>
            <Button color="inherit" onClick={() => finish('cancel')}>
              Cancel count
            </Button>
            <Button variant="contained" startIcon={<TaskAltOutlinedIcon />} onClick={() => finish('complete')}>
              Complete
            </Button>
          </Stack>
        )}
      </Stack>

      {counting && (
        <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: '14px', borderColor: 'primary.main' }}>
          <Stack
            component="form"
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{ alignItems: { sm: 'center' } }}
            onSubmit={(e) => {
              e.preventDefault();
              openBin(binCode);
            }}
          >
            <TextField
              autoFocus
              label="Scan a bin label to count it"
              value={binCode}
              onChange={(e) => setBinCode(e.target.value.toUpperCase())}
              autoComplete="off"
              sx={{ flex: 1 }}
              slotProps={{
                input: { startAdornment: <InputAdornment position="start"><QrCodeScannerOutlinedIcon fontSize="small" /></InputAdornment> },
                htmlInput: { style: { fontFamily: 'monospace', fontWeight: 700 } },
              }}
            />
            <Button type="submit" variant="contained" disabled={opening || !binCode.trim()} sx={{ height: 56, minWidth: 130 }}>
              {opening ? 'Opening…' : 'Open bin'}
            </Button>
          </Stack>
        </Paper>
      )}

      <Box sx={{ mb: 1 }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 0.5 }}>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            Count progress
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {count.closed_bins} of {count.active_bins} active bins closed
          </Typography>
        </Stack>
        <LinearProgress variant="determinate" value={Math.min(100, count.count_percent)} sx={{ height: 8, borderRadius: 4, mb: 2 }} />
      </Box>

      <StatCards
        cards={[
          { label: 'Count percentage', value: `${count.count_percent.toFixed(count.count_percent % 1 ? 1 : 0)}%`, color: 'primary.main', icon: <DonutLargeOutlinedIcon sx={{ fontSize: 18 }} /> },
          { label: 'Bins being counted', value: String(count.open_bins), color: 'info.main', icon: <LockOpenOutlinedIcon sx={{ fontSize: 18 }} /> },
          { label: 'Not started', value: bins ? String(notStarted) : '–', color: 'text.primary', icon: <HourglassEmptyRoundedIcon sx={{ fontSize: 18 }} /> },
          { label: 'Lines · units', value: `${count.lines.toLocaleString()} · ${qtyLabel(count.units)}`, color: 'text.primary', icon: <FormatListNumberedOutlinedIcon sx={{ fontSize: 18 }} /> },
        ]}
      />

      <SectionTabs value={tab} onChange={setTab}>
        <Tab value="bins" label="Bins" />
        {isAuditor && <Tab value="variance" label="Variance report" />}
      </SectionTabs>

      {tab === 'bins' && (
        <>
          <Stack direction="row" spacing={1.5} sx={{ mb: 1.5, flexWrap: 'wrap', alignItems: 'center' }} useFlexGap>
            <InlineSelectFilter
              label="Show"
              value={binFilter}
              onChange={(v) => setBinFilter(v as typeof binFilter)}
              minWidth={170}
              options={[
                { value: '', label: 'All bins' },
                ...(Object.keys(BIN_STATUS_META) as PhysicalInventoryBinStatus[]).map((s) => ({
                  value: s,
                  label: `${BIN_STATUS_META[s].label} (${(bins ?? []).filter((b) => b.status === s).length})`,
                })),
              ]}
            />
            <Typography variant="caption" color="text.secondary">
              Click a bin to see its count sheet{counting ? ', or a not-started one to start counting it' : ''}.
            </Typography>
          </Stack>
          <ReportTable<PhysicalInventoryBinRow>
            loading={bins === null}
            rows={shownBins}
            rowKey={(b) => b.bin_location_id}
            onRowClick={viewBin}
            emptyLabel={binFilter ? 'No bins with this status.' : 'This branch has no active bins.'}
            columns={[
              {
                key: 'code',
                label: 'Bin',
                render: (b) => (
                  <Box>
                    <Typography variant="body2" sx={{ fontWeight: 800, fontFamily: 'monospace' }}>
                      {b.code}
                    </Typography>
                    {(b.description || b.remarks) && (
                      <Typography variant="caption" color="text.secondary">
                        {[b.description, !b.is_active ? b.remarks : null].filter(Boolean).join(' · ')}
                      </Typography>
                    )}
                  </Box>
                ),
              },
              { key: 'status', label: 'Status', render: (b) => <StatusBadge {...BIN_STATUS_META[b.status]} /> },
              { key: 'lines', label: 'Lines', kind: 'number' },
              { key: 'items', label: 'Items', kind: 'number' },
              { key: 'units', label: 'Units', kind: 'number' },
              {
                key: 'audited_lines',
                label: 'Audited',
                kind: 'number',
                render: (b) => (b.audited_lines ? <Typography component="span" variant="body2" sx={{ color: 'warning.main', fontWeight: 700 }}>{b.audited_lines}</Typography> : '—'),
              },
              {
                key: 'who',
                label: 'Counted by',
                render: (b) => (
                  <Box>
                    <Typography variant="body2">{b.opened_by_name ?? '—'}</Typography>
                    {b.closed_at && (
                      <Typography variant="caption" color="text.secondary">
                        closed {formatDateTime(b.closed_at, user?.currency)}
                      </Typography>
                    )}
                  </Box>
                ),
              },
            ]}
          />
        </>
      )}

      {tab === 'variance' && isAuditor && <VarianceTab count={count} />}
    </div>
  );
}

type VarianceFilter = '' | 'differences' | PhysicalInventoryVarianceRow['status'];

/** Counted (across active bins) against the stock copied when the count started — in units and at cost. */
function VarianceTab({ count }: { count: PhysicalInventory }) {
  const { user } = useAuth();
  const notify = useSnackbar();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const money = (v: number | null) => (v === null ? '—' : `${v < 0 ? '−' : ''}${symbol}${formatMoney(Math.abs(v))}`);

  const [rows, setRows] = useState<PhysicalInventoryVarianceRow[] | null>(null);
  const [filter, setFilter] = useState<VarianceFilter>('differences');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(200);

  useEffect(() => {
    api
      .get<PhysicalInventoryVarianceRow[]>(`/physical-inventories/${count.id}/variance`)
      .then(setRows)
      .catch((err) => {
        setRows([]);
        notify(err instanceof ApiError ? err.message : 'Could not load the variance', 'error');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count.id]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter(
      (r) =>
        (!filter || (filter === 'differences' ? r.status !== 'match' : r.status === filter)) &&
        (!q || [r.product_name, r.sku, r.barcode, ...r.found_in].some((v) => v?.toLowerCase().includes(q)))
    );
  }, [rows, filter, search]);

  const all = rows ?? [];
  const shortValue = sumOf(all.filter((r) => (r.variance_value ?? 0) < 0), (r) => r.variance_value);
  const overValue = sumOf(all.filter((r) => (r.variance_value ?? 0) > 0), (r) => r.variance_value);
  const cards = [
    { label: 'Items counted', value: all.filter((r) => r.status !== 'not_found').length.toLocaleString(), color: 'text.primary', icon: <FormatListNumberedOutlinedIcon sx={{ fontSize: 18 }} /> },
    { label: 'Differences', value: all.filter((r) => r.status !== 'match').length.toLocaleString(), color: 'warning.main', icon: <SearchIcon sx={{ fontSize: 18 }} /> },
    { label: 'Short (at cost)', value: money(shortValue), color: 'error.main', icon: <SearchIcon sx={{ fontSize: 18 }} /> },
    { label: 'Over (at cost)', value: money(overValue), color: 'info.main', icon: <SearchIcon sx={{ fontSize: 18 }} /> },
    { label: 'Net variance', value: money(shortValue + overValue), color: shortValue + overValue < 0 ? 'error.main' : 'success.main', icon: <SearchIcon sx={{ fontSize: 18 }} /> },
  ];

  const columns: ReportColumn<PhysicalInventoryVarianceRow>[] = [
    {
      key: 'product_name',
      label: 'Item',
      render: (r) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {r.product_name}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {[r.sku, r.found_in.length ? `in ${r.found_in.join(', ')}` : null].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      ),
    },
    { key: 'sku', label: 'SKU', screenOnly: false, render: undefined, value: (r) => r.sku ?? '' },
    { key: 'system_quantity', label: 'System (at start)', kind: 'number' },
    { key: 'counted_quantity', label: 'Counted', kind: 'number' },
    {
      key: 'variance',
      label: 'Variance',
      kind: 'number',
      render: (r) => (
        <Typography component="span" variant="body2" sx={{ fontWeight: 800, color: r.variance < 0 ? 'error.main' : r.variance > 0 ? 'info.main' : 'text.secondary' }}>
          {r.variance > 0 ? '+' : ''}
          {qtyLabel(r.variance)}
        </Typography>
      ),
    },
    { key: 'unit_cost', label: 'Unit cost', kind: 'money', value: (r) => r.unit_cost ?? '' },
    {
      key: 'variance_value',
      label: 'Variance value',
      kind: 'money',
      value: (r) => r.variance_value ?? '',
      render: (r) => (
        <Typography component="span" variant="body2" sx={{ fontWeight: 700, color: (r.variance_value ?? 0) < 0 ? 'error.main' : (r.variance_value ?? 0) > 0 ? 'info.main' : 'text.secondary' }}>
          {money(r.variance_value)}
        </Typography>
      ),
    },
    { key: 'status', label: 'Status', value: (r) => VARIANCE_STATUS_META[r.status].label, render: (r) => <StatusBadge {...VARIANCE_STATUS_META[r.status]} /> },
  ];
  // SKU is in the Item cell on screen; a column of its own only in exports.
  const screenColumns = columns.filter((c) => c.key !== 'sku');
  const totals = {
    system_quantity: sumOf(shown, (r) => r.system_quantity),
    counted_quantity: sumOf(shown, (r) => r.counted_quantity),
    variance: sumOf(shown, (r) => r.variance),
    variance_value: sumOf(shown, (r) => r.variance_value),
  };

  async function onExport(format: 'xlsx' | 'csv' | 'pdf') {
    try {
      const extra: ReportColumn<PhysicalInventoryVarianceRow>[] =
        format === 'pdf' ? [] : [{ key: 'found_in', label: 'Found in bins', value: (r) => r.found_in.join(', ') }];
      await exportReport(format, {
        title: `Physical inventory variance ${count.reference}`,
        subtitle: count.store_name ?? '',
        range: { from: count.created_at.slice(0, 10), to: (count.completed_at ?? new Date().toISOString()).slice(0, 10) },
        filters: [
          filter ? `Showing: ${filter === 'differences' ? 'Differences only' : VARIANCE_STATUS_META[filter].label}` : 'Showing: all items',
          search.trim() ? `Search: "${search.trim()}"` : '',
          `Compared with the stock copied at the start · ${count.closed_bins} of ${count.active_bins} bins closed`,
        ].filter(Boolean),
        stats: cards.map((c) => ({ label: c.label, value: c.value })),
        columns: [...columns.map((c) => (c.key === 'product_name' ? { ...c, render: undefined } : c)), ...extra] as ReportColumn<unknown>[],
        rows: shown,
        totals,
        printedBy: user?.name ?? null,
        currency,
      });
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not prepare the export', 'error');
    }
  }

  return (
    <>
      <StatCards cards={cards} />
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ mb: 1.5, justifyContent: 'space-between', alignItems: { md: 'center' } }}>
        <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', alignItems: 'center' }} useFlexGap>
          <TextField
            size="small"
            placeholder="Search item, SKU or bin"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            sx={{ minWidth: 260 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          />
          <InlineSelectFilter
            label="Show"
            value={filter}
            onChange={(v) => setFilter(v as VarianceFilter)}
            minWidth={170}
            options={[
              { value: 'differences', label: 'Differences only' },
              { value: '', label: 'All items' },
              { value: 'short', label: 'Short' },
              { value: 'over', label: 'Over' },
              { value: 'not_found', label: 'Not found in any bin' },
              { value: 'match', label: 'Matches' },
            ]}
          />
        </Stack>
        <Stack direction="row" spacing={1}>
          <PrintButton onPrint={() => onExport('pdf')} disabled={!rows || shown.length === 0} />
          <ExportButton onExport={onExport} disabled={!rows || shown.length === 0} />
        </Stack>
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
        Compared with the branch's stock copied when {count.reference} started. Only active bins count. Completing the count updates the stock on hand by these variances.
      </Typography>
      <ReportTable<PhysicalInventoryVarianceRow>
        loading={rows === null}
        rows={shown.slice(0, limit)}
        rowKey={(r) => r.product_id}
        columns={screenColumns}
        totals={totals}
        emptyLabel={filter === 'differences' ? 'No differences — everything counted matches.' : 'Nothing to show.'}
      />
      {shown.length > limit && (
        <Stack sx={{ alignItems: 'center', mt: 1.5 }}>
          <Button onClick={() => setLimit((l) => l + 500)}>
            Show more ({(shown.length - limit).toLocaleString()} left)
          </Button>
        </Stack>
      )}
    </>
  );
}
