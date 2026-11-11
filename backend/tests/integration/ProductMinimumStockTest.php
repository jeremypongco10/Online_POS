<?php

use App\Libraries\JwtService;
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
 * Minimum stock per branch from the product form:
 * GET/PUT /products/{id}/minimum-stock.
 *
 * Each branch's level lives on its stock row (inventory.reorder_level). A
 * branch with no row yet follows the product's minimum_stock; setting its
 * level creates the row at zero stock, and setting it on an existing row
 * never touches the quantity.
 *
 * @internal
 */
final class ProductMinimumStockTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $mainId;
    private int $northId;
    private int $otherCompanyStoreId;
    private int $otherCompanyId;
    private int $productId;
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();

        $suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "MinStock Co {$suffix}"], true);
        $this->otherCompanyId = (int) model(CompanyModel::class)->insert(['trade_name' => "Other Co {$suffix}"], true);
        $role = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'MinStock Tester'], true);
        $this->mainId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Main', 'code' => "MS-{$suffix}-1"], true);
        $this->northId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'North', 'code' => "MS-{$suffix}-2"], true);
        $this->otherCompanyStoreId = (int) model(StoreModel::class)->insert(['company_id' => $this->otherCompanyId, 'name' => 'Elsewhere', 'code' => "MS-{$suffix}-3"], true);
        $this->productId = (int) model(ProductModel::class)->insert([
            'company_id' => $this->companyId, 'sku' => "MS-{$suffix}", 'name' => 'Rice 25kg', 'minimum_stock' => 5, 'track_inventory' => 1,
        ], true);
        $userId = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $role, 'name' => 'Tester',
            'email' => "minstock-{$suffix}@example.com", 'username' => "minstock_{$suffix}", 'password' => 'Password123!', 'is_active' => 1,
        ], true);
        $this->token = (new JwtService())->issueAccessToken($userId, $this->companyId, $role, ['products.view', 'products.update']);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $db->table('inventory')->where('product_id', $this->productId)->delete();
        $db->table('products')->where('company_id', $this->companyId)->delete();
        $db->table('stores')->whereIn('company_id', [$this->companyId, $this->otherCompanyId])->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->whereIn('id', [$this->companyId, $this->otherCompanyId])->delete();

        parent::tearDown();
    }

    private function auth()
    {
        return $this->withHeaders(['Authorization' => 'Bearer ' . $this->token]);
    }

    /** @return array<int, array<string, mixed>> keyed by store_id */
    private function levels(): array
    {
        $response = $this->auth()->get("/api/v1/products/{$this->productId}/minimum-stock");
        $response->assertStatus(200);

        return array_column(json_decode($response->getJSON(), true)['data'], null, 'store_id');
    }

    public function testEachBranchKeepsItsOwnMinimumStock(): void
    {
        // Main already stocks it; North has never had it.
        model(InventoryModel::class)->insert(['product_id' => $this->productId, 'store_id' => $this->mainId, 'quantity' => 40, 'reorder_level' => 5]);

        $before = $this->levels();
        $this->assertCount(2, $before, 'Only this company\'s branches');
        $this->assertTrue($before[$this->mainId]['has_level']);
        $this->assertFalse($before[$this->northId]['has_level']);
        $this->assertEqualsWithDelta(5, (float) $before[$this->northId]['minimum_stock'], 0.0001);

        $this->auth()->withBodyFormat('json')->put("/api/v1/products/{$this->productId}/minimum-stock", [
            'levels' => [
                ['store_id' => $this->mainId, 'minimum_stock' => 20],
                ['store_id' => $this->northId, 'minimum_stock' => 3],
            ],
        ])->assertStatus(200);

        $after = $this->levels();
        $this->assertEqualsWithDelta(20, (float) $after[$this->mainId]['minimum_stock'], 0.0001);
        $this->assertEqualsWithDelta(3, (float) $after[$this->northId]['minimum_stock'], 0.0001);
        $this->assertTrue($after[$this->northId]['has_level']);

        $inventory = model(InventoryModel::class);
        $this->assertEqualsWithDelta(40, (float) $inventory->forProductAtStore($this->productId, $this->mainId)->quantity, 0.0001, 'Setting a level never changes the stock');
        $this->assertEqualsWithDelta(0, (float) $inventory->forProductAtStore($this->productId, $this->northId)->quantity, 0.0001);
        $this->assertEqualsWithDelta(5, (float) model(ProductModel::class)->find($this->productId)->minimum_stock, 0.0001, "The product's own minimum stays as it was");
    }

    public function testRefusesAnotherCompanysBranchAndBadValues(): void
    {
        $this->auth()->withBodyFormat('json')->put("/api/v1/products/{$this->productId}/minimum-stock", [
            'levels' => [['store_id' => $this->otherCompanyStoreId, 'minimum_stock' => 1]],
        ])->assertStatus(422);

        $this->auth()->withBodyFormat('json')->put("/api/v1/products/{$this->productId}/minimum-stock", [
            'levels' => [['store_id' => $this->mainId, 'minimum_stock' => -2]],
        ])->assertStatus(422);

        $this->assertNull(model(InventoryModel::class)->forProductAtStore($this->productId, $this->otherCompanyStoreId));
        $this->assertNull(model(InventoryModel::class)->forProductAtStore($this->productId, $this->mainId));
    }
}
