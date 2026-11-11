import Box from '@mui/material/Box';
import type { PhysicalInventoryBinStatus, PhysicalInventoryStatus, PhysicalInventoryVarianceRow } from '../../api/types';

/** A quantity at its unit's precision, without trailing zeros: 12, 1.5, 0.125. */
export function qtyLabel(value: number | null | undefined, decimals = 4): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value.toFixed(Math.max(0, Math.min(decimals, 4)))).toLocaleString(undefined, { maximumFractionDigits: 4 });
}

export const COUNT_STATUS_META: Record<PhysicalInventoryStatus, { label: string; color: string }> = {
  in_progress: { label: 'Counting', color: 'var(--mui-palette-info-main)' },
  completed: { label: 'Completed', color: 'var(--mui-palette-success-main)' },
  cancelled: { label: 'Cancelled', color: 'var(--mui-palette-text-secondary)' },
};

export const BIN_STATUS_META: Record<PhysicalInventoryBinStatus, { label: string; color: string }> = {
  not_started: { label: 'Not started', color: 'var(--mui-palette-text-secondary)' },
  open: { label: 'Counting', color: 'var(--mui-palette-info-main)' },
  closed: { label: 'Closed', color: 'var(--mui-palette-success-main)' },
  excluded: { label: 'Excluded', color: 'var(--mui-palette-warning-main)' },
};

export const VARIANCE_STATUS_META: Record<PhysicalInventoryVarianceRow['status'], { label: string; color: string }> = {
  match: { label: 'Match', color: 'var(--mui-palette-success-main)' },
  over: { label: 'Over', color: 'var(--mui-palette-info-main)' },
  short: { label: 'Short', color: 'var(--mui-palette-error-main)' },
  not_found: { label: 'Not found', color: 'var(--mui-palette-warning-main)' },
};

/** The soft dot-and-label badge the other lists use. */
export function StatusBadge({ label, color }: { label: string; color: string }) {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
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
