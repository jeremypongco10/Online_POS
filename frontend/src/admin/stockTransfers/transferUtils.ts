import type { StockTransferStatus } from '../../api/types';

export const TRANSFER_STATUS_META: Record<StockTransferStatus, { label: string; color: string }> = {
  draft: { label: 'Draft', color: 'var(--mui-palette-text-secondary)' },
  in_transit: { label: 'In transit', color: 'var(--mui-palette-info-main)' },
  received: { label: 'Received', color: 'var(--mui-palette-success-main)' },
  cancelled: { label: 'Cancelled', color: 'var(--mui-palette-error-main)' },
};

/** A quantity without trailing zeros: 12, 1.5, 0.125. */
export function qty(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value.toFixed(4)).toLocaleString(undefined, { maximumFractionDigits: 4 });
}
