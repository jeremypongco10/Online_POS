import { useState } from 'react';
import { api, ApiError } from '../../api/client';
import type { StockTransferDetail } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { useConfirm } from '../../ConfirmDialog';
import { formatDateTime } from '../../regional';
import { StatusBadge } from '../physicalInventory/piUtils';
import { printStockTransfer } from './printStockTransfer';
import { qty, TRANSFER_STATUS_META } from './transferUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Table from '@mui/material/Table';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableRow from '@mui/material/TableRow';
import TableCell from '@mui/material/TableCell';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import MoveToInboxOutlinedIcon from '@mui/icons-material/MoveToInboxOutlined';

/**
 * One transfer. The sending branch edits, sends or cancels it; once it is
 * in transit the receiving branch enters what actually arrived per line
 * (everything, by default) and receives it.
 */
export function StockTransferDetailView({
  transfer,
  onChange,
  onEdit,
  onBack,
}: {
  transfer: StockTransferDetail;
  onChange: (t: StockTransferDetail) => void;
  onEdit: () => void;
  onBack: () => void;
}) {
  const { user } = useAuth();
  const notify = useSnackbar();
  const confirm = useConfirm();
  const [receiving, setReceiving] = useState(false);
  const [arrived, setArrived] = useState<Record<number, string>>({});
  const [receiveNotes, setReceiveNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const t = transfer;
  const when = (at: string | null) => (at ? formatDateTime(at, user?.currency) : '');

  function startReceiving() {
    setArrived(Object.fromEntries(t.items.map((i) => [i.id, String(i.quantity)])));
    setReceiveNotes('');
    setReceiving(true);
  }

  async function act(action: 'send' | 'cancel' | 'receive') {
    const prompts = {
      send: {
        title: `Send ${t.reference}?`,
        message: `${t.line_count} product${t.line_count === 1 ? '' : 's'} (${qty(t.units)} units) leave ${t.from_store_name}'s stock now and are in transit until ${t.to_store_name} receives them.`,
        label: 'Send now',
      },
      cancel: {
        title: `Cancel ${t.reference}?`,
        message: t.status === 'in_transit' ? `The stock goes back into ${t.from_store_name}'s stock, and ${t.to_store_name} can no longer receive it.` : 'The draft stays on record as cancelled.',
        label: 'Cancel transfer',
      },
      receive: {
        title: `Receive ${t.reference}?`,
        message: `What you entered is added to ${t.to_store_name}'s stock. Anything less than was sent is recorded as a shortage. This can't be undone.`,
        label: 'Receive',
      },
    }[action];
    if (!(await confirm(prompts.message, { title: prompts.title, confirmLabel: prompts.label, cancelLabel: 'Go back' }))) return;

    setBusy(true);
    try {
      const body =
        action === 'receive'
          ? { items: t.items.map((i) => ({ id: i.id, received_quantity: Number(arrived[i.id] ?? i.quantity) })), receive_notes: receiveNotes.trim() || null }
          : undefined;
      const after = await api.post<StockTransferDetail>(`/stock-transfers/${t.id}/${action}`, body);
      const r = after.result;
      notify(
        action === 'send'
          ? `${t.reference} sent to ${t.to_store_name}`
          : action === 'cancel'
            ? `${t.reference} cancelled`
            : r && r.short_lines > 0
              ? `${t.reference} received — ${r.short_lines} line${r.short_lines === 1 ? '' : 's'} short (${qty(r.units_sent - r.units_received)} units)`
              : `${t.reference} received in full`,
        action === 'receive' && r && r.short_lines > 0 ? 'warning' : 'success'
      );
      setReceiving(false);
      onChange(after);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Something went wrong', 'error');
    } finally {
      setBusy(false);
    }
  }

  const received = t.status === 'received';
  const anyShort = received && t.items.some((i) => (i.shortage ?? 0) > 0);
  const invalidArrival = receiving && t.items.some((i) => {
    const v = Number(arrived[i.id]);
    return arrived[i.id] === '' || Number.isNaN(v) || v < 0 || v > i.quantity;
  });

  return (
    <div>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' }, gap: 1.5, mb: 2 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <IconButton onClick={onBack} aria-label="Back" sx={{ mt: 0.25 }}>
            <ArrowBackIcon />
          </IconButton>
          <Box>
            <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
              <Typography sx={{ fontWeight: 800, fontSize: 20 }}>{t.reference}</Typography>
              <StatusBadge {...TRANSFER_STATUS_META[t.status]} />
            </Stack>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {t.from_store_name}
              </Typography>
              <ArrowForwardIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {t.to_store_name}
              </Typography>
            </Stack>
            <Typography variant="caption" color="text.secondary" component="div">
              Prepared {when(t.created_at)}
              {t.created_by_name ? ` by ${t.created_by_name}` : ''}
              {t.sent_at ? ` · sent ${when(t.sent_at)}${t.sent_by_name ? ` by ${t.sent_by_name}` : ''}` : ''}
              {t.received_at ? ` · received ${when(t.received_at)}${t.received_by_name ? ` by ${t.received_by_name}` : ''}` : ''}
              {t.cancelled_at ? ` · cancelled ${when(t.cancelled_at)}${t.cancelled_by_name ? ` by ${t.cancelled_by_name}` : ''}` : ''}
            </Typography>
          </Box>
        </Stack>
        {!receiving && (
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', justifyContent: 'flex-end' }} useFlexGap>
            <Button color="inherit" startIcon={<PrintOutlinedIcon />} onClick={() => printStockTransfer(t, user?.currency)}>
              Print
            </Button>
            {t.can_send && (t.status === 'draft' || t.status === 'in_transit') && (
              <Button color="inherit" onClick={() => act('cancel')} disabled={busy}>
                Cancel transfer
              </Button>
            )}
            {t.can_send && t.status === 'draft' && (
              <>
                <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={onEdit} disabled={busy}>
                  Edit
                </Button>
                <Button variant="contained" startIcon={<LocalShippingOutlinedIcon />} onClick={() => act('send')} disabled={busy}>
                  Send
                </Button>
              </>
            )}
            {t.can_receive && t.status === 'in_transit' && (
              <Button variant="contained" startIcon={<MoveToInboxOutlinedIcon />} onClick={startReceiving} disabled={busy}>
                Receive
              </Button>
            )}
          </Stack>
        )}
      </Stack>

      {t.status === 'in_transit' && !t.can_receive && (
        <Alert severity="info" sx={{ mb: 2 }}>
          In transit — waiting for {t.to_store_name} to receive it.
        </Alert>
      )}
      {receiving && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Count what arrived and change any line that came up short. Lines you leave as they are are received in full.
        </Alert>
      )}
      {t.notes && (
        <Typography variant="body2" sx={{ mb: 1.5 }}>
          <b>Notes:</b> {t.notes}
        </Typography>
      )}
      {t.receive_notes && (
        <Typography variant="body2" sx={{ mb: 1.5 }}>
          <b>Receiving notes:</b> {t.receive_notes}
        </Typography>
      )}

      <Paper variant="outlined" sx={{ borderRadius: '14px', overflow: 'hidden', mb: 2 }}>
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Product</TableCell>
                {t.status === 'draft' && <TableCell align="right">At {t.from_store_name}</TableCell>}
                <TableCell align="right">Sent</TableCell>
                {(received || receiving) && (
                  <TableCell align="right" sx={{ width: receiving ? 150 : undefined }}>
                    Received
                  </TableCell>
                )}
                {anyShort && <TableCell align="right">Short</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {t.items.map((i) => {
                const value = arrived[i.id] ?? '';
                const bad = receiving && (value === '' || Number.isNaN(Number(value)) || Number(value) > i.quantity);
                return (
                  <TableRow key={i.id}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {i.product_name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {i.sku}
                      </Typography>
                    </TableCell>
                    {t.status === 'draft' && (
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: (i.available_at_source ?? 0) < i.quantity ? 'error.main' : undefined }}>
                        {qty(i.available_at_source)}
                      </TableCell>
                    )}
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {qty(i.quantity)} {i.unit ?? ''}
                    </TableCell>
                    {receiving && (
                      <TableCell align="right">
                        <TextField
                          size="small"
                          value={value}
                          error={bad}
                          helperText={Number(value) > i.quantity ? `Max ${qty(i.quantity)}` : undefined}
                          onChange={(e) => setArrived((prev) => ({ ...prev, [i.id]: e.target.value.replace(/[^0-9.]/g, '') }))}
                          slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' }, 'aria-label': `Received of ${i.product_name}` } }}
                        />
                      </TableCell>
                    )}
                    {received && (
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {qty(i.received_quantity)}
                      </TableCell>
                    )}
                    {anyShort && (
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: (i.shortage ?? 0) > 0 ? 'error.main' : 'text.secondary', fontWeight: (i.shortage ?? 0) > 0 ? 700 : 400 }}>
                        {(i.shortage ?? 0) > 0 ? qty(i.shortage) : '—'}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
        <Stack direction="row" sx={{ justifyContent: 'space-between', px: 2, py: 1.25, borderTop: 1, borderColor: 'divider', bgcolor: 'action.hover' }}>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {t.line_count} product{t.line_count === 1 ? '' : 's'}
          </Typography>
          <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            {qty(t.units)} sent{received ? ` · ${qty(t.units_received)} received` : ''}
          </Typography>
        </Stack>
      </Paper>

      {receiving && (
        <>
          <TextField
            label="Receiving notes"
            fullWidth
            value={receiveNotes}
            onChange={(e) => setReceiveNotes(e.target.value.slice(0, 255))}
            placeholder="e.g. One box damaged"
            sx={{ mb: 2 }}
          />
          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={() => setReceiving(false)} disabled={busy}>
              Back
            </Button>
            <Button variant="contained" startIcon={<MoveToInboxOutlinedIcon />} onClick={() => act('receive')} disabled={busy || invalidArrival}>
              {busy ? 'Receiving…' : 'Confirm receipt'}
            </Button>
          </Stack>
        </>
      )}
    </div>
  );
}
