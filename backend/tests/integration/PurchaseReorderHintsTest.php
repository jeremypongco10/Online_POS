<?php

use App\Libraries\JwtService;
use App\Models\CompanyModel;
use App\Models\ProductModel;
use App\Models\RoleModel;
use App\Models\StoreModel;
use App\Models\StoreProductPriceModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * purchases/reorder-hints — the supplier each product was last bought
 * from, and the cost to order it at, for turning a reorder list into
 * purchase orders.
 *
 * @internal
 */
final class PurchaseReorderHintsTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $storeId;
    private int $userId;
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        $suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "Hints Co {$suffix}"], true);
        $roleId = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Buyer'], true);
        $this->storeId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Main', 'code' => "RH-{$suffix}"], true);
        $this->userId = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $roleId, 'name' => 'Buyer',
            'email' => "rh-{$suffix}@example.com", 'username' => "rh_{$suffix}", 'password' => 'Password123!', 'is_active' => 1,
        ], true);
        $this->token = (new JwtService())->issueAccessToken($this->userId, $this->companyId, $roleId, ['purchases.view', 'purchases.create']);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $poIds = array_column($db->table('purchase_orders')->select('id')->where('company_id', $this->companyId)->get()->getResultArray(), 'id');
        if ($poIds !== []) {
            $db->table('purchase_order_items')->whereIn('purchase_order_id', $poIds)->delete();
        }
        $db->table('purchase_orders')->where('company_id', $this->companyId)->delete();
        $db->table('store_product_prices')->where('store_id', $this->storeId)->delete();
        $db->table('products')->where('company_id', $this->companyId)->delete();
        $db->table('suppliers')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();
        parent::tearDown();
    }

    private function product(string $name): int
    {
        return (int) model(ProductModel::class)->insert(['company_id' => $this->companyId, 'sku' => "RH-{$this->companyId}-{$name}", 'name' => $name, 'is_active' => 1], true);
    }

    private function supplier(string $name): int
    {
        $db = \Config\Database::connect();
        $db->table('suppliers')->insert(['company_id' => $this->companyId, 'name' => $name]);

        return (int) $db->insertID();
    }

    private function order(int $supplierId, int $productId, float $cost, string $status = 'received'): void
    {
        $db = \Config\Database::connect();
        $db->table('purchase_orders')->insert([
            'company_id' => $this->companyId, 'store_id' => $this->storeId, 'supplier_id' => $supplierId, 'user_id' => $this->userId,
            'po_number' => 'PO-' . bin2hex(random_bytes(3)), 'status' => $status, 'subtotal' => $cost, 'tax_total' => 0, 'total' => $cost,
        ]);
        $db->table('purchase_order_items')->insert([
            'purchase_order_id' => (int) $db->insertID(), 'product_id' => $productId, 'quantity' => 1, 'unit_cost' => $cost, 'tax_rate' => 0, 'line_total' => $cost, 'received_quantity' => 0,
        ]);
    }

    public function testLastSupplierAndCost(): void
    {
        $acme = $this->supplier('Acme');
        $best = $this->supplier('Best Foods');
        $chips = $this->product('Chips');
        $soda = $this->product('Soda');
        $new = $this->product('Brand new');

        // Chips: bought from Acme, then Best Foods; a later cancelled Acme order doesn't count.
        $this->order($acme, $chips, 9);
        $this->order($best, $chips, 10);
        $this->order($acme, $chips, 11, 'cancelled');
        // Soda: has a cost price at the branch, which wins over the last order's price.
        $this->order($acme, $soda, 20);
        model(StoreProductPriceModel::class)->insert(['product_id' => $soda, 'store_id' => $this->storeId, 'cost_price' => 18, 'selling_price' => 25]);

        $response = $this->withHeaders(['Authorization' => "Bearer {$this->token}"])
            ->get("/api/v1/purchases/reorder-hints?store_id={$this->storeId}&product_ids={$chips},{$soda},{$new}");
        $response->assertStatus(200);
        $hints = array_column(json_decode($response->getJSON(), true)['data'], null, 'product_id');

        $this->assertSame('Best Foods', $hints[$chips]['last_supplier']['name']);
        $this->assertEqualsWithDelta(10.0, (float) $hints[$chips]['unit_cost'], 0.001);
        $this->assertSame($acme, $hints[$soda]['last_supplier']['id']);
        $this->assertEqualsWithDelta(18.0, (float) $hints[$soda]['unit_cost'], 0.001);
        $this->assertNull($hints[$new]['last_supplier']);
        $this->assertArrayHasKey('tax_rate_id', $hints[$new]);
    }

    /** The PO form's "Add reorder suggestions" reads the reorder report, so a buyer without report access may too. */
    public function testBuyerCanReadReorderSuggestions(): void
    {
        $this->withHeaders(['Authorization' => "Bearer {$this->token}"])
            ->get("/api/v1/reports/stock-velocity?mode=reorder&store_id={$this->storeId}")
            ->assertStatus(200);
    }
}
