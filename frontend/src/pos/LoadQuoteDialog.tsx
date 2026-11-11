import { useEffect, useRef, useState } from 'react';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import CircularProgress from '@mui/material/CircularProgress';
import CloseIcon from '@mui/icons-material/Close';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import SearchOffOutlinedIcon from '@mui/icons-material/SearchOffOutlined';
import { api, ApiError } from '../api/client';
import type { Quotation, QuotationDetail } from '../api/types';
import { formatMoney } from './format';
import { useSnackbar } from '../Snackbar';
import { useAuth } from '../auth/AuthContext';
import { formatDate } from '../regional';

interface Props {
  open: boolean;
  /** The terminal's own branch — quotes from another branch are labelled with theirs. */
  storeId: number | null;
  onClose: () => void;
  /** Handed the full quote once one is picked; the caller fills the cart from it. */
  onLoad: (quote: QuotationDetail) => void;
}

/**
 * Finds an open (draft or sent) quotation to ring up. Lists the most
 * recent ones straight away and narrows as the cashier types a quote
 * number or the customer's name or phone — a scanned or typed full
 * number matches the same way. Lists open quotes from every branch of
 * the company (QuotationsController::posIndex), so a customer can pay for
 * a quote at whichever branch they go to; ones from elsewhere are labelled
 * with their branch.
 */
export function LoadQuoteDialog({ open, storeId, onClose, onLoad }: Props) {
  const notify = useSnackbar();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Quotation[]>([]);
  const [searching, setSearching] = useState(false);
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    if (timer.current) clearTimeout(timer.current);
    const q = query.trim();
    setSearching(true);
    timer.current = setTimeout(
      () => {
        api
          .get<Quotation[]>(`/quotations/pos?per_page=20&sort=-created_at${q ? `&q=${encodeURIComponent(q)}` : ''}`)
          .then(setResults)
          .catch(() => {
            setResults([]);
            notify('Quotation lookup failed', 'error');
          })
          .finally(() => setSearching(false));
      },
      q ? 220 : 0
    );
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // notify omitted: a new identity each render would re-run the search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open]);

  function close() {
    setQuery('');
    setResults([]);
    onClose();
  }

  async function pick(quote: Quotation) {
    if (loadingId !== null) return;
    setLoadingId(quote.id);
    try {
      const detail = await api.get<QuotationDetail>(`/quotations/pos/${quote.id}`);
      onLoad(detail);
      setQuery('');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to load that quotation', 'error');
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      maxWidth="sm"
      fullWidth
      slotProps={{ transition: { onEntered: () => document.getElementById('load-quote-input')?.focus() } }}
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        Load Quotation
        <IconButton size="small" onClick={close} aria-label="Close">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Pick a quotation to put its items into the cart at the quoted prices. The customer is attached too, if they're on file.
        </Typography>
        <TextField
          id="load-quote-input"
          placeholder="Quote number, customer name or phone"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results.length === 1) pick(results[0]);
          }}
          fullWidth
          size="small"
          autoComplete="off"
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

        {!searching && results.length === 0 ? (
          <Stack sx={{ alignItems: 'center', textAlign: 'center', py: 4, color: 'text.secondary' }}>
            <SearchOffOutlinedIcon sx={{ fontSize: 36, opacity: 0.4, mb: 1 }} />
            <Typography variant="body2">{query.trim() ? `No open quotation matches "${query.trim()}"` : 'No open quotations right now'}</Typography>
          </Stack>
        ) : (
          <List disablePadding sx={{ mt: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 1, overflow: 'hidden', maxHeight: 380, overflowY: 'auto' }}>
            {results.map((quote, i) => (
              <ListItemButton
                key={quote.id}
                divider={i < results.length - 1}
                disabled={loadingId !== null}
                onClick={() => pick(quote)}
                sx={{ py: 1, gap: 1.5, alignItems: 'center' }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      {quote.quote_number}
                    </Typography>
                    {quote.is_expired && <Chip size="small" color="error" variant="outlined" label="Expired" sx={{ height: 20, fontSize: 11 }} />}
                  </Stack>
                  <Typography variant="body2" noWrap>
                    {quote.customer_name || 'Walk-in customer'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                    {[
                      `${quote.item_count ?? 0} item${quote.item_count === 1 ? '' : 's'}`,
                      quote.valid_until ? `valid until ${formatDate(quote.valid_until, user?.currency)}` : null,
                      quote.store_id !== storeId ? quote.store_name : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Typography>
                </Box>
                {loadingId === quote.id ? (
                  <CircularProgress size={16} thickness={5} />
                ) : (
                  <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                    {formatMoney(parseFloat(quote.total))}
                  </Typography>
                )}
              </ListItemButton>
            ))}
          </List>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={close}>Cancel</Button>
      </DialogActions>
    </Dialog>
  );
}
