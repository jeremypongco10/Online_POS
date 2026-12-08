import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { StockVelocityRow } from '../api/types';
import { formatMoney } from '../pos/format';
import { Modal } from './Modal';
import { formatQty, num, type PoLineDraft } from './purchaseOrderUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import CircularProgress from '@mui/material/CircularProgress';
import Table from '@mui/material/Table';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableRow from '@mui/material/TableRow';
import TableCell from '@mui/material/TableCell';

interface Hint {
  product_id: number;
  unit_cost: number;
  last_supplier: { id: number; name: string } | null;
  tax_rate_id: number | null;
}

/** Whose product it is, relative to the supplier on this order. */
type Match = 'this' | 'none' | 'other';

interface Row {
  product_id: number;
  name: string;
  sku: string;
  on_hand: number;
  days_cover: number | null;
  in_draft: number;
  suggested: number;
  unit_cost: number;
  tax_rate_id: number | null;
  last_supplier: { id: number; name: string } | null;
  match: Match;
  onThisOrder: boolean;
  selected: boolean;
  qty: string;
}

const MATCH_ORDER: Record<Match, number> = { this: 0, none: 1, other: 2 };

/**
 * The branch's reorder suggestions (Reports → Inventory → Reorder
 * suggestions), offered inside the PO form. Items last bought from this
 * order's supplier come first and start ticked; items never ordered or
 * bought elsewhere are listed after them, unticked. Anything already on a
 * draft order or on this order starts unticked too.
 */
export function ReorderSuggestionsDialog({
  open,
  storeId,
  storeName,
  supplierId,
  supplierName,
  existingProductIds,
  currencySymbol,
  onClose,
  onAdd,
}: {
  open: boolean;
  storeId: string;
  storeName: string;
  supplierId: string;
  supplierName: string;
  existingProductIds: number[];
  currencySymbol: string;
  onClose: () => void;
  onAdd: (lines: PoLineDraft[]) => void;
}) {
  const [days, setDays] = useState('14');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onlyThisSupplier, setOnlyThisSupplier] = useState(false);

  useEffect(() => {
    if (!open || !storeId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const onOrder = new Set(existingProductIds);
    (async () => {
      const velocity = (await api.get<StockVelocityRow[]>(`/reports/stock-velocity?mode=reorder&days=${days}&store_id=${storeId}`)).filter(
        (x) => String(x.store_id) === storeId && num(x.suggested_qty) > 0
      );
      const hints =
        velocity.length > 0
          ? await api.get<Hint[]>(`/purchases/reorder-hints?store_id=${storeId}&product_ids=${velocity.slice(0, 500).map((x) => x.product_id).join(',')}`)
          : [];
      const byId = new Map(hints.map((h) => [h.product_id, h]));
      const built = velocity.slice(0, 500).map<Row>((x) => {
        const h = byId.get(x.product_id);
        const last = h?.last_supplier ?? null;
        const match: Match = !last ? 'none' : String(last.id) === supplierId ? 'this' : 'other';
        const inDraft = num(x.in_draft);
        const onThisOrder = onOrder.has(x.product_id);
        const suggested = Math.ceil(num(x.suggested_qty));
        return {
          product_id: x.product_id,
          name: x.product_name,
          sku: x.sku ?? '',
          on_hand: num(x.quantity),
          days_cover: x.days_cover ?? null,
          in_draft: inDraft,
          suggested,
          unit_cost: h?.unit_cost ?? num(x.cost_price),
          tax_rate_id: h?.tax_rate_id ?? null,
          last_supplier: last,
          match,
          onThisOrder,
          selected: match === 'this' && inDraft <= 0 && !onThisOrder,
          qty: String(suggested),
        };
      });
      // Stable sort keeps the report's order (empty shelves, then soonest to run out) within each group.
      built.sort((a, b) => MATCH_ORDER[a.match] - MATCH_ORDER[b.match]);
      return built;
    })()
      .then((r) => {
        if (cancelled) return;
        setRows(r);
        if (!r.some((x) => x.match === 'this')) setOnlyThisSupplier(false);
      })
      .catch((err) => !cancelled && setError(err instanceof ApiError ? err.message : 'Could not load the reorder suggestions.'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, storeId, supplierId, days]);

  const visible = useMemo(() => rows.map((r, i) => ({ r, i })).filter(({ r }) => !onlyThisSupplier || r.match === 'this'), [rows, onlyThisSupplier]);
  const addable = visible.filter(({ r }) => !r.onThisOrder);
  const chosen = rows.filter((r) => r.selected && !r.onThisOrder && (!onlyThisSupplier || r.match === 'this'));
  const invalid = chosen.some((r) => !(num(r.qty) > 0));
  const allSelected = addable.length > 0 && addable.every(({ r }) => r.selected);
  const total = chosen.reduce((s, r) => s + num(r.qty) * r.unit_cost, 0);
  const thisCount = rows.filter((r) => r.match === 'this').length;

  function update(i: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  function add() {
    onAdd(
      chosen.map((r) => ({
        product_id: r.product_id,
        name: r.name,
        sku: r.sku,
        quantity: formatQty(num(r.qty)),
        unit_cost: r.unit_cost > 0 ? formatQty(r.unit_cost) : '',
        tax_rate_id: r.tax_rate_id,
      }))
    );
  }

  const supplierLabel = (r: Row) => {
    if (r.match === 'this') return <Chip size="small" color="primary" variant="outlined" label="This supplier" />;
    if (r.match === 'none')
      return (
        <Typography variant="caption" color="text.secondary">
          Never ordered
        </Typography>
      );
    return <Typography variant="caption">{r.last_supplier?.name}</Typography>;
  };

  return (
    <Modal open={open} title={`Reorder suggestions · ${storeName}`} onClose={onClose} maxWidth="lg">
      <Stack spacing={2}>
        <Typography variant="body2" color="text.secondary">
          Items that will run out at this branch soon, or are at their minimum, with enough to cover the next 30 days. Items last bought from{' '}
          <b>{supplierName}</b> come first and are ticked. Tick any others you also want from this supplier.
        </Typography>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
          <TextField select size="small" label="Runs out within" value={days} onChange={(e) => setDays(e.target.value)} sx={{ minWidth: 170 }}>
            {['7', '14', '30', '60'].map((d) => (
              <MenuItem key={d} value={d}>
                {d} days
              </MenuItem>
            ))}
          </TextField>
          <FormControlLabel
            control={<Switch checked={onlyThisSupplier} onChange={(e) => setOnlyThisSupplier(e.target.checked)} disabled={thisCount === 0} />}
            label={`Only items last bought from ${supplierName} (${thisCount})`}
          />
        </Stack>

        {loading ? (
          <Stack sx={{ alignItems: 'center', py: 4 }}>
            <CircularProgress size={26} />
          </Stack>
        ) : error ? (
          <Alert severity="error">{error}</Alert>
        ) : rows.length === 0 ? (
          <Alert severity="success" variant="outlined">
            Nothing needs reordering at {storeName} right now.
          </Alert>
        ) : (
          <Box sx={{ maxHeight: '52vh', overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: '10px' }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={!allSelected && chosen.length > 0}
                      disabled={addable.length === 0}
                      onChange={(e) => {
                        const ids = new Set(addable.map(({ r }) => r.product_id));
                        setRows((prev) => prev.map((r) => (ids.has(r.product_id) ? { ...r, selected: e.target.checked } : r)));
                      }}
                      slotProps={{ input: { 'aria-label': 'Tick all' } }}
                    />
                  </TableCell>
                  <TableCell>Product</TableCell>
                  <TableCell align="right">On hand</TableCell>
                  <TableCell align="right">Days left</TableCell>
                  <TableCell align="right" sx={{ width: 120 }}>
                    Order
                  </TableCell>
                  <TableCell align="right">Unit cost</TableCell>
                  <TableCell>Last bought from</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {visible.map(({ r, i }) => {
                  const note = r.onThisOrder ? 'Already on this order' : r.in_draft > 0 ? `${formatQty(r.in_draft)} already on a draft order` : '';
                  return (
                    <TableRow key={r.product_id} sx={{ opacity: r.selected && !r.onThisOrder ? 1 : 0.55 }}>
                      <TableCell padding="checkbox">
                        <Checkbox
                          checked={r.selected && !r.onThisOrder}
                          disabled={r.onThisOrder}
                          onChange={(e) => update(i, { selected: e.target.checked })}
                          slotProps={{ input: { 'aria-label': `Add ${r.name}` } }}
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {r.name}
                        </Typography>
                        <Typography variant="caption" color={note ? 'warning.main' : 'text.secondary'}>
                          {[r.sku, note].filter(Boolean).join(' · ')}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: r.on_hand <= 0 ? 'error.main' : undefined }}>
                        {formatQty(r.on_hand)}
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.secondary' }}>
                        {r.days_cover === null ? '—' : formatQty(r.days_cover)}
                      </TableCell>
                      <TableCell align="right">
                        <TextField
                          size="small"
                          value={r.qty}
                          disabled={!r.selected || r.onThisOrder}
                          error={r.selected && !r.onThisOrder && !(num(r.qty) > 0)}
                          onChange={(e) => update(i, { qty: e.target.value.replace(/[^0-9.]/g, '') })}
                          slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' }, 'aria-label': `Quantity of ${r.name}` } }}
                        />
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: r.unit_cost > 0 ? undefined : 'text.secondary' }}>
                        {r.unit_cost > 0 ? `${currencySymbol}${formatMoney(r.unit_cost)}` : 'Not set'}
                      </TableCell>
                      <TableCell>{supplierLabel(r)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        )}

        {chosen.length > 0 && (
          <Typography variant="body2">
            <b>
              {chosen.length} item{chosen.length === 1 ? '' : 's'}
            </b>{' '}
            · about {currencySymbol}
            {formatMoney(total)} at cost
          </Typography>
        )}

        <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="contained" onClick={add} disabled={loading || chosen.length === 0 || invalid}>
            {chosen.length > 0 ? `Add ${chosen.length} item${chosen.length === 1 ? '' : 's'} to the order` : 'Add to the order'}
          </Button>
        </Stack>
      </Stack>
    </Modal>
  );
}
