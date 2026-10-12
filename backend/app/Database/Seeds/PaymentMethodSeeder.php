<?php

namespace App\Database\Seeds;

use CodeIgniter\Database\Seeder;

/**
 * The company's starting payment methods. On an existing install these came
 * from the SeedPaymentMethodsAndWidenPaymentsMethod migration, which only
 * filled in companies that existed when it ran — a fresh install creates
 * its company afterwards (CompanySeeder), so without this it had none, not
 * even Cash, which the POS assumes is always there.
 */
class PaymentMethodSeeder extends Seeder
{
    private const DEFAULTS = [
        ['code' => 'cash', 'name' => 'Cash'],
        ['code' => 'card', 'name' => 'Card'],
        ['code' => 'gcash', 'name' => 'GCash'],
        ['code' => 'maya', 'name' => 'Maya'],
        ['code' => 'bank_transfer', 'name' => 'Bank Transfer'],
        ['code' => 'other', 'name' => 'Other'],
    ];

    public function run()
    {
        $now = date('Y-m-d H:i:s');

        foreach ($this->db->table('companies')->select('id')->get()->getResult() as $company) {
            foreach (self::DEFAULTS as $method) {
                $exists = $this->db->table('payment_methods')
                    ->where('company_id', $company->id)
                    ->where('code', $method['code'])
                    ->countAllResults();
                if ($exists > 0) {
                    continue;
                }
                $this->db->table('payment_methods')->insert([
                    'company_id' => $company->id,
                    'name' => $method['name'],
                    'code' => $method['code'],
                    'is_active' => 1,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }
    }
}
