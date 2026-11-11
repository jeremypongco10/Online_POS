import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { api } from '../api/client';
import type { Customer, ProductWithStorePrice, Quotation, Store } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useFormErrors } from './useFormErrors';
import { Modal } from './Modal';
import { SearchableSelect } from './SearchableSelect';
import { CustomerPicker } from './CustomerPicker';
import { formatMoney } from '../pos/format';
import { currencySymbol } from '../regional';
import { formatQty, num } from './purchaseOrderUtils';
import { lineIsInvalid, quoteLineAmount, type QuoteFormValues, type QuoteLineDraft } from './quotationUtils';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableBody from '@mui/material/TableBody';
import TableRow from '@mui/material/TableRow';
import TableCell from '@mui/material/TableCell';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import AddShoppingCartOutlinedIcon from '@mui/icons-material/AddShoppingCartOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import { storeLabel } from '../storeLabel';

interface Props {
  open: boolean;
  /** Set when editing an open quote; absent when creating (including a duplicate). */
  quoteId?: number | null;
  quoteNumber?: string | null;
  initial: QuoteFormValues;
  stores: Store[];
  onClose: () => void;
  onSaved: (quote: Quotation) => void;
}

function SectionTitle({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 1.75 }}>
      <Box
        sx={{
          width: 32,
          height: 32,
          borderRadius: '10px',
          display: 'grid',
          placeItems: 'center',
          bgcolor: 'color-mix(in srgb, var(--mui-palette-primary-main) 12%, transparent)',
          color: 'primary.main',
          flexShrink: 0,
        }}
      >
        {icon}
      </Box>
      <Box>
        <Typography sx={{ fontWeight: 700, fontSize: 15, lineHeight: 1.3 }}>{title}</Typography>
        {hint && (
          <Typography variant="caption" color="text.secondary">
            {hint}
          </Typography>
        )}
      </Box>
    </Stack>
  );
}

export function QuotationForm({ open, quoteId, quoteNumber, initial, stores, onClose, onSaved }: Props) {
  const { user, hasPermission } = useAuth();
  const symbol = currencySymbol(user?.currency);
  const canPickCustomer = hasPermission('customers.view');
  const [values, setValues] = useState<QuoteFormValues>(initial);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [saving, setSaving] = useState(false);
  const [triedSubmit, setTriedSubmit] = useState(false);
  const { fieldErrors, formError, clearErrors, clearField, reportError } = useFormErrors();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ProductWithStorePrice[]>([]);
  const [searching, setSearching] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setValues(initial);
      // Only the id and name are known for a quote being edited — enough
      // for the picker to show who's attached until it's opened.
      setCustomer(initial.customer_id ? ({ id: initial.customer_id, name: initial.customer_name } as Customer) : null);
      setQuery('');
      setResults([]);
      setTriedSubmit(false);
      clearErrors();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial]);

  // A company with one branch always quotes from it.
  useEffect(() => {
    if (open && stores.length === 1 && !values.store_id) {
      setValues((v) => ({ ...v, store_id: String(stores[0].id) }));
    }
  }, [open, stores, values.store_id]);

  // Searched with the branch, so each result carries that branch's selling
  // price (the price a new line starts at) and its stock.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = query.trim();
    if (!q || !values.store_id) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    debounceRef.current = setTimeout(() => {
      api
        .get<ProductWithStorePrice[]>(`/products?is_active=1&per_page=8&store_id=${values.store_id}&q=${encodeURIComponent(q)}`)
        .then((rows) => {
          setResults(rows);
          setHighlight(0);
        })
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 250);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, values.store_id]);

  const amounts = values.lines.map((l) => quoteLineAmount(num(l.quantity), num(l.unit_price), num(l.discount)));
  const total = amounts.reduce((s, a) => s + a, 0);
  const grossBeforeDiscount = values.lines.reduce((s, l) => s + num(l.quantity) * num(l.unit_price), 0);
  const discountTotal = values.lines.reduce((s, l) => s + num(l.discount), 0);

  const missingStore = !values.store_id;
  const hasInvalidLine = values.lines.some(lineIsInvalid);
  const datesBackwards = !!values.valid_until && !!values.quote_date && values.valid_until < values.quote_date;
  const canSave = !missingStore && values.lines.length > 0 && !hasInvalidLine && !datesBackwards;

  function set<K extends keyof QuoteFormValues>(key: K, value: QuoteFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    clearField(key);
  }

  function pickCustomer(c: Customer | null) {
    setCustomer(c);
    // Picking someone on file fills in their details; they can still be
    // edited for this quote. Clearing the pick keeps what was typed.
    setValues((prev) =>
      c
        ? {
            ...prev,
            customer_id: c.id,
            customer_name: c.name,
            customer_phone: c.mobile ?? '',
            customer_email: c.email ?? '',
            customer_address: c.address ?? '',
          }
        : { ...prev, customer_id: null }
    );
  }

  function updateLine(index: number, patch: Partial<QuoteLineDraft>) {
    setValues((prev) => ({ ...prev, lines: prev.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)) }));
  }

  function addProduct(p: ProductWithStorePrice) {
    setValues((prev) => {
      const existing = prev.lines.findIndex((l) => l.product_id === p.id);
      if (existing >= 0) {
        return {
          ...prev,
          lines: prev.lines.map((l, i) => (i === existing ? { ...l, quantity: formatQty(num(l.quantity) + 1) } : l)),
        };
      }
      return {
        ...prev,
        lines: [
          ...prev.lines,
          {
            product_id: p.id,
            name: p.name,
            sku: p.sku,
            quantity: '1',
            unit_price: p.selling_price !== null && p.selling_price !== undefined ? formatQty(p.selling_price) : '',
            discount: '',
          },
        ],
      };
    });
    setQuery('');
    setResults([]);
    searchInputRef.current?.focus();
  }

  function onSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      addProduct(results[highlight] ?? results[0]);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setQuery('');
    }
  }

  async function submit() {
    setTriedSubmit(true);
    if (!canSave) return;
    setSaving(true);
    clearErrors();
    const body = {
      store_id: Number(values.store_id),
      customer_id: values.customer_id,
      customer_name: values.customer_name,
      customer_phone: values.customer_phone,
      customer_email: values.customer_email,
      customer_address: values.customer_address,
      quote_date: values.quote_date || null,
      valid_until: values.valid_until || null,
      notes: values.notes,
      items: values.lines.map((l) => ({
        product_id: l.product_id,
        quantity: num(l.quantity),
        unit_price: num(l.unit_price),
        discount: num(l.discount),
      })),
    };
    try {
      const saved = quoteId ? await api.put<Quotation>(`/quotations/${quoteId}`, body) : await api.post<Quotation>('/quotations', body);
      onSaved(saved);
    } catch (err) {
      reportError(err, quoteId ? 'Could not save your changes' : 'Could not create the quotation');
    } finally {
      setSaving(false);
    }
  }

  const stockLabel = (p: ProductWithStorePrice) => {
    if (p.stock_quantity === null) return null;
    const qty = num(p.stock_quantity);
    if (qty <= 0) return { label: 'Out of stock', color: 'error' as const };
    return { label: `${formatQty(qty)} in stock`, color: 'success' as const };
  };

  const textField = (key: 'customer_name' | 'customer_phone' | 'customer_email' | 'customer_address', label: string, max: number, type?: string) => (
    <TextField
      id={`quote-${key}`}
      label={label}
      type={type}
      fullWidth
      value={values[key]}
      onChange={(e) => set(key, e.target.value.slice(0, max))}
      error={!!fieldErrors?.[key]}
      helperText={fieldErrors?.[key]}
    />
  );

  return (
    <Modal open={open} title={quoteId ? `Edit ${quoteNumber ?? 'quotation'}` : 'New quotation'} onClose={onClose} maxWidth="lg">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Stack spacing={3}>
          {/* ── Customer & terms ───────────────────────────────── */}
          <Paper variant="outlined" sx={{ p: 2.25, borderRadius: '14px' }}>
            <SectionTitle
              icon={<PersonOutlineOutlinedIcon sx={{ fontSize: 18 }} />}
              title="Customer & terms"
              hint="Who the quote is for, which branch's prices it uses, and how long it stands"
            />
            <Grid container spacing={2}>
              {canPickCustomer && (
                <Grid size={{ xs: 12, md: 6 }}>
                  <CustomerPicker
                    value={customer}
                    onChange={pickCustomer}
                    helperText="Optional. Picking one fills in their details below, and attaches them at the POS."
                  />
                </Grid>
              )}
              <Grid size={{ xs: 12, md: canPickCustomer ? 6 : 12 }}>
                {textField('customer_name', 'Customer name', 150)}
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>{textField('customer_phone', 'Phone', 50)}</Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>{textField('customer_email', 'Email', 150, 'email')}</Grid>
              <Grid size={{ xs: 12, md: 6 }}>{textField('customer_address', 'Address', 255)}</Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <SearchableSelect
                  label="Branch"
                  fullWidth
                  required
                  disabled={stores.length === 1 && values.store_id === String(stores[0].id)}
                  value={values.store_id}
                  onChange={(v) => set('store_id', v)}
                  error={!!fieldErrors?.store_id || (triedSubmit && missingStore)}
                  helperText={
                    fieldErrors?.store_id ??
                    (stores.length === 0
                      ? 'No branch is available to your account. Ask an admin to assign you to a branch.'
                      : triedSubmit && missingStore
                        ? 'Pick the branch this quote is from'
                        : "New items start at this branch's selling price")
                  }
                  options={stores.map((s) => ({ value: String(s.id), label: storeLabel(s) }))}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <TextField
                  id="quote-date"
                  label="Quote date"
                  type="date"
                  fullWidth
                  value={values.quote_date}
                  onChange={(e) => set('quote_date', e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <TextField
                  id="quote-valid-until"
                  label="Valid until"
                  type="date"
                  fullWidth
                  value={values.valid_until}
                  onChange={(e) => set('valid_until', e.target.value)}
                  error={!!fieldErrors?.valid_until || datesBackwards}
                  helperText={fieldErrors?.valid_until ?? (datesBackwards ? 'Must be on or after the quote date' : 'Optional. Expired quotes are flagged.')}
                  slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: values.quote_date || undefined } }}
                />
              </Grid>
              <Grid size={{ xs: 12 }}>
                <TextField
                  id="quote-notes"
                  label="Notes and terms for the customer"
                  fullWidth
                  multiline
                  minRows={2}
                  maxRows={6}
                  value={values.notes}
                  onChange={(e) => set('notes', e.target.value.slice(0, 500))}
                  error={!!fieldErrors?.notes}
                  helperText={fieldErrors?.notes ?? `${values.notes.length}/500 · printed on the quotation (e.g. delivery, payment terms)`}
                />
              </Grid>
            </Grid>
          </Paper>

          {/* ── Items ───────────────────────────────────────────── */}
          <Paper variant="outlined" sx={{ p: 2.25, borderRadius: '14px' }}>
            <SectionTitle
              icon={<AddShoppingCartOutlinedIcon sx={{ fontSize: 18 }} />}
              title={values.lines.length > 0 ? `Items (${values.lines.length})` : 'Items'}
              hint="Search by name, SKU or barcode. Enter adds the highlighted product."
            />

            <Box sx={{ position: 'relative' }}>
              <TextField
                id="quote-product-search"
                fullWidth
                inputRef={searchInputRef}
                disabled={missingStore}
                placeholder={missingStore ? 'Pick a branch first to search its products and prices' : 'Search products to add…'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onSearchKeyDown}
                autoComplete="off"
                sx={{ '& .MuiOutlinedInput-root': { borderRadius: '12px' } }}
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
                      </InputAdornment>
                    ),
                    endAdornment: searching ? (
                      <InputAdornment position="end">
                        <CircularProgress size={16} />
                      </InputAdornment>
                    ) : undefined,
                  },
                }}
              />
              {query.trim() && !searching && !missingStore && (
                <Paper
                  elevation={8}
                  sx={{ position: 'absolute', zIndex: 10, left: 0, right: 0, mt: 0.75, borderRadius: '12px', overflow: 'hidden', maxHeight: 340, overflowY: 'auto' }}
                >
                  {results.length === 0 ? (
                    <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                      No active products match "{query.trim()}".
                    </Typography>
                  ) : (
                    results.map((p, i) => {
                      const stock = stockLabel(p);
                      const onQuote = values.lines.find((l) => l.product_id === p.id);
                      return (
                        <Box
                          key={p.id}
                          role="option"
                          aria-selected={i === highlight}
                          onMouseEnter={() => setHighlight(i)}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            addProduct(p);
                          }}
                          sx={{
                            px: 2,
                            py: 1.25,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1.5,
                            bgcolor: i === highlight ? 'action.hover' : 'transparent',
                            borderBottom: i < results.length - 1 ? '1px solid' : 'none',
                            borderColor: 'divider',
                          }}
                        >
                          <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                              {p.name}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {p.sku}
                              {p.selling_price !== null && p.selling_price !== undefined
                                ? ` · ${symbol}${formatMoney(num(p.selling_price))}`
                                : ' · no price at this branch'}
                            </Typography>
                          </Box>
                          {onQuote && <Chip size="small" label={`On quote: ${formatQty(onQuote.quantity)}`} variant="outlined" />}
                          {stock && <Chip size="small" label={stock.label} color={stock.color} variant="outlined" />}
                        </Box>
                      );
                    })
                  )}
                </Paper>
              )}
            </Box>

            {values.lines.length === 0 ? (
              <Stack
                spacing={1}
                sx={{
                  mt: 2,
                  py: 4,
                  alignItems: 'center',
                  textAlign: 'center',
                  border: '1.5px dashed',
                  borderColor: triedSubmit ? 'error.main' : 'divider',
                  borderRadius: '12px',
                  color: 'text.secondary',
                }}
              >
                <AddShoppingCartOutlinedIcon sx={{ fontSize: 34, opacity: 0.5 }} />
                <Typography variant="body2" sx={{ fontWeight: 600, color: triedSubmit ? 'error.main' : 'text.primary' }}>
                  No items on this quotation yet
                </Typography>
                <Typography variant="caption">Search above and pick a product to add it.</Typography>
              </Stack>
            ) : (
              <TableContainer sx={{ mt: 2 }}>
                <Table size="small" sx={{ minWidth: 720 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ width: 36 }}>#</TableCell>
                      <TableCell>Product</TableCell>
                      <TableCell sx={{ width: 110 }}>Qty</TableCell>
                      <TableCell sx={{ width: 160 }}>Unit price</TableCell>
                      <TableCell sx={{ width: 150 }}>Discount</TableCell>
                      <TableCell align="right" sx={{ width: 130 }}>
                        Amount
                      </TableCell>
                      <TableCell sx={{ width: 44 }} />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {values.lines.map((line, i) => {
                      const qty = num(line.quantity);
                      const price = num(line.unit_price);
                      const qtyBad = triedSubmit && !(qty > 0);
                      const priceBad = triedSubmit && (line.unit_price.trim() === '' || price < 0);
                      const discountBad = num(line.discount) < 0 || num(line.discount) > qty * price + 0.001;
                      return (
                        <TableRow key={line.product_id} hover>
                          <TableCell sx={{ color: 'text.secondary' }}>{i + 1}</TableCell>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {line.name}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {line.sku}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <TextField
                              size="small"
                              type="number"
                              value={line.quantity}
                              error={qtyBad}
                              onChange={(e) => updateLine(i, { quantity: e.target.value })}
                              slotProps={{ htmlInput: { min: 0, step: 'any', 'aria-label': `Quantity for ${line.name}` } }}
                            />
                          </TableCell>
                          <TableCell>
                            <TextField
                              size="small"
                              type="number"
                              value={line.unit_price}
                              error={priceBad}
                              placeholder="0.00"
                              onChange={(e) => updateLine(i, { unit_price: e.target.value })}
                              slotProps={{
                                htmlInput: { min: 0, step: 'any', 'aria-label': `Unit price for ${line.name}` },
                                input: { startAdornment: symbol ? <InputAdornment position="start">{symbol}</InputAdornment> : undefined },
                              }}
                            />
                          </TableCell>
                          <TableCell>
                            <TextField
                              size="small"
                              type="number"
                              value={line.discount}
                              error={discountBad}
                              placeholder="0.00"
                              onChange={(e) => updateLine(i, { discount: e.target.value })}
                              slotProps={{
                                htmlInput: { min: 0, step: 'any', 'aria-label': `Discount for ${line.name}` },
                                input: { startAdornment: symbol ? <InputAdornment position="start">{symbol}</InputAdornment> : undefined },
                              }}
                            />
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                            {symbol}
                            {formatMoney(amounts[i])}
                          </TableCell>
                          <TableCell>
                            <Tooltip title="Remove">
                              <IconButton
                                size="small"
                                aria-label={`Remove ${line.name}`}
                                onClick={() => setValues((prev) => ({ ...prev, lines: prev.lines.filter((_, idx) => idx !== i) }))}
                              >
                                <DeleteOutlineOutlinedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}

            {values.lines.length > 0 && (
              <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ mt: 2, justifyContent: 'space-between', alignItems: { sm: 'flex-end' }, gap: 2 }}>
                <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 360 }}>
                  Prices include VAT, the same as at the register. The VAT breakdown is worked out when you save.
                </Typography>
                <Box sx={{ minWidth: 260, p: 1.75, borderRadius: '12px', bgcolor: 'action.hover' }}>
                  {discountTotal > 0 && (
                    <>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', pb: 0.5 }}>
                        <Typography variant="body2" color="text.secondary">
                          Before discounts
                        </Typography>
                        <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          {symbol}
                          {formatMoney(grossBeforeDiscount)}
                        </Typography>
                      </Stack>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', pb: 1, mb: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
                        <Typography variant="body2" color="text.secondary">
                          Discounts
                        </Typography>
                        <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          −{symbol}
                          {formatMoney(discountTotal)}
                        </Typography>
                      </Stack>
                    </>
                  )}
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Typography sx={{ fontWeight: 800 }}>Total</Typography>
                    <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                      {symbol}
                      {formatMoney(total)}
                    </Typography>
                  </Stack>
                </Box>
              </Stack>
            )}
          </Paper>

          {triedSubmit && hasInvalidLine && (
            <Alert severity="warning">Every item needs a quantity above zero, a unit price (0 is allowed), and a discount no bigger than the line.</Alert>
          )}
          {formError && <Alert severity="error">{formError}</Alert>}

          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button type="button" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving} sx={{ minWidth: 150 }}>
              {saving ? 'Saving…' : quoteId ? 'Save changes' : 'Save as draft'}
            </Button>
          </Stack>
        </Stack>
      </form>
    </Modal>
  );
}
