<?php

namespace App\Models;

use App\Libraries\CountryDefaults;
use CodeIgniter\Model;

class CompanyModel extends Model
{
    protected $table = 'companies';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = true;
    protected $createdField = 'created_at';
    protected $updatedField = 'updated_at';

    protected $allowedFields = [
        'trade_name', 'legal_name', 'logo_path', 'tax_id', 'is_vat_registered', 'vat_registration_number',
        'email', 'phone', 'address', 'currency', 'tax_system', 'timezone', 'z_readings_enabled', 'is_active', 'loyalty_points_per_100',
        'require_item_void_approval', 'require_cancel_approval', 'require_return_approval', 'require_charge_approval', 'require_manual_discount_approval', 'allow_zero_stock_sales',
        'default_regular_discount_percent', 'default_promo_discount_percent', 'default_employee_discount_percent',
        'default_member_discount_percent', 'default_wholesale_discount_percent', 'pos_lock_idle_minutes',
        'transaction_no_reset_rule', 'transaction_no_prefix', 'transaction_no_length', 'is_bir_registered',
        'loyalty_enabled',
    ];

    protected $validationRules = [
        'id' => 'permit_empty|is_natural', // used only to resolve the {id} placeholder below
        'trade_name' => ['label' => 'Trade name', 'rules' => 'required|min_length[2]|max_length[150]|is_unique[companies.trade_name,id,{id}]'],
        'legal_name' => ['label' => 'Legal name', 'rules' => 'permit_empty|max_length[150]'],
        'tax_id' => ['label' => 'Tax ID', 'rules' => 'permit_empty|max_length[50]'],
        'is_vat_registered' => ['label' => 'VAT registered', 'rules' => 'permit_empty|in_list[0,1]'],
        'vat_registration_number' => ['label' => 'VAT registration number', 'rules' => 'permit_empty|max_length[50]'],
        'email' => ['label' => 'Email', 'rules' => 'permit_empty|valid_email|max_length[150]'],
        'phone' => ['label' => 'Phone', 'rules' => 'permit_empty|max_length[30]'],
        'currency' => ['label' => 'Currency', 'rules' => 'permit_empty|exact_length[3]|alpha'],
        // Presentation only — see AddTaxSystemToCompanies. The rule is
        // what keeps the column to the two regimes the UI actually
        // knows how to render, since the column itself is a plain
        // VARCHAR rather than an ENUM.
        'tax_system' => ['label' => 'Tax system', 'rules' => 'permit_empty|in_list[vat,gst]'],
        'timezone' => ['label' => 'Timezone', 'rules' => 'permit_empty|max_length[64]'],
        'z_readings_enabled' => ['label' => 'Daily Z-readings', 'rules' => 'permit_empty|in_list[0,1]'],
        'is_active' => ['label' => 'Active status', 'rules' => 'permit_empty|in_list[0,1]'],
        // "Points earned per ₱100 of a sale's total" — 0 (the default) means
        // loyalty points aren't awarded automatically at all.
        'loyalty_points_per_100' => ['label' => 'Loyalty points per 100', 'rules' => 'permit_empty|is_natural'],
        // Master switch for the whole Customer Loyalty feature (points +
        // loyalty card), separate from the rate above — off hides every
        // points/card UI outright rather than just stopping new points
        // from being earned. See AddLoyaltyEnabledToCompanies.
        'loyalty_enabled' => ['label' => 'Customer loyalty enabled', 'rules' => 'permit_empty|in_list[0,1]'],
        // 0 (the default) means the POS never locks itself on its own —
        // a cashier can still always lock it by hand regardless.
        'pos_lock_idle_minutes' => ['label' => 'Lock POS after idle minutes', 'rules' => 'permit_empty|is_natural'],
        // Whether a supervisor must authorize before the POS drops a cart
        // line / cancels the whole sale. Separate flags because the two
        // differ sharply in frequency and risk — see the migration that
        // split them.
        'require_item_void_approval' => ['label' => 'Require supervisor approval to void an item', 'rules' => 'permit_empty|in_list[0,1]'],
        'require_cancel_approval' => ['label' => 'Require supervisor approval to cancel a sale', 'rules' => 'permit_empty|in_list[0,1]'],
        'require_charge_approval' => ['label' => 'Require supervisor approval for a sale charged to account', 'rules' => 'permit_empty|in_list[0,1]'],
        'require_return_approval' => ['label' => 'Require supervisor approval for a return or replacement', 'rules' => 'permit_empty|in_list[0,1]'],
        'allow_zero_stock_sales' => ['label' => 'Allow selling items with no stock', 'rules' => 'permit_empty|in_list[0,1]'],
        // Manual Discount specifically — see AddRequireManualDiscountApprovalToCompanies.
        'require_manual_discount_approval' => ['label' => 'Require supervisor approval for a manual discount', 'rules' => 'permit_empty|in_list[0,1]'],
        // A starting point DiscountDialog pre-fills, not an enforced
        // ceiling — the cashier can always type a different number.
        // Null/blank is valid and means "no default configured".
        'default_regular_discount_percent' => ['label' => 'Default Regular Discount %', 'rules' => 'permit_empty|decimal|greater_than_equal_to[0]|less_than_equal_to[100]'],
        'default_promo_discount_percent' => ['label' => 'Default Promo Discount %', 'rules' => 'permit_empty|decimal|greater_than_equal_to[0]|less_than_equal_to[100]'],
        'default_employee_discount_percent' => ['label' => 'Default Employee Discount %', 'rules' => 'permit_empty|decimal|greater_than_equal_to[0]|less_than_equal_to[100]'],
        'default_member_discount_percent' => ['label' => 'Default Member/Loyalty Discount %', 'rules' => 'permit_empty|decimal|greater_than_equal_to[0]|less_than_equal_to[100]'],
        'default_wholesale_discount_percent' => ['label' => 'Default Wholesale Discount %', 'rules' => 'permit_empty|decimal|greater_than_equal_to[0]|less_than_equal_to[100]'],
        // Separate from invoice_series configuration on purpose — see
        // AddTransactionNumberSettingsToCompanies. Which boundary the
        // shift counter resets on is an operational preference, not a
        // BIR compliance rule the way invoice numbering is.
        'transaction_no_reset_rule' => ['label' => 'Transaction number reset rule', 'rules' => 'permit_empty|in_list[per_session,per_register,per_day]'],
        'transaction_no_prefix' => ['label' => 'Transaction number prefix', 'rules' => 'permit_empty|max_length[20]'],
        'transaction_no_length' => ['label' => 'Transaction number length', 'rules' => 'permit_empty|is_natural|less_than_equal_to[18]'],
        // Off = the business isn't BIR-registered yet, so no tax is
        // charged on anything and no BIR detail prints. See
        // AddBirRegisteredToCompanies.
        'is_bir_registered' => ['label' => 'BIR registered', 'rules' => 'permit_empty|in_list[0,1]'],
    ];

    protected $beforeInsert = ['applyCountryDefaults'];

    /**
     * A new company takes its timezone and daily Z-reading default from
     * its currency's country (see CountryDefaults) unless they were given
     * — a PNG company starts on Port Moresby time with Z-readings off,
     * rather than inheriting the Philippine defaults.
     */
    protected function applyCountryDefaults(array $data): array
    {
        $defaults = CountryDefaults::forCurrency($data['data']['currency'] ?? null);
        if (empty($data['data']['timezone'])) {
            $data['data']['timezone'] = $defaults['timezone'];
        }
        if (! array_key_exists('z_readings_enabled', $data['data'])) {
            $data['data']['z_readings_enabled'] = $defaults['z_readings'] ? 1 : 0;
        }

        return $data;
    }
}
