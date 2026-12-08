<?php

namespace App\Controllers\Api\V1;

use App\Controllers\Api\BaseCrudController;
use App\Models\CompanyModel;
use App\Models\InventoryModel;
use App\Models\InventoryTransactionModel;
use App\Models\ProductModel;
use App\Models\StockTransferItemModel;
use App\Models\StockTransferModel;
use App\Models\StoreModel;
use App\Models\UnitModel;
use App\Models\UserModel;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Database;
use Config\Services;

/**
 * Stock Transfers — many products moved between two branches as one
 * document (TR-000001), in two steps.
 *
 * A draft is built at the source branch and can be changed freely. Sending
 * takes every line's stock out of the source at once (all or nothing: one
 * line short of stock refuses the whole send). The transfer is then in
 * transit until someone at the destination receives it, entering what
 * actually arrived per line; only that is added there, and the rest is
 * recorded as a shortage. Cancelling a transfer in transit puts its stock
 * back at the source.
 *
 * Who: everything needs inventory.transfer. Building, sending and
 * cancelling need the source to be one of your branches; receiving needs
 * the destination to be. Stock can go to any active branch of the company,
 * like the single-product transfer. A transfer shows in the list of
 * everyone working at either end.
 *
 * Each stock change is a transfer_out / transfer_in movement referencing
 * the transfer, so it shows in stock movements and the Stock Transfers
 * report beside single-product transfers.
 */
class StockTransfersController extends BaseCrudController
{
    protected string $modelClass = StockTransferModel::class;
    protected array $allowedFilters = ['status', 'from_store_id', 'to_store_id'];
    protected array $allowedSorts = ['id', 'reference', 'created_at', 'sent_at', 'received_at'];
    protected array $searchableFields = ['reference', 'notes'];
    protected string $defaultSort = '-created_at';

    /** Most lines one transfer may carry. */
    private const MAX_LINES = 500;

    public function index()
    {
        $query = $this->scoped();
        $storeId = (int) ($this->request->getGet('store_id') ?? 0);
        if ($storeId > 0) {
            $query = $query->groupStart()->where('from_store_id', $storeId)->orWhere('to_store_id', $storeId)->groupEnd();
        }
        $result = $this->listResource($query, $this->allowedFilters, $this->allowedSorts, $this->searchableFields, $this->defaultSort);

        return $this->ok($this->withNames($result['data']), '', $result['meta']);
    }

    public function show($id = null)
    {
        $transfer = $this->scoped()->find($id);
        if (! $transfer) {
            return $this->notFound();
        }

        return $this->ok($this->detail($transfer));
    }

    /** POST /api/v1/stock-transfers  body: { from_store_id, to_store_id, notes?, items: [{ product_id, quantity }] } */
    public function create()
    {
        $draft = $this->validDraft($this->payload());
        if ($draft instanceof ResponseInterface) {
            return $draft;
        }
        $auth = Services::authContext();

        $db = Database::connect();
        $db->transStart();
        $transferId = $this->model->insert([
            'company_id' => $auth->companyId,
            'reference' => $this->nextReference((int) $auth->companyId),
            'from_store_id' => $draft['from_store_id'],
            'to_store_id' => $draft['to_store_id'],
            'status' => StockTransferModel::STATUS_DRAFT,
            'notes' => $draft['notes'],
            'created_by' => $auth->userId,
        ], true);
        if ($transferId === false) {
            $db->transComplete();

            return $this->validationFail($this->model->errors());
        }
        $this->saveItems((int) $transferId, $draft['items']);
        $db->transComplete();
        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to save the transfer', 500);
        }

        $transfer = $this->model->find($transferId);
        Services::auditLogger()->log('create', 'Stock Transfer', (int) $transferId, $transfer->reference, [
            'from_store_id' => ['old' => null, 'new' => $draft['from_store_id']],
            'to_store_id' => ['old' => null, 'new' => $draft['to_store_id']],
            'lines' => ['old' => null, 'new' => count($draft['items'])],
        ]);

        return $this->created($this->detail($transfer));
    }

    /** PUT /api/v1/stock-transfers/{id} — replaces a draft's branches, notes and lines. */
    public function update($id = null)
    {
        $transfer = $this->editable($id, StockTransferModel::STATUS_DRAFT, 'from');
        if ($transfer instanceof ResponseInterface) {
            return $transfer;
        }
        $draft = $this->validDraft($this->payload());
        if ($draft instanceof ResponseInterface) {
            return $draft;
        }

        $db = Database::connect();
        $db->transStart();
        $this->model->update($transfer->id, [
            'from_store_id' => $draft['from_store_id'],
            'to_store_id' => $draft['to_store_id'],
            'notes' => $draft['notes'],
        ]);
        $db->table('stock_transfer_items')->where('stock_transfer_id', $transfer->id)->delete();
        $this->saveItems((int) $transfer->id, $draft['items']);
        $db->transComplete();
        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to save the transfer', 500);
        }

        Services::auditLogger()->log('update', 'Stock Transfer', (int) $transfer->id, $transfer->reference, [
            'lines' => ['old' => null, 'new' => count($draft['items'])],
        ]);

        return $this->ok($this->detail($this->model->find($transfer->id)), 'Transfer saved');
    }

    /** POST /api/v1/stock-transfers/{id}/send — takes the stock out of the source branch. */
    public function send($id = null)
    {
        $transfer = $this->editable($id, StockTransferModel::STATUS_DRAFT, 'from');
        if ($transfer instanceof ResponseInterface) {
            return $transfer;
        }
        $items = $this->itemRows((int) $transfer->id);
        if ($items === []) {
            return $this->apiFail('Add at least one product before sending.', 422);
        }

        $fromStoreId = (int) $transfer->from_store_id;
        $inventoryModel = model(InventoryModel::class);
        $calculator = Services::inventoryCalculator();

        $db = Database::connect();
        $db->transStart();
        // Checked inside the transaction, against stock as it is now: all
        // or nothing, so a short line refuses the whole send.
        $short = [];
        $sources = [];
        foreach ($items as $item) {
            $source = $inventoryModel->forProductAtStore((int) $item->product_id, $fromStoreId);
            $available = (float) ($source->quantity ?? 0);
            if (! $source || ! $calculator->hasSufficientStock($available, (float) $item->quantity)) {
                $short[] = "{$item->product_name} (have " . self::qty($available) . ', sending ' . self::qty((float) $item->quantity) . ')';
            }
            $sources[(int) $item->id] = $source;
        }
        if ($short !== []) {
            $db->transRollback();
            $more = count($short) > 5 ? ' and ' . (count($short) - 5) . ' more' : '';

            return $this->apiFail('Not enough stock at ' . $this->storeName($fromStoreId) . ': ' . implode(', ', array_slice($short, 0, 5)) . $more . '.', 422, [
                'items' => $short,
            ]);
        }

        $auth = Services::authContext();
        $note = "Transfer {$transfer->reference} to " . $this->storeName((int) $transfer->to_store_id);
        foreach ($items as $item) {
            $source = $sources[(int) $item->id];
            $balance = $calculator->applyDelta((float) $source->quantity, -(float) $item->quantity);
            $inventoryModel->update($source->id, ['quantity' => $balance]);
            model(InventoryTransactionModel::class)->insert([
                'inventory_id' => $source->id,
                'product_id' => (int) $item->product_id,
                'store_id' => $fromStoreId,
                'type' => InventoryTransactionModel::TYPE_TRANSFER_OUT,
                'quantity' => -(float) $item->quantity,
                'balance_after' => $balance,
                'reference_type' => 'stock_transfer',
                'reference_id' => (int) $transfer->id,
                'user_id' => $auth->userId,
                'notes' => $note,
            ]);
        }
        $this->model->update($transfer->id, [
            'status' => StockTransferModel::STATUS_IN_TRANSIT,
            'sent_by' => $auth->userId,
            'sent_at' => date('Y-m-d H:i:s'),
        ]);
        $db->transComplete();
        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to send the transfer', 500);
        }

        Services::auditLogger()->log('send', 'Stock Transfer', (int) $transfer->id, $transfer->reference, [
            'status' => ['old' => $transfer->status, 'new' => StockTransferModel::STATUS_IN_TRANSIT],
            'lines' => ['old' => null, 'new' => count($items)],
        ]);

        return $this->ok($this->detail($this->model->find($transfer->id)), 'Transfer sent');
    }

    /**
     * POST /api/v1/stock-transfers/{id}/receive
     * body: { items?: [{ id, received_quantity }], receive_notes? }
     * A line left out is received in full. What arrived is added at the
     * destination; anything less than was sent is recorded as a shortage.
     */
    public function receive($id = null)
    {
        $transfer = $this->editable($id, StockTransferModel::STATUS_IN_TRANSIT, 'to');
        if ($transfer instanceof ResponseInterface) {
            return $transfer;
        }
        $payload = $this->payload();
        $notes = trim((string) ($payload['receive_notes'] ?? '')) ?: null;
        if ($notes !== null && mb_strlen($notes) > 255) {
            return $this->validationFail(['receive_notes' => 'Keep the notes to 255 characters']);
        }

        $items = $this->itemRows((int) $transfer->id);
        $entered = [];
        foreach ((array) ($payload['items'] ?? []) as $line) {
            if (is_array($line) && isset($line['id'])) {
                $entered[(int) $line['id']] = $line['received_quantity'] ?? null;
            }
        }
        $received = [];
        $unitModel = model(UnitModel::class);
        foreach ($items as $item) {
            $sent = (float) $item->quantity;
            $value = array_key_exists((int) $item->id, $entered) ? $entered[(int) $item->id] : $sent;
            if (! is_numeric($value) || (float) $value < 0) {
                return $this->validationFail(['items' => "Enter how many of {$item->product_name} arrived (0 or more)"]);
            }
            $qty = (float) $value;
            if ($item->unit_id !== null) {
                $qty = $unitModel->roundToPrecision((int) $item->unit_id, $qty);
            }
            if ($qty > $sent + 0.00001) {
                return $this->validationFail(['items' => "{$item->product_name}: only " . self::qty($sent) . ' were sent']);
            }
            $received[(int) $item->id] = $qty;
        }

        $toStoreId = (int) $transfer->to_store_id;
        $auth = Services::authContext();
        $inventoryModel = model(InventoryModel::class);
        $calculator = Services::inventoryCalculator();
        $note = "Transfer {$transfer->reference} from " . $this->storeName((int) $transfer->from_store_id);
        $unitsSent = 0.0;
        $unitsReceived = 0.0;
        $shortLines = 0;

        $db = Database::connect();
        $db->transStart();
        foreach ($items as $item) {
            $qty = $received[(int) $item->id];
            $unitsSent += (float) $item->quantity;
            $unitsReceived += $qty;
            if ($qty < (float) $item->quantity - 0.00001) {
                $shortLines++;
            }
            model(StockTransferItemModel::class)->update($item->id, ['received_quantity' => $qty]);
            if ($qty <= 0) {
                continue;
            }
            $destination = $inventoryModel->forProductAtStore((int) $item->product_id, $toStoreId);
            if (! $destination) {
                $inventoryId = $inventoryModel->insert([
                    'product_id' => (int) $item->product_id,
                    'store_id' => $toStoreId,
                    'quantity' => $qty,
                    'reorder_level' => (float) ($item->minimum_stock ?? 0),
                ], true);
                $balance = $qty;
            } else {
                $inventoryId = (int) $destination->id;
                $balance = $calculator->applyDelta((float) $destination->quantity, $qty);
                $inventoryModel->update($inventoryId, ['quantity' => $balance]);
            }
            model(InventoryTransactionModel::class)->insert([
                'inventory_id' => $inventoryId,
                'product_id' => (int) $item->product_id,
                'store_id' => $toStoreId,
                'type' => InventoryTransactionModel::TYPE_TRANSFER_IN,
                'quantity' => $qty,
                'balance_after' => $balance,
                'reference_type' => 'stock_transfer',
                'reference_id' => (int) $transfer->id,
                'user_id' => $auth->userId,
                'notes' => $note,
            ]);
        }
        $this->model->update($transfer->id, [
            'status' => StockTransferModel::STATUS_RECEIVED,
            'receive_notes' => $notes,
            'received_by' => $auth->userId,
            'received_at' => date('Y-m-d H:i:s'),
        ]);
        $db->transComplete();
        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to receive the transfer', 500);
        }

        Services::auditLogger()->log('receive', 'Stock Transfer', (int) $transfer->id, $transfer->reference, [
            'status' => ['old' => $transfer->status, 'new' => StockTransferModel::STATUS_RECEIVED],
            'short_lines' => ['old' => null, 'new' => $shortLines],
        ]);
        $after = $this->detail($this->model->find($transfer->id));
        $after['result'] = [
            'units_sent' => round($unitsSent, 4),
            'units_received' => round($unitsReceived, 4),
            'short_lines' => $shortLines,
        ];

        return $this->ok($after, 'Transfer received');
    }

    /**
     * POST /api/v1/stock-transfers/{id}/cancel — a draft is just closed; a
     * transfer in transit puts its stock back at the source branch.
     */
    public function cancel($id = null)
    {
        $transfer = $this->scoped()->find($id);
        if (! $transfer) {
            return $this->notFound();
        }
        if (! in_array($transfer->status, [StockTransferModel::STATUS_DRAFT, StockTransferModel::STATUS_IN_TRANSIT], true)) {
            return $this->apiFail("This transfer is already {$transfer->status}", 422);
        }
        if (! Services::authContext()->canAccessStore((int) $transfer->from_store_id)) {
            return $this->apiFail('Only the sending branch can cancel this transfer.', 403);
        }

        $auth = Services::authContext();
        $fromStoreId = (int) $transfer->from_store_id;
        $db = Database::connect();
        $db->transStart();
        if ($transfer->status === StockTransferModel::STATUS_IN_TRANSIT) {
            $inventoryModel = model(InventoryModel::class);
            $calculator = Services::inventoryCalculator();
            foreach ($this->itemRows((int) $transfer->id) as $item) {
                $source = $inventoryModel->forProductAtStore((int) $item->product_id, $fromStoreId);
                if (! $source) {
                    $inventoryId = $inventoryModel->insert(['product_id' => (int) $item->product_id, 'store_id' => $fromStoreId, 'quantity' => (float) $item->quantity, 'reorder_level' => (float) ($item->minimum_stock ?? 0)], true);
                    $balance = (float) $item->quantity;
                } else {
                    $inventoryId = (int) $source->id;
                    $balance = $calculator->applyDelta((float) $source->quantity, (float) $item->quantity);
                    $inventoryModel->update($inventoryId, ['quantity' => $balance]);
                }
                model(InventoryTransactionModel::class)->insert([
                    'inventory_id' => $inventoryId,
                    'product_id' => (int) $item->product_id,
                    'store_id' => $fromStoreId,
                    'type' => InventoryTransactionModel::TYPE_TRANSFER_IN,
                    'quantity' => (float) $item->quantity,
                    'balance_after' => $balance,
                    'reference_type' => 'stock_transfer',
                    'reference_id' => (int) $transfer->id,
                    'user_id' => $auth->userId,
                    'notes' => "Transfer {$transfer->reference} cancelled, stock returned",
                ]);
            }
        }
        $this->model->update($transfer->id, [
            'status' => StockTransferModel::STATUS_CANCELLED,
            'cancelled_by' => $auth->userId,
            'cancelled_at' => date('Y-m-d H:i:s'),
        ]);
        $db->transComplete();
        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to cancel the transfer', 500);
        }

        Services::auditLogger()->log('cancel', 'Stock Transfer', (int) $transfer->id, $transfer->reference, [
            'status' => ['old' => $transfer->status, 'new' => StockTransferModel::STATUS_CANCELLED],
        ]);

        return $this->ok($this->detail($this->model->find($transfer->id)), 'Transfer cancelled');
    }

    // ── helpers ──────────────────────────────────────────────────────────

    /** The caller's company, narrowed to transfers touching one of their branches. */
    private function scoped(): StockTransferModel
    {
        $auth = Services::authContext();
        $query = $this->model->where('company_id', $auth->companyId);
        if ($auth->allowedStoreIds !== null) {
            $ids = $auth->allowedStoreIds ?: [0];
            $query = $query->groupStart()->whereIn('from_store_id', $ids)->orWhereIn('to_store_id', $ids)->groupEnd();
        }

        return $query;
    }

    /**
     * The transfer, if visible, in $status, and $side ('from' or 'to') is
     * one of the caller's branches; else the error response.
     */
    private function editable($id, string $status, string $side)
    {
        $transfer = $this->scoped()->find($id);
        if (! $transfer) {
            return $this->notFound();
        }
        if ($transfer->status !== $status) {
            return $this->apiFail('This transfer is ' . str_replace('_', ' ', $transfer->status) . '.', 422);
        }
        $storeId = (int) ($side === 'from' ? $transfer->from_store_id : $transfer->to_store_id);
        if (! Services::authContext()->canAccessStore($storeId)) {
            return $this->apiFail($side === 'from' ? 'Only the sending branch can change or send this transfer.' : 'Only the receiving branch can receive this transfer.', 403);
        }

        return $transfer;
    }

    /**
     * Checks a draft's branches, notes and lines. Returns
     * { from_store_id, to_store_id, notes, items: [{ product_id, quantity }] }
     * or the error response.
     */
    private function validDraft(array $payload)
    {
        $auth = Services::authContext();
        $fromStoreId = (int) ($payload['from_store_id'] ?? 0);
        $toStoreId = (int) ($payload['to_store_id'] ?? 0);
        $active = [];
        foreach (model(StoreModel::class)->select('id')->where('company_id', $auth->companyId)->where('is_active', 1)->findAll() as $s) {
            $active[] = (int) $s->id;
        }

        $errors = [];
        if (! in_array($fromStoreId, $active, true) || ! $auth->canAccessStore($fromStoreId)) {
            $errors['from_store_id'] = 'Pick one of your branches to send from';
        }
        if (! in_array($toStoreId, $active, true)) {
            $errors['to_store_id'] = 'Pick the branch to send to';
        } elseif ($toStoreId === $fromStoreId) {
            $errors['to_store_id'] = 'Pick a different branch from the one sending';
        }
        $notes = trim((string) ($payload['notes'] ?? '')) ?: null;
        if ($notes !== null && mb_strlen($notes) > 255) {
            $errors['notes'] = 'Keep the notes to 255 characters';
        }

        $lines = array_values(array_filter((array) ($payload['items'] ?? []), 'is_array'));
        if ($lines === []) {
            $errors['items'] = 'Add at least one product';
        } elseif (count($lines) > self::MAX_LINES) {
            $errors['items'] = 'A transfer can carry up to ' . self::MAX_LINES . ' products; split it into two';
        }
        if ($errors !== []) {
            return $this->validationFail($errors);
        }

        $productIds = array_map(static fn ($l) => (int) ($l['product_id'] ?? 0), $lines);
        $products = [];
        foreach (array_chunk(array_values(array_unique($productIds)), 500) as $chunk) {
            foreach (model(ProductModel::class)->select('id, name, unit_id, track_inventory')->where('company_id', $auth->companyId)->whereIn('id', $chunk)->findAll() as $p) {
                $products[(int) $p->id] = $p;
            }
        }

        $unitModel = model(UnitModel::class);
        $items = [];
        foreach ($lines as $i => $line) {
            $productId = $productIds[$i];
            $product = $products[$productId] ?? null;
            $n = $i + 1;
            if (! $product) {
                return $this->validationFail(['items' => "Line {$n}: unknown product"]);
            }
            if ((int) $product->track_inventory !== 1) {
                return $this->validationFail(['items' => "{$product->name} doesn't track stock, so it can't be transferred"]);
            }
            if (isset($items[$productId])) {
                return $this->validationFail(['items' => "{$product->name} is on the list twice"]);
            }
            $value = $line['quantity'] ?? null;
            $qty = is_numeric($value) ? (float) $value : 0.0;
            if ($qty > 0 && $product->unit_id !== null) {
                $qty = $unitModel->roundToPrecision((int) $product->unit_id, $qty);
            }
            if ($qty <= 0) {
                return $this->validationFail(['items' => "Enter how many of {$product->name} to send"]);
            }
            $items[$productId] = ['product_id' => $productId, 'quantity' => $qty];
        }

        return [
            'from_store_id' => $fromStoreId,
            'to_store_id' => $toStoreId,
            'notes' => $notes,
            'items' => array_values($items),
        ];
    }

    private function saveItems(int $transferId, array $items): void
    {
        foreach (array_chunk($items, 500) as $chunk) {
            Database::connect()->table('stock_transfer_items')->insertBatch(array_map(static fn (array $i) => [
                'stock_transfer_id' => $transferId,
                'product_id' => $i['product_id'],
                'quantity' => $i['quantity'],
            ], $chunk));
        }
    }

    /** A transfer's lines with the product details sending and receiving need. */
    private function itemRows(int $transferId): array
    {
        return Database::connect()->table('stock_transfer_items ti')
            ->select('ti.*, p.name AS product_name, p.sku, p.barcode, p.unit_id, p.minimum_stock, un.abbreviation AS unit, un.decimal_places')
            ->join('products p', 'p.id = ti.product_id')
            ->join('units un', 'un.id = p.unit_id', 'left')
            ->where('ti.stock_transfer_id', $transferId)
            ->orderBy('ti.id', 'ASC')
            ->get()->getResult();
    }

    /** One transfer with names, its lines and totals, and (for a draft) what the source has of each line now. */
    private function detail(object $transfer): array
    {
        [$row] = $this->withNames([$transfer]);
        $items = $this->itemRows((int) $transfer->id);

        $onHand = [];
        if ($transfer->status === StockTransferModel::STATUS_DRAFT && $items !== []) {
            foreach (model(InventoryModel::class)->select('product_id, quantity')
                ->where('store_id', (int) $transfer->from_store_id)
                ->whereIn('product_id', array_map(static fn ($i) => (int) $i->product_id, $items))
                ->findAll() as $inv) {
                $onHand[(int) $inv->product_id] = (float) $inv->quantity;
            }
        }

        $row = (array) $row;
        // For the printed slip's letterhead.
        $row['company_name'] = model(CompanyModel::class)->find($transfer->company_id)->trade_name ?? null;
        $row['items'] = array_map(static function ($i) use ($transfer, $onHand) {
            $sent = (float) $i->quantity;
            $received = $i->received_quantity === null ? null : (float) $i->received_quantity;

            return [
                'id' => (int) $i->id,
                'product_id' => (int) $i->product_id,
                'product_name' => $i->product_name,
                'sku' => $i->sku,
                'barcode' => $i->barcode,
                'unit' => $i->unit,
                'decimal_places' => $i->decimal_places === null ? null : (int) $i->decimal_places,
                'quantity' => $sent,
                'received_quantity' => $received,
                'shortage' => $received === null ? null : round(max(0, $sent - $received), 4),
                'available_at_source' => $transfer->status === StockTransferModel::STATUS_DRAFT ? ($onHand[(int) $i->product_id] ?? 0.0) : null,
            ];
        }, $items);

        return $row;
    }

    /** Adds branch and people names, and each transfer's line count and units sent / received. */
    private function withNames(array $rows): array
    {
        if ($rows === []) {
            return $rows;
        }
        $ids = array_map(static fn ($r) => (int) $r->id, $rows);
        $storeIds = array_unique(array_merge(array_column($rows, 'from_store_id'), array_column($rows, 'to_store_id')));
        $stores = [];
        foreach (model(StoreModel::class)->select('id, name')->whereIn('id', array_map('intval', $storeIds))->findAll() as $s) {
            $stores[(int) $s->id] = $s->name;
        }
        $userIds = array_filter(array_map('intval', array_merge(
            array_column($rows, 'created_by'),
            array_column($rows, 'sent_by'),
            array_column($rows, 'received_by'),
            array_column($rows, 'cancelled_by')
        )));
        $users = [];
        if ($userIds !== []) {
            foreach (model(UserModel::class)->select('id, name')->whereIn('id', array_values(array_unique($userIds)))->findAll() as $u) {
                $users[(int) $u->id] = $u->name;
            }
        }
        $totals = [];
        foreach (Database::connect()->table('stock_transfer_items')
            ->select('stock_transfer_id, COUNT(*) AS line_count, SUM(quantity) AS units, SUM(received_quantity) AS units_received')
            ->whereIn('stock_transfer_id', $ids)
            ->groupBy('stock_transfer_id')->get()->getResult() as $t) {
            $totals[(int) $t->stock_transfer_id] = $t;
        }

        $auth = Services::authContext();
        foreach ($rows as $row) {
            $row->id = (int) $row->id;
            $row->from_store_id = (int) $row->from_store_id;
            $row->to_store_id = (int) $row->to_store_id;
            $row->from_store_name = $stores[$row->from_store_id] ?? null;
            $row->to_store_name = $stores[$row->to_store_id] ?? null;
            foreach (['created_by', 'sent_by', 'received_by', 'cancelled_by'] as $col) {
                $row->{$col . '_name'} = $row->{$col} ? ($users[(int) $row->{$col}] ?? null) : null;
            }
            $t = $totals[$row->id] ?? null;
            $row->line_count = (int) ($t->line_count ?? 0);
            $row->units = round((float) ($t->units ?? 0), 4);
            $row->units_received = $row->status === StockTransferModel::STATUS_RECEIVED ? round((float) ($t->units_received ?? 0), 4) : null;
            // What this user may do with it, so the screen shows only those buttons.
            $row->can_send = $auth->canAccessStore($row->from_store_id);
            $row->can_receive = $auth->canAccessStore($row->to_store_id);
        }

        return $rows;
    }

    private function storeName(int $storeId): string
    {
        return model(StoreModel::class)->find($storeId)->name ?? "branch #{$storeId}";
    }

    private static function qty(float $q): string
    {
        return rtrim(rtrim(number_format($q, 4, '.', ''), '0'), '.');
    }

    /** TR-000001, … one sequence per company, like PI- for physical inventories. */
    private function nextReference(int $companyId): string
    {
        $db = Database::connect();
        if ($db->DBDriver === 'MySQLi') {
            $db->query('SELECT id FROM companies WHERE id = ? FOR UPDATE', [$companyId]);
        }
        $last = $db->table('stock_transfers')
            ->selectMax('reference', 'last_reference')
            ->where('company_id', $companyId)
            ->like('reference', 'TR-', 'after')
            ->get()->getFirstRow();
        $next = $last && $last->last_reference ? ((int) substr($last->last_reference, 3)) + 1 : 1;

        return 'TR-' . str_pad((string) $next, 6, '0', STR_PAD_LEFT);
    }
}
