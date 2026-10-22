import type { ReactNode } from 'react';
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import PointOfSaleOutlinedIcon from '@mui/icons-material/PointOfSaleOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import type { Quotation, QuotationStatus } from '../api/types';
import { companyDaysAgo, companyToday } from '../regional';
import { num } from './purchaseOrderUtils';

export const QUOTE_STATUSES: QuotationStatus[] = ['draft', 'sent', 'converted', 'cancelled'];

export const QUOTE_STATUS_META: Record<QuotationStatus, { label: string; hint: string; color: string; icon: (size: number) => ReactNode }> = {
  draft: {
    label: 'Draft',
    hint: 'Still being prepared',
    color: 'var(--mui-palette-warning-main)',
    icon: (s) => <EditNoteOutlinedIcon sx={{ fontSize: s }} />,
  },
  sent: {
    label: 'Sent',
    hint: 'Given to the customer',
    color: 'var(--mui-palette-info-main)',
    icon: (s) => <SendOutlinedIcon sx={{ fontSize: s }} />,
  },
  converted: {
    label: 'Converted',
    hint: 'Rung up at the POS',
    color: 'var(--mui-palette-success-main)',
    icon: (s) => <PointOfSaleOutlinedIcon sx={{ fontSize: s }} />,
  },
  cancelled: {
    label: 'Cancelled',
    hint: 'No longer on offer',
    color: 'var(--mui-palette-text-secondary)',
    icon: (s) => <BlockOutlinedIcon sx={{ fontSize: s }} />,
  },
};

/** How long a new quote stays valid unless the person writing it changes it. */
export const DEFAULT_VALIDITY_DAYS = 15;

/** Draft and sent quotes are still on offer: editable, cancellable, and loadable at the POS. */
export function isOpenQuote(q: Pick<Quotation, 'status'>): boolean {
  return q.status === 'draft' || q.status === 'sent';
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * What a line costs the customer: catalogue prices are VAT-inclusive, so
 * this is the price as tagged, less the discount — the same amount the
 * server saves as line_total and the POS charges.
 */
export function quoteLineAmount(quantity: number, unitPrice: number, discount: number): number {
  return round2(quantity * unitPrice - discount);
}

export interface QuoteLineDraft {
  product_id: number;
  name: string;
  sku: string;
  quantity: string;
  unit_price: string;
  discount: string;
}

export interface QuoteFormValues {
  store_id: string;
  customer_id: number | null;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  customer_address: string;
  quote_date: string;
  valid_until: string;
  notes: string;
  lines: QuoteLineDraft[];
}

export function emptyQuoteForm(): QuoteFormValues {
  return {
    store_id: '',
    customer_id: null,
    customer_name: '',
    customer_phone: '',
    customer_email: '',
    customer_address: '',
    quote_date: companyToday(),
    valid_until: companyDaysAgo(-DEFAULT_VALIDITY_DAYS),
    notes: '',
    lines: [],
  };
}

export function lineIsInvalid(l: QuoteLineDraft): boolean {
  const qty = num(l.quantity);
  const price = num(l.unit_price);
  const discount = num(l.discount);
  return !(qty > 0) || l.unit_price.trim() === '' || price < 0 || discount < 0 || discount > round2(qty * price);
}
