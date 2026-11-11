<?php

use App\Libraries\JwtService;
use App\Models\CompanyModel;
use App\Models\InventoryModel;
use App\Models\InvoiceSeriesModel;
use App\Models\PaymentMethodModel;
use App\Models\PaymentModel;
use App\Models\ProductModel;
use App\Models\RegisterModel;
use App\Models\RoleModel;
use App\Models\StoreModel;
use App\Models\StoreProductPriceModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Settings → Security → "Sell items with no stock"
 * (companies.allow_zero_stock_sales). On, the default: a sale always goes
 * through and stock may go negative. Off: a tracked item sold past what
 * the branch has on hand refuses the sale.
 *
 * @internal
 */
final class ZeroStockSalesTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $storeId;
    private int $registerId;
    private int $userId;
    private string $token;
    /** @var array<string,int> */
    private array $products = [];

    protected function setUp(): void
    {
        parent::setUp();

        $suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "Zero Stock Co {$suffix}"], true);
        $role = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Zero Stock Tester'], true);
        $this->storeId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Main', 'code' => "ZS-{$suffix}"], true);
        $this->registerId = (int) model(RegisterModel::class)->insert(['store_id' => $this->storeId, 'name' => 'Till', 'code' => "ZSREG-{$suffix}"], true);

        model(PaymentMethodModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Cash', 'code' => PaymentModel::METHOD_CASH]);
        model(InvoiceSeriesModel::class)->insert([
            'company_id' => $this->companyId, 'store_id' => $this->storeId, 'invoice_type' => 'Sales Invoice', 'series_code' => 'ZS',
            'prefix' => 'SI-', 'starting_number' => 1, 'current_number' => 0, 'maximum_number' => 99999999, 'number_length' => 8,
            'effective_from' => date('Y-m-d'), 'status' => 'active',
        ]);

        // name => [tracked, on hand (null = never stocked here)]
        foreach (['Stocked' => [1, 3], 'Empty' => [1, 0], 'Never' => [1, null], 'Service' => [0, null]] as $name => [$tracked, $onHand]) {
            $id = (int) model(ProductModel::class)->insert([
                'company_id' => $this->companyId, 'sku' => "ZS-{$suffix}-{$name}", 'name' => $name, 'track_inventory' => $tracked,
            ], true);
            model(StoreProductPriceModel::class)->insert(['product_id' => $id, 'store_id' => $this->storeId, 'cost_price' => 5, 'selling_price' => 10]);
            if ($onHand !== null) {
                model(InventoryModel::class)->insert(['product_id' => $id, 'store_id' => $this->storeId, 'quantity' => $onHand, 'reorder_level' => 0]);
            }
            $this->products[$name] = $id;
        }

        $this->userId = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $role, 'name' => 'Zero Stock Tester',
            'email' => "zerostock-{$suffix}@example.com", 'username' => "zerostock_{$suffix}", 'password' => 'Password123!', 'is_active' => 1,
        ], true);
        $this->token = (new JwtService())->issueAccessToken($this->userId, $this->companyId, $role, ['sales.create', 'sales.view']);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $saleIds = array_column($db->table('sales')->select('id')->where('company_id', $this->companyId)->get()->getResultArray(), 'id');
        if ($saleIds !== []) {
            $db->table('payments')->whereIn('sale_id', $saleIds)->delete();
            $db->table('sale_items')->whereIn('sale_id', $saleIds)->delete();
            $db->table('sales')->whereIn('id', $saleIds)->delete();
        }
        $db->table('inventory_transactions')->where('store_id', $this->storeId)->delete();
        $db->table('inventory')->where('store_id', $this->storeId)->delete();
        $db->table('transaction_counters')->where('register_id', $this->registerId)->delete();
        $db->table('cash_sessions')->where('register_id', $this->registerId)->delete();
        $db->table('store_product_prices')->where('store_id', $this->storeId)->delete();
        $db->table('invoice_series')->where('company_id', $this->companyId)->delete();
        $db->table('audit_logs')->where('company_id', $this->companyId)->delete();
        $db->table('registers')->where('store_id', $this->storeId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('products')->where('company_id', $this->companyId)->delete();
        $db->table('payment_methods')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();

        parent::tearDown();
    }

    /** @param array<string,float> $lines product name => quantity (a name may repeat via "Name#2") */
    private function sell(array $lines)
    {
        $items = [];
        foreach ($lines as $name => $qty) {
            $items[] = ['product_id' => $this->products[explode('#', $name)[0]], 'quantity' => $qty, 'unit_price' => 10.00];
        }

        return $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])->withBodyFormat('json')->post('/api/v1/sales', [
            'company_id' => $this->companyId, 'store_id' => $this->storeId, 'register_id' => $this->registerId,
            'items' => $items,
            'payments' => [['method' => 'cash', 'amount' => 1000]],
        ]);
    }

    private function onHand(string $name): float
    {
        return (float) model(InventoryModel::class)->forProductAtStore($this->products[$name], $this->storeId)->quantity;
    }

    private function allowZeroStock(bool $allow): void
    {
        model(CompanyModel::class)->update($this->companyId, ['allow_zero_stock_sales' => $allow ? 1 : 0]);
    }

    public function testOnByDefaultSoStockMayGoNegative(): void
    {
        $this->sell(['Empty' => 2, 'Never' => 1])->assertStatus(201);
        $this->assertEqualsWithDelta(-2.0, $this->onHand('Empty'), 0.0001);
        $this->assertEqualsWithDelta(-1.0, $this->onHand('Never'), 0.0001);

        $policy = json_decode($this->withHeaders(['Authorization' => 'Bearer ' . $this->token])->get('/api/v1/sales/void-policy')->getJSON(), true)['data'];
        $this->assertTrue($policy['allow_zero_stock_sales']);
    }

    public function testOffRefusesAnItemSoldPastWhatIsOnHand(): void
    {
        $this->allowZeroStock(false);

        $refused = $this->sell(['Empty' => 1]);
        $refused->assertStatus(422);
        $this->assertStringContainsString('Not enough stock for Empty: none left', $refused->getJSON());
        $this->sell(['Never' => 1])->assertStatus(422);
        // Two lines of the same item are counted together: 2 + 2 > 3.
        $this->sell(['Stocked' => 2, 'Stocked#2' => 2])->assertStatus(422);
        $this->assertEqualsWithDelta(3.0, $this->onHand('Stocked'), 0.0001, 'A refused sale takes nothing off.');

        // Exactly what's there, plus an untracked item, goes through.
        $this->sell(['Stocked' => 3, 'Service' => 5])->assertStatus(201);
        $this->assertEqualsWithDelta(0.0, $this->onHand('Stocked'), 0.0001);
        $this->sell(['Stocked' => 1])->assertStatus(422);

        $policy = json_decode($this->withHeaders(['Authorization' => 'Bearer ' . $this->token])->get('/api/v1/sales/void-policy')->getJSON(), true)['data'];
        $this->assertFalse($policy['allow_zero_stock_sales']);
    }
}
