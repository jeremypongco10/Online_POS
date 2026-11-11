import { useEffect, useMemo, useState } from 'react';
import Alert from '@mui/material/Alert';
import Typography from '@mui/material/Typography';
import { api } from '../api/client';
import { formatQty } from './purchaseOrderUtils';

/** GET /purchases/open-lines — an item already on another open order for the same branch. */
export interface OpenPoLine {
  product_id: number;
  purchase_order_id: number;
  po_number: string;
  status: 'draft' | 'approved';
  order_date: string | null;
  expected_date: string | null;
  quantity: number;
  outstanding: number;
  supplier_name: string | null;
  created_by_name: string | null;
}

/**
 * The other open orders (draft or approved) for `storeId` that already
 * carry any of `productIds` — so the PO form and the approval step can
 * warn before an item is ordered twice. `excludeId` is the order being
 * edited or approved. Grouped by product.
 */
export function useOpenPoLines(storeId: string | number | null | undefined, productIds: number[], excludeId?: number | null): Map<number, OpenPoLine[]> {
  const [lines, setLines] = useState<OpenPoLine[]>([]);
  // A stable key, so retyping a quantity doesn't refetch.
  const key = [...new Set(productIds)].sort((a, b) => a - b).join(',');

  useEffect(() => {
    if (!storeId || !key) {
      setLines([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      const p = new URLSearchParams({ store_id: String(storeId), product_ids: key });
      if (excludeId) p.set('exclude_id', String(excludeId));
      api
        .get<OpenPoLine[]>(`/purchases/open-lines?${p.toString()}`)
        .then((rows) => live && setLines(rows))
        .catch(() => live && setLines([]));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [storeId, key, excludeId]);

  return useMemo(() => {
    const map = new Map<number, OpenPoLine[]>();
    lines.forEach((l) => map.set(l.product_id, [...(map.get(l.product_id) ?? []), l]));
    return map;
  }, [lines]);
}

/** "PO-000012 (approved, 18 to arrive)" / "PO-000013 (draft, 10)". */
export const openLineText = (l: OpenPoLine) =>
  `${l.po_number} (${l.status === 'approved' ? `approved, ${formatQty(l.outstanding)} to arrive` : `draft, ${formatQty(l.quantity)}`})`;

/** One line's warning, under the product name. */
export function OpenOrderNote({ lines }: { lines: OpenPoLine[] | undefined }) {
  if (!lines?.length) return null;
  return (
    <Typography variant="caption" sx={{ display: 'block', color: 'warning.main', fontWeight: 600 }}>
      Already on {lines.map(openLineText).join(', ')}
    </Typography>
  );
}

/** The summary above the save/approve buttons. Not blocking: a second order is sometimes intended. */
export function OpenOrdersAlert({ overlaps, action }: { overlaps: Map<number, OpenPoLine[]>; action: 'saving' | 'approving' }) {
  if (overlaps.size === 0) return null;
  const orders = new Set([...overlaps.values()].flat().map((l) => l.po_number));
  return (
    <Alert severity="warning" variant="outlined">
      {overlaps.size} item{overlaps.size === 1 ? ' is' : 's are'} already on {orders.size === 1 ? [...orders][0] : `${orders.size} other open orders`} for this branch
      (marked below). Check {orders.size === 1 ? 'that order' : 'those orders'} before {action} so nothing is ordered twice.
    </Alert>
  );
}
