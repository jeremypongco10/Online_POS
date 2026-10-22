<?php

use App\Libraries\JwtService;
use App\Models\CompanyModel;
use App\Models\ProductModel;
use App\Models\RegisterModel;
use App\Models\RoleModel;
use App\Models\StoreModel;
use App\Models\TaxRateModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Quotations — created and managed in the Back Office (quotations.*),
 * looked up and converted at the POS with only sales.create.
 *
 * @internal
 */
final class QuotationFlowTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $otherCompanyId;
    private int $roleId;
    private int $storeId;
    private int $registerId;
    private int $userId;
    private int $taxRateId;
    private int $vatProductId;
    private int $plainProductId;
    private int $foreignProductId;
    private string $managerToken;
    private string $cashierToken;

    protected function setUp(): void
    {
        parent::setUp();

        $suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "Quote Co {$suffix}", 'is_bir_registered' => 1], true);
        $this->otherCompanyId = (int) model(CompanyModel::class)->insert(['trade_name' => "Other Quote Co {$suffix}"], true);
        $this->roleId = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Quote Tester'], true);
        $this->storeId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Main', 'code' => "QT-{$suffix}"], true);
        $this->registerId = (int) model(RegisterModel::class)->insert(['store_id' => $this->storeId, 'name' => 'Till 1', 'code' => "QT-{$suffix}"], true);

        $this->taxRateId = (int) model(TaxRateModel::class)->insert(['company_id' => $this->companyId, 'name' => "VAT {$suffix}", 'rate' => 12], true);
        $this->vatProductId = (int) model(ProductModel::class)->insert([
            'company_id' => $this->companyId, 'sku' => "QT-{$suffix}-V", 'name' => 'Vatable Item', 'tax_rate_id' => $this->taxRateId, 'track_inventory' => 0,
        ], true);
        $this->plainProductId = (int) model(ProductModel::class)->insert([
            'company_id' => $this->companyId, 'sku' => "QT-{$suffix}-P", 'name' => 'Plain Item', 'track_inventory' => 0,
        ], true);
        $this->foreignProductId = (int) model(ProductModel::class)->insert([
            'company_id' => $this->otherCompanyId, 'sku' => "QT-{$suffix}-F", 'name' => 'Foreign Item', 'track_inventory' => 0,
        ], true);

        $this->userId = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId,
            'role_id' => $this->roleId,
            'name' => 'Quote Tester',
            'email' => "quote-{$suffix}@example.com",
            'username' => "quote_{$suffix}",
            'password' => 'Password123!',
            'is_active' => 1,
        ], true);

        $jwt = new JwtService();
        $this->managerToken = $jwt->issueAccessToken($this->userId, $this->companyId, $this->roleId, ['quotations.view', 'quotations.manage']);
        $this->cashierToken = $jwt->issueAccessToken($this->userId, $this->companyId, $this->roleId, ['sales.create']);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $db->table('quotations')->whereIn('company_id', [$this->companyId, $this->otherCompanyId])->delete();
        $db->table('sales')->where('company_id', $this->companyId)->delete();
        $db->table('audit_logs')->where('company_id', $this->companyId)->delete();
        $db->table('products')->whereIn('company_id', [$this->companyId, $this->otherCompanyId])->delete();
        $db->table('tax_rates')->where('company_id', $this->companyId)->delete();
        $db->table('registers')->where('store_id', $this->storeId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->whereIn('id', [$this->companyId, $this->otherCompanyId])->delete();

        parent::tearDown();
    }

    private function as(string $token)
    {
        return $this->withHeaders(['Authorization' => 'Bearer ' . $token])->withBodyFormat('json');
    }

    private function data($response): array
    {
        return json_decode($response->getJSON(), true)['data'];
    }

    private function createQuote(array $overrides = []): array
    {
        $response = $this->as($this->managerToken)->post('/api/v1/quotations', [
            'store_id' => $this->storeId,
            'customer_name' => 'Juan Dela Cruz',
            'customer_phone' => '0917 000 0000',
            'valid_until' => date('Y-m-d', strtotime('+14 days')),
            'items' => [
                ['product_id' => $this->vatProductId, 'quantity' => 2, 'unit_price' => 112.00, 'discount' => 0],
                ['product_id' => $this->plainProductId, 'quantity' => 1, 'unit_price' => 50.00, 'discount' => 10],
            ],
            ...$overrides,
        ]);
        $response->assertStatus(201);

        return $this->data($response);
    }

    public function testCreatePricesLinesLikeASaleWithVatBackedOut(): void
    {
        $quote = $this->createQuote();

        $this->assertSame('draft', $quote['status']);
        $this->assertSame('QT-000001', $quote['quote_number']);
        // 2 × 112 (VAT-inclusive) + (50 − 10) = 264; VAT backed out of the 224 only.
        $this->assertEqualsWithDelta(264.00, (float) $quote['total'], 0.001);
        $this->assertEqualsWithDelta(24.00, (float) $quote['tax_total'], 0.001);
        $this->assertEqualsWithDelta(10.00, (float) $quote['discount_total'], 0.001);

        $detail = $this->data($this->as($this->managerToken)->get("/api/v1/quotations/{$quote['id']}"));
        $this->assertCount(2, $detail['items']);
        $this->assertSame('Vatable Item', $detail['items'][0]['product_name']);
        $this->assertSame("Quote Co", substr($detail['company']['trade_name'], 0, 8));
        $this->assertFalse($detail['is_expired']);
    }

    public function testRejectsAnotherCompanysProductAndAnEmptyQuote(): void
    {
        $this->as($this->managerToken)->post('/api/v1/quotations', [
            'store_id' => $this->storeId,
            'items' => [['product_id' => $this->foreignProductId, 'quantity' => 1, 'unit_price' => 5]],
        ])->assertStatus(422);

        $this->as($this->managerToken)->post('/api/v1/quotations', ['store_id' => $this->storeId, 'items' => []])->assertStatus(422);
    }

    public function testLifecycleSendEditConvertAndLockedAfterwards(): void
    {
        $quote = $this->createQuote();
        $id = $quote['id'];

        $this->as($this->managerToken)->post("/api/v1/quotations/{$id}/send")->assertStatus(200);

        // A sent quote can still be edited (the customer asked for a change).
        $edited = $this->as($this->managerToken)->put("/api/v1/quotations/{$id}", [
            'items' => [['product_id' => $this->plainProductId, 'quantity' => 3, 'unit_price' => 50.00]],
        ]);
        $edited->assertStatus(200);
        $this->assertEqualsWithDelta(150.00, (float) $this->data($edited)['total'], 0.001);
        $this->assertSame('sent', $this->data($edited)['status']);

        // A sent quote can't be deleted — only cancelled.
        $this->as($this->managerToken)->delete("/api/v1/quotations/{$id}")->assertStatus(422);

        // The cashier finds it among the open quotes with only sales.create…
        $open = $this->data($this->as($this->cashierToken)->get('/api/v1/quotations?open=1&quote_number=' . $quote['quote_number']));
        $this->assertCount(1, $open);
        $this->as($this->cashierToken)->get("/api/v1/quotations/{$id}")->assertStatus(200);

        // …but can't change it.
        $this->as($this->cashierToken)->post("/api/v1/quotations/{$id}/cancel")->assertStatus(403);

        $saleId = (int) \Config\Database::connect()->table('sales')->insert([
            'company_id' => $this->companyId, 'store_id' => $this->storeId, 'register_id' => $this->registerId,
            'user_id' => $this->userId, 'invoice_number' => 'INV-QT-1', 'status' => 'completed',
            'sale_date' => date('Y-m-d H:i:s'), 'total' => 150,
        ]) ? \Config\Database::connect()->insertID() : 0;

        $this->as($this->cashierToken)->post("/api/v1/quotations/{$id}/convert", ['sale_id' => 999999999])->assertStatus(422);
        $converted = $this->as($this->cashierToken)->post("/api/v1/quotations/{$id}/convert", ['sale_id' => $saleId]);
        $converted->assertStatus(200);
        $this->assertSame('converted', $this->data($converted)['status']);

        // Converted is final.
        $this->as($this->cashierToken)->post("/api/v1/quotations/{$id}/convert", ['sale_id' => $saleId])->assertStatus(422);
        $this->as($this->managerToken)->put("/api/v1/quotations/{$id}", ['notes' => 'late change'])->assertStatus(422);
        $this->as($this->managerToken)->post("/api/v1/quotations/{$id}/cancel")->assertStatus(422);

        // No longer listed as open, and the same sale can't be claimed by a second quote.
        $this->assertCount(0, $this->data($this->as($this->cashierToken)->get('/api/v1/quotations?open=1&quote_number=' . $quote['quote_number'])));
        $second = $this->createQuote();
        $this->as($this->cashierToken)->post("/api/v1/quotations/{$second['id']}/convert", ['sale_id' => $saleId])->assertStatus(422);
    }

    public function testExpiredIsDerivedAndValidUntilCannotPrecedeQuoteDate(): void
    {
        $quote = $this->createQuote(['quote_date' => date('Y-m-d', strtotime('-30 days')), 'valid_until' => date('Y-m-d', strtotime('-1 day'))]);
        $detail = $this->data($this->as($this->managerToken)->get("/api/v1/quotations/{$quote['id']}"));
        $this->assertTrue($detail['is_expired']);

        $summary = $this->data($this->as($this->managerToken)->get('/api/v1/quotations/summary'));
        $this->assertSame(1, $summary['expired']);
        $this->assertSame(1, $summary['draft']['count']);

        $this->as($this->managerToken)->post('/api/v1/quotations', [
            'store_id' => $this->storeId,
            'quote_date' => date('Y-m-d'),
            'valid_until' => date('Y-m-d', strtotime('-1 day')),
            'items' => [['product_id' => $this->plainProductId, 'quantity' => 1, 'unit_price' => 5]],
        ])->assertStatus(422);
    }

    public function testDraftCanBeDeleted(): void
    {
        $quote = $this->createQuote();
        $this->as($this->managerToken)->delete("/api/v1/quotations/{$quote['id']}")->assertStatus(200);
        $this->as($this->managerToken)->get("/api/v1/quotations/{$quote['id']}")->assertStatus(404);
    }
}
