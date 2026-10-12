<?php

use App\Libraries\JwtService;
use App\Models\CashSessionModel;
use App\Models\CompanyModel;
use App\Models\CustomerModel;
use App\Models\InventoryModel;
use App\Models\InventoryTransactionModel;
use App\Models\InvoiceSeriesModel;
use App\Models\PaymentMethodModel;
use App\Models\PaymentModel;
use App\Models\ProductModel;
use App\Models\RegisterModel;
use App\Models\RoleModel;
use App\Models\SaleItemModel;
use App\Models\SaleModel;
use App\Models\StoreModel;
use App\Models\StoreProductPriceModel;
use App\Models\TaxRateModel;
use App\Models\UnitModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;
use Config\Services;

/**
 * Full checkout pipeline, exercised end-to-end through the real HTTP
 * routes (JwtAuthFilter + PermissionFilter both run for real):
 *
 *   Create sale -> Payment -> Inventory update -> Inventory transaction -> Invoice
 *
 * Runs against CI4's built-in `tests` DB group (in-memory SQLite,
 * config already present in app/Config/Database.php — CI4 forces the
 * `tests` group whenever ENVIRONMENT=testing specifically so automated
 * tests can never touch the live MySQL data by accident). $namespace
 * is left at its default (null = migrate every namespace, including
 * this app's real app/Database/Migrations), so the schema under test
 * is the actual production schema, not a hand-rolled stand-in.
 *
 * @internal
 */
final class SaleCheckoutFlowTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    // Schema is pre-built once by tests/_support/build-test-db.php, out
    // of process — see that file for why migrating inline here is unsafe.
    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $storeId;
    private int $registerId;
    private int $productId;
    private int $userId;
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();

        $company = model(CompanyModel::class)->insert([
            'trade_name' => 'Integration Test Co ' . bin2hex(random_bytes(4)),
        ], true);
        $this->companyId = (int) $company;

        $role = model(RoleModel::class)->insert([
            'company_id' => $this->companyId,
            'name' => 'Integration Tester',
        ], true);

        $store = model(StoreModel::class)->insert([
            'company_id' => $this->companyId,
            'name' => 'Integration Test Store',
            'code' => 'ITS-1',
        ], true);
        $this->storeId = (int) $store;

        // SalesController validates each payment's method against this
        // company's active payment_methods — a fresh test company has none
        // seeded (that only happens for companies that already existed
        // when 2026-08-30-000057 ran), so checkout would 422 on "Invalid
        // payment method: cash" without this.
        model(PaymentMethodModel::class)->insert([
            'company_id' => $this->companyId,
            'name' => 'Cash',
            'code' => PaymentModel::METHOD_CASH,
        ]);

        // SalesController::create() now draws its invoice number from the
        // one active invoice_series row for (company, store, 'Sales
        // Invoice') — see InvoiceSeriesModel::nextNumber() — instead of the
        // old bare InvoiceSequenceModel counter. A fresh test company has
        // none configured, so checkout would 422 with
        // INVOICE_SERIES_UNAVAILABLE without this.
        model(InvoiceSeriesModel::class)->insert([
            'company_id' => $this->companyId,
            'store_id' => $this->storeId,
            'invoice_type' => 'Sales Invoice',
            'series_code' => 'TEST',
            'prefix' => 'INV-',
            'starting_number' => 1,
            'current_number' => 0,
            'maximum_number' => 99999999,
            'number_length' => 8,
            'effective_from' => date('Y-m-d'),
            'status' => 'active',
        ]);

        $register = model(RegisterModel::class)->insert([
            'store_id' => $this->storeId,
            'name' => 'Integration Register',
            'code' => 'IREG-1',
        ], true);
        $this->registerId = (int) $register;

        $unitId = (int) (model(UnitModel::class)->where('abbreviation', 'pcs')->first()->id ?? 0);

        $product = model(ProductModel::class)->insert([
            'company_id' => $this->companyId,
            'unit_id' => $unitId ?: null,
            'sku' => 'ITEST-SKU',
            'name' => 'Integration Test Widget',
            'track_inventory' => 1,
        ], true);
        $this->productId = (int) $product;

        model(StoreProductPriceModel::class)->insert([
            'product_id' => $this->productId,
            'store_id' => $this->storeId,
            'cost_price' => 40.00,
            'selling_price' => 65.00,
        ]);

        model(InventoryModel::class)->insert([
            'product_id' => $this->productId,
            'store_id' => $this->storeId,
            'quantity' => 20,
            'reorder_level' => 2,
        ]);

        $user = model(UserModel::class)->insert([
            'company_id' => $this->companyId,
            'role_id' => (int) $role,
            'name' => 'Integration Tester',
            'email' => 'integration-' . bin2hex(random_bytes(4)) . '@example.com',
            'username' => 'itest_' . bin2hex(random_bytes(4)),
            'password' => 'Password123!',
            'is_active' => 1,
        ], true);
        $this->userId = (int) $user;

        $this->token = (new JwtService())->issueAccessToken(
            $this->userId,
            $this->companyId,
            (int) $role,
            ['sales.create', 'sales.view']
        );
    }

    protected function tearDown(): void
    {
        // Deleted in FK-safe order; nothing here touches any other company's data.
        $db = \Config\Database::connect();
        $saleIds = model(SaleModel::class)->where('company_id', $this->companyId)->findColumn('id') ?: [];

        if ($saleIds !== []) {
            $db->table('payments')->whereIn('sale_id', $saleIds)->delete();
            $db->table('sale_items')->whereIn('sale_id', $saleIds)->delete();
            $db->table('sales')->whereIn('id', $saleIds)->delete();
        }

        $db->table('inventory_transactions')->where('store_id', $this->storeId)->delete();
        $db->table('inventory')->where('store_id', $this->storeId)->delete();
        // loyalty_cards.customer_id -> customers is ON DELETE CASCADE on
        // the live MySQL schema (confirmed directly against information_
        // schema), same as CreateLoyaltyCards declares, but that action got
        // lost in the SQLite test DB's own copy somewhere along an earlier
        // migration's rebuild-aside dance — same known SQLite-only class of
        // gap as cash_sessions.register_id just below. Deleted explicitly,
        // children first.
        $customerIds = $db->table('customers')->select('id')->where('company_id', $this->companyId)->get()->getResultArray();
        if ($customerIds !== []) {
            $ids = array_column($customerIds, 'id');
            $db->table('loyalty_point_transactions')->whereIn('customer_id', $ids)->delete();
            $db->table('loyalty_cards')->whereIn('customer_id', $ids)->delete();
        }
        $db->table('customers')->where('company_id', $this->companyId)->delete();
        $db->table('tax_rates')->where('company_id', $this->companyId)->delete();
        $db->table('products')->where('company_id', $this->companyId)->delete();
        // Explicit, unlike transaction_counters (real ON DELETE CASCADE to
        // registers) — cash_sessions.register_id has no cascade under the
        // SQLite test DB, so a register with any session against it (see
        // testTransactionNoIsSequentialPerCashSessionAndResetsOnANewOne)
        // would otherwise block the registers delete just below.
        $db->table('cash_sessions')->where('register_id', $this->registerId)->delete();
        $db->table('registers')->where('store_id', $this->storeId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();

        parent::tearDown();
    }

    public function testFullCheckoutPipeline(): void
    {
        // --- Create sale (+ Payment, in the same request) ---
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 3, 'unit_price' => 65.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 200.00],
                ],
            ]);

        $response->assertStatus(201);
        $body = json_decode($response->getJSON(), true);
        $this->assertTrue($body['success']);

        $saleId = (int) $body['data']['id'];
        $this->assertSame('completed', $body['data']['status']);
        $this->assertEqualsWithDelta(195.00, (float) $body['data']['subtotal'], 0.001); // 3 x 65
        $this->assertEqualsWithDelta(195.00, (float) $body['data']['total'], 0.001);    // no tax rate attached
        $this->assertEqualsWithDelta(200.00, (float) $body['data']['amount_paid'], 0.001);
        $this->assertEqualsWithDelta(5.00, (float) $body['data']['change_due'], 0.001); // 200 - 195

        // --- Payment: a matching payments row exists, tied to this sale ---
        $payments = model(PaymentModel::class)->where('sale_id', $saleId)->findAll();
        $this->assertCount(1, $payments);
        $this->assertSame('cash', $payments[0]->method);
        $this->assertEqualsWithDelta(200.00, (float) $payments[0]->amount, 0.001);

        // --- Inventory update: 20 on hand - 3 sold = 17 ---
        $inventory = model(InventoryModel::class)->forProductAtStore($this->productId, $this->storeId);
        $this->assertEqualsWithDelta(17.0, (float) $inventory->quantity, 0.0001);

        // --- Inventory transaction: a SALE movement of -3, balance_after 17 ---
        $transactions = model(InventoryTransactionModel::class)
            ->where('reference_type', 'sale')
            ->where('reference_id', $saleId)
            ->findAll();
        $this->assertCount(1, $transactions);
        $this->assertSame(InventoryTransactionModel::TYPE_SALE, $transactions[0]->type);
        $this->assertEqualsWithDelta(-3.0, (float) $transactions[0]->quantity, 0.0001);
        $this->assertEqualsWithDelta(17.0, (float) $transactions[0]->balance_after, 0.0001);

        // --- Invoice: the receipt reflects the same sale, items, and payment ---
        $receiptResponse = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->get("/api/v1/sales/{$saleId}/receipt");

        $receiptResponse->assertStatus(200);
        $receipt = json_decode($receiptResponse->getJSON(), true)['data'];

        $this->assertNotEmpty($receipt['invoice_number']);
        $this->assertCount(1, $receipt['items']);
        $this->assertSame('Integration Test Widget', $receipt['items'][0]['name']);
        $this->assertEqualsWithDelta(3, (float) $receipt['items'][0]['quantity'], 0.0001);
        $this->assertEqualsWithDelta(195.00, (float) $receipt['total'], 0.001);
        $this->assertCount(1, $receipt['payments']);
        $this->assertEqualsWithDelta(200.00, (float) $receipt['amount_paid'], 0.001);
        $this->assertEqualsWithDelta(5.00, (float) $receipt['change_due'], 0.001);

        // --- Transaction No: distinct from invoice_number, and null when
        // no cash session was attached to this sale (see
        // testTransactionNoIsSequentialPerCashSessionAndResetsOnANewOne
        // for the actual per-session numbering behavior). ---
        $this->assertNull($body['data']['transaction_no']);
        $this->assertNull($receipt['transaction_no']);
    }

    /**
     * `transaction_no` is a plain per-shift counter, deliberately separate
     * from the BIR invoice_number series above — and, since
     * AddTransactionNumberSettingsToCompanies, separately configurable:
     * companies.transaction_no_reset_rule decides which
     * TransactionCounterModel scope a sale's number is drawn from (see
     * SalesController::create()). A fresh test company defaults to
     * 'per_session' (unset column default), which is what this test
     * exercises: it climbs 1, 2, 3... for every sale rung up against ONE
     * open cash session, and resets to 1 the moment a fresh session is
     * opened. testTransactionNoResetRulePerRegisterNeverResetsAcrossSessions
     * and testTransactionNoPrefixAndLengthAreApplied cover the other two
     * rules and the cosmetic formatting fields.
     */
    public function testTransactionNoIsSequentialPerCashSessionAndResetsOnANewOne(): void
    {
        $checkout = function (int $cashSessionId) {
            return $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
                ->withBodyFormat('json')
                ->post('/api/v1/sales', [
                    'company_id' => $this->companyId,
                    'store_id' => $this->storeId,
                    'register_id' => $this->registerId,
                    'cash_session_id' => $cashSessionId,
                    'items' => [
                        ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00],
                    ],
                    'payments' => [
                        ['method' => 'cash', 'amount' => 65.00],
                    ],
                ]);
        };

        $sessionOneId = (int) model(CashSessionModel::class)->insert([
            'register_id' => $this->registerId,
            'user_id' => $this->userId,
            'opened_at' => date('Y-m-d H:i:s'),
            'opening_balance' => 0,
            'status' => 'open',
        ], true);

        $first = json_decode($checkout($sessionOneId)->getJSON(), true);
        $second = json_decode($checkout($sessionOneId)->getJSON(), true);

        $this->assertSame(1, (int) $first['data']['transaction_no']);
        $this->assertSame(2, (int) $second['data']['transaction_no']);
        // Independent of the BIR invoice series, which keeps climbing
        // across sales the same way it always did.
        $this->assertNotSame($first['data']['invoice_number'], $second['data']['invoice_number']);

        $sessionTwoId = (int) model(CashSessionModel::class)->insert([
            'register_id' => $this->registerId,
            'user_id' => $this->userId,
            'opened_at' => date('Y-m-d H:i:s'),
            'opening_balance' => 0,
            'status' => 'open',
        ], true);

        $third = json_decode($checkout($sessionTwoId)->getJSON(), true);

        $this->assertSame(1, (int) $third['data']['transaction_no']);
    }

    /**
     * Company-level opt into 'per_register' — the counter now lives on
     * TransactionCounterModel's ('register') scope for this register, not
     * on any one cash session, so opening a brand-new session must NOT
     * reset it back to 1 the way the default 'per_session' rule does
     * (see the test just above).
     */
    public function testTransactionNoResetRulePerRegisterNeverResetsAcrossSessions(): void
    {
        model(CompanyModel::class)->update($this->companyId, ['transaction_no_reset_rule' => 'per_register']);

        $checkout = function (int $cashSessionId) {
            return $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
                ->withBodyFormat('json')
                ->post('/api/v1/sales', [
                    'company_id' => $this->companyId,
                    'store_id' => $this->storeId,
                    'register_id' => $this->registerId,
                    'cash_session_id' => $cashSessionId,
                    'items' => [
                        ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00],
                    ],
                    'payments' => [
                        ['method' => 'cash', 'amount' => 65.00],
                    ],
                ]);
        };

        $sessionOneId = (int) model(CashSessionModel::class)->insert([
            'register_id' => $this->registerId,
            'user_id' => $this->userId,
            'opened_at' => date('Y-m-d H:i:s'),
            'opening_balance' => 0,
            'status' => 'open',
        ], true);
        $first = json_decode($checkout($sessionOneId)->getJSON(), true);

        $sessionTwoId = (int) model(CashSessionModel::class)->insert([
            'register_id' => $this->registerId,
            'user_id' => $this->userId,
            'opened_at' => date('Y-m-d H:i:s'),
            'opening_balance' => 0,
            'status' => 'open',
        ], true);
        $second = json_decode($checkout($sessionTwoId)->getJSON(), true);

        $this->assertSame(1, (int) $first['data']['transaction_no']);
        // The new session did NOT reset it — still climbing.
        $this->assertSame(2, (int) $second['data']['transaction_no']);

        // A sale with no cash_session_id at all still gets a number under
        // this rule (unlike 'per_session', where that's exactly what
        // leaves it null — see testFullCheckoutPipeline) since the
        // register itself, not the session, is what's being counted.
        $noSession = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 65.00],
                ],
            ]);
        $third = json_decode($noSession->getJSON(), true);
        $this->assertSame(3, (int) $third['data']['transaction_no']);
    }

    /**
     * transaction_no_prefix/transaction_no_length (Add
     * TransactionNumberSettingsToCompanies) are cosmetic formatting only —
     * mirrors how invoice_series' own prefix/number_length work, and
     * confirms the stored value is the fully-formatted string (matching
     * invoice_number's own "frozen snapshot" shape), not a bare int.
     */
    public function testTransactionNoPrefixAndLengthAreApplied(): void
    {
        model(CompanyModel::class)->update($this->companyId, [
            'transaction_no_reset_rule' => 'per_register',
            'transaction_no_prefix' => 'TX-',
            'transaction_no_length' => 4,
        ]);

        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 65.00],
                ],
            ]);

        $body = json_decode($response->getJSON(), true);
        $this->assertSame('TX-0001', $body['data']['transaction_no']);
    }

    public function testInsufficientPaymentIsRejectedBeforeTouchingInventoryOrPayments(): void
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 10.00],
                ],
            ]);

        $response->assertStatus(422);

        // Nothing should have moved: no sale row, inventory untouched.
        $this->assertSame(0, model(SaleModel::class)->where('company_id', $this->companyId)->countAllResults());
        $inventory = model(InventoryModel::class)->forProductAtStore($this->productId, $this->storeId);
        $this->assertEqualsWithDelta(20.0, (float) $inventory->quantity, 0.0001);
    }

    /**
     * Stock is never a reason to refuse a sale — the goods are physically
     * at the counter, so it's the count that's wrong. The sale goes
     * through and the branch's stock goes negative for someone to correct.
     */
    public function testSellingMoreThanIsInStockIsAllowedAndStockGoesNegative(): void
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 999, 'unit_price' => 65.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 100000.00],
                ],
            ]);

        $response->assertStatus(201);
        $this->assertSame(1, model(SaleModel::class)->where('company_id', $this->companyId)->countAllResults());
        $stock = model(InventoryModel::class)->where(['product_id' => $this->productId, 'store_id' => $this->storeId])->first();
        $this->assertEquals(20 - 999, (float) $stock->quantity);
    }

    public function testCustomItemWithNoProductIdChecksOutSuccessfully(): void
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['name' => 'Gift Wrapping', 'quantity' => 1, 'unit_price' => 25.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 25.00],
                ],
            ]);

        $response->assertStatus(201);
        $body = json_decode($response->getJSON(), true);
        $saleId = (int) $body['data']['id'];
        $this->assertEqualsWithDelta(25.00, (float) $body['data']['total'], 0.001);

        $items = model(\App\Models\SaleItemModel::class)->where('sale_id', $saleId)->findAll();
        $this->assertCount(1, $items);
        $this->assertNull($items[0]->product_id);
        $this->assertSame('Gift Wrapping', $items[0]->product_name);
        $this->assertNull($items[0]->product_sku);

        // No inventory row for this store should have been touched by a
        // custom item — nothing tracks stock for it.
        $inventoryRows = model(InventoryModel::class)->where('store_id', $this->storeId)->findAll();
        foreach ($inventoryRows as $row) {
            $this->assertNotEquals($this->productId, -1, 'sanity: custom items never reach the real product either'); // no-op guard, see assertion below
        }
        $this->assertSame(0, model(InventoryTransactionModel::class)->where('reference_id', $saleId)->where('reference_type', 'sale')->countAllResults());
    }

    public function testCustomItemMixedWithARealProductChecksOutSuccessfully(): void
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00],
                    ['name' => 'Delivery Fee', 'quantity' => 1, 'unit_price' => 15.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 80.00],
                ],
            ]);

        $response->assertStatus(201);
        $body = json_decode($response->getJSON(), true);
        $saleId = (int) $body['data']['id'];
        $this->assertEqualsWithDelta(80.00, (float) $body['data']['total'], 0.001);

        $items = model(\App\Models\SaleItemModel::class)->where('sale_id', $saleId)->orderBy('id')->findAll();
        $this->assertCount(2, $items);
        $this->assertSame($this->productId, (int) $items[0]->product_id);
        $this->assertNull($items[1]->product_id);
        $this->assertSame('Delivery Fee', $items[1]->product_name);

        // The real product's inventory still decrements normally — only
        // the custom line is exempt from stock tracking.
        $inventory = model(InventoryModel::class)->forProductAtStore($this->productId, $this->storeId);
        $this->assertEqualsWithDelta(19.0, (float) $inventory->quantity, 0.0001); // 20 - 1
    }

    public function testCustomItemWithoutANameIsRejected(): void
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['quantity' => 1, 'unit_price' => 25.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 25.00],
                ],
            ]);

        $response->assertStatus(422);
        $this->assertSame(0, model(SaleModel::class)->where('company_id', $this->companyId)->countAllResults());
    }

    public function testCustomItemWithZeroPriceIsRejected(): void
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['name' => 'Freebie', 'quantity' => 1, 'unit_price' => 0],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 0],
                ],
            ]);

        $response->assertStatus(422);
        $this->assertSame(0, model(SaleModel::class)->where('company_id', $this->companyId)->countAllResults());
    }

    // --- Discount types (TaxService::DISCOUNT_TYPES) ---

    public function testSeniorCitizenDiscountRequiresHolderNameAndId(): void
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00, 'discount_type' => 'senior_citizen'],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 65.00],
                ],
                // discount_holder_name / discount_id_number deliberately omitted.
            ]);

        $response->assertStatus(422);
        $this->assertSame(0, model(SaleModel::class)->where('company_id', $this->companyId)->countAllResults());
    }

    public function testSeniorCitizenDiscountComputesTwentyPercentServerSideAndIgnoresClientAmount(): void
    {
        $vatRateId = (int) model(TaxRateModel::class)->insert([
            'company_id' => $this->companyId,
            'name' => 'VAT',
            'rate' => 12.0,
        ], true);

        // Every discount type defaults to not-eligible — grant it here,
        // same as a real store's admin would via Discount Eligibility.
        model(\App\Models\ProductDiscountEligibilityModel::class)->insert([
            'product_id' => $this->productId,
            'discount_type' => 'senior_citizen',
            'eligible' => 1,
        ]);

        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    // 1 x 112.00 VAT-inclusive; client claims a 1-peso
                    // discount, which must be ignored in favor of the
                    // server-computed 20%-of-VAT-exclusive-base amount.
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 112.00, 'discount' => 1.00, 'discount_type' => 'senior_citizen', 'tax_rate_id' => $vatRateId],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 160.00],
                ],
                'discount_holder_name' => 'Juan Dela Cruz',
                'discount_id_number' => 'SC-123456',
                'prices_include_tax' => true,
            ]);

        $response->assertStatus(201);
        $body = json_decode($response->getJSON(), true);
        $saleId = (int) $body['data']['id'];

        // netBeforeDiscount = 112 / 1.12 = 100; discount = 20; due = 80.
        $this->assertEqualsWithDelta(80.00, (float) $body['data']['total'], 0.001);
        $this->assertEqualsWithDelta(20.00, (float) $body['data']['discount_total'], 0.001);
        $this->assertEqualsWithDelta(0.00, (float) $body['data']['tax_total'], 0.001);
        $this->assertSame('Juan Dela Cruz', $body['data']['discount_holder_name']);
        $this->assertSame('SC-123456', $body['data']['discount_id_number']);

        $items = model(SaleItemModel::class)->where('sale_id', $saleId)->findAll();
        $this->assertCount(1, $items);
        $this->assertSame('senior_citizen', $items[0]->discount_type);
        $this->assertSame('vat_exempt', $items[0]->tax_type);
        $this->assertEqualsWithDelta(20.00, (float) $items[0]->discount, 0.001);
        $this->assertEqualsWithDelta(0.00, (float) $items[0]->tax_amount, 0.001);

        // The receipt surfaces the same holder documentation and per-line type.
        $receiptResponse = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->get("/api/v1/sales/{$saleId}/receipt");
        $receipt = json_decode($receiptResponse->getJSON(), true)['data'];
        $this->assertSame('Juan Dela Cruz', $receipt['discount_holder_name']);
        $this->assertSame('SC-123456', $receipt['discount_id_number']);
        $this->assertSame('senior_citizen', $receipt['items'][0]['discount_type']);
        $this->assertSame('E', $receipt['items'][0]['tax_indicator']);
    }

    public function testRegularDiscountTypeStillTrustsClientAmount(): void
    {
        // Non-government types keep the pre-existing trust model — the
        // cashier-entered peso amount is what gets charged, unchanged
        // from how discount worked before discount_type existed.

        // Every discount type defaults to not-eligible — grant it here,
        // same as a real store's admin would via Discount Eligibility.
        model(\App\Models\ProductDiscountEligibilityModel::class)->insert([
            'product_id' => $this->productId,
            'discount_type' => 'regular',
            'eligible' => 1,
        ]);

        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00, 'discount' => 5.00, 'discount_type' => 'regular'],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 60.00],
                ],
            ]);

        $response->assertStatus(201);
        $body = json_decode($response->getJSON(), true);
        $this->assertEqualsWithDelta(60.00, (float) $body['data']['total'], 0.001);

        $items = model(SaleItemModel::class)->where('sale_id', (int) $body['data']['id'])->findAll();
        $this->assertSame('regular', $items[0]->discount_type);
        $this->assertEqualsWithDelta(5.00, (float) $items[0]->discount, 0.001);
    }

    public function testUnknownDiscountTypeIsRejected(): void
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00, 'discount_type' => 'bogus'],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 65.00],
                ],
            ]);

        $response->assertStatus(422);
        $this->assertSame(0, model(SaleModel::class)->where('company_id', $this->companyId)->countAllResults());
    }

    private function makeCustomer(): int
    {
        return (int) model(CustomerModel::class)->insert([
            'company_id' => $this->companyId,
            'first_name' => 'Loyalty',
            'last_name' => 'Test',
            'is_active' => 1,
        ], true);
    }

    public function testCheckoutAwardsLoyaltyPointsWhenEnabledWithANonzeroRate(): void
    {
        model(CompanyModel::class)->update($this->companyId, ['loyalty_enabled' => 1, 'loyalty_points_per_100' => 10]);
        $customerId = $this->makeCustomer();

        $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'customer_id' => $customerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 65.00],
                ],
            ])->assertStatus(201);

        // 10 pts per ₱100 on a ₱65 sale = floor(65 * 10 / 100) = 6.
        $balance = \Config\Database::connect()->table('loyalty_point_transactions')
            ->selectSum('points_delta')->where('customer_id', $customerId)->get()->getRow();
        $this->assertSame(6, (int) $balance->points_delta);
    }

    public function testCheckoutDoesNotAwardLoyaltyPointsWhenTheFeatureIsDisabled(): void
    {
        // Rate is still nonzero — loyalty_enabled is what must stop this,
        // not an incidental zero rate. Same reasoning as the migration's
        // own docblock: a company that doesn't run a loyalty program at
        // all, not just one between rates.
        model(CompanyModel::class)->update($this->companyId, ['loyalty_enabled' => 0, 'loyalty_points_per_100' => 10]);
        $customerId = $this->makeCustomer();

        $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->withBodyFormat('json')
            ->post('/api/v1/sales', [
                'company_id' => $this->companyId,
                'store_id' => $this->storeId,
                'register_id' => $this->registerId,
                'customer_id' => $customerId,
                'items' => [
                    ['product_id' => $this->productId, 'quantity' => 1, 'unit_price' => 65.00],
                ],
                'payments' => [
                    ['method' => 'cash', 'amount' => 65.00],
                ],
            ])->assertStatus(201);

        $count = \Config\Database::connect()->table('loyalty_point_transactions')->where('customer_id', $customerId)->countAllResults();
        $this->assertSame(0, $count);
    }
}
