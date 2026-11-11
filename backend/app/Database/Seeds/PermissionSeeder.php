<?php

namespace App\Database\Seeds;

use CodeIgniter\Database\Seeder;

class PermissionSeeder extends Seeder
{
    /**
     * slug => [name, description]
     */
    private array $permissions = [
        'products.view' => ['View Products', 'Can view product records'],
        'products.create' => ['Create Products', 'Can create new products'],
        'products.update' => ['Update Products', 'Can edit existing products'],
        'products.delete' => ['Delete Products', 'Can delete products'],

        'inventory.view' => ['View Inventory', 'Can view stock levels'],
        'inventory.adjust' => ['Adjust Inventory', 'Can make manual stock adjustments'],
        // Physical Inventory counters: open, scan and close bins only (see CreatePhysicalInventory).
        'inventory.count' => ['Count Stock', 'Can open, scan and close bins in a physical inventory count'],
        'inventory.transfer' => ['Transfer Inventory', 'Can transfer stock between stores'],

        'sales.create' => ['Create Sales', 'Can ring up new sales'],
        'sales.view' => ['View Sales', 'Can view sales history'],
        'sales.void' => ['Void Sales', 'Can void a sale'],
        'sales.refund' => ['Refund Sales', 'Can process a refund'],
        // Same authority as sales.void: a supervisor sign-off gate, this
        // time for Manual Discount specifically — see
        // AddSalesDiscountPermission for the existing-install backfill.
        'sales.discount' => ['Approve Discounts', 'Can approve a manual/discretionary discount that falls outside the standard discount types'],

        'customers.view' => ['View Customers', 'Can view customer records'],
        'customers.create' => ['Create Customers', 'Can create new customers'],
        'customers.update' => ['Update Customers', 'Can edit existing customers'],

        'loyalty.view' => ['View Loyalty', 'Can view loyalty card balances and points'],
        'loyalty.manage' => ['Manage Loyalty', 'Can issue cards and adjust points/balance'],

        // Deliberately separate from reports.view: the Dashboard is a
        // quick daily snapshot, while Reports is the full historical
        // report set — a role can be given one without the other.
        'dashboard.view' => ['View Dashboard', "Can view the dashboard's daily snapshot"],
        'reports.view' => ['View Reports', 'Can view sales and inventory reports'],

        'users.view' => ['View Users', 'Can view user accounts'],
        'users.create' => ['Create Users', 'Can create new user accounts'],
        'users.update' => ['Update Users', 'Can edit existing user accounts'],
        // Deliberately not granted to any role by RoleSeeder — see
        // AddUsersDeletePermission for why even Super Admin/Company Admin
        // don't get this one automatically. A permanent delete, unlike
        // update/deactivate, so it exists in the catalog but is meant to
        // be handed out narrowly (a dev/test-cleanup role), never as part
        // of ordinary account management.
        'users.delete' => ['Delete Users', 'Can permanently delete a user account (not deactivate) — bypasses the normal deactivate-only workflow'],

        'stores.view' => ['View Stores', 'Can view store records'],
        'stores.manage' => ['Manage Stores', 'Can create and edit stores'],

        // The following extend beyond the original example list to give
        // every API resource group (Phase 3) real authorization coverage.
        'companies.view' => ['View Companies', 'Can view company records'],
        'companies.manage' => ['Manage Companies', 'Can create and edit companies'],

        'roles.view' => ['View Roles', 'Can view roles and their permissions'],
        'roles.manage' => ['Manage Roles', 'Can create/edit roles and assign permissions'],

        'categories.view' => ['View Categories', 'Can view product categories'],
        'categories.manage' => ['Manage Categories', 'Can create and edit categories'],

        'units.view' => ['View Units', 'Can view units of measure'],
        'units.manage' => ['Manage Units', 'Can create and edit units of measure'],

        'taxes.view' => ['View Taxes', 'Can view tax rate configuration'],
        'taxes.manage' => ['Manage Taxes', 'Can create and edit tax rates'],

        'suppliers.view' => ['View Suppliers', 'Can view supplier records'],
        'suppliers.manage' => ['Manage Suppliers', 'Can create and edit suppliers'],

        'purchases.view' => ['View Purchases', 'Can view purchase orders'],
        'purchases.create' => ['Create Purchases', 'Can create purchase orders'],
        'purchases.manage' => ['Manage Purchases', 'Can edit and receive purchase orders'],

        // Ringing a quote up at the POS needs only sales.create — these
        // cover the Back Office Quotations screen (see CreateQuotations).
        'quotations.view' => ['View Quotations', 'Can view customer quotations'],
        'quotations.manage' => ['Manage Quotations', 'Can create, edit, send and cancel customer quotations'],

        'registers.view' => ['View POS Terminals', 'Can view POS terminals'],
        'registers.manage' => ['Manage POS Terminals', 'Can create and edit POS terminals'],

        'cash-sessions.view' => ['View Cash Sessions', 'Can view cash drawer sessions'],
        'cash-sessions.manage' => ['Manage Cash Sessions', 'Can open and close cash drawer sessions'],

        'payments.view' => ['View Payments', 'Can view sale payments'],

        'payment-methods.view' => ['View Payment Methods', 'Can view the payment methods offered at checkout'],
        'payment-methods.manage' => ['Manage Payment Methods', 'Can add, rename, and activate/deactivate payment methods'],

        'invoice-series.view' => ['View Invoice Series', 'Can view sales invoice numbering series and their configuration'],
        'invoice-series.manage' => ['Manage Invoice Series', 'Can create, edit, activate, and deactivate sales invoice numbering series'],
        'readings.view' => ['View X/Z Readings', 'Can take an X-reading and view issued Z-readings'],
        'readings.manage' => ['Generate Z-Readings', 'Can close the period and issue a Z-reading'],

        'returns.view' => ['View Returns', 'Can view sales returns'],
        'returns.create' => ['Create Returns', 'Can request a sales return'],
        // Deliberately separate from returns.create: approving is what
        // actually issues the refund and restocks inventory, so a
        // cashier who can request a return should not necessarily be
        // able to authorize their own refund.
        'returns.approve' => ['Approve Returns', 'Can approve a pending return, issuing the refund and restocking inventory'],

        // Utang (charge to account). Approving a charge lets a customer leave
        // without paying, so it sits with supervisors; collecting a payment is
        // taking money in, which any cashier does.
        'credit.approve' => ['Approve Charge Sales', 'Can approve a sale charged to a customer account at the register'],
        'credit.collect' => ['Collect Account Payments', 'Can receive a payment toward a customer account balance'],

        'audit.view' => ['View Audit Trail', 'Can view the audit trail of who did what, and when'],

        // Deliberately one flat permission, not view/manage — there's no
        // read-only mode for a chat that makes sense; a role either uses it
        // or doesn't. Never granted to Cashier/Cashier Supervisor (see
        // GrantChatPermissionToExistingRoles) — chat has no POS-side UI at
        // all, so the permission would have nothing to reach for either role.
        'chat.access' => ['Access Chat', 'Can send and receive Back Office direct messages'],
    ];

    public function run()
    {
        $now = date('Y-m-d H:i:s');

        foreach ($this->permissions as $slug => [$name, $description]) {
            $exists = $this->db->table('permissions')->where('slug', $slug)->get()->getFirstRow();

            if ($exists) {
                continue;
            }

            $this->db->table('permissions')->insert([
                'name' => $name,
                'slug' => $slug,
                'description' => $description,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }
}
