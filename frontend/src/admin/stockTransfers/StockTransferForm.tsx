import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type { InventoryStockRow, Store, StockTransferDetail } from '../../api/types';
import { useSnackbar } from '../../Snackbar';
import { useConfirm } from '../../ConfirmDialog';
import { useFormErrors } from '../useFormErrors';
import { SearchableSelect } from '../SearchableSelect';
import { StockProductPicker } from '../StockProductPicker';
import { useBarcodeScanner } from '../useBarcodeScanner';
import { storeLabel } from '../../storeLabel';
import { qty } from './transferUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Table from '@mui/material/Table';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableRow from '@mui/material/TableRow';
import TableCell from '@mui/material/TableCell';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';

interface Line {
  product_id: number;
  name: string;
  sku: string;
  unit: string | null;
  /** What the sending branch has; null when unknown (the branch changed since it was added). */
  available: number | null;
  quantity: string;
}

type Destination = Pick<Store, 'id' | 'name' | 'code'>;

/**
 * Building a transfer at the sending branch: pick the two branches, then
 * add products by searching or scanning (a second scan of the same item
 * adds one more). Saved as a draft, or saved and sent in one go — sending
 * takes the stock out of this branch straight away.
 */
export function StockTransferForm({
  existing,
  stores,
  destinations,
  onBack,
  onSaved,
}: {
  existing: StockTransferDetail | null;
  /** Branches this user works at — where stock may be sent from. */
  stores: Store[];
  /** Every active branch — where it may go. */
  destinations: Destination[];
  onBack: () => void;
  onSaved: (t: StockTransferDetail) => void;
}) {
  const notify = useSnackbar();
  const confirm = useConfirm();
  const { fieldErrors, formError, clearErrors, reportError } = useFormErrors();
  const [fromStoreId, setFromStoreId] = useState(existing ? String(existing.from_store_id) : stores.length === 1 ? String(stores[0].id) : '');
  const [toStoreId, setToStoreId] = useState(existing ? String(existing.to_store_id) : '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [lines, setLines] = useState<Line[]>(
    () =>
      existing?.items.map((i) => ({
        product_id: i.product_id,
        name: i.product_name,
        sku: i.sku,
        unit: i.unit,
        available: i.available_at_source,
        quantity: String(i.quantity),
      })) ?? []
  );
  const [picked, setPicked] = useState<InventoryStockRow | null>(null);
  const [saving, setSaving] = useState<'draft' | 'send' | null>(null);

  function addProduct(row: InventoryStockRow) {
    setLines((prev) => {
      const at = prev.findIndex((l) => l.product_id === row.product_id);
      if (at >= 0) {
        // Already on the list: one more, moved to the top so it's easy to see.
        const bumped = { ...prev[at], quantity: String(Number(prev[at].quantity || 0) + 1), available: Number(row.quantity) };
        return [bumped, ...prev.filter((_, i) => i !== at)];
      }
      return [{ product_id: row.product_id, name: row.name, sku: row.sku, unit: row.unit, available: Number(row.quantity), quantity: '1' }, ...prev];
    });
  }

  async function onScan(code: string) {
    if (!fromStoreId) return;
    setPicked(null);
    try {
      const rows = await api.get<InventoryStockRow[]>(`/inventory/stock?store_id=${fromStoreId}&per_page=5&q=${encodeURIComponent(code)}`);
      const exact = rows.find((r) => r.barcode === code || r.sku.toLowerCase() === code.toLowerCase());
      if (exact) addProduct(exact);
      else notify(`No tracked product with barcode ${code}`, 'warning');
    } catch {
      notify('Could not look up that barcode', 'error');
    }
  }
  useBarcodeScanner(onScan, saving === null);

  // Stock figures belong to the branch they came from.
  useEffect(() => {
    if (existing && String(existing.from_store_id) === fromStoreId) return;
    setLines((prev) => prev.map((l) => ({ ...l, available: null })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromStoreId]);

  const over = lines.filter((l) => l.available !== null && Number(l.quantity) > l.available);
  const totalUnits = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
  const fromName = stores.find((s) => String(s.id) === fromStoreId)?.name ?? '';
  const toName = destinations.find((s) => String(s.id) === toStoreId)?.name ?? '';

  async function save(send: boolean) {
    clearErrors();
    if (send) {
      const ok = await confirm(
        `${lines.length} product${lines.length === 1 ? '' : 's'} (${qty(totalUnits)} units) leave ${fromName}'s stock now and are in transit until ${toName} receives them.`,
        { title: `Send to ${toName}?`, confirmLabel: 'Send now', cancelLabel: 'Go back' }
      );
      if (!ok) return;
    }
    setSaving(send ? 'send' : 'draft');
    const body = {
      from_store_id: Number(fromStoreId),
      to_store_id: Number(toStoreId),
      notes: notes.trim() || null,
      items: lines.map((l) => ({ product_id: l.product_id, quantity: Number(l.quantity) })),
    };
    try {
      let saved = existing ? await api.put<StockTransferDetail>(`/stock-transfers/${existing.id}`, body) : await api.post<StockTransferDetail>('/stock-transfers', body);
      if (send) {
        try {
          saved = await api.post<StockTransferDetail>(`/stock-transfers/${saved.id}/send`);
          notify(`${saved.reference} sent to ${saved.to_store_name}`);
        } catch (err) {
          // Saved but not sent (usually a line short of stock) — keep the draft open to fix it.
          notify(`${saved.reference} saved as a draft. ${err instanceof ApiError ? err.message : 'It could not be sent.'}`, 'error');
        }
      } else {
        notify(`${saved.reference} saved as a draft`);
      }
      onSaved(saved);
    } catch (err) {
      reportError(err, 'Could not save the transfer');
    } finally {
      setSaving(null);
    }
  }

  const ready = !!fromStoreId && !!toStoreId && fromStoreId !== toStoreId && lines.length > 0 && lines.every((l) => Number(l.quantity) > 0);

  return (
    <div>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', mb: 2 }}>
        <IconButton onClick={onBack} aria-label="Back" sx={{ mt: 0.25 }}>
          <ArrowBackIcon />
        </IconButton>
        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 20 }}>{existing ? `Edit ${existing.reference}` : 'New transfer'}</Typography>
          <Typography variant="body2" color="text.secondary">
            Add products by searching or scanning. Sending takes them out of the sending branch's stock; the other branch adds them when it receives.
          </Typography>
        </Box>
      </Stack>

      <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: '14px' }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ alignItems: { md: 'center' } }}>
          <SearchableSelect
            label="From"
            required
            fullWidth
            value={fromStoreId}
            onChange={setFromStoreId}
            disabled={stores.length === 1}
            error={!!fieldErrors?.from_store_id}
            helperText={fieldErrors?.from_store_id}
            options={stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))}
          />
          <ArrowForwardIcon color="action" sx={{ display: { xs: 'none', md: 'block' } }} />
          <SearchableSelect
            label="To"
            required
            fullWidth
            value={toStoreId}
            onChange={setToStoreId}
            error={!!fieldErrors?.to_store_id || (!!toStoreId && toStoreId === fromStoreId)}
            helperText={fieldErrors?.to_store_id ?? (toStoreId && toStoreId === fromStoreId ? 'Pick a different branch' : undefined)}
            options={destinations.filter((d) => String(d.id) !== fromStoreId).map((d) => ({ value: String(d.id), label: storeLabel(d) }))}
          />
        </Stack>
        <TextField label="Notes" fullWidth value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 255))} placeholder="e.g. Weekly restock" sx={{ mt: 1.5 }} />
      </Paper>

      <Paper variant="outlined" sx={{ borderRadius: '14px', overflow: 'hidden', mb: 2 }}>
        <Box sx={{ p: 2, borderBottom: 1, borderColor: 'divider' }}>
          <StockProductPicker
            storeId={fromStoreId}
            value={picked}
            label="Add a product (search or scan)"
            onChange={(row) => {
              if (row) addProduct(row);
              setPicked(null);
            }}
          />
        </Box>
        {lines.length === 0 ? (
          <Typography color="text.secondary" sx={{ p: 3, textAlign: 'center' }}>
            {fieldErrors?.items ?? 'No products yet.'}
          </Typography>
        ) : (
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Product</TableCell>
                  <TableCell align="right">At {fromName || 'source'}</TableCell>
                  <TableCell align="right" sx={{ width: 150 }}>
                    Send
                  </TableCell>
                  <TableCell sx={{ width: 48 }} />
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((l, i) => {
                  const short = l.available !== null && Number(l.quantity) > l.available;
                  return (
                    <TableRow key={l.product_id}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {l.name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {l.sku}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: short ? 'error.main' : undefined }}>
                        {l.available === null ? '—' : `${qty(l.available)} ${l.unit ?? ''}`}
                      </TableCell>
                      <TableCell align="right">
                        <TextField
                          size="small"
                          value={l.quantity}
                          error={short || !(Number(l.quantity) > 0)}
                          onChange={(e) => {
                            const value = e.target.value.replace(/[^0-9.]/g, '');
                            setLines((prev) => prev.map((x, j) => (j === i ? { ...x, quantity: value } : x)));
                          }}
                          slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' }, 'aria-label': `Quantity of ${l.name}` } }}
                        />
                      </TableCell>
                      <TableCell>
                        <Tooltip title="Remove">
                          <IconButton size="small" aria-label={`Remove ${l.name}`} onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}>
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        )}
        {lines.length > 0 && (
          <Stack direction="row" sx={{ justifyContent: 'space-between', px: 2, py: 1.25, borderTop: 1, borderColor: 'divider', bgcolor: 'action.hover' }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {lines.length} product{lines.length === 1 ? '' : 's'}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
              {qty(totalUnits)} units
            </Typography>
          </Stack>
        )}
      </Paper>

      {over.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {over.length === 1 ? `${over[0].name} is` : `${over.length} products are`} more than {fromName} has. It can be saved as a draft, but not sent until the stock is there.
        </Alert>
      )}
      {formError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {formError}
        </Alert>
      )}

      <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
        <Button onClick={onBack} disabled={saving !== null}>
          Cancel
        </Button>
        <Button variant="outlined" onClick={() => save(false)} disabled={saving !== null || !ready}>
          {saving === 'draft' ? 'Saving…' : 'Save draft'}
        </Button>
        <Button variant="contained" startIcon={<LocalShippingOutlinedIcon />} onClick={() => save(true)} disabled={saving !== null || !ready || over.length > 0}>
          {saving === 'send' ? 'Sending…' : 'Send now'}
        </Button>
      </Stack>
    </div>
  );
}
