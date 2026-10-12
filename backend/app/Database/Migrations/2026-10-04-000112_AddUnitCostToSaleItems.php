<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * The branch's cost of each item at the moment it was sold, frozen onto
 * the sale line — the same way product_name and unit_price are.
 *
 * Without it, a profit report can only multiply what was sold by today's
 * cost (store_product_prices.cost_price), so every cost change silently
 * rewrites the profit of every past sale. NULL on lines sold before this
 * existed and on custom items (no catalog cost); the profit report falls
 * back to the current cost for those and says how many lines it estimated.
 */
class AddUnitCostToSaleItems extends Migration
{
    public function up()
    {
        $this->forge->addColumn('sale_items', [
            'unit_cost' => ['type' => 'DECIMAL', 'constraint' => '15,2', 'null' => true, 'after' => 'unit_price'],
        ]);
    }

    public function down()
    {
        $this->forge->dropColumn('sale_items', 'unit_cost');
    }
}
