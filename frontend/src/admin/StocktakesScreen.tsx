import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api/client';
import type { Category, Stocktake, StocktakeStatus, Store } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useSnackbar } from '../Snackbar';
import { useList } from './useList';
import { useFormErrors } from './useFormErrors';
import { DataTable, type Column } from './DataTable';
import { ListToolbar } from './ListToolbar';
import { InlineSelectFilter } from './InlineSelectFilter';
import { SearchableSelect } from './SearchableSelect';
import { Modal } from './Modal';
import { formatDate, formatDateTime } from '../regional';
import { storeLabel } from '../storeLabel';
import { formatQty } from './purchaseOrderUtils';
import { StocktakeCountView } from './StocktakeCountView';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import LinearProgress from '@mui/material/LinearProgress';
import AddIcon from '@mui/icons-material/Add';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import SouthWestIcon from '@mui/icons-material/SouthWest';
import NorthEastIcon from '@mui/icons-material/NorthEast';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';

const STATUS_META: Record<StocktakeStatus, { label: string; color: string }> = {
  in_progress: { label: 'Counting', color: 'var(--mui-palette-info-main)' },
  completed: { label: 'Completed', color: 'var(--mui-palette-success-main)' },
  cancelled: { label: 'Cancelled', color: 'var(--mui-palette-text-secondary)' },
};

/** Same soft dot-and-label badge the purchase order and quotation lists use. */
export function StocktakeStatusChip({ status }: { status: StocktakeStatus }) {
  const { label, color } = STATUS_META[status];
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        minWidth: 92,
        px: 1.25,
        py: 0.375,
        borderRadius: 999,
        fontSize: 12.5,
        fontWeight: 600,
        lineHeight: 1.4,
        whiteSpace: 'nowrap',
        color,
        bgcolor: `color-mix(in srgb, ${color} 12%, transparent)`,
        border: '1px solid',
        borderColor: `color-mix(in srgb, ${color} 28%, transparent)`,
      }}
    >
      <Box component="span" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
      {label}
    </Box>
  );
}

/** The row of figures above a list — same cards as Inventory → Movements. */
export function StatCards({ cards }: { cards: { label: string; value: string; color: string; icon: ReactNode }[] }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: `repeat(${cards.length}, 1fr)` }, gap: 1.5, mb: 2 }}>
      {cards.map((card) => (
        <Box key={card.label} sx={{ p: 1.75, borderRadius: '14px', border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'text.secondary' }}>
            {card.icon}
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {card.label}
            </Typography>
          </Stack>
          <Typography sx={{ mt: 0.5, fontWeight: 800, fontSize: 24, color: card.color, fontVariantNumeric: 'tabular-nums' }}>{card.value}</Typography>
        </Box>
      ))}
    </Box>
  );
}

export function StocktakeProgress({ stocktake }: { stocktake: Pick<Stocktake, 'counted_items' | 'total_items'> }) {
  const pct = stocktake.total_items > 0 ? Math.round((stocktake.counted_items / stocktake.total_items) * 100) : 0;
  return (
    <Box sx={{ minWidth: 140 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="caption" sx={{ fontWeight: 600 }}>
          {stocktake.counted_items} of {stocktake.total_items}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {pct}%
        </Typography>
      </Stack>
      <LinearProgress variant="determinate" value={pct} sx={{ height: 6, borderRadius: 3 }} />
    </Box>
  );
}

/**
 * Inventory → Stocktake. The list of counts, and the count itself once one
 * is opened (StocktakeCountView takes over the tab until "Back").
 */
export function StocktakesScreen() {
  const { user, hasPermission } = useAuth();
  const currency = user?.currency;
  const canAdjust = hasPermission('inventory.adjust');

  const [statusFilter, setStatusFilter] = useState('');
  const [storeFilter, setStoreFilter] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [stores, setStores] = useState<Store[]>([]);

  const { data, meta, loading, error, page, setPage, perPage, setPerPage, sort, setSort, q, setQ, reload } = useList<Stocktake>(
    '/stocktakes',
    { status: statusFilter, store_id: storeFilter },
    openId === null
  );

  const [summary, setSummary] = useState<{ stocktakes: number; units_added: number; units_removed: number } | null>(null);
  const summaryKey = JSON.stringify({ statusFilter, storeFilter, q });
  useEffect(() => {
    if (openId !== null) return;
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (storeFilter) params.set('store_id', storeFilter);
    if (q.trim()) params.set('q', q.trim());
    api
      .get<{ stocktakes: number; units_added: number; units_removed: number }>(`/stocktakes/summary?${params}`)
      .then(setSummary)
      .catch(() => setSummary(null));
    // summaryKey stands in for the three filters; openId refetches on coming back from a count.
  }, [summaryKey, openId]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadStores = useCallback(() => {
    api.get<Store[]>('/stores?per_page=100').then(setStores).catch(() => setStores([]));
  }, []);
  useEffect(loadStores, [loadStores]);

  if (openId !== null) {
    return (
      <StocktakeCountView
        stocktakeId={openId}
        onBack={() => {
          setOpenId(null);
          reload();
        }}
      />
    );
  }

  const columns: Column<Stocktake>[] = [
    {
      key: 'reference',
      label: 'Cycle count',
      sortKey: 'reference',
      render: (s) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {s.reference}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Started {formatDate(s.created_at, currency)}
            {s.started_by_name ? ` · ${s.started_by_name}` : ''}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'scope',
      label: 'Branch & scope',
      render: (s) => (
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
            {s.store_name ?? `#${s.store_id}`}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {s.category_name ? `Category: ${s.category_name}` : 'All tracked products'}
          </Typography>
        </Box>
      ),
    },
    { key: 'progress', label: 'Counted', render: (s) => <StocktakeProgress stocktake={s} />, width: 180 },
    {
      key: 'variance',
      label: 'Differences',
      align: 'right',
      width: 110,
      render: (s) => (
        <Typography variant="body2" sx={{ fontWeight: 700, color: s.variance_items > 0 ? 'warning.main' : 'text.secondary' }}>
          {s.variance_items}
        </Typography>
      ),
    },
    {
      key: 'completed_at',
      label: 'Finished',
      sortKey: 'completed_at',
      render: (s) =>
        s.completed_at ? (
          formatDateTime(s.completed_at, currency)
        ) : s.cancelled_at ? (
          <Typography variant="body2" color="text.secondary">
            Cancelled {formatDate(s.cancelled_at, currency)}
          </Typography>
        ) : (
          <Typography variant="body2" color="text.disabled">
            —
          </Typography>
        ),
    },
    { key: 'status', label: 'Status', render: (s) => <StocktakeStatusChip status={s.status} />, width: 120 },
  ];

  const filtersActive = !!(statusFilter || storeFilter || q);

  return (
    <div>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1.5, mb: 2 }}>
        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 18 }}>Cycle Count</Typography>
          <Typography variant="body2" color="text.secondary">
            Count what's on the shelves, see where it differs from the system, and correct the stock in one go.
          </Typography>
        </Box>
        {canAdjust && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setStartOpen(true)}>
            Start a cycle count
          </Button>
        )}
      </Stack>

      <StatCards
        cards={[
          { label: 'Cycle counts', value: summary ? String(summary.stocktakes) : '–', color: 'text.primary', icon: <FactCheckOutlinedIcon sx={{ fontSize: 18 }} /> },
          { label: 'Units added', value: summary ? `+${formatQty(summary.units_added)}` : '–', color: 'success.main', icon: <SouthWestIcon sx={{ fontSize: 18 }} /> },
          { label: 'Units removed', value: summary ? `−${formatQty(summary.units_removed)}` : '–', color: 'error.main', icon: <NorthEastIcon sx={{ fontSize: 18 }} /> },
        ]}
      />

      <ListToolbar
        search={q}
        onSearchChange={setQ}
        onRefresh={reload}
        refreshing={loading}
        extra={
          <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }} useFlexGap>
            <InlineSelectFilter
              label="Status"
              compactOnMobile
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: '', label: 'All statuses' },
                ...(Object.keys(STATUS_META) as StocktakeStatus[]).map((s) => ({ value: s, label: STATUS_META[s].label })),
              ]}
            />
            {stores.length > 1 && (
              <InlineSelectFilter
                label="Branch"
                compactOnMobile
                value={storeFilter}
                onChange={setStoreFilter}
                options={[{ value: '', label: 'All branches' }, ...stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))]}
              />
            )}
          </Stack>
        }
      />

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
        emptyLabel={filtersActive ? 'No cycle counts match these filters.' : 'No cycle counts yet. Click "Start a cycle count" to count a branch.'}
        rowActions={(s) => (
          <Tooltip title={s.status === 'in_progress' && canAdjust ? 'Continue counting' : 'Open'}>
            <IconButton size="small" aria-label={`Open ${s.reference}`} onClick={() => setOpenId(s.id)}>
              <VisibilityOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      />

      <StartStocktakeDialog
        open={startOpen}
        stores={stores}
        onClose={() => setStartOpen(false)}
        onStarted={(s) => {
          setStartOpen(false);
          setOpenId(s.id);
        }}
      />
    </div>
  );
}

function StartStocktakeDialog({ open, stores, onClose, onStarted }: { open: boolean; stores: Store[]; onClose: () => void; onStarted: (s: Stocktake) => void }) {
  const notify = useSnackbar();
  const { hasPermission } = useAuth();
  const [storeId, setStoreId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [notes, setNotes] = useState('');
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [saving, setSaving] = useState(false);
  const { fieldErrors, formError, clearErrors, reportError } = useFormErrors();

  useEffect(() => {
    if (!open) return;
    setStoreId(stores.length === 1 ? String(stores[0].id) : '');
    setCategoryId('');
    setNotes('');
    clearErrors();
    // Scoping to a category is optional; without categories.view the picker just isn't offered.
    if (hasPermission('categories.view') && categories === null) {
      api.get<Category[]>('/categories?per_page=100&sort=name').then(setCategories).catch(() => setCategories([]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submit() {
    setSaving(true);
    clearErrors();
    try {
      const created = await api.post<Stocktake>('/stocktakes', {
        store_id: Number(storeId),
        category_id: categoryId ? Number(categoryId) : null,
        notes: notes.trim() || null,
      });
      notify(`${created.reference} started with ${created.total_items} item${created.total_items === 1 ? '' : 's'} to count`);
      onStarted(created);
    } catch (err) {
      reportError(err, 'Could not start the cycle count');
    } finally {
      setSaving(false);
    }
  }

  const parentName = (c: Category) => (c.parent_id ? categories?.find((p) => p.id === c.parent_id)?.name : null);

  return (
    <Modal open={open} title="Start a cycle count" onClose={onClose} compact>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <SearchableSelect
            label="Branch to count"
            required
            fullWidth
            value={storeId}
            onChange={setStoreId}
            disabled={stores.length === 1}
            error={!!fieldErrors?.store_id}
            helperText={fieldErrors?.store_id}
            options={stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))}
          />
          {categories && categories.length > 0 && (
            <SearchableSelect
              label="What to count"
              fullWidth
              value={categoryId}
              onChange={setCategoryId}
              error={!!fieldErrors?.category_id}
              helperText={fieldErrors?.category_id ?? 'Pick a category to count just that part of the store (its sub-categories are included).'}
              options={[
                { value: '', label: 'All stock-tracked products' },
                ...categories.map((c) => ({ value: String(c.id), label: parentName(c) ? `${parentName(c)} › ${c.name}` : c.name })),
              ]}
            />
          )}
          <TextField
            label="Notes"
            fullWidth
            value={notes}
            onChange={(e) => setNotes(e.target.value.slice(0, 255))}
            placeholder="e.g. Month-end count, aisle 3"
          />
          <Alert severity="info" variant="outlined">
            You can keep selling while you count. Each item's difference is worked out against the stock at the moment you count it.
          </Alert>
          {formError && <Alert severity="error">{formError}</Alert>}
          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving || !storeId}>
              {saving ? 'Starting…' : 'Start counting'}
            </Button>
          </Stack>
        </Stack>
      </form>
    </Modal>
  );
}
