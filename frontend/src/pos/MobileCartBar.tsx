import { useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import { formatMoney, POS_ACCENT } from './format';
import { receiptQty } from './format';

/**
 * Phones only: the POS shows products OR the cart full-screen, not both
 * squeezed into one screen. This is the bar pinned under the products —
 * how many items, what it comes to, tap to open the cart. It pulses each
 * time something is added (`pulseKey` = the last-added line), the only
 * sign of a scan while the cart itself is off screen.
 */
export function MobileCartBar({ units, total, symbol, pulseKey, onOpen }: { units: number; total: number; symbol: string; pulseKey: string | null; onOpen: () => void }) {
  const [pulse, setPulse] = useState(false);
  useEffect(() => {
    if (!pulseKey) return;
    setPulse(true);
    const t = setTimeout(() => setPulse(false), 350);
    return () => clearTimeout(t);
  }, [pulseKey]);

  const empty = units === 0;
  return (
    <Box sx={{ px: 1, pt: 0.75, pb: 'calc(8px + env(safe-area-inset-bottom, 0px))', flexShrink: 0 }}>
      <ButtonBase
        onClick={onOpen}
        sx={{
          width: '100%',
          height: 58,
          px: 2,
          borderRadius: '16px',
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          color: empty ? 'text.secondary' : '#fff',
          bgcolor: empty ? 'action.hover' : POS_ACCENT,
          boxShadow: empty ? 'none' : `0 6px 18px color-mix(in srgb, ${POS_ACCENT} 35%, transparent)`,
          transform: pulse ? 'scale(1.03)' : 'scale(1)',
          transition: 'transform .18s ease, background-color .2s',
        }}
        aria-label={empty ? 'Cart is empty' : `Open cart, ${units} items`}
      >
        <Box sx={{ position: 'relative', display: 'flex' }}>
          <ShoppingCartOutlinedIcon />
          {!empty && (
            <Box
              component="span"
              sx={{
                position: 'absolute',
                top: -8,
                right: -10,
                minWidth: 20,
                height: 20,
                px: 0.5,
                borderRadius: 999,
                bgcolor: '#fff',
                color: POS_ACCENT,
                fontSize: 11.5,
                fontWeight: 800,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              {receiptQty(units)}
            </Box>
          )}
        </Box>
        <Typography sx={{ flex: 1, textAlign: 'left', fontWeight: 700, fontSize: 15 }}>{empty ? 'Cart is empty' : 'View cart'}</Typography>
        {!empty && (
          <Typography sx={{ fontWeight: 800, fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>
            {symbol}
            {formatMoney(total)}
          </Typography>
        )}
        <ChevronRightRoundedIcon />
      </ButtonBase>
    </Box>
  );
}

/** Phones only: the strip above the cart view, back to the products. */
export function MobileCartHeader({ units, onBack }: { units: number; onBack: () => void }) {
  return (
    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', px: 0.5, pb: 0.75, flexShrink: 0 }}>
      <Button onClick={onBack} startIcon={<ArrowBackRoundedIcon />} sx={{ fontWeight: 700, textTransform: 'none', fontSize: 15 }}>
        Products
      </Button>
      <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600, pr: 1 }}>
        {units === 0 ? 'No items yet' : `${receiptQty(units)} item${units === 1 ? '' : 's'}`}
      </Typography>
    </Stack>
  );
}
