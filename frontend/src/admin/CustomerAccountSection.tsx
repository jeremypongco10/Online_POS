import { useCallback, useEffect, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import LinearProgress from '@mui/material/LinearProgress';
import CircularProgress from '@mui/material/CircularProgress';
import InputAdornment from '@mui/material/InputAdornment';
import { api, ApiError } from '../api/client';
import type { CustomerAccount, PaymentMethodOption } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { formatMoney } from '../pos/format';
import { currencySymbol, formatDateTime } from '../regional';

interface Props {
  customerId: number;
  /** Payments or a new limit changed the balance — the list behind should refresh. */
  onChanged: () => void;
}

const AGE_LABELS: { key: 'current' | 'days_31_60' | 'days_61_90' | 'over_90'; label: string; css: string }[] = [
  { key: 'current', label: '0–30 days', css: 'var(--mui-palette-success-main)' },
  { key: 'days_31_60', label: '31–60', css: 'var(--mui-palette-info-main)' },
  { key: 'days_61_90', label: '61–90', css: 'var(--mui-palette-warning-main)' },
  { key: 'over_90', label: '90+', css: 'var(--mui-palette-error-main)' },
];

/**
 * A customer's utang: what they owe against their limit, how old it is, a
 * place to record a payment that came in (GCash, bank, cash at the office),
 * and every charge and payment. Cash taken at a register is recorded there
 * instead, so it lands in that cashier's drawer.
 */
export function CustomerAccountSection({ customerId, onChanged }: Props) {
  const { user, hasPermission } = useAuth();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const money = (v: number | string) => `${symbol}${formatMoney(typeof v === 'number' ? v : parseFloat(v) || 0)}`;

  const [account, setAccount] = useState<CustomerAccount | null>(null);
  const [methods, setMethods] = useState<PaymentMethodOption[]>([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [limitText, setLimitText] = useState('');
  const [busy, setBusy] = useState<'pay' | 'limit' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const canCollect = hasPermission('credit.collect');
  const canSetLimit = hasPermission('credit.approve');

  const load = useCallback(() => {
    api
      .get<CustomerAccount>(`/customers/${customerId}/account`)
      .then((a) => {
        setAccount(a);
        setLimitText(String(a.credit_limit));
      })
      .catch(() => setAccount(null));
  }, [customerId]);

  useEffect(() => {
    setAccount(null);
    setAmount('');
    setReference('');
    setError(null);
    setSaved(null);
    load();
    api
      .get<PaymentMethodOption[]>('/payment-methods?is_active=1&per_page=50')
      .then(setMethods)
      .catch(() => setMethods([]));
  }, [customerId, load]);

  async function recordPayment() {
    const value = parseFloat(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Enter the amount paid.');
      return;
    }
    setBusy('pay');
    setError(null);
    setSaved(null);
    try {
      await api.post(`/customers/${customerId}/payments`, { amount: value, method, reference: reference.trim() || undefined });
      setAmount('');
      setReference('');
      setSaved(`${money(value)} payment recorded`);
      load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record the payment');
    } finally {
      setBusy(null);
    }
  }

  async function saveLimit() {
    const value = parseFloat(limitText);
    if (!Number.isFinite(value) || value < 0) {
      setError('Enter a credit limit of zero or more.');
      return;
    }
    setBusy('limit');
    setError(null);
    setSaved(null);
    try {
      await api.put(`/customers/${customerId}`, { credit_limit: value });
      setSaved(value > 0 ? `Credit limit set to ${money(value)}` : 'Charging to account turned off for this customer');
      load();
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the credit limit');
    } finally {
      setBusy(null);
    }
  }

  if (!account) return <CircularProgress size={20} />;

  const usedPct = account.credit_limit > 0 ? Math.min(100, (account.balance / account.credit_limit) * 100) : 0;
  const methodName = (code: string | null) => (code ? (methods.find((m) => m.code === code)?.name ?? code) : '');

  return (
    <Stack spacing={1.5}>
      <Box sx={{ p: 1.75, borderRadius: '14px', border: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <Box>
            <Typography variant="caption" color="text.secondary">
              Owes
            </Typography>
            <Typography sx={{ fontWeight: 800, fontSize: 28, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums', color: account.balance > 0 ? 'warning.main' : 'text.primary' }}>
              {money(account.balance)}
            </Typography>
          </Box>
          <Box sx={{ textAlign: 'right' }}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {account.credit_limit > 0 ? `of ${money(account.credit_limit)} limit` : 'No credit limit'}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {account.credit_limit > 0 ? `${money(account.available)} available` : 'Charging is off'}
            </Typography>
          </Box>
        </Stack>
        {account.credit_limit > 0 && (
          <LinearProgress
            variant="determinate"
            value={usedPct}
            color={usedPct >= 90 ? 'error' : usedPct >= 70 ? 'warning' : 'primary'}
            sx={{ mt: 1.25, height: 7, borderRadius: 999 }}
          />
        )}
        {account.balance > 0 && (
          <Stack direction="row" spacing={0.75} sx={{ mt: 1.25, flexWrap: 'wrap' }} useFlexGap>
            {AGE_LABELS.filter((a) => account.aging[a.key] > 0).map((a) => (
              <Box
                key={a.key}
                sx={{ px: 1, py: 0.25, borderRadius: 999, fontSize: 12, fontWeight: 700, color: a.css, bgcolor: `color-mix(in srgb, ${a.css} 12%, transparent)` }}
              >
                {a.label}: {money(account.aging[a.key])}
              </Box>
            ))}
          </Stack>
        )}
      </Box>

      {canCollect && account.balance > 0 && (
        <Box sx={{ p: 1.5, borderRadius: '12px', border: '1px solid', borderColor: 'divider' }}>
          <Typography variant="body2" sx={{ fontWeight: 700, mb: 1 }}>
            Record a payment
          </Typography>
          <Stack direction="row" spacing={1}>
            <TextField
              size="small"
              label="Amount"
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              slotProps={{ htmlInput: { min: 0, step: 'any' }, input: { startAdornment: symbol ? <InputAdornment position="start">{symbol}</InputAdornment> : undefined } }}
              sx={{ flex: 1 }}
            />
            <TextField select size="small" label="Paid by" value={method} onChange={(e) => setMethod(e.target.value)} sx={{ width: 140 }}>
              {(methods.length ? methods : [{ id: 0, code: 'cash', name: 'Cash', is_active: 1 }]).map((m) => (
                <MenuItem key={m.code} value={m.code}>
                  {m.name}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
          <TextField size="small" fullWidth label="Reference (optional)" placeholder="GCash ref, OR number…" value={reference} onChange={(e) => setReference(e.target.value)} sx={{ mt: 1 }} />
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 1 }}>
            <Button size="small" onClick={() => setAmount(String(account.balance))}>
              Pay all {money(account.balance)}
            </Button>
            <Button variant="contained" size="small" disabled={busy !== null || !amount} onClick={recordPayment}>
              {busy === 'pay' ? 'Saving…' : 'Record payment'}
            </Button>
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
            Cash handed over at a register? Take it there instead, so it lands in that drawer.
          </Typography>
        </Box>
      )}

      {canSetLimit && (
        <Box>
          {/* Label and hint sit outside the row, so the button lines up with the input itself. */}
          <Typography component="label" htmlFor="credit-limit" variant="body2" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
            Credit limit
          </Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'stretch' }}>
            <TextField
              id="credit-limit"
              size="small"
              type="number"
              value={limitText}
              onChange={(e) => setLimitText(e.target.value)}
              slotProps={{ htmlInput: { min: 0, step: 'any' }, input: { startAdornment: symbol ? <InputAdornment position="start">{symbol}</InputAdornment> : undefined } }}
              sx={{ flex: 1 }}
            />
            <Button variant="outlined" disabled={busy !== null || parseFloat(limitText) === account.credit_limit} onClick={saveLimit} sx={{ minWidth: 80 }}>
              {busy === 'limit' ? 'Saving…' : 'Save'}
            </Button>
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
            0 means this customer cannot charge to their account.
          </Typography>
        </Box>
      )}

      {error && <Alert severity="error">{error}</Alert>}
      {saved && <Alert severity="success">{saved}</Alert>}

      {account.entries.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No charges yet.
        </Typography>
      ) : (
        <Stack spacing={0.75}>
          {account.entries.map((e) => {
            const amt = parseFloat(e.amount);
            const isCharge = amt > 0;
            return (
              <Stack key={e.id} direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', p: 1.1, borderRadius: '10px', bgcolor: 'action.hover' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {isCharge ? `Charged · ${e.invoice_number ?? 'sale'}` : `Paid${e.method ? ` by ${methodName(e.method)}` : ''}${e.reference ? ` · ${e.reference}` : ''}`}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {formatDateTime(e.created_at, currency)}
                    {e.store_name ? ` · ${e.store_name}` : ''}
                    {e.created_by_name ? ` · ${e.created_by_name}` : ''}
                    {e.approved_by_name ? ` · approved by ${e.approved_by_name}` : ''}
                  </Typography>
                </Box>
                <Box sx={{ textAlign: 'right' }}>
                  <Typography sx={{ fontWeight: 800, color: isCharge ? 'warning.main' : 'success.main', fontVariantNumeric: 'tabular-nums' }}>
                    {isCharge ? '+' : '−'}
                    {money(Math.abs(amt))}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    → {money(e.balance_after)}
                  </Typography>
                </Box>
              </Stack>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}
