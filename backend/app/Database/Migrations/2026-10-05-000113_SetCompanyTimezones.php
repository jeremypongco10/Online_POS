<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Every company was created on UTC, and nothing applied the setting — so
 * a Philippine store's business day began at 8am local time (see
 * CompanyClock). Peso companies still on UTC move to Asia/Manila, and new
 * companies start there. Timestamps already stored are left as written;
 * only what's recorded from now on uses the company's clock.
 */
class SetCompanyTimezones extends Migration
{
    public function up()
    {
        $this->db->query("UPDATE companies SET timezone = 'Asia/Manila' WHERE currency = 'PHP' AND (timezone IS NULL OR timezone IN ('', 'UTC'))");
        $this->forge->modifyColumn('companies', [
            'timezone' => ['type' => 'VARCHAR', 'constraint' => 64, 'default' => 'Asia/Manila'],
        ]);
    }

    public function down()
    {
        $this->forge->modifyColumn('companies', [
            'timezone' => ['type' => 'VARCHAR', 'constraint' => 64, 'default' => 'UTC'],
        ]);
    }
}
