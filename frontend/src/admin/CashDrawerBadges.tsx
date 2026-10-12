import Box from '@mui/material/Box';

/** Dot + label: Open, or how the count came out — Balanced, Short or Over. Matches the other list pages' badges. */
export function DrawerOutcomeBadge({ status, difference }: { status: 'open' | 'closed'; difference: string | number | null }) {
  const diff = difference === null ? 0 : Number(difference);
  const [label, css] =
    status === 'open'
      ? ['Open', 'var(--mui-palette-success-main)']
      : diff < 0
        ? ['Short', 'var(--mui-palette-error-main)']
        : diff > 0
          ? ['Over', 'var(--mui-palette-warning-main)']
          : ['Balanced', 'var(--mui-palette-text-secondary)'];
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1,
        py: 0.25,
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 700,
        whiteSpace: 'nowrap',
        color: css,
        bgcolor: `color-mix(in srgb, ${css} 12%, transparent)`,
      }}
    >
      <Box component="span" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: css }} />
      {label}
    </Box>
  );
}
