<?php

namespace App\Controllers\Api\V1;

use App\Controllers\Api\BaseCrudController;
use App\Models\BinLocationModel;
use App\Models\InventoryModel;
use App\Models\InventoryTransactionModel;
use App\Models\PhysicalInventoryBinModel;
use App\Models\PhysicalInventoryLineModel;
use App\Models\PhysicalInventoryModel;
use App\Models\ProductModel;
use App\Models\StoreModel;
use App\Models\UnitModel;
use App\Models\UserModel;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Database;
use Config\Services;

/**
 * /api/v1/physical-inventories — a full count of a branch, bin by bin,
 * kept as an inventory of its own (see CreatePhysicalInventory).
 *
 * Starting a count copies the branch's stock of every active, tracked
 * product into physical_inventory_stock. While counting, the count lives
 * apart from the POS: sales, receipts and adjustments don't change that
 * copy, and nothing flows back. Completing is the one step that does —
 * it updates the branch's stock on hand from the count (see complete()).
 *
 * Counting: a counter scans a bin's label to open it, scans each item and
 * enters how many (each entry is a numbered line), then closes the bin.
 * While the bin is open they can fix or strike out their own lines. Once
 * it is closed only an auditor (inventory.adjust) can touch it: their
 * correction goes in audited_quantity beside the counted figure, which is
 * kept; they can add a missed line or strike one out, and reopen the bin.
 *
 * An item's count is the sum of its lines across the bins that are active
 * — a line counts as its audited quantity if it has one, else as counted,
 * and a struck-out line as nothing.
 */
class PhysicalInventoriesController extends BaseCrudController
{
    protected string $modelClass = PhysicalInventoryModel::class;
    protected array $allowedFilters = ['store_id', 'status'];
    protected array $allowedSorts = ['id', 'reference', 'created_at', 'completed_at'];
    protected array $searchableFields = ['reference', 'notes'];
    protected string $defaultSort = '-created_at';
    protected ?string $storeColumn = 'store_id';

    /** What one line contributes to its item's count. */
    private const LINE_QTY = 'CASE WHEN l.is_removed = 1 THEN 0 ELSE COALESCE(l.audited_quantity, l.counted_quantity, 0) END';

    public function index()
    {
        $result = $this->listResource($this->applyScope(), $this->allowedFilters, $this->allowedSorts, $this->searchableFields, $this->defaultSort);

        return $this->ok($this->withNames($result['data']), '', $result['meta']);
    }

    public function show($id = null)
    {
        $count = $this->applyScope()->find($id);
        if (! $count) {
            return $this->notFound();
        }
        [$count] = $this->withNames([$count]);

        return $this->ok($count);
    }

    /** POST /api/v1/physical-inventories  body: { store_id, notes? } */
    public function create()
    {
        $payload = $this->payload();
        $auth = Services::authContext();
        $storeId = (int) ($payload['store_id'] ?? 0);

        $store = $storeId > 0 ? model(StoreModel::class)->find($storeId) : null;
        if (! $store || (int) $store->company_id !== (int) $auth->companyId || ! $auth->canAccessStore($storeId)) {
            return $this->validationFail(['store_id' => 'Pick one of your branches']);
        }
        $notes = trim((string) ($payload['notes'] ?? '')) ?: null;
        if ($notes !== null && mb_strlen($notes) > 255) {
            return $this->validationFail(['notes' => 'Keep the notes to 255 characters']);
        }

        $open = $this->model->where('store_id', $storeId)->where('status', PhysicalInventoryModel::STATUS_IN_PROGRESS)->first();
        if ($open) {
            return $this->apiFail("{$open->reference} is still in progress at this branch. Complete or cancel it before starting another.", 422);
        }
        if (! model(BinLocationModel::class)->where('store_id', $storeId)->where('is_active', 1)->first()) {
            return $this->apiFail('This branch has no active bin locations yet. Add them under Bin Locations first.', 422);
        }

        $db = Database::connect();
        // The stock copy: every active, tracked product, at what the branch
        // has of it right now (0 if it never had any) and what it cost.
        $stock = $db->table('products p')
            ->select('p.id AS product_id, COALESCE(inv.quantity, 0) AS quantity, spp.cost_price AS unit_cost', false)
            ->join('inventory inv', "inv.product_id = p.id AND inv.store_id = {$storeId}", 'left')
            ->join('store_product_prices spp', "spp.product_id = p.id AND spp.store_id = {$storeId}", 'left')
            ->where('p.company_id', $auth->companyId)
            ->where('p.is_active', 1)
            ->where('p.track_inventory', 1)
            ->get()->getResultArray();

        $db->transStart();
        $countId = $this->model->insert([
            'company_id' => $auth->companyId,
            'store_id' => $storeId,
            'reference' => $this->nextReference((int) $auth->companyId),
            'status' => PhysicalInventoryModel::STATUS_IN_PROGRESS,
            'notes' => $notes,
            'started_by' => $auth->userId,
        ], true);
        if ($countId === false) {
            $db->transComplete();

            return $this->validationFail($this->model->errors());
        }
        foreach (array_chunk($stock, 500) as $chunk) {
            $db->table('physical_inventory_stock')->insertBatch(array_map(static fn (array $s) => [
                'physical_inventory_id' => $countId,
                'product_id' => (int) $s['product_id'],
                'quantity' => $s['quantity'],
                'unit_cost' => $s['unit_cost'],
            ], $chunk));
        }
        $db->transComplete();
        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to start the physical inventory', 500);
        }

        $count = $this->model->find($countId);
        Services::auditLogger()->log('create', 'Physical Inventory', (int) $countId, $count->reference, [
            'store_id' => ['old' => null, 'new' => $storeId],
            'products' => ['old' => null, 'new' => count($stock)],
        ]);
        [$count] = $this->withNames([$count]);

        return $this->created($count);
    }

    /**
     * GET /api/v1/physical-inventories/{id}/bins — monitoring: every bin at
     * the branch with where it stands in this count (not_started, open,
     * closed, or excluded), its lines, units and distinct items, and who
     * opened and closed it.
     */
    public function bins($id = null)
    {
        $count = $this->applyScope()->find($id);
        if (! $count) {
            return $this->notFound();
        }

        $db = Database::connect();
        $stats = [];
        foreach ($db->table('physical_inventory_lines l')
            ->select('l.count_bin_id, SUM(CASE WHEN l.is_removed = 1 THEN 0 ELSE 1 END) AS line_count, SUM(' . self::LINE_QTY . ') AS units, '
                . 'COUNT(DISTINCT CASE WHEN l.is_removed = 1 THEN NULL ELSE l.product_id END) AS items, '
                . 'SUM(CASE WHEN l.audited_quantity IS NOT NULL OR l.counted_quantity IS NULL OR l.is_removed = 1 THEN 1 ELSE 0 END) AS audited_lines', false)
            ->where('l.physical_inventory_id', $count->id)
            ->groupBy('l.count_bin_id')->get()->getResult() as $s) {
            $stats[(int) $s->count_bin_id] = $s;
        }

        $rows = $db->table('bin_locations b')
            ->select('b.id AS bin_location_id, b.code, b.description, b.is_active, b.remarks, '
                . 'cb.id AS count_bin_id, cb.status, cb.opened_by, cb.opened_at, cb.closed_by, cb.closed_at, cb.reopened_at')
            ->join('physical_inventory_bins cb', "cb.bin_location_id = b.id AND cb.physical_inventory_id = {$count->id}", 'left')
            ->where('b.store_id', $count->store_id)
            // An excluded bin that was never counted here isn't part of this count at all.
            ->groupStart()->where('b.is_active', 1)->orWhere('cb.id IS NOT NULL', null, false)->groupEnd()
            ->orderBy('b.code', 'ASC')
            ->get()->getResult();

        $names = $this->userNames(array_merge(array_column($rows, 'opened_by'), array_column($rows, 'closed_by')));
        $out = [];
        foreach ($rows as $r) {
            $s = $r->count_bin_id !== null ? ($stats[(int) $r->count_bin_id] ?? null) : null;
            $out[] = [
                'bin_location_id' => (int) $r->bin_location_id,
                'count_bin_id' => $r->count_bin_id !== null ? (int) $r->count_bin_id : null,
                'code' => $r->code,
                'description' => $r->description,
                'is_active' => (int) $r->is_active === 1,
                'remarks' => $r->remarks,
                'status' => (int) $r->is_active !== 1 ? 'excluded' : ($r->status ?? 'not_started'),
                'lines' => (int) ($s->line_count ?? 0),
                'units' => round((float) ($s->units ?? 0), 4),
                'items' => (int) ($s->items ?? 0),
                'audited_lines' => (int) ($s->audited_lines ?? 0),
                'opened_by_name' => $names[(int) $r->opened_by] ?? null,
                'opened_at' => $r->opened_at,
                'closed_by_name' => $names[(int) $r->closed_by] ?? null,
                'closed_at' => $r->closed_at,
                'reopened_at' => $r->reopened_at,
            ];
        }

        return $this->ok($out);
    }

    /**
     * POST /api/v1/physical-inventories/{id}/bins/open  body: { code }
     * The scanned bin label: opens the bin for counting, or carries on
     * with it if it is already open. A closed bin needs a supervisor to
     * reopen it; an inactive one isn't counted at all.
     */
    public function openBin($id = null)
    {
        $count = $this->inProgress($id);
        if ($count instanceof ResponseInterface) {
            return $count;
        }
        $code = BinLocationsController::normalizeCode((string) ($this->payload()['code'] ?? ''));
        if ($code === '') {
            return $this->validationFail(['code' => 'Scan or type the bin code']);
        }

        $bin = model(BinLocationModel::class)->where('store_id', $count->store_id)->where('code', $code)->first();
        if (! $bin) {
            return $this->apiFail("There is no bin {$code} at this branch", 404);
        }
        if ((int) $bin->is_active !== 1) {
            return $this->apiFail("Bin {$code} is excluded from counting" . ($bin->remarks ? " ({$bin->remarks})" : ''), 422);
        }

        $binModel = model(PhysicalInventoryBinModel::class);
        $countBin = $binModel->where('physical_inventory_id', $count->id)->where('bin_location_id', $bin->id)->first();
        if ($countBin && $countBin->status === PhysicalInventoryBinModel::STATUS_CLOSED) {
            return $this->apiFail("Bin {$code} is already closed. Ask a supervisor to reopen it if it needs counting again.", 422);
        }
        if (! $countBin) {
            $countBinId = $binModel->insert([
                'physical_inventory_id' => $count->id,
                'bin_location_id' => $bin->id,
                'status' => PhysicalInventoryBinModel::STATUS_OPEN,
                'opened_by' => Services::authContext()->userId,
                'opened_at' => date('Y-m-d H:i:s'),
            ], true);
            $countBin = $binModel->find($countBinId);
        }

        return $this->ok($this->binDetail($count, $countBin), "Bin {$code} open");
    }

    /** GET /api/v1/physical-inventories/{id}/bins/{countBinId} — one bin's count sheet. */
    public function showBin($id = null, $countBinId = null)
    {
        [$count, $countBin] = $this->countAndBin($id, $countBinId);
        if ($count instanceof ResponseInterface) {
            return $count;
        }

        return $this->ok($this->binDetail($count, $countBin));
    }

    /**
     * POST /api/v1/physical-inventories/{id}/bins/{countBinId}/lines  body: { code, quantity }
     * A new numbered line: the product by barcode, then SKU. On an open bin
     * it is the counter's count; on a closed bin only an auditor may add
     * one, and it goes in as their audited figure (nothing was counted).
     */
    public function addLine($id = null, $countBinId = null)
    {
        [$count, $countBin] = $this->countAndBin($id, $countBinId, true);
        if ($count instanceof ResponseInterface) {
            return $count;
        }
        $closed = $countBin->status === PhysicalInventoryBinModel::STATUS_CLOSED;
        if ($closed && ! $this->isAuditor()) {
            return $this->forbidden('This bin is closed. Only a supervisor can add to it.');
        }

        $payload = $this->payload();
        $code = trim((string) ($payload['code'] ?? ''));
        if ($code === '') {
            return $this->validationFail(['code' => 'Scan or type a barcode or SKU']);
        }
        $quantity = $payload['quantity'] ?? null;
        if (! is_numeric($quantity) || (float) $quantity <= 0) {
            return $this->validationFail(['quantity' => 'Enter a quantity above zero']);
        }

        $companyId = (int) $count->company_id;
        $product = model(ProductModel::class)->where('company_id', $companyId)->where('barcode', $code)->first()
            ?? model(ProductModel::class)->where('company_id', $companyId)->where('sku', $code)->first();
        if (! $product) {
            return $this->apiFail("No product has the barcode or SKU \"{$code}\"", 404);
        }
        $quantity = $this->rounded($product, (float) $quantity);

        $lineModel = model(PhysicalInventoryLineModel::class);
        $last = Database::connect()->table('physical_inventory_lines')->selectMax('line_no')->where('count_bin_id', $countBin->id)->get()->getFirstRow();
        $now = date('Y-m-d H:i:s');
        $userId = Services::authContext()->userId;
        $lineModel->insert([
            'physical_inventory_id' => $count->id,
            'count_bin_id' => $countBin->id,
            'line_no' => ((int) ($last->line_no ?? 0)) + 1,
            'product_id' => $product->id,
            'counted_quantity' => $closed ? null : $quantity,
            'audited_quantity' => $closed ? $quantity : null,
            'counted_by' => $closed ? null : $userId,
            'counted_at' => $closed ? null : $now,
            'audited_by' => $closed ? $userId : null,
            'audited_at' => $closed ? $now : null,
        ]);

        return $this->ok($this->binDetail($count, $countBin), "{$product->name} × " . self::qty($quantity) . ' added');
    }

    /**
     * PUT /api/v1/physical-inventories/{id}/lines/{lineId}  body: { quantity }
     * On an open bin: corrects the counted quantity. On a closed bin
     * (auditors only): sets the audited quantity beside it — null takes
     * the correction back off, leaving the counted figure.
     */
    public function updateLine($id = null, $lineId = null)
    {
        [$count, $countBin, $line] = $this->countBinLine($id, $lineId);
        if ($count instanceof ResponseInterface) {
            return $count;
        }
        $closed = $countBin->status === PhysicalInventoryBinModel::STATUS_CLOSED;
        if ($closed && ! $this->isAuditor()) {
            return $this->forbidden('This bin is closed. Only a supervisor can correct it.');
        }

        $payload = $this->payload();
        $quantity = $payload['quantity'] ?? null;
        $clear = $quantity === null || $quantity === '';
        if (! $clear && (! is_numeric($quantity) || (float) $quantity < 0)) {
            return $this->validationFail(['quantity' => 'Enter zero or more']);
        }
        $product = model(ProductModel::class)->find($line->product_id);
        $value = $clear ? null : $this->rounded($product, (float) $quantity);
        $now = date('Y-m-d H:i:s');
        $userId = Services::authContext()->userId;

        if (! $closed) {
            if ($value === null || $value <= 0) {
                return $this->validationFail(['quantity' => 'Enter a quantity above zero, or remove the line']);
            }
            model(PhysicalInventoryLineModel::class)->update($line->id, ['counted_quantity' => $value, 'counted_by' => $userId, 'counted_at' => $now]);
        } else {
            if ($value === null && $line->counted_quantity === null) {
                return $this->validationFail(['quantity' => 'This line was added in the audit. Remove it instead.']);
            }
            model(PhysicalInventoryLineModel::class)->update($line->id, [
                'audited_quantity' => $value,
                'audited_by' => $value === null ? null : $userId,
                'audited_at' => $value === null ? null : $now,
            ]);
            Services::auditLogger()->log('audit', 'Physical Inventory', (int) $count->id, $count->reference, [
                'line' => ['old' => null, 'new' => "{$this->binCode($countBin)} #{$line->line_no}"],
                'quantity' => ['old' => $line->audited_quantity ?? $line->counted_quantity, 'new' => $value ?? $line->counted_quantity],
            ]);
        }

        return $this->ok($this->binDetail($count, $countBin), 'Line updated');
    }

    /** DELETE /api/v1/physical-inventories/{id}/lines/{lineId} — strikes a line out (kept, counted as nothing). */
    public function removeLine($id = null, $lineId = null)
    {
        return $this->setRemoved($id, $lineId, true);
    }

    /** POST /api/v1/physical-inventories/{id}/lines/{lineId}/restore — undoes a strike-out. */
    public function restoreLine($id = null, $lineId = null)
    {
        return $this->setRemoved($id, $lineId, false);
    }

    /** POST /api/v1/physical-inventories/{id}/bins/{countBinId}/close */
    public function closeBin($id = null, $countBinId = null)
    {
        [$count, $countBin] = $this->countAndBin($id, $countBinId, true);
        if ($count instanceof ResponseInterface) {
            return $count;
        }
        if ($countBin->status === PhysicalInventoryBinModel::STATUS_CLOSED) {
            return $this->apiFail('This bin is already closed', 422);
        }

        model(PhysicalInventoryBinModel::class)->update($countBin->id, [
            'status' => PhysicalInventoryBinModel::STATUS_CLOSED,
            'closed_by' => Services::authContext()->userId,
            'closed_at' => date('Y-m-d H:i:s'),
        ]);
        $countBin = model(PhysicalInventoryBinModel::class)->find($countBin->id);

        return $this->ok($this->binDetail($count, $countBin), "Bin {$this->binCode($countBin)} closed");
    }

    /** POST /api/v1/physical-inventories/{id}/bins/{countBinId}/reopen — supervisors only (route filter). */
    public function reopenBin($id = null, $countBinId = null)
    {
        [$count, $countBin] = $this->countAndBin($id, $countBinId, true);
        if ($count instanceof ResponseInterface) {
            return $count;
        }
        if ($countBin->status !== PhysicalInventoryBinModel::STATUS_CLOSED) {
            return $this->apiFail('This bin is still open', 422);
        }

        model(PhysicalInventoryBinModel::class)->update($countBin->id, [
            'status' => PhysicalInventoryBinModel::STATUS_OPEN,
            'reopened_by' => Services::authContext()->userId,
            'reopened_at' => date('Y-m-d H:i:s'),
        ]);
        $countBin = model(PhysicalInventoryBinModel::class)->find($countBin->id);
        Services::auditLogger()->log('reopen', 'Physical Inventory', (int) $count->id, $count->reference, [
            'bin' => ['old' => 'closed', 'new' => $this->binCode($countBin) . ' reopened'],
        ]);

        return $this->ok($this->binDetail($count, $countBin), "Bin {$this->binCode($countBin)} reopened");
    }

    /**
     * GET /api/v1/physical-inventories/{id}/variance
     *
     * Per product: its stock in the copy taken at the start, what was
     * counted across the active bins, and the difference — in units and,
     * at the cost copied with it, in value. Products with no stock in the
     * copy that nobody found are left out; everything else is listed, with
     * `found_in` naming the bins it turned up in.
     */
    public function variance($id = null)
    {
        $count = $this->applyScope()->find($id);
        if (! $count) {
            return $this->notFound();
        }
        $db = Database::connect();

        $counted = [];
        foreach ($db->table('physical_inventory_lines l')
            ->select('l.product_id, SUM(' . self::LINE_QTY . ') AS counted, COUNT(*) AS line_count', false)
            ->join('physical_inventory_bins cb', 'cb.id = l.count_bin_id')
            ->join('bin_locations b', 'b.id = cb.bin_location_id')
            ->where('l.physical_inventory_id', $count->id)
            ->where('b.is_active', 1)
            ->groupBy('l.product_id')->get()->getResult() as $c) {
            $counted[(int) $c->product_id] = (float) $c->counted;
        }
        $foundIn = [];
        foreach ($db->table('physical_inventory_lines l')
            ->select('l.product_id, b.code')->distinct()
            ->join('physical_inventory_bins cb', 'cb.id = l.count_bin_id')
            ->join('bin_locations b', 'b.id = cb.bin_location_id')
            ->where('l.physical_inventory_id', $count->id)
            ->where('l.is_removed', 0)
            ->where('b.is_active', 1)
            ->orderBy('b.code', 'ASC')->get()->getResult() as $f) {
            $foundIn[(int) $f->product_id][] = $f->code;
        }

        $system = [];
        foreach ($db->table('physical_inventory_stock')->where('physical_inventory_id', $count->id)->get()->getResult() as $s) {
            $system[(int) $s->product_id] = ['quantity' => (float) $s->quantity, 'cost' => $s->unit_cost !== null ? (float) $s->unit_cost : null];
        }

        $productIds = array_values(array_unique(array_merge(
            array_keys($counted),
            array_keys(array_filter($system, static fn ($s) => abs($s['quantity']) > 0.00001))
        )));
        $products = [];
        foreach (array_chunk($productIds, 500) as $chunk) {
            foreach ($db->table('products p')
                ->select('p.id, p.name, p.sku, p.barcode, u.abbreviation AS unit, spp.cost_price')
                ->join('units u', 'u.id = p.unit_id', 'left')
                ->join('store_product_prices spp', "spp.product_id = p.id AND spp.store_id = {$count->store_id}", 'left')
                ->whereIn('p.id', $chunk)->get()->getResult() as $p) {
                $products[(int) $p->id] = $p;
            }
        }

        $rows = [];
        foreach ($productIds as $productId) {
            $p = $products[$productId] ?? null;
            if (! $p) {
                continue;
            }
            $systemQty = $system[$productId]['quantity'] ?? 0.0;
            // A product not in the copy (inactive or untracked when the
            // count began) is valued at its cost now.
            $cost = $system[$productId]['cost'] ?? ($p->cost_price !== null ? (float) $p->cost_price : null);
            $countedQty = $counted[$productId] ?? 0.0;
            $diff = round($countedQty - $systemQty, 4);
            $rows[] = [
                'product_id' => $productId,
                'product_name' => $p->name,
                'sku' => $p->sku,
                'barcode' => $p->barcode,
                'unit' => $p->unit,
                'system_quantity' => round($systemQty, 4),
                'counted_quantity' => round($countedQty, 4),
                'variance' => $diff,
                'unit_cost' => $cost,
                'system_value' => $cost !== null ? round($systemQty * $cost, 2) : null,
                'counted_value' => $cost !== null ? round($countedQty * $cost, 2) : null,
                'variance_value' => $cost !== null ? round($diff * $cost, 2) : null,
                'status' => ! isset($counted[$productId]) ? 'not_found' : (abs($diff) < 0.00005 ? 'match' : ($diff > 0 ? 'over' : 'short')),
                'found_in' => $foundIn[$productId] ?? [],
            ];
        }
        usort($rows, static fn ($a, $b) => strcasecmp((string) $a['product_name'], (string) $b['product_name']));

        return $this->ok($rows);
    }

    /**
     * POST /api/v1/physical-inventories/{id}/complete — locks the count and
     * updates the branch's stock on hand from it, as one transaction.
     *
     * Each item found moves by its variance (counted − the copy taken when
     * the count started), applied to today's stock — the same rule as
     * Cycle Count, so a sale rung up while the count ran isn't undone.
     * An item the copy had stock of that nobody found in any active bin is
     * set to 0: a physical inventory counts the whole branch. Each change
     * is an inventory adjustment referencing the count.
     */
    public function complete($id = null)
    {
        $count = $this->inProgress($id);
        if ($count instanceof ResponseInterface) {
            return $count;
        }
        $open = Database::connect()->table('physical_inventory_bins cb')
            ->select('b.code')->join('bin_locations b', 'b.id = cb.bin_location_id')
            ->where('cb.physical_inventory_id', $count->id)->where('cb.status', PhysicalInventoryBinModel::STATUS_OPEN)
            ->orderBy('b.code')->get()->getResultArray();
        if ($open !== []) {
            $codes = array_column($open, 'code');

            return $this->apiFail('Close every bin first. Still open: ' . implode(', ', array_slice($codes, 0, 10)) . (count($codes) > 10 ? ' …' : ''), 422);
        }

        $db = Database::connect();
        $counted = [];
        foreach ($db->table('physical_inventory_lines l')
            ->select('l.product_id, SUM(' . self::LINE_QTY . ') AS counted', false)
            ->join('physical_inventory_bins cb', 'cb.id = l.count_bin_id')
            ->join('bin_locations b', 'b.id = cb.bin_location_id')
            ->where('l.physical_inventory_id', $count->id)
            ->where('b.is_active', 1)
            ->groupBy('l.product_id')->get()->getResult() as $c) {
            $counted[(int) $c->product_id] = (float) $c->counted;
        }
        $copied = [];
        foreach ($db->table('physical_inventory_stock')->where('physical_inventory_id', $count->id)->get()->getResult() as $s) {
            $copied[(int) $s->product_id] = (float) $s->quantity;
        }
        $productIds = array_values(array_unique(array_merge(
            array_keys($counted),
            array_keys(array_filter($copied, static fn ($q) => abs($q) > 0.00001))
        )));

        // Only stock-tracked products have a stock on hand to correct.
        $products = [];
        foreach (array_chunk($productIds, 500) as $chunk) {
            foreach (model(ProductModel::class)->select('id, unit_id, minimum_stock, track_inventory')->whereIn('id', $chunk)->findAll() as $p) {
                if ((int) $p->track_inventory === 1) {
                    $products[(int) $p->id] = $p;
                }
            }
        }

        $auth = Services::authContext();
        $storeId = (int) $count->store_id;
        $inventoryModel = model(InventoryModel::class);
        $transactionModel = model(InventoryTransactionModel::class);
        $unitModel = model(UnitModel::class);
        $calculator = Services::inventoryCalculator();
        $note = "Physical inventory {$count->reference}";
        $adjusted = 0;
        $unitsAdded = 0.0;
        $unitsRemoved = 0.0;

        $db->transStart();
        foreach ($productIds as $productId) {
            $product = $products[$productId] ?? null;
            if (! $product) {
                continue;
            }
            $inventory = $inventoryModel->forProductAtStore($productId, $storeId);
            $current = (float) ($inventory->quantity ?? 0);
            // Found: move by the variance. Not found anywhere: to 0.
            $delta = isset($counted[$productId])
                ? $counted[$productId] - ($copied[$productId] ?? 0.0)
                : -$current;
            if ($product->unit_id !== null) {
                $delta = $unitModel->roundToPrecision((int) $product->unit_id, $delta);
            }
            if (round($delta, 4) == 0.0) {
                continue;
            }

            if (! $inventory) {
                $inventoryId = $inventoryModel->insert(['product_id' => $productId, 'store_id' => $storeId, 'quantity' => $delta, 'reorder_level' => (float) ($product->minimum_stock ?? 0)], true);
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
                'reference_type' => 'physical_inventory',
                'reference_id' => $count->id,
                'user_id' => $auth->userId,
                'notes' => $note,
            ]);

            $adjusted++;
            if ($delta > 0) {
                $unitsAdded += $delta;
            } else {
                $unitsRemoved += -$delta;
            }
        }

        $this->model->update($count->id, [
            'status' => PhysicalInventoryModel::STATUS_COMPLETED,
            'completed_by' => $auth->userId,
            'completed_at' => date('Y-m-d H:i:s'),
        ]);
        $db->transComplete();
        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to complete the physical inventory', 500);
        }

        Services::auditLogger()->log('complete', 'Physical Inventory', (int) $count->id, $count->reference, [
            'status' => ['old' => $count->status, 'new' => PhysicalInventoryModel::STATUS_COMPLETED],
            'adjusted_items' => ['old' => null, 'new' => $adjusted],
        ]);
        [$after] = $this->withNames([$this->model->find($count->id)]);
        $after->result = [
            'adjusted_items' => $adjusted,
            'units_added' => round($unitsAdded, 4),
            'units_removed' => round($unitsRemoved, 4),
        ];

        return $this->ok($after, 'Physical inventory completed and stock on hand updated');
    }

    /** POST /api/v1/physical-inventories/{id}/cancel */
    public function cancel($id = null)
    {
        $count = $this->inProgress($id);
        if ($count instanceof ResponseInterface) {
            return $count;
        }
        $this->model->update($count->id, ['status' => PhysicalInventoryModel::STATUS_CANCELLED, 'cancelled_at' => date('Y-m-d H:i:s')]);
        Services::auditLogger()->log('cancel', 'Physical Inventory', (int) $count->id, $count->reference, [
            'status' => ['old' => $count->status, 'new' => PhysicalInventoryModel::STATUS_CANCELLED],
        ]);
        [$after] = $this->withNames([$this->model->find($count->id)]);

        return $this->ok($after, 'Physical inventory cancelled');
    }

    // ── helpers ──────────────────────────────────────────────────────────

    private function isAuditor(): bool
    {
        return Services::authContext()->hasPermission('inventory.adjust');
    }

    /** The count, if visible and still in progress; else the error response. */
    private function inProgress($id)
    {
        $count = $this->applyScope()->find($id);
        if (! $count) {
            return $this->notFound();
        }
        if ($count->status !== PhysicalInventoryModel::STATUS_IN_PROGRESS) {
            return $this->apiFail("This physical inventory is already {$count->status}", 422);
        }

        return $count;
    }

    /** [count, countBin] or [errorResponse, null]. $forWrite needs the count still in progress. */
    private function countAndBin($id, $countBinId, bool $forWrite = false): array
    {
        $count = $forWrite ? $this->inProgress($id) : $this->applyScope()->find($id);
        if ($count === null) {
            return [$this->notFound(), null];
        }
        if ($count instanceof ResponseInterface) {
            return [$count, null];
        }
        $countBin = model(PhysicalInventoryBinModel::class)->where('physical_inventory_id', $count->id)->find($countBinId);
        if (! $countBin) {
            return [$this->notFound('Bin not found in this count'), null];
        }

        return [$count, $countBin];
    }

    /** [count, countBin, line] or [errorResponse, null, null]. Always for a write. */
    private function countBinLine($id, $lineId): array
    {
        $count = $this->inProgress($id);
        if ($count instanceof ResponseInterface) {
            return [$count, null, null];
        }
        $line = model(PhysicalInventoryLineModel::class)->where('physical_inventory_id', $count->id)->find($lineId);
        if (! $line) {
            return [$this->notFound('Line not found in this count'), null, null];
        }
        $countBin = model(PhysicalInventoryBinModel::class)->find($line->count_bin_id);

        return [$count, $countBin, $line];
    }

    private function setRemoved($id, $lineId, bool $removed): ResponseInterface
    {
        [$count, $countBin, $line] = $this->countBinLine($id, $lineId);
        if ($count instanceof ResponseInterface) {
            return $count;
        }
        if ($countBin->status === PhysicalInventoryBinModel::STATUS_CLOSED && ! $this->isAuditor()) {
            return $this->forbidden('This bin is closed. Only a supervisor can change it.');
        }

        model(PhysicalInventoryLineModel::class)->update($line->id, ['is_removed' => $removed ? 1 : 0]);
        if ($countBin->status === PhysicalInventoryBinModel::STATUS_CLOSED) {
            Services::auditLogger()->log($removed ? 'audit-remove' : 'audit-restore', 'Physical Inventory', (int) $count->id, $count->reference, [
                'line' => ['old' => null, 'new' => "{$this->binCode($countBin)} #{$line->line_no}"],
            ]);
        }

        return $this->ok($this->binDetail($count, $countBin), $removed ? 'Line removed' : 'Line restored');
    }

    /** A bin's header and every line, newest last. */
    private function binDetail(object $count, object $countBin): array
    {
        $db = Database::connect();
        $bin = model(BinLocationModel::class)->find($countBin->bin_location_id);
        $lines = $db->table('physical_inventory_lines l')
            ->select('l.id, l.line_no, l.product_id, l.counted_quantity, l.audited_quantity, l.is_removed, l.counted_by, l.counted_at, l.audited_by, l.audited_at, '
                . 'p.name AS product_name, p.sku, p.barcode, u.abbreviation AS unit, u.decimal_places AS unit_decimal_places')
            ->join('products p', 'p.id = l.product_id')
            ->join('units u', 'u.id = p.unit_id', 'left')
            ->where('l.count_bin_id', $countBin->id)
            ->orderBy('l.line_no', 'ASC')
            ->get()->getResult();

        $names = $this->userNames(array_merge(
            array_column($lines, 'counted_by'),
            array_column($lines, 'audited_by'),
            [$countBin->opened_by, $countBin->closed_by, $countBin->reopened_by]
        ));
        $out = [];
        $units = 0.0;
        $active = 0;
        foreach ($lines as $l) {
            $removed = (int) $l->is_removed === 1;
            $effective = $removed ? 0.0 : (float) ($l->audited_quantity ?? $l->counted_quantity ?? 0);
            if (! $removed) {
                $units += $effective;
                $active++;
            }
            $out[] = [
                'id' => (int) $l->id,
                'line_no' => (int) $l->line_no,
                'product_id' => (int) $l->product_id,
                'product_name' => $l->product_name,
                'sku' => $l->sku,
                'barcode' => $l->barcode,
                'unit' => $l->unit,
                'unit_decimal_places' => $l->unit_decimal_places !== null ? (int) $l->unit_decimal_places : 0,
                'counted_quantity' => $l->counted_quantity !== null ? (float) $l->counted_quantity : null,
                'audited_quantity' => $l->audited_quantity !== null ? (float) $l->audited_quantity : null,
                'quantity' => $effective,
                'is_removed' => $removed,
                'counted_by_name' => $names[(int) $l->counted_by] ?? null,
                'counted_at' => $l->counted_at,
                'audited_by_name' => $names[(int) $l->audited_by] ?? null,
                'audited_at' => $l->audited_at,
            ];
        }

        return [
            'count_bin_id' => (int) $countBin->id,
            'physical_inventory_id' => (int) $count->id,
            'reference' => $count->reference,
            'count_status' => $count->status,
            'bin_location_id' => (int) $bin->id,
            'code' => $bin->code,
            'description' => $bin->description,
            'is_active' => (int) $bin->is_active === 1,
            'status' => $countBin->status,
            'opened_by_name' => $names[(int) $countBin->opened_by] ?? null,
            'opened_at' => $countBin->opened_at,
            'closed_by_name' => $names[(int) $countBin->closed_by] ?? null,
            'closed_at' => $countBin->closed_at,
            'reopened_by_name' => $names[(int) $countBin->reopened_by] ?? null,
            'reopened_at' => $countBin->reopened_at,
            'line_count' => $active,
            'units' => round($units, 4),
            'lines' => $out,
        ];
    }

    private function binCode(object $countBin): string
    {
        return (string) (model(BinLocationModel::class)->find($countBin->bin_location_id)->code ?? '');
    }

    private function rounded(object $product, float $quantity): float
    {
        return $product->unit_id !== null ? model(UnitModel::class)->roundToPrecision((int) $product->unit_id, $quantity) : $quantity;
    }

    private static function qty(float $q): string
    {
        return rtrim(rtrim(number_format($q, 4, '.', ''), '0'), '.');
    }

    /** @return array<int, string> */
    private function userNames(array $ids): array
    {
        $ids = array_values(array_filter(array_unique(array_map('intval', $ids))));
        $names = [];
        if ($ids !== []) {
            foreach (model(UserModel::class)->select('id, name')->whereIn('id', $ids)->findAll() as $u) {
                $names[(int) $u->id] = $u->name;
            }
        }

        return $names;
    }

    /** PI-000001, … one sequence per company, like CC- for cycle counts. */
    private function nextReference(int $companyId): string
    {
        $db = Database::connect();
        if ($db->DBDriver === 'MySQLi') {
            $db->query('SELECT id FROM companies WHERE id = ? FOR UPDATE', [$companyId]);
        }
        $last = $db->table('physical_inventories')
            ->selectMax('reference', 'last_reference')
            ->where('company_id', $companyId)
            ->like('reference', 'PI-', 'after')
            ->get()->getFirstRow();
        $next = $last && $last->last_reference ? ((int) substr($last->last_reference, 3)) + 1 : 1;

        return 'PI-' . str_pad((string) $next, 6, '0', STR_PAD_LEFT);
    }

    /**
     * Adds names and progress: active bins at the branch, how many are
     * closed / open in this count (count_percent = closed of active), and
     * the lines and units counted so far.
     */
    private function withNames(array $rows): array
    {
        if ($rows === []) {
            return $rows;
        }
        $db = Database::connect();
        $ids = array_map(static fn ($r) => (int) $r->id, $rows);
        $stores = [];
        foreach (model(StoreModel::class)->whereIn('id', array_unique(array_map(static fn ($r) => (int) $r->store_id, $rows)))->findAll() as $s) {
            $stores[(int) $s->id] = $s->name;
        }
        $names = $this->userNames(array_merge(array_column($rows, 'started_by'), array_column($rows, 'completed_by')));

        $activeBins = [];
        foreach ($db->table('bin_locations')->select('store_id, COUNT(*) AS n')->where('is_active', 1)
            ->whereIn('store_id', array_unique(array_map(static fn ($r) => (int) $r->store_id, $rows)))
            ->groupBy('store_id')->get()->getResult() as $a) {
            $activeBins[(int) $a->store_id] = (int) $a->n;
        }
        $binStats = [];
        foreach ($db->table('physical_inventory_bins cb')
            ->select("cb.physical_inventory_id, SUM(CASE WHEN cb.status = 'closed' AND b.is_active = 1 THEN 1 ELSE 0 END) AS closed_bins, "
                . "SUM(CASE WHEN cb.status = 'open' THEN 1 ELSE 0 END) AS open_bins", false)
            ->join('bin_locations b', 'b.id = cb.bin_location_id')
            ->whereIn('cb.physical_inventory_id', $ids)
            ->groupBy('cb.physical_inventory_id')->get()->getResult() as $b) {
            $binStats[(int) $b->physical_inventory_id] = $b;
        }
        $lineStats = [];
        foreach ($db->table('physical_inventory_lines l')
            ->select('l.physical_inventory_id, SUM(CASE WHEN l.is_removed = 1 THEN 0 ELSE 1 END) AS line_count, SUM(' . self::LINE_QTY . ') AS units', false)
            ->whereIn('l.physical_inventory_id', $ids)
            ->groupBy('l.physical_inventory_id')->get()->getResult() as $l) {
            $lineStats[(int) $l->physical_inventory_id] = $l;
        }

        foreach ($rows as $row) {
            $row->id = (int) $row->id;
            $row->store_id = (int) $row->store_id;
            $active = $activeBins[$row->store_id] ?? 0;
            $closed = (int) ($binStats[$row->id]->closed_bins ?? 0);
            $row->store_name = $stores[$row->store_id] ?? null;
            $row->started_by_name = $names[(int) $row->started_by] ?? null;
            $row->completed_by_name = $row->completed_by ? ($names[(int) $row->completed_by] ?? null) : null;
            $row->active_bins = $active;
            $row->closed_bins = $closed;
            $row->open_bins = (int) ($binStats[$row->id]->open_bins ?? 0);
            $row->count_percent = $active > 0 ? round(min($closed, $active) / $active * 100, 1) : 0.0;
            $row->lines = (int) ($lineStats[$row->id]->line_count ?? 0);
            $row->units = round((float) ($lineStats[$row->id]->units ?? 0), 4);
        }

        return $rows;
    }
}
