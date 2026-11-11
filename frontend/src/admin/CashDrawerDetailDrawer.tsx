import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Drawer from '@mui/material/Drawer';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import InputAdornment from '@mui/material/InputAdornment';
import CircularProgress from '@mui/material/CircularProgress';
import CloseIcon from '@mui/icons-material/Close';
import { api, ApiError } from '../api/client';
import type { CashMovement, CashSessionRow, CashSessionSummary } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { formatMoney } from '../pos/format';
import { currencySymbol, formatDateTime } from '../regional';
import { DrawerOutcomeBadge } from './CashDrawerBadges';

interface Props {
  session: CashSessionRow | null;
  onClose: () => void;
  /** A movement changed the drawer's Expected — the list behind should refresh. */
  onChanged: () => void;
}

function SectionLabel({ children }: { children: string }) {
  return (
    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', display: 'block', mb: 1 }}>
      {children}
    </Typography>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <Box sx={{ p: 1.25, borderRadius: '12px', bgcolor: 'action.hover', minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
        {label}
      </Typography>
      <Typography sx={{ fontWeight: 800, fontSize: 17, fontVariantNumeric: 'tabular-nums', color }} noWrap>
        {value}
      </Typography>
    </Box>
  );
}

/** One line of the drawer's arithmetic: a sign, a label and an amount. */
function MathLine({ sign, label, value, strong, hint }: { sign?: string; label: string; value: string; strong?: boolean; hint?: ReactNode }) {
  return (
    <Stack direction="row" sx={{ alignItems: 'baseline', py: 0.5, gap: 1 }}>
      <Box sx={{ width: 14, color: 'text.secondary', fontWeight: 700, textAlign: 'center' }}>{sign}</Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: strong ? 800 : 500 }}>
          {label}
        </Typography>
        {hint && (
          <Typography variant="caption" color="text.secondary">
            {hint}
          </Typography>
        )}
      </Box>
      <Typography variant="body2" sx={{ fontWeight: strong ? 800 : 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
        {value}
      </Typography>
    </Stack>
  );
}

function duration(from: string, to: string | null): string {
  const ms = (to ? new Date(to.replace(' ', 'T')) : new Date()).getTime() - new Date(from.replace(' ', 'T')).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const mins = Math.round(ms / 60_000);
  const h = Math.floor(mins / 60);
  return h > 0 ? `${h}h ${mins % 60}m` : `${mins}m`;
}

/**
 * One drawer at a glance: how its cash adds up to Expected, what was
 * counted, the cash moved in and out, and — while it is still open — a
 * place to record petty cash or a change-fund top-up. A closed drawer is
 * already reconciled, so nothing more can be recorded against it.
 */
export function CashDrawerDetailDrawer({ session, onClose, onChanged }: Props) {
  const { user, hasPermission } = useAuth();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const money = (v: string | number | null | undefined) => (v === null || v === undefined ? '—' : `${symbol}${formatMoney(Number(v))}`);
  const canManage = hasPermission('cash-sessions.manage');

  const [summary, setSummary] = useState<CashSessionSummary | null>(null);
  const [movements, setMovements] = useState<CashMovement[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const sessionId = session?.id ?? null;
  const load = useCallback(() => {
    if (sessionId === null) return;
    setLoadError(null);
    Promise.all([api.get<CashSessionSummary>(`/cash-sessions/${sessionId}/summary`), api.get<CashMovement[]>(`/cash-sessions/${sessionId}/movements`)])
      .then(([s, m]) => {
        setSummary(s);
        setMovements(m);
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : 'Could not load this drawer'));
  }, [sessionId]);

  useEffect(() => {
    setSummary(null);
    setMovements(null);
    load();
  }, [load]);

  const s = session;
  const isOpen = s?.status === 'open';
  // Expected is live while the drawer is open; once closed, the figure frozen at close is the one that was reconciled.
  const expected = s ? (isOpen ? (summary?.expected_balance ?? s.expected_balance) : s.expected_balance) : null;
  const diff = s?.difference === null || s?.difference === undefined ? null : Number(s.difference);

  return (
    <Drawer anchor="right" open={session !== null} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 } } } }}>
      {s && (
        <Stack sx={{ height: '100%' }}>
          <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 1, p: 2.25, borderBottom: '1px solid', borderColor: 'divider' }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 800, fontSize: 18, lineHeight: 1.3 }}>
                {s.register_name ?? `Terminal #${s.register_id}`}
                {s.store_name && (
                  <Box component="span" sx={{ color: 'text.secondary', fontWeight: 600 }}>
                    {' '}
                    · {s.store_name}
                  </Box>
                )}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5 }}>
                <DrawerOutcomeBadge status={s.status} difference={s.difference} />
                <Typography variant="caption" color="text.secondary">
                  {s.cashier_name ?? 'Unknown cashier'} · {duration(s.opened_at, s.closed_at)}
                  {isOpen ? ' so far' : ''}
                </Typography>
              </Stack>
            </Box>
            <IconButton size="small" onClick={onClose} aria-label="Close">
              <CloseIcon fontSize="small" />
            </IconButton>
          </Stack>

          <Box sx={{ flex: 1, overflowY: 'auto', p: 2.25 }}>
            <Stack spacing={3}>
              {loadError && <Alert severity="error">{loadError}</Alert>}

              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
                <Stat label={isOpen ? 'Expected now' : 'Expected'} value={money(expected)} />
                <Stat label="Counted" value={isOpen ? 'Not yet' : money(s.closing_balance)} />
                <Stat
                  label={diff !== null && diff < 0 ? 'Short' : diff !== null && diff > 0 ? 'Over' : 'Difference'}
                  value={diff === null ? '—' : diff > 0 ? `+${money(diff)}` : money(diff)}
                  color={diff !== null && diff < 0 ? 'error.main' : diff !== null && diff > 0 ? 'warning.main' : undefined}
                />
              </Box>

              <Box>
                <SectionLabel>{isOpen ? 'What should be in the drawer now' : 'How the drawer added up'}</SectionLabel>
                {summary === null && !loadError ? (
                  <CircularProgress size={20} />
                ) : (
                  summary && (
                    <Box sx={{ px: 1.5, py: 1, border: '1px solid', borderColor: 'divider', borderRadius: '12px' }}>
                      <MathLine label="Opening cash" value={money(s.opening_balance)} />
                      <MathLine sign="+" label="Cash sales" value={money(summary.cash_sales_total)} hint="Cash received, less change given" />
                      {(summary.collections_total ?? 0) > 0 && <MathLine sign="+" label="Account payments" value={money(summary.collections_total)} />}
                      <MathLine sign="+" label="Cash in" value={money(summary.cash_in_total)} />
                      <MathLine sign="−" label="Cash out" value={money(summary.cash_out_total)} />
                      {(summary.cash_refund_total ?? 0) > 0 && <MathLine sign="−" label="Cash refunds" value={money(summary.cash_refund_total)} />}
                      <Box sx={{ borderTop: '1px dashed', borderColor: 'divider', my: 0.5 }} />
                      <MathLine sign="=" label={isOpen ? 'Expected now' : 'Expected'} value={money(expected)} strong />
                      {!isOpen && (
                        <>
                          <MathLine label="Counted by the cashier" value={money(s.closing_balance)} />
                          <MathLine
                            label={diff !== null && diff < 0 ? 'Short' : diff !== null && diff > 0 ? 'Over' : 'Difference'}
                            value={diff === null ? '—' : diff > 0 ? `+${money(diff)}` : money(diff)}
                            strong
                          />
                        </>
                      )}
                    </Box>
                  )
                )}
              </Box>

              <Box>
                <SectionLabel>Shift</SectionLabel>
                <Stack spacing={0.5}>
                  <Typography variant="body2">
                    <Box component="span" sx={{ color: 'text.secondary' }}>Opened </Box>
                    {formatDateTime(s.opened_at, currency)}
                  </Typography>
                  <Typography variant="body2">
                    <Box component="span" sx={{ color: 'text.secondary' }}>Closed </Box>
                    {s.closed_at ? formatDateTime(s.closed_at, currency) : 'Still open'}
                  </Typography>
                  {summary && (
                    <Typography variant="body2">
                      <Box component="span" sx={{ color: 'text.secondary' }}>Voids </Box>
                      {summary.void_count === 0 && summary.cancel_count === 0
                        ? 'None'
                        : `${summary.void_count} item void${summary.void_count === 1 ? '' : 's'} (${money(summary.void_total)}) · ${summary.cancel_count} cancelled sale${summary.cancel_count === 1 ? '' : 's'}`}
                    </Typography>
                  )}
                  {s.notes && (
                    <Typography variant="body2">
                      <Box component="span" sx={{ color: 'text.secondary' }}>Notes </Box>
                      {s.notes}
                    </Typography>
                  )}
                </Stack>
              </Box>

              {canManage && isOpen && (
                <RecordMovementForm
                  sessionId={s.id}
                  symbol={symbol}
                  onRecorded={() => {
                    load();
                    onChanged();
                  }}
                />
              )}

              <Box>
                <SectionLabel>Cash in and out</SectionLabel>
                {movements === null ? (
                  !loadError && <CircularProgress size={20} />
                ) : movements.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    No cash taken out or put in on this drawer.
                  </Typography>
                ) : (
                  <Stack spacing={0.75}>
                    {movements.map((m) => {
                      const isIn = m.type === 'cash_in';
                      return (
                        <Stack key={m.id} direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', p: 1.1, borderRadius: '10px', bgcolor: 'action.hover' }}>
                          <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {m.reason || (isIn ? 'Cash in' : 'Cash out')}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {formatDateTime(m.created_at, currency)}
                              {m.user_name ? ` · ${m.user_name}` : ''}
                            </Typography>
                          </Box>
                          {/* Signed, because a list mixing both directions reads as a running total otherwise. */}
                          <Typography sx={{ fontWeight: 800, color: isIn ? 'success.main' : 'error.main', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                            {isIn ? '+' : '−'}
                            {money(m.amount)}
                          </Typography>
                        </Stack>
                      );
                    })}
                  </Stack>
                )}
              </Box>

              {canManage && !isOpen && (
                <Typography variant="caption" color="text.secondary">
                  This drawer is closed and its count is reconciled, so no more cash can be recorded against it.
                </Typography>
              )}
            </Stack>
          </Box>
        </Stack>
      )}
    </Drawer>
  );
}

/** Petty cash out, or a change-fund top-up in, against a drawer that is still open. */
function RecordMovementForm({ sessionId, symbol, onRecorded }: { sessionId: number; symbol: string; onRecorded: () => void }) {
  const [type, setType] = useState<'cash_in' | 'cash_out'>('cash_out');
  const [amountText, setAmountText] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const amount = parseFloat(amountText);
  const valid = Number.isFinite(amount) && amount > 0;

  async function submit() {
    if (!valid) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.post(`/cash-sessions/${sessionId}/movements`, { type, amount, reason: reason.trim() || undefined });
      setAmountText('');
      setReason('');
      onRecorded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record it');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Box sx={{ p: 1.5, borderRadius: '12px', border: '1px solid', borderColor: 'divider' }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1.25, gap: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>
          Record cash in or out
        </Typography>
        <ToggleButtonGroup size="small" exclusive value={type} onChange={(_e, v) => v && setType(v)}>
          <ToggleButton value="cash_out" sx={{ px: 1.5, textTransform: 'none', fontWeight: 700 }}>
            Cash out
          </ToggleButton>
          <ToggleButton value="cash_in" sx={{ px: 1.5, textTransform: 'none', fontWeight: 700 }}>
            Cash in
          </ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      <Stack direction="row" spacing={1}>
        <TextField
          size="small"
          label="Amount"
          type="number"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          slotProps={{ htmlInput: { min: 0, step: 'any' }, input: { startAdornment: symbol ? <InputAdornment position="start">{symbol}</InputAdornment> : undefined } }}
          sx={{ width: 150 }}
        />
        <TextField
          size="small"
          label="Reason"
          placeholder={type === 'cash_out' ? 'e.g. petty cash, ice delivery' : 'e.g. change fund top-up'}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          sx={{ flex: 1 }}
        />
      </Stack>
      {error && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {error}
        </Alert>
      )}
      <Stack direction="row" sx={{ justifyContent: 'flex-end', mt: 1 }}>
        <Button variant="contained" size="small" disabled={submitting || !valid} onClick={submit}>
          {submitting ? 'Saving…' : `Record ${type === 'cash_out' ? 'cash out' : 'cash in'}`}
        </Button>
      </Stack>
    </Box>
  );
}
