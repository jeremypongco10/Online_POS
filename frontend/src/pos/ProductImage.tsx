import { useState } from 'react';
import Box from '@mui/material/Box';
import LocalMallOutlinedIcon from '@mui/icons-material/LocalMallOutlined';
import { assetUrl } from '../api/client';
import { colorForName } from './productColor';

/**
 * A product's photo, or the default image when it has none — or when the
 * photo fails to load, so a broken link never shows as a broken picture.
 *
 * The default is a soft plate with a shopping-bag mark, tinted faintly
 * with the product's own hue (colorForName) so neighbouring tiles still
 * look different at a glance. Built from theme colours, so it sits right
 * in light and dark mode alike.
 *
 * `variant`: 'tile' fills a grid card's picture area; 'thumb' is the
 * small square in the list view.
 */
export function ProductImage({ name, imagePath, variant, muted = false }: { name: string; imagePath: string | null | undefined; variant: 'tile' | 'thumb'; muted?: boolean }) {
  const [failed, setFailed] = useState(false);
  const tile = variant === 'tile';
  const hue = colorForName(name);
  const box = tile
    ? { width: '100%', height: '100%', borderRadius: '12px' }
    : { width: 40, height: 40, flexShrink: 0, borderRadius: '10px' };

  if (imagePath && !failed) {
    return (
      <Box
        sx={{
          ...box,
          // Photos are nearly always shot on white, so they sit on white in both themes.
          bgcolor: '#fff',
          border: '1px solid',
          borderColor: 'divider',
          overflow: 'hidden',
          p: tile ? 1 : 0.25,
          filter: muted ? 'grayscale(0.85)' : undefined,
          opacity: muted ? 0.7 : 1,
        }}
      >
        <Box
          component="img"
          src={assetUrl(imagePath)}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          sx={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
        />
      </Box>
    );
  }

  return (
    <Box
      aria-hidden
      sx={{
        ...box,
        display: 'grid',
        placeItems: 'center',
        background: muted
          ? 'var(--mui-palette-action-hover)'
          : `linear-gradient(145deg, color-mix(in srgb, ${hue} 14%, var(--mui-palette-background-paper)), color-mix(in srgb, ${hue} 5%, var(--mui-palette-background-paper)))`,
        border: '1px solid',
        borderColor: muted ? 'divider' : `color-mix(in srgb, ${hue} 18%, transparent)`,
        color: muted ? 'text.disabled' : `color-mix(in srgb, ${hue} 70%, var(--mui-palette-text-secondary))`,
        '& svg': { fontSize: tile ? 40 : 20, opacity: 0.85 },
      }}
    >
      <LocalMallOutlinedIcon />
    </Box>
  );
}
