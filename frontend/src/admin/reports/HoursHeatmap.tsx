import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { HourlySalesRow } from '../../api/types';
import { hourLabel, num, WEEKDAYS } from './reportUtils';

/**
 * Sales by weekday and hour: the darker the cell, the more was sold.
 * Only the hours the store actually traded in are drawn, so a 7am–10pm
 * shop isn't squeezed into a 24-column grid.
 */
export function HoursHeatmap({ rows, money }: { rows: HourlySalesRow[]; money: (v: unknown) => string }) {
  const cell = new Map<string, HourlySalesRow>();
  rows.forEach((r) => cell.set(`${num(r.weekday)}-${num(r.hour)}`, r));
  const hours = rows.map((r) => num(r.hour));
  const first = hours.length ? Math.min(...hours) : 8;
  const last = hours.length ? Math.max(...hours) : 20;
  const span = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const max = Math.max(1, ...rows.map((r) => num(r.total)));

  return (
    <Box sx={{ mb: 2.5, p: 1.75, border: '1px solid', borderColor: 'divider', borderRadius: '14px', bgcolor: 'background.paper' }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.25, gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
          When you sell
        </Typography>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary">
            Quiet
          </Typography>
          {[0.08, 0.3, 0.55, 0.8, 1].map((a) => (
            <Box key={a} sx={{ width: 14, height: 10, borderRadius: '3px', bgcolor: `color-mix(in srgb, var(--mui-palette-primary-main) ${Math.round(a * 100)}%, transparent)` }} />
          ))}
          <Typography variant="caption" color="text.secondary">
            Busy
          </Typography>
        </Stack>
      </Stack>
      <Box sx={{ overflowX: 'auto' }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: `40px repeat(${span.length}, minmax(30px, 1fr))`, gap: '3px', minWidth: 40 + span.length * 33 }}>
          <Box />
          {span.map((h) => (
            <Typography key={h} variant="caption" color="text.secondary" sx={{ textAlign: 'center', fontSize: 10.5, whiteSpace: 'nowrap' }}>
              {hourLabel(h)}
            </Typography>
          ))}
          {WEEKDAYS.map((d) => (
            <Box key={d.dow} sx={{ display: 'contents' }}>
              <Typography variant="caption" sx={{ fontWeight: 700, alignSelf: 'center' }}>
                {d.label}
              </Typography>
              {span.map((h) => {
                const r = cell.get(`${d.dow}-${h}`);
                const share = r ? num(r.total) / max : 0;
                return (
                  <Tooltip key={h} title={r ? `${d.label} ${hourLabel(h)}: ${num(r.sale_count)} sale${num(r.sale_count) === 1 ? '' : 's'} · ${money(r.total)}` : `${d.label} ${hourLabel(h)}: no sales`}>
                    <Box
                      sx={{
                        height: 26,
                        borderRadius: '5px',
                        bgcolor: r ? `color-mix(in srgb, var(--mui-palette-primary-main) ${Math.round(8 + share * 92)}%, transparent)` : 'action.hover',
                      }}
                    />
                  </Tooltip>
                );
              })}
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}
