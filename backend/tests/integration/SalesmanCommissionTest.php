<?php

use App\Libraries\JwtService;
use App\Models\CompanyModel;
use App\Models\RegisterModel;
use App\Models\RoleModel;
use App\Models\StoreModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * The Salesman commission report: GET /reports/bagger-performance.
 *
 * Commission is 1% of each salesman's sales after the refunds made in the
 * period on their sales. Voided and training sales don't count, a sale with
 * no salesman isn't anyone's, and a refund dated outside the period waits
 * for the period it was made in.
 *
 * @internal
 */
final class SalesmanCommissionTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $storeId;
    private int $registerId;
    private int $cashierId;
    private int $annaId;
    private int $benId;
    private string $token;
    private int $invoiceNo = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "Commission Co {$suffix}"], true);
        $role = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Salesman'], true);
        $this->storeId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Main', 'code' => "SC-{$suffix}"], true);
        $this->registerId = (int) model(RegisterModel::class)->insert(['store_id' => $this->storeId, 'name' => 'Till', 'code' => "SCREG-{$suffix}"], true);

        $user = fn (string $name) => (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $role, 'name' => $name,
            'email' => strtolower($name) . "-{$suffix}@example.com", 'username' => strtolower($name) . "_{$suffix}",
            'password' => 'Password123!', 'is_active' => 1,
        ], true);
        $this->cashierId = $user('Cashier');
        $this->annaId = $user('Anna');
        $this->benId = $user('Ben');

        $this->token = (new JwtService())->issueAccessToken($this->cashierId, $this->companyId, $role, ['reports.view']);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $db->table('returns')->where('store_id', $this->storeId)->delete();
        $db->table('sales')->where('company_id', $this->companyId)->delete();
        $db->table('registers')->where('store_id', $this->storeId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();

        parent::tearDown();
    }

    private function sale(?int $salesmanId, float $total, string $date, array $extra = []): int
    {
        $db = \Config\Database::connect();
        $db->table('sales')->insert($extra + [
            'company_id' => $this->companyId, 'store_id' => $this->storeId, 'register_id' => $this->registerId,
            'user_id' => $this->cashierId, 'bagger_id' => $salesmanId,
            'invoice_number' => 'SC-' . $this->companyId . '-' . (++$this->invoiceNo),
            'sale_date' => $date, 'status' => 'completed', 'is_training' => 0,
            'subtotal' => $total, 'discount_total' => 0, 'tax_total' => 0, 'total' => $total,
        ]);

        return (int) $db->insertID();
    }

    private function refund(int $saleId, float $amount, string $date): void
    {
        \Config\Database::connect()->table('returns')->insert([
            'sale_id' => $saleId, 'store_id' => $this->storeId, 'user_id' => $this->cashierId,
            'return_number' => 'RT-' . $saleId . '-' . bin2hex(random_bytes(2)),
            'status' => 'completed', 'total_refund' => $amount, 'return_date' => $date,
        ]);
    }

    public function testCommissionIsOnePercentOfSalesAfterReturns(): void
    {
        $annaSale = $this->sale($this->annaId, 10000.00, '2026-10-05 10:00:00');
        $this->sale($this->annaId, 2500.00, '2026-10-20 15:00:00');
        $this->sale($this->annaId, 9999.00, '2026-10-21 15:00:00', ['status' => 'voided']);
        $this->sale($this->annaId, 9999.00, '2026-10-22 15:00:00', ['is_training' => 1]);
        $this->sale(null, 5000.00, '2026-10-10 12:00:00');
        $this->refund($annaSale, 500.00, '2026-10-06 09:00:00');
        $this->refund($annaSale, 1000.00, '2026-11-03 09:00:00'); // next period

        // Ben sold in September; his refund lands in October.
        $benSale = $this->sale($this->benId, 3000.00, '2026-09-28 11:00:00');
        $this->refund($benSale, 300.00, '2026-10-02 11:00:00');

        $response = $this->withHeaders(['Authorization' => 'Bearer ' . $this->token])
            ->get('/api/v1/reports/bagger-performance?from=2026-10-01&to=2026-10-31');
        $response->assertStatus(200);
        $rows = json_decode($response->getJSON(), true)['data'];
        $byId = array_column($rows, null, 'bagger_id');

        $this->assertCount(2, $rows);
        $anna = $byId[$this->annaId];
        $this->assertSame(2, (int) $anna['sale_count']);
        $this->assertEqualsWithDelta(12500.00, (float) $anna['total'], 0.001);
        $this->assertSame('500.00', $anna['refund_total']);
        $this->assertSame('12000.00', $anna['commission_base']);
        $this->assertSame('120.00', $anna['commission']);

        $ben = $byId[$this->benId];
        $this->assertSame(0, (int) $ben['sale_count']);
        $this->assertSame('-300.00', $ben['commission_base']);
        $this->assertSame('-3.00', $ben['commission']);

        $this->assertSame((string) $this->annaId, (string) $rows[0]['bagger_id'], 'Biggest sales after returns first');
    }
}
