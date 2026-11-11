<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Physical Inventory — a full count of a branch by bin location, kept as
 * an inventory of its own. It shares the product catalog with the POS and
 * nothing else: starting a count copies the branch's stock into it, and
 * nothing it records ever flows back into the POS stock.
 *
 * - bin_locations: where stock sits (LD001A, HALLWAY, …), per branch.
 *   An inactive bin is excluded from counting, with a remark saying why.
 *
 * - physical_inventories: one count of one branch (PI-000001).
 *   in_progress -> completed or cancelled.
 *
 * - physical_inventory_stock: the branch's stock copied when the count
 *   started — the figure each item's count is compared with — and its
 *   cost then, for the variance's value.
 *
 * - physical_inventory_bins: a bin being counted in a count — open while
 *   someone scans it, closed when they finish, reopened by a supervisor.
 *   Created the first time the bin is opened.
 *
 * - physical_inventory_lines: what was found in a bin, numbered 1, 2, 3 …
 *   within it. counted_quantity is what the counter entered and is never
 *   changed after the bin closes; an auditor's correction goes in
 *   audited_quantity beside it. A line an auditor adds has no counted
 *   quantity; one they strike out is kept with is_removed = 1.
 *
 * One permission, inventory.count (open, scan and close bins), granted to
 * every role with inventory.adjust — which is what everything else here
 * needs (bins, starting a count, corrections, reopening, completing).
 */
class CreatePhysicalInventory extends Migration
{
    private const PERMISSIONS = [
        'inventory.count' => ['Count Stock', 'Can open, scan and close bins in a physical inventory count', 'inventory.adjust'],
    ];

    public function up()
    {
        $innoDb = $this->db->DBDriver === 'MySQLi' ? ['ENGINE' => 'InnoDB'] : [];
        $id = ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true];
        $timestamps = [
            'created_at' => ['type' => 'DATETIME', 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ];

        $this->forge->addField([
            'id' => $id + ['auto_increment' => true],
            'company_id' => $id,
            'store_id' => $id,
            'code' => ['type' => 'VARCHAR', 'constraint' => 40],
            'description' => ['type' => 'VARCHAR', 'constraint' => 150, 'null' => true],
            'is_active' => ['type' => 'TINYINT', 'constraint' => 1, 'unsigned' => true, 'default' => 1],
            'remarks' => ['type' => 'VARCHAR', 'constraint' => 255, 'null' => true],
            ...$timestamps,
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addUniqueKey(['store_id', 'code']);
        $this->forge->addKey('company_id');
        // addForeignKey(field, table, column, onUpdate, onDelete) — the
        // update rule comes FIRST; the second is what a parent's delete does.
        $this->forge->addForeignKey('company_id', 'companies', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('store_id', 'stores', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->createTable('bin_locations', false, $innoDb);

        $this->forge->addField([
            'id' => $id + ['auto_increment' => true],
            'company_id' => $id,
            'store_id' => $id,
            'reference' => ['type' => 'VARCHAR', 'constraint' => 40],
            'status' => ['type' => 'ENUM', 'constraint' => ['in_progress', 'completed', 'cancelled'], 'default' => 'in_progress'],
            'notes' => ['type' => 'VARCHAR', 'constraint' => 255, 'null' => true],
            'started_by' => $id + ['null' => true],
            'completed_by' => $id + ['null' => true],
            'completed_at' => ['type' => 'DATETIME', 'null' => true],
            'cancelled_at' => ['type' => 'DATETIME', 'null' => true],
            ...$timestamps,
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addUniqueKey(['company_id', 'reference']);
        $this->forge->addKey(['store_id', 'status']);
        $this->forge->addForeignKey('company_id', 'companies', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('store_id', 'stores', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->createTable('physical_inventories', false, $innoDb);

        $this->forge->addField([
            'id' => $id + ['auto_increment' => true],
            'physical_inventory_id' => $id,
            'product_id' => $id,
            'quantity' => ['type' => 'DECIMAL', 'constraint' => '15,4', 'default' => 0],
            'unit_cost' => ['type' => 'DECIMAL', 'constraint' => '15,2', 'null' => true],
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addUniqueKey(['physical_inventory_id', 'product_id']);
        $this->forge->addKey('product_id');
        $this->forge->addForeignKey('physical_inventory_id', 'physical_inventories', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('product_id', 'products', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('physical_inventory_stock', false, $innoDb);

        $this->forge->addField([
            'id' => $id + ['auto_increment' => true],
            'physical_inventory_id' => $id,
            'bin_location_id' => $id,
            'status' => ['type' => 'ENUM', 'constraint' => ['open', 'closed'], 'default' => 'open'],
            'opened_by' => $id + ['null' => true],
            'opened_at' => ['type' => 'DATETIME', 'null' => true],
            'closed_by' => $id + ['null' => true],
            'closed_at' => ['type' => 'DATETIME', 'null' => true],
            'reopened_by' => $id + ['null' => true],
            'reopened_at' => ['type' => 'DATETIME', 'null' => true],
            ...$timestamps,
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addUniqueKey(['physical_inventory_id', 'bin_location_id']);
        $this->forge->addKey('bin_location_id');
        $this->forge->addForeignKey('physical_inventory_id', 'physical_inventories', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('bin_location_id', 'bin_locations', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->createTable('physical_inventory_bins', false, $innoDb);

        $this->forge->addField([
            'id' => $id + ['auto_increment' => true],
            'physical_inventory_id' => $id,
            'count_bin_id' => $id,
            'line_no' => ['type' => 'INT', 'constraint' => 11, 'unsigned' => true],
            'product_id' => $id,
            'counted_quantity' => ['type' => 'DECIMAL', 'constraint' => '15,4', 'null' => true],
            'audited_quantity' => ['type' => 'DECIMAL', 'constraint' => '15,4', 'null' => true],
            'is_removed' => ['type' => 'TINYINT', 'constraint' => 1, 'unsigned' => true, 'default' => 0],
            'counted_by' => $id + ['null' => true],
            'counted_at' => ['type' => 'DATETIME', 'null' => true],
            'audited_by' => $id + ['null' => true],
            'audited_at' => ['type' => 'DATETIME', 'null' => true],
            ...$timestamps,
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addUniqueKey(['count_bin_id', 'line_no']);
        $this->forge->addKey(['physical_inventory_id', 'product_id']);
        $this->forge->addKey('product_id');
        $this->forge->addForeignKey('physical_inventory_id', 'physical_inventories', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('count_bin_id', 'physical_inventory_bins', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('product_id', 'products', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->createTable('physical_inventory_lines', false, $innoDb);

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
        $this->forge->dropTable('physical_inventory_lines', true);
        $this->forge->dropTable('physical_inventory_bins', true);
        $this->forge->dropTable('physical_inventory_stock', true);
        $this->forge->dropTable('physical_inventories', true);
        $this->forge->dropTable('bin_locations', true);
    }
}
