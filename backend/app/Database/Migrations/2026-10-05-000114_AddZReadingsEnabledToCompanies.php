<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Daily Z-readings become a company setting. The BIR requires one per
 * terminal per business day, so Philippine (VAT) companies keep them on;
 * a GST company (Papua New Guinea) has no such rule and starts with them
 * off — no end-of-day Z prompt, no "missing Z-reading" alerts. Either can
 * switch it in Settings.
 */
class AddZReadingsEnabledToCompanies extends Migration
{
    public function up()
    {
        $this->forge->addColumn('companies', [
            'z_readings_enabled' => ['type' => 'TINYINT', 'constraint' => 1, 'unsigned' => true, 'default' => 1, 'after' => 'timezone'],
        ]);
        $this->db->query("UPDATE companies SET z_readings_enabled = 0 WHERE tax_system = 'gst'");
    }

    public function down()
    {
        $this->forge->dropColumn('companies', 'z_readings_enabled');
    }
}
