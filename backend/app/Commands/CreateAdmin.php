<?php

namespace App\Commands;

use App\Models\UserModel;
use CodeIgniter\CLI\BaseCommand;
use CodeIgniter\CLI\CLI;
use Config\Database;

/**
 * The first sign-in for a fresh install. The seeders create the company,
 * roles and permissions but no user, so a new deployment would otherwise
 * have no way in. This:
 *  - makes sure the company's Dev Admin role exists and holds EVERY
 *    permission (the installer/maintainer role: Terminal Setup, invoice
 *    series, system switches — see RoleLevels), and
 *  - creates a user on it (or on another role given with --role).
 *
 *   php spark pos:create-admin --username admin --name "Administrator" --password "..."
 *
 * Safe to re-run: an existing username is left alone (use the app's own
 * password reset for that), and the role's permissions are just topped up.
 */
class CreateAdmin extends BaseCommand
{
    protected $group       = 'POS';
    protected $name        = 'pos:create-admin';
    protected $description = 'Creates the Dev Admin role (all permissions) and a first admin user for a fresh install.';
    protected $usage       = 'pos:create-admin --username <name> --password <password> [--name "Full Name"] [--email <email>] [--role "Dev Admin"]';
    protected $options     = [
        '--username' => 'Sign-in name (required)',
        '--password' => 'Password, at least 8 characters (asked for if left out)',
        '--name'     => 'Display name (default: Administrator)',
        '--email'    => 'Email (optional)',
        '--role'     => 'Role to give the user (default: Dev Admin)',
    ];

    public function run(array $params)
    {
        $db = Database::connect();
        $company = $db->table('companies')->orderBy('id')->get()->getFirstRow();
        if (! $company) {
            CLI::error('No company yet — run "php spark db:seed DatabaseSeeder" first.');

            return EXIT_ERROR;
        }

        $username = trim((string) (CLI::getOption('username') ?? ''));
        if ($username === '') {
            CLI::error('Give a --username.');

            return EXIT_ERROR;
        }
        $password = (string) (CLI::getOption('password') ?? '');
        if ($password === '') {
            $password = CLI::prompt('Password (8+ characters)', null, 'required|min_length[8]');
        }
        if (strlen($password) < 8) {
            CLI::error('The password must be at least 8 characters.');

            return EXIT_ERROR;
        }
        $roleName = trim((string) (CLI::getOption('role') ?? 'Dev Admin'));
        $now = date('Y-m-d H:i:s');

        // The role — created when missing; Dev Admin always holds every permission.
        $role = $db->table('roles')->where(['company_id' => $company->id, 'name' => $roleName])->get()->getFirstRow();
        if (! $role) {
            if ($roleName !== 'Dev Admin') {
                CLI::error("There is no \"{$roleName}\" role — run the seeders, or leave --role out to use Dev Admin.");

                return EXIT_ERROR;
            }
            $db->table('roles')->insert([
                'company_id' => $company->id,
                'name' => 'Dev Admin',
                'description' => 'Full access across the entire system, for the installer/maintainer — same permissions as Super Admin, but Custom (not System) so it can be edited.',
                'is_system' => 0,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $role = $db->table('roles')->where('id', $db->insertID())->get()->getFirstRow();
            CLI::write('Created the Dev Admin role.', 'green');
        }
        if ($role->name === 'Dev Admin') {
            $have = array_column($db->table('role_permissions')->select('permission_id')->where('role_id', $role->id)->get()->getResultArray(), 'permission_id');
            $added = 0;
            foreach ($db->table('permissions')->select('id')->get()->getResult() as $p) {
                if (! in_array($p->id, $have, false)) {
                    $db->table('role_permissions')->insert(['role_id' => $role->id, 'permission_id' => $p->id, 'created_at' => $now]);
                    $added++;
                }
            }
            if ($added > 0) {
                CLI::write("Gave Dev Admin {$added} permission(s).", 'green');
            }
        }

        // The user.
        $users = model(UserModel::class);
        if ($users->where('username', $username)->first()) {
            CLI::write("A user \"{$username}\" already exists — left as it is.", 'yellow');

            return EXIT_SUCCESS;
        }
        $id = $users->insert([
            'company_id' => $company->id,
            'role_id' => $role->id,
            'name' => trim((string) (CLI::getOption('name') ?? 'Administrator')) ?: 'Administrator',
            'email' => CLI::getOption('email') ?: null,
            'username' => $username,
            'password' => $password,
            'is_active' => 1,
        ], true);
        if ($id === false) {
            CLI::error('Could not create the user: ' . implode(' ', $users->errors()));

            return EXIT_ERROR;
        }

        CLI::write("Created \"{$username}\" ({$role->name}). Sign in, then change the password from the account menu.", 'green');

        return EXIT_SUCCESS;
    }
}
