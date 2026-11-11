import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, ApiError } from '../api/client';
import type { Stocktake, StocktakeItem } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useConfirm } from '../ConfirmDialog';
import { useSnackbar } from '../Snackbar';
import { useList } from './useList';
import { DataTable, type Column } from './DataTable';
import { ListToolbar } from './ListToolbar';
import { Modal } from './Modal';
import { formatDateTime } from '../regional';
import { formatQty, num } from './purchaseOrderUtils';
import { StatCards, StocktakeProgress, StocktakeStatusChip } from './StocktakesScreen';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import Alert from '@mui/material/Alert';
import Chip from '@mui/material/Chip';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import Checkbox from '@mui/material/Checkbox';
import CircularProgress from '@mui/material/CircularProgress';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import QrCodeScannerOutlinedIcon from '@mui/icons-material/QrCodeScannerOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import SouthWestIcon from '@mui/icons-material/SouthWest';
import NorthEastIcon from '@mui/icons-material/NorthEast';

type ItemFilter = 'all' | 'uncounted' | 'counted' | 'variance';

const signed = (n: number) => (n > 0 ? `+${formatQty(n)}` : formatQty(n));

/**
 * One line's count, edited in place. Saves on Enter or when the field
 * loses focus, and only when the value actually changed; Enter also moves
 * to the next line's field so a list can be keyed straight through.
 */
function CountInput({ item, disabled, onSave }: { item: StocktakeItem; disabled: boolean; onSave: (item: StocktakeItem, value: number | null) => Promise<void> }) {
  const saved = item.counted_quantity !== null ? formatQty(item.counted_quantity) : '';
  const [value, setValue] = useState(saved);
  const [saving, setSaving] = useState(false);

  useEffect(() => setValue(saved), [saved]);

  async function commit() {
    const trimmed = value.trim();
    if (trimmed === saved) return;
    if (trimmed !== '' && !(num(trimmed) >= 0)) {
      setValue(saved);
      return;
    }
    setSaving(true);
    try {
      await onSave(item, trimmed === '' ? null : num(trimmed));
    } catch {
      setValue(saved);
    } finally {
      setSaving(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-stocktake-count]'));
      const next = inputs[inputs.indexOf(e.currentTarget) + 1];
      if (next) next.focus();
      else e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setValue(saved);
    }
  }

  return (
    <TextField
      size="small"
      type="number"
      value={value}
      disabled={disabled}
      placeholder="—"
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      sx={{ width: 120 }}
      slotProps={{
        htmlInput: { min: 0, step: 'any', 'data-stocktake-count': true, 'aria-label': `Counted quantity for ${item.product_name}` },
        input: {
          endAdornment: saving ? (
            <InputAdornment position="end">
              <CircularProgress size={14} />
            </InputAdornment>
          ) : item.unit_abbreviation && item.unit_abbreviation.toUpperCase() !== 'PCS' ? (
            <InputAdornment position="end">{item.unit_abbreviation}</InputAdornment>
          ) : undefined,
        },
      }}
    />
  );
}

export function StocktakeCountView({ stocktakeId, onBack }: { stocktakeId: number; onBack: () => void }) {
  const { user, hasPermission } = useAuth();
  const notify = useSnackbar();
  const confirm = useConfirm();
  const currency = user?.currency;
  const canAdjust = hasPermission('inventory.adjust');

  const [stocktake, setStocktake] = useState<Stocktake | null>(null);
  const [filter, setFilter] = useState<ItemFilter>('all');
  const [blind, setBlind] = useState(false);
  const [scanCode, setScanCode] = useState('');
  const [scanQty, setScanQty] = useState('1');
  const [scanning, setScanning] = useState(false);
  const [lastScan, setLastScan] = useState<StocktakeItem | null>(null);
  const [completeOpen, setCompleteOpen] = useState(false);
  const scanRef = useRef<HTMLInputElement | null>(null);

  const { data, meta, loading, error, page, setPage, perPage, setPerPage, q, setQ, reload } = useList<StocktakeItem>(`/stocktakes/${stocktakeId}/items`, {
    filter: filter === 'all' ? '' : filter,
  });

  // Lines saved since the page last loaded, shown in place of the loaded
  // copy so a count's difference appears at once; dropped on every reload.
  const [savedLines, setSavedLines] = useState<Record<number, StocktakeItem>>({});
  useEffect(() => setSavedLines({}), [data]);
  const rows = data.map((row) => savedLines[row.product_id] ?? row);

  const loadHeader = useCallback(() => {
    api
      .get<Stocktake>(`/stocktakes/${stocktakeId}`)
      .then(setStocktake)
      .catch((err) => notify(err instanceof ApiError ? err.message : 'Could not load the cycle count', 'error'));
    // notify omitted — see LoadQuoteDialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stocktakeId]);
  useEffect(loadHeader, [loadHeader]);

  // A long list reads better a page of 25 at a time.
  useEffect(() => setPerPage(25), [setPerPage]);

  const counting = stocktake?.status === 'in_progress' && canAdjust;
  const hideSystem = blind && stocktake?.status === 'in_progress';

  function refresh() {
    reload();
    loadHeader();
  }

  async function saveCount(item: StocktakeItem, value: number | null) {
    try {
      const line = await api.put<StocktakeItem>(`/stocktakes/${stocktakeId}/items/${item.product_id}`, { counted_quantity: value });
      setSavedLines((prev) => ({ ...prev, [line.product_id]: line }));
      loadHeader();
      // Keeps the row in view under its current filter until the list is refreshed by hand.
      if (filter !== 'all') reload();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not save that count', 'error');
      throw err;
    }
  }

  async function scan() {
    const code = scanCode.trim();
    if (!code || scanning) return;
    setScanning(true);
    try {
      const line = await api.post<StocktakeItem>(`/stocktakes/${stocktakeId}/scan`, { code, quantity: num(scanQty) || 1 });
      setLastScan(line);
      setScanCode('');
      setScanQty('1');
      refresh();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Scan failed', 'error');
    } finally {
      setScanning(false);
      scanRef.current?.focus();
    }
  }

  async function cancelStocktake() {
    if (!stocktake) return;
    const ok = await confirm('Nothing counted so far will be applied to stock. The cycle count stays on record as cancelled.', {
      title: `Cancel ${stocktake.reference}?`,
      confirmLabel: 'Cancel cycle count',
      cancelLabel: 'Keep counting',
    });
    if (!ok) return;
    try {
      setStocktake(await api.post<Stocktake>(`/stocktakes/${stocktakeId}/cancel`));
      notify(`${stocktake.reference} cancelled`);
      reload();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not cancel the cycle count', 'error');
    }
  }

  const columns: Column<StocktakeItem>[] = [
    {
      key: 'product',
      label: 'Product',
      render: (i) => (
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {i.product_name}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {[i.product_sku, i.product_barcode].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      ),
    },
  ];

  if (!hideSystem) {
    columns.push({
      key: 'system',
      label: stocktake?.status === 'in_progress' ? 'System' : 'System at count',
      align: 'right',
      width: 120,
      render: (i) => {
        // Before completion: what the system said when counted, or what it says now if not counted yet.
        const shown = i.system_quantity !== null ? i.system_quantity : stocktake?.status === 'in_progress' ? i.current_quantity : null;
        return shown !== null ? (
          <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
            {formatQty(shown)}
          </Typography>
        ) : (
          <Typography variant="body2" color="text.disabled">
            —
          </Typography>
        );
      },
    });
  }

  columns.push({
    key: 'counted',
    label: 'Counted',
    width: 140,
    render: (i) =>
      counting ? (
        <CountInput item={i} disabled={false} onSave={saveCount} />
      ) : (
        <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
          {i.counted_quantity !== null ? formatQty(i.counted_quantity) : '—'}
        </Typography>
      ),
  });

  if (!hideSystem) {
    columns.push({
      key: 'variance',
      label: stocktake?.status === 'completed' ? 'Adjusted' : 'Difference',
      align: 'right',
      width: 120,
      render: (i) => {
        const value = stocktake?.status === 'completed' ? (i.adjusted_quantity !== null ? num(i.adjusted_quantity) : null) : i.variance;
        if (value === null) {
          return (
            <Typography variant="body2" color="text.disabled">
              {stocktake?.status === 'completed' ? 'Not counted' : '—'}
            </Typography>
          );
        }
        return (
          <Typography
            variant="body2"
            sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: value > 0 ? 'success.main' : value < 0 ? 'error.main' : 'text.secondary' }}
          >
            {value === 0 ? 'Matches' : signed(value)}
          </Typography>
        );
      },
    });
  }

  const uncounted = stocktake ? stocktake.total_items - stocktake.counted_items : 0;
  const filterChips: { key: ItemFilter; label: string }[] = [
    { key: 'all', label: `All ${stocktake ? `(${stocktake.total_items})` : ''}` },
    { key: 'uncounted', label: `Not counted ${stocktake ? `(${uncounted})` : ''}` },
    { key: 'counted', label: `Counted ${stocktake ? `(${stocktake.counted_items})` : ''}` },
    { key: 'variance', label: `Differences ${stocktake ? `(${stocktake.variance_items})` : ''}` },
  ];

  return (
    <div>
      <Button startIcon={<ArrowBackIcon />} onClick={onBack} sx={{ mb: 1.5 }}>
        All cycle counts
      </Button>

      {/* ── Header ─────────────────────────────────────────────── */}
      <Paper variant="outlined" sx={{ p: 2.25, borderRadius: '14px', mb: 2 }}>
        {!stocktake ? (
          <Stack sx={{ alignItems: 'center', py: 3 }}>
            <CircularProgress size={24} />
          </Stack>
        ) : (
          <Stack direction={{ xs: 'column', md: 'row' }} sx={{ justifyContent: 'space-between', gap: 2, alignItems: { md: 'center' } }}>
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                <Typography sx={{ fontWeight: 800, fontSize: 22 }}>{stocktake.reference}</Typography>
                <StocktakeStatusChip status={stocktake.status} />
              </Stack>
              <Typography variant="body2" sx={{ fontWeight: 600, mt: 0.25 }}>
                {stocktake.store_name} · {stocktake.category_name ? `Category: ${stocktake.category_name}` : 'All tracked products'}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Started {formatDateTime(stocktake.created_at, currency)}
                {stocktake.started_by_name ? ` by ${stocktake.started_by_name}` : ''}
                {stocktake.completed_at
                  ? ` · Completed ${formatDateTime(stocktake.completed_at, currency)}${stocktake.completed_by_name ? ` by ${stocktake.completed_by_name}` : ''}`
                  : ''}
                {stocktake.notes ? ` · ${stocktake.notes}` : ''}
              </Typography>
            </Box>
            <Stack direction="row" spacing={3} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 200 }}>
                <StocktakeProgress stocktake={stocktake} />
              </Box>
              <Box sx={{ textAlign: 'right' }}>
                <Typography variant="caption" color="text.secondary">
                  Differences
                </Typography>
                <Typography sx={{ fontWeight: 800, fontSize: 24, lineHeight: 1.1, color: stocktake.variance_items > 0 ? 'warning.main' : 'text.primary' }}>
                  {stocktake.variance_items}
                </Typography>
              </Box>
            </Stack>
          </Stack>
        )}
      </Paper>

      <StatCards
        cards={[
          {
            label: 'Items counted',
            value: stocktake ? `${stocktake.counted_items} / ${stocktake.total_items}` : '–',
            color: 'text.primary',
            icon: <FactCheckOutlinedIcon sx={{ fontSize: 18 }} />,
          },
          {
            label: stocktake?.status === 'completed' ? 'Units added' : 'Units over',
            value: stocktake && !hideSystem ? `+${formatQty(stocktake.units_over)}` : '–',
            color: 'success.main',
            icon: <SouthWestIcon sx={{ fontSize: 18 }} />,
          },
          {
            label: stocktake?.status === 'completed' ? 'Units removed' : 'Units short',
            value: stocktake && !hideSystem ? `−${formatQty(stocktake.units_short)}` : '–',
            color: 'error.main',
            icon: <NorthEastIcon sx={{ fontSize: 18 }} />,
          },
        ]}
      />

      {stocktake?.status === 'cancelled' && (
        <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>
          This cycle count was cancelled. Nothing from it was applied to stock.
        </Alert>
      )}
      {stocktake?.status === 'completed' && (
        <Alert severity="success" variant="outlined" sx={{ mb: 2 }}>
          Completed. Every counted item was corrected to its count, and each change is in Inventory → Movements as an adjustment for {stocktake.reference}.
        </Alert>
      )}

      {/* ── Scanner ────────────────────────────────────────────── */}
      {counting && (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: '14px', mb: 2 }}>
          {/* Bottom-aligned: the labels sit above the boxes, so centring would line the button up with label + box instead of the box. */}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-end' } }}>
            <TextField
              inputRef={scanRef}
              autoFocus
              fullWidth
              size="small"
              label="Scan a barcode or type a SKU"
              value={scanCode}
              onChange={(e) => setScanCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  scan();
                }
              }}
              autoComplete="off"
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <QrCodeScannerOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
                    </InputAdornment>
                  ),
                  endAdornment: scanning ? (
                    <InputAdornment position="end">
                      <CircularProgress size={16} />
                    </InputAdornment>
                  ) : undefined,
                },
              }}
            />
            <TextField
              size="small"
              label="Qty per scan"
              type="number"
              value={scanQty}
              onChange={(e) => setScanQty(e.target.value)}
              sx={{ width: { sm: 130 } }}
              slotProps={{ htmlInput: { min: 0, step: 'any' } }}
            />
            <Button variant="contained" onClick={scan} disabled={scanning || !scanCode.trim()} sx={{ minWidth: 100, height: 40, flexShrink: 0 }}>
              Add
            </Button>
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            {lastScan
              ? `Last scan: ${lastScan.product_name}, now ${formatQty(lastScan.counted_quantity ?? 0)} counted.`
              : 'Each scan adds to that item\'s count. Or type a count straight into the list below. Enter moves to the next item.'}
          </Typography>
        </Paper>
      )}

      {/* ── Lines ──────────────────────────────────────────────── */}
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mb: 1.5, alignItems: { md: 'center' }, justifyContent: 'space-between' }} useFlexGap>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
          {filterChips.map((c) => (
            <Chip
              key={c.key}
              label={c.label}
              color={filter === c.key ? 'primary' : 'default'}
              variant={filter === c.key ? 'filled' : 'outlined'}
              onClick={() => {
                setFilter(c.key);
                setPage(1);
              }}
            />
          ))}
        </Stack>
        {stocktake?.status === 'in_progress' && (
          <FormControlLabel
            control={<Switch checked={blind} onChange={(e) => setBlind(e.target.checked)} />}
            label="Blind count (hide system quantities)"
          />
        )}
      </Stack>

      <ListToolbar search={q} onSearchChange={setQ} onRefresh={refresh} refreshing={loading} />

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(i) => i.id}
        loading={loading}
        error={error}
        meta={meta}
        page={page}
        onPageChange={setPage}
        perPage={perPage}
        onPerPageChange={setPerPage}
        emptyLabel={filter === 'all' ? 'No products on this cycle count.' : 'Nothing here under this filter.'}
      />

      {counting && stocktake && (
        <Stack
          direction={{ xs: 'column-reverse', sm: 'row' }}
          spacing={1.5}
          sx={{ justifyContent: 'space-between', mt: 2.5, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}
        >
          <Button color="inherit" onClick={cancelStocktake}>
            Cancel cycle count
          </Button>
          <Button variant="contained" color="success" startIcon={<TaskAltOutlinedIcon />} onClick={() => setCompleteOpen(true)}>
            Complete & update stock
          </Button>
        </Stack>
      )}

      {stocktake && (
        <CompleteDialog
          open={completeOpen}
          stocktake={stocktake}
          onClose={() => setCompleteOpen(false)}
          onCompleted={(after) => {
            setCompleteOpen(false);
            setStocktake(after);
            setBlind(false);
            reload();
            const r = after.result;
            notify(
              r && r.adjusted_lines > 0
                ? `${after.reference} completed. ${r.adjusted_lines} item${r.adjusted_lines === 1 ? '' : 's'} corrected (+${formatQty(r.units_added)} / −${formatQty(r.units_removed)} units).`
                : `${after.reference} completed. Every count matched — no stock changed.`
            );
          }}
        />
      )}
    </div>
  );
}

function CompleteDialog({ open, stocktake, onClose, onCompleted }: { open: boolean; stocktake: Stocktake; onClose: () => void; onCompleted: (s: Stocktake) => void }) {
  const [zeroUncounted, setZeroUncounted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uncounted = stocktake.total_items - stocktake.counted_items;

  useEffect(() => {
    if (open) {
      setZeroUncounted(false);
      setError(null);
    }
  }, [open]);

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      onCompleted(await api.post<Stocktake>(`/stocktakes/${stocktake.id}/complete`, { zero_uncounted: zeroUncounted }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete the cycle count');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} title={`Complete ${stocktake.reference}?`} onClose={onClose} compact>
      <Stack spacing={2} sx={{ pt: 0.5 }}>
        <Box sx={{ p: 1.75, borderRadius: '12px', bgcolor: 'action.hover' }}>
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <Typography variant="body2">Counted</Typography>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {stocktake.counted_items} of {stocktake.total_items}
            </Typography>
          </Stack>
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <Typography variant="body2">Items that differ from the system</Typography>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {stocktake.variance_items}
            </Typography>
          </Stack>
        </Box>
        <Typography variant="body2">
          Each counted item's stock is corrected to your count. Anything sold since an item was counted is still taken off. This can't be undone, but
          you can always correct an item later with Adjust Stock.
        </Typography>
        {uncounted > 0 && (
          <Box>
            <FormControlLabel
              control={<Checkbox checked={zeroUncounted} onChange={(e) => setZeroUncounted(e.target.checked)} />}
              label={`Set the ${uncounted} uncounted item${uncounted === 1 ? '' : 's'} to zero`}
            />
            <Typography variant="caption" color={zeroUncounted ? 'warning.main' : 'text.secondary'} sx={{ display: 'block', pl: 4 }}>
              {zeroUncounted
                ? 'Only tick this if you counted the whole scope and these items really are not in the store.'
                : 'Left unticked, uncounted items keep their current stock.'}
            </Typography>
          </Box>
        )}
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose} disabled={saving}>
            Keep counting
          </Button>
          <Button variant="contained" color="success" onClick={submit} disabled={saving}>
            {saving ? 'Updating stock…' : 'Complete & update stock'}
          </Button>
        </Stack>
      </Stack>
    </Modal>
  );
}
