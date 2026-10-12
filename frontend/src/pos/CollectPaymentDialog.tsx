import { useEffect, useState } from 'react';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import { api, ApiError } from '../api/client';
import type { PaymentMethodOption } from '../api/types';
import { formatMoney, posRaisedButtonSx } from './format';
import type { ChargeAccount } from './PaymentPanel';

interface Props {
  account: ChargeAccount | null;
  open: boolean;
  cashSessionId: number | null;
  methods: PaymentMethodOption[];
  onClose: () => void;
  /** Paid — the new balance, so the POS can update what it shows. */
  onPaid: (balance: number, paid: number) => void;
}

/**
 * The customer pays toward their utang at the register. Cash goes into
 * this cashier's drawer (it shows as Utang Collected when they close);
 * GCash and other methods are recorded with their reference.
 */
export function CollectPaymentDialog({ account, open, cashSessionId, methods, onClose, onPaid }: Props) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmount('');
    setMethod('cash');
    setReference('');
    setError(null);
  }, [open]);

  const value = parseFloat(amount);
  const valid = !!account && Number.isFinite(value) && value > 0 && value <= account.balance + 0.005 && cashSessionId !== null;

  async function submit() {
    if (!account || !valid) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ balance: number; paid: number }>(`/customers/${account.customerId}/payments`, {
        amount: value,
        method,
        reference: reference.trim() || undefined,
        cash_session_id: cashSessionId,
      });
      onPaid(res.balance, res.paid);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record the payment');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open && !!account} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        Receive account payment
        <IconButton size="small" onClick={onClose} disabled={busy} aria-label="Close">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        {account && (
          <Stack spacing={1.75}>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Typography variant="body2" color="text.secondary">
                {account.name} owes
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 800, color: 'warning.main' }}>
                {formatMoney(account.balance)}
              </Typography>
            </Stack>
            <TextField
              label="Amount paid"
              type="number"
              autoFocus
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              error={Number.isFinite(value) && value > account.balance + 0.005}
              helperText={Number.isFinite(value) && value > account.balance + 0.005 ? 'More than they owe' : ' '}
              slotProps={{ htmlInput: { min: 0, step: 0.01 } }}
              fullWidth
            />
            <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', mt: -1 }} useFlexGap>
              <Chip label={`All ${formatMoney(account.balance)}`} size="small" clickable onClick={() => setAmount(account.balance.toFixed(2))} sx={{ fontWeight: 700 }} />
              {[100, 200, 500].filter((v) => v < account.balance).map((v) => (
                <Chip key={v} label={formatMoney(v)} size="small" variant="outlined" clickable onClick={() => setAmount(String(v))} sx={{ fontWeight: 700 }} />
              ))}
            </Stack>
            <TextField select label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)} fullWidth slotProps={{ select: { native: true } }}>
              {(methods.length ? methods : [{ id: 0, code: 'cash', name: 'Cash', is_active: 1 }]).map((m) => (
                <option key={m.code} value={m.code}>
                  {m.name}
                </option>
              ))}
            </TextField>
            {method !== 'cash' && <TextField label="Reference" value={reference} onChange={(e) => setReference(e.target.value)} fullWidth />}
            {method === 'cash' && (
              <Typography variant="caption" color="text.secondary">
                Goes into your drawer. It shows as "Account Payments" when you close.
              </Typography>
            )}
            {error && <Alert severity="error">{error}</Alert>}
            <Button
              variant="contained"
              disabled={!valid || busy}
              onClick={submit}
              sx={(theme) => posRaisedButtonSx(theme.palette.primary.main)}
            >
              {busy ? 'Saving…' : `Receive ${Number.isFinite(value) && value > 0 ? formatMoney(value) : 'payment'}`}
            </Button>
          </Stack>
        )}
      </DialogContent>
    </Dialog>
  );
}
