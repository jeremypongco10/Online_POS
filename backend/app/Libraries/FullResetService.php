<?php

namespace App\Libraries;

use App\Models\StoreModel;
use Config\Database;
use RuntimeException;

/**
 * Reset all data — wipes one company back to an empty system, for
 * starting clean after testing or training.
 *
 * Always cleared (the trading records): sales, returns and refunds,
 * purchase orders, quotations, customer account balances, drawer sessions and cash
 * movements, X/Z readings, stock levels, stock movements, stocktakes, physical inventory counts and stock transfers, loyalty point
 * history (cards go back to 0 points), the audit trail and Back Office
 * chat. Every invoice, transaction, Z and grand-total counter is rewound;
 * the reset counter on each terminal goes up, so the reset itself stays
 * on the record.
 *
 * Optional:
 *  - catalog: products, categories, suppliers and customers (with their
 *    loyalty cards), and per-branch prices.
 *  - config:  branches, terminals, payment methods, tax rates, invoice
 *    series and every company setting (ConfigurationResetService).
 *
 * Users, roles and the company itself always stay, so whoever ran it can
 * still sign in. One transaction: it all happens or none of it does.
 *
 * Refused when ENVIRONMENT is production, same as the transaction reset —
 * wiping issued invoices and rewinding grand totals on a live, BIR-
 * accredited machine isn't something a button should be able to do.
 */
class FullResetService
{
    /**
     * @return array{cleared: array<string, int>, old_logo: ?string}
     */
    public function reset(int $companyId, bool $catalog, bool $config): array
    {
        if (ENVIRONMENT === 'production') {
            throw new RuntimeException('Reset all data is not available on a live (production) system.');
        }

        $db = Database::connect();
        $storeIds = model(StoreModel::class)->where('company_id', $companyId)->findColumn('id') ?: [];
        $registerIds = $storeIds === [] ? [] : array_column($db->table('registers')->select('id')->whereIn('store_id', $storeIds)->get()->getResultArray(), 'id');
        $customerIds = array_column($db->table('customers')->select('id')->where('company_id', $companyId)->get()->getResultArray(), 'id');
        $count = static fn (string $table, string $column, array $ids) => $ids === [] ? 0 : (int) $db->table($table)->whereIn($column, $ids)->countAllResults();

        $cleared = [
            'sales' => (int) $db->table('sales')->where('company_id', $companyId)->countAllResults(),
            'returns' => $count('returns', 'store_id', $storeIds),
            'purchase_orders' => (int) $db->table('purchase_orders')->where('company_id', $companyId)->countAllResults(),
            'quotations' => (int) $db->table('quotations')->where('company_id', $companyId)->countAllResults(),
            'account_entries' => (int) $db->table('customer_account_entries')->where('company_id', $companyId)->countAllResults(),
            'drawer_sessions' => $count('cash_sessions', 'register_id', $registerIds),
            'z_readings' => $count('z_readings', 'store_id', $storeIds),
            'stock_rows' => $count('inventory', 'store_id', $storeIds),
        ];

        $db->transStart();

        // ── Trading records ─────────────────────────────────────────────
        if ($storeIds !== []) {
            $returnIds = array_column($db->table('returns')->select('id')->whereIn('store_id', $storeIds)->get()->getResultArray(), 'id');
            if ($returnIds !== []) {
                $db->table('return_items')->whereIn('return_id', $returnIds)->delete();
            }
            $db->table('returns')->whereIn('store_id', $storeIds)->delete();
        }
        // Payments and sale lines go with their sale (ON DELETE CASCADE).
        $db->table('sales')->where('company_id', $companyId)->delete();
        $db->table('customer_account_entries')->where('company_id', $companyId)->delete();
        // Order lines go with their order.
        $db->table('purchase_orders')->where('company_id', $companyId)->delete();
        // Quote lines go with their quote.
        $db->table('quotations')->where('company_id', $companyId)->delete();

        if ($registerIds !== []) {
            $sessionIds = array_column($db->table('cash_sessions')->select('id')->whereIn('register_id', $registerIds)->get()->getResultArray(), 'id');
            if ($sessionIds !== []) {
                $db->table('cash_movements')->whereIn('cash_session_id', $sessionIds)->delete();
            }
            $db->table('cash_sessions')->whereIn('register_id', $registerIds)->delete();
            $db->table('transaction_counters')->whereIn('register_id', $registerIds)->delete();
        }

        if ($storeIds !== []) {
            $db->table('z_readings')->whereIn('store_id', $storeIds)->delete();
            $db->table('inventory_transactions')->whereIn('store_id', $storeIds)->delete();
            // Count lines go with their stocktake.
            $db->table('stocktakes')->whereIn('store_id', $storeIds)->delete();
            // Physical inventory counts — their stock copy, bins and lines go with them.
            $db->table('physical_inventories')->whereIn('store_id', $storeIds)->delete();
            // Stock transfers between the branches — their lines go with them.
            $db->table('stock_transfers')->groupStart()->whereIn('from_store_id', $storeIds)->orWhereIn('to_store_id', $storeIds)->groupEnd()->delete();
            $db->table('inventory')->whereIn('store_id', $storeIds)->delete();
            // Numbering back to the start: the next invoice reissues each
            // series' own starting number.
            $db->table('invoice_series')->whereIn('store_id', $storeIds)->set('current_number', 'starting_number - 1', false)->update();
            $db->table('invoice_sequences')->whereIn('store_id', $storeIds)->update(['last_number' => 0]);
            // The reset counter goes UP — a grand-total reset is always on the record, never silent.
            $db->table('registers')->whereIn('store_id', $storeIds)->set('grand_total', 0)->set('z_counter', 0)->set('reset_counter', 'reset_counter + 1', false)->update();
        }

        if ($customerIds !== []) {
            $db->table('loyalty_point_transactions')->whereIn('customer_id', $customerIds)->delete();
            $db->table('loyalty_cards')->whereIn('customer_id', $customerIds)->update(['points' => 0, 'balance' => 0]);
        }

        $db->table('audit_logs')->where('company_id', $companyId)->delete();
        // Messages and members go with their conversation.
        $db->table('chat_conversations')->where('company_id', $companyId)->delete();

        // ── Catalog (optional) ──────────────────────────────────────────
        if ($catalog) {
            $cleared['products'] = (int) $db->table('products')->where('company_id', $companyId)->countAllResults();
            $cleared['customers'] = count($customerIds);
            $cleared['suppliers'] = (int) $db->table('suppliers')->where('company_id', $companyId)->countAllResults();
            // Prices, favorites and discount rules go with their product;
            // loyalty cards with their customer; sub-categories with their parent.
            $db->table('products')->where('company_id', $companyId)->delete();
            $db->table('categories')->where('company_id', $companyId)->delete();
            $db->table('suppliers')->where('company_id', $companyId)->delete();
            $db->table('customers')->where('company_id', $companyId)->delete();
        }

        // ── Configuration (optional) ────────────────────────────────────
        $oldLogo = null;
        if ($config) {
            $cleared['branches'] = count($storeIds);
            $oldLogo = (new ConfigurationResetService())->reset($companyId);
        }

        $db->transComplete();

        if ($db->transStatus() === false) {
            throw new RuntimeException('The reset could not be completed — nothing was changed.');
        }

        return ['cleared' => $cleared, 'old_logo' => $oldLogo];
    }
}
