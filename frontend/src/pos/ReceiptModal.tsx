import { useEffect, useRef, useState } from 'react';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';

const MONO = { fontFamily: 'ui-monospace, Consolas, monospace' } as const;
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Divider from '@mui/material/Divider';
import Button from '@mui/material/Button';
import PrintIcon from '@mui/icons-material/Print';
import { api, ApiError, assetUrl } from '../api/client';
import type { PaymentMethodOption, Receipt } from '../api/types';
import { combineReceiptItems, formatMoney, posRaisedButtonSx, receiptQty, TAX_INDICATOR_LABELS } from './format';
import { currencySymbol, showsBirDetail, taxLabel, taxLineLabel } from '../regional';
import { useAuth } from '../auth/AuthContext';
import { discountTypeLabel } from './discountTypes';
import { PopTransition } from '../PopTransition';
import { METHOD_LABELS } from './PaymentPanel';
import { KeyHint } from './KeyHint';
import { ensureBluetoothPrinter, printReceiptViaBluetooth } from './bluetoothPrinter';
import { useSnackbar } from '../Snackbar';

/**
 * Phase 18: the printable receipt — every field sourced from the sale's own
 * frozen snapshot.
 *
 * `autoPrint` fires the same print() the button/F7 do, once, right after
 * this mounts — for the "just rang this up" moment only (PosScreen passes
 * it true straight out of checkout(), false out of ReprintReceiptDialog's
 * onFound). A past-sale lookup must never trigger a physical reprint on
 * its own; showing that receipt is the whole action there, and printing it
 * stays a deliberate second step.
 *
 * Two genuinely different print paths live behind the one print() below.
 * With a Bluetooth printer connected (see PrinterConnectControl in
 * AccountMenu), this writes ESC/POS bytes straight to it — see
 * bluetoothPrinter.ts for why that's actually silent, no dialog at all,
 * unlike every desktop workaround this app also supports. With none
 * connected, it falls back to window.print(), which still opens the
 * browser's own dialog unless the browser itself was launched with
 * print-dialog suppression (Chrome/Edge's --kiosk-printing flag) pointed
 * at a printer — a launch configuration on the till, not something this
 * component can reach.
 */
export function ReceiptModal({
  receipt,
  methods,
  onClose,
  autoPrint = false,
}: {
  receipt: Receipt;
  methods: PaymentMethodOption[];
  onClose: () => void;
  autoPrint?: boolean;
}) {
  const { user } = useAuth();
  // Read from the signed-in user rather than frozen onto the sale like
  // show_bir_details is. That's the honest split: show_bir_details is a
  // legal property of the receipt that was issued, while this is only
  // what the company calls its tax today — a reprint should say GST if
  // the company is on GST now.
  const tax = taxLabel(user?.tax_system);
  const showBir = showsBirDetail(user?.tax_system);
  const symbol = currencySymbol(user?.currency);
  const methodLabel = (code: string) => methods.find((m) => m.code === code)?.name ?? METHOD_LABELS[code] ?? code;
  const notify = useSnackbar();
  // Fresh out of checkout, open on the change summary; a reprint lookup goes straight to the receipt.
  const [showReceipt, setShowReceipt] = useState(!autoPrint);
  const change = parseFloat(receipt.change_due) || 0;
  // Units sold (2 × butter + 1 flour = 3), the count a bagger checks the bag against.
  const itemCount = receipt.items.reduce((sum, item) => sum + (parseFloat(item.quantity) || 0), 0);

  /**
   * Records that this receipt went to paper, so the NEXT time it's
   * fetched it comes back flagged as a reprint and prints the duplicate
   * banner. Deliberately fire-and-forget: a failed count must never stop
   * a cashier printing, and the worst case is one unmarked duplicate
   * rather than a blocked till.
   *
   * The Bluetooth branch is the only place in this function that can
   * genuinely fail silently otherwise — window.print() either shows a
   * dialog (visible failure/success by construction) or, under
   * --kiosk-printing, fails the same way any OS print job would, off in
   * the OS's own queue. A dropped BLE write has no such visible signal at
   * all, so it's the one path that gets its own error toast.
   */
  function print() {
    api.post(`/sales/${receipt.sale_id}/mark-printed`, {}).catch(() => {});

    // A Bluetooth printer that dropped (switched off, out of range) gets a
    // few seconds to come back before falling back to the browser's print.
    void ensureBluetoothPrinter().then((ready) => {
      if (!ready) {
        window.print();
        return;
      }
      printReceiptViaBluetooth(receipt, methods, user?.tax_system, user?.currency).catch((err) => {
        notify(err instanceof ApiError || err instanceof Error ? err.message : 'Failed to print to the Bluetooth printer', 'error');
      });
    });
  }

  // Fired from the Dialog's own onEntered below, NOT a mount-time effect:
  // this Dialog pops in via PopTransition (Grow, 180ms), and window.print()
  // runs synchronously against whatever the DOM looks like the instant
  // it's called. Fired on mount, that's mid-Grow — scaled down, still
  // fading in — which is exactly what produced a blank print preview.
  // onEntered only fires once the enter transition has actually finished,
  // so the receipt is fully painted at its real size by the time this
  // runs. The ref still guards against StrictMode's dev-only double-invoke
  // (see main.tsx) queuing two print jobs off one onEntered.
  const autoPrinted = useRef(false);
  function firePendingAutoPrint() {
    if (!autoPrint || autoPrinted.current) return;
    autoPrinted.current = true;
    print();
  }

  /**
   * F7 prints, mirroring the Print button below. Bound locally rather
   * than through useKeyboardShortcuts because PosScreen's global handler
   * is deliberately disabled the whole time a receipt is showing
   * (blockingDialogOpen) — it uses this same key for a different job
   * (opening ReprintReceiptDialog) when no receipt is on screen yet, so
   * it could never have reached this key anyway once one is. Scoped to
   * this component's own mount/unmount instead, which is exactly "while
   * the receipt is open" — see that action's comment in posShortcuts.ts
   * for the full split.
   */
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'F7') {
        e.preventDefault();
        print();
        return;
      }
      // Enter on the "Sale complete" screen = next customer — wherever focus
      // happens to be (the dialog's focus trap doesn't reliably land on the
      // button). Ignored on a held-down key so the Enter that confirmed the
      // payment can't skip straight past the change.
      if (e.key === 'Enter' && !showReceipt && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt.sale_id, showReceipt]);

  return (
    <Dialog
      open
      onClose={onClose}
      maxWidth="xs"
      fullWidth
      slots={{ transition: PopTransition }}
      slotProps={{ transition: { onEntered: firePendingAutoPrint } }}
    >
      {/* Straight out of checkout: what the cashier needs this second is the
          change to hand back, so that comes first, big. The receipt below
          still renders (and prints) — it's just not on screen until asked for. */}
      {!showReceipt && (
        <DialogContent sx={{ pt: 4, pb: 1, px: 3, textAlign: 'center', '@media print': { display: 'none' } }}>
          <CheckCircleRoundedIcon sx={{ fontSize: 52, color: 'success.main' }} />
          <Typography sx={{ fontSize: 22, fontWeight: 800, mt: 0.5 }}>Sale complete</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ ...MONO }}>
            {receipt.invoice_number}
          </Typography>

          <Box
            sx={{
              mt: 3,
              mb: 2.5,
              py: 2.5,
              borderRadius: '18px',
              border: '2px solid',
              borderColor: change > 0 ? 'success.main' : 'divider',
              bgcolor: change > 0 ? 'color-mix(in srgb, var(--mui-palette-success-main) 12%, transparent)' : 'action.hover',
            }}
          >
            <Typography sx={{ fontSize: 14, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: change > 0 ? 'success.main' : 'text.secondary' }}>
              {change > 0 ? 'Change to give' : 'No change'}
            </Typography>
            <Typography sx={{ fontSize: 56, lineHeight: 1.1, fontWeight: 800, letterSpacing: '-0.02em', color: change > 0 ? 'success.main' : 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
              <Box component="span" sx={{ fontSize: 32, fontWeight: 700, mr: 0.5, opacity: 0.8 }}>
                {symbol}
              </Box>
              {formatMoney(change)}
            </Typography>
          </Box>

          <Stack spacing={0.75} sx={{ textAlign: 'left', px: 1 }}>
            {[
              ['Items', receiptQty(itemCount), false],
              ['Total', formatMoney(parseFloat(receipt.total)), true],
              ...receipt.payments.map((p) => [`Paid · ${methodLabel(p.method)}`, formatMoney(parseFloat(p.amount)), true] as const),
            ].map(([k, v, isMoney], i) => (
              <Stack key={i} direction="row" sx={{ justifyContent: 'space-between' }}>
                <Typography color="text.secondary">{k}</Typography>
                <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                  {isMoney && symbol}
                  {v}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </DialogContent>
      )}

      {/* `receipt-card` retained only as the hook for pos.css's @media print rules */}
      <DialogContent
        className="receipt-card"
        sx={{
          fontFamily: 'ui-monospace, Consolas, monospace',
          fontSize: 12.5,
          '@media screen': showReceipt ? {} : { display: 'none' },
          // Every "Label …… value" row: the label keeps its width, and a
          // value too long for the line (a long customer name or business
          // style) wraps onto the next line, right-aligned, instead of
          // crowding into the label.
          '& .MuiStack-root:has(> span + span)': { columnGap: '10px', alignItems: 'baseline' },
          '& .MuiStack-root > span:first-of-type:not(:last-of-type)': { flexShrink: 0 },
          '& .MuiStack-root > span + span': { textAlign: 'right', minWidth: 0, overflowWrap: 'anywhere' },
        }}
      >
        {/* Both banners sit above everything, because both change what
            the piece of paper IS. A training receipt is not an invoice at
            all, and a reissue must be distinguishable from the original
            it duplicates — neither can be a footnote at the bottom. */}
        {receipt.is_training && (
          <Box sx={{ textAlign: 'center', mb: 1.5, py: 0.75, border: '1px solid', borderColor: 'warning.main', fontWeight: 700 }}>
            *** TRAINING MODE ***
            <br />
            NOT A VALID INVOICE
          </Box>
        )}
        {receipt.is_reprint && !receipt.is_training && (
          <Box sx={{ textAlign: 'center', mb: 1.5, py: 0.75, border: '1px dashed', borderColor: 'text.secondary', fontWeight: 700 }}>
            *** REPRINT ***
          </Box>
        )}

        <Box sx={{ textAlign: 'center', mb: 1.5, pb: 1.5, borderBottom: '1px dashed', borderColor: 'divider' }}>
          {receipt.company.logo_path && (
            <Box
              component="img"
              src={assetUrl(receipt.company.logo_path)}
              alt=""
              sx={{ display: 'block', maxWidth: 140, maxHeight: 80, mx: 'auto', mb: 0.75 }}
            />
          )}
          <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{receipt.company.name}</Typography>
          {receipt.company.tin && <Typography variant="inherit">TIN: {receipt.company.tin}</Typography>}
          <Typography variant="inherit">{receipt.store.name}</Typography>
          {receipt.store.address && <Typography variant="inherit">{receipt.store.address}</Typography>}
          {/* BIR-conventional order: VAT Reg TIN, then MIN, then the
              unit's own serial number — right after the business TIN
              above, ahead of any free-text branch note. */}
          {receipt.store.vat_reg_tin && <Typography variant="inherit">VAT REG TIN: {receipt.store.vat_reg_tin}</Typography>}
          {receipt.store.min_no && <Typography variant="inherit">MIN: {receipt.store.min_no}</Typography>}
          {receipt.store.pos_serial_no && <Typography variant="inherit">S/N: {receipt.store.pos_serial_no}</Typography>}
          {receipt.store.ptu_number && <Typography variant="inherit">PTU No: {receipt.store.ptu_number}</Typography>}
        </Box>

        <Stack spacing={0.25} sx={{ mb: 1.5, pb: 1.5, borderBottom: '1px dashed', borderColor: 'divider' }}>
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <span>Invoice #</span>
            <span>{receipt.invoice_number}</span>
          </Stack>
          {receipt.transaction_no !== null && (
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <span>Transaction #</span>
              <span>{receipt.transaction_no}</span>
            </Stack>
          )}
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <span>Date</span>
            <span>{receipt.date}</span>
          </Stack>
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <span>Cashier</span>
            <span>{receipt.cashier ?? '—'}</span>
          </Stack>
          {receipt.bagger && (
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <span>Salesman</span>
              <span>{receipt.bagger}</span>
            </Stack>
          )}
          {receipt.customer && (
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <span>Customer</span>
              <span>{receipt.customer}</span>
            </Stack>
          )}
          {receipt.loyalty_card_number && (
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <span>Loyalty Card</span>
              <span>{receipt.loyalty_card_number}</span>
            </Stack>
          )}
          {/* BIR RR 7-2010 documentation for a Senior Citizen/PWD/5% BNPC
              line elsewhere on this receipt — required on record for the
              discount to be valid, not just applied at the register. */}
          {receipt.discount_holder_name && (
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <span>SC/PWD Name</span>
              <span>{receipt.discount_holder_name}</span>
            </Stack>
          )}
          {receipt.discount_id_number && (
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <span>SC/PWD ID No.</span>
              <span>{receipt.discount_id_number}</span>
            </Stack>
          )}
        </Stack>

        {/* Sold To — what a VAT invoice has to carry when the buyer is a
            business claiming the input tax. Only rendered when there's
            something registered to name: a walk-in customer has no TIN or
            business style, and printing four blank labels on every
            receipt would just be noise. */}
        {(receipt.buyer.address || receipt.buyer.tin || receipt.buyer.business_style) && (
          <Stack spacing={0.25} sx={{ mb: 1.5, pb: 1.5, borderBottom: '1px dashed', borderColor: 'divider' }}>
            <Typography variant="inherit" sx={{ fontWeight: 700 }}>
              SOLD TO
            </Typography>
            {receipt.buyer.name && (
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                <span>Name</span>
                <span>{receipt.buyer.name}</span>
              </Stack>
            )}
            {receipt.buyer.address && (
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                <span>Address</span>
                <span>{receipt.buyer.address}</span>
              </Stack>
            )}
            {receipt.buyer.tin && (
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                <span>TIN</span>
                <span>{receipt.buyer.tin}</span>
              </Stack>
            )}
            {receipt.buyer.business_style && (
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                <span>Business Style</span>
                <span>{receipt.buyer.business_style}</span>
              </Stack>
            )}
          </Stack>
        )}

        {/* Items, the till-receipt way: the name on its own line (it can be
            long), then quantity × price on the left and the line total on
            the right. Fits a 58mm roll as well as an 80mm one or A4 —
            separate Qty/Price/Total columns ran together on narrow paper. */}
        <Box sx={{ mb: 1.5 }}>
          <Stack direction="row" sx={{ justifyContent: 'space-between', fontWeight: 700, pb: 0.5, mb: 0.5, borderBottom: '1px dashed', borderColor: 'divider' }}>
            <span>Item</span>
            <span>Amount</span>
          </Stack>
          {combineReceiptItems(receipt.items).map((item, i) => (
            <Box key={i} sx={{ py: 0.3, breakInside: 'avoid' }}>
              {/* Name and amount on one line; a name too long for the
                  paper is shortened (full name on hover) rather than
                  pushing the amount down a line. */}
              <Stack direction="row" sx={{ alignItems: 'baseline', gap: 1 }}>
                <Box component="span" title={item.name} sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.name}
                </Box>
                <Box component="span" sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {formatMoney(parseFloat(item.line_total))}
                  {/* The BIR tax flag, hard against the amount it classifies.
                      Dropped under GST, with the legend, since the
                      classification itself is Philippine. */}
                  {showBir && (
                    <Box component="span" sx={{ display: 'inline-block', width: '1.4em', textAlign: 'right', fontWeight: 700 }}>
                      {item.tax_indicator}
                    </Box>
                  )}
                </Box>
              </Stack>
              {/* Quantity × price only when there's more than one of it. */}
              {parseFloat(item.quantity) !== 1 && (
                <Box sx={{ pl: 1.5, whiteSpace: 'nowrap', color: 'text.secondary' }}>
                  {receiptQty(item.quantity)} × {formatMoney(parseFloat(item.unit_price))}
                </Box>
              )}
              {/* Which discount type this line's price already reflects. */}
              {parseFloat(item.discount) > 0 && discountTypeLabel(item.discount_type) && (
                <Box sx={{ pl: 1.5, fontSize: 10.5, color: 'text.secondary' }}>
                  {discountTypeLabel(item.discount_type)} -{formatMoney(parseFloat(item.discount))}
                </Box>
              )}
            </Box>
          ))}
        </Box>

        {/* Only the classifications actually present on this sale — a
            fixed four-letter legend under a receipt whose every line is
            VATable is just wasted paper. */}
        {showBir && (
          <Box sx={{ fontSize: 10.5, color: 'text.secondary', textAlign: 'center', mb: 1 }}>
            {[...new Set(receipt.items.map((i) => i.tax_indicator))]
              .map((flag) => `${flag} = ${TAX_INDICATOR_LABELS[flag] ?? flag}`)
              .join('   ')}
          </Box>
        )}

        <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.25 }}>
          <span>Subtotal</span>
          <span>{formatMoney(parseFloat(receipt.subtotal))}</span>
        </Stack>
        <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.25 }}>
          <span>Discount</span>
          <span>-{formatMoney(parseFloat(receipt.discount_total))}</span>
        </Stack>
        {/* Same store-level switch that already hides VAT Reg TIN/MIN/
            Serial No above — frozen onto the sale at checkout, so
            reconfiguring the store afterwards can't change whether an
            already-issued receipt shows this breakdown. The figures
            themselves are always present in `receipt`; this only decides
            whether they're rendered. */}
        {/* GST: one "Sales Tax" line whenever the sale carried tax — no
            branch switch, and no BIR-style taxed-base line. The tax is
            only ever charged with tax switched on for the business. */}
        {!showBir && receipt.vat_amount > 0 && (
          <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.25 }}>
            <span>{taxLineLabel(user?.tax_system)}</span>
            <span>{formatMoney(receipt.vat_amount)}</span>
          </Stack>
        )}
        {showBir && receipt.show_bir_details && (
          <>
            {/* The taxed base, printed above the tax itself. BIR wants
                both lines: "VATable Sales" is what was taxed, "VAT" is
                what came off it, and the tax alone doesn't show the
                first. */}
            {receipt.vatable_sales > 0 && (
              <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.25 }}>
                <span>{tax}able Sales</span>
                <span>{formatMoney(receipt.vatable_sales)}</span>
              </Stack>
            )}
            {receipt.vat_amount > 0 && (
              <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.25 }}>
                <span>{tax}</span>
                <span>{formatMoney(receipt.vat_amount)}</span>
              </Stack>
            )}
            {showBir && receipt.vat_exempt_amount > 0 && (
              <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.25 }}>
                <span>VAT Exempt</span>
                <span>{formatMoney(receipt.vat_exempt_amount)}</span>
              </Stack>
            )}
            {showBir && receipt.zero_rated_amount > 0 && (
              <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.25 }}>
                <span>Zero Rated</span>
                <span>{formatMoney(receipt.zero_rated_amount)}</span>
              </Stack>
            )}
          </>
        )}
        <Divider sx={{ my: 1 }} />
        <Stack direction="row" sx={{ justifyContent: 'space-between', fontWeight: 700, fontSize: 14 }}>
          <span>TOTAL</span>
          <span>
            {symbol}
            {formatMoney(parseFloat(receipt.total))}
          </span>
        </Stack>

        <Stack spacing={0.25} sx={{ mt: 1, pt: 1, borderTop: '1px dashed', borderColor: 'divider' }}>
          {receipt.payments.map((p, i) => (
            <Stack direction="row" sx={{ justifyContent: 'space-between' }} key={i}>
              <span>{methodLabel(p.method)}</span>
              <span>{formatMoney(parseFloat(p.amount))}</span>
            </Stack>
          ))}
        </Stack>
        <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.25 }}>
          <span>Change</span>
          <span>{formatMoney(parseFloat(receipt.change_due))}</span>
        </Stack>

        {/* The receipt's one free-text slot, deliberately last — everything
            above it is the fixed structured content (header identifiers,
            line items, totals, payment); this is the closing message a
            real receipt ends on. white-space: pre-line so a line break
            entered in Settings renders as two lines here too. */}
        {receipt.footer_note && (
          <Box sx={{ textAlign: 'center', mt: 1.5, pt: 1.5, borderTop: '1px dashed', borderColor: 'divider' }}>
            <Typography variant="inherit" sx={{ whiteSpace: 'pre-line' }}>
              {receipt.footer_note}
            </Typography>
          </Box>
        )}
      </DialogContent>

      {showReceipt ? (
        <DialogActions className="modal-actions" sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="contained"
            startIcon={<PrintIcon />}
            onClick={print}
            sx={(theme) => posRaisedButtonSx(theme.palette.primary.main)}
          >
            Print
            <KeyHint label="F7" onAccent />
          </Button>
        </DialogActions>
      ) : (
        <DialogActions className="modal-actions" sx={{ px: 3, pb: 3, pt: 1.5, flexDirection: 'column', gap: 1, '& > :not(style) ~ :not(style)': { ml: 0 } }}>
          {/* Enter = next customer: the button has focus when this opens. */}
          <Button
            autoFocus
            fullWidth
            variant="contained"
            onClick={onClose}
            sx={(theme) => ({ height: 56, borderRadius: '14px', fontSize: 18, fontWeight: 800, ...posRaisedButtonSx(theme.palette.primary.main) })}
          >
            New sale
            <KeyHint label="Enter" onAccent />
          </Button>
          <Stack direction="row" spacing={1} sx={{ width: '100%' }}>
            <Button fullWidth variant="outlined" startIcon={<ReceiptLongOutlinedIcon />} onClick={() => setShowReceipt(true)} sx={{ height: 46, borderRadius: '12px', fontWeight: 700 }}>
              View receipt
            </Button>
            <Button fullWidth variant="outlined" startIcon={<PrintIcon />} onClick={print} sx={{ height: 46, borderRadius: '12px', fontWeight: 700 }}>
              Print again
              <KeyHint label="F7" />
            </Button>
          </Stack>
        </DialogActions>
      )}
    </Dialog>
  );
}
