<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Stock Transfers — many products moved from one branch to another as one
 * document (TR-000001), in two steps: the source sends, the destination
 * receives.
 *
 * - stock_transfers: draft -> in_transit -> received, or cancelled.
 *   Sending takes the stock out of the source branch; receiving adds what
 *   actually arrived at the destination. Cancelling a transfer in transit
 *   puts its stock back at the source.
 *
 * - stock_transfer_items: one product per line. quantity is what was
 *   sent; received_quantity is what the destination counted in (null
 *   until received). The difference is the shortage.
 *
 * Uses the existing inventory.transfer permission — no new one.
 */
class CreateStockTransfers extends Migration
{
    public function up()
    {
        $innoDb = $this->db->DBDriver === 'MySQLi' ? ['ENGINE' => 'InnoDB'] : [];
        $id = ['type' => 'BIGINT', 'constraint' => 20, 'unsigned' => true];

        $this->forge->addField([
            'id' => $id + ['auto_increment' => true],
            'company_id' => $id,
            'reference' => ['type' => 'VARCHAR', 'constraint' => 40],
            'from_store_id' => $id,
            'to_store_id' => $id,
            'status' => ['type' => 'ENUM', 'constraint' => ['draft', 'in_transit', 'received', 'cancelled'], 'default' => 'draft'],
            'notes' => ['type' => 'VARCHAR', 'constraint' => 255, 'null' => true],
            'receive_notes' => ['type' => 'VARCHAR', 'constraint' => 255, 'null' => true],
            'created_by' => $id + ['null' => true],
            'sent_by' => $id + ['null' => true],
            'sent_at' => ['type' => 'DATETIME', 'null' => true],
            'received_by' => $id + ['null' => true],
            'received_at' => ['type' => 'DATETIME', 'null' => true],
            'cancelled_by' => $id + ['null' => true],
            'cancelled_at' => ['type' => 'DATETIME', 'null' => true],
            'created_at' => ['type' => 'DATETIME', 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addUniqueKey(['company_id', 'reference']);
        $this->forge->addKey(['from_store_id', 'status']);
        $this->forge->addKey(['to_store_id', 'status']);
        // addForeignKey(field, table, column, onUpdate, onDelete).
        $this->forge->addForeignKey('company_id', 'companies', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('from_store_id', 'stores', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->addForeignKey('to_store_id', 'stores', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->createTable('stock_transfers', false, $innoDb);

        $this->forge->addField([
            'id' => $id + ['auto_increment' => true],
            'stock_transfer_id' => $id,
            'product_id' => $id,
            'quantity' => ['type' => 'DECIMAL', 'constraint' => '15,4', 'default' => 0],
            'received_quantity' => ['type' => 'DECIMAL', 'constraint' => '15,4', 'null' => true],
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addUniqueKey(['stock_transfer_id', 'product_id']);
        $this->forge->addKey('product_id');
        $this->forge->addForeignKey('stock_transfer_id', 'stock_transfers', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('product_id', 'products', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('stock_transfer_items', false, $innoDb);
    }

    public function down()
    {
        $this->forge->dropTable('stock_transfer_items', true);
        $this->forge->dropTable('stock_transfers', true);
    }
}
