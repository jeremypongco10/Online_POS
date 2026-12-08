import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../api/client';
import { useSnackbar } from '../../Snackbar';
import { formatMoney } from '../../pos/format';
import { Modal } from '../Modal';
import { SupplierPicker, type SupplierOption } from '../SupplierPicker';
import { qtyText } from './reportUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Checkbox from '@mui/material/Checkbox';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Table from '@mui/material/Table';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableRow from '@mui/material/TableRow';
import TableCell from '@mui/material/TableCell';

/** One product the report suggests ordering. */
export interface ReorderCandidate {
  product_id: number;
  name: string;
  sku: string | null;
  on_hand: number;
  /** The quantity the report suggests. */
  quantity: number;
  /** Shown under the name, e.g. "Already on a draft order". */
  note?: string;
  /** Unticked to start with (e.g. already on a draft order). */
  skip?: boolean;
}

interface Hint {
  product_id: number;
  unit_cost: number;
  last_supplier: { id: number; name: string } | null;
}

interface Line extends ReorderCandidate {
  selected: boolean;
  qty: string;
  unit_cost: number;
  /** Supplier id as a string; '' = the default supplier below. */
  supplier: string;
}

/** Most lines sent for hints in one go (the endpoint's cap). */
const MAX_LINES = 500;

/**
 * Turns a reorder list into draft purchase orders for one branch. Each
 * product goes to the supplier it was last bought from — products carry
 * no supplier of their own — and anything never ordered before goes to
 * the default supplier picked here. One draft order per supplier, priced
 * at the branch's cost price (or the last order's price), ready to check
 * and approve on the Purchase Orders screen.
 */
export function CreatePurchaseOrdersDialog({
  open,
  storeId,
  storeName,
  source,
  candidates,
  currencySymbol,
  onClose,
}: {
  open: boolean;
  storeId: string;
  storeName: string;
  /** Where the list came from, for the orders' notes ("Reorder suggestions", "Low stock"). */
  source: string;
  candidates: ReorderCandidate[];
  currencySymbol: string;
  onClose: () => void;
}) {
  const notify = useSnackbar();
  const [lines, setLines] = useState<Line[]>([]);
  const [knownSuppliers, setKnownSuppliers] = useState<SupplierOption[]>([]);
  const [fallback, setFallback] = useState<SupplierOption | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCreated([]);
    setFallback(null);
    const list = candidates.slice(0, MAX_LINES);
    setLines(list.map((c) => ({ ...c, selected: !c.skip && c.quantity > 0, qty: String(c.quantity), unit_cost: 0, supplier: '' })));
    if (list.length === 0) return;
    setLoading(true);
    api
      .get<Hint[]>(`/purchases/reorder-hints?store_id=${storeId}&product_ids=${list.map((c) => c.product_id).join(',')}`)
      .then((hints) => {
        const byId = new Map(hints.map((h) => [h.product_id, h]));
        const suppliers = new Map<number, SupplierOption>();
        hints.forEach((h) => h.last_supplier && suppliers.set(h.last_supplier.id, h.last_supplier));
        setKnownSuppliers([...suppliers.values()].sort((a, b) => a.name.localeCompare(b.name)));
        setLines((prev) =>
          prev.map((l) => {
            const h = byId.get(l.product_id);
            return { ...l, unit_cost: h?.unit_cost ?? 0, supplier: h?.last_supplier ? String(h.last_supplier.id) : '' };
          })
        );
      })
      .catch(() => setError('Could not look up suppliers and costs. You can still pick a supplier below.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Suppliers to choose from per line: the ones these products were bought from, plus the default.
  const supplierChoices = useMemo(() => {
    const all = new Map(knownSuppliers.map((s) => [s.id, s]));
    if (fallback) all.set(fallback.id, fallback);
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [knownSuppliers, fallback]);
  const supplierName = (id: string) => supplierChoices.find((s) => String(s.id) === id)?.name ?? '';

  const chosen = lines.filter((l) => l.selected);
  const invalid = chosen.filter((l) => !(Number(l.qty) > 0));
  const needsFallback = chosen.some((l) => l.supplier === '');
  // One draft order per supplier.
  const groups = useMemo(() => {
    const map = new Map<string, Line[]>();
    for (const l of chosen) {
      const key = l.supplier || (fallback ? String(fallback.id) : '');
      if (!key) continue;
      map.set(key, [...(map.get(key) ?? []), l]);
    }
    return [...map.entries()].map(([supplierId, items]) => ({ supplierId, items }));
  }, [chosen, fallback]);
  const total = chosen.reduce((sum, l) => sum + (Number(l.qty) || 0) * l.unit_cost, 0);
  const allSelected = lines.length > 0 && lines.every((l) => l.selected);

  function update(i: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  async function submit() {
    setSaving(true);
    setError(null);
    const done: string[] = [];
    try {
      for (const g of groups) {
        const po = await api.post<{ po_number: string }>('/purchases', {
          store_id: Number(storeId),
          supplier_id: Number(g.supplierId),
          notes: `From ${source}`,
          items: g.items.map((l) => ({ product_id: l.product_id, quantity: Number(l.qty), unit_cost: l.unit_cost })),
        });
        done.push(po.po_number);
      }
      setCreated(done);
      notify(`${done.length} draft purchase order${done.length === 1 ? '' : 's'} created: ${done.join(', ')}`);
    } catch (err) {
      setCreated(done);
      setError(
        (done.length ? `Created ${done.join(', ')}, then stopped: ` : '') + (err instanceof ApiError ? err.message : 'Could not create the purchase order.')
      );
    } finally {
      setSaving(false);
    }
  }

  function openPurchaseOrders() {
    onClose();
    window.history.pushState(null, '', '/admin/purchasing/purchase-orders');
    window.dispatchEvent(new PopStateEvent('popstate'));
  }

  if (created.length > 0 && !error) {
    return (
      <Modal open={open} title="Purchase orders created" onClose={onClose} compact>
        <Stack spacing={2}>
          <Alert severity="success">
            {created.length === 1 ? `${created[0]} was` : `${created.join(', ')} were`} saved as {created.length === 1 ? 'a draft' : 'drafts'} for {storeName}. Check the
            prices and quantities, then approve {created.length === 1 ? 'it' : 'them'} on the Purchase Orders screen.
          </Alert>
          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={onClose}>Close</Button>
            <Button variant="contained" onClick={openPurchaseOrders}>
              Open Purchase Orders
            </Button>
          </Stack>
        </Stack>
      </Modal>
    );
  }

  return (
    <Modal open={open} title={`Create purchase orders · ${storeName}`} onClose={onClose} maxWidth="lg">
      <Stack spacing={2}>
        <Typography variant="body2" color="text.secondary">
          Each product goes to the supplier it was last bought from. Products never ordered before go to the default supplier. You get one draft order per
          supplier to check and approve.
        </Typography>
        {candidates.length > MAX_LINES && <Alert severity="warning">Only the first {MAX_LINES} products are listed. Create these, then run the report again for the rest.</Alert>}

        <Box sx={{ maxWidth: 420 }}>
          <SupplierPicker
            label="Default supplier (for products never ordered before)"
            value={fallback}
            onChange={setFallback}
            required={needsFallback}
            error={needsFallback && !fallback}
            helperText={needsFallback && !fallback ? 'Some ticked products have no past supplier — pick one, or choose per line' : undefined}
          />
        </Box>

        {loading ? (
          <Stack sx={{ alignItems: 'center', py: 4 }}>
            <CircularProgress size={26} />
          </Stack>
        ) : (
          <Box sx={{ maxHeight: '52vh', overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: '10px' }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={!allSelected && chosen.length > 0}
                      onChange={(e) => setLines((prev) => prev.map((l) => ({ ...l, selected: e.target.checked })))}
                      slotProps={{ input: { 'aria-label': 'Tick all' } }}
                    />
                  </TableCell>
                  <TableCell>Product</TableCell>
                  <TableCell align="right">On hand</TableCell>
                  <TableCell align="right" sx={{ width: 120 }}>
                    Order
                  </TableCell>
                  <TableCell align="right">Unit cost</TableCell>
                  <TableCell sx={{ minWidth: 200 }}>Supplier</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((l, i) => (
                  <TableRow key={l.product_id} sx={{ opacity: l.selected ? 1 : 0.55 }}>
                    <TableCell padding="checkbox">
                      <Checkbox checked={l.selected} onChange={(e) => update(i, { selected: e.target.checked })} slotProps={{ input: { 'aria-label': `Order ${l.name}` } }} />
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {l.name}
                      </Typography>
                      <Typography variant="caption" color={l.note ? 'warning.main' : 'text.secondary'}>
                        {[l.sku, l.note].filter(Boolean).join(' · ')}
                      </Typography>
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: l.on_hand <= 0 ? 'error.main' : undefined }}>
                      {qtyText(l.on_hand)}
                    </TableCell>
                    <TableCell align="right">
                      <TextField
                        size="small"
                        value={l.qty}
                        disabled={!l.selected}
                        error={l.selected && !(Number(l.qty) > 0)}
                        onChange={(e) => update(i, { qty: e.target.value.replace(/[^0-9.]/g, '') })}
                        slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' }, 'aria-label': `Quantity of ${l.name}` } }}
                      />
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: l.unit_cost > 0 ? undefined : 'text.secondary' }}>
                      {l.unit_cost > 0 ? `${currencySymbol}${formatMoney(l.unit_cost)}` : 'Not set'}
                    </TableCell>
                    <TableCell>
                      <TextField
                        select
                        size="small"
                        fullWidth
                        value={l.supplier}
                        disabled={!l.selected}
                        onChange={(e) => update(i, { supplier: e.target.value })}
                        slotProps={{ select: { displayEmpty: true }, htmlInput: { 'aria-label': `Supplier for ${l.name}` } }}
                      >
                        <MenuItem value="">
                          <em>{fallback ? `Default (${fallback.name})` : 'Default supplier'}</em>
                        </MenuItem>
                        {supplierChoices.map((s) => (
                          <MenuItem key={s.id} value={String(s.id)}>
                            {s.name}
                          </MenuItem>
                        ))}
                      </TextField>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}

        {groups.length > 0 && (
          <Typography variant="body2">
            <b>
              {groups.length} draft order{groups.length === 1 ? '' : 's'}:
            </b>{' '}
            {groups.map((g) => `${supplierName(g.supplierId)} (${g.items.length})`).join(', ')} · about {currencySymbol}
            {formatMoney(total)} at cost
          </Typography>
        )}
        {lines.some((l) => l.selected && l.unit_cost <= 0) && (
          <Alert severity="info" variant="outlined">
            Products with no cost go on the order at 0. Fill in their price on the draft before approving it.
          </Alert>
        )}
        {error && <Alert severity="error">{error}</Alert>}

        <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="contained" onClick={submit} disabled={saving || loading || chosen.length === 0 || invalid.length > 0 || (needsFallback && !fallback) || created.length > 0}>
            {saving ? 'Creating…' : `Create ${groups.length || ''} draft order${groups.length === 1 ? '' : 's'}`.replace('  ', ' ')}
          </Button>
        </Stack>
      </Stack>
    </Modal>
  );
}
