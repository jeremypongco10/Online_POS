<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Quotations — a priced offer to a customer, made in the Back Office and
 * later rung up at the POS.
 *
 * - quotations: the header. Lifecycle draft -> sent -> converted, or
 *   cancelled from draft/sent. "Expired" is not a stored status: it is
 *   derived from valid_until, so a quote never has to be swept by a job.
 *   The customer's name and contact details are snapshotted onto the
 *   quote (customer_id is optional) — a quote is often for someone who
 *   isn't a customer on file yet, and the printed copy must not change if
 *   the customer record is edited later.
 *
 * - quotation_items: the lines, priced the same way a sale is (catalogue
 *   prices VAT-inclusive, tax backed out), with the product name/SKU
 *   snapshotted like sale_items.
 *
 * A quote moves no stock and no money. Converting it just records which
 * sale it became (sale_id, deliberately no FK: resetting transactions
 * clears sales and the quotes with them, see TransactionResetService).
 *
 * Two permissions: quotations.view and quotations.manage, granted to every
 * role that can already edit customers. Ringing a quote up at the POS
 * needs only sales.create — see Routes.
 */
class CreateQuotations extends Migration
{
    private const PERMISSIONS = [
        'quotations.view' => ['View Quotations', 'Can view customer quotations', 'customers.update'],
        'quotations.manage' => ['Manage Quotations', 'Can create, edit, send and cancel customer quotations', 'customers.update'],
    ];

    public function up()
    {
        $innoDb = $this->db->DBDriver === 'MySQLi' ? ['ENGINE' => 'InnoDB'] : [];

        $this->forge->addField([
            'id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'auto_increment' => true],
            'company_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'store_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'customer_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'user_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'quote_number' => ['type' => 'VARCHAR', 'constraint' => 40],
            'status' => ['type' => 'ENUM', 'constraint' => ['draft', 'sent', 'converted', 'cancelled'], 'default' => 'draft'],
            'quote_date' => ['type' => 'DATE', 'null' => true],
            'valid_until' => ['type' => 'DATE', 'null' => true],
            'customer_name' => ['type' => 'VARCHAR', 'constraint' => 150, 'null' => true],
            'customer_phone' => ['type' => 'VARCHAR', 'constraint' => 50, 'null' => true],
            'customer_email' => ['type' => 'VARCHAR', 'constraint' => 150, 'null' => true],
            'customer_address' => ['type' => 'VARCHAR', 'constraint' => 255, 'null' => true],
            'subtotal' => ['type' => 'DECIMAL', 'constraint' => '15,2', 'default' => 0],
            'discount_total' => ['type' => 'DECIMAL', 'constraint' => '15,2', 'default' => 0],
            'tax_total' => ['type' => 'DECIMAL', 'constraint' => '15,2', 'default' => 0],
            'total' => ['type' => 'DECIMAL', 'constraint' => '15,2', 'default' => 0],
            'notes' => ['type' => 'VARCHAR', 'constraint' => 500, 'null' => true],
            'sent_at' => ['type' => 'DATETIME', 'null' => true],
            'sale_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'converted_at' => ['type' => 'DATETIME', 'null' => true],
            'converted_by' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'created_at' => ['type' => 'DATETIME', 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addKey('store_id');
        $this->forge->addKey('customer_id');
        $this->forge->addKey('sale_id');
        $this->forge->addKey(['company_id', 'status']);
        $this->forge->addUniqueKey(['company_id', 'quote_number']);
        // addForeignKey(field, table, column, onUpdate, onDelete) — the
        // update rule comes FIRST. Ids never change, so updates cascade;
        // the second value is what happens when the parent row is deleted.
        $this->forge->addForeignKey('company_id', 'companies', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('store_id', 'stores', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->addForeignKey('customer_id', 'customers', 'id', 'CASCADE', 'SET NULL');
        $this->forge->addForeignKey('user_id', 'users', 'id', 'CASCADE', 'SET NULL');
        $this->forge->createTable('quotations', false, $innoDb);

        $this->forge->addField([
            'id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'auto_increment' => true],
            'quotation_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'product_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'product_name' => ['type' => 'VARCHAR', 'constraint' => 255, 'null' => true],
            'product_sku' => ['type' => 'VARCHAR', 'constraint' => 100, 'null' => true],
            'tax_rate_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'quantity' => ['type' => 'DECIMAL', 'constraint' => '15,4'],
            'unit_price' => ['type' => 'DECIMAL', 'constraint' => '15,2'],
            'discount' => ['type' => 'DECIMAL', 'constraint' => '15,2', 'default' => 0],
            'tax_rate' => ['type' => 'DECIMAL', 'constraint' => '7,4', 'default' => 0],
            'tax_amount' => ['type' => 'DECIMAL', 'constraint' => '15,2', 'default' => 0],
            'line_total' => ['type' => 'DECIMAL', 'constraint' => '15,2'],
            'created_at' => ['type' => 'DATETIME', 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addKey('quotation_id');
        $this->forge->addKey('product_id');
        $this->forge->addForeignKey('quotation_id', 'quotations', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('product_id', 'products', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->createTable('quotation_items', false, $innoDb);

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
        $this->forge->dropTable('quotation_items', true);
        $this->forge->dropTable('quotations', true);
    }
}
