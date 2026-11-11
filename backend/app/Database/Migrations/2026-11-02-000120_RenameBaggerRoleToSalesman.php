<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * The "Bagger" role is now called "Salesman". The code finds this role by
 * name (UserStoreModel::baggerQuery(), UsersController::roleIsBagger()),
 * so every company's role row is renamed. Users, sales and their
 * bagger_id columns are untouched, so past sales stay credited to the same
 * person. A company that already made its own "Salesman" role is skipped,
 * since (company_id, name) is unique. The description is only replaced if
 * it is still the original default.
 */
class RenameBaggerRoleToSalesman extends Migration
{
    private const OLD_DESCRIPTION = 'Assists with packing and stock visibility only';
    private const NEW_DESCRIPTION = 'Credited on the sales they help with; never signs in';

    public function up()
    {
        $this->rename('Bagger', 'Salesman', self::OLD_DESCRIPTION, self::NEW_DESCRIPTION);
    }

    public function down()
    {
        $this->rename('Salesman', 'Bagger', self::NEW_DESCRIPTION, self::OLD_DESCRIPTION);
    }

    private function rename(string $from, string $to, string $fromDescription, string $toDescription): void
    {
        $this->db->query(
            'UPDATE roles SET name = ? WHERE name = ?
               AND company_id NOT IN (SELECT company_id FROM (SELECT company_id FROM roles WHERE name = ? AND company_id IS NOT NULL) AS taken)',
            [$to, $from, $to]
        );
        $this->db->query(
            'UPDATE roles SET description = ? WHERE name = ? AND description = ?',
            [$toDescription, $to, $fromDescription]
        );
    }
}
