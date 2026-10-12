<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Room for more than one reference on a non-cash payment — a card slip
 * carries an approval code, a terminal trace number and the last four
 * digits; a GCash payment a reference number and the sender's mobile.
 * `reference` stays the first one (and keeps its special meaning on an
 * exchange-credit payment: the return number).
 */
class AddExtraPaymentReferences extends Migration
{
    public function up()
    {
        $this->forge->addColumn('payments', [
            'reference_2' => ['type' => 'VARCHAR', 'constraint' => 100, 'null' => true, 'after' => 'reference'],
            'reference_3' => ['type' => 'VARCHAR', 'constraint' => 100, 'null' => true, 'after' => 'reference_2'],
            'reference_4' => ['type' => 'VARCHAR', 'constraint' => 100, 'null' => true, 'after' => 'reference_3'],
        ]);
    }

    public function down()
    {
        $this->forge->dropColumn('payments', ['reference_2', 'reference_3', 'reference_4']);
    }
}
