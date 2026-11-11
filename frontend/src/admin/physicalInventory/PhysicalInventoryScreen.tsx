import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { PhysicalInventory, PhysicalInventoryStatus, Store } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { useList } from '../useList';
import { useFormErrors } from '../useFormErrors';
import { DataTable, type Column } from '../DataTable';
import { ListToolbar } from '../ListToolbar';
import { InlineSelectFilter } from '../InlineSelectFilter';
import { SearchableSelect } from '../SearchableSelect';
import { SectionTabs } from '../SectionTabs';
import { Modal } from '../Modal';
import { formatDate } from '../../regional';
import { storeLabel } from '../../storeLabel';
import { useRouteState } from '../../routing';
import { BinLocationsTab } from './BinLocationsTab';
import { PhysicalInventoryDetail } from './PhysicalInventoryDetail';
import { COUNT_STATUS_META, qtyLabel, StatusBadge } from './piUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import LinearProgress from '@mui/material/LinearProgress';
import Tab from '@mui/material/Tab';
import AddIcon from '@mui/icons-material/Add';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import QrCodeScannerOutlinedIcon from '@mui/icons-material/QrCodeScannerOutlined';

type PiTab = 'counts' | 'bins';
const TABS: PiTab[] = ['counts', 'bins'];

/**
 * Physical Inventory — a full count of a branch, bin by bin, kept as an
 * inventory of its own: starting a count copies the branch's stock into
 * it, and completing the count updates the stock on hand from it. Counts
 * on one tab, the bin list on the other.
 */
export function PhysicalInventoryScreen() {
  const [tab, setTab] = useRouteState<PiTab>(2, TABS, 'counts', (t) => `/admin/physical-inventory/${t}`);
  const [stores, setStores] = useState<Store[]>([]);

  const loadStores = useCallback(() => {
    api.get<Store[]>('/stores?per_page=100').then(setStores).catch(() => setStores([]));
  }, []);
  useEffect(loadStores, [loadStores]);

  return (
    <div>
      <SectionTabs value={tab} onChange={setTab}>
        <Tab value="counts" label="Counts" />
        <Tab value="bins" label="Bin Locations" />
      </SectionTabs>
      {tab === 'counts' && <CountsTab stores={stores} />}
      {tab === 'bins' && <BinLocationsTab stores={stores} />}
    </div>
  );
}

function CountProgress({ count }: { count: PhysicalInventory }) {
  return (
    <Box sx={{ minWidth: 150 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="caption" sx={{ fontWeight: 600 }}>
          {count.closed_bins} of {count.active_bins} bins
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {Math.round(count.count_percent)}%
        </Typography>
      </Stack>
      <LinearProgress variant="determinate" value={Math.min(100, count.count_percent)} sx={{ height: 6, borderRadius: 3 }} />
    </Box>
  );
}

function CountsTab({ stores }: { stores: Store[] }) {
  const { user, hasPermission } = useAuth();
  const currency = user?.currency;
  const canStart = hasPermission('inventory.adjust');

  // Counters land on the counts still running — those are the ones they can work on.
  const [statusFilter, setStatusFilter] = useState(canStart ? '' : 'in_progress');
  const [storeFilter, setStoreFilter] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [startOpen, setStartOpen] = useState(false);

  const { data, meta, loading, error, page, setPage, perPage, setPerPage, sort, setSort, q, setQ, reload } = useList<PhysicalInventory>(
    '/physical-inventories',
    { status: statusFilter, store_id: storeFilter },
    openId === null
  );

  if (openId !== null) {
    return (
      <PhysicalInventoryDetail
        countId={openId}
        onBack={() => {
          setOpenId(null);
          reload();
        }}
      />
    );
  }

  const columns: Column<PhysicalInventory>[] = [
    {
      key: 'reference',
      label: 'Count',
      sortKey: 'reference',
      render: (c) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {c.reference}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Started {formatDate(c.created_at, currency)}
            {c.started_by_name ? ` · ${c.started_by_name}` : ''}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'store',
      label: 'Branch',
      render: (c) => (
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
            {c.store_name ?? `#${c.store_id}`}
          </Typography>
          {c.notes && (
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', maxWidth: 260 }}>
              {c.notes}
            </Typography>
          )}
        </Box>
      ),
    },
    { key: 'progress', label: 'Bins closed', render: (c) => <CountProgress count={c} />, width: 190 },
    {
      key: 'lines',
      label: 'Lines · units',
      align: 'right',
      width: 140,
      render: (c) => (
        <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
          {c.lines.toLocaleString()} · {qtyLabel(c.units)}
        </Typography>
      ),
    },
    { key: 'status', label: 'Status', render: (c) => <StatusBadge {...COUNT_STATUS_META[c.status]} />, width: 130 },
  ];

  return (
    <div>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1.5, mb: 2 }}>
        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 18 }}>Physical Inventory</Typography>
          <Typography variant="body2" color="text.secondary">
            Count a whole branch bin by bin. The stock is copied in when a count starts, and completing the count updates the stock on hand.
          </Typography>
        </Box>
        {canStart && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setStartOpen(true)}>
            Start a count
          </Button>
        )}
      </Stack>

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
                ...(Object.keys(COUNT_STATUS_META) as PhysicalInventoryStatus[]).map((s) => ({ value: s, label: COUNT_STATUS_META[s].label })),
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
        rowKey={(c) => c.id}
        loading={loading}
        error={error}
        meta={meta}
        page={page}
        onPageChange={setPage}
        perPage={perPage}
        onPerPageChange={setPerPage}
        sort={sort}
        onSortChange={setSort}
        emptyLabel={statusFilter || storeFilter || q ? 'No counts match these filters.' : canStart ? 'No counts yet. Add your bins, then click "Start a count".' : 'No count is running. A supervisor starts one.'}
        rowActions={(c) => (
          <Tooltip title={c.status === 'in_progress' ? 'Count bins' : 'Open'}>
            <IconButton size="small" aria-label={`Open ${c.reference}`} onClick={() => setOpenId(c.id)}>
              {c.status === 'in_progress' ? <QrCodeScannerOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        )}
      />

      <StartCountDialog
        open={startOpen}
        stores={stores}
        onClose={() => setStartOpen(false)}
        onStarted={(c) => {
          setStartOpen(false);
          setOpenId(c.id);
        }}
      />
    </div>
  );
}

function StartCountDialog({ open, stores, onClose, onStarted }: { open: boolean; stores: Store[]; onClose: () => void; onStarted: (c: PhysicalInventory) => void }) {
  const notify = useSnackbar();
  const [storeId, setStoreId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const { fieldErrors, formError, clearErrors, reportError } = useFormErrors();

  useEffect(() => {
    if (!open) return;
    setStoreId(stores.length === 1 ? String(stores[0].id) : '');
    setNotes('');
    clearErrors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function submit() {
    setSaving(true);
    clearErrors();
    try {
      const created = await api.post<PhysicalInventory>('/physical-inventories', { store_id: Number(storeId), notes: notes.trim() || null });
      notify(`${created.reference} started with ${created.active_bins} bin${created.active_bins === 1 ? '' : 's'} to count`);
      onStarted(created);
    } catch (err) {
      reportError(err, 'Could not start the count');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} title="Start a physical inventory" onClose={onClose} compact>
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
          <TextField label="Notes" fullWidth value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 255))} placeholder="e.g. Year-end inventory 2026" />
          <Alert severity="info" variant="outlined">
            The branch's stock is copied in <b>now</b>, and every count is compared with that copy. Sales made during the count will show as shortages, so count
            while the branch isn't selling. Completing the count updates the stock on hand from it.
          </Alert>
          {formError && <Alert severity="error">{formError}</Alert>}
          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving || !storeId}>
              {saving ? 'Starting…' : 'Start count'}
            </Button>
          </Stack>
        </Stack>
      </form>
    </Modal>
  );
}
