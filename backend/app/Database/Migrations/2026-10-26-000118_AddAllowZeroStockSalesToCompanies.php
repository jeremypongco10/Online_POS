<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * companies.allow_zero_stock_sales — whether the POS may sell a tracked
 * item the system shows too little stock for (Settings → Security →
 * Selling). Defaults to 1, which is how every sale has always worked:
 * the goods are at the counter, the count is what's behind, and the
 * stock goes negative to be recounted. 0 refuses the sale instead
 * (SalesController::create), for a business whose counts are kept
 * accurate and wants the till to enforce them.
 */
class AddAllowZeroStockSalesToCompanies extends Migration
{
    public function up()
    {
        $this->forge->addColumn('companies', [
            'allow_zero_stock_sales' => ['type' => 'TINYINT', 'constraint' => 1, 'unsigned' => true, 'default' => 1, 'after' => 'require_manual_discount_approval'],
        ]);
    }

    public function down()
    {
        $this->forge->dropColumn('companies', 'allow_zero_stock_sales');
    }
}
