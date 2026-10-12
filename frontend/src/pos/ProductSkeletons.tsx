import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';

/**
 * Loading placeholders for the product grid and list.
 *
 * These exist because the results panel now pages in as the cashier
 * scrolls (see ProductSearch's loadMore): a bare spinner in the middle of
 * an otherwise blank panel gives no sense of what's arriving or how much,
 * and on the *first* load it left the panel completely empty for a beat,
 * which reads as a broken screen. A placeholder shaped like the real tile
 * or row keeps the layout stable — nothing shifts when the real data
 * lands, because the space was already the right size and shape.
 *
 * Deliberately not focusable and without `data-pos-tile`, so arrow-key
 * browsing steps straight over them to real products (see productGridNav).
 *
 * animation="wave" rather than the default pulse: a directional shimmer
 * reads as "content on its way" instead of a block quietly blinking.
 */
export function ProductCardSkeleton() {
  return (
    <Card
      variant="outlined"
      // Same shape as ProductCard — picture on top, name, then price and the
      // add button — so the swap to real content doesn't re-layout.
      sx={{ borderRadius: '14px', boxShadow: 'none', height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: 1, p: 1, bgcolor: 'background.paper' }}
    >
      <Skeleton animation="wave" variant="rounded" sx={{ flex: 1, minHeight: 64, height: 'auto', borderRadius: '12px' }} />
      <Box sx={{ px: 0.5, flexShrink: 0 }}>
        <Skeleton animation="wave" variant="text" width="92%" sx={{ fontSize: 13.5 }} />
        <Skeleton animation="wave" variant="text" width="60%" sx={{ fontSize: 13.5 }} />
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 0.75, minHeight: 32 }}>
          <Skeleton animation="wave" variant="text" width={56} sx={{ fontSize: 16.5 }} />
          <Skeleton animation="wave" variant="rounded" width={32} height={32} sx={{ borderRadius: '10px' }} />
        </Stack>
      </Box>
    </Card>
  );
}

/** The list/table counterpart — mirrors one ProductListView row, thumbnail included. */
export function ProductRowSkeleton() {
  return (
    <Stack
      direction="row"
      sx={{
        alignItems: 'center',
        gap: 1.5,
        px: 1.5,
        py: 1,
        borderBottom: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Skeleton animation="wave" variant="rounded" width={38} height={38} sx={{ borderRadius: 1.5, flexShrink: 0 }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Skeleton animation="wave" variant="text" width="45%" sx={{ fontSize: 14 }} />
        <Skeleton animation="wave" variant="text" width="22%" sx={{ fontSize: 11 }} />
      </Box>
      <Skeleton animation="wave" variant="text" width={56} sx={{ fontSize: 12, display: { xs: 'none', sm: 'block' } }} />
      <Skeleton animation="wave" variant="rounded" width={64} height={13} />
    </Stack>
  );
}
