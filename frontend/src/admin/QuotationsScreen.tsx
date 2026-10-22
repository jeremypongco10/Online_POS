import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { Quotation, QuotationDetail, QuotationStatus, QuotationSummary, Store } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useSnackbar } from '../Snackbar';
import { useList } from './useList';
import { DataTable, type Column } from './DataTable';
import { ListToolbar } from './ListToolbar';
import { InlineSelectFilter } from './InlineSelectFilter';
import { formatMoney } from '../pos/format';
import { companyDaysAgo, companyToday, currencySymbol, formatDate } from '../regional';
import { QuotationForm } from './QuotationForm';
import { QuotationDetailModal } from './QuotationDetailModal';
import { printQuotation } from './printQuotation';
import { formatQty, num } from './purchaseOrderUtils';
import { DEFAULT_VALIDITY_DAYS, emptyQuoteForm, isOpenQuote, QUOTE_STATUS_META, QUOTE_STATUSES, type QuoteFormValues } from './quotationUtils';
import { QuoteStatusChip } from './QuoteStatusChip';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';
import Button from '@mui/material/Button';
import AddIcon from '@mui/icons-material/Add';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Chip from '@mui/material/Chip';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import { storeLabel } from '../storeLabel';

const tint = (pct: number, css: string) => `color-mix(in srgb, ${css} ${pct}%, transparent)`;

/** The status cards double as the status filter; "expired" is the open quotes past their date. */
type CardKey = QuotationStatus | 'expired';

const EXPIRED_CARD = {
  label: 'Expired',
  hint: 'Open, but past their date',
  color: 'var(--mui-palette-error-main)',
  icon: (s: number) => <EventBusyOutlinedIcon sx={{ fontSize: s }} />,
};

function toFormValues(q: QuotationDetail, asCopy: boolean): QuoteFormValues {
  return {
    store_id: String(q.store_id),
    customer_id: q.customer_id,
    customer_name: q.customer_name ?? '',
    customer_phone: q.customer_phone ?? '',
    customer_email: q.customer_email ?? '',
    customer_address: q.customer_address ?? '',
    // A duplicate is a new quote made today, with a fresh validity period.
    quote_date: asCopy ? companyToday() : (q.quote_date?.slice(0, 10) ?? companyToday()),
    valid_until: asCopy ? companyDaysAgo(-DEFAULT_VALIDITY_DAYS) : (q.valid_until?.slice(0, 10) ?? ''),
    notes: q.notes ?? '',
    lines: q.items.map((item) => ({
      product_id: item.product_id,
      name: item.product_name ?? `Product #${item.product_id}`,
      sku: item.product_sku ?? '',
      quantity: formatQty(item.quantity),
      unit_price: formatQty(item.unit_price),
      discount: num(item.discount) > 0 ? formatQty(item.discount) : '',
    })),
  };
}

export function QuotationsScreen() {
  const { user, hasPermission } = useAuth();
  const notify = useSnackbar();
  const currency = user?.currency;
  const symbol = currencySymbol(currency);
  const canManage = hasPermission('quotations.manage');

  const [cardFilter, setCardFilter] = useState<CardKey | ''>('');
  const [storeFilter, setStoreFilter] = useState('');
  const { data, meta, loading, error, page, setPage, perPage, setPerPage, sort, setSort, q, setQ, reload } = useList<Quotation>('/quotations', {
    status: cardFilter && cardFilter !== 'expired' ? cardFilter : '',
    expired: cardFilter === 'expired' ? '1' : '',
    store_id: storeFilter,
  });

  const [summary, setSummary] = useState<QuotationSummary | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [form, setForm] = useState<{ open: boolean; quoteId: number | null; quoteNumber: string | null; initial: QuoteFormValues }>({
    open: false,
    quoteId: null,
    quoteNumber: null,
    initial: emptyQuoteForm(),
  });

  const loadSummary = useCallback(() => {
    api
      .get<QuotationSummary>('/quotations/summary')
      .then(setSummary)
      .catch(() => setSummary(null));
  }, []);

  const loadStores = useCallback(() => {
    api.get<Store[]>('/stores?per_page=100').then(setStores).catch(() => setStores([]));
  }, []);

  useEffect(() => {
    loadSummary();
    loadStores();
  }, [loadSummary, loadStores]);

  useEffect(() => {
    if (form.open && stores.length === 0) loadStores();
  }, [form.open, stores.length, loadStores]);

  function refreshAll() {
    reload();
    loadSummary();
  }

  function openCreate() {
    const initial = emptyQuoteForm();
    if (stores.length === 1) initial.store_id = String(stores[0].id);
    setForm({ open: true, quoteId: null, quoteNumber: null, initial });
  }

  async function withDetail(id: number, then: (q: QuotationDetail) => void) {
    try {
      then(await api.get<QuotationDetail>(`/quotations/${id}`));
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not load that quotation', 'error');
    }
  }

  function openEdit(quote: QuotationDetail) {
    setDetailId(null);
    setForm({ open: true, quoteId: quote.id, quoteNumber: quote.quote_number, initial: toFormValues(quote, false) });
  }

  function openDuplicate(quote: QuotationDetail) {
    setDetailId(null);
    setForm({ open: true, quoteId: null, quoteNumber: null, initial: toFormValues(quote, true) });
  }

  const columns: Column<Quotation>[] = [
    {
      key: 'quote_number',
      label: 'Quote',
      sortKey: 'quote_number',
      render: (quote) => (
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {quote.quote_number}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {formatDate(quote.quote_date ?? quote.created_at, currency)}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'customer',
      label: 'Customer',
      render: (quote) => (
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
            {quote.customer_name || 'Walk-in customer'}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {[quote.customer_phone, `${quote.item_count ?? 0} item${quote.item_count === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      ),
    },
    { key: 'store', label: 'Branch', render: (quote) => quote.store_name ?? `#${quote.store_id}` },
    {
      key: 'valid_until',
      label: 'Valid until',
      sortKey: 'valid_until',
      render: (quote) =>
        quote.valid_until ? (
          <Box component="span" sx={{ color: quote.is_expired ? 'error.main' : 'inherit' }}>
            {formatDate(quote.valid_until, currency)}
          </Box>
        ) : (
          <Typography variant="body2" color="text.disabled">
            —
          </Typography>
        ),
    },
    {
      key: 'total',
      label: 'Total',
      align: 'right',
      sortKey: 'total',
      render: (quote) => (
        <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
          {symbol}
          {formatMoney(num(quote.total))}
        </Typography>
      ),
    },
    { key: 'status', label: 'Status', render: (quote) => <QuoteStatusChip status={quote.status} expired={quote.is_expired} /> },
  ];

  const filtersActive = !!(cardFilter || storeFilter || q);
  const cardKeys: CardKey[] = [...QUOTE_STATUSES, 'expired'];

  return (
    <div>
      {/* ── Heading ─────────────────────────────────────────────── */}
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 1.5, mb: 2 }}>
        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 18 }}>Quotations</Typography>
          <Typography variant="body2" color="text.secondary">
            Price a list of items for a customer, print or send it, and ring it up at the POS when they're ready to buy.
          </Typography>
        </Box>
        {canManage && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
            New quotation
          </Button>
        )}
      </Stack>

      {/* ── Status cards (also the status filter) ─────────────── */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(5, 1fr)' }, gap: 1.5, mb: 2.5 }}>
        {cardKeys.map((key) => {
          const card = key === 'expired' ? EXPIRED_CARD : QUOTE_STATUS_META[key];
          const selected = cardFilter === key;
          const count = summary ? (key === 'expired' ? summary.expired : summary[key].count) : null;
          return (
            <ButtonBase
              key={key}
              onClick={() => setCardFilter(selected ? '' : key)}
              aria-pressed={selected}
              sx={{
                display: 'block',
                textAlign: 'left',
                p: 1.75,
                borderRadius: '14px',
                border: '1.5px solid',
                borderColor: selected ? card.color : 'divider',
                bgcolor: selected ? tint(8, card.color) : 'background.paper',
                transition: 'border-color .15s ease, background-color .15s ease, transform .15s ease',
                '&:hover': { borderColor: tint(55, card.color), transform: 'translateY(-1px)' },
                '&.Mui-focusVisible': { borderColor: card.color },
              }}
            >
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {card.label}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {card.hint}
                  </Typography>
                </Box>
                <Box sx={{ width: 34, height: 34, borderRadius: '10px', display: 'grid', placeItems: 'center', bgcolor: tint(14, card.color), color: card.color }}>
                  {card.icon(19)}
                </Box>
              </Stack>
              <Typography sx={{ mt: 1, fontWeight: 800, fontSize: 26, lineHeight: 1.1 }}>{count ?? '–'}</Typography>
              <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {summary && key !== 'expired' ? `${symbol}${formatMoney(num(summary[key].value))} total` : ' '}
              </Typography>
            </ButtonBase>
          );
        })}
      </Box>

      <ListToolbar
        search={q}
        onSearchChange={setQ}
        onRefresh={refreshAll}
        refreshing={loading}
        extra={
          stores.length > 1 ? (
            <InlineSelectFilter
              label="Branch"
              compactOnMobile
              value={storeFilter}
              onChange={setStoreFilter}
              options={[{ value: '', label: 'All branches' }, ...stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))]}
            />
          ) : undefined
        }
      />

      {filtersActive && (
        <Stack direction="row" spacing={1} sx={{ mb: 1.5, alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
          <Typography variant="caption" color="text.secondary">
            Filtered:
          </Typography>
          {cardFilter && (
            <Chip size="small" label={cardFilter === 'expired' ? 'Expired' : QUOTE_STATUS_META[cardFilter].label} onDelete={() => setCardFilter('')} />
          )}
          {storeFilter && <Chip size="small" label={stores.find((s) => String(s.id) === storeFilter)?.name ?? 'Branch'} onDelete={() => setStoreFilter('')} />}
          {q && <Chip size="small" label={`"${q}"`} onDelete={() => setQ('')} />}
        </Stack>
      )}

      <DataTable
        columns={columns}
        rows={data}
        rowKey={(quote) => quote.id}
        loading={loading}
        error={error}
        meta={meta}
        page={page}
        onPageChange={setPage}
        perPage={perPage}
        onPerPageChange={setPerPage}
        sort={sort}
        onSortChange={setSort}
        emptyLabel={filtersActive ? 'No quotations match these filters.' : 'No quotations yet. Click "New quotation" to price items for a customer.'}
        rowActions={(quote) => (
          <>
            <Tooltip title="Open">
              <IconButton size="small" aria-label={`Open ${quote.quote_number}`} onClick={() => setDetailId(quote.id)}>
                <VisibilityOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            {canManage && isOpenQuote(quote) && (
              <Tooltip title="Edit">
                <IconButton size="small" aria-label={`Edit ${quote.quote_number}`} onClick={() => withDetail(quote.id, openEdit)}>
                  <EditOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            <Tooltip title="Print / Save PDF">
              <IconButton
                size="small"
                aria-label={`Print ${quote.quote_number}`}
                onClick={() => withDetail(quote.id, (d) => printQuotation(d, currency, user?.tax_system))}
              >
                <PrintOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </>
        )}
      />

      <QuotationDetailModal quoteId={detailId} onClose={() => setDetailId(null)} onChanged={refreshAll} onEdit={openEdit} onDuplicate={openDuplicate} />

      <QuotationForm
        open={form.open}
        quoteId={form.quoteId}
        quoteNumber={form.quoteNumber}
        initial={form.initial}
        stores={stores}
        onClose={() => setForm((f) => ({ ...f, open: false }))}
        onSaved={(saved) => {
          setForm((f) => ({ ...f, open: false }));
          refreshAll();
          notify(form.quoteId ? `${saved.quote_number} updated` : `${saved.quote_number} saved as a draft`);
          setDetailId(saved.id);
        }}
      />
    </div>
  );
}
