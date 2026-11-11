import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type { BinLocation, Store } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { useConfirm } from '../../ConfirmDialog';
import { useList } from '../useList';
import { useFormErrors } from '../useFormErrors';
import { DataTable, type Column } from '../DataTable';
import { ListToolbar } from '../ListToolbar';
import { InlineSelectFilter } from '../InlineSelectFilter';
import { SearchableSelect } from '../SearchableSelect';
import { Modal } from '../Modal';
import { storeLabel } from '../../storeLabel';
import { printBinLabels } from './printPhysicalInventory';
import { BIN_STATUS_META, StatusBadge } from './piUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import AddIcon from '@mui/icons-material/Add';
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';

/**
 * Physical Inventory → Bin Locations: the places stock sits in each
 * branch. Counters scan a bin's printed label to open it for counting; an
 * inactive bin is excluded from counts, with a remark saying why.
 */
export function BinLocationsTab({ stores }: { stores: Store[] }) {
  const { hasPermission } = useAuth();
  const notify = useSnackbar();
  const confirm = useConfirm();
  const canManage = hasPermission('inventory.adjust');

  const [storeFilter, setStoreFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editing, setEditing] = useState<BinLocation | 'new' | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [printing, setPrinting] = useState(false);

  // A single-branch company never needs to pick.
  useEffect(() => {
    if (stores.length === 1 && !storeFilter) setStoreFilter(String(stores[0].id));
  }, [stores, storeFilter]);

  const { data, meta, loading, error, page, setPage, perPage, setPerPage, sort, setSort, q, setQ, reload } = useList<BinLocation>('/bin-locations', {
    store_id: storeFilter,
    is_active: statusFilter,
  });

  async function printLabels() {
    setPrinting(true);
    try {
      const params = new URLSearchParams({ per_page: '1000', sort: 'code', is_active: '1' });
      if (storeFilter) params.set('store_id', storeFilter);
      if (q.trim()) params.set('q', q.trim());
      const bins = await api.get<BinLocation[]>(`/bin-locations?${params}`);
      if (bins.length === 0) {
        notify('No active bins to print', 'warning');
        return;
      }
      printBinLabels(bins);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not load the bins', 'error');
    } finally {
      setPrinting(false);
    }
  }

  async function remove(bin: BinLocation) {
    if (!(await confirm(`Bin ${bin.code} will be removed from ${bin.store_name ?? 'this branch'}.`, { title: `Delete bin ${bin.code}?`, confirmLabel: 'Delete', cancelLabel: 'Keep it' }))) return;
    try {
      await api.del(`/bin-locations/${bin.id}`);
      notify(`Bin ${bin.code} deleted`);
      reload();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not delete the bin', 'error');
    }
  }

  const columns: Column<BinLocation>[] = [
    {
      key: 'code',
      label: 'Bin',
      sortKey: 'code',
      render: (b) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 800, fontFamily: 'monospace' }}>
            {b.code}
          </Typography>
          {b.description && (
            <Typography variant="caption" color="text.secondary">
              {b.description}
            </Typography>
          )}
        </Box>
      ),
    },
    ...(stores.length > 1 && !storeFilter ? [{ key: 'store_name', label: 'Branch', render: (b: BinLocation) => b.store_name ?? `#${b.store_id}` }] : []),
    {
      key: 'status',
      label: 'Status',
      width: 130,
      render: (b) => <StatusBadge {...(b.is_active ? { label: 'Active', color: BIN_STATUS_META.closed.color } : BIN_STATUS_META.excluded)} />,
    },
    {
      key: 'remarks',
      label: 'Remarks',
      render: (b) => (
        <Typography variant="body2" color={b.remarks ? 'text.primary' : 'text.disabled'}>
          {b.remarks ?? '—'}
        </Typography>
      ),
    },
    { key: 'times_counted', label: 'Counts', align: 'right', width: 90, render: (b) => b.times_counted },
  ];

  return (
    <div>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1.5, mb: 2 }}>
        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 18 }}>Bin Locations</Typography>
          <Typography variant="body2" color="text.secondary">
            Where stock sits in each branch. Print the labels, stick them on the shelves, and counters scan them to count bin by bin.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
          <Button variant="outlined" startIcon={<PrintOutlinedIcon />} onClick={printLabels} disabled={printing}>
            {printing ? 'Preparing…' : 'Print labels'}
          </Button>
          {canManage && (
            <>
              <Button variant="outlined" startIcon={<UploadFileOutlinedIcon />} onClick={() => setImportOpen(true)}>
                Import
              </Button>
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
                Add bin
              </Button>
            </>
          )}
        </Stack>
      </Stack>

      <ListToolbar
        search={q}
        onSearchChange={setQ}
        onRefresh={reload}
        refreshing={loading}
        extra={
          <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }} useFlexGap>
            {stores.length > 1 && (
              <InlineSelectFilter
                label="Branch"
                compactOnMobile
                value={storeFilter}
                onChange={setStoreFilter}
                options={[{ value: '', label: 'All branches' }, ...stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))]}
              />
            )}
            <InlineSelectFilter
              label="Status"
              compactOnMobile
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: '', label: 'All' },
                { value: '1', label: 'Active' },
                { value: '0', label: 'Excluded' },
              ]}
            />
          </Stack>
        }
      />

      <DataTable
        columns={columns}
        rows={data}
        rowKey={(b) => b.id}
        loading={loading}
        error={error}
        meta={meta}
        page={page}
        onPageChange={setPage}
        perPage={perPage}
        onPerPageChange={setPerPage}
        sort={sort}
        onSortChange={setSort}
        emptyLabel={q || statusFilter ? 'No bins match these filters.' : 'No bins yet. Add them one by one, or import a list.'}
        rowActions={
          canManage
            ? (b) => (
                <Stack direction="row" spacing={0.25}>
                  <Tooltip title="Edit">
                    <IconButton size="small" aria-label={`Edit ${b.code}`} onClick={() => setEditing(b)}>
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={b.times_counted > 0 ? 'Already counted — exclude it instead' : 'Delete'}>
                    <span>
                      <IconButton size="small" aria-label={`Delete ${b.code}`} disabled={b.times_counted > 0} onClick={() => remove(b)}>
                        <DeleteOutlineOutlinedIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Stack>
              )
            : undefined
        }
      />

      <BinDialog
        bin={editing}
        stores={stores}
        defaultStoreId={storeFilter}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
      />
      <ImportBinsDialog
        open={importOpen}
        stores={stores}
        defaultStoreId={storeFilter}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          setImportOpen(false);
          reload();
        }}
      />
    </div>
  );
}

function BinDialog({
  bin,
  stores,
  defaultStoreId,
  onClose,
  onSaved,
}: {
  bin: BinLocation | 'new' | null;
  stores: Store[];
  defaultStoreId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const notify = useSnackbar();
  const isNew = bin === 'new';
  const existing = bin && bin !== 'new' ? bin : null;
  const [storeId, setStoreId] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [active, setActive] = useState(true);
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const { fieldErrors, formError, clearErrors, reportError } = useFormErrors();

  useEffect(() => {
    if (!bin) return;
    setStoreId(existing ? String(existing.store_id) : defaultStoreId || (stores.length === 1 ? String(stores[0].id) : ''));
    setCode(existing?.code ?? '');
    setDescription(existing?.description ?? '');
    setActive(existing?.is_active ?? true);
    setRemarks(existing?.remarks ?? '');
    clearErrors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bin]);

  async function submit() {
    setSaving(true);
    clearErrors();
    const body = { code, description: description.trim() || null, is_active: active, remarks: remarks.trim() || null };
    try {
      if (existing) {
        await api.put(`/bin-locations/${existing.id}`, body);
        notify(`Bin ${code.trim().toUpperCase()} saved`);
      } else {
        await api.post('/bin-locations', { ...body, store_id: Number(storeId) });
        notify(`Bin ${code.trim().toUpperCase()} added`);
      }
      onSaved();
    } catch (err) {
      reportError(err, 'Could not save the bin');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={!!bin} title={isNew ? 'Add a bin' : `Edit bin ${existing?.code ?? ''}`} onClose={onClose} compact>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          {isNew && (
            <SearchableSelect
              label="Branch"
              required
              fullWidth
              value={storeId}
              onChange={setStoreId}
              disabled={stores.length === 1}
              error={!!fieldErrors?.store_id}
              helperText={fieldErrors?.store_id}
              options={stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))}
            />
          )}
          <TextField
            label="Bin code"
            required
            autoFocus
            fullWidth
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 40))}
            disabled={!!existing && existing.times_counted > 0}
            error={!!fieldErrors?.code}
            helperText={fieldErrors?.code ?? (existing && existing.times_counted > 0 ? 'Already counted, so the code stays as it is.' : 'What is printed on the label, e.g. LD001A')}
            slotProps={{ htmlInput: { style: { fontFamily: 'monospace', fontWeight: 700 } } }}
          />
          <TextField label="Description" fullWidth value={description} onChange={(e) => setDescription(e.target.value.slice(0, 150))} placeholder="e.g. Aisle 1, top shelf" />
          <FormControlLabel control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />} label={active ? 'Active — counted' : 'Excluded from counting'} />
          <TextField
            label="Remarks"
            fullWidth
            value={remarks}
            onChange={(e) => setRemarks(e.target.value.slice(0, 255))}
            placeholder={active ? 'Optional' : 'Why it is excluded, e.g. Display only'}
          />
          {formError && <Alert severity="error">{formError}</Alert>}
          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving || !code.trim() || (isNew && !storeId)}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </Stack>
        </Stack>
      </form>
    </Modal>
  );
}

/** One bin per line: "CODE" or "CODE, description" (a tab works too, so a spreadsheet column pastes straight in). */
function parseBins(text: string): { code: string; description: string }[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [code, ...rest] = line.split(/\t|,|;/);
      return { code: code.trim().replace(/^"|"$/g, ''), description: rest.join(' ').trim().replace(/^"|"$/g, '') };
    })
    .filter((b) => b.code && !/^(bin|code|bin code)$/i.test(b.code));
}

function ImportBinsDialog({
  open,
  stores,
  defaultStoreId,
  onClose,
  onImported,
}: {
  open: boolean;
  stores: Store[];
  defaultStoreId: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const notify = useSnackbar();
  const [storeId, setStoreId] = useState('');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const { formError, clearErrors, reportError } = useFormErrors();
  const bins = parseBins(text);

  useEffect(() => {
    if (!open) return;
    setStoreId(defaultStoreId || (stores.length === 1 ? String(stores[0].id) : ''));
    setText('');
    clearErrors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function loadFile(file: File) {
    setText(await file.text());
  }

  async function submit() {
    setSaving(true);
    clearErrors();
    try {
      const result = await api.post<{ added: number; updated: number; skipped: { row: number; code: string; reason: string }[] }>('/bin-locations/import', {
        store_id: Number(storeId),
        bins,
      });
      notify(
        `${result.added} bin${result.added === 1 ? '' : 's'} added` +
          (result.updated ? `, ${result.updated} updated` : '') +
          (result.skipped.length ? `, ${result.skipped.length} skipped` : ''),
        result.skipped.length ? 'warning' : 'success'
      );
      onImported();
    } catch (err) {
      reportError(err, 'Could not import the bins');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} title="Import bins" onClose={onClose} compact>
      <Stack spacing={2} sx={{ pt: 0.5 }}>
        <SearchableSelect
          label="Branch"
          required
          fullWidth
          value={storeId}
          onChange={setStoreId}
          disabled={stores.length === 1}
          options={stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))}
        />
        <TextField
          label="Bins, one per line"
          multiline
          minRows={8}
          maxRows={16}
          fullWidth
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'LD001A, Aisle 1 top\nLD002A, Aisle 1 bottom\nHALLWAY'}
          helperText={`${bins.length} bin${bins.length === 1 ? '' : 's'} found. Code first, then an optional description after a comma or tab. Bins the branch already has are kept.`}
          slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }}
        />
        <Button component="label" variant="outlined" startIcon={<UploadFileOutlinedIcon />} sx={{ alignSelf: 'flex-start' }}>
          Load a CSV or text file
          <input type="file" hidden accept=".csv,.txt,text/csv,text/plain" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
        </Button>
        {formError && <Alert severity="error">{formError}</Alert>}
        <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="contained" onClick={submit} disabled={saving || !storeId || bins.length === 0}>
            {saving ? 'Importing…' : `Import ${bins.length || ''} bin${bins.length === 1 ? '' : 's'}`}
          </Button>
        </Stack>
      </Stack>
    </Modal>
  );
}
