export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T | null;
  errors: Record<string, string> | null;
  meta: { page: number; per_page: number; total: number; last_page: number } | null;
}

export interface AuthUser {
  id: number;
  company_id: number;
  role_id: number | null;
  role_name: string | null;
  name: string;
  email: string;
  username: string;
  permissions: string[];
  /** The company's ISO 4217 code, carried on the auth payload because every role needs it to render money and none of them share a permission that would gate it. See AuthController::attachCompanyProfile. */
  currency: string;
  /** 'vat' (Philippine VAT) or 'gst' — presentation only, see src/regional.ts. */
  tax_system: string;
  /** Whether the business charges tax at all (companies.is_bir_registered). Absent on an older login payload, treated as on. */
  tax_enabled?: boolean;
  /** The company's timezone (e.g. Asia/Manila) — what "today" means for date presets and the dashboard. */
  timezone?: string;
  /** Minutes of no activity before the POS screen locks itself, 0 = never. A cashier can still always lock it by hand regardless — see pos/useIdleLock. */
  pos_lock_idle_minutes: number;
  /** Master switch for the whole Customer Loyalty feature (points + loyalty card) — off hides every points/card UI outright, not just the ability to earn new ones. See AuthController::attachCompanyProfile / AddLoyaltyEnabledToCompanies. */
  loyalty_enabled: boolean;
  /** Whether daily end-of-day Z-readings are expected (BIR, Philippines) — drives the close-and-Z option and missing-Z warnings. Absent on an older login payload, treated as on. */
  z_readings_enabled?: boolean;
}

/** A Back Office teammate who holds chat.access — the "start a new conversation" picker's contact list (both for a new direct message and for who can be added to a group). See ChatController::contacts(). */
export interface ChatContact {
  id: number;
  name: string;
  email: string;
  role_id: number;
}

/** One row per conversation (direct or group), not per message — ChatController::conversations(). */
export interface ChatConversation {
  id: number;
  type: 'direct' | 'group';
  /** For 'direct', the OTHER participant's name; for 'group', the group's own name. */
  name: string;
  member_count: number;
  last_message: string;
  /** True if the most recent message was deleted by its sender — `last_message` is then an empty string; show "This message was deleted" instead. */
  last_message_deleted: boolean;
  last_message_at: string | null;
  last_message_from_me: boolean;
  /** Who sent the last message — mainly useful for a group's list preview ("Maria: On my way"); null if there are no messages yet. */
  last_message_sender_name: string | null;
  unread_count: number;
}

/** A conversation's current, active membership — ChatController::messages() bundles this in with the thread itself, since viewing a thread already loads everything a "group info" view needs. */
export interface ChatConversationMember {
  user_id: number;
  name: string;
  email: string;
  joined_at: string;
}

export interface ChatMessage {
  id: number;
  company_id: number;
  conversation_id: number;
  sender_id: number;
  /** Only present on messages fetched via GET /chat/messages (joined server-side) — a message just POSTed back from send() won't have it, but it's always the caller's own, so it's never needed there. */
  sender_name?: string;
  /** Empty once deleted_at is set — the text itself is cleared server-side, not just hidden. See ChatMessageModel::softDelete(). */
  body: string;
  /** Null = not deleted. Only the message's own sender can ever set this. */
  deleted_at: string | null;
  created_at: string;
}

export interface Unit {
  id: number;
  name: string;
  abbreviation: string;
  decimal_places: number;
}

export interface TaxRate {
  id: number;
  name: string;
  rate: string;
  is_default: string | number;
  /**
   * The protected standard rate for its regime (12% VAT / 10% GST) —
   * never deletable, by this row's own id, either through the ordinary
   * Tax tab (TaxesController::delete) or through "Reset configuration"
   * (SystemResetController::reset). Server-set only; there's no create/
   * update field for it. See AddIsSystemToTaxRates.
   */
  is_system?: string | number;
  /**
   * The single-letter BIR receipt flag — V(atable), E(xempt),
   * Z(ero-rated), N(on-VAT). Server-derived from the rate's
   * classification (TaxService::indicator), never stored or edited, so it
   * can't disagree with how a line using this rate is actually taxed.
   * Optional because endpoints other than /taxes return bare rate rows.
   */
  indicator?: 'V' | 'E' | 'Z' | 'N';
}

export interface Product {
  id: number;
  company_id: number;
  category_id: number | null;
  unit_id: number | null;
  tax_rate_id: number | null;
  sku: string;
  barcode: string | null;
  name: string;
  description: string | null;
  /** Relative to the backend's public/ root — build a loadable URL with assetUrl() from api/client. */
  image_path: string | null;
  minimum_stock: string;
  is_active: string | number;
  track_inventory: string | number;
}

/** `GET /products/catalog` row — a product with its names resolved and its figures at one branch. */
export interface CatalogProduct extends Product {
  category_name: string | null;
  unit: string | null;
  tax_name: string | null;
  tax_rate: string | null;
  cost_price: string | null;
  selling_price: string | null;
  /** Null when this branch has never had stock of it. */
  stock_quantity: string | null;
  reorder_level: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** `GET /products/catalog/summary` — counts for one branch. */
export interface CatalogSummary {
  store_id: number;
  store_name: string | null;
  company_name: string | null;
  total: number;
  active: number;
  inactive: number;
  no_price: number;
  no_photo: number;
  no_category: number;
  out_of_stock: number;
}

/** One row's outcome from `POST /products/bulk` — used by both the Bulk Add grid and the CSV import preview. */
export interface BulkProductResult {
  index: number;
  success: boolean;
  data?: Product;
  error?: string;
}

export interface BulkProductResponse {
  results: BulkProductResult[];
  created: number;
  failed: number;
}

/** A Product as returned by `GET /products?store_id=` — price and on-hand stock resolved for that one store, null if unpriced/never-stocked there. */
export interface ProductWithStorePrice extends Product {
  cost_price: string | null;
  selling_price: string | null;
  stock_quantity: string | null;
}

/** One row of `GET /products/{id}/prices` — every company store, priced or not. */
export interface StoreProductPrice {
  store_id: number;
  store_name: string;
  cost_price: string | null;
  selling_price: string | null;
  /** Whether this store has starred the product for its POS Favorites shortcut. Separate from the price — saved the moment it's toggled, not with Save Prices. */
  is_favorite?: boolean;
}

export interface Company {
  id: number;
  trade_name: string;
  legal_name: string | null;
  /** Relative path (e.g. "uploads/companies/1_ab3f.png") — resolve with assetUrl() before use as an <img src>, same convention as a product's image_path. Set via POST/DELETE /companies/{id}/logo, never through the plain company PUT alone (see CompaniesController::uploadLogo). */
  logo_path: string | null;
  tax_id: string | null;
  is_vat_registered: string | number;
  vat_registration_number: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  currency: string;
  /** Which tax regime this company's wording and receipts follow. Presentation only — the arithmetic is identical either way. See src/regional.ts. */
  tax_system: string;
  timezone: string;
  /** Daily end-of-day Z-readings expected (BIR, Philippines); off for GST companies by default. */
  z_readings_enabled?: string | number;
  is_active: string | number;
  /** Points earned per ₱100 of a sale's total, applied automatically at checkout when a customer is attached. 0 = disabled. */
  loyalty_points_per_100: string | number;
  /** Master switch for the whole Customer Loyalty feature — off hides every points/card UI outright, separate from the earn rate above. See AddLoyaltyEnabledToCompanies. */
  loyalty_enabled: string | number;
  /** Minutes of no activity before the POS screen locks itself, 0 = never (manual locking still always works). See pos/useIdleLock. */
  pos_lock_idle_minutes: string | number;
  /** Whether a supervisor must sign off before the POS drops a single cart line. Defaults to 0 — a mis-scan correction is logged, not blocked. See VoidApprovalDialog. */
  require_item_void_approval: string | number;
  /** Whether a supervisor must sign off before the whole cart is cancelled. Defaults to 1 — rare and high-signal, so the friction is worth it. */
  require_cancel_approval: string | number;
  /** Settings → Security: a supervisor signs off on POS returns and replacements. Defaults to on. */
  require_return_approval?: string | number;
  /** Settings → Security: a supervisor signs off on a charge (utang) sale. Defaults to on. */
  require_charge_approval?: string | number;
  /** Settings → Security → Selling: the POS may sell a tracked item past what the branch has on hand (stock goes negative). Defaults to on. */
  allow_zero_stock_sales?: string | number;
  /** Whether a supervisor must sign off before Manual Discount can be applied. Defaults to 1 — the one discount type with no statutory rate or business policy behind it. */
  require_manual_discount_approval: string | number;
  /** A starting point DiscountDialog pre-fills into its percent field for this type — not an enforced ceiling, the cashier can still type a different number. Null/blank means no default is configured. */
  default_regular_discount_percent: string | number | null;
  default_promo_discount_percent: string | number | null;
  default_employee_discount_percent: string | number | null;
  default_member_discount_percent: string | number | null;
  default_wholesale_discount_percent: string | number | null;
  /** Which boundary sales.transaction_no resets on — separate from, and unrelated to, invoice_series' own numbering (see InvoiceSeriesTab's Transaction Numbering card). */
  transaction_no_reset_rule: 'per_session' | 'per_register' | 'per_day';
  /** Optional cosmetic prefix for the formatted transaction number, e.g. "TX-". Null/blank means none. */
  transaction_no_prefix: string | null;
  /** Zero-padded digit count for the formatted transaction number. 0 means print the bare number with no padding. */
  transaction_no_length: string | number;
  /** Off = not registered with the BIR yet, so no tax is charged on anything and no BIR detail prints. Enforced server-side in SalesController, not just hidden. */
  is_bir_registered: string | number;
}

export interface Store {
  id: number;
  company_id: number;
  name: string;
  code: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  is_active: string | number;
  /** A closing message printed at the BOTTOM of this store's own receipts — "Thank you, come again", a return policy, a promo, etc. The header is a fixed structured block (name/address/TIN/VAT Reg TIN/Serial/MIN below), so free text has no place there; this is the receipt's one free-text slot. Frozen onto each sale at checkout (Sale.store_receipt_footer_note is the copy a receipt actually reads), so editing this never rewrites a receipt already issued. */
  receipt_footer_note: string | null;
  /** BIR-mandated identifiers printed in the receipt's header — VAT Registration TIN, the POS unit's serial number, and its Machine Identification Number. Each frozen onto the sale at checkout, same as receipt_footer_note. */
  vat_reg_tin: string | null;
  pos_serial_no: string | null;
  min_no: string | null;
  /** BIR Permit to Use number for this branch's accredited terminal, printed on every receipt it issues. */
  ptu_number: string | null;
  /** Whether the three fields above actually print on this store's receipts — independent of whether they're filled in. Checked once at checkout (SalesController::create), so toggling this never changes a receipt already issued. */
  show_bir_details: string | number;
  /** This store's own opening-float default — every register in the store uses it unconditionally (see AddOpeningFloatToStores; a register carries no such configuration of its own at all). */
  opening_float_mode: OpeningFloatMode;
  /** Only meaningful when opening_float_mode is 'fixed'/'fixed_confirm'. */
  default_opening_float: string | null;
}

/** Three ways a cash session can start — see StoreModel's own notes (backend) on the modes and why 'fixed'/'fixed_confirm' resolve to the exact same number server-side regardless of what a client sends. Configured per-store only (Store.opening_float_mode) — a register has no configuration of its own, see Register's own effective_* fields below. */
export type OpeningFloatMode = 'manual' | 'fixed' | 'fixed_confirm';

export interface Register {
  id: number;
  store_id: number;
  name: string;
  code: string;
  is_active: string | number;
  /** This register's own store's opening_float_mode, resolved server-side (RegisterModel::resolveOpeningFloat()) — added purely so the POS's own register picker (OpenRegisterScreen) doesn't need a second request just to find out how a register it's about to open actually starts. */
  effective_opening_float_mode: OpeningFloatMode;
  /** The float paired with effective_opening_float_mode. */
  effective_opening_float: string | null;
  /** Sales rung up on this terminal are practice only: marked, excluded from every total, report and reading, and never given a real BIR invoice number. */
  is_training_mode: string | number;
}

/** `code` (not `id`) is what a Payment.method / payments.method value actually holds — see PaymentPanel.tsx. */
export interface PaymentMethodOption {
  id: number;
  name: string;
  code: string;
  is_active: string | number;
}

export interface CashSession {
  id: number;
  register_id: number;
  user_id: number;
  opened_at: string;
  closed_at: string | null;
  opening_balance: string;
  closing_balance: string | null;
  expected_balance: string | null;
  difference: string | null;
  status: 'open' | 'closed';
  notes: string | null;
}

/** A paid-in/paid-out against an open drawer that isn't a sale — petty cash, a change-fund top-up. Recorded from the Back Office's Cash Drawers screen; feeds Expected Cash at close time. */
export interface CashMovement {
  id: number;
  cash_session_id: number;
  type: 'cash_in' | 'cash_out';
  amount: string;
  reason: string | null;
  user_id: number | null;
  /** Who recorded it (joined in by the movements endpoint). */
  user_name?: string | null;
  created_at: string;
}

/** A drawer session as the Back Office list shows it — names joined in; an open drawer's expected_balance is live. */
export interface CashSessionRow extends CashSession {
  register_name: string | null;
  store_id: number | null;
  store_name: string | null;
  cashier_name: string | null;
}

/** The cards above the Cash Drawers list. Open counts are as of now; the rest follow the branch, terminal and date filters. */
export interface CashSessionsSummary {
  open_count: number;
  open_float: number;
  closed_count: number;
  short_count: number;
  short_total: number;
  over_count: number;
  over_total: number;
  balanced_count: number;
  net_difference: number;
  counted_total: number;
  company_name: string | null;
}

export interface CashSessionSummary {
  opening_balance: number;
  cash_sales_total: number;
  cash_in_total: number;
  cash_out_total: number;
  /** Cash handed back over this drawer for returns done at the POS — already subtracted from expected_balance. */
  cash_refund_total: number;
  /** Cash taken toward customers' utang at this register — already added to expected_balance. */
  collections_total?: number;
  expected_balance: number;
  /** Item voids this cashier made during the shift, and their value — the outlier-spotting figures on the close-out sheet. */
  void_count: number;
  void_total: number;
  /** Whole-cart cancellations during the shift. */
  cancel_count: number;
}

export interface Customer {
  id: number;
  customer_code: string;
  first_name: string;
  last_name: string;
  name: string;
  email: string | null;
  mobile: string | null;
  address: string | null;
  is_active: string | number;
  points?: number | null;
  loyalty_card_id?: number | null;
  card_number?: string | null;
}

export interface PointsHistoryEntry {
  id: number;
  customer_id: number;
  loyalty_card_id: number;
  points_delta: number;
  balance_after: number;
  note: string | null;
  created_by: number | null;
  created_by_name: string | null;
  created_at: string;
}

export interface LoyaltyCard {
  id: number;
  customer_id: number;
  card_number: string;
  status: 'active' | 'inactive' | 'blocked' | 'lost';
  points: string | number;
  balance: string;
}

/** As returned by `GET /stores/{id}/baggers` — active Bagger-role users assigned to that store. See UserStoreModel::baggerQuery() for the exact column list. */
export interface Bagger {
  id: number;
  name: string;
  username: string;
  phone: string | null;
}

export interface SaleResponse {
  id: number;
  invoice_number: string;
  subtotal: string;
  discount_total: string;
  /** BIR RR 7-2010 documentation for a Senior Citizen/PWD/5% BNPC line on this sale, if any — see AddDiscountHolderToSales. */
  discount_holder_name: string | null;
  discount_id_number: string | null;
  tax_total: string;
  total: string;
  amount_paid: string;
  change_due: string;
}

export interface Receipt {
  sale_id: number;
  company: {
    name: string | null;
    tin: string | null;
    /** The business's current logo (read live, not frozen at checkout — see AddLogoPathToCompanies), for the browser/window.print() receipt. Resolve with assetUrl(). Null when there's no logo. */
    logo_path: string | null;
    /**
     * The same logo, pre-converted to ESC/POS raster bytes for the
     * Bluetooth thermal-printer path — see EscPosImageService on the
     * backend for why this is computed server-side rather than in the
     * browser. Null whenever logo_path is null, or the file couldn't be
     * rasterized.
     */
    logo_escpos: { width: number; height: number; bytes_base64: string } | null;
  };
  store: {
    name: string | null;
    address: string | null;
    vat_reg_tin: string | null;
    pos_serial_no: string | null;
    min_no: string | null;
    /** BIR Permit to Use number for this terminal — printed on every receipt an accredited machine issues. */
    ptu_number: string | null;
  };
  /** The Sold To block a VAT invoice carries for a business purchase. All-null on an ordinary walk-in sale. */
  buyer: {
    name: string | null;
    address: string | null;
    tin: string | null;
    business_style: string | null;
  };
  /** Rung up while the terminal was in training mode — not a valid invoice, and excluded from every total and reading. */
  is_training: boolean;
  /** This receipt has been printed before, so this copy must be marked a duplicate. */
  is_reprint: boolean;
  /** Store.receipt_footer_note, frozen at checkout — prints at the very bottom of the receipt, physically far from the `store` header block above, hence its own top-level field rather than nested under `store`. */
  footer_note: string | null;
  invoice_number: string;
  /** A plain per-shift counter, distinct from invoice_number and separately configurable (company.transaction_no_reset_rule/prefix/length) — see InvoiceSeriesTab's Transaction Numbering card. Null under the per_session rule when no cash session was attached. */
  transaction_no: string | null;
  date: string;
  cashier: string | null;
  bagger: string | null;
  customer: string | null;
  loyalty_card_number: string | null;
  /** BIR RR 7-2010 documentation for a Senior Citizen/PWD/5% BNPC line on this sale — null unless at least one item below carries a government discount_type. */
  discount_holder_name: string | null;
  discount_id_number: string | null;
  items: Array<{
    name: string;
    sku: string;
    quantity: string;
    unit_price: string;
    discount: string;
    /** One of discountTypes.ts's nine codes, or null for no discount / a sale predating this feature. */
    discount_type: string | null;
    tax_amount: string;
    line_total: string;
    /** V/E/Z/N, derived from the line's own persisted tax_type — how this item was taxed at the time of sale, not how its product would be taxed today. */
    tax_indicator: 'V' | 'E' | 'Z' | 'N';
  }>;
  subtotal: string;
  discount_total: string;
  /** Frozen at checkout from Store::show_bir_details — whether the VAT/VAT Exempt/Zero Rated breakdown below should print, on top of already gating store.vat_reg_tin/pos_serial_no/min_no. The figures themselves are always present; this is a display policy, not a claim the sale had no VAT. */
  show_bir_details: boolean;
  /** The VAT-exclusive base of the taxable lines. BIR requires this printed alongside the VAT itself — the tax alone doesn't say what was taxed to arrive at it. */
  vatable_sales: number;
  vat_amount: number;
  vat_exempt_amount: number;
  zero_rated_amount: number;
  non_vat_amount: number;
  total: string;
  payments: Array<{ method: string; amount: string; reference: string | null }>;
  amount_paid: string;
  change_due: string;
  status: string;
}

export interface Category {
  id: number;
  company_id: number;
  parent_id: number | null;
  name: string;
  description: string | null;
  is_active: string | number;
}

export interface Supplier {
  id: number;
  company_id: number;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  tax_id: string | null;
  is_active: string | number;
}

export interface Inventory {
  id: number;
  product_id: number;
  store_id: number;
  quantity: string;
  reorder_level: string;
  product_name?: string;
  sku?: string;
  store_name?: string;
}

export interface InventoryTransaction {
  id: number;
  inventory_id: number;
  product_id: number;
  store_id: number;
  type: 'purchase' | 'sale' | 'return' | 'adjustment' | 'transfer_in' | 'transfer_out';
  quantity: string;
  balance_after: string;
  reference_type: string | null;
  reference_id: number | null;
  user_id: number | null;
  notes: string | null;
  created_at: string;
}

/** `GET /inventory/movements` row — a movement with its names and cause already resolved. */
export interface InventoryMovement extends InventoryTransaction {
  product_name: string | null;
  product_sku: string | null;
  unit: string | null;
  store_name: string | null;
  user_name: string | null;
  /** The PO number, sale invoice, return number, or (for a transfer) the other branch. */
  reference_label: string | null;
}

/** `GET /inventory/stock` row — one tracked product at one branch, zero if never stocked there. */
export interface InventoryStockRow {
  product_id: number;
  name: string;
  sku: string;
  barcode: string | null;
  category_id: number | null;
  category_name: string | null;
  unit: string | null;
  decimal_places: number | string | null;
  inventory_id: number | null;
  quantity: string;
  reorder_level: string;
  stock_updated_at: string | null;
  cost_price: string | null;
  selling_price: string | null;
}

/** `GET /inventory/summary` — totals for one branch. */
export interface InventorySummary {
  store_id: number;
  products: number;
  units: string;
  cost_value: string;
  retail_value: string;
  in_stock_count: number;
  low_count: number;
  out_count: number;
  company_name: string | null;
  store_name: string | null;
  store_code: string | null;
  store_address: string | null;
}

/** `GET /inventory/by-product/{id}` row — one product's stock at one branch. */
/** GET /products/{id}/minimum-stock — has_level false: the branch has no level of its own yet and uses the product's minimum_stock. */
export interface ProductMinimumStock {
  store_id: number;
  store_name: string;
  store_code: string | null;
  is_active: number;
  minimum_stock: string;
  has_level: boolean;
}

export interface ProductStockByStore {
  id: number;
  store_id: number;
  store_name: string;
  store_code: string | null;
  quantity: string;
  reorder_level: string;
  updated_at: string | null;
}

export interface PurchaseOrder {
  id: number;
  company_id: number;
  store_id: number;
  supplier_id: number;
  user_id: number;
  po_number: string;
  status: 'draft' | 'approved' | 'received' | 'cancelled';
  order_date: string | null;
  expected_date: string | null;
  received_date: string | null;
  subtotal: string;
  tax_total: string;
  total: string;
  notes: string | null;
  approved_by?: number | null;
  approved_at?: string | null;
  created_at?: string | null;
  /** Resolved server-side on list and detail responses (see PurchasesController::withNames). */
  supplier_name?: string | null;
  store_name?: string | null;
  item_count?: number;
  /** Sum of every line's quantity, as a DECIMAL string. */
  total_quantity?: string;
}

export interface PurchaseOrderItem {
  id: number;
  purchase_order_id: number;
  product_id: number;
  product_name: string | null;
  product_sku: string | null;
  unit_abbreviation?: string | null;
  tax_rate_id: number | null;
  /** The product's current tax rate — what the line is taxed at if the draft is saved again. */
  product_tax_rate_id?: number | null;
  quantity: string;
  unit_cost: string;
  tax_rate: string;
  /** Quantity × unit cost, before any Sales Tax. */
  line_total: string;
  received_quantity: string;
}

/** `GET /purchases/{id}` — everything the detail view and the printed PO need, in one response. */
export type StocktakeStatus = 'in_progress' | 'completed' | 'cancelled';

export interface Stocktake {
  id: number;
  store_id: number;
  reference: string;
  status: StocktakeStatus;
  category_id: number | null;
  notes: string | null;
  started_by: number | null;
  completed_by: number | null;
  completed_at: string | null;
  cancelled_at: string | null;
  created_at: string | null;
  /** Resolved server-side (see StocktakesController::withNames). */
  store_name: string | null;
  category_name: string | null;
  started_by_name: string | null;
  completed_by_name: string | null;
  total_items: number;
  counted_items: number;
  /** Counted lines whose count differs from the system figure at count time. */
  variance_items: number;
  /** Units counted above / below the system figure at count time, across counted lines. */
  units_over: number;
  units_short: number;
  /** Only on the response to POST /stocktakes/{id}/complete. */
  result?: { adjusted_lines: number; units_added: number; units_removed: number };
}

export interface StocktakeItem {
  id: number;
  product_id: number;
  product_name: string;
  product_sku: string | null;
  product_barcode: string | null;
  unit_abbreviation: string | null;
  unit_decimal_places: number;
  /** Null until counted. DECIMAL strings. */
  counted_quantity: string | null;
  /** The system's on-hand figure when the line was last counted. */
  system_quantity: string | null;
  /** What completing posted for this line (0 when it matched); null before completion or if never counted. */
  adjusted_quantity: string | null;
  counted_at: string | null;
  /** On hand at the branch right now. */
  current_quantity: string;
  /** counted − system_quantity; null until counted. */
  variance: number | null;
}

export type QuotationStatus = 'draft' | 'sent' | 'converted' | 'cancelled';

export interface Quotation {
  id: number;
  company_id: number;
  store_id: number;
  customer_id: number | null;
  user_id: number | null;
  quote_number: string;
  status: QuotationStatus;
  quote_date: string | null;
  valid_until: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  customer_address: string | null;
  /** VAT-exclusive amount; `total` is what the customer pays (see QuotationsController::buildLines). */
  subtotal: string;
  discount_total: string;
  tax_total: string;
  total: string;
  notes: string | null;
  sent_at: string | null;
  sale_id: number | null;
  converted_at: string | null;
  created_at?: string | null;
  /** Resolved server-side on list and detail responses (see QuotationsController::withNames). */
  store_name?: string | null;
  created_by_name?: string | null;
  item_count?: number;
  /** Open (draft/sent) and past its valid-until date. Derived, never stored. */
  is_expired?: boolean;
}

export interface QuotationItem {
  id: number;
  quotation_id: number;
  product_id: number;
  product_name: string | null;
  product_sku: string | null;
  unit_abbreviation?: string | null;
  tax_rate_id: number | null;
  quantity: string;
  unit_price: string;
  discount: string;
  tax_rate: string;
  tax_amount: string;
  line_total: string;
}

export interface QuotationDetail extends Quotation {
  store: { id: number; name: string; code: string | null; address: string | null; phone: string | null; email: string | null } | null;
  company: {
    trade_name: string;
    legal_name: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    tax_id: string | null;
    logo_path: string | null;
  } | null;
  converted_by_name: string | null;
  sale: { id: number; invoice_number: string | null; transaction_no: string | null; total: string } | null;
  items: QuotationItem[];
}

export type QuotationSummary = Record<QuotationStatus, { count: number; value: string }> & { expired: number };

export interface PurchaseOrderDetail extends PurchaseOrder {
  supplier: {
    id: number;
    name: string;
    contact_name: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    tax_id: string | null;
  } | null;
  store: { id: number; name: string; code: string | null; address: string | null; phone: string | null; email: string | null } | null;
  company: {
    trade_name: string;
    legal_name: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    tax_id: string | null;
    logo_path: string | null;
  } | null;
  created_by_name: string | null;
  approved_by_name: string | null;
  items: PurchaseOrderItem[];
}

/** `GET /purchases/summary` — order count and value per status, within the caller's store scope. */
export type PurchaseOrderSummary = Record<PurchaseOrder['status'], { count: number; value: string }>;

export interface SalesReturn {
  id: number;
  sale_id: number;
  store_id: number;
  user_id: number;
  customer_id: number | null;
  return_number: string;
  reason: string | null;
  status: 'pending' | 'completed' | 'cancelled';
  total_refund: string;
  /** Payment method code the money went back by ('cash', 'gcash', …). Null on returns made before POS returns existed. */
  refund_method: string | null;
  /** The drawer a cash refund came out of. */
  cash_session_id: number | null;
  approved_by: number | null;
  approved_at: string | null;
  return_date: string;
  register_id?: number | null;
  invoice_number?: string | null;
  store_name?: string | null;
  store_code?: string | null;
  register_name?: string | null;
  cashier_name?: string | null;
  approved_by_name?: string | null;
  /** Total quantity returned across the lines. */
  units?: string;
}

/** GET /returns/summary — completed refunds only for the money figures. */
export interface ReturnsSummary {
  return_count: number;
  refund_total: string;
  cash_total: string;
  non_cash_total: string;
  units: string;
  completed_count: number;
  pending_count: number;
  cancelled_count: number;
  by_reason: { reason: string; count: number; total: string }[];
  company_name: string | null;
}

/** GET /customers/directory row — a customer with what the business knows about them. */
export interface CustomerDirectoryRow {
  id: number;
  customer_code: string;
  first_name: string;
  last_name: string;
  name: string;
  email: string | null;
  mobile: string | null;
  address: string | null;
  is_active: string | number;
  created_at: string;
  card_number: string | null;
  visits: string;
  /** Completed sales before returns. */
  bought: string;
  /** Completed refunds on those sales. */
  refunded: string;
  /** bought − refunded: what the customer actually kept paying for. */
  spent: string;
  last_visit: string | null;
  /** Null when loyalty is off or the viewer can't see points. */
  points: string | number | null;
  /** What they owe on their utang account. */
  balance?: string;
  credit_limit?: string;
}

/** GET /customers/{id}/account — a customer's utang account. */
export interface CustomerAccount {
  customer_id: number;
  name: string;
  balance: number;
  credit_limit: number;
  available: number;
  aging: AccountAging & { oldest_days: number | null };
  entries: CustomerAccountEntry[];
}

export interface AccountAging {
  current: number;
  days_31_60: number;
  days_61_90: number;
  over_90: number;
}

export interface CustomerAccountEntry {
  id: number;
  type: 'charge' | 'payment' | 'adjustment';
  /** Signed: + charged, − paid. */
  amount: string;
  balance_after: string;
  method: string | null;
  reference: string | null;
  notes: string | null;
  created_at: string;
  sale_id: number | null;
  invoice_number: string | null;
  store_name: string | null;
  created_by_name: string | null;
  approved_by_name: string | null;
}

export interface CustomerDirectorySummary {
  total: number;
  active: number;
  inactive: number;
  new_this_month: number;
  never_bought: number;
  lapsed: number;
  lapsed_days: number;
  /** Net of refunds. */
  spent_total: string;
  refunded_total: string;
  /** Utang owed to the business, how many customers owe it, and its age. */
  receivable?: string;
  owing?: number;
  aging?: AccountAging;
  with_points: number;
  points_outstanding: number;
  points_visible: boolean;
  company_name: string | null;
}

/** GET /suppliers/directory row — a supplier with its ordering history (branches the viewer can see). */
export interface SupplierDirectoryRow {
  id: number;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  tax_id: string | null;
  is_active: string | number;
  created_at: string;
  orders: string;
  /** Draft or approved, not yet received. */
  open_orders: string;
  open_value: string;
  received_total: string;
  last_order: string | null;
}

export interface SupplierDirectorySummary {
  total: number;
  active: number;
  inactive: number;
  with_open: number;
  open_orders: number;
  open_value: string;
  recent: number;
  dormant: number;
  never: number;
  recent_days: number;
  received_total: string;
  received_this_month: string;
  company_name: string | null;
}

/** GET /suppliers/{id}/orders */
export interface SupplierOrder {
  id: number;
  po_number: string;
  status: 'draft' | 'approved' | 'received' | 'cancelled';
  order_date: string;
  expected_date: string | null;
  received_date: string | null;
  total: string;
  store_name: string | null;
}

/** GET /customers/{id}/purchases */
export interface CustomerPurchase {
  id: number;
  invoice_number: string;
  sale_date: string;
  total: string;
  store_name: string | null;
  units: string;
  /** Completed refunds against this sale. */
  refunded: string;
}

/** A sale line with how much of it can still be returned — GET /returns/eligible-items. */
export interface ReturnableItem {
  id: number;
  product_id: number;
  product_name?: string;
  quantity: string;
  unit_price: string;
  returned_quantity: number;
  remaining_quantity: number;
}

export interface ReturnItem {
  id: number;
  return_id: number;
  sale_item_id: number;
  product_id: number;
  quantity: string;
  unit_price: string;
  refund_amount: string;
  product_name?: string;
  remaining_quantity?: number;
}

export interface AdminUser {
  id: number;
  company_id: number;
  role_id: number | null;
  name: string;
  email: string | null;
  username: string;
  phone: string | null;
  is_active: string | number;
  last_login_at: string | null;
}

export interface Role {
  id: number;
  company_id: number;
  name: string;
  description: string | null;
  is_system: string | number;
}

export interface Permission {
  id: number;
  name: string;
  slug: string;
  description: string | null;
}

export interface SalesAggregate {
  sale_count: string;
  subtotal: string;
  discount_total: string;
  tax_total: string;
  total: string;
  /** Only on /reports/sales-summary: refunds made in the same period (not taken off `total`). */
  return_count?: number;
  refund_total?: string;
}

/** GET /reports/returns-summary */
export interface ReturnsSummaryReport {
  days: { date: string; return_count: string; units: string; refund_total: string; cash_total: string }[];
  reasons: { reason: string; return_count: string; refund_total: string }[];
  methods: { method: string; return_count: string; refund_total: string }[];
}

/** GET /reports/returns-by-cashier — `self_approved`: returns nobody else signed off on. */
export interface ReturnsByCashierRow {
  user_id: number;
  cashier_name: string | null;
  return_count: string;
  units: string;
  refund_total: string;
  cash_total: string;
  self_approved: string;
  approvers: string | null;
  sales_total: number;
}

/** GET /reports/returns-by-branch */
export interface ReturnsByBranchRow {
  store_id: number;
  store_name: string | null;
  store_code: string | null;
  return_count: string;
  units: string;
  refund_total: string;
  sales_total: number;
}

export interface DailySales extends SalesAggregate {
  date: string;
}

export interface MonthlySales extends SalesAggregate {
  month: string;
}

export interface StoreSales extends SalesAggregate {
  store_id: number;
  store_name: string | null;
}

export interface CashierSales extends SalesAggregate {
  user_id: number;
  cashier_name: string | null;
}

/** GET /reports/bagger-performance — one row per salesman (the role was called Bagger). Refunds are those made in the period on that salesman's sales; commission = commission_rate × (total − refund_total). */
export interface BaggerSales extends SalesAggregate {
  bagger_id: number;
  bagger_name: string | null;
  return_count: number;
  refund_total: string;
  commission_base: string;
  commission_rate: number;
  commission: string;
}

export interface ProductSales {
  product_id: number;
  product_name: string | null;
  product_sku: string | null;
  total_quantity: string;
  total_revenue: string;
  order_count: string;
}

export interface CategorySales {
  category_id: number | null;
  category_name: string;
  total_quantity: string;
  total_revenue: string;
}

export interface PaymentMethodSales {
  method: string;
  payment_count: string;
  total_amount: string;
}

export interface VatSummary {
  vatable_sales: number;
  vat_amount: number;
  vat_exempt_sales: number;
  zero_rated_sales: number;
  non_vat_sales: number;
  total_sales: number;
}

/**
 * One row per invoice from GET /reports/sales-book — the per-invoice
 * detail behind VatSummary's totals, in the shape an examiner reconciles
 * against receipts and Z-readings (see ReportsController::salesBook).
 * Buyer fields are null on a plain walk-in sale with no customer
 * attached.
 */
export interface SalesBookRow {
  sale_date: string;
  invoice_number: string;
  customer_name: string | null;
  customer_tin: string | null;
  customer_address: string | null;
  business_style: string | null;
  vatable_sales: number;
  vat_amount: number;
  vat_exempt_sales: number;
  zero_rated_sales: number;
  non_vat_sales: number;
  discount_total: number;
  total: number;
}

/** One row per discount type from GET /reports/discount-summary. `discount_type` is null for a discount applied before discount types existed — see ReportsController::discountedLinesBuilder. */
export interface DiscountTypeSummary {
  discount_type: string | null;
  line_count: string | number;
  sale_count: string | number;
  discount_total: string;
  /** What those lines actually rang up at after the discount — add discount_total for the pre-discount figure. */
  net_total: string;
}

export interface DiscountCashierSummary {
  user_id: number;
  cashier_name: string | null;
  line_count: string | number;
  sale_count: string | number;
  discount_total: string;
}

/** One discounted line from GET /reports/discount-details. With the three government types selected this is the SC/PWD register — hence the holder name/ID, which come from the parent sale and are null on every other type. */
export interface DiscountDetail {
  sale_item_id: number;
  sale_id: number;
  invoice_number: string;
  sale_date: string;
  discount_holder_name: string | null;
  discount_id_number: string | null;
  cashier_name: string | null;
  product_name: string | null;
  quantity: string;
  unit_price: string;
  discount_type: string | null;
  discount: string;
  line_total: string;
  tax_type: string | null;
}

export interface InventoryValuation {
  store_id: number;
  product_count: string;
  total_cost_value: string;
}

export interface CurrentStockRow {
  id: number;
  product_id: number;
  store_id: number;
  quantity: string;
  reorder_level: string;
  updated_at: string;
  product_name: string;
  sku: string;
  category_id: number | null;
  unit: string | null;
  cost_value: string;
}

export interface StockMovementRow {
  type: string;
  movement_count: string;
  net_quantity: string;
}

export interface StockAdjustmentRow {
  id: number;
  product_id: number;
  store_id: number;
  quantity: string;
  balance_after: string;
  notes: string | null;
  created_at: string;
  product_name: string;
  sku: string;
}

export interface StockTransferRow {
  id: number;
  product_id: number;
  store_id: number;
  type: string;
  quantity: string;
  balance_after: string;
  created_at: string;
  product_name: string;
  sku: string;
  store_name: string;
}

/** One entry in a field-level diff, as recorded on an `update` AuditLog — see `changes`. */
export interface AuditLogFieldChange {
  old: unknown;
  new: unknown;
}

export interface AuditLog {
  id: number;
  company_id: number;
  user_id: number | null;
  user_name: string | null;
  action: string;
  entity_type: string;
  entity_id: number | null;
  entity_label: string | null;
  /**
   * For `create`/`delete`: the full row snapshot, field => value. For
   * `update` and most custom actions: field => { old, new }. Shape
   * depends on `action`, so it's read dynamically in the View modal
   * rather than typed precisely here.
   */
  changes: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}

/**
 * A BIR-style sales invoice numbering series — the Sales Invoice
 * Configuration module's own record (Settings → Sales Invoicing). One row
 * per (store, invoice_type, series_code); only one row per (store_id,
 * invoice_type) may be `status: 'active'` at a time, enforced server-side.
 * `starting_number`/`current_number`/`maximum_number` come back as strings
 * (BIGINT, same convention as Product.stock_quantity) to avoid JS number
 * precision loss well before 99,999,999 would ever actually risk it, and
 * so a plain numeric `<input>` can bind to them without a lossy round trip.
 */
export interface InvoiceSeries {
  id: number;
  company_id: number;
  store_id: number;
  /** Admin-defined text (e.g. "Sales Invoice", "VAT Invoice", "Non-VAT Invoice") — never a fixed set the app assumes for the caller. */
  invoice_type: string;
  series_code: string;
  prefix: string | null;
  suffix: string | null;
  starting_number: string;
  /** The last number actually issued — 0 (or starting_number - 1) means none yet. */
  current_number: string;
  maximum_number: string;
  number_length: string | number;
  /** Remaining-count thresholds (spec §5) at which the series table's Remaining column switches to a warning, then critical, color. */
  warning_threshold: string | number;
  critical_threshold: string | number;
  effective_from: string;
  effective_to: string | null;
  status: 'active' | 'inactive' | 'exhausted';
  created_by: number | null;
  updated_by: number | null;
  created_at: string;
  updated_at: string;
}

/** The day's headline numbers on the dashboard. Profit and net are null for callers without reports.view. */
export interface DashboardFigures {
  sales: number;
  transactions: number;
  average: number;
  units: number;
  customers: number;
  profit: number | null;
  /** Sales before VAT — what the margin is taken against. */
  net: number | null;
}

export interface DashboardData {
  date: string;
  is_today: boolean;
  /** The current hour on the server clock that sale times are recorded in. */
  now_hour: number;
  /** "same time yesterday" for today, "the day before" for a past date. */
  compare_label: string;
  today_sales: number;
  today_transactions: number;
  average_transaction: number;
  figures: DashboardFigures;
  previous: DashboardFigures;
  hourly: Array<{ hour: string; sale_count: string; total: string }>;
  /** The whole day before, hour by hour — the comparison line on the chart. */
  hourly_previous: Array<{ hour: string; sale_count: string; total: string }>;
  /** The 14 days ending on `date`; days with no sales are absent. */
  trend: Array<{ date: string; sale_count: string; total: string }>;
  top_products: Array<{
    product_id: number | null;
    product_name: string | null;
    total_quantity: string;
    total_revenue: string;
  }>;
  categories: Array<{ category_id: number | null; name: string; total: string }>;
  low_stock: Array<{
    id: number;
    product_id: number;
    store_id: number;
    quantity: string;
    reorder_level: string;
    product_name: string;
    sku: string;
    store_name?: string;
  }>;
  low_stock_count: number;
  out_of_stock_count: number;
  /** Cash is net of change given. */
  payment_breakdown: Array<{ method: string; payment_count: string; total_amount: string }>;
  sales_by_store: Array<{
    store_id: number;
    store_name: string | null;
    store_code?: string | null;
    transaction_count: string;
    total_sales: string;
  }>;
  recent_sales: Array<{
    id: number;
    invoice_number: string;
    sale_date: string;
    total: string;
    customer_name: string | null;
    store_name: string | null;
    cashier_name: string | null;
    /** Comma-separated payment method codes. */
    methods: string | null;
  }>;
  refunds: { count: number; total: number };
  open_drawers: number;
  voids: number;
  utang: { customers: number; total: number };
  /** Terminals with sales from an earlier day that no Z-reading covers yet. */
  missing_z?: number;
}

/**
 * The figures an X or Z reading reports. One shape for both: a Z is the
 * same reading written down and counted (see ReadingsController), so a
 * single type is what keeps the two from drifting apart on screen.
 * Money arrives as strings on a stored Z and numbers on a freshly
 * computed X, hence the union on every amount.
 */
export interface Reading {
  type: 'X' | 'Z';
  register_id: number;
  register_name: string | null;
  store_id: number;
  store_name?: string | null;
  min_no: string | null;
  pos_serial_no: string | null;
  ptu_number: string | null;
  z_counter: number;
  reset_counter: number;
  covers_from: string;
  covers_to: string;
  beginning_invoice_number: string | null;
  ending_invoice_number: string | null;
  beginning_grand_total: string | number;
  ending_grand_total: string | number;
  transaction_count: number;
  gross_sales: string | number;
  discount_total: string | number;
  net_sales: string | number;
  vatable_sales: string | number;
  vat_amount: string | number;
  vat_exempt_sales: string | number;
  zero_rated_sales: string | number;
  non_vat_sales: string | number;
  sc_discount_total: string | number;
  pwd_discount_total: string | number;
  bnpc_discount_total: string | number;
  other_discount_total: string | number;
  void_count: number;
  void_total: string | number;
  return_count: number;
  return_total: string | number;
}

/** A Z-reading as stored — a Reading plus the row's own identity. Never edited or deleted; see ZReadingModel. */
export interface ZReading extends Omit<Reading, 'type' | 'register_name'> {
  id: number;
  company_id: number;
  business_date: string;
  register_name?: string | null;
  generated_by: number | null;
  created_at: string;
}

// ── Owner's reports (InsightReportsController) ──────────────────────────

/** GET /reports/profit — one row per product, category or branch. Profit is sales before VAT minus cost. */
export interface ProfitRow {
  product_id?: number | null;
  category_id?: number | null;
  store_id?: number | null;
  name: string;
  sku?: string | null;
  code?: string | null;
  quantity: string;
  revenue: string;
  net_revenue: string;
  cost: string;
  profit: string;
  /** Lines sold before costs were saved on each sale, costed at today's price. */
  estimated_lines: string;
  /** Lines with no cost at all, whose whole price shows as profit. */
  no_cost_lines: string;
}

/** GET /reports/hourly-sales — weekday is MySQL's DAYOFWEEK: 1 = Sunday … 7 = Saturday. */
export interface HourlySalesRow {
  weekday: string;
  hour: string;
  sale_count: string;
  total: string;
}

/** GET /reports/void-summary — per cashier. */
export interface VoidSummaryRow {
  user_id: number;
  cashier_name: string | null;
  sale_count: number;
  sales_total: number;
  item_voids: number;
  item_void_amount: number;
  cancels: number;
  cancel_amount: number;
  sale_voids: number;
  sale_void_amount: number;
  /** Voids a supervisor signed off on. */
  approved: number;
  reprints: number;
  void_total: number;
}

/** GET /reports/void-log */
export interface VoidLogRow {
  id: number;
  action: 'item-void' | 'cart-void' | 'void';
  created_at: string;
  cashier_name: string | null;
  entity_label: string | null;
  amount: string;
  approved_by: string | null;
  reason: string | null;
  invoice_number: string | null;
}

/** GET /reports/stock-velocity — slow mode fills days_since; reorder mode fills per_day, days_cover and the suggestion. */
export interface StockVelocityRow {
  product_id: number;
  store_id: number;
  product_name: string;
  sku: string | null;
  store_name: string;
  category_name: string | null;
  quantity: string;
  reorder_level: string;
  cost_price: string;
  cost_value: string;
  last_sold: string | null;
  sold_30: string;
  days_since?: number | null;
  per_day?: number;
  days_cover?: number | null;
  /** Reorder mode: still to arrive on approved purchase orders. */
  on_order?: number;
  /** Reorder mode: on draft purchase orders — shown, not taken off the suggestion. */
  in_draft?: number;
  suggested_qty?: number;
  suggested_cost?: number;
}

/** GET /reports/receivables — a customer who owes, with how old the debt is. */
export interface ReceivableRow {
  customer_id: number;
  name: string;
  customer_code: string | null;
  mobile: string | null;
  credit_limit: string;
  balance: number;
  current: number;
  days_31_60: number;
  days_61_90: number;
  over_90: number;
  last_payment: string | null;
  last_charge: string | null;
}

/** GET /reports/returns-by-product */
export interface ReturnsByProductRow {
  product_id: number | null;
  product_name: string;
  sku: string | null;
  return_count: string;
  quantity: string;
  refund_total: string;
  reasons: string | null;
  /** Units sold in the same period, for the return rate. */
  sold: number | null;
}

/** GET /reports/purchases-by-supplier */
export interface PurchasesBySupplierRow {
  supplier_id: number;
  supplier_name: string | null;
  order_count: string;
  received_count: string;
  received_total: string;
  open_count: string;
  open_total: string;
  avg_lead_days: string | null;
  last_order: string | null;
}

/** GET /reports/cash-variance — drawer counts per cashier. */
export interface CashVarianceRow {
  user_id: number;
  cashier_name: string | null;
  shifts: string;
  short_count: string;
  short_total: string;
  over_count: string;
  over_total: string;
  net: string;
  worst_short: string;
}

/** GET /reports/loyalty-points */
export interface LoyaltyPointsReport {
  rows: {
    customer_id: number;
    name: string;
    customer_code: string | null;
    card_number: string | null;
    points_now: string;
    earned: string;
    used: string;
    last_activity: string | null;
  }[];
  /** Every point still on a card. */
  outstanding: number;
  points_per_100: number;
}

/** GET /reports/returns-voids-book — refunds, returns and voided sales in one dated list. */
export interface ReturnsVoidsBookRow {
  date: string;
  kind: 'return' | 'void';
  document: string;
  invoice_number: string | null;
  store_name: string | null;
  cashier_name: string | null;
  approved_by: string | null;
  reason: string | null;
  refund_method: string | null;
  amount: string;
}

/** GET /readings/status — has this terminal had its Z? `unreported_*` are sales from earlier days no Z covers yet. */
export interface ZStatus {
  /** Whether this company uses daily Z-readings at all. */
  enabled: boolean;
  last_z: { id: number; z_counter: number; business_date: string; covers_to: string } | null;
  unreported_count: number;
  unreported_from: string | null;
  unreported_to: string | null;
  days: number;
  open_session: { id: number; opened_at: string; cashier_name: string | null } | null;
}

/** GET /readings/missing — one terminal missing its Z-reading. */
export interface MissingZ {
  register_id: number;
  register_name: string;
  register_code: string;
  store_name: string;
  store_code: string;
  unreported_count: number;
  unreported_from: string;
  unreported_to: string;
  days: number;
  drawer_open: boolean;
  last_z_date: string | null;
}

/** GET /bin-locations — a place stock sits in a branch, counted bin by bin in a Physical Inventory. */
export interface BinLocation {
  id: number;
  store_id: number;
  store_name: string | null;
  code: string;
  description: string | null;
  /** Inactive = excluded from counting; `remarks` says why. */
  is_active: boolean;
  remarks: string | null;
  /** How many counts it has been opened in — a counted bin can't be deleted or renamed. */
  times_counted: number;
}

export type StockTransferStatus = 'draft' | 'in_transit' | 'received' | 'cancelled';

/** GET /stock-transfers — many products moved between two branches (TR-000001): sent by one, received by the other. */
export interface StockTransfer {
  id: number;
  reference: string;
  from_store_id: number;
  to_store_id: number;
  from_store_name: string | null;
  to_store_name: string | null;
  status: StockTransferStatus;
  notes: string | null;
  receive_notes: string | null;
  created_by_name: string | null;
  sent_by_name: string | null;
  received_by_name: string | null;
  cancelled_by_name: string | null;
  created_at: string;
  sent_at: string | null;
  received_at: string | null;
  cancelled_at: string | null;
  line_count: number;
  units: number;
  /** Only once received. */
  units_received: number | null;
  /** Whether this user works at the sending branch (edit, send, cancel) … */
  can_send: boolean;
  /** … and at the receiving one (receive). */
  can_receive: boolean;
}

export interface StockTransferItem {
  id: number;
  product_id: number;
  product_name: string;
  sku: string;
  barcode: string | null;
  unit: string | null;
  decimal_places: number | null;
  quantity: number;
  /** Null until received. */
  received_quantity: number | null;
  shortage: number | null;
  /** Drafts only: what the sending branch has now. */
  available_at_source: number | null;
}

/** GET /stock-transfers/{id}, and every action's response. */
export interface StockTransferDetail extends StockTransfer {
  company_name: string | null;
  items: StockTransferItem[];
  /** Only on the receive response. */
  result?: { units_sent: number; units_received: number; short_lines: number };
}

export type PhysicalInventoryStatus = 'in_progress' | 'completed' | 'cancelled';

/** GET /physical-inventories — one count of a branch (PI-000001), kept apart from the POS stock. */
export interface PhysicalInventory {
  id: number;
  store_id: number;
  store_name: string | null;
  reference: string;
  status: PhysicalInventoryStatus;
  notes: string | null;
  started_by_name: string | null;
  completed_by_name: string | null;
  created_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
  active_bins: number;
  closed_bins: number;
  open_bins: number;
  /** Closed active bins out of all active bins at the branch. */
  count_percent: number;
  lines: number;
  units: number;
  /** Only on the complete response: what updating stock on hand changed. */
  result?: { adjusted_items: number; units_added: number; units_removed: number };
}

export type PhysicalInventoryBinStatus = 'not_started' | 'open' | 'closed' | 'excluded';

/** GET /physical-inventories/{id}/bins — monitoring: one bin and where it stands in the count. */
export interface PhysicalInventoryBinRow {
  bin_location_id: number;
  /** Null until the bin has been opened in this count. */
  count_bin_id: number | null;
  code: string;
  description: string | null;
  is_active: boolean;
  remarks: string | null;
  status: PhysicalInventoryBinStatus;
  lines: number;
  units: number;
  items: number;
  /** Lines an auditor corrected, added or struck out. */
  audited_lines: number;
  opened_by_name: string | null;
  opened_at: string | null;
  closed_by_name: string | null;
  closed_at: string | null;
  reopened_at: string | null;
}

/** One numbered line on a bin's count sheet. */
export interface PhysicalInventoryLine {
  id: number;
  line_no: number;
  product_id: number;
  product_name: string;
  sku: string | null;
  barcode: string | null;
  unit: string | null;
  unit_decimal_places: number;
  /** The counter's figure — null on a line an auditor added. */
  counted_quantity: number | null;
  /** The auditor's correction, beside the counted figure. */
  audited_quantity: number | null;
  /** What the line counts as: audited, else counted; 0 when struck out. */
  quantity: number;
  is_removed: boolean;
  counted_by_name: string | null;
  counted_at: string | null;
  audited_by_name: string | null;
  audited_at: string | null;
}

/** A bin's count sheet — returned by every bin and line action. */
export interface PhysicalInventoryBinDetail {
  count_bin_id: number;
  physical_inventory_id: number;
  reference: string;
  count_status: PhysicalInventoryStatus;
  bin_location_id: number;
  code: string;
  description: string | null;
  is_active: boolean;
  status: 'open' | 'closed';
  opened_by_name: string | null;
  opened_at: string | null;
  closed_by_name: string | null;
  closed_at: string | null;
  reopened_by_name: string | null;
  reopened_at: string | null;
  line_count: number;
  units: number;
  lines: PhysicalInventoryLine[];
}

/** GET /physical-inventories/{id}/variance — counted across active bins vs the stock copied at the start. */
export interface PhysicalInventoryVarianceRow {
  product_id: number;
  product_name: string;
  sku: string | null;
  barcode: string | null;
  unit: string | null;
  system_quantity: number;
  counted_quantity: number;
  variance: number;
  unit_cost: number | null;
  system_value: number | null;
  counted_value: number | null;
  variance_value: number | null;
  status: 'match' | 'over' | 'short' | 'not_found';
  found_in: string[];
}
