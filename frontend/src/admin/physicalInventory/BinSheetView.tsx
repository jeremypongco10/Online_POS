import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type { PhysicalInventoryBinDetail, PhysicalInventoryLine } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useSnackbar } from '../../Snackbar';
import { useConfirm } from '../../ConfirmDialog';
import { Modal } from '../Modal';
import { formatDateTime } from '../../regional';
import { printCountSheet } from './printPhysicalInventory';
import { BIN_STATUS_META, qtyLabel, StatusBadge } from './piUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Table from '@mui/material/Table';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableRow from '@mui/material/TableRow';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import RestoreOutlinedIcon from '@mui/icons-material/RestoreOutlined';
import QrCodeScannerOutlinedIcon from '@mui/icons-material/QrCodeScannerOutlined';

interface Props {
  sheet: PhysicalInventoryBinDetail;
  storeName: string | null;
  onChange: (sheet: PhysicalInventoryBinDetail) => void;
  onBack: () => void;
}

/**
 * One bin's count sheet. While the bin is open the counter scans each item
 * and enters how many — each entry a numbered line — and can fix or strike
 * out their own lines, then closes the bin. Once closed, only a supervisor
 * (inventory.adjust) can change it: a correction goes beside the counted
 * figure as the audited quantity, a missed item is added as an audit line,
 * and the bin can be reopened.
 */
export function BinSheetView({ sheet, storeName, onChange, onBack }: Props) {
  const { user, hasPermission } = useAuth();
  const notify = useSnackbar();
  const confirm = useConfirm();
  const currency = user?.currency;
  const isAuditor = hasPermission('inventory.adjust');
  const counting = sheet.count_status === 'in_progress';
  const open = sheet.status === 'open';
  const canEdit = counting && (open || isAuditor);
  const auditMode = counting && !open && isAuditor;
  const showAudited = !open || sheet.lines.some((l) => l.audited_quantity !== null || l.counted_quantity === null);

  const [code, setCode] = useState('');
  const [qty, setQty] = useState('1');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<PhysicalInventoryLine | null>(null);
  const codeRef = useRef<HTMLInputElement | null>(null);
  const qtyRef = useRef<HTMLInputElement | null>(null);
  const base = `/physical-inventories/${sheet.physical_inventory_id}`;

  useEffect(() => {
    if (canEdit) codeRef.current?.focus();
  }, [canEdit, sheet.status]);

  async function run(promise: Promise<PhysicalInventoryBinDetail>, success?: string) {
    setBusy(true);
    try {
      const next = await promise;
      onChange(next);
      if (success) notify(success);
      return true;
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Something went wrong', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addLine() {
    const c = code.trim();
    const q = Number(qty);
    if (!c) return codeRef.current?.focus();
    if (!(q > 0)) {
      notify('Enter a quantity above zero', 'warning');
      return qtyRef.current?.focus();
    }
    const ok = await run(api.post<PhysicalInventoryBinDetail>(`${base}/bins/${sheet.count_bin_id}/lines`, { code: c, quantity: q }));
    if (ok) {
      setCode('');
      setQty('1');
    }
    codeRef.current?.focus();
  }

  async function closeBin() {
    if (
      !(await confirm(`Bin ${sheet.code} will be closed with ${sheet.line_count} line${sheet.line_count === 1 ? '' : 's'}. After that only a supervisor can change it.`, {
        title: `Close bin ${sheet.code}?`,
        confirmLabel: 'Close bin',
        cancelLabel: 'Keep counting',
      }))
    )
      return;
    await run(api.post<PhysicalInventoryBinDetail>(`${base}/bins/${sheet.count_bin_id}/close`), `Bin ${sheet.code} closed`);
  }

  async function reopenBin() {
    if (!(await confirm(`Bin ${sheet.code} will open for counting again.`, { title: `Reopen bin ${sheet.code}?`, confirmLabel: 'Reopen', cancelLabel: 'Go back' }))) return;
    await run(api.post<PhysicalInventoryBinDetail>(`${base}/bins/${sheet.count_bin_id}/reopen`), `Bin ${sheet.code} reopened`);
  }

  function setRemoved(line: PhysicalInventoryLine, removed: boolean) {
    run(
      removed ? api.del<PhysicalInventoryBinDetail>(`${base}/lines/${line.id}`) : api.post<PhysicalInventoryBinDetail>(`${base}/lines/${line.id}/restore`),
      removed ? `Line ${line.line_no} removed` : `Line ${line.line_no} restored`
    );
  }

  const statusMeta = BIN_STATUS_META[sheet.status];

  return (
    <div>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' }, gap: 1.5, mb: 2 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <IconButton onClick={onBack} aria-label="Back" sx={{ mt: 0.25 }}>
            <ArrowBackIcon />
          </IconButton>
          <Box>
            <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
              <Typography sx={{ fontWeight: 900, fontSize: 24, fontFamily: 'monospace' }}>{sheet.code}</Typography>
              <StatusBadge {...statusMeta} />
            </Stack>
            <Typography variant="body2" color="text.secondary">
              {[sheet.reference, sheet.description, `${sheet.line_count} line${sheet.line_count === 1 ? '' : 's'} · ${qtyLabel(sheet.units)} units`].filter(Boolean).join(' · ')}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {sheet.opened_at && `Opened ${formatDateTime(sheet.opened_at, currency)}${sheet.opened_by_name ? ` by ${sheet.opened_by_name}` : ''}`}
              {sheet.closed_at && !open && ` · Closed ${formatDateTime(sheet.closed_at, currency)}${sheet.closed_by_name ? ` by ${sheet.closed_by_name}` : ''}`}
              {sheet.reopened_at && ` · Reopened ${formatDateTime(sheet.reopened_at, currency)}${sheet.reopened_by_name ? ` by ${sheet.reopened_by_name}` : ''}`}
            </Typography>
          </Box>
        </Stack>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
          <Button variant="outlined" startIcon={<PrintOutlinedIcon />} onClick={() => printCountSheet(sheet, storeName, currency)}>
            Print sheet
          </Button>
          {counting && !open && isAuditor && (
            <Button variant="outlined" startIcon={<LockOpenOutlinedIcon />} onClick={reopenBin} disabled={busy}>
              Reopen
            </Button>
          )}
          {counting && open && (
            <Button variant="contained" color="success" startIcon={<LockOutlinedIcon />} onClick={closeBin} disabled={busy}>
              Close bin
            </Button>
          )}
        </Stack>
      </Stack>

      {canEdit && (
        <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: '14px', borderColor: auditMode ? 'warning.main' : 'primary.main' }}>
          <Typography variant="body2" sx={{ fontWeight: 700, mb: 1.25 }}>
            {auditMode ? 'Add a missed item (audit line)' : 'Scan an item, enter how many, press Enter'}
          </Typography>
          <Stack
            component="form"
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{ alignItems: { sm: 'flex-start' } }}
            onSubmit={(e) => {
              e.preventDefault();
              addLine();
            }}
          >
            <TextField
              inputRef={codeRef}
              label="Barcode or SKU"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                // A scanner sends Enter after the code: move on to the quantity.
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (code.trim()) {
                    qtyRef.current?.focus();
                    qtyRef.current?.select();
                  }
                }
              }}
              autoComplete="off"
              sx={{ flex: 1, minWidth: 0 }}
              slotProps={{ input: { startAdornment: <QrCodeScannerOutlinedIcon fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} /> } }}
            />
            <TextField
              inputRef={qtyRef}
              label="Quantity"
              type="number"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              sx={{ width: { xs: '100%', sm: 140 } }}
              slotProps={{ htmlInput: { min: 0, step: 'any', inputMode: 'decimal' } }}
            />
            <Button type="submit" variant="contained" disabled={busy || !code.trim()} sx={{ height: 56, minWidth: 110 }}>
              Add
            </Button>
          </Stack>
        </Paper>
      )}

      {!counting && (
        <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>
          This count is {sheet.count_status === 'completed' ? 'completed' : 'cancelled'}, so the sheet can no longer change.
        </Alert>
      )}
      {counting && !open && !isAuditor && (
        <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>
          This bin is closed. Ask a supervisor if anything needs correcting.
        </Alert>
      )}

      <TableContainer component={Paper} variant="outlined" sx={{ borderRadius: '14px' }}>
        <Table size="small" sx={{ minWidth: 640 }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 48 }}>#</TableCell>
              <TableCell>Item</TableCell>
              <TableCell align="right" sx={{ width: 100 }}>
                Counted
              </TableCell>
              {showAudited && (
                <TableCell align="right" sx={{ width: 100 }}>
                  Audited
                </TableCell>
              )}
              <TableCell sx={{ width: 170 }}>By</TableCell>
              {canEdit && <TableCell sx={{ width: 96 }} />}
            </TableRow>
          </TableHead>
          <TableBody>
            {sheet.lines.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>
                  {open ? 'Nothing counted in this bin yet. Scan the first item.' : 'This bin was closed with nothing in it.'}
                </TableCell>
              </TableRow>
            ) : (
              [...sheet.lines].reverse().map((l) => {
                const struck = l.is_removed ? { textDecoration: 'line-through', color: 'text.disabled' } : {};
                return (
                  <TableRow key={l.id} hover>
                    <TableCell sx={{ color: 'text.secondary', ...struck }}>{l.line_no}</TableCell>
                    <TableCell sx={struck}>
                      <Typography variant="body2" sx={{ fontWeight: 600, ...struck }}>
                        {l.product_name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {[l.sku, l.barcode && l.barcode !== l.sku ? l.barcode : null].filter(Boolean).join(' · ')}
                        {l.is_removed && ' · removed'}
                      </Typography>
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: l.audited_quantity === null ? 700 : 400, ...struck }}>
                      {l.counted_quantity === null ? (
                        <Typography variant="caption" color="warning.main">
                          audit line
                        </Typography>
                      ) : (
                        `${qtyLabel(l.counted_quantity, l.unit_decimal_places)}${l.unit ? ` ${l.unit}` : ''}`
                      )}
                    </TableCell>
                    {showAudited && (
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: 'warning.main', ...struck }}>
                        {l.audited_quantity !== null ? qtyLabel(l.audited_quantity, l.unit_decimal_places) : ''}
                      </TableCell>
                    )}
                    <TableCell>
                      <Typography variant="caption" sx={{ display: 'block' }}>
                        {l.counted_by_name ?? l.audited_by_name ?? ''}
                      </Typography>
                      {l.audited_by_name && l.counted_by_name && (
                        <Typography variant="caption" color="warning.main">
                          audited · {l.audited_by_name}
                        </Typography>
                      )}
                    </TableCell>
                    {canEdit && (
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        {!l.is_removed && (
                          <Tooltip title={open ? 'Change quantity' : 'Correct (audited quantity)'}>
                            <IconButton size="small" onClick={() => setEditing(l)} disabled={busy}>
                              <EditOutlinedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        <Tooltip title={l.is_removed ? 'Restore' : 'Remove'}>
                          <IconButton size="small" onClick={() => setRemoved(l, !l.is_removed)} disabled={busy}>
                            {l.is_removed ? <RestoreOutlinedIcon fontSize="small" /> : <DeleteOutlineOutlinedIcon fontSize="small" />}
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <EditLineDialog
        line={editing}
        auditing={!open}
        onClose={() => setEditing(null)}
        onSave={async (quantity) => {
          if (!editing) return;
          const ok = await run(api.put<PhysicalInventoryBinDetail>(`${base}/lines/${editing.id}`, { quantity }), `Line ${editing.line_no} updated`);
          if (ok) setEditing(null);
        }}
      />
    </div>
  );
}

function EditLineDialog({
  line,
  auditing,
  onClose,
  onSave,
}: {
  line: PhysicalInventoryLine | null;
  auditing: boolean;
  onClose: () => void;
  onSave: (quantity: number | null) => void;
}) {
  const [value, setValue] = useState('');
  useEffect(() => {
    if (line) setValue(String(auditing ? (line.audited_quantity ?? line.counted_quantity ?? '') : (line.counted_quantity ?? '')));
  }, [line, auditing]);

  return (
    <Modal open={!!line} title={line ? `Line ${line.line_no} · ${line.product_name}` : ''} onClose={onClose} compact>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSave(value.trim() === '' ? null : Number(value));
        }}
      >
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          {auditing && line?.counted_quantity !== null && line?.counted_quantity !== undefined && (
            <Alert severity="info" variant="outlined">
              Counted: <b>{qtyLabel(line.counted_quantity, line.unit_decimal_places)}</b>. Your figure is kept beside it as the audited quantity — the counted one never changes.
            </Alert>
          )}
          <TextField
            label={auditing ? 'Audited quantity' : 'Quantity'}
            type="number"
            autoFocus
            fullWidth
            value={value}
            onChange={(e) => setValue(e.target.value)}
            slotProps={{ htmlInput: { min: 0, step: 'any', inputMode: 'decimal' } }}
            helperText={auditing && line?.counted_quantity !== null ? 'Leave it empty to take the correction off.' : undefined}
          />
          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="contained">
              Save
            </Button>
          </Stack>
        </Stack>
      </form>
    </Modal>
  );
}
