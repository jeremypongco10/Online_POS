<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Utang — selling on account. Three pieces:
 *
 * - customer_account_entries: each customer's running account. A charge
 *   sale adds a positive entry, a payment received a negative one; the
 *   balance owed is simply their sum (balance_after is kept on each row
 *   for the statement). Entries are never edited — a mistake is fixed by
 *   a new entry, so the history always reconciles.
 *
 * - companies.require_charge_approval: whether a supervisor signs off on a
 *   charge at the register, under Settings → Security beside voids and
 *   returns. Defaults to 1 — a charge lets goods leave unpaid.
 *
 * - Two permissions: credit.approve (sign off a charge — granted to every
 *   role that can approve returns) and credit.collect (receive a payment —
 *   granted to every role that can ring up a sale, so a cashier can take
 *   utang payments at the register).
 *
 * Who may charge at all is customers.credit_limit (already on customers):
 * 0 means no utang; a charge that would take the balance past it is refused.
 */
class AddCustomerAccounts extends Migration
{
    private const PERMISSIONS = [
        'credit.approve' => ['Approve Charge Sales', 'Can approve a sale charged to a customer account (utang) at the register', 'returns.approve'],
        'credit.collect' => ['Collect Account Payments', 'Can receive a payment toward a customer account balance', 'sales.create'],
    ];

    public function up()
    {
        $this->forge->addField([
            'id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'auto_increment' => true],
            'company_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'customer_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'store_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'type' => ['type' => 'ENUM', 'constraint' => ['charge', 'payment', 'adjustment']],
            // Signed: + adds to what is owed (charge), − reduces it (payment).
            'amount' => ['type' => 'DECIMAL', 'constraint' => '15,2'],
            'balance_after' => ['type' => 'DECIMAL', 'constraint' => '15,2'],
            'sale_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            // How a payment came in (a payment method code); null on charges.
            'method' => ['type' => 'VARCHAR', 'constraint' => 30, 'null' => true],
            'reference' => ['type' => 'VARCHAR', 'constraint' => 100, 'null' => true],
            // A cash payment taken at a register goes into that drawer.
            'cash_session_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'notes' => ['type' => 'VARCHAR', 'constraint' => 255, 'null' => true],
            'approved_by' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'created_by' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'created_at' => ['type' => 'DATETIME', 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addKey(['company_id', 'customer_id']);
        $this->forge->addKey('sale_id');
        $this->forge->addKey('cash_session_id');
        $this->forge->addForeignKey('customer_id', 'customers', 'id', 'RESTRICT', 'CASCADE');
        $this->forge->createTable('customer_account_entries');

        $this->forge->addColumn('companies', [
            'require_charge_approval' => ['type' => 'TINYINT', 'constraint' => 1, 'unsigned' => true, 'default' => 1, 'after' => 'require_return_approval'],
        ]);

        $now = date('Y-m-d H:i:s');
        foreach (self::PERMISSIONS as $slug => [$name, $description, $grantWith]) {
            if (! $this->db->table('permissions')->where('slug', $slug)->get()->getFirstRow()) {
                $this->db->table('permissions')->insert(['name' => $name, 'slug' => $slug, 'description' => $description, 'created_at' => $now, 'updated_at' => $now]);
            }
            $permissionId = (int) $this->db->table('permissions')->where('slug', $slug)->get()->getFirstRow()->id;

            // Every role that already holds the closest existing permission.
            $roles = $this->db->table('role_permissions rp')
                ->select('rp.role_id')
                ->join('permissions p', 'p.id = rp.permission_id')
                ->where('p.slug', $grantWith)
                ->get()->getResult();
            foreach ($roles as $role) {
                $exists = $this->db->table('role_permissions')->where('role_id', $role->role_id)->where('permission_id', $permissionId)->countAllResults();
                if (! $exists) {
                    $this->db->table('role_permissions')->insert(['role_id' => $role->role_id, 'permission_id' => $permissionId, 'created_at' => $now]);
                }
            }
        }
    }

    public function down()
    {
        $this->db->table('permissions')->whereIn('slug', array_keys(self::PERMISSIONS))->delete();
        $this->forge->dropColumn('companies', 'require_charge_approval');
        $this->forge->dropTable('customer_account_entries', true);
    }
}
