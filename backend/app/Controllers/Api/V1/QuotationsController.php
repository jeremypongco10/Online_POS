<?php

namespace App\Controllers\Api\V1;

use App\Controllers\Api\BaseCrudController;
use App\Models\CompanyModel;
use App\Models\CustomerModel;
use App\Models\ProductModel;
use App\Models\QuotationItemModel;
use App\Models\QuotationModel;
use App\Models\SaleModel;
use App\Models\StoreModel;
use App\Models\UnitModel;
use App\Models\UserModel;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Database;
use Config\Services;

/**
 * /api/v1/quotations — priced offers to a customer, and their line items.
 *
 * Lines are priced exactly like a POS sale: catalogue prices are VAT-
 * inclusive (the tax is backed out of each line, never added on top), and
 * tax only applies when the company is BIR-registered — the same rule
 * SalesController::create uses, so a quote's total is what the register
 * will charge when it's rung up.
 *
 * Lifecycle: draft -[send]-> sent -[convert]-> converted, or cancelled
 * from draft/sent. Draft and sent quotes are "open": they can still be
 * edited, cancelled, or loaded into a POS cart. Converting is the POS
 * reporting back which completed sale the quote became; the quote itself
 * never moves stock or money. Expired is derived from valid_until (see
 * withNames), never stored.
 */
class QuotationsController extends BaseCrudController
{
    protected string $modelClass = QuotationModel::class;
    // quote_number is an exact match — what the POS looks a quote up by.
    protected array $allowedFilters = ['store_id', 'customer_id', 'status', 'quote_number'];
    protected array $allowedSorts = ['id', 'quote_number', 'quote_date', 'valid_until', 'total', 'created_at'];
    protected array $searchableFields = ['quote_number', 'customer_name', 'customer_phone', 'customer_email', 'notes'];
    protected string $defaultSort = '-created_at';
    protected ?string $storeColumn = 'store_id';

    /** Header fields an open quote may change. Everything else is derived or set by a lifecycle action. */
    private const EDITABLE_FIELDS = [
        'store_id', 'customer_id', 'quote_date', 'valid_until',
        'customer_name', 'customer_phone', 'customer_email', 'customer_address', 'notes',
    ];

    /**
     * GET /api/v1/quotations — ?open=1 narrows to draft and sent quotes,
     * which is what the POS's "Load quote" lists; ?expired=1 to the open
     * ones past their valid-until date.
     */
    public function index()
    {
        $scope = $this->applyScope();
        if ($this->request->getGet('open') || $this->request->getGet('expired')) {
            $scope->whereIn('status', QuotationModel::OPEN_STATUSES);
        }
        if ($this->request->getGet('expired')) {
            $scope->where('valid_until <', date('Y-m-d'));
        }

        $result = $this->listResource($scope, $this->allowedFilters, $this->allowedSorts, $this->searchableFields, $this->defaultSort);

        return $this->ok($this->withNames($result['data']), '', $result['meta']);
    }

    /**
     * GET /api/v1/quotations/pos — open quotes for the POS's Load Quotation,
     * from EVERY branch of the company, not just the cashier's own: a
     * customer may pay for a quote at whichever branch they go to. Read-only
     * apart from convert(), and it carries nothing a cashier can't already
     * see on a receipt. The Back Office list (index) stays branch-scoped.
     */
    public function posIndex()
    {
        $scope = $this->companyScope()->whereIn('status', QuotationModel::OPEN_STATUSES);
        $result = $this->listResource($scope, ['quote_number'], $this->allowedSorts, $this->searchableFields, $this->defaultSort);

        return $this->ok($this->withNames($result['data']), '', $result['meta']);
    }

    /** GET /api/v1/quotations/pos/{id} — one open quote with its lines, company-wide like posIndex(). */
    public function posShow($id = null)
    {
        $quote = $this->companyScope()->whereIn('status', QuotationModel::OPEN_STATUSES)->find($id);
        if (! $quote) {
            return $this->notFound();
        }

        return $this->ok($this->detail($quote));
    }

    /**
     * GET /api/v1/quotations/{id} — the quote plus everything its detail
     * view, printed copy and the POS need: company letterhead, branch,
     * who prepared it, the sale it became, and its line items.
     */
    public function show($id = null)
    {
        $quote = $this->applyScope()->find($id);
        if (! $quote) {
            return $this->notFound();
        }

        return $this->ok($this->detail($quote));
    }

    /** The caller's company only, whatever branches they're assigned to — see posIndex(). */
    private function companyScope()
    {
        return $this->model->where('company_id', Services::authContext()->companyId);
    }

    private function detail(object $quote): object
    {
        [$quote] = $this->withNames([$quote]);

        $store = model(StoreModel::class)->find($quote->store_id);
        $company = model(CompanyModel::class)->find($quote->company_id);
        $userModel = model(UserModel::class);
        $converter = $quote->converted_by ? $userModel->find($quote->converted_by) : null;
        $sale = $quote->sale_id ? model(SaleModel::class)->find($quote->sale_id) : null;

        $quote->store = $store ? [
            'id' => (int) $store->id,
            'name' => $store->name,
            'code' => $store->code,
            'address' => $store->address,
            'phone' => $store->phone,
            'email' => $store->email,
        ] : null;
        $quote->company = $company ? [
            'trade_name' => $company->trade_name,
            'legal_name' => $company->legal_name,
            'address' => $company->address,
            'phone' => $company->phone,
            'email' => $company->email,
            'tax_id' => $company->tax_id,
            'logo_path' => $company->logo_path,
        ] : null;
        $quote->converted_by_name = $converter->name ?? null;
        $quote->sale = $sale ? [
            'id' => (int) $sale->id,
            'invoice_number' => $sale->invoice_number,
            'transaction_no' => $sale->transaction_no,
            'total' => $sale->total,
        ] : null;
        $quote->items = $this->itemsFor((int) $quote->id);

        return $quote;
    }

    /** GET /api/v1/quotations/summary — count and value per status, plus how many open quotes have expired. */
    public function summary()
    {
        $rows = $this->applyScope()
            ->select('status, COUNT(*) AS quote_count, COALESCE(SUM(total), 0) AS total_value')
            ->groupBy('status')
            ->findAll();

        $summary = [];
        foreach ([QuotationModel::STATUS_DRAFT, QuotationModel::STATUS_SENT, QuotationModel::STATUS_CONVERTED, QuotationModel::STATUS_CANCELLED] as $status) {
            $summary[$status] = ['count' => 0, 'value' => '0.00'];
        }
        foreach ($rows as $row) {
            $summary[$row->status] = ['count' => (int) $row->quote_count, 'value' => number_format((float) $row->total_value, 2, '.', '')];
        }

        $summary['expired'] = (int) $this->applyScope()
            ->whereIn('status', QuotationModel::OPEN_STATUSES)
            ->where('valid_until <', date('Y-m-d'))
            ->countAllResults();

        return $this->ok($summary);
    }

    /**
     * POST /api/v1/quotations
     * body: header fields plus "items": [{product_id, quantity, unit_price, discount?}].
     */
    public function create()
    {
        $payload = $this->payload();
        $auth = Services::authContext();

        $header = array_intersect_key($payload, array_flip(self::EDITABLE_FIELDS));
        $header = $this->normalizeHeader($header);
        $header['company_id'] = $auth->companyId;

        if ($error = $this->checkReferences($header)) {
            return $error;
        }

        $lines = $this->buildLines($payload['items'] ?? null);
        if ($lines instanceof ResponseInterface) {
            return $lines;
        }

        $header = [...$header, ...$lines['totals']];
        $header['status'] = QuotationModel::STATUS_DRAFT;
        $header['quote_date'] = ($header['quote_date'] ?? null) ?: date('Y-m-d');
        $header['user_id'] = $auth->userId;

        if (! empty($header['valid_until']) && $header['valid_until'] < $header['quote_date']) {
            return $this->validationFail(['valid_until' => 'Valid until cannot be before the quote date']);
        }

        $db = Database::connect();
        $db->transStart();

        $header['quote_number'] = $this->nextQuoteNumber((int) $header['company_id']);

        $quoteId = $this->model->insert($header, true);
        if ($quoteId === false) {
            $db->transComplete();

            return $this->validationFail($this->model->errors());
        }

        $itemModel = model(QuotationItemModel::class);
        foreach ($lines['lines'] as $line) {
            $itemModel->insert(['quotation_id' => $quoteId, ...$line]);
        }

        $db->transComplete();

        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to create quotation', 500);
        }

        $quote = $this->model->find($quoteId);
        Services::auditLogger()->log('create', 'Quotation', (int) $quoteId, $quote->quote_number, (array) $quote);

        return $this->created($quote);
    }

    /**
     * PUT /api/v1/quotations/{id} — open quotes only. Accepts the editable
     * header fields and, optionally, a replacement "items" array. Status
     * only moves through send()/cancel()/convert().
     */
    public function update($id = null)
    {
        $quote = $this->applyScope()->find($id);
        if (! $quote) {
            return $this->notFound();
        }

        $payload = $this->payload();

        if (array_key_exists('status', $payload)) {
            return $this->apiFail('status cannot be set directly — use send/cancel', 422);
        }
        if (! in_array($quote->status, QuotationModel::OPEN_STATUSES, true)) {
            return $this->apiFail("Only an open quotation can be edited (current status: {$quote->status})", 422);
        }

        $header = $this->normalizeHeader(array_intersect_key($payload, array_flip(self::EDITABLE_FIELDS)));

        if ($error = $this->checkReferences($header)) {
            return $error;
        }

        $lines = null;
        if (array_key_exists('items', $payload)) {
            $lines = $this->buildLines($payload['items']);
            if ($lines instanceof ResponseInterface) {
                return $lines;
            }
            $header = [...$header, ...$lines['totals']];
        }

        if ($header === []) {
            return $this->apiFail('Nothing to update', 422);
        }

        $quoteDate = $header['quote_date'] ?? $quote->quote_date;
        $validUntil = array_key_exists('valid_until', $header) ? $header['valid_until'] : $quote->valid_until;
        if ($validUntil && $quoteDate && $validUntil < $quoteDate) {
            return $this->validationFail(['valid_until' => 'Valid until cannot be before the quote date']);
        }

        $db = Database::connect();
        $db->transStart();

        if (! $this->model->update($id, $header)) {
            $db->transComplete();

            return $this->validationFail($this->model->errors());
        }

        if ($lines !== null) {
            $itemModel = model(QuotationItemModel::class);
            $itemModel->where('quotation_id', $id)->delete();
            foreach ($lines['lines'] as $line) {
                $itemModel->insert(['quotation_id' => $id, ...$line]);
            }
        }

        $db->transComplete();

        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to update quotation', 500);
        }

        $after = $this->model->find($id);
        Services::auditLogger()->log('update', 'Quotation', (int) $id, $after->quote_number, Services::auditLogger()->diff((array) $quote, (array) $after));

        return $this->ok($after, 'Quotation updated');
    }

    /** POST /api/v1/quotations/{id}/send — marks a draft as given to the customer. It stays editable. */
    public function send($id = null)
    {
        $quote = $this->applyScope()->find($id);
        if (! $quote) {
            return $this->notFound();
        }

        if ($quote->status !== QuotationModel::STATUS_DRAFT) {
            return $this->apiFail("Only a draft quotation can be marked as sent (current status: {$quote->status})", 422);
        }

        $this->model->update($id, ['status' => QuotationModel::STATUS_SENT, 'sent_at' => date('Y-m-d H:i:s')]);

        Services::auditLogger()->log('send', 'Quotation', (int) $id, $quote->quote_number, [
            'status' => ['old' => $quote->status, 'new' => QuotationModel::STATUS_SENT],
        ]);

        return $this->ok($this->model->find($id), 'Quotation marked as sent');
    }

    /** POST /api/v1/quotations/{id}/cancel — open quotes only. */
    public function cancel($id = null)
    {
        $quote = $this->applyScope()->find($id);
        if (! $quote) {
            return $this->notFound();
        }

        if (! in_array($quote->status, QuotationModel::OPEN_STATUSES, true)) {
            return $this->apiFail("Cannot cancel a quotation with status: {$quote->status}", 422);
        }

        $this->model->update($id, ['status' => QuotationModel::STATUS_CANCELLED]);

        Services::auditLogger()->log('cancel', 'Quotation', (int) $id, $quote->quote_number, [
            'status' => ['old' => $quote->status, 'new' => QuotationModel::STATUS_CANCELLED],
        ]);

        return $this->ok($this->model->find($id), 'Quotation cancelled');
    }

    /**
     * POST /api/v1/quotations/{id}/convert  body: { sale_id }
     * Called by the POS right after the sale a quote was loaded into is
     * completed. The sale must be a completed one of this company that no
     * other quote already claims.
     */
    public function convert($id = null)
    {
        // Company-wide, like the POS lookups: the sale may be at any branch.
        $quote = $this->companyScope()->find($id);
        if (! $quote) {
            return $this->notFound();
        }

        if (! in_array($quote->status, QuotationModel::OPEN_STATUSES, true)) {
            return $this->apiFail("This quotation is already {$quote->status}", 422);
        }

        $saleId = (int) ($this->payload()['sale_id'] ?? 0);
        $sale = $saleId > 0 ? model(SaleModel::class)->find($saleId) : null;
        if (! $sale || (int) $sale->company_id !== (int) $quote->company_id || $sale->status !== 'completed') {
            return $this->validationFail(['sale_id' => 'Pick a completed sale']);
        }
        if ($this->model->where('sale_id', $saleId)->where('id !=', $quote->id)->countAllResults() > 0) {
            return $this->validationFail(['sale_id' => 'That sale is already linked to another quotation']);
        }

        $this->model->update($id, [
            'status' => QuotationModel::STATUS_CONVERTED,
            'sale_id' => $saleId,
            'converted_at' => date('Y-m-d H:i:s'),
            'converted_by' => Services::authContext()->userId,
        ]);

        Services::auditLogger()->log('convert', 'Quotation', (int) $id, $quote->quote_number, [
            'status' => ['old' => $quote->status, 'new' => QuotationModel::STATUS_CONVERTED],
            'sale_id' => ['old' => null, 'new' => $saleId],
        ]);

        return $this->ok($this->model->find($id), 'Quotation converted to a sale');
    }

    /** DELETE /api/v1/quotations/{id} — drafts only; anything sent to a customer is cancelled instead. */
    public function delete($id = null)
    {
        $quote = $this->applyScope()->find($id);
        if (! $quote) {
            return $this->notFound();
        }

        if ($quote->status !== QuotationModel::STATUS_DRAFT) {
            return $this->apiFail('Only a draft quotation can be deleted — cancel it instead', 422);
        }

        $db = Database::connect();
        $db->transStart();
        model(QuotationItemModel::class)->where('quotation_id', $id)->delete();
        $this->model->delete($id);
        $db->transComplete();

        if ($db->transStatus() === false) {
            return $this->apiFail('Failed to delete quotation', 500);
        }

        Services::auditLogger()->log('delete', 'Quotation', (int) $id, $quote->quote_number, (array) $quote);

        return $this->ok(null, 'Quotation deleted');
    }

    /**
     * QT-000001, QT-000002, … one sequence per company. Not kept in
     * invoice_sequences: its `type` is an ENUM of the three document kinds
     * it was built for, which SQLite (the test database) can't widen. The
     * company row is locked for the rest of the caller's transaction so two
     * quotes saved at once can't both read the same highest number; the
     * zero-padding is what lets MAX() compare the numbers as text.
     */
    private function nextQuoteNumber(int $companyId): string
    {
        $db = Database::connect();
        if ($db->DBDriver === 'MySQLi') {
            $db->query('SELECT id FROM companies WHERE id = ? FOR UPDATE', [$companyId]);
        }

        $last = $db->table('quotations')
            ->selectMax('quote_number', 'last_number')
            ->where('company_id', $companyId)
            ->like('quote_number', 'QT-', 'after')
            ->get()->getFirstRow();
        $next = $last && $last->last_number ? ((int) substr($last->last_number, 3)) + 1 : 1;

        return 'QT-' . str_pad((string) $next, 6, '0', STR_PAD_LEFT);
    }

    /** Trims strings, turns blanks into null, and casts customer_id. */
    private function normalizeHeader(array $header): array
    {
        foreach ($header as $key => $value) {
            if (is_string($value)) {
                $value = trim($value);
                $header[$key] = $value === '' ? null : $value;
            }
        }
        if (array_key_exists('customer_id', $header)) {
            $header['customer_id'] = $header['customer_id'] ? (int) $header['customer_id'] : null;
        }

        return $header;
    }

    /**
     * Validates and prices a set of line items, the same way a POS sale
     * does. Returns ['lines' => rows ready to insert, 'totals' => header
     * totals], or a 422 response. Products must belong to the caller's
     * company — a raw product_id from another tenant is rejected.
     */
    private function buildLines($items)
    {
        if (! is_array($items) || $items === []) {
            return $this->apiFail('At least one line item is required', 422);
        }

        $companyId = Services::authContext()->companyId;
        $company = model(CompanyModel::class)->find($companyId);
        $taxEnabled = $company === null || (bool) $company->is_bir_registered;

        $taxService = Services::taxService();
        $productModel = model(ProductModel::class);
        $unitModel = model(UnitModel::class);
        $productsById = [];
        $lineData = [];
        $taxResults = [];
        $discountTotal = 0.0;

        foreach ($items as $item) {
            $productId = (int) ($item['product_id'] ?? 0);
            $product = $productsById[$productId] ??= $productModel->find($productId);
            if (! $product || (int) $product->company_id !== (int) $companyId) {
                return $this->apiFail("Unknown product_id: {$productId}", 422);
            }

            $quantity = (float) ($item['quantity'] ?? 0);
            if ($product->unit_id !== null) {
                $quantity = $unitModel->roundToPrecision((int) $product->unit_id, $quantity);
            }
            if ($quantity <= 0) {
                return $this->apiFail("Quantity for {$product->name} must be greater than zero", 422);
            }

            $unitPrice = (float) ($item['unit_price'] ?? 0);
            if ($unitPrice < 0) {
                return $this->apiFail("Unit price for {$product->name} cannot be negative", 422);
            }

            $discount = round((float) ($item['discount'] ?? 0), 2);
            if (! $taxService->isValidDiscount($quantity, $unitPrice, $discount)) {
                return $this->apiFail("Discount for {$product->name} must be between 0 and the line subtotal", 422);
            }

            $taxRate = $taxEnabled && $product->tax_rate_id ? $taxService->resolveRate((int) $product->tax_rate_id) : null;
            $result = $taxService->calculateLine($quantity, $unitPrice, $discount, $taxRate, true);

            $taxResults[] = $result;
            $discountTotal += $result['discount'];
            $lineData[] = [
                'product_id' => $productId,
                'product_name' => $product->name,
                'product_sku' => $product->sku,
                'tax_rate_id' => $result['tax_rate_id'],
                'quantity' => $quantity,
                'unit_price' => $unitPrice,
                'discount' => $result['discount'],
                'tax_rate' => $result['rate'],
                'tax_amount' => $result['tax_amount'],
                'line_total' => $result['gross_amount'],
            ];
        }

        $summary = $taxService->summarize($taxResults);

        return [
            'lines' => $lineData,
            'totals' => [
                'subtotal' => $summary['net_amount'],
                'discount_total' => round($discountTotal, 2),
                'tax_total' => $summary['tax_amount'],
                'total' => $summary['gross_amount'],
            ],
        ];
    }

    /** Branch must be one the caller can access; customer must be the caller's own company's. */
    private function checkReferences(array $payload): ?ResponseInterface
    {
        $auth = Services::authContext();

        if (array_key_exists('store_id', $payload)) {
            $store = $payload['store_id'] ? model(StoreModel::class)->find((int) $payload['store_id']) : null;
            if (! $store || (int) $store->company_id !== (int) $auth->companyId || ! $auth->canAccessStore((int) $payload['store_id'])) {
                return $this->validationFail(['store_id' => 'Pick one of your branches']);
            }
        }

        if (! empty($payload['customer_id'])) {
            $customer = model(CustomerModel::class)->find((int) $payload['customer_id']);
            if (! $customer || (int) $customer->company_id !== (int) $auth->companyId) {
                return $this->validationFail(['customer_id' => 'Pick one of your own customers']);
            }
        }

        return null;
    }

    /** Line items with the product's current unit abbreviation resolved (name/SKU are snapshotted on the line). */
    private function itemsFor(int $quoteId): array
    {
        $items = model(QuotationItemModel::class)->where('quotation_id', $quoteId)->orderBy('id')->findAll();

        $productIds = array_values(array_unique(array_map(static fn ($i) => (int) $i->product_id, $items)));
        $unitByProduct = [];
        if ($productIds !== []) {
            $products = model(ProductModel::class)->select('id, unit_id')->whereIn('id', $productIds)->findAll();
            $unitIds = array_values(array_filter(array_unique(array_map(static fn ($p) => (int) $p->unit_id, $products))));
            $units = [];
            if ($unitIds !== []) {
                foreach (model(UnitModel::class)->whereIn('id', $unitIds)->findAll() as $unit) {
                    $units[(int) $unit->id] = $unit->abbreviation;
                }
            }
            foreach ($products as $p) {
                $unitByProduct[(int) $p->id] = $p->unit_id ? ($units[(int) $p->unit_id] ?? null) : null;
            }
        }

        foreach ($items as $item) {
            $item->unit_abbreviation = $unitByProduct[(int) $item->product_id] ?? null;
        }

        return $items;
    }

    /** Adds store_name, created_by_name, item_count and is_expired to each quote row. */
    private function withNames(array $rows): array
    {
        if ($rows === []) {
            return $rows;
        }

        $storeIds = array_values(array_unique(array_map(static fn ($r) => (int) $r->store_id, $rows)));
        $userIds = array_values(array_filter(array_unique(array_map(static fn ($r) => (int) $r->user_id, $rows))));
        $quoteIds = array_map(static fn ($r) => (int) $r->id, $rows);

        $stores = [];
        foreach (model(StoreModel::class)->whereIn('id', $storeIds)->findAll() as $s) {
            $stores[(int) $s->id] = $s->name;
        }
        $users = [];
        if ($userIds !== []) {
            foreach (model(UserModel::class)->whereIn('id', $userIds)->findAll() as $u) {
                $users[(int) $u->id] = $u->name;
            }
        }
        $counts = [];
        $countRows = model(QuotationItemModel::class)
            ->select('quotation_id, COUNT(*) AS item_count')
            ->whereIn('quotation_id', $quoteIds)
            ->groupBy('quotation_id')
            ->findAll();
        foreach ($countRows as $c) {
            $counts[(int) $c->quotation_id] = (int) $c->item_count;
        }

        $today = date('Y-m-d');
        foreach ($rows as $row) {
            $row->store_name = $stores[(int) $row->store_id] ?? null;
            $row->created_by_name = $users[(int) $row->user_id] ?? null;
            $row->item_count = $counts[(int) $row->id] ?? 0;
            $row->is_expired = in_array($row->status, QuotationModel::OPEN_STATUSES, true)
                && $row->valid_until !== null
                && substr((string) $row->valid_until, 0, 10) < $today;
        }

        return $rows;
    }
}
