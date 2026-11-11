import { useEffect, useRef, useState, type ReactNode } from 'react';
import Dialog from '@mui/material/Dialog';
import Typography from '@mui/material/Typography';
import Stack from '@mui/material/Stack';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import ButtonBase from '@mui/material/ButtonBase';
import InputAdornment from '@mui/material/InputAdornment';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import CloseIcon from '@mui/icons-material/Close';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import CreditCardOutlinedIcon from '@mui/icons-material/CreditCardOutlined';
import PhoneIphoneOutlinedIcon from '@mui/icons-material/PhoneIphoneOutlined';
import AccountBalanceOutlinedIcon from '@mui/icons-material/AccountBalanceOutlined';
import QrCode2OutlinedIcon from '@mui/icons-material/QrCode2Outlined';
import WalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import BackspaceOutlinedIcon from '@mui/icons-material/BackspaceOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { formatMoney, POS_ACCENT, posRaisedButtonSx } from './format';
import type { PaymentMethodOption } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { currencySymbol } from '../regional';

const TABULAR = { fontVariantNumeric: 'tabular-nums' } as const;

/** How many references a non-cash payment can carry (payments.reference … reference_4). */
const EMPTY_REFS = ['', '', '', ''];
const REF_HINTS = ['e.g. approval code', 'e.g. trace / transaction no.', 'e.g. last 4 digits', 'e.g. sender mobile no.'];

/** The filled references as the payment's reference … reference_4 fields. */
function refFields(refs: string[]): Pick<Payment, 'reference' | 'reference_2' | 'reference_3' | 'reference_4'> {
  const v = (i: number) => refs[i]?.trim() || undefined;
  return { reference: v(0), reference_2: v(1), reference_3: v(2), reference_4: v(3) };
}

/** An icon that fits the method, guessed from its code or name — a custom method gets a wallet. */
function methodIcon(code: string, name: string, size = 26): ReactNode {
  const k = `${code} ${name}`.toLowerCase();
  const sx = { fontSize: size };
  // E-wallets first: "gcash" contains "cash", and would otherwise get the banknote.
  if (/gcash|maya|wallet|grab|shopee|coins|alipay|wechat|e-?pay|mobile/.test(k)) return <PhoneIphoneOutlinedIcon sx={sx} />;
  if (/\bcash\b/.test(k)) return <PaymentsOutlinedIcon sx={sx} />;
  if (/card|credit|debit|visa|master|amex/.test(k)) return <CreditCardOutlinedIcon sx={sx} />;
  if (/bank|transfer|check|cheque/.test(k)) return <AccountBalanceOutlinedIcon sx={sx} />;
  if (k.includes('qr')) return <QrCode2OutlinedIcon sx={sx} />;
  return <WalletOutlinedIcon sx={sx} />;
}

type NumpadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '00' | '.' | 'back' | 'clear';

/** Number keys for a touch screen — the amount field keeps focus, so a keyboard still works too. */
function Numpad({ onKey }: { onKey: (key: NumpadKey) => void }) {
  const keys: { key: NumpadKey; label: ReactNode; span?: number; tone?: 'muted' | 'danger' }[] = [
    { key: '7', label: '7' },
    { key: '8', label: '8' },
    { key: '9', label: '9' },
    { key: 'back', label: <BackspaceOutlinedIcon sx={{ fontSize: 22 }} />, tone: 'muted' },
    { key: '4', label: '4' },
    { key: '5', label: '5' },
    { key: '6', label: '6' },
    { key: 'clear', label: 'C', tone: 'danger' },
    { key: '1', label: '1' },
    { key: '2', label: '2' },
    { key: '3', label: '3' },
    { key: '.', label: '.', tone: 'muted' },
    { key: '0', label: '0', span: 2 },
    { key: '00', label: '00', span: 2 },
  ];
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1, mt: 1.25 }}>
      {keys.map((k) => (
        <ButtonBase
          key={k.key}
          // Keep the cursor in the amount field while tapping.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onKey(k.key)}
          aria-label={k.key === 'back' ? 'Backspace' : k.key === 'clear' ? 'Clear amount' : k.key}
          sx={{
            gridColumn: k.span ? `span ${k.span}` : undefined,
            height: 48,
            borderRadius: '12px',
            fontSize: 21,
            fontWeight: 700,
            ...TABULAR,
            border: '1px solid',
            borderColor: 'divider',
            bgcolor: k.tone ? 'action.hover' : 'background.paper',
            color: k.tone === 'danger' ? 'error.main' : k.tone === 'muted' ? 'text.secondary' : 'text.primary',
            transition: 'background-color .1s',
            '&:hover': { bgcolor: 'action.selected' },
            '&:active': { bgcolor: `color-mix(in srgb, ${POS_ACCENT} 16%, transparent)` },
          }}
        >
          {k.label}
        </ButtonBase>
      ))}
    </Box>
  );
}

/** The four reference fields of a non-cash payment, two by two. */
function RefInputs({ refs, onChange, onEnter }: { refs: string[]; onChange: (i: number, v: string) => void; onEnter: () => void }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1 }}>
      {refs.map((v, i) => (
        <TextField
          key={i}
          type="text"
          fullWidth
          value={v}
          onChange={(e) => onChange(i, e.target.value)}
          placeholder={REF_HINTS[i]}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onEnter();
          }}
          slotProps={{
            htmlInput: { maxLength: 100, 'aria-label': `Reference ${i + 1}` },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Typography sx={{ fontSize: 13, fontWeight: 800, color: 'text.disabled' }}>{i + 1}</Typography>
                </InputAdornment>
              ),
            },
          }}
          sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px', height: 48, fontSize: 16 } }}
        />
      ))}
    </Box>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <Typography sx={{ fontSize: 13, fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.06em', mb: 1 }}>{children}</Typography>;
}

/** Buttons shown in the row; past this, the last one becomes "More". */
const MAX_TILES = 4;

const tileSx = (active: boolean) => ({
  height: 72,
  minWidth: 0,
  borderRadius: '14px',
  border: active ? `2px solid ${POS_ACCENT}` : '1px solid',
  borderColor: active ? POS_ACCENT : 'divider',
  bgcolor: active ? `color-mix(in srgb, ${POS_ACCENT} 10%, transparent)` : 'background.paper',
  color: active ? POS_ACCENT : 'text.primary',
  display: 'flex',
  flexDirection: 'column',
  gap: 0.5,
  px: 1,
  transition: 'background-color .15s, border-color .15s',
  '&:hover': { borderColor: POS_ACCENT },
});

/**
 * Every method as a big tap target instead of a dropdown. Cash always
 * comes first. One row of at most four: with more methods than that, the
 * fourth becomes "More", listing the rest — and once one of those is
 * picked, it takes that slot (highlighted) so the choice stays visible.
 */
function MethodTiles({ methods, value, onChange }: { methods: PaymentMethodOption[]; value: string; onChange: (code: string) => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const all = methods.length > 0 ? methods : [{ code: 'cash', name: 'Cash' } as PaymentMethodOption];
  const list = [...all.filter((m) => m.code === 'cash'), ...all.filter((m) => m.code !== 'cash')];
  const overflow = list.length > MAX_TILES;
  const shown = overflow ? list.slice(0, MAX_TILES - 1) : list;
  const extra = overflow ? list.slice(MAX_TILES - 1) : [];
  const pickedExtra = extra.find((m) => m.code === value) ?? null;

  const label = (m: PaymentMethodOption) => (
    <Typography noWrap sx={{ fontSize: 15, fontWeight: m.code === value ? 800 : 600, maxWidth: '100%' }}>
      {m.name}
    </Typography>
  );

  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: `repeat(${Math.min(list.length, MAX_TILES)}, 1fr)` }, gap: 1 }}>
        {shown.map((m) => (
          <ButtonBase key={m.code} onClick={() => onChange(m.code)} aria-pressed={m.code === value} sx={tileSx(m.code === value)}>
            {methodIcon(m.code, m.name)}
            {label(m)}
          </ButtonBase>
        ))}
        {overflow && (
          <ButtonBase onClick={(e) => setAnchor(e.currentTarget)} aria-haspopup="menu" aria-pressed={!!pickedExtra} sx={tileSx(!!pickedExtra)}>
            {pickedExtra ? methodIcon(pickedExtra.code, pickedExtra.name) : <MoreHorizIcon sx={{ fontSize: 26 }} />}
            <Stack direction="row" sx={{ alignItems: 'center', maxWidth: '100%' }}>
              {pickedExtra ? (
                label(pickedExtra)
              ) : (
                <Typography noWrap sx={{ fontSize: 15, fontWeight: 600 }}>
                  More ({extra.length})
                </Typography>
              )}
              <ExpandMoreIcon sx={{ fontSize: 18, ml: 0.25, flexShrink: 0 }} />
            </Stack>
          </ButtonBase>
        )}
      </Box>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { minWidth: 220, maxHeight: 360, borderRadius: '14px' } } }}
      >
        {extra.map((m) => (
          <MenuItem
            key={m.code}
            selected={m.code === value}
            onClick={() => {
              setAnchor(null);
              onChange(m.code);
            }}
            sx={{ py: 1.25 }}
          >
            <ListItemIcon sx={{ color: m.code === value ? POS_ACCENT : 'text.secondary' }}>{methodIcon(m.code, m.name, 22)}</ListItemIcon>
            <ListItemText primary={m.name} slotProps={{ primary: { sx: { fontSize: 16, fontWeight: m.code === value ? 800 : 600 } } }} />
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

/** The value actually stored is a payment_methods.code (e.g. 'cash', or whatever an admin's custom method slugified to) — not a fixed set, see the Payment Methods settings tab. */
export type PaymentMethod = string;

export interface Payment {
  method: PaymentMethod;
  amount: number;
  reference?: string;
  /** Extra references on a non-cash payment (approval code, trace no., last 4 digits…). */
  reference_2?: string;
  reference_3?: string;
  reference_4?: string;
  /** On a 'charge' (utang) payment: the supervisor signing off, when the company requires it. */
  approval?: { identifier: string; password: string };
}

/** The attached customer's utang account, as the payment dialog needs it. */
export interface ChargeAccount {
  customerId: number;
  name: string;
  balance: number;
  creditLimit: number;
  available: number;
}

/** Quick-tender shortcuts for cash — the Philippine peso's common bill denominations at or above the total, so a cashier can tap instead of typing for the everyday case. Falls back to round ₱500 steps above the total for larger sales. */
function quickCashAmounts(total: number): number[] {
  const denominations = [20, 50, 100, 200, 500, 1000, 2000];
  const atOrAbove = denominations.filter((d) => d >= total);
  const base = Math.ceil(total / 500) * 500;
  const next = atOrAbove.length >= 2 ? atOrAbove.slice(0, 3) : [base, base + 500, base + 1000];
  // ₱500 and ₱1,000 are what customers hand over most, so they're always
  // offered whenever they cover the total — not only when they're next up.
  return [...new Set([...next, 500, 1000].filter((d) => d >= total))].sort((a, b) => a - b);
}

/**
 * Display-name fallback for the six codes this app ships with by default —
 * used only where a fetched PaymentMethodOption list isn't at hand (the
 * Dashboard's payment breakdown, the printed receipt). A company-defined
 * custom method has no entry here; both call sites already fall back to
 * showing the raw code in that case, which is an acceptable, honest gap
 * rather than every peripheral display needing its own live fetch.
 */
export const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  card: 'Card',
  gcash: 'GCash',
  maya: 'Maya',
  bank_transfer: 'Bank Transfer',
  other: 'Other',
  // Reserved, not admin-defined: a replacement's credit spent on the new sale.
  exchange: 'Exchange credit',
  // Reserved: the part of a sale put on the customer's utang account.
  charge: 'Charged to account',
};

interface Props {
  open: boolean;
  onClose: () => void;
  total: number;
  disabled: boolean;
  submitting: boolean;
  checkoutError: string | null;
  methods: PaymentMethodOption[];
  onCheckout: (payments: Payment[]) => void;
  /** The attached customer's account, for Charge to account; null on a walk-in sale. */
  chargeAccount?: ChargeAccount | null;
  /** Settings → Security: a supervisor must approve a charge. */
  chargeApprovalRequired?: boolean;
}

/**
 * Method/Amount Tendered/Change only exist while actually processing a
 * payment — clicking "Pay" in ReceiptPanel opens this dialog rather than
 * those fields sitting permanently visible in the receipt card. Single
 * Method + Amount Tendered is the default, primary path — Confirm builds a
 * one-item payments[] straight from it, no intermediate "Add Payment" click
 * needed. "+ Add another payment method" switches into the real
 * split-tender flow: the primary row is committed into payments[], and the
 * original multi-row Applied/Remaining UI takes over from there so a sale
 * can still be paid with more than one method at once (e.g. Total ₱1,000 =
 * Cash ₱500 + GCash ₱500).
 */
export function PaymentPanel({ open, onClose, total, disabled, submitting, checkoutError, methods, onCheckout, chargeAccount = null, chargeApprovalRequired = true }: Props) {
  const [splitMode, setSplitMode] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([]);
  // 'cash' rather than the first fetched option: it's the one code every
  // company is guaranteed to have (see PaymentMethodsController — it can
  // be renamed but never deleted or deactivated), so it's always a safe
  // default even for the brief window before `methods` has loaded.
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [amountText, setAmountText] = useState('');
  // Up to four references on a non-cash payment; empty ones aren't sent.
  const [refs, setRefs] = useState<string[]>(EMPTY_REFS);
  const setRef = (i: number, v: string) => setRefs((prev) => prev.map((x, j) => (j === i ? v : x)));
  // Charge to account (utang): whatever is still unpaid goes on the customer's account.
  const [chargeMode, setChargeMode] = useState(false);
  const [supIdentifier, setSupIdentifier] = useState('');
  const [supPassword, setSupPassword] = useState('');
  const amountRef = useRef<HTMLInputElement>(null);
  // True right after the dialog opens or a quick-cash amount is tapped:
  // the next numpad digit starts a new amount instead of extending it.
  const freshRef = useRef(true);

  /** A numpad key, applied to the amount field. */
  function pressKey(key: NumpadKey) {
    const fresh = freshRef.current;
    freshRef.current = false;
    setAmountText((prev) => {
      const cur = fresh && key !== 'back' ? '' : prev;
      if (key === 'clear') return '';
      if (key === 'back') return cur.slice(0, -1);
      if (key === '.') return cur.includes('.') ? cur : `${cur || '0'}.`;
      // At most two decimals, and no run of leading zeros.
      if (/\.\d{2}$/.test(cur)) return cur;
      if (cur === '0') return key === '00' ? '0' : key;
      if (cur === '' && key === '00') return '0';
      const next = cur + key;
      return /\.\d{3,}$/.test(next) ? next.slice(0, next.indexOf('.') + 3) : next;
    });
    amountRef.current?.focus();
  }
  const symbol = currencySymbol(useAuth().user?.currency);

  // Clear the form on every close, not on a forced remount — ReceiptPanel
  // used to key this component on saleCounter to reset it for the next
  // sale, but bumping that counter in the same render pass as flipping
  // `open` false raced MUI's exit transition: the Dialog would remount
  // fresh with open=true, then immediately receive open=false before ever
  // finishing its enter transition, leaving an invisible, still-clickable
  // Backdrop stuck mid-transition over the whole screen. Resetting fields
  // via this effect instead means the Dialog itself never unmounts, so
  // there's nothing for that race to catch.
  useEffect(() => {
    if (open) return;
    setSplitMode(false);
    setPayments([]);
    setMethod('cash');
    setAmountText('');
    setRefs(EMPTY_REFS);
    setChargeMode(false);
    setSupIdentifier('');
    setSupPassword('');
  }, [open]);

  const labelFor = (code: string) => methods.find((m) => m.code === code)?.name ?? METHOD_LABELS[code] ?? code;

  const applied = payments.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, Math.round((total - applied) * 100) / 100);

  // Single-payment path: an empty field means "tender exactly the total" (cash-drawer shorthand every cashier expects).
  const tendered = amountText === '' ? total : parseFloat(amountText) || 0;
  const singleChangeDue = Math.max(0, Math.round((tendered - total) * 100) / 100);
  const splitChangeDue = Math.max(0, Math.round((applied - total) * 100) / 100);

  const canSubmitSingle = !disabled && !submitting && tendered >= total && total > 0;
  const canSubmitSplit = !disabled && !submitting && payments.length > 0 && applied >= total && total > 0;
  const canSubmit = splitMode ? canSubmitSplit : canSubmitSingle;

  // What a charge would cover: everything still unpaid.
  const chargeAmount = splitMode ? remaining : total;
  const overLimit = !!chargeAccount && chargeAmount > chargeAccount.available + 0.005;
  const canCharge =
    !!chargeAccount &&
    chargeAccount.creditLimit > 0 &&
    chargeAmount > 0 &&
    !overLimit &&
    !disabled &&
    !submitting &&
    (!chargeApprovalRequired || (supIdentifier.trim() !== '' && supPassword !== ''));

  function submitCharge() {
    if (!canCharge) return;
    onCheckout([
      ...(splitMode ? payments : []),
      {
        method: 'charge',
        amount: Math.round(chargeAmount * 100) / 100,
        ...(chargeApprovalRequired ? { approval: { identifier: supIdentifier.trim(), password: supPassword } } : {}),
      },
    ]);
    setSupPassword('');
  }

  function submit() {
    if (!canSubmit) return;
    onCheckout(splitMode ? payments : [{ method, amount: tendered, ...refFields(refs) }]);
  }

  function addPayment() {
    const amount = parseFloat(amountText) || 0;
    if (amount <= 0) return;

    setPayments((prev) => [...prev, { method, amount, ...refFields(refs) }]);
    requestAnimationFrame(() => amountRef.current?.focus());
    setAmountText('');
    setRefs(EMPTY_REFS);
  }

  function removePayment(index: number) {
    setPayments((prev) => prev.filter((_, i) => i !== index));
  }

  function enterSplitMode() {
    if (tendered > 0) {
      setPayments([{ method, amount: tendered, ...refFields(refs) }]);
    }
    setAmountText('');
    setRefs(EMPTY_REFS);
    setSplitMode(true);
  }

  function exitSplitMode() {
    setPayments([]);
    setAmountText('');
    setRefs(EMPTY_REFS);
    setSplitMode(false);
  }

  const short = tendered < total;
  const received = splitMode ? applied : tendered;
  const changeDue = splitMode ? splitChangeDue : singleChangeDue;
  const stillOwed = splitMode ? remaining : Math.max(0, Math.round((total - tendered) * 100) / 100);
  const owing = splitMode ? remaining > 0 : short;

  const summaryRow = (label: string, value: string, tone?: string) => (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', py: 0.5 }}>
      <Typography sx={{ fontSize: 15, color: 'text.secondary' }}>{label}</Typography>
      <Typography sx={{ fontSize: 17, fontWeight: 700, color: tone ?? 'text.primary', ...TABULAR }}>{value}</Typography>
    </Stack>
  );

  return (
    <Dialog
      open={open}
      onClose={submitting ? undefined : onClose}
      maxWidth={false}
      fullWidth
      slotProps={{
        paper: { sx: { width: 'min(900px, calc(100% - 32px))', borderRadius: '20px', overflow: 'hidden' } },
        // Every time it opens, the cursor goes to the amount — autoFocus
        // alone only fires on first mount, and this dialog stays mounted
        // between sales. Selected, so typing replaces whatever is there.
        transition: {
          onEntered: () => {
            freshRef.current = true;
            amountRef.current?.focus();
            amountRef.current?.select();
          },
        },
      }}
    >
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, minHeight: { md: 500 }, overflowY: 'auto' }}>
        {/* Summary — what's owed, what came in, what goes back. */}
        <Box
          sx={{
            width: { md: 340 },
            flexShrink: 0,
            p: 3,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            bgcolor: `color-mix(in srgb, ${POS_ACCENT} 6%, var(--mui-palette-background-paper))`,
            borderRight: { md: '1px solid' },
            borderBottom: { xs: '1px solid', md: 0 },
            borderColor: 'divider',
          }}
        >
          <Typography sx={{ fontSize: 22, fontWeight: 800 }}>Payment</Typography>

          <Box>
            <Typography sx={{ fontSize: 13, fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Total due</Typography>
            <Typography sx={{ fontSize: 44, lineHeight: 1.1, fontWeight: 800, color: POS_ACCENT, letterSpacing: '-0.02em', ...TABULAR }}>
              <Box component="span" sx={{ fontSize: 26, fontWeight: 700, mr: 0.5, opacity: 0.75 }}>
                {symbol}
              </Box>
              {formatMoney(total)}
            </Typography>
          </Box>

          {!chargeMode && (
            <Box sx={{ borderTop: '1px dashed', borderColor: 'divider', pt: 1.5 }}>
              {splitMode && payments.length > 0 && (
                <Stack sx={{ mb: 1 }}>
                  {payments.map((p, i) => (
                    <Stack key={i} direction="row" sx={{ alignItems: 'center', gap: 1, py: 0.25 }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography noWrap sx={{ fontSize: 15, fontWeight: 600 }}>
                          {labelFor(p.method)}
                        </Typography>
                        {(p.reference || p.reference_2 || p.reference_3 || p.reference_4) && (
                          <Typography noWrap sx={{ fontSize: 12, color: 'text.secondary' }}>
                            Ref {[p.reference, p.reference_2, p.reference_3, p.reference_4].filter(Boolean).join(' · ')}
                          </Typography>
                        )}
                      </Box>
                      <Typography sx={{ fontSize: 15, fontWeight: 700, ...TABULAR }}>{formatMoney(p.amount)}</Typography>
                      <Tooltip title="Remove">
                        <IconButton size="small" onClick={() => removePayment(i)} aria-label="Remove payment" sx={{ color: 'text.secondary', '&:hover': { color: 'error.main' } }}>
                          <CloseIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  ))}
                </Stack>
              )}
              {summaryRow(splitMode ? 'Paid so far' : 'Received', formatMoney(received))}
              {owing && summaryRow('Still owed', formatMoney(stillOwed), 'error.main')}
            </Box>
          )}

          {!chargeMode && (
            <Box
              sx={{
                px: 2,
                py: 1.5,
                borderRadius: '14px',
                bgcolor: owing
                  ? 'color-mix(in srgb, var(--mui-palette-error-main) 8%, transparent)'
                  : changeDue > 0
                    ? 'color-mix(in srgb, var(--mui-palette-success-main) 10%, transparent)'
                    : 'background.paper',
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              <Typography sx={{ fontSize: 13, fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Change</Typography>
              <Typography sx={{ fontSize: 34, lineHeight: 1.15, fontWeight: 800, color: changeDue > 0 ? 'success.main' : 'text.primary', ...TABULAR }}>
                {formatMoney(changeDue)}
              </Typography>
            </Box>
          )}

          <Box sx={{ flex: 1 }} />

          {!chargeMode && (
            <Stack spacing={1}>
              <Button
                onClick={() => {
                  if (splitMode) exitSplitMode();
                  else enterSplitMode();
                  // Straight back to the amount, ready for the next payment.
                  freshRef.current = true;
                  requestAnimationFrame(() => amountRef.current?.focus());
                }}
                startIcon={splitMode ? undefined : <CallSplitIcon />}
                sx={{ alignSelf: 'flex-start', color: POS_ACCENT, fontWeight: 700, fontSize: 14, px: 0 }}
              >
                {splitMode ? '← Use a single payment' : 'Split across payment methods'}
              </Button>
              {/* Put whatever is still unpaid on the attached customer's account. */}
              {chargeAccount && chargeAccount.creditLimit > 0 ? (
                <Button
                  fullWidth
                  variant="outlined"
                  disabled={chargeAmount <= 0}
                  onClick={() => setChargeMode(true)}
                  sx={{ textTransform: 'none', fontWeight: 700, fontSize: 14, height: 48, borderRadius: '12px', px: 1.5, justifyContent: 'space-between', bgcolor: 'background.paper' }}
                >
                  <span>Charge {splitMode ? 'the rest' : 'it'} to account</span>
                  <span>{formatMoney(chargeAccount.available)} left</span>
                </Button>
              ) : (
                <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>
                  {chargeAccount
                    ? `${chargeAccount.name} has no credit limit, so this sale can't be charged to their account.`
                    : 'Attach a customer with a credit limit to charge this sale to their account.'}
                </Typography>
              )}
            </Stack>
          )}
        </Box>

        {/* Inputs — how it's paid, and how much. */}
        <Box sx={{ flex: 1, minWidth: 0, p: 3, display: 'flex', flexDirection: 'column', gap: 2.25, position: 'relative' }}>
          <IconButton onClick={onClose} disabled={submitting} aria-label="Close" sx={{ position: 'absolute', top: 14, right: 14 }}>
            <CloseIcon />
          </IconButton>

          {checkoutError && (
            <Alert severity="error" sx={{ mr: 5 }}>
              {checkoutError}
            </Alert>
          )}

          {chargeMode ? (
            <Stack spacing={1.5} sx={{ pr: 5 }}>
              <SectionLabel>Charge to account</SectionLabel>
              {chargeAccount && (
                <Paper variant="outlined" sx={{ p: 1.75, borderRadius: '14px' }}>
                  <Typography sx={{ fontSize: 16, fontWeight: 700 }}>{chargeAccount.name}</Typography>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', mt: 0.5 }}>
                    <Typography variant="body2" color="text.secondary">
                      Owes {formatMoney(chargeAccount.balance)} · limit {formatMoney(chargeAccount.creditLimit)}
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      {formatMoney(chargeAccount.available)} available
                    </Typography>
                  </Stack>
                </Paper>
              )}
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <Typography sx={{ fontSize: 15, fontWeight: 600 }}>Amount to charge</Typography>
                <Typography sx={{ fontSize: 26, fontWeight: 800, ...TABULAR }}>{formatMoney(chargeAmount)}</Typography>
              </Stack>
              {splitMode && payments.length > 0 && (
                <Typography variant="body2" color="text.secondary">
                  After {formatMoney(applied)} paid now.
                </Typography>
              )}
              {overLimit && chargeAccount && (
                <Alert severity="warning">
                  That is over their credit limit — only {formatMoney(chargeAccount.available)} can be charged. Take part of it now first with "Split across payment
                  methods".
                </Alert>
              )}
              {chargeApprovalRequired ? (
                <Stack spacing={1.25} sx={{ p: 1.75, borderRadius: '14px', bgcolor: 'action.hover' }}>
                  <Typography sx={{ fontSize: 15, fontWeight: 700 }}>Supervisor approval</Typography>
                  <TextField label="Supervisor username" value={supIdentifier} onChange={(e) => setSupIdentifier(e.target.value)} autoComplete="off" fullWidth />
                  <TextField
                    label="Supervisor password"
                    type="password"
                    value={supPassword}
                    onChange={(e) => setSupPassword(e.target.value)}
                    autoComplete="new-password"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && canCharge) submitCharge();
                    }}
                    fullWidth
                  />
                </Stack>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  Approval is off for charges (Settings → Security). This is recorded under your name.
                </Typography>
              )}
              <Button onClick={() => setChargeMode(false)} sx={{ alignSelf: 'flex-start', color: POS_ACCENT, fontWeight: 700, px: 0 }}>
                ← Back to paying now
              </Button>
            </Stack>
          ) : (
            <>
              <Box sx={{ pr: 5 }}>
                <SectionLabel>{splitMode ? 'Next payment' : 'Payment method'}</SectionLabel>
                <MethodTiles
                  methods={methods}
                  value={method}
                  onChange={(code) => {
                    setMethod(code);
                    amountRef.current?.focus();
                  }}
                />
              </Box>

              <Box>
                <SectionLabel>{splitMode ? 'Amount' : 'Amount received'}</SectionLabel>
                <TextField
                  type="number"
                  autoFocus
                  fullWidth
                  inputRef={amountRef}
                  value={amountText}
                  onChange={(e) => {
                    freshRef.current = false;
                    setAmountText(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    if (splitMode) {
                      if (amountText) addPayment();
                    } else if (canSubmit) submit();
                  }}
                  placeholder={(splitMode ? remaining : total).toFixed(2)}
                  slotProps={{
                    htmlInput: { min: 0, step: 0.01, style: { textAlign: 'right' } },
                    input: {
                      startAdornment: symbol ? (
                        <InputAdornment position="start">
                          <Typography sx={{ fontSize: 22, fontWeight: 700, color: 'text.secondary' }}>{symbol}</Typography>
                        </InputAdornment>
                      ) : undefined,
                    },
                  }}
                  sx={{
                    '& .MuiOutlinedInput-root': { borderRadius: '14px', height: 64 },
                    '& input': { fontSize: 28, fontWeight: 800, ...TABULAR },
                  }}
                />
                {!splitMode && method === 'cash' && total > 0 && (
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1, mt: 1.25 }}>
                    {[
                      { label: 'Exact', value: total.toFixed(2), exact: true },
                      ...quickCashAmounts(total).map((amt) => ({ label: formatMoney(amt), value: String(amt), exact: false })),
                    ]
                      .map((q) => {
                        const active = amountText !== '' && parseFloat(amountText) === parseFloat(q.value);
                        return (
                          <Button
                            key={q.label}
                            variant="outlined"
                            onClick={() => {
                              setAmountText(q.value);
                              freshRef.current = true;
                              amountRef.current?.focus();
                            }}
                            sx={{
                              height: 52,
                              minWidth: 0,
                              borderRadius: '12px',
                              fontSize: 16,
                              fontWeight: 800,
                              ...TABULAR,
                              color: q.exact || active ? POS_ACCENT : 'text.primary',
                              borderColor: active ? POS_ACCENT : 'divider',
                              borderWidth: active ? 2 : 1,
                              bgcolor: q.exact || active ? `color-mix(in srgb, ${POS_ACCENT} 8%, transparent)` : 'background.paper',
                              '&:hover': { borderColor: POS_ACCENT, bgcolor: `color-mix(in srgb, ${POS_ACCENT} 10%, transparent)` },
                            }}
                          >
                            {q.label}
                          </Button>
                        );
                      })}
                  </Box>
                )}
                <Numpad onKey={pressKey} />
              </Box>

              {method !== 'cash' && (
                <Box>
                  <SectionLabel>Reference nos. (optional)</SectionLabel>
                  <RefInputs refs={refs} onChange={setRef} onEnter={() => (splitMode ? amountText && addPayment() : canSubmit && submit())} />
                </Box>
              )}

              {splitMode && (
                <Button
                  variant="outlined"
                  onClick={addPayment}
                  disabled={!amountText}
                  fullWidth
                  sx={{ borderStyle: 'dashed', height: 48, borderRadius: '14px', fontSize: 15, fontWeight: 700 }}
                >
                  Add payment
                </Button>
              )}
            </>
          )}

          <Box sx={{ flex: 1 }} />

          <Stack direction="row" spacing={1.5}>
            <Button
              onClick={onClose}
              disabled={submitting}
              variant="outlined"
              color="inherit"
              sx={{ height: 56, px: 3, borderRadius: '14px', fontSize: 16, fontWeight: 700, borderColor: 'divider' }}
            >
              Cancel
            </Button>
            <Button
              variant="contained"
              disabled={chargeMode ? !canCharge : !canSubmit}
              onClick={chargeMode ? submitCharge : submit}
              sx={{ flex: 1, height: 56, borderRadius: '14px', fontSize: 18, fontWeight: 800, ...posRaisedButtonSx(POS_ACCENT) }}
            >
              {submitting ? 'Processing…' : chargeMode ? `Charge ${formatMoney(chargeAmount)}` : 'Confirm Payment'}
            </Button>
          </Stack>
        </Box>
      </Box>
    </Dialog>
  );
}
