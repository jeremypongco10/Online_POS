<?php

use App\Libraries\JwtService;
use App\Models\CategoryModel;
use App\Models\CompanyModel;
use App\Models\InventoryModel;
use App\Models\ProductModel;
use App\Models\RoleModel;
use App\Models\StoreModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Stocktakes — start, count (typed and scanned), then complete, which
 * posts the differences as stock adjustments.
 *
 * @internal
 */
final class StocktakeFlowTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $roleId;
    private int $storeId;
    private int $userId;
    private int $categoryId;
    /** @var array<string,int> */
    private array $products = [];
    private string $adjustToken;
    private string $viewToken;

    protected function setUp(): void
    {
        parent::setUp();

        $suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "Stocktake Co {$suffix}"], true);
        $this->roleId = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Stocktake Tester'], true);
        $this->storeId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Main', 'code' => "STK-{$suffix}"], true);
        $this->categoryId = (int) model(CategoryModel::class)->insert(['company_id' => $this->companyId, 'name' => "Drinks {$suffix}"], true);

        // name => [barcode, track_inventory, category, on hand]
        $catalog = [
            'Cola' => ["BC-{$suffix}-1", 1, $this->categoryId, 10],
            'Chips' => ["BC-{$suffix}-2", 1, null, 5],
            'Candy' => ["BC-{$suffix}-3", 1, null, 8],
            'Service Fee' => ["BC-{$suffix}-4", 0, null, null],
        ];
        foreach ($catalog as $name => [$barcode, $tracked, $category, $onHand]) {
            $id = (int) model(ProductModel::class)->insert([
                'company_id' => $this->companyId, 'sku' => "SKU-{$suffix}-{$name}", 'barcode' => $barcode, 'name' => $name,
                'track_inventory' => $tracked, 'category_id' => $category, 'is_active' => 1,
            ], true);
            if ($onHand !== null) {
                model(InventoryModel::class)->insert(['product_id' => $id, 'store_id' => $this->storeId, 'quantity' => $onHand, 'reorder_level' => 0]);
            }
            $this->products[$name] = $id;
        }

        $this->userId = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $this->roleId, 'name' => 'Stocktake Tester',
            'email' => "stocktake-{$suffix}@example.com", 'username' => "stocktake_{$suffix}", 'password' => 'Password123!', 'is_active' => 1,
        ], true);

        $jwt = new JwtService();
        $this->adjustToken = $jwt->issueAccessToken($this->userId, $this->companyId, $this->roleId, ['inventory.view', 'inventory.adjust']);
        $this->viewToken = $jwt->issueAccessToken($this->userId, $this->companyId, $this->roleId, ['inventory.view']);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $db->table('stocktakes')->where('company_id', $this->companyId)->delete();
        $db->table('inventory_transactions')->where('store_id', $this->storeId)->delete();
        $db->table('inventory')->where('store_id', $this->storeId)->delete();
        $db->table('audit_logs')->where('company_id', $this->companyId)->delete();
        $db->table('products')->where('company_id', $this->companyId)->delete();
        $db->table('categories')->where('company_id', $this->companyId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();

        parent::tearDown();
    }

    private function as(?string $token = null)
    {
        return $this->withHeaders(['Authorization' => 'Bearer ' . ($token ?? $this->adjustToken)])->withBodyFormat('json');
    }

    private function data($response): array
    {
        return json_decode($response->getJSON(), true)['data'];
    }

    private function onHand(string $name): float
    {
        return (float) model(InventoryModel::class)->forProductAtStore($this->products[$name], $this->storeId)->quantity;
    }

    private function start(array $body = []): array
    {
        $response = $this->as()->post('/api/v1/stocktakes', ['store_id' => $this->storeId, ...$body]);
        $response->assertStatus(201);

        return $this->data($response);
    }

    public function testStartListsTrackedProductsAndOnlyOneRunsPerBranch(): void
    {
        $stocktake = $this->start();
        $this->assertSame('ST-000001', $stocktake['reference']);
        $this->assertSame(3, $stocktake['total_items'], 'Untracked products are not counted.');

        $this->as()->post('/api/v1/stocktakes', ['store_id' => $this->storeId])->assertStatus(422);
        $this->as($this->viewToken)->post("/api/v1/stocktakes/{$stocktake['id']}/scan", ['code' => 'x'])->assertStatus(403);

        $this->as()->post("/api/v1/stocktakes/{$stocktake['id']}/cancel")->assertStatus(200);
        $byCategory = $this->start(['category_id' => $this->categoryId]);
        $this->assertSame(1, $byCategory['total_items']);
        $this->assertSame('ST-000002', $byCategory['reference']);
    }

    public function testCountingThenCompletingKeepsSalesMadeAfterTheCount(): void
    {
        $id = $this->start()['id'];

        // Two scans of the Cola barcode, Chips typed in, Candy left uncounted.
        $colaBarcode = model(ProductModel::class)->find($this->products['Cola'])->barcode;
        $this->as()->post("/api/v1/stocktakes/{$id}/scan", ['code' => $colaBarcode])->assertStatus(200);
        $scan = $this->as()->post("/api/v1/stocktakes/{$id}/scan", ['code' => $colaBarcode]);
        $this->assertEqualsWithDelta(2.0, (float) $this->data($scan)['counted_quantity'], 0.0001);
        $this->assertEqualsWithDelta(-8.0, $this->data($scan)['variance'], 0.0001);

        $this->as()->put("/api/v1/stocktakes/{$id}/items/{$this->products['Chips']}", ['counted_quantity' => 7])->assertStatus(200);
        $this->as()->post("/api/v1/stocktakes/{$id}/scan", ['code' => 'NOPE'])->assertStatus(404);

        $variance = $this->data($this->as()->get("/api/v1/stocktakes/{$id}/items?filter=variance"));
        $this->assertCount(2, $variance);
        $this->assertCount(1, $this->data($this->as()->get("/api/v1/stocktakes/{$id}/items?filter=uncounted")));

        // A Chips sale after Chips was counted: one fewer on hand.
        $inv = model(InventoryModel::class)->forProductAtStore($this->products['Chips'], $this->storeId);
        model(InventoryModel::class)->update($inv->id, ['quantity' => 4]);

        $done = $this->as()->post("/api/v1/stocktakes/{$id}/complete");
        $done->assertStatus(200);
        $result = $this->data($done);
        $this->assertSame('completed', $result['status']);
        $this->assertSame(2, $result['result']['adjusted_lines']);

        $this->assertEqualsWithDelta(2.0, $this->onHand('Cola'), 0.0001);
        // Counted 7 when the system said 5 (+2), then one sold: 4 + 2 = 6.
        $this->assertEqualsWithDelta(6.0, $this->onHand('Chips'), 0.0001);
        $this->assertEqualsWithDelta(8.0, $this->onHand('Candy'), 0.0001, 'Uncounted lines are left alone.');

        $movements = \Config\Database::connect()->table('inventory_transactions')
            ->where('reference_type', 'stocktake')->where('reference_id', $id)->countAllResults();
        $this->assertSame(2, $movements);

        // Cola counted 2 against 10 (8 short), Chips 7 against 5 (2 over).
        $this->assertEqualsWithDelta(2.0, $result['units_over'], 0.0001);
        $this->assertEqualsWithDelta(8.0, $result['units_short'], 0.0001);
        $summary = $this->data($this->as()->get('/api/v1/stocktakes/summary?status=completed'));
        $this->assertSame(1, $summary['stocktakes']);
        $this->assertEqualsWithDelta(2.0, $summary['units_added'], 0.0001);
        $this->assertEqualsWithDelta(8.0, $summary['units_removed'], 0.0001);

        // Closed for good.
        $this->as()->post("/api/v1/stocktakes/{$id}/scan", ['code' => $colaBarcode])->assertStatus(422);
        $this->as()->post("/api/v1/stocktakes/{$id}/complete")->assertStatus(422);
    }

    public function testZeroUncountedAndNothingCountedGuard(): void
    {
        $id = $this->start()['id'];
        $this->as()->post("/api/v1/stocktakes/{$id}/complete")->assertStatus(422);

        $this->as()->put("/api/v1/stocktakes/{$id}/items/{$this->products['Cola']}", ['counted_quantity' => 10])->assertStatus(200);
        $this->as()->post("/api/v1/stocktakes/{$id}/complete", ['zero_uncounted' => true])->assertStatus(200);

        $this->assertEqualsWithDelta(10.0, $this->onHand('Cola'), 0.0001);
        $this->assertEqualsWithDelta(0.0, $this->onHand('Chips'), 0.0001);
        $this->assertEqualsWithDelta(0.0, $this->onHand('Candy'), 0.0001);
    }

    public function testClearingACountAndCancelPostsNothing(): void
    {
        $id = $this->start()['id'];
        $this->as()->put("/api/v1/stocktakes/{$id}/items/{$this->products['Cola']}", ['counted_quantity' => 3])->assertStatus(200);
        $cleared = $this->as()->put("/api/v1/stocktakes/{$id}/items/{$this->products['Cola']}", ['counted_quantity' => null]);
        $this->assertNull($this->data($cleared)['counted_quantity']);
        $this->as()->put("/api/v1/stocktakes/{$id}/items/{$this->products['Cola']}", ['counted_quantity' => -1])->assertStatus(422);

        $this->as()->put("/api/v1/stocktakes/{$id}/items/{$this->products['Chips']}", ['counted_quantity' => 1])->assertStatus(200);
        $this->as()->post("/api/v1/stocktakes/{$id}/cancel")->assertStatus(200);
        $this->assertEqualsWithDelta(5.0, $this->onHand('Chips'), 0.0001);
    }
}
