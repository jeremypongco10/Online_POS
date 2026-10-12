import { memo, useEffect, useState, type RefObject } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Stack from '@mui/material/Stack';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import type { CartLine } from './posTypes';
import { calculateLine, lineTaxIndicator } from './posTypes';
import { discountTypeLabel } from './discountTypes';
import { formatMoney, formatQuantity, POS_ACCENT, TAX_INDICATOR_LABELS } from './format';

interface Props {
  lines: CartLine[];
  /** The most recently added/updated line, from any add path (tile click or scan) — scrolls it into view and briefly highlights it, so a cashier can always see what just landed in the cart. */
  lastAddedKey: string | null;
  onQuantityChange: (key: string, quantity: number) => void;
  /** Opens the supervisor-approval dialog. The line is only dropped once that returns approved — this never removes anything by itself. */
  onRequestVoid: (line: CartLine) => void;
  /**
   * The line F10 has stepped the selection onto, if any (see PosScreen).
   * Deliberately a selected *key* rather than DOM focus: the search box
   * must keep focus at all times so a barcode scanner always has
   * somewhere to type, which rules out moving focus onto a row.
   */
  selectedKey: string | null;
  /**
   * Tapping a row selects it (the same selection F10 steps through), so
   * keyboard shortcuts act on that line. Tapping the selected row again
   * clears the selection. The quantity and void controls are always shown.
   */
  onSelectLine: (key: string) => void;
  /** ReceiptPanel's own scrollable cart list — see scrollRowIntoView below for why this is threaded through instead of calling row.scrollIntoView() directly. */
  scrollContainerRef: RefObject<HTMLDivElement | null>;
}

/**
 * A hand-rolled replacement for `row.scrollIntoView()`, scoped to exactly
 * one container.
 *
 * The native call walks up *every* scrollable ancestor to bring the target
 * into view — and PosScreen's root is `overflow: hidden`, which still
 * counts as scrollable to the browser even though nothing ever draws a
 * scrollbar on it. The moment the root's real content is even a hair
 * taller than its calculated `calc(100dvh / var(--pos-zoom,1))` height —
 * easy to hit, since that's a zoom-dependent calculation — scrollIntoView
 * would nudge the *root* too, and the whole screen (header included)
 * visibly jumped every time an item was added. Computing the scroll
 * position by hand against one named container can never touch anything
 * else, at any zoom level.
 *
 * getBoundingClientRect on both elements, rather than `row.offsetTop`,
 * because offsetTop is relative to the nearest *positioned* ancestor,
 * which isn't reliably the scroll container here — the rect subtraction
 * below is correct regardless of what sits in between, and cancels out
 * the page's own CSS zoom identically for both elements.
 */
function scrollRowIntoView(container: HTMLElement, row: HTMLElement, align: 'center' | 'nearest', smooth: boolean) {
  const containerRect = container.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  const rowTop = rowRect.top - containerRect.top + container.scrollTop;
  const rowBottom = rowTop + rowRect.height;

  let target: number;
  if (align === 'center') {
    target = rowTop - container.clientHeight / 2 + rowRect.height / 2;
  } else if (rowTop < container.scrollTop) {
    target = rowTop;
  } else if (rowBottom > container.scrollTop + container.clientHeight) {
    target = rowBottom - container.clientHeight;
  } else {
    return; // already fully visible — 'nearest' means the minimum scroll, which here is none.
  }

  container.scrollTo({ top: target, behavior: smooth ? 'smooth' : 'auto' });
}

// Cart rows use the app's own font (Inter, from the theme) rather than a
// typewriter monospace: it reads cleaner on screen, and tabular figures keep
// a column of prices lined up just as well.
const NUM = { fontVariantNumeric: 'tabular-nums' } as const;

const CART_ROW_DOM_ID = (key: string) => `cart-row-${key}`;

export function Cart({ lines, lastAddedKey, selectedKey, onSelectLine, scrollContainerRef, onQuantityChange, onRequestVoid }: Props) {
  // Mirrors lastAddedKey but self-clears — the parent's key only changes on
  // the NEXT add, so without a local timeout the highlight would just stay
  // lit on whatever was last added instead of fading like a flash.
  const [highlightKey, setHighlightKey] = useState<string | null>(null);

  useEffect(() => {
    if (!lastAddedKey) return;
    const container = scrollContainerRef.current;
    const row = document.getElementById(CART_ROW_DOM_ID(lastAddedKey));
    // 'center' rather than 'nearest' — 'nearest' does the *minimum* scroll needed, which is
    // zero (i.e. no visible movement at all) whenever the row is already even barely in view,
    // making the whole feature look broken on a short-ish cart. 'center' always lands the row
    // in a clearly visible spot, so adding an item reliably produces a visible scroll.
    if (container && row) scrollRowIntoView(container, row, 'center', true);
    setHighlightKey(lastAddedKey);
    const id = setTimeout(() => setHighlightKey(null), 1200);
    return () => clearTimeout(id);
  }, [lastAddedKey, scrollContainerRef]);

  // Keeps the F10 selection visible as it steps past the bottom (or top)
  // of the visible list. 'nearest' rather than 'center': this fires on
  // every step, so the minimum scroll that reveals the row is what keeps
  // moving within an already-visible stretch from jerking the list.
  useEffect(() => {
    if (!selectedKey) return;
    const container = scrollContainerRef.current;
    const row = document.getElementById(CART_ROW_DOM_ID(selectedKey));
    if (container && row) scrollRowIntoView(container, row, 'nearest', false);
  }, [selectedKey, scrollContainerRef]);

  if (lines.length === 0) {
    return (
      // height:100% + centered, not flex-start with a fixed pt/pb: this
      // renders inside cartScrollRef, which is itself `height: 100%` of
      // whatever room the panel has left after the header and the totals
      // footer — on a short cart list that's most of the panel. Pinned to
      // the top, the empty state left a blank void below it that grew
      // every time this panel gained height elsewhere (the flush-docking
      // fix, then the header trim), until it was most of the visible
      // right column on a normal desktop screen. Centered, the icon and
      // its two lines sit in the middle of whatever space is actually
      // there instead of floating at the top of an empty room.
      <Box
        sx={{
          height: '100%',
          minHeight: 160,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          color: 'text.secondary',
          gap: 0.75,
        }}
      >
        <ShoppingCartOutlinedIcon sx={{ fontSize: 40, opacity: 0.35, mb: 1 }} />
        <Typography variant="body1" color="text.primary" sx={{ fontWeight: 600 }}>
          Cart is empty
        </Typography>
        <Typography variant="body2">Add a product to get started</Typography>
      </Box>
    );
  }

  return (
    <Stack>
      {lines.map((line) => (
        <CartRow
          key={line.key}
          line={line}
          highlighted={line.key === highlightKey}
          selected={line.key === selectedKey}
          onSelect={onSelectLine}
          onQuantityChange={onQuantityChange}
          onRequestVoid={onRequestVoid}
        />
      ))}
    </Stack>
  );
}

/**
 * Memoized, and the reason the three callbacks above are useCallback'd in
 * PosScreen. Without this every line in the cart re-rendered on every cart
 * change, so adding an item got steadily slower as the basket filled —
 * measured at 341ms for the first item, 587ms for the second, 668ms for
 * the third on a throttled tablet. A real grocery run is 20+ lines.
 *
 * The bail-out works because addProduct/updateQuantity/updateDiscount all
 * rebuild `lines` with .map, which hands back the *same* object for every
 * untouched line — so only the line that actually changed sees a new
 * `line` prop and re-renders.
 */
const CartRow = memo(function CartRow({
  line,
  highlighted,
  selected,
  onSelect,
  onQuantityChange,
  onRequestVoid,
}: {
  line: CartLine;
  highlighted: boolean;
  selected: boolean;
  onSelect: (key: string) => void;
  onQuantityChange: (key: string, quantity: number) => void;
  onRequestVoid: (line: CartLine) => void;
}) {
  const totals = calculateLine(line);

  // A VAT-exempt discount type (Senior Citizen/PWD) overrides the line's
  // own tax rate to 'E' — the exemption comes from the discount, not
  // from the product's tax_rate_id. See lineTaxIndicator's own docblock.
  const indicator = lineTaxIndicator(line);
  const discountLabel = discountTypeLabel(line.discountType);

  // One step of whatever precision this line's unit carries — 1 for a
  // whole-piece item, 0.001 for a weighed one — so "−" on 1.250 KG lands
  // on 1.249 rather than 0.250.
  const step = 1 / 10 ** (line.unit?.decimal_places ?? 0);
  // Deliberately floored at one step rather than allowed to reach zero:
  // decrementing to nothing would be a removal, and removals are exactly
  // what the supervisor-approved Void path exists to gate. Letting "−"
  // empty a line would be a way around that.
  const atMinimum = line.quantity - step < step / 2;

  // Quiet, small buttons: a cart is read far more than it's edited, so the
  // controls sit on every row (no extra tap to reach them) but stay in the
  // background until pointed at. 28px keeps them hittable on a tablet.
  const stepBtnSx = {
    width: 28,
    height: 28,
    p: 0,
    color: 'text.secondary',
    '&:hover': { bgcolor: 'background.paper', color: POS_ACCENT },
  } as const;

  return (
    <Box
      id={CART_ROW_DOM_ID(line.key)}
      // Marked for the selection F10 steps through, and announced as the
      // current row to assistive tech. Deliberately NOT focusable: focus
      // stays on the search box so a scanner always has somewhere to type.
      aria-current={selected ? 'true' : undefined}
      onClick={() => onSelect(line.key)}
      sx={{
        // One compact row per item: the name and its details on the left,
        // the quantity stepper, amount and void on the right. Dashed divider,
        // like the perforation between lines on a printed receipt.
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto auto',
        alignItems: 'center',
        columnGap: 1,
        py: 0.6,
        px: 1,
        borderBottom: '1px dashed',
        borderColor: 'divider',
        // The F10 selection and the brief flash on whatever was just
        // scanned: a leading accent rule (an inset shadow, so it costs no
        // layout) plus a faint wash.
        bgcolor: selected ? `${POS_ACCENT}14` : highlighted ? `${POS_ACCENT}0a` : 'transparent',
        boxShadow: `inset ${selected ? 4 : 3}px 0 0 ${selected || highlighted ? POS_ACCENT : 'transparent'}`,
        transition: 'background-color 0.4s ease, box-shadow 0.4s ease, opacity 0.4s ease',
        cursor: 'pointer',
        // A voided line stays readable, just visibly out of play — dimmed,
        // struck through, and tagged "Voided".
        opacity: line.voided ? 0.6 : 1,
        '&:hover': { bgcolor: selected ? `${POS_ACCENT}14` : highlighted ? `${POS_ACCENT}0a` : 'action.hover' },
        '&:hover .cart-stepper, & .cart-stepper:focus-within': { opacity: 1, visibility: 'visible' },
        '&:last-of-type': { borderBottom: 'none' },
      }}
    >
      {/* Name, then one small line: code · qty × price · discount. */}
      <Box sx={{ minWidth: 0 }}>
        <Typography
          sx={{
            fontWeight: 600,
            fontSize: 14,
            lineHeight: 1.3,
            letterSpacing: '-0.005em',
            color: 'text.primary',
            textDecoration: line.voided ? 'line-through' : 'none',
          }}
          noWrap
          title={line.product.name}
        >
          {line.product.name}
        </Typography>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline', minWidth: 0, mt: 0.15 }}>
          <Typography noWrap sx={{ fontSize: 12.5, lineHeight: 1.35, color: 'text.secondary', flexShrink: 0, ...NUM }}>
            <Box component="span" sx={{ color: 'text.primary', fontWeight: 600 }}>
              {formatQuantity(line.quantity, line.unit?.abbreviation ?? null, line.unit?.decimal_places ?? 0)}
            </Box>
            {' × '}
            {formatMoney(line.unitPrice)}
          </Typography>
          {line.discount > 0 && (
            <Tooltip title={`${discountLabel ?? 'Discount'}: -${formatMoney(line.discount)}`}>
              <Typography noWrap sx={{ fontSize: 12.5, lineHeight: 1.35, fontWeight: 600, color: 'success.main', flexShrink: 0, ...NUM }}>
                -{formatMoney(line.discount)}
              </Typography>
            </Tooltip>
          )}
          {/* Whichever code a scanner reads for this line: the barcode, or the SKU. Not for a custom item. */}
          {!line.isCustom && (
            <Tooltip title={line.product.barcode ? `Barcode: ${line.product.barcode}` : `SKU: ${line.product.sku}`}>
              <Typography noWrap sx={{ fontSize: 11.5, lineHeight: 1.35, color: 'text.disabled', cursor: 'help', minWidth: 0, ...NUM }}>
                · {line.product.barcode ?? line.product.sku}
              </Typography>
            </Tooltip>
          )}
        </Stack>
      </Box>

      {/* Quantity stepper — shown on the selected row (tap it, or F10) and
          on hover, hidden otherwise so a long cart reads as a clean list.
          Hidden with visibility rather than removed, so the amounts column
          never shifts.
          It can't reach zero (see atMinimum): taking a line off entirely is
          the Void button's job, which a supervisor may need to approve.
          stopPropagation so pressing it doesn't also toggle the row's
          selection. Nothing to adjust once a line is voided. */}
      {line.voided ? (
        <Box />
      ) : (
        <Stack
          direction="row"
          className="cart-stepper"
          onClick={(e) => e.stopPropagation()}
          sx={{
            alignItems: 'center',
            borderRadius: 999,
            bgcolor: 'action.hover',
            p: '1px',
            opacity: selected ? 1 : 0,
            visibility: selected ? 'visible' : 'hidden',
            transition: 'opacity 0.15s ease, visibility 0.15s',
          }}
        >
          <Tooltip title={atMinimum ? 'Use Void to remove this item' : 'Reduce quantity'}>
            {/* span: a disabled button fires no events, so the hint would never show. */}
            <span>
              <IconButton onClick={() => onQuantityChange(line.key, line.quantity - step)} disabled={atMinimum} aria-label="Reduce quantity" sx={stepBtnSx}>
                <RemoveIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </span>
          </Tooltip>
          <Typography sx={{ fontSize: 13.5, fontWeight: 700, minWidth: 26, textAlign: 'center', color: 'text.primary', ...NUM }}>
            {formatQuantity(line.quantity, null, line.unit?.decimal_places ?? 0)}
          </Typography>
          <Tooltip title="Increase quantity">
            <IconButton onClick={() => onQuantityChange(line.key, line.quantity + step)} aria-label="Increase quantity" sx={stepBtnSx}>
              <AddIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        </Stack>
      )}

      {/* Amount (with its tax letter, where a BIR receipt prints it), then void. */}
      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', justifyContent: 'flex-end', minWidth: 104 }}>
        <Box sx={{ textAlign: 'right' }}>
          {line.voided && (
            <Box
              component="span"
              sx={{
                display: 'block',
                fontSize: 10,
                fontWeight: 800,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                color: 'error.main',
                lineHeight: 1.2,
              }}
            >
              Voided
            </Box>
          )}
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'baseline', justifyContent: 'flex-end' }}>
            <Typography
              sx={{
                fontWeight: 700,
                fontSize: 14.5,
                lineHeight: 1.25,
                letterSpacing: '-0.01em',
                color: 'text.primary',
                ...NUM,
                whiteSpace: 'nowrap',
                textDecoration: line.voided ? 'line-through' : 'none',
                ...(line.voided ? { color: 'text.disabled' } : {}),
              }}
            >
              {formatMoney(totals.gross)}
            </Typography>
            {!line.voided && (
              <Tooltip title={TAX_INDICATOR_LABELS[indicator] ?? indicator}>
                <Box
                  component="span"
                  sx={{
                    alignSelf: 'center',
                    px: 0.5,
                    borderRadius: '4px',
                    fontSize: 10,
                    fontWeight: 700,
                    lineHeight: '16px',
                    color: 'text.secondary',
                    bgcolor: 'action.hover',
                    cursor: 'help',
                  }}
                >
                  {indicator}
                </Box>
              </Tooltip>
            )}
          </Stack>
        </Box>
        {!line.voided && (
          <Tooltip title="Void item (may need supervisor approval)">
            <IconButton
              onClick={(e) => {
                e.stopPropagation();
                onRequestVoid(line);
              }}
              aria-label="Void item"
              sx={{
                width: 28,
                height: 28,
                p: 0,
                color: 'text.disabled',
                '&:hover': { color: 'error.main', backgroundColor: (t) => `color-mix(in srgb, ${t.palette.error.main} 12%, transparent)` },
              }}
            >
              <BlockOutlinedIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
        )}
      </Stack>
    </Box>
  );
});
