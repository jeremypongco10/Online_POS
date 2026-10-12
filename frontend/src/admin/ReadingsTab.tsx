import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { MissingZ, Reading, Register, Store, ZReading } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useConfirm } from '../ConfirmDialog';
import { useSnackbar } from '../Snackbar';
import { useList } from './useList';
import { DataTable, type Column } from './DataTable';
import { ListToolbar } from './ListToolbar';
import { InlineSelectFilter } from './InlineSelectFilter';
import { Modal } from './Modal';
import { ReadingBody } from './ReadingBody';
import { SearchableSelect } from './SearchableSelect';
import { formatMoney } from '../pos/format';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';

/**
 * Settings for the register-close paperwork BIR expects: an X-reading
 * that looks at a terminal's figures without closing anything, and a
 * Z-reading that closes the period, is kept permanently, and advances
 * that terminal's Z counter.
 *
 * The two are printed from the same layout on purpose — a Z that looked
 * different from the X taken a minute earlier would invite the question
 * of which one is the machine's real position. Only the banner, the
 * counter and the permanence differ.
 */
export function ReadingsTab() {
  const { user, hasPermission } = useAuth();
  const canGenerate = hasPermission('readings.manage');
  const confirm = useConfirm();
  const notify = useSnackbar();

  const [registers, setRegisters] = useState<Register[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [registerId, setRegisterId] = useState('');
  const [reading, setReading] = useState<Reading | null>(null);
  const [loadingX, setLoadingX] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [viewing, setViewing] = useState<ZReading | null>(null);

  useEffect(() => {
    if (!user) return;
    api.get<Store[]>(`/stores?company_id=${user.company_id}&per_page=200`).then(setStores);
    api.get<Register[]>('/registers?per_page=200').then((rows) => {
      setRegisters(rows);
      setRegisterId((prev) => prev || (rows.length > 0 ? String(rows[0].id) : ''));
    });
  }, [user]);

  // Terminals with sales from an earlier day that no Z covers yet.
  const [missing, setMissing] = useState<MissingZ[]>([]);
  const loadMissing = () =>
    api
      .get<MissingZ[]>('/readings/missing')
      .then(setMissing)
      .catch(() => setMissing([]));
  useEffect(() => {
    void loadMissing();
  }, []);

  const { data, meta, loading, error, page, setPage, perPage, setPerPage, reload } = useList<ZReading>('/readings/z', {
    register_id: registerId || undefined,
  });

  const storeName = (id: number) => stores.find((s) => s.id === id)?.name ?? `#${id}`;

  async function takeX() {
    if (!registerId) return;
    setLoadingX(true);
    try {
      setReading(await api.get<Reading>(`/readings/x?register_id=${registerId}`));
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to take the X-reading', 'error');
    } finally {
      setLoadingX(false);
    }
  }

  async function takeZ() {
    if (!registerId) return;
    const name = registers.find((r) => String(r.id) === registerId)?.name ?? 'this terminal';
    const ok = await confirm(
      `Close the period on ${name} and issue a Z-reading? This is permanent — the reading is kept on record and the terminal's Z counter moves on.`,
      { title: 'Issue Z-Reading', confirmLabel: 'Issue Z-Reading' }
    );
    if (!ok) return;

    setGenerating(true);
    try {
      const z = await api.post<ZReading>('/readings/z', { register_id: Number(registerId) });
      setReading({ ...z, type: 'Z' } as unknown as Reading);
      reload();
      void loadMissing();
      notify(`Z-reading #${z.z_counter} issued`);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to issue the Z-reading', 'error');
    } finally {
      setGenerating(false);
    }
  }

  // This picker spans every store's terminals at once (registers is
  // fetched company-wide, not scoped to one branch), so the store name has
  // to be part of the label — "POS 1" is a perfectly normal code to reuse
  // in every branch, and without this an admin picking a terminal here
  // couldn't tell which store's "POS 1" they were about to generate a
  // reading for. Same reasoning as CashDrawersScreen's own terminalLabel().
  const registerOptions = useMemo(
    () => registers.map((r) => ({ value: String(r.id), label: `${r.name} (${r.code}) · ${storeName(r.store_id)}` })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registers, stores]
  );

  const columns: Column<ZReading>[] = [
    { key: 'z_counter', label: 'Z #', width: 90, render: (r) => <strong>{r.z_counter}</strong> },
    { key: 'business_date', label: 'Business Date', width: 150, render: (r) => r.business_date.slice(0, 10) },
    { key: 'store', label: 'Branch', render: (r) => storeName(r.store_id) },
    { key: 'transaction_count', label: 'Txns', width: 90, align: 'right', render: (r) => r.transaction_count },
    { key: 'net_sales', label: 'Net Sales', width: 140, align: 'right', render: (r) => formatMoney(Number(r.net_sales)) },
    { key: 'vat_amount', label: 'VAT', width: 130, align: 'right', render: (r) => formatMoney(Number(r.vat_amount)) },
    {
      key: 'ending_grand_total',
      label: 'Grand Total',
      width: 160,
      align: 'right',
      render: (r) => formatMoney(Number(r.ending_grand_total)),
    },
  ];

  return (
    <Stack spacing={2.5}>
      {missing.length > 0 && (
        <Alert severity="warning">
          <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
            {missing.length === 1 ? 'A terminal is missing its Z-reading' : `${missing.length} terminals are missing their Z-reading`}
          </Typography>
          <Stack spacing={0.5}>
            {missing.map((m) => (
              <Stack key={m.register_id} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                <Typography variant="body2">
                  <b>
                    {m.register_name} ({m.register_code}) · {m.store_name}
                  </b>{' '}
                  — {m.unreported_count} sale{m.unreported_count === 1 ? '' : 's'} from{' '}
                  {m.days > 1 ? `${m.unreported_from.slice(0, 10)} to ${m.unreported_to.slice(0, 10)}` : m.unreported_to.slice(0, 10)} not yet covered
                  {m.drawer_open ? ' · drawer still open' : ''}
                </Typography>
                {canGenerate && (
                  <Button size="small" variant="outlined" color="warning" onClick={() => setRegisterId(String(m.register_id))}>
                    Select
                  </Button>
                )}
              </Stack>
            ))}
          </Stack>
          <Typography variant="caption" sx={{ display: 'block', mt: 0.75 }}>
            BIR expects one Z-reading per terminal per business day. Close the terminal's drawer, then issue its Z below.
          </Typography>
        </Alert>
      )}

      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 2 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 0.5 }}>
          <ReceiptLongOutlinedIcon color="primary" />
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            Take a reading
          </Typography>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          An X-reading shows where a terminal stands right now and changes nothing — take as many as you like. A Z-reading closes the period,
          is kept permanently, and moves that terminal's Z counter on by one.
        </Typography>

        {/* Bottom-aligned at the field's 40px height: the label sits above the box, so centring would line the buttons up with label + box. */}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-end' } }}>
          <Box sx={{ minWidth: 280 }}>
            <SearchableSelect label="Terminal" value={registerId} onChange={setRegisterId} options={registerOptions} fullWidth />
          </Box>
          <Button variant="outlined" onClick={takeX} disabled={!registerId || loadingX} sx={{ height: 40, px: 2.5 }}>
            {loadingX ? 'Reading…' : 'X-Reading'}
          </Button>
          {canGenerate && (
            <Button variant="contained" onClick={takeZ} disabled={!registerId || generating} sx={{ height: 40, px: 2.5 }}>
              {generating ? 'Issuing…' : 'Z-Reading'}
            </Button>
          )}
        </Stack>
      </Paper>

      {reading && <ReadingSlip reading={reading} onClose={() => setReading(null)} />}

      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 2 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 0.5 }}>
          Issued Z-Readings
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Every Z a terminal has ever produced, in order. A gap in the Z numbers is a missing close, which is exactly what this list exists to
          make visible.
        </Typography>

        <ListToolbar
          onRefresh={reload}
          refreshing={loading}
          extra={
            <InlineSelectFilter
              label="Terminal"
              value={registerId}
              onChange={setRegisterId}
              minWidth={200}
              options={[{ value: '', label: 'All terminals' }, ...registerOptions]}
            />
          }
        />

        <DataTable
          columns={columns}
          rows={data}
          rowKey={(r) => r.id}
          loading={loading}
          error={error}
          meta={meta}
          page={page}
          onPageChange={setPage}
          perPage={perPage}
          onPerPageChange={setPerPage}
          emptyLabel="No Z-readings issued yet. Taking one closes the current period on that terminal."
          rowActions={(r) => (
            <Tooltip title="View">
              <IconButton size="small" aria-label="View" onClick={() => setViewing(r)}>
                <VisibilityOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        />
      </Paper>

      <Modal open={!!viewing} title={viewing ? `Z-Reading #${viewing.z_counter}` : ''} onClose={() => setViewing(null)} compact>
        {viewing && <ReadingBody reading={{ ...viewing, type: 'Z' } as unknown as Reading} />}
      </Modal>
    </Stack>
  );
}

/** The just-taken reading, shown inline under the controls that produced it. */
function ReadingSlip({ reading, onClose }: { reading: Reading; onClose: () => void }) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 2 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
          {reading.type === 'Z' ? `Z-Reading #${reading.z_counter}` : 'X-Reading'}
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button size="small" onClick={() => window.print()}>
            Print
          </Button>
          <Button size="small" onClick={onClose}>
            Dismiss
          </Button>
        </Stack>
      </Stack>
      {reading.type === 'X' && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Nothing has been closed or recorded — this is a look at the terminal as it stands.
        </Alert>
      )}
      <ReadingBody reading={reading} />
    </Paper>
  );
}

/** Shown while the register list is still loading, so the tab never flashes an empty picker. */
export function ReadingsLoading() {
  return (
    <Stack sx={{ alignItems: 'center', py: 6 }}>
      <CircularProgress size={22} />
    </Stack>
  );
}
