<?php

namespace App\Libraries;

use App\Models\PaymentModel;
use App\Models\StoreModel;
use Config\Database;

/**
 * Puts one company's configuration back to a new-install state: branches,
 * terminals, payment methods, custom tax rates, invoice numbering, drawer
 * sessions, readings, Back Office chat, and every company-level setting.
 * Products, categories, suppliers and customers stay.
 *
 * Shared by Settings → Reset configuration (SystemResetController, which
 * first refuses if the company has traded) and Reset all data
 * (FullResetService, which has already cleared the trading records).
 * Runs inside the caller's transaction when there is one.
 */
class ConfigurationResetService
{
    /**
     * @return string|null the company's old logo path, for the caller to unlink once its transaction has committed
     */
    public function reset(int $companyId): ?string
    {
        $db = Database::connect();
        $oldLogoPath = $db->table('companies')->select('logo_path')->where('id', $companyId)->get()->getFirstRow()->logo_path ?? null;
        $storeIds = model(StoreModel::class)->where('company_id', $companyId)->findColumn('id') ?: [];
        $registerIds = $storeIds === []
            ? []
            : (array_column($db->table('registers')->select('id')->whereIn('store_id', $storeIds)->get()->getResultArray(), 'id') ?: []);

        // Detach before deleting the rates: products.tax_rate_id is ON
        // DELETE CASCADE, so clearing rates would otherwise take the
        // products using them with it.
        $db->table('products')->where('company_id', $companyId)->update(['tax_rate_id' => null]);

        // Back Office chat: messages and members cascade with their conversation.
        $db->table('chat_conversations')->where('company_id', $companyId)->delete();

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
            $db->table('invoice_series')->whereIn('store_id', $storeIds)->delete();
            $db->table('invoice_sequences')->whereIn('store_id', $storeIds)->delete();
            $db->table('inventory_transactions')->whereIn('store_id', $storeIds)->delete();
            // Both keep their branch with ON DELETE RESTRICT; their lines go with them.
            $db->table('stocktakes')->whereIn('store_id', $storeIds)->delete();
            $db->table('quotations')->whereIn('store_id', $storeIds)->delete();
            // Counts before the bins they reference (RESTRICT), then the bins.
            $db->table('physical_inventories')->whereIn('store_id', $storeIds)->delete();
            // Stock transfers reference two branches (RESTRICT) — their lines go with them.
            $db->table('stock_transfers')->groupStart()->whereIn('from_store_id', $storeIds)->orWhereIn('to_store_id', $storeIds)->groupEnd()->delete();
            $db->table('bin_locations')->whereIn('store_id', $storeIds)->delete();
            $db->table('inventory')->whereIn('store_id', $storeIds)->delete();
            $db->table('store_product_prices')->whereIn('store_id', $storeIds)->delete();
            $db->table('user_stores')->whereIn('store_id', $storeIds)->delete();
            $db->table('registers')->whereIn('store_id', $storeIds)->delete();
            $db->table('stores')->whereIn('id', $storeIds)->delete();
        }

        // The standard VAT/GST rate for each regime (is_system) is never
        // removed, so a company is never left with no tax rate at all.
        $db->table('tax_rates')->where('company_id', $companyId)->where('is_system', 0)->delete();
        $db->table('payment_methods')->where('company_id', $companyId)->delete();

        // Cash is the one method the rest of the system assumes exists.
        $db->table('payment_methods')->insert([
            'company_id' => $companyId,
            'name' => 'Cash',
            'code' => PaymentModel::METHOD_CASH,
            'is_active' => 1,
            'created_at' => date('Y-m-d H:i:s'),
            'updated_at' => date('Y-m-d H:i:s'),
        ]);

        // Every company-level setting back to its default. The trade name
        // stays — it's the tenant's identity, not a setting.
        $db->table('companies')->where('id', $companyId)->update([
            'legal_name' => null,
            'logo_path' => null,
            'tax_id' => null,
            'is_vat_registered' => 0,
            'vat_registration_number' => null,
            'is_bir_registered' => 1,
            'address' => null,
            'phone' => null,
            'email' => null,
            'currency' => 'PHP',
            'tax_system' => 'vat',
            'timezone' => 'Asia/Manila',
            'z_readings_enabled' => 1,
            'loyalty_points_per_100' => 0,
            'loyalty_enabled' => 1,
            'pos_lock_idle_minutes' => 0,
            'require_item_void_approval' => 0,
            'require_cancel_approval' => 1,
            'require_return_approval' => 1,
            'require_charge_approval' => 1,
            'require_manual_discount_approval' => 1,
            'allow_zero_stock_sales' => 1,
            'default_regular_discount_percent' => null,
            'default_promo_discount_percent' => null,
            'default_employee_discount_percent' => null,
            'default_member_discount_percent' => null,
            'default_wholesale_discount_percent' => null,
            'transaction_no_reset_rule' => 'per_session',
            'transaction_no_prefix' => null,
            'transaction_no_length' => 0,
            'updated_at' => date('Y-m-d H:i:s'),
        ]);

        return $oldLogoPath;
    }

    /** Deletes a logo file left behind by reset() — call only after the transaction has committed. */
    public static function removeLogoFile(?string $path): void
    {
        if ($path && is_file(FCPATH . $path)) {
            unlink(FCPATH . $path);
        }
    }
}
