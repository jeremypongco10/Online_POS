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
 * Stock Transfers — a draft of many lines, sent by the source branch (all
 * or nothing), received by the destination with shortages, and cancelling
 * a transfer in transit putting its stock back.
 *
 * @internal
 */
final class StockTransferFlowTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $roleId;
    private int $fromStoreId;
    private int $toStoreId;
    private string $suffix;
    /** @var array<string,int> */
    private array $products = [];
    /** Works at the source branch only. */
    private string $senderToken;
    /** Works at the destination branch only. */
    private string $receiverToken;

    protected function setUp(): void
    {
        parent::setUp();

        $this->suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "TR Co {$this->suffix}"], true);
        $this->roleId = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'TR Tester'], true);
        $this->fromStoreId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Warehouse', 'code' => "TRA-{$this->suffix}"], true);
        $this->toStoreId = (int) model(StoreModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Downtown', 'code' => "TRB-{$this->suffix}"], true);

        // name => [on hand at the source, tracked]
        foreach (['Bolt' => [10, 1], 'Nut' => [4, 1], 'Labor' => [0, 0]] as $name => [$onHand, $tracked]) {
            $id = (int) model(ProductModel::class)->insert([
                'company_id' => $this->companyId, 'sku' => "TR-{$this->suffix}-{$name}", 'name' => $name,
                'track_inventory' => $tracked, 'is_active' => 1,
            ], true);
            if ($tracked) {
                model(InventoryModel::class)->insert(['product_id' => $id, 'store_id' => $this->fromStoreId, 'quantity' => $onHand, 'reorder_level' => 0]);
            }
            $this->products[$name] = $id;
        }

        $jwt = new JwtService();
        $permissions = ['inventory.view', 'inventory.transfer'];
        $this->senderToken = $jwt->issueAccessToken($this->user('sender', $this->fromStoreId), $this->companyId, $this->roleId, $permissions);
        $this->receiverToken = $jwt->issueAccessToken($this->user('receiver', $this->toStoreId), $this->companyId, $this->roleId, $permissions);
    }

    private function user(string $name, int $storeId): int
    {
        $id = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $this->roleId, 'name' => ucfirst($name),
            'email' => "tr-{$name}-{$this->suffix}@example.com", 'username' => "tr_{$name}_{$this->suffix}", 'password' => 'Password123!', 'is_active' => 1,
        ], true);
        \Config\Database::connect()->table('user_stores')->insert(['user_id' => $id, 'store_id' => $storeId]);

        return $id;
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $storeIds = [$this->fromStoreId, $this->toStoreId];
        $db->table('stock_transfers')->where('company_id', $this->companyId)->delete();
        $db->table('audit_logs')->where('company_id', $this->companyId)->delete();
        $db->table('inventory_transactions')->whereIn('store_id', $storeIds)->delete();
        $db->table('inventory')->whereIn('store_id', $storeIds)->delete();
        $db->table('user_stores')->whereIn('store_id', $storeIds)->delete();
        $db->table('products')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('stores')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();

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

    private function onHand(string $name, int $storeId): float
    {
        $row = model(InventoryModel::class)->forProductAtStore($this->products[$name], $storeId);

        return (float) ($row->quantity ?? 0);
    }

    private function draft(array $items): array
    {
        return [
            'from_store_id' => $this->fromStoreId,
            'to_store_id' => $this->toStoreId,
            'notes' => 'Weekly restock',
            'items' => array_map(fn ($name, $qty) => ['product_id' => $this->products[$name], 'quantity' => $qty], array_keys($items), $items),
        ];
    }

    public function testDraftsAreChecked(): void
    {
        $this->as($this->senderToken)->post('/api/v1/stock-transfers', ['items' => []] + $this->draft([]))->assertStatus(422);
        $this->as($this->senderToken)->post('/api/v1/stock-transfers', $this->draft(['Labor' => 1]))->assertStatus(422); // Untracked products have no stock to move.
        $this->as($this->senderToken)->post('/api/v1/stock-transfers', ['to_store_id' => $this->fromStoreId] + $this->draft(['Bolt' => 1]))->assertStatus(422); // Same branch both ends.
        $twice = $this->draft(['Bolt' => 1]);
        $twice['items'][] = $twice['items'][0];
        $this->as($this->senderToken)->post('/api/v1/stock-transfers', $twice)->assertStatus(422);
        // The receiver doesn't work at the source, so can't send from it.
        $this->as($this->receiverToken)->post('/api/v1/stock-transfers', $this->draft(['Bolt' => 1]))->assertStatus(422);
    }

    public function testSendThenReceiveWithAShortage(): void
    {
        $created = $this->as($this->senderToken)->post('/api/v1/stock-transfers', $this->draft(['Bolt' => 12, 'Nut' => 2]));
        $created->assertStatus(201);
        $transfer = $this->data($created);
        $this->assertMatchesRegularExpression('/^TR-\d{6}$/', $transfer['reference']);
        $this->assertSame('draft', $transfer['status']);
        $this->assertSame([10.0, 4.0], array_map('floatval', array_column($transfer['items'], 'available_at_source')));
        $id = $transfer['id'];

        // The destination sees it coming, but can't send it.
        $incoming = $this->data($this->as($this->receiverToken)->get('/api/v1/stock-transfers'));
        $this->assertSame([$id], array_column($incoming, 'id'));
        $this->as($this->receiverToken)->post("/api/v1/stock-transfers/{$id}/send")->assertStatus(403);

        // 12 Bolts but only 10 on hand: the whole send is refused, nothing moves.
        $this->as($this->senderToken)->post("/api/v1/stock-transfers/{$id}/send")->assertStatus(422);
        $this->assertEqualsWithDelta(10.0, $this->onHand('Bolt', $this->fromStoreId), 0.0001);
        $this->assertEqualsWithDelta(4.0, $this->onHand('Nut', $this->fromStoreId), 0.0001);

        $this->as($this->senderToken)->put("/api/v1/stock-transfers/{$id}", $this->draft(['Bolt' => 4, 'Nut' => 2]))->assertStatus(200);
        $sent = $this->data($this->as($this->senderToken)->post("/api/v1/stock-transfers/{$id}/send"));
        $this->assertSame('in_transit', $sent['status']);
        $this->assertEqualsWithDelta(6.0, $this->onHand('Bolt', $this->fromStoreId), 0.0001);
        $this->assertEqualsWithDelta(2.0, $this->onHand('Nut', $this->fromStoreId), 0.0001);
        $this->assertEqualsWithDelta(0.0, $this->onHand('Bolt', $this->toStoreId), 0.0001, 'Nothing arrives until it is received.');
        $this->as($this->senderToken)->put("/api/v1/stock-transfers/{$id}", $this->draft(['Bolt' => 1]))->assertStatus(422);

        // Only the destination receives. 3 of the 4 Bolts arrive; Nut, left out, arrives in full.
        $this->as($this->senderToken)->post("/api/v1/stock-transfers/{$id}/receive")->assertStatus(403);
        $bolt = array_values(array_filter($sent['items'], fn ($i) => $i['product_id'] === $this->products['Bolt']))[0];
        $this->as($this->receiverToken)->post("/api/v1/stock-transfers/{$id}/receive", ['items' => [['id' => $bolt['id'], 'received_quantity' => 5]]])->assertStatus(422);
        $received = $this->data($this->as($this->receiverToken)->post("/api/v1/stock-transfers/{$id}/receive", [
            'items' => [['id' => $bolt['id'], 'received_quantity' => 3]],
            'receive_notes' => 'One box damaged',
        ]));
        $this->assertSame('received', $received['status']);
        $this->assertSame(1, $received['result']['short_lines']);
        $this->assertEqualsWithDelta(5.0, (float) $received['result']['units_received'], 0.0001);
        $this->assertEqualsWithDelta(3.0, $this->onHand('Bolt', $this->toStoreId), 0.0001);
        $this->assertEqualsWithDelta(2.0, $this->onHand('Nut', $this->toStoreId), 0.0001);
        $shortages = array_column($received['items'], 'shortage', 'product_name');
        $this->assertEqualsWithDelta(1.0, (float) $shortages['Bolt'], 0.0001);
        $this->assertEqualsWithDelta(0.0, (float) $shortages['Nut'], 0.0001);

        // 2 out at the source, 2 in at the destination, all referencing the transfer.
        $moves = \Config\Database::connect()->table('inventory_transactions')
            ->where('reference_type', 'stock_transfer')->where('reference_id', $id)->countAllResults();
        $this->assertSame(4, $moves);
        $this->as($this->receiverToken)->post("/api/v1/stock-transfers/{$id}/cancel")->assertStatus(422);
    }

    public function testCancellingInTransitReturnsTheStock(): void
    {
        $draft = $this->data($this->as($this->senderToken)->post('/api/v1/stock-transfers', $this->draft(['Nut' => 3])));
        $cancelledDraft = $this->data($this->as($this->senderToken)->post("/api/v1/stock-transfers/{$draft['id']}/cancel"));
        $this->assertSame('cancelled', $cancelledDraft['status']);
        $this->assertEqualsWithDelta(4.0, $this->onHand('Nut', $this->fromStoreId), 0.0001);

        $transfer = $this->data($this->as($this->senderToken)->post('/api/v1/stock-transfers', $this->draft(['Nut' => 3])));
        $this->as($this->senderToken)->post("/api/v1/stock-transfers/{$transfer['id']}/send")->assertStatus(200);
        $this->assertEqualsWithDelta(1.0, $this->onHand('Nut', $this->fromStoreId), 0.0001);
        $this->as($this->receiverToken)->post("/api/v1/stock-transfers/{$transfer['id']}/cancel")->assertStatus(403);

        $cancelled = $this->data($this->as($this->senderToken)->post("/api/v1/stock-transfers/{$transfer['id']}/cancel"));
        $this->assertSame('cancelled', $cancelled['status']);
        $this->assertEqualsWithDelta(4.0, $this->onHand('Nut', $this->fromStoreId), 0.0001);
        $this->as($this->receiverToken)->post("/api/v1/stock-transfers/{$transfer['id']}/receive")->assertStatus(422);
    }
}
