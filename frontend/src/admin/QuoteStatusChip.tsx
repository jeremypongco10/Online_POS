import Box from '@mui/material/Box';
import type { QuotationStatus } from '../api/types';
import { QUOTE_STATUS_META } from './quotationUtils';

/** Same soft dot-and-label badge as PoStatusChip, with an "Expired" variant for an open quote past its date. */
export function QuoteStatusChip({ status, expired = false, size = 'small' }: { status: QuotationStatus; expired?: boolean; size?: 'small' | 'medium' }) {
  const color = expired ? 'var(--mui-palette-error-main)' : QUOTE_STATUS_META[status].color;
  const large = size === 'medium';
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        minWidth: large ? 104 : 92,
        px: large ? 1.5 : 1.25,
        py: large ? 0.5 : 0.375,
        borderRadius: 999,
        fontSize: large ? 13.5 : 12.5,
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
      {expired ? 'Expired' : QUOTE_STATUS_META[status].label}
    </Box>
  );
}
