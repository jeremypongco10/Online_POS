<?php

use App\Libraries\JwtService;
use App\Models\CompanyModel;
use App\Models\InventoryModel;
use App\Models\ProductModel;
use App\Models\RoleModel;
use App\Models\StoreModel;
use App\Models\StoreProductPriceModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Physical Inventory — bins, counting bin by bin, the auditor's
 * corrections, monitoring and the variance against the stock copied at
 * the start; completing it updates the stock on hand.
 *
 * @internal
 */
final class PhysicalInventoryFlowTest extends CIUnitTestCase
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
    private string $suffix;
    /** @var array<string,int> */
    private array $products = [];
    private string $auditorToken;
    private string $counterToken;

    protected function setUp(): void
    {
        parent::setUp();

        $this->suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "PI Co {$this->suffix}"], true);
        $this->roleId = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'PI Tester'], true);
        $this->storeId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Main', 'code' => "PI-{$this->suffix}"], true);

        // name => [on hand, cost, tracked]
        foreach (['Bolt' => [10, 5, 1], 'Nut' => [4, 2, 1], 'Washer' => [3, 1, 1], 'Spring' => [5, 3, 1], 'Labor' => [0, 0, 0]] as $name => [$onHand, $cost, $tracked]) {
            $id = (int) model(ProductModel::class)->insert([
                'company_id' => $this->companyId, 'sku' => "PI-{$this->suffix}-{$name}", 'barcode' => "BC{$this->suffix}{$name}",
                'name' => $name, 'track_inventory' => $tracked, 'is_active' => 1,
            ], true);
            model(StoreProductPriceModel::class)->insert(['product_id' => $id, 'store_id' => $this->storeId, 'cost_price' => $cost, 'selling_price' => $cost * 2]);
            if ($tracked) {
                model(InventoryModel::class)->insert(['product_id' => $id, 'store_id' => $this->storeId, 'quantity' => $onHand, 'reorder_level' => 0]);
            }
            $this->products[$name] = $id;
        }

        $this->userId = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $this->roleId, 'name' => 'PI Tester',
            'email' => "pi-{$this->suffix}@example.com", 'username' => "pi_{$this->suffix}", 'password' => 'Password123!', 'is_active' => 1,
        ], true);

        $jwt = new JwtService();
        $this->auditorToken = $jwt->issueAccessToken($this->userId, $this->companyId, $this->roleId, ['inventory.view', 'inventory.adjust', 'inventory.count']);
        $this->counterToken = $jwt->issueAccessToken($this->userId, $this->companyId, $this->roleId, ['inventory.count']);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $db->table('physical_inventories')->where('company_id', $this->companyId)->delete();
        $db->table('bin_locations')->where('company_id', $this->companyId)->delete();
        $db->table('audit_logs')->where('company_id', $this->companyId)->delete();
        $db->table('inventory_transactions')->where('store_id', $this->storeId)->delete();
        $db->table('inventory')->where('store_id', $this->storeId)->delete();
        $db->table('store_product_prices')->where('store_id', $this->storeId)->delete();
        $db->table('products')->where('company_id', $this->companyId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();

        parent::tearDown();
    }

    private function as(?string $token = null)
    {
        return $this->withHeaders(['Authorization' => 'Bearer ' . ($token ?? $this->auditorToken)])->withBodyFormat('json');
    }

    private function data($response): array
    {
        return json_decode($response->getJSON(), true)['data'];
    }

    private function onHand(string $name): float
    {
        return (float) model(InventoryModel::class)->forProductAtStore($this->products[$name], $this->storeId)->quantity;
    }

    private function setUpBins(): void
    {
        $import = $this->as()->post('/api/v1/bin-locations/import', [
            'store_id' => $this->storeId,
            'bins' => [['code' => 'ld001a', 'description' => 'Aisle 1'], ['code' => 'LD002A'], ['code' => 'HALLWAY'], ['code' => '']],
        ]);
        $import->assertStatus(200);
        $result = $this->data($import);
        $this->assertSame(3, $result['added']);
        $this->assertCount(1, $result['skipped']);

        $hallway = $this->data($this->as()->get("/api/v1/bin-locations?store_id={$this->storeId}&q=HALLWAY"))[0];
        $this->as()->put("/api/v1/bin-locations/{$hallway['id']}", ['is_active' => false, 'remarks' => 'Display only'])->assertStatus(200);
    }

    private function start(): array
    {
        $response = $this->as()->post('/api/v1/physical-inventories', ['store_id' => $this->storeId]);
        $response->assertStatus(201);

        return $this->data($response);
    }

    public function testBinsAreRequiredAndUniquePerBranch(): void
    {
        $this->as()->post('/api/v1/physical-inventories', ['store_id' => $this->storeId])->assertStatus(422);

        $this->setUpBins();
        $this->as()->post('/api/v1/bin-locations', ['store_id' => $this->storeId, 'code' => ' Ld001A '])->assertStatus(422);
        $this->as($this->counterToken)->post('/api/v1/bin-locations', ['store_id' => $this->storeId, 'code' => 'X1'])->assertStatus(403);
        $bins = $this->data($this->as($this->counterToken)->get("/api/v1/bin-locations?store_id={$this->storeId}&sort=code"));
        $this->assertSame(['HALLWAY', 'LD001A', 'LD002A'], array_column($bins, 'code'));
    }

    public function testCountingAuditingAndVarianceAgainstTheStockCopy(): void
    {
        $this->setUpBins();
        $pi = $this->start();
        $this->assertSame('PI-000001', $pi['reference']);
        $this->assertSame(2, $pi['active_bins']);
        $this->as()->post('/api/v1/physical-inventories', ['store_id' => $this->storeId])->assertStatus(422);

        // The POS keeps trading; the count's copy doesn't move.
        model(InventoryModel::class)->update(model(InventoryModel::class)->forProductAtStore($this->products['Bolt'], $this->storeId)->id, ['quantity' => 7]);

        // A counter opens LD001A by its label and scans.
        $this->as($this->counterToken)->post("/api/v1/physical-inventories/{$pi['id']}/bins/open", ['code' => 'HALLWAY'])->assertStatus(422);
        $this->as($this->counterToken)->post("/api/v1/physical-inventories/{$pi['id']}/bins/open", ['code' => 'NOPE'])->assertStatus(404);
        $bin = $this->data($this->as($this->counterToken)->post("/api/v1/physical-inventories/{$pi['id']}/bins/open", ['code' => 'ld001a']));
        $binId = $bin['count_bin_id'];
        $linesUrl = "/api/v1/physical-inventories/{$pi['id']}/bins/{$binId}/lines";
        $this->as($this->counterToken)->post($linesUrl, ['code' => "BC{$this->suffix}Bolt", 'quantity' => 6])->assertStatus(200);
        $this->as($this->counterToken)->post($linesUrl, ['code' => "PI-{$this->suffix}-Nut", 'quantity' => 4])->assertStatus(200);
        $bin = $this->data($this->as($this->counterToken)->post($linesUrl, ['code' => "BC{$this->suffix}Washer", 'quantity' => 9]));
        $this->as($this->counterToken)->post($linesUrl, ['code' => 'NOPE', 'quantity' => 1])->assertStatus(404);
        $this->assertSame([1, 2, 3], array_column($bin['lines'], 'line_no'));

        // While open, the counter fixes their own line.
        $washerLine = $bin['lines'][2]['id'];
        $this->as($this->counterToken)->put("/api/v1/physical-inventories/{$pi['id']}/lines/{$washerLine}", ['quantity' => 2])->assertStatus(200);
        // Scanning the label again carries on with the open bin.
        $again = $this->data($this->as($this->counterToken)->post("/api/v1/physical-inventories/{$pi['id']}/bins/open", ['code' => 'LD001A']));
        $this->assertSame($binId, $again['count_bin_id']);

        $this->as($this->counterToken)->post("/api/v1/physical-inventories/{$pi['id']}/bins/{$binId}/close")->assertStatus(200);
        // Closed: the counter can't open, add to or change it any more.
        $this->as($this->counterToken)->post("/api/v1/physical-inventories/{$pi['id']}/bins/open", ['code' => 'LD001A'])->assertStatus(422);
        $this->as($this->counterToken)->post($linesUrl, ['code' => "BC{$this->suffix}Bolt", 'quantity' => 1])->assertStatus(403);
        $this->as($this->counterToken)->put("/api/v1/physical-inventories/{$pi['id']}/lines/{$washerLine}", ['quantity' => 5])->assertStatus(403);
        $this->as($this->counterToken)->get("/api/v1/physical-inventories/{$pi['id']}/variance")->assertStatus(403);

        // The auditor corrects the Bolt line (6 → 8); the counted 6 is kept.
        $boltLine = $bin['lines'][0]['id'];
        $audited = $this->data($this->as()->put("/api/v1/physical-inventories/{$pi['id']}/lines/{$boltLine}", ['quantity' => 8]));
        $this->assertEqualsWithDelta(6.0, $audited['lines'][0]['counted_quantity'], 0.0001);
        $this->assertEqualsWithDelta(8.0, $audited['lines'][0]['audited_quantity'], 0.0001);
        // …strikes the Nut line out, and adds a Bolt the counter missed.
        $nutLine = $bin['lines'][1]['id'];
        $this->as()->delete("/api/v1/physical-inventories/{$pi['id']}/lines/{$nutLine}")->assertStatus(200);
        $added = $this->data($this->as()->post($linesUrl, ['code' => "BC{$this->suffix}Bolt", 'quantity' => 1]));
        $this->assertSame(4, end($added['lines'])['line_no']);
        $this->assertNull(end($added['lines'])['counted_quantity']);

        // Monitoring: 1 of 2 active bins closed.
        $show = $this->data($this->as($this->counterToken)->get("/api/v1/physical-inventories/{$pi['id']}"));
        $this->assertSame(1, $show['closed_bins']);
        $this->assertEqualsWithDelta(50.0, $show['count_percent'], 0.01);
        $bins = array_column($this->data($this->as($this->counterToken)->get("/api/v1/physical-inventories/{$pi['id']}/bins")), null, 'code');
        $this->assertSame('closed', $bins['LD001A']['status']);
        $this->assertSame(3, $bins['LD001A']['lines']);
        $this->assertSame(2, $bins['LD001A']['items']);
        $this->assertSame('not_started', $bins['LD002A']['status']);
        $this->assertArrayNotHasKey('HALLWAY', $bins, 'An excluded bin never counted here is not part of the count.');

        // Variance against the copy: Bolt 10 (not the 7 on hand now), Nut 4, Washer 3.
        $rows = array_column($this->data($this->as()->get("/api/v1/physical-inventories/{$pi['id']}/variance")), null, 'product_name');
        $this->assertEqualsWithDelta(10.0, $rows['Bolt']['system_quantity'], 0.0001);
        $this->assertEqualsWithDelta(9.0, $rows['Bolt']['counted_quantity'], 0.0001);
        $this->assertEqualsWithDelta(-5.0, $rows['Bolt']['variance_value'], 0.001);
        $this->assertSame('short', $rows['Bolt']['status']);
        $this->assertSame('short', $rows['Nut']['status'], 'Struck out: counted as nothing.');
        $this->assertEqualsWithDelta(0.0, $rows['Nut']['counted_quantity'], 0.0001);
        $this->assertSame('short', $rows['Washer']['status'], 'Corrected by the counter to 2 while the bin was open.');
        $this->assertEqualsWithDelta(-1.0, $rows['Washer']['variance'], 0.0001);
        $this->assertSame(['LD001A'], $rows['Bolt']['found_in']);
        $this->assertArrayNotHasKey('Labor', $rows, 'Untracked and never counted.');

        // Reopen, count the other bin, complete.
        $this->as($this->counterToken)->post("/api/v1/physical-inventories/{$pi['id']}/bins/{$binId}/reopen")->assertStatus(403);
        $this->as()->post("/api/v1/physical-inventories/{$pi['id']}/bins/{$binId}/reopen")->assertStatus(200);
        $this->as($this->counterToken)->post($linesUrl, ['code' => "BC{$this->suffix}Washer", 'quantity' => 1])->assertStatus(200);
        $this->as()->post("/api/v1/physical-inventories/{$pi['id']}/complete")->assertStatus(422);
        $this->as($this->counterToken)->post("/api/v1/physical-inventories/{$pi['id']}/bins/{$binId}/close")->assertStatus(200);

        $done = $this->data($this->as()->post("/api/v1/physical-inventories/{$pi['id']}/complete"));
        $this->assertSame('completed', $done['status']);
        $this->as($this->counterToken)->post("/api/v1/physical-inventories/{$pi['id']}/bins/open", ['code' => 'LD002A'])->assertStatus(422);

        // Completing updated the stock on hand. Found items moved by their
        // variance, applied to today's stock: Bolt 10 → counted 9 is −1 on
        // the 7 left after the sale. Nut (struck out) −4, Washer (3 = 3)
        // unchanged, and Spring, found in no bin, set to 0.
        $this->assertEqualsWithDelta(6.0, $this->onHand('Bolt'), 0.0001);
        $this->assertEqualsWithDelta(0.0, $this->onHand('Nut'), 0.0001);
        $this->assertEqualsWithDelta(3.0, $this->onHand('Washer'), 0.0001);
        $this->assertEqualsWithDelta(0.0, $this->onHand('Spring'), 0.0001);
        $this->assertSame(['adjusted_items' => 3, 'units_added' => 0, 'units_removed' => 10], array_map(static fn ($v) => is_float($v) ? (int) $v : $v, $done['result']));
        $moves = \Config\Database::connect()->table('inventory_transactions')
            ->where('reference_type', 'physical_inventory')->where('reference_id', $pi['id'])->countAllResults();
        $this->assertSame(3, $moves, 'One adjustment per changed item, referencing the count.');

        // A bin that has been counted can't be deleted.
        $ld001a = $this->data($this->as()->get("/api/v1/bin-locations?store_id={$this->storeId}&q=LD001A"))[0];
        $this->assertSame(1, $ld001a['times_counted']);
        $this->as()->delete("/api/v1/bin-locations/{$ld001a['id']}")->assertStatus(422);
    }
}
