import { useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '../api/client';
import type { QuotationDetail } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useConfirm } from '../ConfirmDialog';
import { useSnackbar } from '../Snackbar';
import { Modal } from './Modal';
import { formatMoney } from '../pos/format';
import { currencySymbol, formatDate, formatDateTime, taxLineLabel } from '../regional';
import { formatQty, num } from './purchaseOrderUtils';
import { isOpenQuote } from './quotationUtils';
import { QuoteStatusChip } from './QuoteStatusChip';
import { printQuotation } from './printQuotation';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableRow from '@mui/material/TableRow';
import TableCell from '@mui/material/TableCell';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';

interface Props {
  quoteId: number | null;
  onClose: () => void;
  /** Something about the quote changed — the list behind this should refresh. */
  onChanged: () => void;
  onEdit: (quote: QuotationDetail) => void;
  onDuplicate: (quote: QuotationDetail) => void;
}

const tint = (pct: number, color = 'primary') => `color-mix(in srgb, var(--mui-palette-${color}-main) ${pct}%, transparent)`;

function InfoCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Box sx={{ p: 1.75, borderRadius: '12px', border: '1px solid', borderColor: 'divider', minWidth: 0 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1, color: 'text.secondary' }}>
        {icon}
        <Typography variant="caption" sx={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
          {title}
        </Typography>
      </Stack>
      {children}
    </Box>
  );
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1.5, py: 0.25 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 600, textAlign: 'right' }}>
        {value}
      </Typography>
    </Stack>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', py: 0.25 }}>
      <Typography variant={strong ? 'body1' : 'body2'} color={strong ? 'text.primary' : 'text.secondary'} sx={{ fontWeight: strong ? 800 : 400 }}>
        {label}
      </Typography>
      <Typography variant={strong ? 'body1' : 'body2'} sx={{ fontWeight: strong ? 800 : 500, fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </Typography>
    </Stack>
  );
}

export function QuotationDetailModal({ quoteId, onClose, onChanged, onEdit, onDuplicate }: Props) {
  const { user, hasPermission } = useAuth();
  const confirm = useConfirm();
  const notify = useSnackbar();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const tax = taxLineLabel(user?.tax_system);
  const canManage = hasPermission('quotations.manage');

  const [quote, setQuote] = useState<QuotationDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(id: number) {
    setLoading(true);
    setError(null);
    try {
      setQuote(await api.get<QuotationDetail>(`/quotations/${id}`));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load this quotation');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (quoteId !== null) {
      setQuote(null);
      load(quoteId);
    }
  }, [quoteId]);

  async function run(action: 'send' | 'cancel' | 'delete') {
    if (!quote) return;
    const prompts = {
      send: {
        title: `Mark ${quote.quote_number} as sent?`,
        message: 'Use this once the customer has the quotation. It can still be edited, cancelled, or rung up at the POS.',
        label: 'Mark as sent',
      },
      cancel: {
        title: `Cancel ${quote.quote_number}?`,
        message: 'A cancelled quotation stays on record, but it can no longer be edited or rung up at the POS.',
        label: 'Cancel quotation',
      },
      delete: {
        title: `Delete draft ${quote.quote_number}?`,
        message: 'The draft and its items are removed for good.',
        label: 'Delete draft',
      },
    }[action];

    if (!(await confirm(prompts.message, { title: prompts.title, confirmLabel: prompts.label, cancelLabel: 'Go back' }))) return;

    setBusy(action);
    setError(null);
    try {
      if (action === 'delete') {
        await api.del(`/quotations/${quote.id}`);
        notify(`${quote.quote_number} deleted`);
        onChanged();
        onClose();
        return;
      }
      await api.post(`/quotations/${quote.id}/${action}`);
      notify(action === 'send' ? `${quote.quote_number} marked as sent` : `${quote.quote_number} cancelled`);
      onChanged();
      await load(quote.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Could not ${action} this quotation`);
    } finally {
      setBusy(null);
    }
  }

  const open = quote ? isOpenQuote(quote) : false;
  const hasDiscount = quote ? quote.items.some((i) => num(i.discount) > 0) : false;
  const taxTotal = quote ? num(quote.tax_total) : 0;

  return (
    <Modal open={quoteId !== null} title={quote ? `Quotation ${quote.quote_number}` : 'Quotation'} onClose={onClose} maxWidth="lg">
      {!quote ? (
        <Stack sx={{ alignItems: 'center', py: 8 }} spacing={2}>
          {loading ? <CircularProgress size={28} /> : <Alert severity="error">{error ?? 'Not found'}</Alert>}
        </Stack>
      ) : (
        <Stack spacing={2.5}>
          {/* ── Summary header ─────────────────────────────────── */}
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            sx={{
              justifyContent: 'space-between',
              alignItems: { sm: 'center' },
              gap: 2,
              p: 2.25,
              borderRadius: '14px',
              background: `linear-gradient(135deg, ${tint(12)} 0%, ${tint(3)} 100%)`,
            }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                <Typography sx={{ fontWeight: 800, fontSize: 22, letterSpacing: '-0.01em' }}>{quote.quote_number}</Typography>
                <QuoteStatusChip status={quote.status} expired={quote.is_expired} />
              </Stack>
              <Typography variant="body2" sx={{ mt: 0.5, fontWeight: 600 }}>
                {quote.customer_name || 'Walk-in customer'}
              </Typography>
            </Box>
            <Box sx={{ textAlign: { sm: 'right' } }}>
              <Typography variant="caption" color="text.secondary">
                Quoted total
              </Typography>
              <Typography sx={{ fontWeight: 800, fontSize: 26, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                {symbol}
                {formatMoney(num(quote.total))}
              </Typography>
            </Box>
          </Stack>

          {/* ── Where it stands ────────────────────────────────── */}
          {quote.status === 'cancelled' && (
            <Alert severity="error" variant="outlined">
              This quotation was cancelled. It stays on record, but it can no longer be edited or rung up.
            </Alert>
          )}
          {quote.status === 'converted' && (
            <Alert severity="success" variant="outlined">
              Rung up at the POS{quote.converted_at ? ` on ${formatDateTime(quote.converted_at, currency)}` : ''}
              {quote.converted_by_name ? ` by ${quote.converted_by_name}` : ''}
              {quote.sale ? ` as ${quote.sale.invoice_number || quote.sale.transaction_no || `sale #${quote.sale.id}`} (${symbol}${formatMoney(num(quote.sale.total))})` : ''}.
            </Alert>
          )}
          {open && quote.is_expired && (
            <Alert severity="warning" variant="outlined">
              This quotation expired on {formatDate(quote.valid_until, currency)}. Prices may have changed since. Edit it to extend the date, or
              cancel it.
            </Alert>
          )}
          {open && !quote.is_expired && (
            <Alert severity="info" variant="outlined">
              {quote.status === 'draft' ? 'Next step: print or save it as PDF for the customer, then mark it as sent. ' : ''}
              When the customer is ready to buy, the cashier scans the barcode on the printed quote, or taps Quotation at the POS and picks {quote.quote_number}. It goes
              into the cart at these prices.
            </Alert>
          )}

          {/* ── Parties & dates ────────────────────────────────── */}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 1.5 }}>
            <InfoCard icon={<PersonOutlineOutlinedIcon sx={{ fontSize: 17 }} />} title="Quoted to">
              <Typography sx={{ fontWeight: 700 }}>{quote.customer_name || 'Walk-in customer'}</Typography>
              {[quote.customer_phone, quote.customer_email, quote.customer_address].filter(Boolean).map((v) => (
                <Typography key={v} variant="body2" color="text.secondary" sx={{ wordBreak: 'break-word' }}>
                  {v}
                </Typography>
              ))}
              {quote.customer_id && (
                <Typography variant="caption" color="text.secondary">
                  Customer on file. Attached automatically at the POS.
                </Typography>
              )}
            </InfoCard>
            <InfoCard icon={<StorefrontOutlinedIcon sx={{ fontSize: 17 }} />} title="Branch">
              <Typography sx={{ fontWeight: 700 }}>
                {quote.store?.name ?? quote.store_name}
                {quote.store?.code ? (
                  <Typography component="span" variant="body2" color="text.secondary">
                    {' '}
                    ({quote.store.code})
                  </Typography>
                ) : null}
              </Typography>
              {quote.store?.address && (
                <Typography variant="body2" color="text.secondary">
                  {quote.store.address}
                </Typography>
              )}
              {quote.created_by_name && (
                <Typography variant="body2" color="text.secondary">
                  Prepared by {quote.created_by_name}
                </Typography>
              )}
            </InfoCard>
            <InfoCard icon={<EventOutlinedIcon sx={{ fontSize: 17 }} />} title="Dates">
              <Detail label="Quoted" value={formatDate(quote.quote_date, currency)} />
              <Detail
                label="Valid until"
                value={
                  quote.valid_until ? (
                    <Box component="span" sx={{ color: quote.is_expired ? 'error.main' : 'inherit' }}>
                      {formatDate(quote.valid_until, currency)}
                    </Box>
                  ) : (
                    'Not set'
                  )
                }
              />
              <Detail label="Sent" value={quote.sent_at ? formatDate(quote.sent_at, currency) : '—'} />
            </InfoCard>
          </Box>

          {/* ── Items ──────────────────────────────────────────── */}
          <TableContainer sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '12px' }}>
            <Table size="small" sx={{ minWidth: 640 }}>
              <TableHead>
                <TableRow sx={{ '& th': { bgcolor: 'action.hover', fontWeight: 700 } }}>
                  <TableCell sx={{ width: 36 }}>#</TableCell>
                  <TableCell>Product</TableCell>
                  <TableCell align="right">Qty</TableCell>
                  <TableCell align="right">Unit price</TableCell>
                  {hasDiscount && <TableCell align="right">Discount</TableCell>}
                  <TableCell align="right">Amount</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {quote.items.map((item, i) => (
                  <TableRow key={item.id} hover>
                    <TableCell sx={{ color: 'text.secondary' }}>{i + 1}</TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {item.product_name ?? `Product #${item.product_id}`}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {item.product_sku}
                      </Typography>
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {formatQty(item.quantity)} {item.unit_abbreviation ?? ''}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {symbol}
                      {formatMoney(num(item.unit_price))}
                    </TableCell>
                    {hasDiscount && (
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: 'text.secondary' }}>
                        {num(item.discount) > 0 ? `−${symbol}${formatMoney(num(item.discount))}` : '—'}
                      </TableCell>
                    )}
                    <TableCell align="right" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                      {symbol}
                      {formatMoney(num(item.line_total))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>

          <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', gap: 2 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              {quote.notes && (
                <>
                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                    Notes &amp; terms
                  </Typography>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', mt: 0.5 }}>
                    {quote.notes}
                  </Typography>
                </>
              )}
            </Box>
            <Box sx={{ minWidth: 270, p: 1.75, borderRadius: '12px', bgcolor: 'action.hover' }}>
              {num(quote.discount_total) > 0 && (
                <>
                  <TotalRow label="Before discounts" value={`${symbol}${formatMoney(num(quote.total) + num(quote.discount_total))}`} />
                  <TotalRow label="Discounts" value={`−${symbol}${formatMoney(num(quote.discount_total))}`} />
                </>
              )}
              {taxTotal > 0 && (
                <>
                  <TotalRow label={`Net of ${tax}`} value={`${symbol}${formatMoney(num(quote.subtotal))}`} />
                  <TotalRow label={tax} value={`${symbol}${formatMoney(taxTotal)}`} />
                </>
              )}
              <Box sx={{ borderTop: num(quote.discount_total) > 0 || taxTotal > 0 ? '1px solid' : 'none', borderColor: 'divider', mt: 0.75, pt: 0.75 }}>
                <TotalRow label="Total" value={`${symbol}${formatMoney(num(quote.total))}`} strong />
              </Box>
            </Box>
          </Stack>

          {error && <Alert severity="error">{error}</Alert>}

          {/* ── Actions ────────────────────────────────────────── */}
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            sx={{ justifyContent: 'space-between', gap: 1.5, pt: 1.5, borderTop: '1px solid', borderColor: 'divider' }}
          >
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
              <Button variant="outlined" startIcon={<PrintOutlinedIcon />} onClick={() => printQuotation(quote, currency, user?.tax_system)}>
                Print / Save PDF
              </Button>
              {canManage && (
                <Button startIcon={<ContentCopyOutlinedIcon />} onClick={() => onDuplicate(quote)}>
                  Duplicate
                </Button>
              )}
              {canManage && quote.status === 'draft' && (
                <Button color="error" startIcon={<DeleteOutlineOutlinedIcon />} disabled={!!busy} onClick={() => run('delete')}>
                  Delete draft
                </Button>
              )}
            </Stack>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', justifyContent: { md: 'flex-end' } }} useFlexGap>
              {canManage && open && (
                <>
                  <Button color="inherit" disabled={!!busy} onClick={() => run('cancel')}>
                    {busy === 'cancel' ? 'Cancelling…' : 'Cancel quotation'}
                  </Button>
                  <Button variant="outlined" startIcon={<EditOutlinedIcon />} disabled={!!busy} onClick={() => onEdit(quote)}>
                    Edit
                  </Button>
                </>
              )}
              {canManage && quote.status === 'draft' && (
                <Button variant="contained" startIcon={<SendOutlinedIcon />} disabled={!!busy} onClick={() => run('send')}>
                  {busy === 'send' ? 'Saving…' : 'Mark as sent'}
                </Button>
              )}
            </Stack>
          </Stack>
        </Stack>
      )}
    </Modal>
  );
}
