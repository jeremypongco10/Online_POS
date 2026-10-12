import { memo } from 'react';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import type { ProductWithStorePrice } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { formatMoney, POS_ACCENT } from './format';
import { ProductImage } from './ProductImage';
import { useLongPress } from './useLongPress';

interface Props {
  product: ProductWithStorePrice;
  /**
   * Takes the product rather than being pre-bound to it (`() => void`) so
   * every card in a grid can share the exact same function reference from
   * the parent — see the memo() note below for why that's the point.
   */
  onAdd: (product: ProductWithStorePrice) => void;
  /** Holding the card down opens the quantity dialog instead of adding one unit — see useLongPress. */
  onLongPress?: (product: ProductWithStorePrice) => void;
}

/** "20" for a whole count, "1.25" for a weighed one — trims the DB's 4-decimal storage for the badge's tooltip. */
function trimStock(quantity: number): string {
  return String(Math.round(quantity * 10000) / 10000);
}

/** A small rounded status tag, coloured from the theme so it reads in light and dark mode. */
function Tag({ tone, children, title }: { tone: 'success' | 'error' | 'warning'; children: string; title?: string }) {
  const css = `var(--mui-palette-${tone}-main)`;
  return (
    <Box
      component="span"
      title={title}
      sx={{
        fontSize: 11,
        fontWeight: 700,
        lineHeight: '18px',
        px: 0.85,
        borderRadius: 999,
        whiteSpace: 'nowrap',
        color: css,
        bgcolor: `color-mix(in srgb, ${css} 13%, transparent)`,
      }}
    >
      {children}
    </Box>
  );
}

/**
 * One product tile on the POS grid: picture (or the default image), name,
 * price, stock, and an add affordance. The whole card is the tap target.
 *
 * Memoized: a real grid runs 25-100+ of these under the same PosScreen as
 * the cart, and without memo adding one item re-rendered every tile —
 * measured at 150-260ms on a normal catalog. Only pays off while `product`
 * and `onAdd` stay referentially stable (see addProduct in PosScreen).
 */
export const ProductCard = memo(function ProductCard({ product, onAdd, onLongPress }: Props) {
  const { hasPermission } = useAuth();
  const unpriced = product.selling_price === null;

  // wasLongPress kept separate from the spread below — it isn't a DOM
  // event handler, and spreading it onto CardActionArea would land it as
  // an unrecognized attribute on the underlying <button>.
  const { wasLongPress, ...longPressHandlers } = useLongPress(() => onLongPress?.(product), !unpriced && Boolean(onLongPress));

  // Same gate the Back Office stock screens use: no inventory.view, no counts.
  const canViewStock = hasPermission('inventory.view');
  const stock = product.stock_quantity !== null ? parseFloat(product.stock_quantity) : null;
  const outOfStock = stock !== null && stock <= 0;

  return (
    <Card
      variant="outlined"
      sx={{
        borderRadius: '14px',
        height: '100%',
        overflow: 'hidden',
        bgcolor: 'background.paper',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
        transition: 'box-shadow 0.15s ease, border-color 0.15s ease, transform 0.15s ease',
        position: 'relative',
        // The selection ring is its own layer drawn ABOVE the content, so
        // it's an even 2px all round — an inset shadow sat underneath the
        // picture and came out thin at the top.
        '&::after': {
          content: '""',
          position: 'absolute',
          inset: 0,
          borderRadius: 'inherit',
          border: '2px solid transparent',
          pointerEvents: 'none',
          zIndex: 1,
          transition: 'border-color 0.15s ease',
        },
        ...(unpriced
          ? { cursor: 'not-allowed' }
          : {
              // No lift on hover: the grid scrolls inside a clipping
              // container, and a raised card had its top shaved off.
              '&:hover': { borderColor: POS_ACCENT, boxShadow: '0 8px 20px rgba(37, 99, 235, 0.12)' },
              '&:hover::after': { borderColor: POS_ACCENT },
              // The keyboard (arrow-key) selection gets the same ring.
              '&:has(.Mui-focusVisible)::after': { borderColor: POS_ACCENT },
              '&:hover .pos-add': { transform: 'scale(1.08)' },
            }),
      }}
    >
      <CardActionArea
        // Marks this as an arrow-key stop — see productGridNav.ts.
        data-pos-tile=""
        disabled={unpriced}
        onClick={() => {
          // A long-press ends with a real pointerup and a trailing click —
          // without this, holding the card down would open the quantity
          // dialog AND add one unit.
          if (wasLongPress()) return;
          onAdd(product);
        }}
        {...longPressHandlers}
        sx={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          p: 1,
          gap: 1,
          // MUI's grey hover/focus overlay muddied the coloured plates; the
          // Card's own ring and shadow answer hover and focus instead.
          '&:hover .MuiCardActionArea-focusHighlight': { opacity: 0 },
          '&.Mui-focusVisible .MuiCardActionArea-focusHighlight': { opacity: 0 },
          '&.Mui-focusVisible': { outline: 'none', bgcolor: `${POS_ACCENT}0f` },
        }}
      >
        {/* Picture: fills whatever height the text below leaves (the grid's rows are a fixed height). */}
        <Box sx={{ flex: 1, minHeight: 64, position: 'relative' }}>
          <ProductImage name={product.name} imagePath={product.image_path} variant="tile" muted={unpriced} />
          {canViewStock && outOfStock && !unpriced && (
            <Box sx={{ position: 'absolute', top: 6, left: 6 }}>
              <Tag tone="error">Out of stock</Tag>
            </Box>
          )}
        </Box>

        <Box sx={{ px: 0.5, flexShrink: 0 }}>
          {/* Two lines reserved, so prices line up across a row whatever the name's length. */}
          <Typography
            title={product.name}
            sx={{
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              minHeight: 36,
              fontWeight: 600,
              fontSize: 13.5,
              lineHeight: 1.33,
              color: unpriced ? 'text.secondary' : 'text.primary',
            }}
          >
            {product.name}
          </Typography>

          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 0.75, gap: 0.75, minHeight: 32 }}>
            <Box sx={{ minWidth: 0 }}>
              {unpriced ? (
                <Tag tone="warning" title="Set a price for this branch in Back Office → Products → Prices">
                  No price
                </Tag>
              ) : (
                <>
                  <Typography sx={{ fontWeight: 800, fontSize: 16.5, lineHeight: 1.15, letterSpacing: '-0.01em', color: POS_ACCENT, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(parseFloat(product.selling_price as string))}
                  </Typography>
                  {canViewStock && stock !== null && !outOfStock && (
                    <Typography
                      component="span"
                      title={`${trimStock(stock)} on hand`}
                      sx={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'success.main', lineHeight: 1.3 }}
                    >
                      In stock
                    </Typography>
                  )}
                </>
              )}
            </Box>

            {/* The affordance for the tap the whole card already handles —
                deliberately not a nested <button> (invalid HTML inside the
                card's own button), and aria-hidden for the same reason. */}
            {!unpriced && (
              <Box
                aria-hidden
                className="pos-add"
                sx={{
                  flexShrink: 0,
                  width: 32,
                  height: 32,
                  borderRadius: '10px',
                  display: 'grid',
                  placeItems: 'center',
                  bgcolor: POS_ACCENT,
                  color: '#fff',
                  boxShadow: '0 3px 8px rgba(37, 99, 235, 0.3)',
                  transition: 'transform 0.15s ease',
                  '& svg': { fontSize: 20 },
                }}
              >
                <AddRoundedIcon />
              </Box>
            )}
          </Stack>
        </Box>
      </CardActionArea>
    </Card>
  );
});
