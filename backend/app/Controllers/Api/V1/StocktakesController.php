<?php

namespace App\Controllers\Api\V1;

use App\Controllers\Api\BaseCrudController;
use App\Models\CategoryModel;
use App\Models\InventoryModel;
use App\Models\InventoryTransactionModel;
use App\Models\ProductModel;
use App\Models\StocktakeItemModel;
use App\Models\StocktakeModel;
use App\Models\StoreModel;
use App\Models\UnitModel;
use App\Models\UserModel;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Database;
use Config\Services;

/**
 * /api/v1/stocktakes — counting a branch's stock and correcting the
 * system to match.
 *
 * Starting a stocktake lists every active, stock-tracked product in scope
 * (the whole branch, or one category and its sub-categories) as an
 * uncounted line. Lines are counted by typing a quantity or by scanning
 * (each scan adds one). Each count records the system's on-hand figure
 * at that moment, and completing applies (counted − that figure) to the
 * stock on hand by then — so sales made after an item was counted are
 * still deducted, and the branch can keep trading during the count.
 *
 * Completing posts one 'adjustment' inventory transaction per line that
 * changed, referenced to the stocktake. Uncounted lines are left alone
 * unless the caller asks for them to be set to zero.
 */
class StocktakesController extends BaseCrudController
{
    protected string $modelClass = StocktakeModel::class;
    protected array $allowedFilters = ['store_id', 'status'];
    protected array $allowedSorts = ['id', 'reference', 'created_at', 'completed_at'];
    protected array $searchableFields = ['reference', 'notes'];
    protected string $defaultSort = '-created_at';
    protected ?string $storeColumn = 'store_id';

    public function index()
    {
        $result = $this->listResource($this->applyScope(), $this->allowedFilters, $this->allowedSorts, $this->searchableFields, $this->defaultSort);

        return $this->ok($this->withNames($result['data']), '', $result['meta']);
    }

    /**
     * GET /api/v1/stocktakes/summary — the cards above the list, for the
     * same filters (store_id, status, q): how many stocktakes, and how many
     * units completed ones added and removed.
     */
    public function summary()
    {
        $scope = $this->applyScope()->select('id');
        foreach (['store_id', 'status'] as $field) {
            $value = $this->request->getGet($field);
            if ($value !== null && $value !== '') {
                $scope->where($field, $value);
            }
        }
        $search = trim((string) $this->request->getGet('q'));
        if ($search !== '') {
            $scope->groupStart()->like('reference', $search)->orLike('notes', $search)->groupEnd();
        }
        $ids = array_map('intval', $scope->findColumn('id') ?? []);

        $totals = (object) ['units_added' => 0, 'units_removed' => 0];
        if ($ids !== []) {
            $totals = Database::connect()->table('stocktake_items si')
                ->select('COALESCE(SUM(CASE WHEN si.adjusted_quantity > 0 THEN si.adjusted_quantity ELSE 0 END), 0) AS units_added, '
                    . 'COALESCE(SUM(CASE WHEN si.adjusted_quantity < 0 THEN -si.adjusted_quantity ELSE 0 END), 0) AS units_removed')
                ->join('stocktakes st', 'st.id = si.stocktake_id')
                ->where('st.status', StocktakeModel::STATUS_COMPLETED)
                ->whereIn('si.stocktake_id', $ids)
                ->get()->getFirstRow();
        }

        return $this->ok([
            'stocktakes' => count($ids),
            'units_added' => round((float) $totals->units_added, 4),
            'units_removed' => round((float) $totals->units_removed, 4),
        ]);
    }

    public function show($id = null)
    {
        $stocktake = $this->applyScope()->find($id);
        if (! $stocktake) {
            return $this->notFound();
        }

        [$stocktake] = $this->withNames([$stocktake]);

        return $this->ok($stocktake);
    }

    /**
     * GET /api/v1/stocktakes/{id}/items?filter=all|uncounted|counted|variance&q=&page=&per_page=
     * Each line with its product, unit, the stock on hand right now, and
     * (once counted) the variance against the figure recorded at count time.
     */
    public function items($id = null)
    {
        $stocktake = $this->applyScope()->find($id);
        if (! $stocktake) {
            return $this->notFound();
        }

        $builder = $this->itemQuery($stocktake);

        switch ((string) $this->request->getGet('filter')) {
            case 'uncounted':
                $builder->where('si.counted_quantity', null);
                break;
            case 'counted':
                $builder->where('si.counted_quantity IS NOT NULL', null, false);
                break;
            case 'variance':
                $builder->where('si.counted_quantity IS NOT NULL', null, false)
                    ->where('si.counted_quantity <> si.system_quantity', null, false);
                break;
        }

        $search = trim((string) $this->request->getGet('q'));
        if ($search !== '') {
            $builder->groupStart()->like('p.name', $search)->orLike('p.sku', $search)->orLike('p.barcode', $search)->groupEnd();
        }

        $perPage = max(1, min((int) ($this->request->getGet('per_page') ?? 25), 100));
        $page = max(1, (int) ($this->request->getGet('page') ?? 1));
        $total = $builder->countAllResults(false);
        $rows = $builder->orderBy('p.name', 'ASC')->get($perPage, ($page - 1) * $perPage)->getResult();

        return $this->ok(array_map([$this, 'presentItem'], $rows), '', [
            'page' => $page,
            'per_page' => $perPage,
            'total' => $total,
            'last_page' => (int) ceil($total / $perPage) ?: 1,
        ]);
    }

    /** POST /api/v1/stocktakes  body: { store_id, category_id?, notes? } */
    public function create()
    {
        $payload = $this->payload();
        $auth = Services::authContext();
        $storeId = (int) ($payload['store_id'] ?? 0);
        $categoryId = ! empty($payload['category_id']) ? (int) $payload['category_id'] : null;

        $store = $storeId > 0 ? model(StoreModel::class)->find($storeId) : null;
        if (! $store || (int) $store->company_id !== (int) $auth->companyId || ! $auth->canAccessStore($storeId)) {
            return $this->validationFail(['store_id' => 'Pick one of your branches']);
        }

        $categoryIds = null;
        if ($categoryId !== null) {
            $category = model(CategoryModel::class)->find($categoryId);
            if (! $category || (int) $category->company_id !== (int) $auth->companyId) {
                return $this->validationFail(['category_id' => 'Pick one of your categories']);
            }
            // The category and its sub-categories, matching how the catalog groups them.
            $categoryIds = array_merge([$categoryId], array_map('intval', model(CategoryModel::class)->where('parent_id', $categoryId)->findColumn('id') ?? []));
        }

        $open = $this->model->where('store_id', $storeId)->where('status', StocktakeModel::STATUS_IN_PROGRESS)->first();
        if ($open) {
            return $this->apiFail("{$open->reference} is still in progress at this branch. Complete or cancel it before starting another.", 422);
        }

        $products = model(ProductModel::class)
            ->select('id')
            ->where('company_id', $auth->companyId)
            ->where('is_active', 1)
            ->where('track_inventory', 1);
        if ($categoryIds !== null) {
            $products->whereIn('category_id', $categoryIds);
        }
        $productIds = array_map('intval', $products->findColumn('id') ?? []);

        if ($productIds === []) {
            return $this->apiFail('There are no active, stock-tracked products to count in that scope.', 422);
        }

        $db = Database::connect();
        $db->transStart();

        $stocktakeId = $this->model->insert([
            'company_id' => $auth->companyId,
            'store_id' => $storeId,
            'reference' => $this->nextReference((int) $auth->companyId),
            'status' => StocktakeModel::STATUS_IN_PROGRESS,
            'category_id' => $categoryId,
            'notes' => trim((string) ($payload['notes'] ?? '')) ?: null,
            'started_by' => $auth->userId,
        ], true);

        if ($stocktakeId === false) {
            $db->transComplete();

            return $this->validationFail($this->model->errors());
        }

        $now = date('Y-m-d H:i:s');
        foreach (array_chunk($productIds, 500) as $chunk) {
            $db->table('stocktake_items')->insertBatch(array_map(
                static fn (int $productId) => ['stocktake_id' => $stocktakeId, 'product_id' => $productId, 'created_at' => $now, 'updated_at' => $now],
                $chunk
            ));
        }

        $db->transComplete();

        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to start the cycle count', 500);
        }

        $stocktake = $this->model->find($stocktakeId);
        Services::auditLogger()->log('create', 'Cycle Count', (int) $stocktakeId, $stocktake->reference, [
            'store_id' => ['old' => null, 'new' => $storeId],
            'items' => ['old' => null, 'new' => count($productIds)],
        ]);

        [$stocktake] = $this->withNames([$stocktake]);

        return $this->created($stocktake);
    }

    /**
     * PUT /api/v1/stocktakes/{id}/items/{productId}  body: { counted_quantity: number|null }
     * Sets a line's count (null clears it). A product that isn't on the
     * list yet — found on the shelf but outside the scope, say — is added.
     */
    public function setCount($id = null, $productId = null)
    {
        $stocktake = $this->openStocktake($id);
        if ($stocktake instanceof ResponseInterface) {
            return $stocktake;
        }

        $payload = $this->payload();
        if (! array_key_exists('counted_quantity', $payload)) {
            return $this->validationFail(['counted_quantity' => 'Enter the counted quantity']);
        }
        $counted = $payload['counted_quantity'];
        if ($counted !== null && $counted !== '' && (! is_numeric($counted) || (float) $counted < 0)) {
            return $this->validationFail(['counted_quantity' => 'The count must be zero or more']);
        }

        return $this->recordCount($stocktake, (int) $productId, ($counted === null || $counted === '') ? null : (float) $counted, false);
    }

    /**
     * POST /api/v1/stocktakes/{id}/scan  body: { code, quantity? }
     * Finds the product by barcode, then SKU, and adds `quantity` (default
     * one) to its count — what a scanner gun does item by item.
     */
    public function scan($id = null)
    {
        $stocktake = $this->openStocktake($id);
        if ($stocktake instanceof ResponseInterface) {
            return $stocktake;
        }

        $payload = $this->payload();
        $code = trim((string) ($payload['code'] ?? ''));
        $quantity = (float) ($payload['quantity'] ?? 1);
        if ($code === '') {
            return $this->validationFail(['code' => 'Scan or type a barcode or SKU']);
        }
        if ($quantity <= 0) {
            return $this->validationFail(['quantity' => 'The quantity must be more than zero']);
        }

        $companyId = (int) $stocktake->company_id;
        $product = model(ProductModel::class)->where('company_id', $companyId)->where('barcode', $code)->first()
            ?? model(ProductModel::class)->where('company_id', $companyId)->where('sku', $code)->first();
        if (! $product) {
            return $this->apiFail("No product has the barcode or SKU \"{$code}\"", 404);
        }

        return $this->recordCount($stocktake, (int) $product->id, $quantity, true);
    }

    /**
     * POST /api/v1/stocktakes/{id}/complete  body: { zero_uncounted?: bool }
     * Posts the adjustments and closes the stocktake, all in one transaction.
     */
    public function complete($id = null)
    {
        $stocktake = $this->openStocktake($id);
        if ($stocktake instanceof ResponseInterface) {
            return $stocktake;
        }

        $zeroUncounted = filter_var($this->payload()['zero_uncounted'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $auth = Services::authContext();
        $itemModel = model(StocktakeItemModel::class);
        $inventoryModel = model(InventoryModel::class);
        $transactionModel = model(InventoryTransactionModel::class);
        $unitModel = model(UnitModel::class);
        $calculator = Services::inventoryCalculator();

        $items = $itemModel->where('stocktake_id', $stocktake->id)->findAll();
        if (! $zeroUncounted && ! array_filter($items, static fn ($i) => $i->counted_quantity !== null)) {
            return $this->apiFail('Nothing has been counted yet. Count at least one item, or cancel the cycle count.', 422);
        }

        $unitByProduct = [];
        $minimumByProduct = [];
        $productIds = array_map(static fn ($i) => (int) $i->product_id, $items);
        foreach (array_chunk($productIds, 500) as $chunk) {
            foreach (model(ProductModel::class)->select('id, unit_id, minimum_stock')->whereIn('id', $chunk)->findAll() as $p) {
                $unitByProduct[(int) $p->id] = $p->unit_id !== null ? (int) $p->unit_id : null;
                $minimumByProduct[(int) $p->id] = (float) ($p->minimum_stock ?? 0);
            }
        }

        $storeId = (int) $stocktake->store_id;
        $note = "Cycle count {$stocktake->reference}";
        $now = date('Y-m-d H:i:s');
        $adjustedLines = 0;
        $unitsAdded = 0.0;
        $unitsRemoved = 0.0;

        $db = Database::connect();
        $db->transStart();

        foreach ($items as $item) {
            $productId = (int) $item->product_id;
            $inventory = $inventoryModel->forProductAtStore($productId, $storeId);
            $current = (float) ($inventory->quantity ?? 0);

            if ($item->counted_quantity !== null) {
                $delta = (float) $item->counted_quantity - (float) $item->system_quantity;
            } elseif ($zeroUncounted) {
                $delta = -$current;
                $itemModel->update($item->id, ['counted_quantity' => 0, 'system_quantity' => $current, 'counted_by' => $auth->userId, 'counted_at' => $now]);
            } else {
                continue;
            }

            if (($unitByProduct[$productId] ?? null) !== null) {
                $delta = $unitModel->roundToPrecision($unitByProduct[$productId], $delta);
            }
            $itemModel->update($item->id, ['adjusted_quantity' => $delta]);

            if (round($delta, 4) == 0.0) {
                continue;
            }

            if (! $inventory) {
                $inventoryId = $inventoryModel->insert(['product_id' => $productId, 'store_id' => $storeId, 'quantity' => $delta, 'reorder_level' => $minimumByProduct[$productId] ?? 0], true);
                $balance = $delta;
            } else {
                $inventoryId = (int) $inventory->id;
                $balance = $calculator->applyDelta($current, $delta);
                $inventoryModel->update($inventoryId, ['quantity' => $balance]);
            }

            $transactionModel->insert([
                'inventory_id' => $inventoryId,
                'product_id' => $productId,
                'store_id' => $storeId,
                'type' => InventoryTransactionModel::TYPE_ADJUSTMENT,
                'quantity' => $delta,
                'balance_after' => $balance,
                'reference_type' => 'stocktake',
                'reference_id' => $stocktake->id,
                'user_id' => $auth->userId,
                'notes' => $note,
            ]);

            $adjustedLines++;
            if ($delta > 0) {
                $unitsAdded += $delta;
            } else {
                $unitsRemoved += -$delta;
            }
        }

        $this->model->update($stocktake->id, [
            'status' => StocktakeModel::STATUS_COMPLETED,
            'completed_by' => $auth->userId,
            'completed_at' => $now,
        ]);

        $db->transComplete();

        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to complete the cycle count', 500);
        }

        Services::auditLogger()->log('complete', 'Cycle Count', (int) $stocktake->id, $stocktake->reference, [
            'status' => ['old' => $stocktake->status, 'new' => StocktakeModel::STATUS_COMPLETED],
            'adjusted_lines' => ['old' => null, 'new' => $adjustedLines],
            'zero_uncounted' => ['old' => null, 'new' => $zeroUncounted],
        ]);

        [$after] = $this->withNames([$this->model->find($stocktake->id)]);
        $after->result = [
            'adjusted_lines' => $adjustedLines,
            'units_added' => round($unitsAdded, 4),
            'units_removed' => round($unitsRemoved, 4),
        ];

        return $this->ok($after, 'Cycle count completed');
    }

    /** POST /api/v1/stocktakes/{id}/cancel — in progress only; nothing is posted. */
    public function cancel($id = null)
    {
        $stocktake = $this->openStocktake($id);
        if ($stocktake instanceof ResponseInterface) {
            return $stocktake;
        }

        $this->model->update($stocktake->id, ['status' => StocktakeModel::STATUS_CANCELLED, 'cancelled_at' => date('Y-m-d H:i:s')]);

        Services::auditLogger()->log('cancel', 'Cycle Count', (int) $stocktake->id, $stocktake->reference, [
            'status' => ['old' => $stocktake->status, 'new' => StocktakeModel::STATUS_CANCELLED],
        ]);

        [$after] = $this->withNames([$this->model->find($stocktake->id)]);

        return $this->ok($after, 'Cycle count cancelled');
    }

    /** The stocktake, if the caller can see it and it is still being counted; otherwise the error response. */
    private function openStocktake($id)
    {
        $stocktake = $this->applyScope()->find($id);
        if (! $stocktake) {
            return $this->notFound();
        }
        if ($stocktake->status !== StocktakeModel::STATUS_IN_PROGRESS) {
            return $this->apiFail("This cycle count is already {$stocktake->status}", 422);
        }

        return $stocktake;
    }

    /**
     * Sets ($add = false) or adds to ($add = true) one product's count, and
     * records the stock on hand at this moment beside it.
     */
    private function recordCount(object $stocktake, int $productId, ?float $quantity, bool $add): ResponseInterface
    {
        $product = model(ProductModel::class)->where('company_id', $stocktake->company_id)->find($productId);
        if (! $product) {
            return $this->apiFail('Unknown product', 404);
        }

        $itemModel = model(StocktakeItemModel::class);
        $item = $itemModel->where('stocktake_id', $stocktake->id)->where('product_id', $productId)->first();

        if ($quantity !== null) {
            if ($add) {
                $quantity += (float) ($item->counted_quantity ?? 0);
            }
            if ($product->unit_id !== null) {
                $quantity = model(UnitModel::class)->roundToPrecision((int) $product->unit_id, $quantity);
            }
        }

        $inventory = model(InventoryModel::class)->forProductAtStore($productId, (int) $stocktake->store_id);
        $fields = $quantity === null
            ? ['counted_quantity' => null, 'system_quantity' => null, 'counted_by' => null, 'counted_at' => null]
            : [
                'counted_quantity' => $quantity,
                'system_quantity' => (float) ($inventory->quantity ?? 0),
                'counted_by' => Services::authContext()->userId,
                'counted_at' => date('Y-m-d H:i:s'),
            ];

        if ($item) {
            $itemModel->update($item->id, $fields);
        } else {
            $itemModel->insert(['stocktake_id' => $stocktake->id, 'product_id' => $productId, ...$fields]);
        }

        $row = $this->itemQuery($stocktake)->where('si.product_id', $productId)->get()->getFirstRow();

        return $this->ok($this->presentItem($row), $item ? 'Count saved' : "{$product->name} added to the count");
    }

    /** Lines joined to their product, unit and the branch's current stock. */
    private function itemQuery(object $stocktake)
    {
        $storeId = (int) $stocktake->store_id;

        return Database::connect()->table('stocktake_items si')
            ->select('si.id, si.product_id, si.counted_quantity, si.system_quantity, si.adjusted_quantity, si.counted_at, '
                . 'p.name AS product_name, p.sku AS product_sku, p.barcode AS product_barcode, '
                . 'u.abbreviation AS unit_abbreviation, u.decimal_places AS unit_decimal_places, inv.quantity AS current_quantity')
            ->join('products p', 'p.id = si.product_id')
            ->join('units u', 'u.id = p.unit_id', 'left')
            ->join('inventory inv', "inv.product_id = si.product_id AND inv.store_id = {$storeId}", 'left')
            ->where('si.stocktake_id', $stocktake->id);
    }

    private function presentItem(object $row): object
    {
        $row->id = (int) $row->id;
        $row->product_id = (int) $row->product_id;
        $row->current_quantity = $row->current_quantity ?? '0';
        $row->unit_decimal_places = $row->unit_decimal_places !== null ? (int) $row->unit_decimal_places : 0;
        $row->variance = $row->counted_quantity !== null
            ? round((float) $row->counted_quantity - (float) $row->system_quantity, 4)
            : null;

        return $row;
    }

    /** CC-000001, … one sequence per company — see QuotationsController::nextQuoteNumber for why this isn't in invoice_sequences. */
    private function nextReference(int $companyId): string
    {
        $db = Database::connect();
        if ($db->DBDriver === 'MySQLi') {
            $db->query('SELECT id FROM companies WHERE id = ? FOR UPDATE', [$companyId]);
        }

        $last = $db->table('stocktakes')
            ->selectMax('reference', 'last_reference')
            ->where('company_id', $companyId)
            ->like('reference', 'CC-', 'after')
            ->get()->getFirstRow();
        $next = $last && $last->last_reference ? ((int) substr($last->last_reference, 3)) + 1 : 1;

        return 'CC-' . str_pad((string) $next, 6, '0', STR_PAD_LEFT);
    }

    /** Adds store/category/people names and the counting progress to each row. */
    private function withNames(array $rows): array
    {
        if ($rows === []) {
            return $rows;
        }

        $ids = array_map(static fn ($r) => (int) $r->id, $rows);
        $stores = [];
        foreach (model(StoreModel::class)->whereIn('id', array_unique(array_map(static fn ($r) => (int) $r->store_id, $rows)))->findAll() as $s) {
            $stores[(int) $s->id] = $s->name;
        }
        $categoryIds = array_values(array_filter(array_unique(array_map(static fn ($r) => (int) $r->category_id, $rows))));
        $categories = [];
        if ($categoryIds !== []) {
            foreach (model(CategoryModel::class)->whereIn('id', $categoryIds)->findAll() as $c) {
                $categories[(int) $c->id] = $c->name;
            }
        }
        $userIds = array_values(array_filter(array_unique(array_merge(
            array_map(static fn ($r) => (int) $r->started_by, $rows),
            array_map(static fn ($r) => (int) $r->completed_by, $rows)
        ))));
        $users = [];
        if ($userIds !== []) {
            foreach (model(UserModel::class)->whereIn('id', $userIds)->findAll() as $u) {
                $users[(int) $u->id] = $u->name;
            }
        }

        $progress = [];
        $stats = Database::connect()->table('stocktake_items')
            ->select('stocktake_id, COUNT(*) AS total_items, '
                . 'SUM(CASE WHEN counted_quantity IS NOT NULL THEN 1 ELSE 0 END) AS counted_items, '
                . 'SUM(CASE WHEN counted_quantity IS NOT NULL AND counted_quantity <> system_quantity THEN 1 ELSE 0 END) AS variance_items, '
                . 'SUM(CASE WHEN counted_quantity > system_quantity THEN counted_quantity - system_quantity ELSE 0 END) AS units_over, '
                . 'SUM(CASE WHEN counted_quantity < system_quantity THEN system_quantity - counted_quantity ELSE 0 END) AS units_short')
            ->whereIn('stocktake_id', $ids)
            ->groupBy('stocktake_id')
            ->get()->getResult();
        foreach ($stats as $s) {
            $progress[(int) $s->stocktake_id] = $s;
        }

        foreach ($rows as $row) {
            $p = $progress[(int) $row->id] ?? null;
            $row->store_name = $stores[(int) $row->store_id] ?? null;
            $row->category_name = $row->category_id ? ($categories[(int) $row->category_id] ?? null) : null;
            $row->started_by_name = $users[(int) $row->started_by] ?? null;
            $row->completed_by_name = $row->completed_by ? ($users[(int) $row->completed_by] ?? null) : null;
            $row->total_items = (int) ($p->total_items ?? 0);
            $row->counted_items = (int) ($p->counted_items ?? 0);
            $row->variance_items = (int) ($p->variance_items ?? 0);
            // Counted against the system figure at count time — what completing posts (or posted).
            $row->units_over = round((float) ($p->units_over ?? 0), 4);
            $row->units_short = round((float) ($p->units_short ?? 0), 4);
        }

        return $rows;
    }
}
