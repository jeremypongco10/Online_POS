/**
 * The POS screen's own accent — a saturated blue, deliberately not
 * theme.palette.primary.main (the app-wide indigo). Scoped to POS via
 * explicit hex rather than a second ThemeProvider: cheaper and lower-risk
 * than re-theming, and the rest of the app (Back Office included) is
 * intentionally left on the indigo theme.
 */
export const POS_ACCENT = '#2563eb';

/**
 * The top bar's background. Deliberately a fixed hex rather than a theme
 * token, for the same reason POS_ACCENT is: the bar is a constant surface
 * whatever the app-wide light/dark setting says, so everything sitting on
 * it (the search pill, the icons, the store name) can be coloured against
 * a known background instead of against whichever palette is live.
 */
export const POS_HEADER_BG = '#0c3692';

/**
 * One tint per POS action, carried by that action's icon chip wherever it
 * appears — the buttons in CartActionsRow and the same actions listed in
 * PosHelpDialog.
 *
 * Not decoration for its own sake: a row of identically grey controls
 * gives a cashier nothing to aim at but the words, which is the slow way
 * to find a button pressed hundreds of times a shift. A colour per action
 * is what actually becomes muscle memory — and it only works if the same
 * action is the same colour everywhere, which is why this lives here
 * rather than in either component.
 *
 * Customer/Bagger/Discount deliberately reuse the exact hues their own
 * icons already wear in DiscountDialog's TYPE_FACE (rose for the
 * SellOutlined tag, cyan for the Inventory2 box), so the same glyph never
 * means two different colours in two places. Cancel keeps red on its own,
 * since that one is about consequence rather than identity; `keys` is the
 * neutral slate for the focus-dependent keys (arrows, Enter, Esc) that
 * aren't an action at all.
 */
export const POS_ACTION_TINTS = {
  customer: POS_ACCENT,
  bagger: '#0891b2',
  discount: '#e11d48',
  // Distinct from Cancel Sale's stronger, saturated red — this removes
  // one item, not the whole sale, so it reads as "requires care" rather
  // than "about to destroy everything", the way Cancel's colour needs to.
  voidItem: '#ea580c',
  return: '#7c3aed',
  reprint: '#0d9488',
  quotation: '#4f46e5',
  cancel: '#dc2626',
  shortcuts: '#64748b',
  search: POS_ACCENT,
  // Teal rather than the brighter green it was (#16a34a): that green
  // measured only ~3.3:1 against the white label on it, and sat hard
  // against the blue header and accents. This is ~5.5:1 and calmer.
  pay: '#0f766e',
  hold: '#f59e0b',
  cart: '#0891b2',
  keys: '#64748b',
} as const;

/**
 * The primary-button treatment, as a spreadable sx fragment so every
 * primary button in the POS gets it from one place instead of each dialog
 * growing its own near-miss version. Started life inline on Pay; pulled
 * out here the moment a second button wanted it.
 *
 * Deliberately only the *effect* — surface and the hover/press/disabled
 * states. Shape is left to the caller, because the callers genuinely
 * differ and those differences are intentional: PaymentPanel's confirm is
 * a pill, DiscountDialog's has its own minimum height, Pay runs the full
 * width of the receipt column.
 *
 * One flat fill, no gradient, no drop shadow, no hover lift. This used to
 * carry all three (a white-overlay top edge, a coloured glow, and a 1px
 * translateY) — the "raised" look the name still refers to. They went in
 * the move to a flat/minimal POS: a coloured glow under every primary
 * button is the single loudest thing in a screen otherwise built from
 * hairlines, and the lift made buttons twitch under a finger on a touch
 * till. The press response is now a colour step instead of a movement.
 *
 * Hover/press darken the tint itself via color-mix rather than switching
 * to hand-picked shades, which is what lets this work for any tint it's
 * handed — POS blue, the theme's indigo, the red on a void — without
 * needing a darkened variant of each one defined somewhere.
 *
 * `&.Mui-disabled` has to spell out the reset: MUI's own disabled rule
 * only clears background-*color*, so backgroundImage is cleared here too
 * in case a caller's variant brings one of its own.
 */
export function posRaisedButtonSx(tint: string = POS_ACCENT) {
  return {
    backgroundColor: tint,
    backgroundImage: 'none',
    boxShadow: 'none',
    transition: 'background-color 0.15s ease',
    '&:hover': {
      backgroundColor: `color-mix(in srgb, ${tint} 88%, #000)`,
      boxShadow: 'none',
    },
    '&:active': { backgroundColor: `color-mix(in srgb, ${tint} 78%, #000)` },
    '&.Mui-disabled': {
      backgroundColor: 'action.disabledBackground',
      backgroundImage: 'none',
      boxShadow: 'none',
    },
  };
}

/**
 * The POS screen fits the viewport exactly (no page-level scrollbar) — each
 * column scrolls internally instead when its content overflows. A slim,
 * visible scrollbar is the affordance that tells someone more content sits
 * below the fold; without it, a column that just ends mid-row reads as
 * broken/cut-off rather than scrollable.
 */
export const THIN_SCROLLBAR_SX = {
  scrollbarWidth: 'thin',
  scrollbarColor: 'var(--mui-palette-action-disabled) transparent',
  '&::-webkit-scrollbar': { width: 8 },
  '&::-webkit-scrollbar-track': { background: 'transparent' },
  '&::-webkit-scrollbar-thumb': {
    backgroundColor: 'var(--mui-palette-action-disabled)',
    borderRadius: 999,
  },
  '&::-webkit-scrollbar-thumb:hover': {
    backgroundColor: 'var(--mui-palette-action-active)',
  },
} as const;

/** Used only where a horizontal scroller already has its own visible affordance (e.g. a "more" chevron) — a second scrollbar under it would be redundant. */
export const HIDDEN_SCROLLBAR_SX = {
  scrollbarWidth: 'none',
  msOverflowStyle: 'none',
  '&::-webkit-scrollbar': { display: 'none' },
} as const;

/**
 * The BIR receipt flag for a cart line — V(atable), E(xempt),
 * Z(ero-rated), N(on-VAT).
 *
 * A line with no tax rate at all falls back to 'N', matching the
 * server's own rule (TaxService::calculateLine treats a null rate as
 * TYPE_NON_VAT), so an unassigned product is flagged the same way in the
 * cart as it will be on the printed receipt.
 */
export function taxIndicatorFor(taxRate: { indicator?: string } | null): string {
  return taxRate?.indicator ?? 'N';
}

/** Spelled out wherever the letters appear — a receipt convention, not something every cashier knows cold. Shared so the cart's tooltip and the receipt's legend can never drift apart. */
export const TAX_INDICATOR_LABELS: Record<string, string> = {
  V: 'VATable',
  E: 'VAT-Exempt',
  Z: 'Zero-Rated',
  N: 'Non-VAT',
};

export function formatMoney(amount: number): string {
  return amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "2" for a PCS-like unit, "1.250 KG" for a weighed unit — matches the unit's own decimal precision. */
export function formatQuantity(quantity: number, unitAbbreviation: string | null, decimalPlaces: number): string {
  const qty = quantity.toFixed(decimalPlaces);
  if (!unitAbbreviation || unitAbbreviation.toUpperCase() === 'PCS') {
    return qty;
  }
  return `${qty} ${unitAbbreviation}`;
}

/** A receipt line's quantity as stored ("1.0000", "0.2500") → "1", "0.25" — no padding zeros on paper. */
export function receiptQty(quantity: string | number): string {
  const n = typeof quantity === 'number' ? quantity : parseFloat(quantity);
  return Number.isFinite(n) ? String(Math.round(n * 10000) / 10000) : String(quantity);
}

/**
 * A receipt's lines with repeats folded together: the same product scanned
 * nine times prints once as "9 × 166.01". Lines only merge when everything
 * that shows on paper matches — product, unit price, discount type and tax
 * letter — so totals, discounts and the BIR V/E/Z/N column stay exact.
 * First-scanned order is kept.
 */
export function combineReceiptItems<
  T extends { name: string; sku: string; quantity: string; unit_price: string; discount: string; discount_type: string | null; tax_amount: string; line_total: string; tax_indicator: string },
>(items: T[]): T[] {
  const byKey = new Map<string, T>();
  const order: string[] = [];
  const add = (a: string, b: string, dp: number) => (parseFloat(a || '0') + parseFloat(b || '0')).toFixed(dp);
  for (const item of items) {
    const key = [item.sku, item.name, parseFloat(item.unit_price).toFixed(2), item.discount_type ?? '', item.tax_indicator].join('|');
    const seen = byKey.get(key);
    if (!seen) {
      byKey.set(key, { ...item });
      order.push(key);
      continue;
    }
    byKey.set(key, {
      ...seen,
      quantity: add(seen.quantity, item.quantity, 4),
      discount: add(seen.discount, item.discount, 2),
      tax_amount: add(seen.tax_amount, item.tax_amount, 2),
      line_total: add(seen.line_total, item.line_total, 2),
    });
  }
  return order.map((k) => byKey.get(k)!);
}
