<?php

use CodeIgniter\Router\RouteCollection;

/** @var RouteCollection $routes */
$routes->get('/', 'Home::index');

// CORS preflight: browsers send OPTIONS before any cross-origin POST/PUT/
// DELETE, but no route below registers OPTIONS explicitly, so without this
// catch-all every preflight 404s before the 'cors' global filter ever runs.
$routes->options('(:any)', static function () {
    return service('response')->setStatusCode(204);
});

$routes->group('api/v1', ['namespace' => 'App\Controllers\Api\V1'], static function (RouteCollection $routes) {

    // --- Auth: login/refresh are public, everything else needs a token ---
    $routes->group('auth', static function (RouteCollection $routes) {
        // Stricter than the global API rate limit (see Filters::$globals)
        // — credential guessing is the highest-value target on this API,
        // and per-account lockout (UserModel::registerFailedLogin) alone
        // doesn't stop a distributed/low-and-slow attempt across accounts.
        $routes->post('login', 'AuthController::login', ['filter' => 'rateLimit:10,300,auth']);
        $routes->post('refresh', 'AuthController::refresh', ['filter' => 'rateLimit:20,300,auth']);
        $routes->get('me', 'AuthController::me', ['filter' => 'jwtAuth']);
        $routes->post('logout', 'AuthController::logout', ['filter' => 'jwtAuth']);
        $routes->post('change-password', 'AuthController::changePassword', ['filter' => 'jwtAuth']);
        // Same rate-limit shape as authorize-item-void/authorize-cart-void
        // below — a credential re-check behind an already-authenticated
        // request, not the unauthenticated login attempt the stricter
        // 'auth' scope above guards.
        $routes->post('verify-password', 'AuthController::verifyPassword', ['filter' => ['rateLimit:10,300,unlock-auth', 'jwtAuth']]);
    });

    // --- Everything below requires a valid access token ---
    $routes->group('', ['filter' => 'jwtAuth'], static function (RouteCollection $routes) {

        $routes->group('companies', static function (RouteCollection $routes) {
            $routes->get('', 'CompaniesController::index', ['filter' => 'permission:companies.view']);
            $routes->get('(:num)', 'CompaniesController::show/$1', ['filter' => 'permission:companies.view']);
            $routes->post('', 'CompaniesController::create', ['filter' => 'permission:companies.manage']);
            $routes->put('(:num)', 'CompaniesController::update/$1', ['filter' => 'permission:companies.manage']);
            $routes->delete('(:num)', 'CompaniesController::delete/$1', ['filter' => 'permission:companies.manage']);
            $routes->post('(:num)/logo', 'CompaniesController::uploadLogo/$1', ['filter' => 'permission:companies.manage']);
            $routes->delete('(:num)/logo', 'CompaniesController::deleteLogo/$1', ['filter' => 'permission:companies.manage']);
        });

        $routes->group('stores', static function (RouteCollection $routes) {
            // Read-only, and already narrowed to the caller's own branches: any role
            // that works in a branch-based screen may list them (see PermissionFilter).
            $routes->get('', 'StoresController::index', ['filter' => 'permission:stores.view,purchases.view,inventory.view,inventory.count,returns.view,cash-sessions.view,readings.view,reports.view,dashboard.view,products.view,sales.create']);
            $routes->get('(:num)', 'StoresController::show/$1', ['filter' => 'permission:stores.view,purchases.view,inventory.view,inventory.count,returns.view,cash-sessions.view,readings.view,reports.view,dashboard.view,products.view,sales.create']);
            $routes->get('(:num)/users', 'StoresController::users/$1', ['filter' => 'permission:stores.view']);
            // Gated on sales.create (not stores.view) since this is what a
            // cashier's POS screen calls to populate a bagger picker.
            $routes->get('(:num)/baggers', 'StoresController::baggers/$1', ['filter' => 'permission:sales.create']);
            $routes->post('', 'StoresController::create', ['filter' => 'permission:stores.manage']);
            $routes->put('(:num)', 'StoresController::update/$1', ['filter' => 'permission:stores.manage']);
            $routes->delete('(:num)', 'StoresController::delete/$1', ['filter' => 'permission:stores.manage']);
        });

        $routes->group('users', static function (RouteCollection $routes) {
            $routes->get('', 'UsersController::index', ['filter' => 'permission:users.view']);
            $routes->get('stores/assignable', 'UsersController::assignableStores', ['filter' => 'permission:users.update']);
            $routes->get('(:num)', 'UsersController::show/$1', ['filter' => 'permission:users.view']);
            $routes->get('(:num)/stores', 'UsersController::stores/$1', ['filter' => 'permission:users.view']);
            $routes->put('(:num)/stores', 'UsersController::syncStores/$1', ['filter' => 'permission:users.update']);
            $routes->put('(:num)/role', 'UsersController::assignRole/$1', ['filter' => 'permission:users.update']);
            $routes->post('(:num)/reset-password', 'UsersController::resetPassword/$1', ['filter' => 'permission:users.update']);
            $routes->post('', 'UsersController::create', ['filter' => 'permission:users.create']);
            $routes->put('(:num)', 'UsersController::update/$1', ['filter' => 'permission:users.update']);
            $routes->post('(:num)/activate', 'UsersController::activate/$1', ['filter' => 'permission:users.update']);
            $routes->post('(:num)/deactivate', 'UsersController::deactivate/$1', ['filter' => 'permission:users.update']);
            // Deliberately its own permission, not users.update — see
            // AddUsersDeletePermission for why this is granted to nobody
            // by default, not even Super Admin/Company Admin.
            $routes->delete('(:num)', 'UsersController::delete/$1', ['filter' => 'permission:users.delete']);
        });

        $routes->group('roles', static function (RouteCollection $routes) {
            $routes->get('', 'RolesController::index', ['filter' => 'permission:roles.view']);
            $routes->get('(:num)', 'RolesController::show/$1', ['filter' => 'permission:roles.view']);
            $routes->get('(:num)/permissions', 'RolesController::permissions/$1', ['filter' => 'permission:roles.view']);
            $routes->put('(:num)/permissions', 'RolesController::syncPermissions/$1', ['filter' => 'permission:roles.manage']);
            $routes->post('', 'RolesController::create', ['filter' => 'permission:roles.manage']);
            $routes->put('(:num)', 'RolesController::update/$1', ['filter' => 'permission:roles.manage']);
            $routes->delete('(:num)', 'RolesController::delete/$1', ['filter' => 'permission:roles.manage']);
        });

        $routes->group('permissions', static function (RouteCollection $routes) {
            $routes->get('', 'PermissionsController::index', ['filter' => 'permission:roles.view']);
            $routes->get('(:num)', 'PermissionsController::show/$1', ['filter' => 'permission:roles.view']);
        });

        $routes->group('products', static function (RouteCollection $routes) {
            $routes->get('', 'ProductsController::index', ['filter' => 'permission:products.view']);
            $routes->get('catalog', 'ProductsController::catalog', ['filter' => 'permission:products.view']);
            $routes->get('catalog/summary', 'ProductsController::catalogSummary', ['filter' => 'permission:products.view']);
            $routes->post('bulk', 'ProductsController::bulkCreate', ['filter' => 'permission:products.create']);
            $routes->put('prices/bulk', 'ProductsController::bulkUpdatePrices', ['filter' => 'permission:products.update']);
            $routes->get('(:num)', 'ProductsController::show/$1', ['filter' => 'permission:products.view']);
            $routes->post('', 'ProductsController::create', ['filter' => 'permission:products.create']);
            $routes->put('(:num)', 'ProductsController::update/$1', ['filter' => 'permission:products.update']);
            $routes->delete('(:num)', 'ProductsController::delete/$1', ['filter' => 'permission:products.delete']);
            $routes->get('(:num)/prices', 'ProductsController::prices/$1', ['filter' => 'permission:products.view']);
            $routes->get('(:num)/minimum-stock', 'ProductsController::minimumStock/$1', ['filter' => 'permission:products.view']);
            $routes->put('(:num)/minimum-stock', 'ProductsController::updateMinimumStock/$1', ['filter' => 'permission:products.create,products.update']);
            $routes->put('(:num)/prices', 'ProductsController::updatePrices/$1', ['filter' => 'permission:products.update']);
            // A store's shared Favorites list (the POS pill). Starring is a
            // product edit; reading it needs no route of its own — it rides
            // on the prices GET above and the ?favorites=1 list filter.
            $routes->put('(:num)/favorite', 'ProductsController::setFavorite/$1', ['filter' => 'permission:products.update']);
            $routes->post('(:num)/image', 'ProductsController::uploadImage/$1', ['filter' => 'permission:products.update']);
            $routes->delete('(:num)/image', 'ProductsController::deleteImage/$1', ['filter' => 'permission:products.update']);
            // Resolved (product override -> category override -> eligible-
            // by-default) eligibility for one product across every discount
            // type — read on products.view since any POS role that can ring
            // this product up needs to know what it can be discounted with;
            // written on products.update, same as every other product edit.
            // Basket-wide: one call answers "which of these lines qualify"
            // when the cashier picks a single discount for the whole sale.
            // Declared before the (:num) variant purely for readability —
            // (:num) can't match this literal segment either way.
            $routes->get('discount-eligibility', 'ProductsController::bulkDiscountEligibility', ['filter' => 'permission:products.view']);
            $routes->get('(:num)/discount-eligibility', 'ProductsController::discountEligibility/$1', ['filter' => 'permission:products.view']);
            $routes->put('(:num)/discount-eligibility', 'ProductsController::updateDiscountEligibility/$1', ['filter' => 'permission:products.update']);
        });

        $routes->group('categories', static function (RouteCollection $routes) {
            $routes->get('', 'CategoriesController::index', ['filter' => 'permission:categories.view']);
            $routes->get('tree', 'CategoriesController::tree', ['filter' => 'permission:categories.view']);
            $routes->get('(:num)', 'CategoriesController::show/$1', ['filter' => 'permission:categories.view']);
            $routes->post('', 'CategoriesController::create', ['filter' => 'permission:categories.manage']);
            $routes->put('(:num)', 'CategoriesController::update/$1', ['filter' => 'permission:categories.manage']);
            $routes->delete('(:num)', 'CategoriesController::delete/$1', ['filter' => 'permission:categories.manage']);
            // This category's own discount-type overrides — the primary,
            // maintainable lever (see CategoriesController::updateDiscountEligibility).
            $routes->get('(:num)/discount-eligibility', 'CategoriesController::discountEligibility/$1', ['filter' => 'permission:categories.view']);
            $routes->put('(:num)/discount-eligibility', 'CategoriesController::updateDiscountEligibility/$1', ['filter' => 'permission:categories.manage']);
        });

        $routes->group('units', static function (RouteCollection $routes) {
            $routes->get('', 'UnitsController::index', ['filter' => 'permission:units.view']);
            $routes->get('(:num)', 'UnitsController::show/$1', ['filter' => 'permission:units.view']);
            $routes->post('', 'UnitsController::create', ['filter' => 'permission:units.manage']);
            $routes->put('(:num)', 'UnitsController::update/$1', ['filter' => 'permission:units.manage']);
            $routes->delete('(:num)', 'UnitsController::delete/$1', ['filter' => 'permission:units.manage']);
        });

        $routes->group('taxes', static function (RouteCollection $routes) {
            $routes->get('', 'TaxesController::index', ['filter' => 'permission:taxes.view']);
            $routes->get('(:num)', 'TaxesController::show/$1', ['filter' => 'permission:taxes.view']);
            $routes->post('', 'TaxesController::create', ['filter' => 'permission:taxes.manage']);
            $routes->put('(:num)', 'TaxesController::update/$1', ['filter' => 'permission:taxes.manage']);
            $routes->delete('(:num)', 'TaxesController::delete/$1', ['filter' => 'permission:taxes.manage']);
        });

        $routes->group('inventory', static function (RouteCollection $routes) {
            $routes->get('', 'InventoryController::index', ['filter' => 'permission:inventory.view']);
            $routes->get('movements', 'InventoryController::movements', ['filter' => 'permission:inventory.view']);
            $routes->get('stock', 'InventoryController::stock', ['filter' => 'permission:inventory.view']);
            $routes->get('summary', 'InventoryController::summary', ['filter' => 'permission:inventory.view']);
            $routes->put('reorder-level', 'InventoryController::setReorderLevel', ['filter' => 'permission:inventory.adjust']);
            $routes->get('by-product/(:num)', 'InventoryController::byProduct/$1', ['filter' => 'permission:inventory.view']);
            $routes->get('(:num)', 'InventoryController::show/$1', ['filter' => 'permission:inventory.view']);
            $routes->post('adjust', 'InventoryController::adjust', ['filter' => 'permission:inventory.adjust']);
            $routes->get('transfer-destinations', 'InventoryController::transferDestinations', ['filter' => 'permission:inventory.transfer']);
            $routes->post('transfer', 'InventoryController::transfer', ['filter' => 'permission:inventory.transfer']);
        });

        // Physical Inventory — a branch counted bin by bin, kept apart from
        // the POS stock (see PhysicalInventoriesController). Counters hold
        // inventory.count; everything else needs inventory.adjust, and a
        // closed bin is checked for it again inside the controller.
        $routes->group('bin-locations', static function (RouteCollection $routes) {
            $routes->get('', 'BinLocationsController::index', ['filter' => 'permission:inventory.view,inventory.count,inventory.adjust']);
            $routes->post('', 'BinLocationsController::create', ['filter' => 'permission:inventory.adjust']);
            $routes->post('import', 'BinLocationsController::import', ['filter' => 'permission:inventory.adjust']);
            $routes->put('(:num)', 'BinLocationsController::update/$1', ['filter' => 'permission:inventory.adjust']);
            $routes->delete('(:num)', 'BinLocationsController::delete/$1', ['filter' => 'permission:inventory.adjust']);
        });

        $routes->group('physical-inventories', static function (RouteCollection $routes) {
            $routes->get('', 'PhysicalInventoriesController::index', ['filter' => 'permission:inventory.view,inventory.count']);
            $routes->get('(:num)', 'PhysicalInventoriesController::show/$1', ['filter' => 'permission:inventory.view,inventory.count']);
            $routes->get('(:num)/bins', 'PhysicalInventoriesController::bins/$1', ['filter' => 'permission:inventory.view,inventory.count']);
            $routes->get('(:num)/bins/(:num)', 'PhysicalInventoriesController::showBin/$1/$2', ['filter' => 'permission:inventory.view,inventory.count']);
            $routes->get('(:num)/variance', 'PhysicalInventoriesController::variance/$1', ['filter' => 'permission:inventory.adjust']);
            $routes->post('', 'PhysicalInventoriesController::create', ['filter' => 'permission:inventory.adjust']);
            $routes->post('(:num)/bins/open', 'PhysicalInventoriesController::openBin/$1', ['filter' => 'permission:inventory.count,inventory.adjust']);
            $routes->post('(:num)/bins/(:num)/lines', 'PhysicalInventoriesController::addLine/$1/$2', ['filter' => 'permission:inventory.count,inventory.adjust']);
            $routes->post('(:num)/bins/(:num)/close', 'PhysicalInventoriesController::closeBin/$1/$2', ['filter' => 'permission:inventory.count,inventory.adjust']);
            $routes->post('(:num)/bins/(:num)/reopen', 'PhysicalInventoriesController::reopenBin/$1/$2', ['filter' => 'permission:inventory.adjust']);
            $routes->put('(:num)/lines/(:num)', 'PhysicalInventoriesController::updateLine/$1/$2', ['filter' => 'permission:inventory.count,inventory.adjust']);
            $routes->delete('(:num)/lines/(:num)', 'PhysicalInventoriesController::removeLine/$1/$2', ['filter' => 'permission:inventory.count,inventory.adjust']);
            $routes->post('(:num)/lines/(:num)/restore', 'PhysicalInventoriesController::restoreLine/$1/$2', ['filter' => 'permission:inventory.count,inventory.adjust']);
            $routes->post('(:num)/complete', 'PhysicalInventoriesController::complete/$1', ['filter' => 'permission:inventory.adjust']);
            $routes->post('(:num)/cancel', 'PhysicalInventoriesController::cancel/$1', ['filter' => 'permission:inventory.adjust']);
        });

        // Bulk transfers (TR-000001): sent by the source branch, received by
        // the destination — which side may do what is checked in the controller.
        $routes->group('stock-transfers', static function (RouteCollection $routes) {
            $routes->get('', 'StockTransfersController::index', ['filter' => 'permission:inventory.transfer']);
            $routes->get('(:num)', 'StockTransfersController::show/$1', ['filter' => 'permission:inventory.transfer']);
            $routes->post('', 'StockTransfersController::create', ['filter' => 'permission:inventory.transfer']);
            $routes->put('(:num)', 'StockTransfersController::update/$1', ['filter' => 'permission:inventory.transfer']);
            $routes->post('(:num)/send', 'StockTransfersController::send/$1', ['filter' => 'permission:inventory.transfer']);
            $routes->post('(:num)/receive', 'StockTransfersController::receive/$1', ['filter' => 'permission:inventory.transfer']);
            $routes->post('(:num)/cancel', 'StockTransfersController::cancel/$1', ['filter' => 'permission:inventory.transfer']);
        });

        $routes->group('stocktakes', static function (RouteCollection $routes) {
            $routes->get('', 'StocktakesController::index', ['filter' => 'permission:inventory.view']);
            $routes->get('summary', 'StocktakesController::summary', ['filter' => 'permission:inventory.view']);
            $routes->get('(:num)', 'StocktakesController::show/$1', ['filter' => 'permission:inventory.view']);
            $routes->get('(:num)/items', 'StocktakesController::items/$1', ['filter' => 'permission:inventory.view']);
            $routes->post('', 'StocktakesController::create', ['filter' => 'permission:inventory.adjust']);
            $routes->put('(:num)/items/(:num)', 'StocktakesController::setCount/$1/$2', ['filter' => 'permission:inventory.adjust']);
            $routes->post('(:num)/scan', 'StocktakesController::scan/$1', ['filter' => 'permission:inventory.adjust']);
            $routes->post('(:num)/complete', 'StocktakesController::complete/$1', ['filter' => 'permission:inventory.adjust']);
            $routes->post('(:num)/cancel', 'StocktakesController::cancel/$1', ['filter' => 'permission:inventory.adjust']);
        });

        $routes->group('customers', static function (RouteCollection $routes) {
            $routes->get('', 'CustomersController::index', ['filter' => 'permission:customers.view']);
            $routes->get('directory', 'CustomersController::directory', ['filter' => 'permission:customers.view']);
            $routes->get('directory/summary', 'CustomersController::directorySummary', ['filter' => 'permission:customers.view']);
            $routes->get('(:num)/purchases', 'CustomersController::purchases/$1', ['filter' => 'permission:customers.view']);
            // Utang: the account (balance, limit, history) and payments toward it.
            $routes->get('(:num)/account', 'CustomersController::account/$1', ['filter' => 'permission:customers.view']);
            $routes->post('(:num)/payments', 'CustomersController::receivePayment/$1', ['filter' => 'permission:credit.collect']);
            $routes->get('(:num)', 'CustomersController::show/$1', ['filter' => 'permission:customers.view']);
            $routes->post('', 'CustomersController::create', ['filter' => 'permission:customers.create']);
            $routes->put('(:num)', 'CustomersController::update/$1', ['filter' => 'permission:customers.update']);
            $routes->post('(:num)/points', 'CustomersController::points/$1', ['filter' => 'permission:loyalty.manage']);
            $routes->get('(:num)/points-history', 'CustomersController::pointsHistory/$1', ['filter' => 'permission:loyalty.view']);
            $routes->delete('(:num)', 'CustomersController::delete/$1', ['filter' => 'permission:customers.update']);
        });

        $routes->group('loyalty', static function (RouteCollection $routes) {
            $routes->get('', 'LoyaltyController::index', ['filter' => 'permission:loyalty.view']);
            // Gated on sales.create (not loyalty.view) — this is the POS
            // register scanning a card mid-checkout, same reasoning as
            // the store baggers endpoint.
            $routes->get('scan', 'LoyaltyController::scan', ['filter' => 'permission:sales.create']);
            $routes->get('(:num)', 'LoyaltyController::show/$1', ['filter' => 'permission:loyalty.view']);
            $routes->post('', 'LoyaltyController::create', ['filter' => 'permission:loyalty.manage']);
            $routes->put('(:num)', 'LoyaltyController::update/$1', ['filter' => 'permission:loyalty.manage']);
            $routes->post('(:num)/activate', 'LoyaltyController::activate/$1', ['filter' => 'permission:loyalty.manage']);
            $routes->post('(:num)/deactivate', 'LoyaltyController::deactivate/$1', ['filter' => 'permission:loyalty.manage']);
            $routes->post('(:num)/block', 'LoyaltyController::block/$1', ['filter' => 'permission:loyalty.manage']);
            $routes->post('(:num)/report-lost', 'LoyaltyController::reportLost/$1', ['filter' => 'permission:loyalty.manage']);
            $routes->post('(:num)/adjust', 'LoyaltyController::adjust/$1', ['filter' => 'permission:loyalty.manage']);
            $routes->delete('(:num)', 'LoyaltyController::delete/$1', ['filter' => 'permission:loyalty.manage']);
        });

        $routes->group('suppliers', static function (RouteCollection $routes) {
            $routes->get('', 'SuppliersController::index', ['filter' => 'permission:suppliers.view']);
            $routes->get('directory', 'SuppliersController::directory', ['filter' => 'permission:suppliers.view']);
            $routes->get('directory/summary', 'SuppliersController::directorySummary', ['filter' => 'permission:suppliers.view']);
            $routes->get('(:num)/orders', 'SuppliersController::orders/$1', ['filter' => 'permission:suppliers.view']);
            $routes->get('(:num)', 'SuppliersController::show/$1', ['filter' => 'permission:suppliers.view']);
            $routes->post('', 'SuppliersController::create', ['filter' => 'permission:suppliers.manage']);
            $routes->put('(:num)', 'SuppliersController::update/$1', ['filter' => 'permission:suppliers.manage']);
            $routes->delete('(:num)', 'SuppliersController::delete/$1', ['filter' => 'permission:suppliers.manage']);
        });

        $routes->group('purchases', static function (RouteCollection $routes) {
            $routes->get('', 'PurchasesController::index', ['filter' => 'permission:purchases.view']);
            $routes->get('summary', 'PurchasesController::summary', ['filter' => 'permission:purchases.view']);
            $routes->get('suppliers', 'PurchasesController::supplierOptions', ['filter' => 'permission:purchases.view']);
            $routes->get('open-lines', 'PurchasesController::openLines', ['filter' => 'permission:purchases.view']);
            $routes->get('reorder-hints', 'PurchasesController::reorderHints', ['filter' => 'permission:purchases.create']);
            $routes->get('(:num)', 'PurchasesController::show/$1', ['filter' => 'permission:purchases.view']);
            $routes->get('(:num)/items', 'PurchasesController::items/$1', ['filter' => 'permission:purchases.view']);
            $routes->post('', 'PurchasesController::create', ['filter' => 'permission:purchases.create']);
            $routes->put('(:num)', 'PurchasesController::update/$1', ['filter' => 'permission:purchases.manage']);
            $routes->post('(:num)/approve', 'PurchasesController::approve/$1', ['filter' => 'permission:purchases.manage']);
            $routes->post('(:num)/receive', 'PurchasesController::receive/$1', ['filter' => 'permission:purchases.manage']);
            $routes->post('(:num)/cancel', 'PurchasesController::cancel/$1', ['filter' => 'permission:purchases.manage']);
            $routes->delete('(:num)', 'PurchasesController::delete/$1', ['filter' => 'permission:purchases.manage']);
        });

        $routes->group('quotations', static function (RouteCollection $routes) {
            // sales.create on the reads and convert: a cashier looks a quote
            // up, loads it into the cart and rings it up at the POS without
            // needing the Back Office screen's own permissions.
            $routes->get('', 'QuotationsController::index', ['filter' => 'permission:quotations.view,sales.create']);
            $routes->get('summary', 'QuotationsController::summary', ['filter' => 'permission:quotations.view']);
            // The POS's Load Quotation: open quotes from every branch (see QuotationsController::posIndex).
            $routes->get('pos', 'QuotationsController::posIndex', ['filter' => 'permission:sales.create']);
            $routes->get('pos/(:num)', 'QuotationsController::posShow/$1', ['filter' => 'permission:sales.create']);
            $routes->get('(:num)', 'QuotationsController::show/$1', ['filter' => 'permission:quotations.view,sales.create']);
            $routes->post('', 'QuotationsController::create', ['filter' => 'permission:quotations.manage']);
            $routes->put('(:num)', 'QuotationsController::update/$1', ['filter' => 'permission:quotations.manage']);
            $routes->post('(:num)/send', 'QuotationsController::send/$1', ['filter' => 'permission:quotations.manage']);
            $routes->post('(:num)/cancel', 'QuotationsController::cancel/$1', ['filter' => 'permission:quotations.manage']);
            $routes->post('(:num)/convert', 'QuotationsController::convert/$1', ['filter' => 'permission:sales.create']);
            $routes->delete('(:num)', 'QuotationsController::delete/$1', ['filter' => 'permission:quotations.manage']);
        });

        $routes->group('registers', static function (RouteCollection $routes) {
            $routes->get('stores/assignable', 'RegistersController::assignableStores', ['filter' => 'permission:registers.view']);
            $routes->get('', 'RegistersController::index', ['filter' => 'permission:registers.view,cash-sessions.view,readings.view,sales.create']);
            $routes->get('(:num)', 'RegistersController::show/$1', ['filter' => 'permission:registers.view,cash-sessions.view,readings.view,sales.create']);
            $routes->post('', 'RegistersController::create', ['filter' => 'permission:registers.manage']);
            $routes->put('(:num)', 'RegistersController::update/$1', ['filter' => 'permission:registers.manage']);
            $routes->delete('(:num)', 'RegistersController::delete/$1', ['filter' => 'permission:registers.manage']);
        });

        $routes->group('cash-sessions', static function (RouteCollection $routes) {
            $routes->get('', 'CashSessionsController::index', ['filter' => 'permission:cash-sessions.view']);
            $routes->get('directory', 'CashSessionsController::directory', ['filter' => 'permission:cash-sessions.view']);
            $routes->get('directory/summary', 'CashSessionsController::directorySummary', ['filter' => 'permission:cash-sessions.view']);
            $routes->get('(:num)', 'CashSessionsController::show/$1', ['filter' => 'permission:cash-sessions.view']);
            $routes->get('(:num)/movements', 'CashSessionsController::movements/$1', ['filter' => 'permission:cash-sessions.view']);
            $routes->get('(:num)/summary', 'CashSessionsController::summary/$1', ['filter' => 'permission:cash-sessions.view']);
            $routes->post('open', 'CashSessionsController::open', ['filter' => 'permission:cash-sessions.manage']);
            $routes->post('(:num)/movements', 'CashSessionsController::addMovement/$1', ['filter' => 'permission:cash-sessions.manage']);
            $routes->post('(:num)/close', 'CashSessionsController::close/$1', ['filter' => 'permission:cash-sessions.manage']);
        });

        // Wiping the configuration back to a new-setup state. Gated on
        // companies.manage — the same permission that edits the settings
        // this clears — and refused outright once the system has issued
        // any document (see SystemResetController).
        $routes->group('system', static function (RouteCollection $routes) {
            $routes->get('reset-eligibility', 'SystemResetController::eligibility', ['filter' => 'permission:companies.manage']);
            $routes->post('reset', 'SystemResetController::reset', ['filter' => 'permission:companies.manage']);
        });

        // The HTTP twin of `php spark dev:reset-transactions` — see
        // DevToolsController and TransactionResetService for what it does
        // and why it's safe to leave routed even in a build that ships to
        // production (it refuses itself there). companies.manage rather
        // than a dedicated permission, same reasoning as the 'system'
        // group just above: this is another company-wide irreversible
        // action, not a resource with its own ongoing management surface.
        $routes->group('dev', static function (RouteCollection $routes) {
            $routes->post('reset-transactions', 'DevToolsController::resetTransactions', ['filter' => 'permission:companies.manage']);
            $routes->post('reset-all', 'DevToolsController::resetAll', ['filter' => 'permission:companies.manage']);
        });

        // Back Office chat (direct messages and groups) — chat.access is
        // what actually keeps a Cashier/Cashier Supervisor out of every
        // one of these; see ChatController's own docblock for what it
        // re-checks beyond that.
        $routes->group('chat', static function (RouteCollection $routes) {
            $routes->get('contacts', 'ChatController::contacts', ['filter' => 'permission:chat.access']);
            $routes->get('conversations', 'ChatController::conversations', ['filter' => 'permission:chat.access']);
            $routes->get('unread-count', 'ChatController::unreadCount', ['filter' => 'permission:chat.access']);
            $routes->get('messages', 'ChatController::messages', ['filter' => 'permission:chat.access']);
            $routes->post('messages', 'ChatController::send', ['filter' => 'permission:chat.access']);
            $routes->delete('messages/(:num)', 'ChatController::delete/$1', ['filter' => 'permission:chat.access']);
            $routes->delete('conversations/(:num)', 'ChatController::deleteConversation/$1', ['filter' => 'permission:chat.access']);
            $routes->post('direct', 'ChatController::openDirect', ['filter' => 'permission:chat.access']);
            $routes->post('groups', 'ChatController::createGroup', ['filter' => 'permission:chat.access']);
            $routes->put('groups/(:num)', 'ChatController::renameGroup/$1', ['filter' => 'permission:chat.access']);
            $routes->post('groups/(:num)/members', 'ChatController::addMember/$1', ['filter' => 'permission:chat.access']);
            $routes->delete('groups/(:num)/members/(:num)', 'ChatController::removeMember/$1/$2', ['filter' => 'permission:chat.access']);
        });

        // X/Z readings. The X is a GET because it changes nothing — a
        // cashier can take as many as they like mid-shift; the Z is a
        // POST because it closes the period, writes the reading
        // permanently and advances the terminal's Z counter.
        $routes->group('readings', static function (RouteCollection $routes) {
            $routes->get('x', 'ReadingsController::x', ['filter' => 'permission:readings.view']);
            // Has a terminal had its Z? Checked by the POS when a drawer is
            // opened (so cashiers need it too), and listed for supervisors.
            $routes->get('status', 'ReadingsController::status', ['filter' => 'permission:readings.view,sales.create,cash-sessions.manage']);
            $routes->get('missing', 'ReadingsController::missing', ['filter' => 'permission:readings.view,dashboard.view,cash-sessions.view']);
            $routes->get('z', 'ReadingsController::index', ['filter' => 'permission:readings.view']);
            $routes->get('z/(:num)', 'ReadingsController::show/$1', ['filter' => 'permission:readings.view']);
            $routes->post('z', 'ReadingsController::z', ['filter' => 'permission:readings.manage']);
        });

        $routes->group('sales', static function (RouteCollection $routes) {
            $routes->get('', 'SalesController::index', ['filter' => 'permission:sales.view']);
            $routes->get('(:num)', 'SalesController::show/$1', ['filter' => 'permission:sales.view']);
            $routes->get('(:num)/items', 'SalesController::items/$1', ['filter' => 'permission:sales.view']);
            $routes->get('(:num)/receipt', 'SalesController::receipt/$1', ['filter' => 'permission:sales.view']);
            // sales.view, not a manage permission: this only records that
            // a receipt the caller can already read went to paper, and
            // refusing it would just mean unmarked reprints.
            $routes->post('(:num)/mark-printed', 'SalesController::markPrinted/$1', ['filter' => 'permission:sales.view']);
            $routes->post('', 'SalesController::create', ['filter' => 'permission:sales.create']);
            // Gated on sales.create, not sales.void: the caller is the
            // *cashier* asking for sign-off, and a cashier deliberately
            // does not hold sales.void — the supervisor's own authority
            // is checked inside the method against the credentials posted
            // to it. Rate-limited like login for the same reason: it
            // accepts a password, so it must not be a cheaper place to
            // guess one than the login form is.
            $routes->post('authorize-item-void', 'SalesController::authorizeItemVoid', ['filter' => ['rateLimit:10,300,void-auth', 'permission:sales.create']]);
            $routes->post('authorize-cart-void', 'SalesController::authorizeCartVoid', ['filter' => ['rateLimit:10,300,void-auth', 'permission:sales.create']]);
            // Gated on sales.create rather than companies.view/manage —
            // every POS user needs to know this one flag before they even
            // show a Void/Cancel control, while the Cashier role (and any
            // POS-only role) deliberately lacks companies.view, which
            // gates the full company record.
            $routes->get('void-policy', 'SalesController::voidPolicy', ['filter' => 'permission:sales.create']);
            // The un-gated counterpart to the two authorize-* routes above:
            // used when the company has approval switched off, so the void
            // still lands in the audit trail without a supervisor present.
            $routes->post('log-void', 'SalesController::logVoid', ['filter' => 'permission:sales.create']);
            $routes->post('(:num)/void', 'SalesController::void/$1', ['filter' => 'permission:sales.void']);

            // Manual Discount's own sign-off trio — same three-route shape
            // as the void group just above (policy + authorize + log),
            // for exactly the same reasons: every POS role needs the
            // policy flag before it can decide what to show, the
            // authorize route accepts a supervisor's password so it gets
            // the same rate limiting as login, and the log route is the
            // un-gated fallback when the company has approval switched off.
            $routes->get('discount-policy', 'SalesController::discountPolicy', ['filter' => 'permission:sales.create']);
            $routes->post('authorize-item-discount', 'SalesController::authorizeItemDiscount', ['filter' => ['rateLimit:10,300,void-auth', 'permission:sales.create']]);
            $routes->post('log-item-discount', 'SalesController::logItemDiscount', ['filter' => 'permission:sales.create']);
        });

        $routes->group('payments', static function (RouteCollection $routes) {
            $routes->get('', 'PaymentsController::index', ['filter' => 'permission:payments.view']);
            $routes->get('(:num)', 'PaymentsController::show/$1', ['filter' => 'permission:payments.view']);
        });

        $routes->group('payment-methods', static function (RouteCollection $routes) {
            $routes->get('', 'PaymentMethodsController::index', ['filter' => 'permission:payment-methods.view,sales.create,returns.view,reports.view,credit.collect,dashboard.view']);
            $routes->get('(:num)', 'PaymentMethodsController::show/$1', ['filter' => 'permission:payment-methods.view,sales.create,returns.view,reports.view,credit.collect,dashboard.view']);
            $routes->post('', 'PaymentMethodsController::create', ['filter' => 'permission:payment-methods.manage']);
            $routes->put('(:num)', 'PaymentMethodsController::update/$1', ['filter' => 'permission:payment-methods.manage']);
            $routes->delete('(:num)', 'PaymentMethodsController::delete/$1', ['filter' => 'permission:payment-methods.manage']);
        });

        $routes->group('invoice-series', static function (RouteCollection $routes) {
            $routes->get('', 'InvoiceSeriesController::index', ['filter' => 'permission:invoice-series.view']);
            $routes->get('(:num)', 'InvoiceSeriesController::show/$1', ['filter' => 'permission:invoice-series.view']);
            $routes->post('', 'InvoiceSeriesController::create', ['filter' => 'permission:invoice-series.manage']);
            $routes->put('(:num)', 'InvoiceSeriesController::update/$1', ['filter' => 'permission:invoice-series.manage']);
            $routes->delete('(:num)', 'InvoiceSeriesController::delete/$1', ['filter' => 'permission:invoice-series.manage']);
            $routes->post('(:num)/activate', 'InvoiceSeriesController::activate/$1', ['filter' => 'permission:invoice-series.manage']);
            $routes->post('(:num)/deactivate', 'InvoiceSeriesController::deactivate/$1', ['filter' => 'permission:invoice-series.manage']);
        });

        $routes->group('returns', static function (RouteCollection $routes) {
            $routes->get('', 'ReturnsController::index', ['filter' => 'permission:returns.view']);
            $routes->get('summary', 'ReturnsController::summary', ['filter' => 'permission:returns.view']);
            $routes->get('open-credits', 'ReturnsController::openCredits', ['filter' => 'permission:returns.create']);
            $routes->post('(:num)/refund-credit', 'ReturnsController::refundCredit/$1', ['filter' => 'permission:returns.create']);
            $routes->get('eligible-items', 'ReturnsController::eligibleItems', ['filter' => 'permission:returns.create']);
            $routes->get('(:num)', 'ReturnsController::show/$1', ['filter' => 'permission:returns.view']);
            $routes->get('(:num)/items', 'ReturnsController::items/$1', ['filter' => 'permission:returns.view']);
            // Returns are made at the POS only, approved there by a
            // supervisor's own credentials — gated on returns.create (the
            // cashier asking) with the approver's returns.approve checked
            // inside, and rate-limited like login because it takes a password.
            $routes->post('pos', 'ReturnsController::posReturn', ['filter' => ['rateLimit:10,300,void-auth', 'permission:returns.create']]);
            $routes->post('(:num)/approve', 'ReturnsController::approve/$1', ['filter' => 'permission:returns.approve']);
            $routes->post('(:num)/reject', 'ReturnsController::reject/$1', ['filter' => 'permission:returns.approve']);
        });

        $routes->group('audit-logs', static function (RouteCollection $routes) {
            $routes->get('', 'AuditLogsController::index', ['filter' => 'permission:audit.view']);
            $routes->get('entity-types', 'AuditLogsController::entityTypes', ['filter' => 'permission:audit.view']);
            $routes->get('(:num)', 'AuditLogsController::show/$1', ['filter' => 'permission:audit.view']);
        });

        $routes->group('reports', static function (RouteCollection $routes) {
            // Step 38 — Dashboard
            $routes->get('dashboard', 'InsightReportsController::dashboard', ['filter' => 'permission:dashboard.view']);

            // Step 35 — Sales reports
            $routes->get('sales-summary', 'ReportsController::salesSummary', ['filter' => 'permission:reports.view']);
            $routes->get('daily-sales', 'ReportsController::dailySales', ['filter' => 'permission:reports.view']);
            $routes->get('monthly-sales', 'ReportsController::monthlySales', ['filter' => 'permission:reports.view']);
            $routes->get('store-sales', 'ReportsController::storeSales', ['filter' => 'permission:reports.view']);
            $routes->get('cashier-sales', 'ReportsController::cashierSales', ['filter' => 'permission:reports.view']);
            $routes->get('bagger-performance', 'ReportsController::baggerPerformance', ['filter' => 'permission:reports.view']);
            $routes->get('product-sales', 'ReportsController::productSales', ['filter' => 'permission:reports.view']);
            $routes->get('top-products', 'ReportsController::topProducts', ['filter' => 'permission:reports.view']);
            $routes->get('category-sales', 'ReportsController::categorySales', ['filter' => 'permission:reports.view']);
            $routes->get('payment-methods', 'ReportsController::paymentMethodSales', ['filter' => 'permission:reports.view']);

            // Step 36 — Inventory reports
            $routes->get('current-stock', 'ReportsController::currentStock', ['filter' => 'permission:reports.view']);
            $routes->get('low-stock', 'ReportsController::lowStock', ['filter' => 'permission:reports.view']);
            $routes->get('inventory-valuation', 'ReportsController::inventoryValuation', ['filter' => 'permission:reports.view']);
            $routes->get('stock-movement', 'ReportsController::stockMovement', ['filter' => 'permission:reports.view']);
            $routes->get('stock-adjustments', 'ReportsController::stockAdjustments', ['filter' => 'permission:reports.view']);
            $routes->get('stock-transfers', 'ReportsController::stockTransfers', ['filter' => 'permission:reports.view']);

            // Step 37 — VAT reports
            $routes->get('vat-summary', 'ReportsController::vatSummary', ['filter' => 'permission:reports.view']);
            // The per-invoice detail behind vat-summary — what an examiner
            // reconciles receipts and Z-readings against.
            $routes->get('sales-book', 'ReportsController::salesBook', ['filter' => 'permission:reports.view']);

            // Discount reports. discount-details with the three government
            // types is the SC/PWD register a store must be able to produce
            // on request — see ReportsController::discountDetails.
            $routes->get('discount-summary', 'ReportsController::discountSummary', ['filter' => 'permission:reports.view']);
            $routes->get('discounts-by-cashier', 'ReportsController::discountsByCashier', ['filter' => 'permission:reports.view']);
            $routes->get('discount-details', 'ReportsController::discountDetails', ['filter' => 'permission:reports.view']);

            // Profit, busy hours, voids, stock pace, utang, returns,
            // purchases, drawer shortages, loyalty and the returns/voids book.
            $routes->get('profit', 'InsightReportsController::profit', ['filter' => 'permission:reports.view']);
            $routes->get('hourly-sales', 'InsightReportsController::hourlySales', ['filter' => 'permission:reports.view']);
            $routes->get('void-summary', 'InsightReportsController::voidSummary', ['filter' => 'permission:reports.view']);
            $routes->get('void-log', 'InsightReportsController::voidLog', ['filter' => 'permission:reports.view']);
            $routes->get('cancelled-sales', 'InsightReportsController::cancelledSales', ['filter' => 'permission:reports.view']);
            $routes->get('exchanges', 'InsightReportsController::exchanges', ['filter' => 'permission:reports.view']);
            $routes->get('quotations', 'InsightReportsController::quotations', ['filter' => 'permission:reports.view']);
            $routes->get('payment-details', 'InsightReportsController::paymentDetails', ['filter' => 'permission:reports.view']);
            $routes->get('cashiers', 'InsightReportsController::cashierOptions', ['filter' => 'permission:reports.view']);
            $routes->get('stock-velocity', 'InsightReportsController::stockVelocity', ['filter' => 'permission:reports.view,purchases.create']);
            $routes->get('receivables', 'InsightReportsController::receivables', ['filter' => 'permission:reports.view']);
            $routes->get('returns-by-product', 'InsightReportsController::returnsByProduct', ['filter' => 'permission:reports.view']);
            $routes->get('purchases-by-supplier', 'InsightReportsController::purchasesBySupplier', ['filter' => 'permission:reports.view']);
            $routes->get('cash-variance', 'InsightReportsController::cashVariance', ['filter' => 'permission:reports.view']);
            $routes->get('loyalty-points', 'InsightReportsController::loyaltyPoints', ['filter' => 'permission:reports.view']);
            $routes->get('returns-voids-book', 'InsightReportsController::returnsVoidsBook', ['filter' => 'permission:reports.view']);
            $routes->get('returns-summary', 'InsightReportsController::returnsSummary', ['filter' => 'permission:reports.view']);
            $routes->get('sales-detail', 'InsightReportsController::salesDetail', ['filter' => 'permission:reports.view']);
            $routes->get('sales-items', 'InsightReportsController::salesItems', ['filter' => 'permission:reports.view']);
            $routes->get('returns-by-cashier', 'InsightReportsController::returnsByCashier', ['filter' => 'permission:reports.view']);
            $routes->get('returns-by-branch', 'InsightReportsController::returnsByBranch', ['filter' => 'permission:reports.view']);
        });
    });
});
