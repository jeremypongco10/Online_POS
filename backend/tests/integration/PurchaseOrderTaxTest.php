<?php

use App\Libraries\JwtService;
use App\Models\CompanyModel;
use App\Models\ProductModel;
use App\Models\RoleModel;
use App\Models\StoreModel;
use App\Models\TaxRateModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Purchase orders and tax: a GST company with tax switched on has Sales
 * Tax added on top of the costs, at each product's own rate; a VAT
 * company's orders (and a GST company's with tax off) carry none.
 *
 * @internal
 */
final class PurchaseOrderTaxTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $storeId;
    private int $supplierId;
    private int $taxed;
    private int $untaxed;
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();

        $suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "PO Tax Co {$suffix}", 'currency' => 'PGK', 'tax_system' => 'gst'], true);
        $roleId = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'PO Tax Tester'], true);
        $this->storeId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Main', 'code' => "PT-{$suffix}"], true);
        $userId = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $roleId, 'name' => 'PO Tax Tester',
            'email' => "potax-{$suffix}@example.com", 'username' => "potax_{$suffix}", 'password' => 'Password123!', 'is_active' => 1,
        ], true);
        $db = \Config\Database::connect();
        $db->table('suppliers')->insert(['company_id' => $this->companyId, 'name' => "Supplier {$suffix}"]);
        $this->supplierId = (int) $db->insertID();

        $gst = (int) model(TaxRateModel::class)->insert(['company_id' => $this->companyId, 'name' => 'GST', 'tax_system' => 'gst', 'rate' => 10], true);
        $this->taxed = (int) model(ProductModel::class)->insert(['company_id' => $this->companyId, 'sku' => "PT-{$suffix}-A", 'name' => 'Taxed', 'tax_rate_id' => $gst, 'is_active' => 1], true);
        $this->untaxed = (int) model(ProductModel::class)->insert(['company_id' => $this->companyId, 'sku' => "PT-{$suffix}-B", 'name' => 'GST-free', 'is_active' => 1], true);

        $this->token = (new JwtService())->issueAccessToken($userId, $this->companyId, $roleId, ['purchases.view', 'purchases.create', 'purchases.manage']);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $poIds = array_column($db->table('purchase_orders')->select('id')->where('company_id', $this->companyId)->get()->getResultArray(), 'id');
        if ($poIds) {
            $db->table('purchase_order_items')->whereIn('purchase_order_id', $poIds)->delete();
        }
        $db->table('purchase_orders')->where('company_id', $this->companyId)->delete();
        $db->table('audit_logs')->where('company_id', $this->companyId)->delete();
        $db->table('products')->where('company_id', $this->companyId)->delete();
        $db->table('tax_rates')->where('company_id', $this->companyId)->delete();
        $db->table('suppliers')->where('company_id', $this->companyId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();

        parent::tearDown();
    }

    /** A new order: 4 × 25.00 of the taxed product and 2 × 10.00 of the GST-free one. */
    private function createOrder(): array
    {
        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])->withBodyFormat('json')->post('/api/v1/purchases', [
            'store_id' => $this->storeId,
            'supplier_id' => $this->supplierId,
            // Ignored: costs are always before tax.
            'prices_include_tax' => true,
            'items' => [
                ['product_id' => $this->taxed, 'quantity' => 4, 'unit_cost' => 25],
                ['product_id' => $this->untaxed, 'quantity' => 2, 'unit_cost' => 10],
            ],
        ]);
        $response->assertStatus(201);
        $id = (int) json_decode($response->getJSON(), true)['data']['id'];

        return json_decode($this->withHeaders(['Authorization' => 'Bearer ' . $this->token])->get("/api/v1/purchases/{$id}")->getJSON(), true)['data'];
    }

    public function testGstIsAddedOnTopAtEachProductsRate(): void
    {
        $po = $this->createOrder();

        $this->assertEqualsWithDelta(120.0, (float) $po['subtotal'], 0.001);
        $this->assertEqualsWithDelta(10.0, (float) $po['tax_total'], 0.001, '10% of the 100.00 taxed line only');
        $this->assertEqualsWithDelta(130.0, (float) $po['total'], 0.001);

        $lines = array_column($po['items'], null, 'product_id');
        $this->assertEqualsWithDelta(100.0, (float) $lines[$this->taxed]['line_total'], 0.001, 'A line stays before tax');
        $this->assertEqualsWithDelta(10.0, (float) $lines[$this->taxed]['tax_rate'], 0.001);
        $this->assertEqualsWithDelta(0.0, (float) $lines[$this->untaxed]['tax_rate'], 0.001);
    }

    public function testNoTaxWhenTaxIsSwitchedOff(): void
    {
        model(CompanyModel::class)->update($this->companyId, ['is_bir_registered' => 0]);

        $po = $this->createOrder();
        $this->assertEqualsWithDelta(0.0, (float) $po['tax_total'], 0.001);
        $this->assertEqualsWithDelta(120.0, (float) $po['total'], 0.001);
    }

    public function testAVatCompanysOrdersCarryNoTax(): void
    {
        model(CompanyModel::class)->update($this->companyId, ['currency' => 'PHP', 'tax_system' => 'vat']);

        $po = $this->createOrder();
        $this->assertEqualsWithDelta(0.0, (float) $po['tax_total'], 0.001);
        $this->assertEqualsWithDelta(120.0, (float) $po['total'], 0.001);
    }
}
