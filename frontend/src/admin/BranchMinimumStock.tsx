import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { ProductMinimumStock, Store } from '../api/types';
import { storeLabel } from '../storeLabel';
import Box from '@mui/material/Box';
import Grid from '@mui/material/Grid';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

export interface BranchLevel {
  store_id: number;
  label: string;
  value: string;
  /** The branch's own saved level, or null while it still uses the product's minimum stock. */
  saved: string | null;
}

const num = (v: string | null | undefined) => Number(v ?? 0) || 0;

/**
 * Minimum stock is kept per branch (each branch's stock row has its own
 * reorder level — what Low stock, Reorder suggestions and the stock
 * badges read). The product's own minimum_stock is only the level a
 * branch starts with. This holds one input per branch for the product
 * forms: `setAll` is the "all branches" field, and `save` sends only the
 * branches whose level actually changes.
 *
 * productId null = a new product: the branches are loaded from /stores and
 * all start at the form's minimum stock.
 */
export function useBranchMinimumStock(productId: number | null, active: boolean, initial: string) {
  const [rows, setRows] = useState<BranchLevel[]>([]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const load =
      productId === null
        ? api.get<Store[]>('/stores?per_page=100').then((stores) =>
            stores
              .filter((s) => Number(s.is_active) !== 0)
              .map((s) => ({ store_id: Number(s.id), label: storeLabel(s), value: initial, saved: null }))
          )
        : api.get<ProductMinimumStock[]>(`/products/${productId}/minimum-stock`).then((levels) =>
            levels.map((l) => ({ store_id: l.store_id, label: storeLabel({ name: l.store_name, code: l.store_code }), value: fmt(l.minimum_stock), saved: l.has_level ? l.minimum_stock : null }))
          );
    load.then((r) => !cancelled && setRows(r)).catch(() => !cancelled && setRows([]));
    return () => {
      cancelled = true;
    };
    // `initial` only seeds a new product's rows when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, active]);

  return {
    rows,
    setValue: (storeId: number, value: string) => setRows((rs) => rs.map((r) => (r.store_id === storeId ? { ...r, value } : r))),
    setAll: (value: string) => setRows((rs) => rs.map((r) => ({ ...r, value }))),
    /** Resets a new-product form's branches for the next product. */
    reset: (value: string) => setRows((rs) => rs.map((r) => ({ ...r, value, saved: null }))),
    /**
     * Saves the branches whose level changes. A branch without its own level
     * yet is written whenever it has a minimum above 0: that gives it a stock
     * row, which is what puts it in Low stock and Reorder suggestions. At 0
     * it is left without one (the branch may not carry the product).
     */
    save: async (id: number) => {
      const levels = rows
        .filter((r) => r.value.trim() !== '' && (r.saved === null ? num(r.value) > 0 : num(r.value) !== num(r.saved)))
        .map((r) => ({ store_id: r.store_id, minimum_stock: r.value }));
      if (levels.length > 0) await api.put(`/products/${id}/minimum-stock`, { levels });
    },
  };
}

function fmt(v: string): string {
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : v;
}

/** One minimum-stock input per branch, under the form's "all branches" field. Renders nothing with fewer than two branches. */
export function BranchMinimumStockFields({ rows, onChange }: { rows: BranchLevel[]; onChange: (storeId: number, value: string) => void }) {
  if (rows.length < 2) return null;
  return (
    <Box sx={{ p: 1.75, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}>
      <Typography variant="body2" sx={{ fontWeight: 700 }}>
        Minimum stock per branch
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
        Low stock and reorder suggestions use each branch's own level. Typing in "Minimum Stock" above sets every branch.
      </Typography>
      <Grid container spacing={1.5}>
        {rows.map((r) => (
          <Grid key={r.store_id} size={{ xs: 12, sm: 6, md: 4 }}>
            <TextField
              label={r.label}
              type="number"
              size="small"
              fullWidth
              value={r.value}
              onChange={(e) => onChange(r.store_id, e.target.value)}
              slotProps={{ htmlInput: { step: '0.0001', min: 0 } }}
            />
          </Grid>
        ))}
      </Grid>
    </Box>
  );
}
