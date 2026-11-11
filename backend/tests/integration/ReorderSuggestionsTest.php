<?php

use App\Libraries\JwtService;
use App\Models\CompanyModel;
use App\Models\InventoryModel;
use App\Models\ProductModel;
use App\Models\RegisterModel;
use App\Models\RoleModel;
use App\Models\StoreModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Reports → Inventory → Reorder suggestions (stock-velocity, mode=reorder):
 * the selling pace, returns, stock already on order, and empty shelves —
 * and the purchase order screens' check for an item already on another
 * open order (purchases/open-lines).
 *
 * @internal
 */
final class ReorderSuggestionsTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $roleId;
    private int $storeId;
    private int $registerId;
    private int $userId;
    private int $supplierId;
    private string $suffix;
    private string $token;
    private int $saleSeq = 0;
    private string $previousZone;

    protected function setUp(): void
    {
        parent::setUp();

        $this->suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "Reorder Co {$this->suffix}"], true);
        // Requests run on the company's clock (CompanyClock); the sale
        // times written here must be on it too, or "N days ago" drifts by
        // the UTC offset.
        $this->previousZone = date_default_timezone_get();
        \App\Libraries\CompanyClock::apply($this->companyId);
        $this->roleId = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Reorder Tester'], true);
        $this->storeId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Main', 'code' => "RO-{$this->suffix}"], true);
        $this->registerId = (int) model(RegisterModel::class)->insert(['store_id' => $this->storeId, 'name' => 'Till 1', 'code' => "RO-{$this->suffix}"], true);
        $this->userId = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $this->roleId, 'name' => 'Reorder Tester',
            'email' => "reorder-{$this->suffix}@example.com", 'username' => "reorder_{$this->suffix}", 'password' => 'Password123!', 'is_active' => 1,
        ], true);
        $db = \Config\Database::connect();
        $db->table('suppliers')->insert(['company_id' => $this->companyId, 'name' => "Supplier {$this->suffix}"]);
        $this->supplierId = (int) $db->insertID();

        $this->token = (new JwtService())->issueAccessToken($this->userId, $this->companyId, $this->roleId, ['reports.view', 'purchases.view']);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $poIds = array_column($db->table('purchase_orders')->select('id')->where('company_id', $this->companyId)->get()->getResultArray(), 'id');
        if ($poIds) {
            $db->table('purchase_order_items')->whereIn('purchase_order_id', $poIds)->delete();
        }
        $db->table('purchase_orders')->where('company_id', $this->companyId)->delete();
        $returnIds = array_column($db->table('returns')->select('id')->where('store_id', $this->storeId)->get()->getResultArray(), 'id');
        if ($returnIds) {
            $db->table('return_items')->whereIn('return_id', $returnIds)->delete();
        }
        $db->table('returns')->where('store_id', $this->storeId)->delete();
        $saleIds = array_column($db->table('sales')->select('id')->where('company_id', $this->companyId)->get()->getResultArray(), 'id');
        if ($saleIds) {
            $db->table('sale_items')->whereIn('sale_id', $saleIds)->delete();
        }
        $db->table('sales')->where('company_id', $this->companyId)->delete();
        $db->table('store_product_prices')->where('store_id', $this->storeId)->delete();
        $db->table('inventory')->where('store_id', $this->storeId)->delete();
        $db->table('products')->where('company_id', $this->companyId)->delete();
        $db->table('suppliers')->where('company_id', $this->companyId)->delete();
        $db->table('registers')->where('store_id', $this->storeId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();
        date_default_timezone_set($this->previousZone);

        parent::tearDown();
    }

    private function product(string $name, float $onHand, float $reorderLevel = 0, float $cost = 10): int
    {
        $id = (int) model(ProductModel::class)->insert([
            'company_id' => $this->companyId, 'sku' => "RO-{$this->suffix}-{$name}", 'name' => $name, 'track_inventory' => 1, 'is_active' => 1,
        ], true);
        model(InventoryModel::class)->insert(['product_id' => $id, 'store_id' => $this->storeId, 'quantity' => $onHand, 'reorder_level' => $reorderLevel]);
        \Config\Database::connect()->table('store_product_prices')->insert(['product_id' => $id, 'store_id' => $this->storeId, 'cost_price' => $cost, 'selling_price' => $cost * 2]);

        return $id;
    }

    /** A completed sale of `qty` units, `daysAgo` days back. Returns the sale_items id. */
    private function sell(int $productId, float $qty, int $daysAgo): int
    {
        $db = \Config\Database::connect();
        $db->table('sales')->insert([
            'company_id' => $this->companyId, 'store_id' => $this->storeId, 'register_id' => $this->registerId, 'user_id' => $this->userId,
            'invoice_number' => "RO-{$this->suffix}-" . (++$this->saleSeq), 'status' => 'completed',
            'sale_date' => date('Y-m-d H:i:s', strtotime("-{$daysAgo} days")), 'total' => $qty * 20,
        ]);
        $saleId = (int) $db->insertID();
        $db->table('sale_items')->insert(['sale_id' => $saleId, 'product_id' => $productId, 'quantity' => $qty, 'unit_price' => 20, 'line_total' => $qty * 20]);

        return (int) $db->insertID();
    }

    private function suggestions(int $days = 14): array
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])->get("/api/v1/reports/stock-velocity?mode=reorder&days={$days}&store_id={$this->storeId}");
        $response->assertStatus(200);

        return array_column(json_decode($response->getJSON(), true)['data'], null, 'product_id');
    }

    public function testPaceIsMeasuredSinceTheFirstSaleWhenThatIsUnderThirtyDays(): void
    {
        // 20 sold over the 10 days since its first sale: 2 a day, not 20 / 30.
        $id = $this->product('Fresh', 4);
        $this->sell($id, 10, 10);
        $this->sell($id, 10, 1);

        $row = $this->suggestions()[$id];
        $this->assertEqualsWithDelta(2.0, $row['per_day'], 0.01);
        $this->assertEqualsWithDelta(2.0, $row['days_cover'], 0.01);
        // 30 days at 2 a day = 60, less the 4 on hand.
        $this->assertSame(56, $row['suggested_qty']);
        $this->assertEqualsWithDelta(560.0, $row['suggested_cost'], 0.01);
    }

    public function testOneRecentSaleIsSpreadOverAtLeastAWeek(): void
    {
        $id = $this->product('Once', 0);
        $this->sell($id, 7, 0);

        $this->assertEqualsWithDelta(1.0, $this->suggestions()[$id]['per_day'], 0.01);
    }

    public function testReturnsComeOffThePace(): void
    {
        $id = $this->product('Returned', 0);
        $saleItemId = $this->sell($id, 30, 29);
        $this->sell($id, 1, 45); // Selling for over a month: the full 30-day window.

        $db = \Config\Database::connect();
        $saleId = (int) $db->table('sale_items')->select('sale_id')->where('id', $saleItemId)->get()->getRow()->sale_id;
        $db->table('returns')->insert([
            'sale_id' => $saleId, 'store_id' => $this->storeId, 'user_id' => $this->userId, 'return_number' => "RT-{$this->suffix}",
            'status' => 'completed', 'return_date' => date('Y-m-d H:i:s', strtotime('-2 days')), 'total_refund' => 200,
        ]);
        $db->table('return_items')->insert([
            'return_id' => (int) $db->insertID(), 'sale_item_id' => $saleItemId, 'product_id' => $id, 'quantity' => 10, 'unit_price' => 20, 'refund_amount' => 200,
        ]);

        // (30 sold − 10 returned) over 30 days.
        $this->assertEqualsWithDelta(0.67, $this->suggestions()[$id]['per_day'], 0.01);
    }

    public function testStockOnAnApprovedOrderIsNotSuggestedAgain(): void
    {
        // The 'approved' status is added by a MySQL-only migration
        // (AddApprovalToPurchaseOrders); the SQLite test table still has
        // the original CHECK list and rejects it.
        if (\Config\Database::connect()->DBDriver !== 'MySQLi') {
            $this->markTestSkipped("SQLite's purchase_orders.status has no 'approved'.");
        }
        $id = $this->product('Ordered', 0);
        $this->sell($id, 30, 29);
        $this->sell($id, 1, 45);
        $this->assertSame(30, $this->suggestions()[$id]['suggested_qty']);

        $db = \Config\Database::connect();
        $po = ['company_id' => $this->companyId, 'store_id' => $this->storeId, 'supplier_id' => $this->supplierId, 'user_id' => $this->userId];
        $db->table('purchase_orders')->insert($po + ['po_number' => "PO-{$this->suffix}-1", 'status' => 'approved']);
        $db->table('purchase_order_items')->insert(['purchase_order_id' => (int) $db->insertID(), 'product_id' => $id, 'quantity' => 18, 'unit_cost' => 10, 'line_total' => 180]);
        // A draft isn't on its way yet, and a received order is already on hand.
        $db->table('purchase_orders')->insert($po + ['po_number' => "PO-{$this->suffix}-2", 'status' => 'draft']);
        $db->table('purchase_order_items')->insert(['purchase_order_id' => (int) $db->insertID(), 'product_id' => $id, 'quantity' => 50, 'unit_cost' => 10, 'line_total' => 500]);

        $row = $this->suggestions()[$id];
        $this->assertEqualsWithDelta(18.0, $row['on_order'], 0.01);
        $this->assertSame(12, $row['suggested_qty']);

        $db->table('purchase_orders')->insert($po + ['po_number' => "PO-{$this->suffix}-3", 'status' => 'approved']);
        $db->table('purchase_order_items')->insert(['purchase_order_id' => (int) $db->insertID(), 'product_id' => $id, 'quantity' => 12, 'unit_cost' => 10, 'line_total' => 120]);
        $this->assertArrayNotHasKey($id, $this->suggestions(), 'Fully covered by what is on order.');
    }

    public function testNegativeStockCountsAsEmptyAndEmptyShelvesComeFirst(): void
    {
        $short = $this->product('Short', -5);
        $this->sell($short, 30, 29);
        $this->sell($short, 1, 45);
        $low = $this->product('Low', 3);
        $this->sell($low, 30, 29);
        $this->sell($low, 1, 45);
        $atLevel = $this->product('AtLevel', 2, 5);

        $rows = $this->suggestions();
        // An empty shelf: 30 days' worth, not 30 + the 5 sold below zero.
        $this->assertSame(30, $rows[$short]['suggested_qty']);
        $this->assertSame([$short, $low, $atLevel], array_map('intval', array_keys($rows)));
        // No sales, at its reorder level of 5: back above it.
        $this->assertSame(4, $rows[$atLevel]['suggested_qty']);
    }

    public function testALevelOfZeroMeansNoMinimum(): void
    {
        // Out of stock with no minimum and no sales: the branch may not
        // even carry it, so nothing to suggest.
        $none = $this->product('NoMinimum', 0, 0);
        $set = $this->product('HasMinimum', 0, 3);

        $rows = $this->suggestions();
        $this->assertArrayNotHasKey($none, $rows);
        $this->assertSame(4, $rows[$set]['suggested_qty']);
    }

    public function testEachBranchIsReorderedToItsOwnMinimum(): void
    {
        $id = $this->product('Rice', 2, 10);
        $northId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'North', 'code' => "RO-{$this->suffix}-N"], true);
        model(InventoryModel::class)->insert(['product_id' => $id, 'store_id' => $northId, 'quantity' => 2, 'reorder_level' => 3]);

        try {
            $this->assertSame(9, $this->suggestions()[$id]['suggested_qty'], 'Main: back above 10');

            $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])->get("/api/v1/reports/stock-velocity?mode=reorder&days=14&store_id={$northId}");
            $north = array_column(json_decode($response->getJSON(), true)['data'], null, 'product_id');
            $this->assertSame(2, $north[$id]['suggested_qty'], 'North: back above 3');
        } finally {
            \Config\Database::connect()->table('inventory')->where('store_id', $northId)->delete();
        }
    }

    private function draftOrder(int $productId, float $qty, ?int $storeId = null): int
    {
        $db = \Config\Database::connect();
        $db->table('purchase_orders')->insert([
            'company_id' => $this->companyId, 'store_id' => $storeId ?? $this->storeId, 'supplier_id' => $this->supplierId, 'user_id' => $this->userId,
            'po_number' => "PO-{$this->suffix}-" . (++$this->saleSeq), 'status' => 'draft',
        ]);
        $poId = (int) $db->insertID();
        $db->table('purchase_order_items')->insert(['purchase_order_id' => $poId, 'product_id' => $productId, 'quantity' => $qty, 'unit_cost' => 10, 'line_total' => $qty * 10]);

        return $poId;
    }

    public function testDraftOrdersAreShownButNotTakenOffTheSuggestion(): void
    {
        $id = $this->product('Drafted', 0);
        $this->sell($id, 30, 29);
        $this->sell($id, 1, 45);
        $this->draftOrder($id, 20);

        $row = $this->suggestions()[$id];
        $this->assertEqualsWithDelta(20.0, $row['in_draft'], 0.01);
        $this->assertEqualsWithDelta(0.0, $row['on_order'], 0.01);
        $this->assertSame(30, $row['suggested_qty'], 'A draft may never be approved.');
    }

    public function testOpenLinesFindsAnItemOnAnotherOpenOrderForTheBranch(): void
    {
        $a = $this->product('A', 0);
        $b = $this->product('B', 0);
        $first = $this->draftOrder($a, 12);
        $editing = $this->draftOrder($b, 5);
        $otherStore = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Other', 'code' => "RO2-{$this->suffix}"], true);
        $this->draftOrder($b, 9, $otherStore);

        $get = fn (string $q) => json_decode($this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->get("/api/v1/purchases/open-lines?{$q}")->getJSON(), true)['data'];

        $rows = $get("store_id={$this->storeId}&product_ids={$a},{$b}");
        $this->assertCount(2, $rows, "Only this branch's orders.");
        $byProduct = array_column($rows, null, 'product_id');
        $this->assertSame($first, $byProduct[$a]['purchase_order_id']);
        $this->assertSame('draft', $byProduct[$a]['status']);
        $this->assertEqualsWithDelta(12.0, $byProduct[$a]['quantity'], 0.01);

        // The order being edited doesn't warn about itself.
        $rows = $get("store_id={$this->storeId}&product_ids={$b}&exclude_id={$editing}");
        $this->assertSame([], $rows);

        // Cancelled orders don't count.
        \Config\Database::connect()->table('purchase_orders')->where('id', $first)->update(['status' => 'cancelled']);
        $this->assertSame([], $get("store_id={$this->storeId}&product_ids={$a}"));

        $noPerm = (new JwtService())->issueAccessToken($this->userId, $this->companyId, $this->roleId, ['reports.view']);
        $this->withHeaders(['Authorization' => 'Bearer ' . $noPerm])->get("/api/v1/purchases/open-lines?store_id={$this->storeId}&product_ids={$a}")->assertStatus(403);
    }
}
