<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Stocktakes — a full count of one branch's stock (or one category of
 * it), counted line by line and then applied in one go.
 *
 * - stocktakes: the session. in_progress -> completed (adjustments
 *   posted) or cancelled (nothing posted). One in progress per branch at
 *   a time, enforced in StocktakesController.
 *
 * - stocktake_items: one row per product in scope, created when the
 *   stocktake starts; counted_quantity stays NULL until someone counts it.
 *   system_quantity is the system's on-hand figure at the moment the line
 *   was last counted — not when the stocktake started — so completing
 *   applies (counted − system_quantity) to whatever is on hand by then,
 *   and anything sold after the item was counted still comes off. That is
 *   what lets a store keep trading during a count.
 *
 * Completing writes ordinary 'adjustment' inventory_transactions with
 * reference_type 'stocktake', so the movements history shows them like
 * any other adjustment. No new permissions: inventory.view to look,
 * inventory.adjust to count and complete.
 */
class CreateStocktakes extends Migration
{
    public function up()
    {
        $innoDb = $this->db->DBDriver === 'MySQLi' ? ['ENGINE' => 'InnoDB'] : [];

        $this->forge->addField([
            'id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'auto_increment' => true],
            'company_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'store_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'reference' => ['type' => 'VARCHAR', 'constraint' => 40],
            'status' => ['type' => 'ENUM', 'constraint' => ['in_progress', 'completed', 'cancelled'], 'default' => 'in_progress'],
            'category_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'notes' => ['type' => 'VARCHAR', 'constraint' => 255, 'null' => true],
            'started_by' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'completed_by' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'completed_at' => ['type' => 'DATETIME', 'null' => true],
            'cancelled_at' => ['type' => 'DATETIME', 'null' => true],
            'created_at' => ['type' => 'DATETIME', 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addKey(['store_id', 'status']);
        $this->forge->addUniqueKey(['company_id', 'reference']);
        // addForeignKey(field, table, column, onUpdate, onDelete) — the
        // update rule comes FIRST. Ids never change, so updates cascade;
        // the second value is what happens when the parent row is deleted.
        $this->forge->addForeignKey('company_id', 'companies', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('store_id', 'stores', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->addForeignKey('category_id', 'categories', 'id', 'CASCADE', 'SET NULL');
        $this->forge->createTable('stocktakes', false, $innoDb);

        $this->forge->addField([
            'id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'auto_increment' => true],
            'stocktake_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'product_id' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true],
            'counted_quantity' => ['type' => 'DECIMAL', 'constraint' => '15,4', 'null' => true],
            'system_quantity' => ['type' => 'DECIMAL', 'constraint' => '15,4', 'null' => true],
            'adjusted_quantity' => ['type' => 'DECIMAL', 'constraint' => '15,4', 'null' => true],
            'counted_by' => ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true, 'null' => true],
            'counted_at' => ['type' => 'DATETIME', 'null' => true],
            'created_at' => ['type' => 'DATETIME', 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addUniqueKey(['stocktake_id', 'product_id']);
        $this->forge->addKey('product_id');
        $this->forge->addForeignKey('stocktake_id', 'stocktakes', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('product_id', 'products', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('stocktake_items', false, $innoDb);
    }

    public function down()
    {
        $this->forge->dropTable('stocktake_items', true);
        $this->forge->dropTable('stocktakes', true);
    }
}
