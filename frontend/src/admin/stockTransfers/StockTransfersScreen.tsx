import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type { Store, StockTransfer, StockTransferDetail, StockTransferStatus } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { useList } from '../useList';
import { DataTable, type Column } from '../DataTable';
import { ListToolbar } from '../ListToolbar';
import { InlineSelectFilter } from '../InlineSelectFilter';
import { formatDate } from '../../regional';
import { storeLabel } from '../../storeLabel';
import { StatusBadge } from '../physicalInventory/piUtils';
import { StockTransferForm } from './StockTransferForm';
import { StockTransferDetailView } from './StockTransferDetailView';
import { qty, TRANSFER_STATUS_META } from './transferUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import CircularProgress from '@mui/material/CircularProgress';
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import MoveToInboxOutlinedIcon from '@mui/icons-material/MoveToInboxOutlined';

type Destination = Pick<Store, 'id' | 'name' | 'code'>;
type View = { kind: 'list' } | { kind: 'new' } | { kind: 'open'; id: number } | { kind: 'edit'; transfer: StockTransferDetail };

/**
 * Inventory → Transfers: bulk transfers between branches (TR-000001).
 * The sending branch builds and sends one; it shows as in transit until
 * the receiving branch receives it. Each user sees the transfers going
 * out of, or coming into, the branches they work at.
 */
export function StockTransfersScreen() {
  const { user } = useAuth();
  const notify = useSnackbar();
  const [view, setView] = useState<View>({ kind: 'list' });
  const [stores, setStores] = useState<Store[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [opened, setOpened] = useState<StockTransferDetail | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [storeFilter, setStoreFilter] = useState('');
  const [direction, setDirection] = useState<'' | 'out' | 'in'>('');

  useEffect(() => {
    api.get<Store[]>('/stores?per_page=100').then(setStores).catch(() => setStores([]));
    api.get<Destination[]>('/inventory/transfer-destinations').then(setDestinations).catch(() => setDestinations([]));
  }, []);

  // "Going out" / "coming in" are relative to one branch, so they need one picked.
  const filters: Record<string, string> = { status: statusFilter };
  if (storeFilter && direction === 'out') filters.from_store_id = storeFilter;
  else if (storeFilter && direction === 'in') filters.to_store_id = storeFilter;
  else filters.store_id = storeFilter;

  const { data, meta, loading, error, page, setPage, perPage, setPerPage, sort, setSort, q, setQ, reload } = useList<StockTransfer>('/stock-transfers', filters, view.kind === 'list');

  const open = useCallback(
    (id: number) => {
      setOpened(null);
      setView({ kind: 'open', id });
      api
        .get<StockTransferDetail>(`/stock-transfers/${id}`)
        .then(setOpened)
        .catch((err) => {
          notify(err instanceof ApiError ? err.message : 'Could not open the transfer', 'error');
          setView({ kind: 'list' });
        });
    },
    [notify]
  );

  const backToList = () => {
    setView({ kind: 'list' });
    setOpened(null);
    reload();
  };

  if (view.kind === 'new' || view.kind === 'edit') {
    return (
      <StockTransferForm
        existing={view.kind === 'edit' ? view.transfer : null}
        stores={stores}
        destinations={destinations}
        onBack={() => (view.kind === 'edit' ? open(view.transfer.id) : backToList())}
        onSaved={(t) => {
          setOpened(t);
          setView({ kind: 'open', id: t.id });
        }}
      />
    );
  }

  if (view.kind === 'open') {
    if (!opened) {
      return (
        <Stack sx={{ alignItems: 'center', py: 6 }}>
          <CircularProgress size={26} />
        </Stack>
      );
    }
    return <StockTransferDetailView transfer={opened} onChange={setOpened} onEdit={() => setView({ kind: 'edit', transfer: opened })} onBack={backToList} />;
  }

  const columns: Column<StockTransfer>[] = [
    {
      key: 'reference',
      label: 'Transfer',
      sortKey: 'reference',
      render: (t) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {t.reference}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {formatDate(t.created_at, user?.currency)}
            {t.created_by_name ? ` · ${t.created_by_name}` : ''}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'route',
      label: 'From → To',
      render: (t) => (
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
              {t.from_store_name}
            </Typography>
            <ArrowForwardIcon sx={{ fontSize: 15, color: 'text.secondary' }} />
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
              {t.to_store_name}
            </Typography>
          </Stack>
          {t.notes && (
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', maxWidth: 300 }}>
              {t.notes}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      key: 'lines',
      label: 'Products · units',
      align: 'right',
      width: 160,
      render: (t) => (
        <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
          {t.line_count} · {qty(t.units)}
          {t.units_received !== null && t.units_received < t.units && (
            <Typography component="span" variant="caption" color="error.main" sx={{ display: 'block' }}>
              {qty(t.units - t.units_received)} short
            </Typography>
          )}
        </Typography>
      ),
    },
    { key: 'status', label: 'Status', width: 130, render: (t) => <StatusBadge {...TRANSFER_STATUS_META[t.status]} /> },
  ];

  return (
    <div>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1.5, mb: 2 }}>
        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 18 }}>Stock Transfers</Typography>
          <Typography variant="body2" color="text.secondary">
            Move many products to another branch at once. Sending takes them out of this branch; the other branch adds them when it receives.
          </Typography>
        </Box>
        {stores.length > 0 && destinations.length > 1 && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setView({ kind: 'new' })}>
            New transfer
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
                ...(Object.keys(TRANSFER_STATUS_META) as StockTransferStatus[]).map((s) => ({ value: s, label: TRANSFER_STATUS_META[s].label })),
              ]}
            />
            {stores.length > 0 && (
              <InlineSelectFilter
                label="Branch"
                compactOnMobile
                value={storeFilter}
                onChange={setStoreFilter}
                options={[{ value: '', label: 'All branches' }, ...stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))]}
              />
            )}
            {storeFilter && (
              <InlineSelectFilter
                label="Direction"
                compactOnMobile
                value={direction}
                onChange={(v) => setDirection(v as '' | 'out' | 'in')}
                options={[
                  { value: '', label: 'In and out' },
                  { value: 'out', label: 'Going out' },
                  { value: 'in', label: 'Coming in' },
                ]}
              />
            )}
          </Stack>
        }
      />

      <DataTable
        columns={columns}
        rows={data}
        rowKey={(t) => t.id}
        loading={loading}
        error={error}
        meta={meta}
        page={page}
        onPageChange={setPage}
        perPage={perPage}
        onPerPageChange={setPerPage}
        sort={sort}
        onSortChange={setSort}
        emptyLabel={statusFilter || storeFilter || q ? 'No transfers match these filters.' : 'No transfers yet. Click "New transfer" to send stock to another branch.'}
        rowActions={(t) => {
          const toReceive = t.status === 'in_transit' && t.can_receive;
          return (
            <Tooltip title={toReceive ? 'Receive' : 'Open'}>
              <IconButton size="small" aria-label={`Open ${t.reference}`} onClick={() => open(t.id)} color={toReceive ? 'primary' : 'default'}>
                {toReceive ? <MoveToInboxOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
          );
        }}
      />
    </div>
  );
}
