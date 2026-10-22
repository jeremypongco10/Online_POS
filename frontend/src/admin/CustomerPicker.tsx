import { useEffect, useRef, useState } from 'react';
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import CircularProgress from '@mui/material/CircularProgress';
import { api } from '../api/client';
import type { Customer } from '../api/types';

interface Props {
  value: Customer | null;
  onChange: (customer: Customer | null) => void;
  label?: string;
  helperText?: string;
  disabled?: boolean;
}

/**
 * Type-to-search picker over the customer list — top 10 active matches on
 * name, code, email or mobile, asked of the server as you type, like
 * SupplierPicker. Nothing is loaded until the box is opened.
 */
export function CustomerPicker({ value, onChange, label = 'Customer on file', helperText, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [options, setOptions] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const query = value && input === value.name ? '' : input.trim();

  useEffect(() => {
    if (!open) return;
    if (timer.current) clearTimeout(timer.current);
    setLoading(true);
    timer.current = setTimeout(
      () => {
        api
          .get<Customer[]>(`/customers?is_active=1&per_page=10&sort=name${query ? `&q=${encodeURIComponent(query)}` : ''}`)
          .then(setOptions)
          .catch(() => setOptions([]))
          .finally(() => setLoading(false));
      },
      query ? 220 : 0
    );
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [query, open]);

  return (
    <Autocomplete<Customer, false, false, false>
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      options={options}
      value={value}
      onChange={(_, c) => onChange(c)}
      inputValue={input}
      onInputChange={(_, text) => setInput(text)}
      filterOptions={(x) => x}
      getOptionLabel={(c) => c.name}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      loading={loading}
      disabled={disabled}
      noOptionsText={query ? `No customer matches "${query}"` : 'No customers yet'}
      renderOption={(props, c) => {
        const { key, ...rest } = props as typeof props & { key: string };
        const details = [c.customer_code, c.mobile, c.email].filter(Boolean).join(' · ');
        return (
          <Box component="li" key={key} {...rest}>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {c.name}
              </Typography>
              {details && (
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                  {details}
                </Typography>
              )}
            </Box>
          </Box>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          helperText={helperText}
          placeholder="Search by name, code, mobile or email"
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              endAdornment: (
                <>
                  {loading && open ? <CircularProgress size={16} /> : null}
                  {params.slotProps.input.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  );
}
