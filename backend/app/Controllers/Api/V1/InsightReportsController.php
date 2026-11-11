<?php

namespace App\Controllers\Api\V1;

use App\Libraries\ZReadingStatus;
use App\Models\CompanyModel;
use App\Models\PurchaseOrderModel;
use App\Models\SaleItemModel;
use App\Models\SaleModel;
use App\Models\SalesReturnModel;
use CodeIgniter\Database\BaseBuilder;
use Config\Database;
use Config\Services;

/**
 * The owner's reports beyond plain sales totals: profit, busy hours,
 * voids, slow stock and reorders, utang aging, returns by product,
 * purchases by supplier, drawer shortages by cashier, loyalty points,
 * and the BIR returns/voids book.
 *
 * Same rules as ReportsController (whose scoping it reuses): read-only,
 * scoped to the caller's company and assigned stores, `from`/`to`
 * inclusive dates, and training sales never count.
 */
class InsightReportsController extends ReportsController
{
    /** A line's cost: what it cost when sold, or today's branch cost for lines sold before costs were kept. */
    private const LINE_COST = 'sale_items.quantity * COALESCE(sale_items.unit_cost, spp.cost_price, 0)';

    private const LINE_NET = '(sale_items.line_total - sale_items.tax_amount)';

    /**
     * GET /api/v1/reports/profit?group=product|category|store&store_id=&from=&to=
     *
     * Profit = sales before VAT − cost. VAT is left out because it is the
     * government's money, not the store's. Returns are not taken off here
     * (they have their own report). `estimated_lines` counts lines sold
     * before costs were saved on each sale, which used today's cost;
     * `no_cost_lines` counts lines with no cost at all, whose whole
     * price shows as profit until a cost is entered.
     */
    public function profit()
    {
        $group = (string) ($this->request->getGet('group') ?? 'product');
        $builder = model(SaleItemModel::class)->builder()
            ->join('sales', 'sales.id = sale_items.sale_id')
            ->join('store_product_prices spp', 'spp.product_id = sale_items.product_id AND spp.store_id = sales.store_id', 'left');
        $this->applyCompletedSalesFilters($builder);

        $figures = 'SUM(sale_items.quantity) AS quantity, SUM(sale_items.line_total) AS revenue, '
            . 'SUM(' . self::LINE_NET . ') AS net_revenue, SUM(' . self::LINE_COST . ') AS cost, '
            . 'SUM(' . self::LINE_NET . ' - ' . self::LINE_COST . ') AS profit, '
            . 'SUM(CASE WHEN sale_items.unit_cost IS NULL AND COALESCE(spp.cost_price, 0) > 0 THEN 1 ELSE 0 END) AS estimated_lines, '
            . 'SUM(CASE WHEN COALESCE(sale_items.unit_cost, spp.cost_price, 0) = 0 THEN 1 ELSE 0 END) AS no_cost_lines';

        if ($group === 'category') {
            $builder->select("c.id AS category_id, COALESCE(c.name, 'Uncategorized') AS name, {$figures}", false)
                ->join('products p', 'p.id = sale_items.product_id', 'left')
                ->join('categories c', 'c.id = p.category_id', 'left')
                ->groupBy('c.id, c.name');
        } elseif ($group === 'store') {
            $builder->select("sales.store_id, s.name AS name, s.code AS code, {$figures}", false)
                ->join('stores s', 's.id = sales.store_id', 'left')
                ->groupBy('sales.store_id, s.name, s.code');
        } else {
            $builder->select("sale_items.product_id, COALESCE(p.name, 'Custom items') AS name, p.sku AS sku, {$figures}", false)
                ->join('products p', 'p.id = sale_items.product_id', 'left')
                ->groupBy('sale_items.product_id, p.name, p.sku');
        }

        return $this->ok($builder->orderBy('profit', 'DESC')->limit(1000)->get()->getResult());
    }

    /**
     * GET /api/v1/reports/hourly-sales?store_id=&from=&to=
     * Sales by weekday (1 = Sunday … 7 = Saturday, MySQL's DAYOFWEEK) and
     * hour of the day — the busy-hours grid for scheduling staff.
     */
    public function hourlySales()
    {
        $builder = model(SaleModel::class)->builder();
        $this->applyCompletedSalesFilters($builder);

        return $this->ok($builder->select('DAYOFWEEK(sale_date) AS weekday, HOUR(sale_date) AS hour, COUNT(*) AS sale_count, COALESCE(SUM(total), 0) AS total')
            ->groupBy('DAYOFWEEK(sale_date), HOUR(sale_date)')
            ->get()->getResult());
    }

    /**
     * The void events (item voids and cancelled carts at the POS, and
     * voided sales) in the period. The audit trail has no store column,
     * so a store-restricted caller sees only cashiers assigned to their
     * stores, and a branch filter narrows to that branch's cashiers.
     */
    private function voidEventsBuilder(?string $from = null, ?string $to = null): BaseBuilder
    {
        $auth = Services::authContext();
        $builder = Database::connect()->table('audit_logs al')
            ->where('al.company_id', $auth->companyId)
            ->whereIn('al.action', ['item-void', 'cart-void', 'void']);

        $storeRequested = (string) ($this->request->getGet('store_id') ?? '') !== '';
        if ($auth->allowedStoreIds !== null || $storeRequested) {
            $assigned = Database::connect()->table('user_stores')
                ->select('user_id')->distinct()
                ->whereIn('store_id', $this->scopedStoreIds() ?: [0])
                ->get()->getResultArray();
            $builder->whereIn('al.user_id', array_map('intval', array_column($assigned, 'user_id')) ?: [0]);
        }
        $from ??= $this->request->getGet('from');
        $to ??= $this->request->getGet('to');
        if ($from) {
            $builder->where('al.created_at >=', $from);
        }
        if ($to) {
            $builder->where('al.created_at <=', self::endOfDay($to));
        }

        return $builder;
    }

    /** An event's peso amount: the logged amount for POS voids, the sale's total for a voided sale. */
    private const VOID_AMOUNT = "CASE WHEN al.action = 'void' THEN COALESCE(vs.total, 0) ELSE COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(al.changes, '$.amount')) AS DECIMAL(15,2)), 0) END";

    /**
     * GET /api/v1/reports/void-summary?store_id=&from=&to=
     * Per cashier: item voids, cancelled carts, voided sales and receipt
     * reprints, beside what they sold — so a cashier who voids far more
     * than the others stands out.
     */
    public function voidSummary()
    {
        $events = $this->voidEventsBuilder()
            ->select('al.user_id, '
                . "SUM(CASE WHEN al.action = 'item-void' THEN 1 ELSE 0 END) AS item_voids, "
                . "SUM(CASE WHEN al.action = 'item-void' THEN " . self::VOID_AMOUNT . ' ELSE 0 END) AS item_void_amount, '
                . "SUM(CASE WHEN al.action = 'cart-void' THEN 1 ELSE 0 END) AS cancels, "
                . "SUM(CASE WHEN al.action = 'cart-void' THEN " . self::VOID_AMOUNT . ' ELSE 0 END) AS cancel_amount, '
                . "SUM(CASE WHEN al.action = 'void' THEN 1 ELSE 0 END) AS sale_voids, "
                . "SUM(CASE WHEN al.action = 'void' THEN " . self::VOID_AMOUNT . ' ELSE 0 END) AS sale_void_amount, '
                . "SUM(CASE WHEN JSON_EXTRACT(al.changes, '$.approved_by') IS NOT NULL THEN 1 ELSE 0 END) AS approved", false)
            ->join('sales vs', "vs.id = al.entity_id AND al.action = 'void'", 'left')
            ->groupBy('al.user_id')
            ->get()->getResult();

        $sales = model(SaleModel::class)->builder()
            ->select('sales.user_id, COUNT(*) AS sale_count, COALESCE(SUM(sales.total), 0) AS sales_total, COALESCE(SUM(GREATEST(sales.print_count - 1, 0)), 0) AS reprints', false);
        $this->applyCompletedSalesFilters($sales);
        $sales = $sales->groupBy('sales.user_id')->get()->getResult();

        $rows = [];
        foreach ($sales as $s) {
            $rows[(int) $s->user_id] = ['user_id' => (int) $s->user_id, 'sale_count' => (int) $s->sale_count, 'sales_total' => (float) $s->sales_total, 'reprints' => (int) $s->reprints];
        }
        foreach ($events as $e) {
            $id = (int) $e->user_id;
            $rows[$id] ??= ['user_id' => $id, 'sale_count' => 0, 'sales_total' => 0.0, 'reprints' => 0];
            foreach (['item_voids', 'cancels', 'sale_voids', 'approved'] as $k) {
                $rows[$id][$k] = (int) $e->{$k};
            }
            foreach (['item_void_amount', 'cancel_amount', 'sale_void_amount'] as $k) {
                $rows[$id][$k] = round((float) $e->{$k}, 2);
            }
        }

        $names = $this->userNames(array_keys($rows));
        $out = [];
        foreach ($rows as $id => $row) {
            $row += ['item_voids' => 0, 'item_void_amount' => 0.0, 'cancels' => 0, 'cancel_amount' => 0.0, 'sale_voids' => 0, 'sale_void_amount' => 0.0, 'approved' => 0];
            $row['cashier_name'] = $names[$id] ?? null;
            $row['void_total'] = round($row['item_void_amount'] + $row['cancel_amount'] + $row['sale_void_amount'], 2);
            // Only cashiers with something to look at.
            if ($row['void_total'] > 0 || $row['item_voids'] + $row['cancels'] + $row['sale_voids'] + $row['reprints'] > 0) {
                $out[] = $row;
            }
        }
        usort($out, static fn ($a, $b) => $b['void_total'] <=> $a['void_total']);

        return $this->ok($out);
    }

    /** GET /api/v1/reports/void-log?store_id=&from=&to= — every void event, newest first (latest 500). */
    public function voidLog()
    {
        $rows = $this->voidEventsBuilder()
            ->select('al.id, al.action, al.created_at, al.user_name AS cashier_name, al.entity_label, '
                . self::VOID_AMOUNT . ' AS amount, '
                . "JSON_UNQUOTE(JSON_EXTRACT(al.changes, '$.approved_by')) AS approved_by, "
                . "COALESCE(JSON_UNQUOTE(JSON_EXTRACT(al.changes, '$.reason.new')), JSON_UNQUOTE(JSON_EXTRACT(al.changes, '$.reason'))) AS reason, "
                . 'vs.invoice_number', false)
            ->join('sales vs', "vs.id = al.entity_id AND al.action = 'void'", 'left')
            ->orderBy('al.created_at', 'DESC')
            ->limit(500)
            ->get()->getResult();

        foreach ($rows as $row) {
            // JSON null comes back as the string "null".
            foreach (['approved_by', 'reason'] as $k) {
                if ($row->{$k} === 'null') {
                    $row->{$k} = null;
                }
            }
        }

        return $this->ok($rows);
    }

    /**
     * GET /api/v1/reports/exchanges?store_id=&from=&to=
     *
     * Return-and-replace, as pairs: what came back, what replaced it, and
     * how the difference was settled. An exchange is a return settled as
     * credit (refund_method 'exchange'), spent IN FULL on the replacement
     * sale (exchange_sale_id) — so the customer paid extra when the
     * replacement cost more, and got change when it cost less.
     *
     * status: exchanged (credit spent), pending (credit not used yet), or
     * refunded (the credit was paid out as money instead — read from the
     * audit trail, since paying out rewrites the return's refund_method).
     * Dated by the return. Latest 1000.
     */
    public function exchanges()
    {
        $db = Database::connect();

        // Credits paid out as money instead of a replacement.
        $refundedIds = [];
        foreach ($db->table('audit_logs')->select('entity_id, changes, created_at')
            ->where('company_id', Services::authContext()->companyId)
            ->where('entity_type', 'Sales Return')->where('action', 'update')
            ->like('changes', '"old":"exchange"')
            ->get()->getResult() as $log) {
            $c = json_decode((string) $log->changes, true);
            if (($c['refund_method']['old'] ?? null) === 'exchange') {
                $refundedIds[(int) $log->entity_id] = ['method' => $c['refund_method']['new'] ?? null, 'at' => $log->created_at];
            }
        }

        $builder = $this->returnsBuilder()
            ->select('r.id, r.return_number, r.return_date, r.reason, r.total_refund AS credit, r.refund_method, r.exchange_sale_id, '
                . 'st.name AS store_name, st.code AS store_code, rg.name AS register_name, u.name AS cashier_name, ap.name AS approved_by, '
                . "CONCAT_WS(' ', c.first_name, c.last_name) AS customer_name, os.invoice_number AS original_invoice, "
                . 'xs.invoice_number AS new_invoice, xs.sale_date AS new_sale_date, xs.total AS new_total, xs.change_due AS change_given, xs.status AS new_status', false)
            ->join('registers rg', 'rg.id = r.register_id', 'left')
            ->join('users u', 'u.id = r.user_id', 'left')
            ->join('users ap', 'ap.id = r.approved_by', 'left')
            ->join('customers c', 'c.id = r.customer_id', 'left')
            ->join('sales os', 'os.id = r.sale_id', 'left')
            ->join('sales xs', 'xs.id = r.exchange_sale_id', 'left');
        $builder->groupStart()->where('r.refund_method', 'exchange');
        if ($refundedIds !== []) {
            $builder->orWhereIn('r.id', array_keys($refundedIds));
        }
        $rows = $builder->groupEnd()->orderBy('r.return_date', 'DESC')->limit(1000)->get()->getResult();

        $returnIds = array_map(static fn ($r) => (int) $r->id, $rows);
        $saleIds = array_values(array_filter(array_map(static fn ($r) => $r->exchange_sale_id !== null ? (int) $r->exchange_sale_id : null, $rows)));

        // What came back, per return.
        $returned = [];
        if ($returnIds !== []) {
            foreach ($db->table('return_items ri')
                ->select("ri.return_id, COALESCE(si.product_name, p.name, 'Item') AS name, ri.quantity, ri.unit_price, ri.refund_amount", false)
                ->join('sale_items si', 'si.id = ri.sale_item_id', 'left')
                ->join('products p', 'p.id = ri.product_id', 'left')
                ->whereIn('ri.return_id', $returnIds)->get()->getResult() as $it) {
                $returned[(int) $it->return_id][] = ['name' => $it->name, 'qty' => (float) $it->quantity, 'price' => (float) $it->unit_price, 'amount' => (float) $it->refund_amount];
            }
        }
        // What replaced it, and how the rest was paid.
        $newItems = $extraPaid = [];
        if ($saleIds !== []) {
            foreach ($db->table('sale_items')->select('sale_id, product_name, quantity, unit_price, line_total')
                ->whereIn('sale_id', $saleIds)->get()->getResult() as $it) {
                $newItems[(int) $it->sale_id][] = ['name' => $it->product_name, 'qty' => (float) $it->quantity, 'price' => (float) $it->unit_price, 'amount' => (float) $it->line_total];
            }
            foreach ($db->table('payments')->select('sale_id, method, amount')
                ->whereIn('sale_id', $saleIds)->where('method !=', 'exchange')->get()->getResult() as $p) {
                $extraPaid[(int) $p->sale_id][] = ['method' => $p->method, 'amount' => (float) $p->amount];
            }
        }

        $out = [];
        foreach ($rows as $r) {
            $saleId = $r->exchange_sale_id !== null ? (int) $r->exchange_sale_id : null;
            $status = $saleId !== null ? 'exchanged' : (isset($refundedIds[(int) $r->id]) ? 'refunded' : 'pending');
            $credit = round((float) $r->credit, 2);
            $newTotal = $saleId !== null ? round((float) $r->new_total, 2) : null;
            $payments = $saleId !== null ? ($extraPaid[$saleId] ?? []) : [];
            $change = $saleId !== null ? round((float) $r->change_given, 2) : 0.0;
            $out[] = [
                'id' => (int) $r->id,
                'return_number' => $r->return_number,
                'return_date' => $r->return_date,
                'status' => $status,
                'reason' => $r->reason,
                'store_name' => $r->store_name,
                'store_code' => $r->store_code,
                'register_name' => $r->register_name,
                'cashier_name' => $r->cashier_name,
                'approved_by' => $r->approved_by,
                'customer_name' => $r->customer_name !== '' ? $r->customer_name : null,
                'original_invoice' => $r->original_invoice,
                'credit' => $credit,
                'returned_items' => $returned[(int) $r->id] ?? [],
                'new_invoice' => $r->new_invoice,
                'new_sale_date' => $r->new_sale_date,
                'new_total' => $newTotal,
                'new_items' => $saleId !== null ? ($newItems[$saleId] ?? []) : [],
                // Paid on top of the credit (other methods), and change handed
                // back when the replacement cost less than the credit.
                'extra_payments' => $payments,
                'extra_paid' => round(array_sum(array_column($payments, 'amount')) - $change, 2),
                'change_given' => $change,
                // Replacement minus credit: + the customer paid more, − they got money back.
                'difference' => $newTotal !== null ? round($newTotal - $credit, 2) : null,
                'refunded_method' => $refundedIds[(int) $r->id]['method'] ?? null,
                'refunded_at' => $refundedIds[(int) $r->id]['at'] ?? null,
            ];
        }

        return $this->ok($out);
    }

    /**
     * GET /api/v1/reports/quotations?store_id=&from=&to=
     *
     * Every quotation made in the period (by its quote date), newest first
     * (latest 2000), with how it ended: `outcome` is converted, open,
     * expired (still open but past its valid-until date) or cancelled.
     * A converted quote carries the sale it became — that sale's invoice,
     * total and branch, which can differ from the quote's when the
     * customer paid at another branch or changed items at the till — and
     * how many days it took. The page builds its cards and its by-branch
     * and by-staff views from these rows.
     */
    public function quotations()
    {
        $db = Database::connect();
        $builder = $db->table('quotations q')
            ->select('q.id, q.quote_number, COALESCE(q.quote_date, DATE(q.created_at)) AS quote_date, q.valid_until, q.status, '
                . 'q.customer_name, q.store_id, s.name AS store_name, s.code AS store_code, q.user_id, u.name AS created_by_name, '
                . 'q.total, q.discount_total, q.sent_at, q.converted_at, q.sale_id, '
                . 'sa.invoice_number, sa.total AS sale_total, sa.store_id AS sale_store_id, ss.name AS sale_store_name, '
                . '(SELECT COUNT(*) FROM quotation_items qi WHERE qi.quotation_id = q.id) AS item_count', false)
            ->join('stores s', 's.id = q.store_id', 'left')
            ->join('users u', 'u.id = q.user_id', 'left')
            ->join('sales sa', 'sa.id = q.sale_id', 'left')
            ->join('stores ss', 'ss.id = sa.store_id', 'left')
            ->where('q.company_id', Services::authContext()->companyId)
            ->whereIn('q.store_id', $this->scopedStoreIds() ?: [0]);
        if ($from = $this->request->getGet('from')) {
            $builder->where('COALESCE(q.quote_date, DATE(q.created_at)) >=', $from);
        }
        if ($to = $this->request->getGet('to')) {
            $builder->where('COALESCE(q.quote_date, DATE(q.created_at)) <=', substr((string) $to, 0, 10));
        }
        $quotes = $builder->orderBy('quote_date', 'DESC')->orderBy('q.id', 'DESC')->limit(2000)->get()->getResult();

        $today = date('Y-m-d');
        $rows = array_map(static function (object $q) use ($today): array {
            $open = in_array($q->status, ['draft', 'sent'], true);
            $outcome = match (true) {
                $q->status === 'converted' => 'converted',
                $q->status === 'cancelled' => 'cancelled',
                $open && $q->valid_until !== null && $q->valid_until < $today => 'expired',
                default => 'open',
            };
            $days = null;
            if ($q->status === 'converted' && $q->converted_at && $q->quote_date) {
                $days = max(0, (int) floor((strtotime(substr($q->converted_at, 0, 10)) - strtotime($q->quote_date)) / 86400));
            }

            return [
                'id' => (int) $q->id,
                'quote_number' => $q->quote_number,
                'quote_date' => $q->quote_date,
                'valid_until' => $q->valid_until,
                'status' => $q->status,
                'outcome' => $outcome,
                'customer_name' => $q->customer_name,
                'store_id' => (int) $q->store_id,
                'store_name' => $q->store_name,
                'store_code' => $q->store_code,
                'user_id' => $q->user_id === null ? null : (int) $q->user_id,
                'created_by_name' => $q->created_by_name,
                'item_count' => (int) $q->item_count,
                'total' => round((float) $q->total, 2),
                'discount_total' => round((float) $q->discount_total, 2),
                'sent_at' => $q->sent_at,
                'converted_at' => $q->converted_at,
                'days_to_convert' => $days,
                'invoice_number' => $q->invoice_number,
                'sale_total' => $q->sale_total === null ? null : round((float) $q->sale_total, 2),
                'sale_store_name' => $q->sale_store_id !== null && (int) $q->sale_store_id !== (int) $q->store_id ? $q->sale_store_name : null,
            ];
        }, $quotes);

        return $this->ok($rows);
    }

    /**
     * GET /api/v1/reports/cancelled-sales?store_id=&from=&to=&cashier_id=
     *
     * Every sale cancelled at the POS before payment (Cancel Sale), newest
     * first (latest 1000): who, when, where, why, who approved it, and the
     * lines the cart held. Branch and lines are recorded from the day this
     * report was added; an older cancel has only its count, amount and
     * reason, and is placed by its cashier's assigned branches.
     */
    public function cancelledSales()
    {
        $auth = Services::authContext();
        $db = Database::connect();
        $builder = $db->table('audit_logs al')
            ->select('al.id, al.user_id, al.user_name, al.created_at, al.changes')
            ->where('al.company_id', $auth->companyId)
            ->where('al.action', 'cart-void');
        if ($from = $this->request->getGet('from')) {
            $builder->where('al.created_at >=', $from);
        }
        if ($to = $this->request->getGet('to')) {
            $builder->where('al.created_at <=', self::endOfDay($to));
        }
        if ($cashier = (int) ($this->request->getGet('cashier_id') ?? 0)) {
            $builder->where('al.user_id', $cashier);
        }
        $events = $builder->orderBy('al.created_at', 'DESC')->orderBy('al.id', 'DESC')->limit(1000)->get()->getResult();

        // Which branches the caller may see (and asked for).
        $restricted = $auth->allowedStoreIds !== null || (string) ($this->request->getGet('store_id') ?? '') !== '';
        $storeIds = $this->scopedStoreIds();
        $legacyUsers = null;

        $rows = [];
        $storeRefs = $registerRefs = $customerRefs = [];
        foreach ($events as $e) {
            $c = json_decode((string) $e->changes, true) ?: [];
            $storeId = isset($c['store_id']) ? (int) $c['store_id'] : null;
            if ($restricted) {
                if ($storeId !== null) {
                    if (! in_array($storeId, $storeIds, true)) {
                        continue;
                    }
                } else {
                    // An older cancel: by the cashier's assigned branches.
                    $legacyUsers ??= array_map('intval', array_column($db->table('user_stores')->select('user_id')->distinct()
                        ->whereIn('store_id', $storeIds ?: [0])->get()->getResultArray(), 'user_id'));
                    if (! in_array((int) $e->user_id, $legacyUsers, true)) {
                        continue;
                    }
                }
            }
            $lines = is_array($c['lines'] ?? null) ? $c['lines'] : [];
            $rows[] = [
                'id' => (int) $e->id,
                'created_at' => $e->created_at,
                'cashier_id' => $e->user_id === null ? null : (int) $e->user_id,
                'cashier_name' => $e->user_name,
                'item_count' => (int) ($c['item_count'] ?? 0),
                'amount' => round((float) ($c['amount'] ?? 0), 2),
                'reason' => $c['reason'] ?? null,
                'approved_by' => $c['approved_by'] ?? null,
                'store_id' => $storeId,
                'register_id' => isset($c['register_id']) ? (int) $c['register_id'] : null,
                'customer_id' => isset($c['customer_id']) ? (int) $c['customer_id'] : null,
                'lines' => $lines,
                'lines_truncated' => ! empty($c['lines_truncated']),
                'units' => round(array_sum(array_map(static fn ($l) => empty($l['voided']) ? (float) ($l['qty'] ?? 0) : 0.0, $lines)), 3),
            ];
            $storeRefs[] = $storeId;
            $registerRefs[] = $rows[array_key_last($rows)]['register_id'];
            $customerRefs[] = $rows[array_key_last($rows)]['customer_id'];
        }

        $lookup = static function (string $table, string $select, array $ids) use ($db): array {
            $ids = array_values(array_unique(array_filter($ids)));
            $map = [];
            if ($ids !== []) {
                foreach ($db->table($table)->select($select)->whereIn('id', $ids)->get()->getResult() as $r) {
                    $map[(int) $r->id] = $r;
                }
            }

            return $map;
        };
        $stores = $lookup('stores', 'id, name, code', $storeRefs);
        $registers = $lookup('registers', 'id, name', $registerRefs);
        $customers = $lookup('customers', "id, CONCAT_WS(' ', first_name, last_name) AS name, customer_code", $customerRefs);

        foreach ($rows as &$row) {
            $row['store_name'] = $stores[$row['store_id']]->name ?? null;
            $row['store_code'] = $stores[$row['store_id']]->code ?? null;
            $row['register_name'] = $registers[$row['register_id']]->name ?? null;
            $row['customer_name'] = $customers[$row['customer_id']]->name ?? null;
        }
        unset($row);

        return $this->ok($rows);
    }

    /**
     * GET /api/v1/reports/stock-velocity?mode=slow|reorder&days=&store_id=
     *
     * How fast each stocked item sells at each branch, from the last 30
     * days of sales.
     *  - mode=slow: stock on hand that hasn't sold in `days` (default 60),
     *    with the money tied up in it, most money first.
     *  - mode=reorder: items that will run out within `days` (default 14)
     *    at the current pace, or are at/below their reorder level, with a
     *    suggested order that covers the next 30 days.
     *
     * The pace is units sold less units returned, over the last 30 days —
     * or over the days since the item first sold at that branch when that
     * is shorter (at least 7), so a new branch or a new product isn't
     * understated by dividing two weeks of sales by 30. Stock already on
     * an approved purchase order that hasn't been received yet counts
     * toward the 30 days, so an item that has been ordered drops off the
     * list instead of being suggested again. Quantities on draft orders
     * come back as `in_draft` — shown beside the suggestion, not taken off
     * it, since a draft may never be approved.
     */
    public function stockVelocity()
    {
        $mode = $this->request->getGet('mode') === 'reorder' ? 'reorder' : 'slow';
        $days = max(1, min((int) ($this->request->getGet('days') ?? ($mode === 'slow' ? 60 : 14)), 365));
        $db = Database::connect();
        $storeIds = $this->scopedStoreIds() ?: [0];
        $since30 = date('Y-m-d H:i:s', strtotime('-30 days'));

        $velocity = $db->table('sale_items si')
            ->select('si.product_id, sa.store_id, MAX(sa.sale_date) AS last_sold, MIN(sa.sale_date) AS first_sold, '
                . 'SUM(CASE WHEN sa.sale_date >= ' . $db->escape($since30) . ' THEN si.quantity ELSE 0 END) AS sold_30', false)
            ->join('sales sa', 'sa.id = si.sale_id')
            ->where('sa.status', 'completed')
            ->where('sa.is_training', 0)
            ->whereIn('sa.store_id', $storeIds)
            ->where('si.product_id IS NOT NULL', null, false)
            ->groupBy('si.product_id, sa.store_id')
            ->getCompiledSelect();

        $builder = $db->table('inventory i')
            ->select('i.product_id, i.store_id, i.quantity, i.reorder_level, p.name AS product_name, p.sku, s.name AS store_name, '
                . 'COALESCE(spp.cost_price, 0) AS cost_price, (i.quantity * COALESCE(spp.cost_price, 0)) AS cost_value, '
                . 'v.last_sold, COALESCE(v.sold_30, 0) AS sold_30, c.name AS category_name', false)
            ->join('products p', 'p.id = i.product_id')
            ->join('stores s', 's.id = i.store_id')
            ->join('categories c', 'c.id = p.category_id', 'left')
            ->join('store_product_prices spp', 'spp.product_id = i.product_id AND spp.store_id = i.store_id', 'left')
            ->join("({$velocity}) v", 'v.product_id = i.product_id AND v.store_id = i.store_id', 'left')
            ->where('p.is_active', 1)
            ->where('p.track_inventory', 1)
            ->whereIn('i.store_id', $storeIds);

        if ($mode === 'reorder') {
            $returned = $db->table('return_items ri')
                ->select('ri.product_id, r.store_id, SUM(ri.quantity) AS returned_30', false)
                ->join('returns r', 'r.id = ri.return_id')
                ->where('r.status', 'completed')
                ->where('r.return_date >=', $since30)
                ->whereIn('r.store_id', $storeIds)
                ->groupBy('ri.product_id, r.store_id')
                ->getCompiledSelect();
            $onOrder = $db->table('purchase_order_items poi')
                ->select("poi.product_id, po.store_id, SUM(CASE WHEN po.status = 'approved' THEN poi.quantity - COALESCE(poi.received_quantity, 0) ELSE 0 END) AS on_order, "
                    . "SUM(CASE WHEN po.status = 'draft' THEN poi.quantity ELSE 0 END) AS in_draft", false)
                ->join('purchase_orders po', 'po.id = poi.purchase_order_id')
                ->whereIn('po.status', ['approved', 'draft'])
                ->whereIn('po.store_id', $storeIds)
                ->groupBy('poi.product_id, po.store_id')
                ->getCompiledSelect();
            $builder->select('v.first_sold, COALESCE(rt.returned_30, 0) AS returned_30, COALESCE(oo.on_order, 0) AS on_order, COALESCE(oo.in_draft, 0) AS in_draft', false)
                ->join("({$returned}) rt", 'rt.product_id = i.product_id AND rt.store_id = i.store_id', 'left')
                ->join("({$onOrder}) oo", 'oo.product_id = i.product_id AND oo.store_id = i.store_id', 'left');
        }

        if ($mode === 'slow') {
            $cutoff = date('Y-m-d H:i:s', strtotime("-{$days} days"));
            $rows = $builder->where('i.quantity >', 0)
                ->groupStart()->where('v.last_sold IS NULL', null, false)->orWhere('v.last_sold <', $cutoff)->groupEnd()
                ->orderBy('cost_value', 'DESC')
                ->limit(1000)
                ->get()->getResult();
            foreach ($rows as $row) {
                $row->days_since = $row->last_sold ? (int) floor((time() - strtotime($row->last_sold)) / 86400) : null;
            }

            return $this->ok($rows);
        }

        $rows = $builder->groupStart()
            ->where('COALESCE(v.sold_30, 0) > 0', null, false)
            ->orWhere('(i.reorder_level > 0 AND i.quantity <= i.reorder_level)', null, false)
            ->groupEnd()
            ->get()->getResult();

        $out = [];
        $now = time();
        foreach ($rows as $row) {
            // Days of selling the pace is measured over: 30, or since the
            // first sale here when that's more recent — but at least 7, so
            // one sale yesterday isn't read as a pace for the month.
            $window = 30;
            if ($row->first_sold) {
                $window = min(30.0, max(7.0, ($now - strtotime($row->first_sold)) / 86400));
            }
            $netSold = max(0.0, (float) $row->sold_30 - (float) $row->returned_30);
            $perDay = $netSold / $window;
            // Below zero on hand means more was sold than was ever recorded
            // coming in — the shelf is empty either way, so it counts as 0.
            $qty = (float) $row->quantity;
            $onHand = max(0.0, $qty);
            $onOrder = max(0.0, (float) $row->on_order);
            $cover = $perDay > 0 ? $onHand / $perDay : null;
            // A level of 0 means no minimum at this branch: only selling
            // can put the item on the list then.
            $atLevel = (float) $row->reorder_level > 0 && $qty <= (float) $row->reorder_level;
            if (! $atLevel && ($cover === null || $cover >= $days)) {
                continue;
            }
            // Enough for the next 30 days of selling, and at least back above
            // the reorder level, less what is already on its way.
            $target = max(ceil($perDay * 30), (float) $row->reorder_level + 1);
            $row->per_day = round($perDay, 2);
            $row->days_cover = $cover === null ? null : round($cover, 1);
            $row->on_order = round($onOrder, 2);
            // Shown, not subtracted: a draft may never be approved.
            $row->in_draft = round((float) $row->in_draft, 2);
            $row->suggested_qty = max(0, (int) ceil($target - $onHand - $onOrder));
            $row->suggested_cost = round($row->suggested_qty * (float) $row->cost_price, 2);
            if ($row->suggested_qty > 0) {
                $out[] = $row;
            }
        }
        // Empty shelves first, then whatever runs out soonest; items listed
        // only for being at their reorder level (no recent sales) last.
        usort($out, static fn ($a, $b) => [(float) $a->quantity > 0, $a->days_cover ?? PHP_INT_MAX] <=> [(float) $b->quantity > 0, $b->days_cover ?? PHP_INT_MAX]);

        return $this->ok(array_slice($out, 0, 1000));
    }

    /**
     * GET /api/v1/reports/receivables — every customer who owes, with how
     * long it has been owed (oldest charges are paid off first), their
     * limit, and when they last paid. Company-wide: utang belongs to the
     * customer, not a branch.
     */
    public function receivables()
    {
        $db = Database::connect();
        $owing = $db->table('customer_account_entries e')
            ->select("e.customer_id, SUM(e.amount) AS balance, MAX(CASE WHEN e.type = 'payment' THEN e.created_at END) AS last_payment, "
                . "MAX(CASE WHEN e.type = 'charge' THEN e.created_at END) AS last_charge, "
                . 'c.name, c.customer_code, c.mobile, c.credit_limit', false)
            ->join('customers c', 'c.id = e.customer_id')
            ->where('e.company_id', Services::authContext()->companyId)
            ->groupBy('e.customer_id, c.name, c.customer_code, c.mobile, c.credit_limit')
            ->having('balance >', 0)
            ->orderBy('balance', 'DESC')
            ->get()->getResult();

        $accounts = Services::customerAccounts();
        foreach ($owing as $row) {
            $row->balance = round((float) $row->balance, 2);
            foreach ($accounts->aging((int) $row->customer_id, $row->balance) as $key => $value) {
                $row->{$key} = $value;
            }
        }

        return $this->ok($owing);
    }

    /**
     * GET /api/v1/reports/returns-by-product?store_id=&from=&to=
     * What comes back most, why, and how often against what sold in the
     * same period (the return rate).
     */
    public function returnsByProduct()
    {
        $db = Database::connect();
        $builder = $db->table('return_items ri')
            ->select("ri.product_id, COALESCE(p.name, si.product_name, 'Item') AS product_name, p.sku, "
                . 'COUNT(DISTINCT r.id) AS return_count, SUM(ri.quantity) AS quantity, SUM(ri.refund_amount) AS refund_total, '
                . "GROUP_CONCAT(DISTINCT r.reason ORDER BY r.reason SEPARATOR ' · ') AS reasons", false)
            ->join('returns r', 'r.id = ri.return_id')
            ->join('stores st', 'st.id = r.store_id')
            ->join('products p', 'p.id = ri.product_id', 'left')
            ->join('sale_items si', 'si.id = ri.sale_item_id', 'left')
            ->where('st.company_id', Services::authContext()->companyId)
            ->where('r.status', SalesReturnModel::STATUS_COMPLETED)
            ->whereIn('r.store_id', $this->scopedStoreIds() ?: [0]);
        if ($from = $this->request->getGet('from')) {
            $builder->where('r.return_date >=', $from);
        }
        if ($to = $this->request->getGet('to')) {
            $builder->where('r.return_date <=', self::endOfDay($to));
        }
        $rows = $builder->groupBy('ri.product_id, p.name, p.sku, si.product_name')->orderBy('refund_total', 'DESC')->limit(500)->get()->getResult();

        // Sold in the same period, for the return rate.
        $ids = array_values(array_filter(array_map(static fn ($r) => (int) $r->product_id, $rows)));
        $sold = [];
        if ($ids !== []) {
            $soldBuilder = model(SaleItemModel::class)->builder()
                ->select('sale_items.product_id, SUM(sale_items.quantity) AS sold')
                ->join('sales', 'sales.id = sale_items.sale_id')
                ->whereIn('sale_items.product_id', $ids);
            $this->applyCompletedSalesFilters($soldBuilder);
            foreach ($soldBuilder->groupBy('sale_items.product_id')->get()->getResult() as $s) {
                $sold[(int) $s->product_id] = (float) $s->sold;
            }
        }
        foreach ($rows as $row) {
            $row->sold = $sold[(int) $row->product_id] ?? null;
        }

        return $this->ok($rows);
    }

    /** Units returned per return, as a derived table to join on. */
    private const RETURN_UNITS = '(SELECT return_id, SUM(quantity) AS units FROM return_items GROUP BY return_id)';

    /**
     * GET /api/v1/reports/returns-summary?store_id=&from=&to=
     * Refunds day by day, with the period's split by reason and by how
     * the money went back (cash, GCash, exchange credit…).
     */
    public function returnsSummary()
    {
        $days = $this->returnsBuilder()
            ->select('DATE(r.return_date) AS date, COUNT(*) AS return_count, COALESCE(SUM(ri.units), 0) AS units, '
                . 'COALESCE(SUM(r.total_refund), 0) AS refund_total, '
                . "COALESCE(SUM(CASE WHEN r.refund_method = 'cash' THEN r.total_refund ELSE 0 END), 0) AS cash_total", false)
            ->join(self::RETURN_UNITS . ' ri', 'ri.return_id = r.id', 'left', false)
            ->groupBy('DATE(r.return_date)')->orderBy('date', 'DESC')
            ->get()->getResult();

        $reasons = $this->returnsBuilder()
            ->select("COALESCE(NULLIF(r.reason, ''), 'No reason given') AS reason, COUNT(*) AS return_count, COALESCE(SUM(r.total_refund), 0) AS refund_total", false)
            ->groupBy("COALESCE(NULLIF(r.reason, ''), 'No reason given')")->orderBy('refund_total', 'DESC')
            ->get()->getResult();

        $methods = $this->returnsBuilder()
            ->select("COALESCE(r.refund_method, 'cash') AS method, COUNT(*) AS return_count, COALESCE(SUM(r.total_refund), 0) AS refund_total", false)
            ->groupBy("COALESCE(r.refund_method, 'cash')")->orderBy('refund_total', 'DESC')
            ->get()->getResult();

        return $this->ok(['days' => $days, 'reasons' => $reasons, 'methods' => $methods]);
    }

    /**
     * GET /api/v1/reports/returns-by-cashier?store_id=&from=&to=
     * Who handed refunds out, against what they sold — a cashier refunding
     * far more than the others is worth a look. `self_approved` counts
     * returns nobody else signed off on (approval off, or the cashier
     * approved their own).
     */
    public function returnsByCashier()
    {
        $rows = $this->returnsBuilder()
            ->select('r.user_id, u.name AS cashier_name, COUNT(*) AS return_count, COALESCE(SUM(ri.units), 0) AS units, '
                . 'COALESCE(SUM(r.total_refund), 0) AS refund_total, '
                . "COALESCE(SUM(CASE WHEN r.refund_method = 'cash' THEN r.total_refund ELSE 0 END), 0) AS cash_total, "
                . 'SUM(CASE WHEN r.approved_by IS NULL OR r.approved_by = r.user_id THEN 1 ELSE 0 END) AS self_approved, '
                . "GROUP_CONCAT(DISTINCT ap.name ORDER BY ap.name SEPARATOR ', ') AS approvers", false)
            ->join(self::RETURN_UNITS . ' ri', 'ri.return_id = r.id', 'left', false)
            ->join('users u', 'u.id = r.user_id', 'left')
            ->join('users ap', 'ap.id = r.approved_by AND r.approved_by <> r.user_id', 'left')
            ->groupBy('r.user_id, u.name')->orderBy('refund_total', 'DESC')
            ->get()->getResult();

        $sales = model(SaleModel::class)->builder()->select('sales.user_id, COALESCE(SUM(sales.total), 0) AS sales_total', false);
        $this->applyCompletedSalesFilters($sales);
        $sold = [];
        foreach ($sales->groupBy('sales.user_id')->get()->getResult() as $s) {
            $sold[(int) $s->user_id] = (float) $s->sales_total;
        }
        foreach ($rows as $row) {
            $row->sales_total = $sold[(int) $row->user_id] ?? 0.0;
        }

        return $this->ok($rows);
    }

    /** GET /api/v1/reports/returns-by-branch?from=&to= — refunds per branch, against what each sold. */
    public function returnsByBranch()
    {
        $rows = $this->returnsBuilder()
            ->select('r.store_id, st.name AS store_name, st.code AS store_code, COUNT(*) AS return_count, COALESCE(SUM(ri.units), 0) AS units, '
                . 'COALESCE(SUM(r.total_refund), 0) AS refund_total', false)
            ->join(self::RETURN_UNITS . ' ri', 'ri.return_id = r.id', 'left', false)
            ->groupBy('r.store_id, st.name, st.code')->orderBy('refund_total', 'DESC')
            ->get()->getResult();

        $sales = model(SaleModel::class)->builder()->select('sales.store_id, COALESCE(SUM(sales.total), 0) AS sales_total', false);
        $this->applyCompletedSalesFilters($sales);
        $sold = [];
        foreach ($sales->groupBy('sales.store_id')->get()->getResult() as $s) {
            $sold[(int) $s->store_id] = (float) $s->sales_total;
        }
        foreach ($rows as $row) {
            $row->sales_total = $sold[(int) $row->store_id] ?? 0.0;
        }

        return $this->ok($rows);
    }

    /**
     * GET /api/v1/reports/purchases-by-supplier?store_id=&from=&to=
     * What was ordered from each supplier in the period (by order date),
     * what has arrived, what is still open, and how long deliveries take.
     */
    public function purchasesBySupplier()
    {
        $builder = Database::connect()->table('purchase_orders po')
            ->select('po.supplier_id, sp.name AS supplier_name, COUNT(*) AS order_count, '
                . "SUM(CASE WHEN po.status = 'received' THEN 1 ELSE 0 END) AS received_count, "
                . "COALESCE(SUM(CASE WHEN po.status = 'received' THEN po.total ELSE 0 END), 0) AS received_total, "
                . "SUM(CASE WHEN po.status IN ('draft', 'approved') THEN 1 ELSE 0 END) AS open_count, "
                . "COALESCE(SUM(CASE WHEN po.status IN ('draft', 'approved') THEN po.total ELSE 0 END), 0) AS open_total, "
                . "AVG(CASE WHEN po.status = 'received' AND po.received_date IS NOT NULL THEN DATEDIFF(po.received_date, po.order_date) END) AS avg_lead_days, "
                . 'MAX(po.order_date) AS last_order', false)
            ->join('suppliers sp', 'sp.id = po.supplier_id', 'left')
            ->where('po.company_id', Services::authContext()->companyId)
            ->where('po.status !=', PurchaseOrderModel::STATUS_CANCELLED)
            ->whereIn('po.store_id', $this->scopedStoreIds() ?: [0]);
        if ($from = $this->request->getGet('from')) {
            $builder->where('po.order_date >=', $from);
        }
        if ($to = $this->request->getGet('to')) {
            $builder->where('po.order_date <=', self::endOfDay($to));
        }

        return $this->ok($builder->groupBy('po.supplier_id, sp.name')->orderBy('received_total', 'DESC')->get()->getResult());
    }

    /**
     * GET /api/v1/reports/cash-variance?store_id=&from=&to=
     * Drawer counts by cashier over many shifts (by closing date): how
     * often and by how much they came up short or over.
     */
    public function cashVariance()
    {
        $db = Database::connect();
        $builder = $db->table('cash_sessions cs')
            ->select('cs.user_id, u.name AS cashier_name, COUNT(*) AS shifts, '
                . 'SUM(CASE WHEN cs.difference < 0 THEN 1 ELSE 0 END) AS short_count, '
                . 'COALESCE(SUM(CASE WHEN cs.difference < 0 THEN cs.difference ELSE 0 END), 0) AS short_total, '
                . 'SUM(CASE WHEN cs.difference > 0 THEN 1 ELSE 0 END) AS over_count, '
                . 'COALESCE(SUM(CASE WHEN cs.difference > 0 THEN cs.difference ELSE 0 END), 0) AS over_total, '
                . 'COALESCE(SUM(cs.difference), 0) AS net, COALESCE(MIN(cs.difference), 0) AS worst_short', false)
            ->join('registers rg', 'rg.id = cs.register_id')
            ->join('users u', 'u.id = cs.user_id', 'left')
            ->where('cs.status', 'closed')
            ->whereIn('rg.store_id', $this->scopedStoreIds() ?: [0]);
        if ($from = $this->request->getGet('from')) {
            $builder->where('cs.closed_at >=', $from);
        }
        if ($to = $this->request->getGet('to')) {
            $builder->where('cs.closed_at <=', self::endOfDay($to));
        }

        return $this->ok($builder->groupBy('cs.user_id, u.name')->orderBy('short_total', 'ASC')->get()->getResult());
    }

    /**
     * GET /api/v1/reports/loyalty-points?from=&to=
     * Points each customer earned and used in the period, and what they
     * hold now. `outstanding` is every point still on a card — what the
     * business still owes its customers in rewards.
     */
    public function loyaltyPoints()
    {
        $db = Database::connect();
        $companyId = Services::authContext()->companyId;
        $builder = $db->table('loyalty_point_transactions t')
            ->select('t.customer_id, c.name, c.customer_code, lc.card_number, COALESCE(lc.points, 0) AS points_now, '
                . 'COALESCE(SUM(CASE WHEN t.points_delta > 0 THEN t.points_delta ELSE 0 END), 0) AS earned, '
                . 'COALESCE(SUM(CASE WHEN t.points_delta < 0 THEN -t.points_delta ELSE 0 END), 0) AS used, '
                . 'MAX(t.created_at) AS last_activity', false)
            ->join('customers c', 'c.id = t.customer_id')
            ->join('loyalty_cards lc', 'lc.id = t.loyalty_card_id', 'left')
            ->where('c.company_id', $companyId);
        if ($from = $this->request->getGet('from')) {
            $builder->where('t.created_at >=', $from);
        }
        if ($to = $this->request->getGet('to')) {
            $builder->where('t.created_at <=', self::endOfDay($to));
        }
        $rows = $builder->groupBy('t.customer_id, c.name, c.customer_code, lc.card_number, lc.points')->orderBy('earned', 'DESC')->limit(1000)->get()->getResult();

        $outstanding = $db->table('loyalty_cards lc')
            ->selectSum('lc.points', 'points')
            ->join('customers c', 'c.id = lc.customer_id')
            ->where('c.company_id', $companyId)
            ->get()->getRow();
        $company = model(CompanyModel::class)->find($companyId);

        return $this->ok([
            'rows' => $rows,
            'outstanding' => (int) ($outstanding->points ?? 0),
            'points_per_100' => (float) ($company->loyalty_points_per_100 ?? 0),
        ]);
    }

    /**
     * GET /api/v1/reports/returns-voids-book?store_id=&from=&to=
     * Every refund, return and voided sale in one dated list — the
     * register of money taken back, kept beside the Sales Book.
     */
    public function returnsVoidsBook()
    {
        $db = Database::connect();
        $storeIds = $this->scopedStoreIds() ?: [0];
        $from = $this->request->getGet('from');
        $to = $this->request->getGet('to');

        $returns = $db->table('returns r')
            ->select("r.return_date AS date, 'return' AS kind, r.return_number AS document, sa.invoice_number, st.name AS store_name, "
                . 'u.name AS cashier_name, ap.name AS approved_by, r.reason, r.refund_method, r.total_refund AS amount', false)
            ->join('stores st', 'st.id = r.store_id')
            ->join('sales sa', 'sa.id = r.sale_id', 'left')
            ->join('users u', 'u.id = r.user_id', 'left')
            ->join('users ap', 'ap.id = r.approved_by', 'left')
            ->where('st.company_id', Services::authContext()->companyId)
            ->where('r.status', SalesReturnModel::STATUS_COMPLETED)
            ->whereIn('r.store_id', $storeIds);
        if ($from) {
            $returns->where('r.return_date >=', $from);
        }
        if ($to) {
            $returns->where('r.return_date <=', self::endOfDay($to));
        }

        // A voided sale is dated by when it was voided, from the audit trail.
        $voids = $db->table('sales sa')
            ->select("COALESCE(al.created_at, sa.updated_at) AS date, 'void' AS kind, sa.invoice_number AS document, sa.invoice_number, sa.store_name, "
                . "al.user_name AS cashier_name, NULL AS approved_by, JSON_UNQUOTE(JSON_EXTRACT(al.changes, '$.reason.new')) AS reason, NULL AS refund_method, sa.total AS amount", false)
            ->join('audit_logs al', "al.entity_id = sa.id AND al.entity_type = 'Sale' AND al.action = 'void'", 'left')
            ->where('sa.company_id', Services::authContext()->companyId)
            ->where('sa.status', 'voided')
            ->where('sa.is_training', 0)
            ->whereIn('sa.store_id', $storeIds);
        if ($from) {
            $voids->where('COALESCE(al.created_at, sa.updated_at) >=', $from);
        }
        if ($to) {
            $voids->where('COALESCE(al.created_at, sa.updated_at) <=', self::endOfDay($to));
        }

        $rows = array_merge($returns->get()->getResult(), $voids->get()->getResult());
        foreach ($rows as $row) {
            if ($row->reason === 'null') {
                $row->reason = null;
            }
        }
        usort($rows, static fn ($a, $b) => strcmp((string) $a->date, (string) $b->date));

        return $this->ok($rows);
    }

    private const DETAIL_LIMIT = 5000;

    /**
     * Sales in the caller's branches for the detail reports, with every
     * filter the screen offers: branch, dates, cashier, payment method,
     * status (completed — the default — voided, or both) and a search on
     * invoice or customer. Training sales never count.
     */
    private function detailSalesBuilder(string $alias = 's'): BaseBuilder
    {
        $get = fn (string $key) => trim((string) ($this->request->getGet($key) ?? ''));
        $builder = Database::connect()->table("sales {$alias}")
            ->where("{$alias}.company_id", Services::authContext()->companyId)
            ->whereIn("{$alias}.store_id", $this->scopedStoreIds() ?: [0])
            ->where("{$alias}.is_training", 0);

        $status = $get('status');
        $builder->whereIn("{$alias}.status", $status === 'all' ? ['completed', 'voided'] : [$status === 'voided' ? 'voided' : 'completed']);
        if ($from = $get('from')) {
            $builder->where("{$alias}.sale_date >=", $from);
        }
        if ($to = $get('to')) {
            $builder->where("{$alias}.sale_date <=", self::endOfDay($to));
        }
        if ($get('cashier_id') !== '') {
            $builder->where("{$alias}.user_id", (int) $get('cashier_id'));
        }
        if ($get('method') !== '') {
            $builder->where("EXISTS (SELECT 1 FROM payments pm WHERE pm.sale_id = {$alias}.id AND pm.method = " . Database::connect()->escape(strtolower($get('method'))) . ')', null, false);
        }
        if ($get('sale_id') !== '') {
            $builder->where("{$alias}.id", (int) $get('sale_id'));
        }
        if ($get('q') !== '') {
            $builder->groupStart()->like("{$alias}.invoice_number", $get('q'))->orLike("{$alias}.customer_name", $get('q'))->orLike("{$alias}.transaction_no", $get('q'))->groupEnd();
        }

        return $builder;
    }

    /**
     * GET /api/v1/reports/cashiers?store_id=
     * Who can be picked in a report's Cashier filter: the people who ring up
     * sales — active Cashiers and Cashier Supervisors in the caller's
     * branches — plus anyone who actually made a sale there (a former
     * cashier, or one whose role has since changed). Not baggers, managers
     * or admins who never sell. Needs only reports.view, not users.view.
     */
    public function cashierOptions()
    {
        $auth = Services::authContext();
        $db = Database::connect();
        $storeIds = $this->scopedStoreIds() ?: [0];
        $restricted = $auth->allowedStoreIds !== null || (string) ($this->request->getGet('store_id') ?? '') !== '';

        // By role, not by the sales.create permission: every admin role holds
        // that too, but only these roles can open the POS (see the frontend's
        // posAccess.ts) — so only they ever ring anything up.
        $sellers = $db->table('users u')
            ->select('u.id')
            ->join('roles r', 'r.id = u.role_id')
            ->where('u.company_id', $auth->companyId)
            ->where('u.is_active', 1)
            ->whereIn('r.name', ['Cashier', 'Cashier Supervisor']);
        if ($restricted) {
            $sellers->whereIn('u.id', static fn (BaseBuilder $b) => $b->select('user_id')->from('user_stores')->whereIn('store_id', $storeIds));
        }
        $ids = array_map('intval', array_column($sellers->get()->getResultArray(), 'id'));

        $soldIds = $db->table('sales')->select('user_id')->distinct()
            ->where('company_id', $auth->companyId)->whereIn('store_id', $storeIds)->where('user_id IS NOT NULL', null, false)
            ->get()->getResultArray();
        $ids = array_values(array_unique([...$ids, ...array_map('intval', array_column($soldIds, 'user_id'))]));

        if ($ids === []) {
            return $this->ok([]);
        }

        return $this->ok($db->table('users')->select('id, name')->whereIn('id', $ids)->orderBy('name')->get()->getResult());
    }

    /**
     * GET /api/v1/reports/payment-details?store_id=&from=&to=&cashier_id=&method=&status=&q=&ref=&sale_id=
     * One row per payment — method, amount and every reference number the
     * cashier typed (approval code, trace no., last 4 digits…), with the
     * sale it paid for. For matching GCash/card settlements against the
     * bank. `ref` searches all four reference fields; `q` the invoice or
     * customer. Newest first, at most 5,000 rows.
     */
    public function paymentDetails()
    {
        $method = strtolower(trim((string) ($this->request->getGet('method') ?? '')));
        $ref = trim((string) ($this->request->getGet('ref') ?? ''));

        $builder = $this->detailSalesBuilder()
            ->select('p.id, p.sale_id, p.method, p.amount, p.reference, p.reference_2, p.reference_3, p.reference_4, p.paid_at, '
                . 's.invoice_number, s.sale_date, s.status, s.customer_name, s.change_due, st.name AS store_name, st.code AS store_code, '
                . 'rg.name AS register_name, COALESCE(u.name, s.cashier_name) AS cashier_name', false)
            ->join('payments p', 'p.sale_id = s.id')
            ->join('stores st', 'st.id = s.store_id', 'left')
            ->join('registers rg', 'rg.id = s.register_id', 'left')
            ->join('users u', 'u.id = s.user_id', 'left');
        if ($method !== '') {
            $builder->where('p.method', $method);
        }
        if ($ref !== '') {
            $builder->groupStart()->like('p.reference', $ref)->orLike('p.reference_2', $ref)->orLike('p.reference_3', $ref)->orLike('p.reference_4', $ref)->groupEnd();
        }
        $rows = $builder->orderBy('s.sale_date', 'DESC')->orderBy('p.id', 'ASC')->limit(5001)->get()->getResult();

        $truncated = count($rows) > 5000;

        return $this->ok(array_slice($rows, 0, 5000), '', ['truncated' => $truncated]);
    }

    /**
     * GET /api/v1/reports/sales-detail?store_id=&from=&to=&cashier_id=&method=&status=&q=
     * One row per sale: when, where, who, for whom, what it came to, how it
     * was paid, and anything refunded since. Newest first, at most 5,000
     * rows — narrow the dates for more.
     */
    public function salesDetail()
    {
        $rows = $this->detailSalesBuilder()
            ->select('s.id, s.invoice_number, s.transaction_no, s.sale_date, s.status, st.name AS store_name, st.code AS store_code, rg.name AS register_name, '
                . 'COALESCE(u.name, s.cashier_name) AS cashier_name, s.customer_name, s.subtotal, s.discount_total, s.tax_total, s.total, s.change_due, '
                . '(SELECT COALESCE(SUM(si.quantity), 0) FROM sale_items si WHERE si.sale_id = s.id) AS units, '
                . '(SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS line_count, '
                . "(SELECT GROUP_CONCAT(CONCAT(p.method, ':', p.amount) ORDER BY p.id SEPARATOR '|') FROM payments p WHERE p.sale_id = s.id) AS payments, "
                . "(SELECT COALESCE(SUM(r.total_refund), 0) FROM returns r WHERE r.sale_id = s.id AND r.status = 'completed') AS refunded", false)
            ->join('stores st', 'st.id = s.store_id', 'left')
            ->join('registers rg', 'rg.id = s.register_id', 'left')
            ->join('users u', 'u.id = s.user_id', 'left')
            ->orderBy('s.sale_date', 'DESC')->orderBy('s.id', 'DESC')
            ->limit(self::DETAIL_LIMIT)
            ->get()->getResult();

        return $this->ok($rows, '', ['limit' => self::DETAIL_LIMIT, 'truncated' => count($rows) >= self::DETAIL_LIMIT]);
    }

    /**
     * GET /api/v1/reports/sales-items?…same filters…&sale_id=
     * One row per line sold: the product as it was named on the receipt,
     * its category, quantity, price, discount, VAT, line total and cost.
     * With sale_id, just that sale's lines (the screen's row drill-down).
     * At most 10,000 rows.
     */
    public function salesItems()
    {
        $rows = $this->detailSalesBuilder()
            ->select('si.id, s.id AS sale_id, s.invoice_number, s.sale_date, s.status, st.name AS store_name, st.code AS store_code, '
                . 'COALESCE(u.name, s.cashier_name) AS cashier_name, s.customer_name, si.product_id, si.product_name, si.product_sku, '
                . "COALESCE(c.name, 'Uncategorized') AS category_name, si.quantity, si.unit_price, si.discount, si.discount_type, "
                . 'si.tax_type, si.tax_amount, si.line_total, COALESCE(si.unit_cost, spp.cost_price) AS unit_cost', false)
            ->join('sale_items si', 'si.sale_id = s.id')
            ->join('stores st', 'st.id = s.store_id', 'left')
            ->join('users u', 'u.id = s.user_id', 'left')
            ->join('products p', 'p.id = si.product_id', 'left')
            ->join('categories c', 'c.id = p.category_id', 'left')
            ->join('store_product_prices spp', 'spp.product_id = si.product_id AND spp.store_id = s.store_id', 'left')
            ->orderBy('s.sale_date', 'DESC')->orderBy('s.id', 'DESC')->orderBy('si.id', 'ASC')
            ->limit(self::DETAIL_LIMIT * 2)
            ->get()->getResult();

        return $this->ok($rows, '', ['limit' => self::DETAIL_LIMIT * 2, 'truncated' => count($rows) >= self::DETAIL_LIMIT * 2]);
    }

    /**
     * GET /api/v1/reports/dashboard?store_id=&date=
     *
     * Everything the Back Office home screen shows, in one round trip.
     * `date` defaults to today. For today, the comparison is yesterday up
     * to this same time of day — comparing a half-finished day against a
     * whole one would always read as a drop. For a past date it is the
     * whole day before.
     *
     * Profit is included only for callers who can see reports (it reveals
     * costs); for everyone else it is null.
     */
    public function dashboard()
    {
        $auth = Services::authContext();
        $db = Database::connect();
        $storeIds = $this->scopedStoreIds() ?: [0];
        $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $this->request->getGet('date')) ? (string) $this->request->getGet('date') : date('Y-m-d');
        $isToday = $date === date('Y-m-d');
        $prevDate = date('Y-m-d', strtotime("{$date} -1 day"));
        $start = "{$date} 00:00:00";
        $end = "{$date} 23:59:59";
        $prevStart = "{$prevDate} 00:00:00";
        $prevEnd = $isToday ? $prevDate . ' ' . date('H:i:s') : "{$prevDate} 23:59:59";
        $canSeeProfit = in_array('reports.view', $auth->permissions, true);

        $sales = fn (string $from, string $to): BaseBuilder => $db->table('sales')
            ->where('sales.status', 'completed')
            ->where('sales.is_training', 0)
            ->where('sales.company_id', $auth->companyId)
            ->whereIn('sales.store_id', $storeIds)
            ->where('sales.sale_date >=', $from)
            ->where('sales.sale_date <=', $to);

        // ── Headline figures, for the day and the comparison window ──
        $figures = function (string $from, string $to) use ($sales, $canSeeProfit): array {
            $s = $sales($from, $to)
                ->select('COUNT(*) AS n, COALESCE(SUM(sales.total), 0) AS total, COUNT(DISTINCT sales.customer_id) AS customers', false)
                ->get()->getRow();
            $items = $sales($from, $to)
                ->select('COALESCE(SUM(sale_items.quantity), 0) AS units'
                    . ($canSeeProfit ? ', COALESCE(SUM(' . self::LINE_NET . ' - ' . self::LINE_COST . '), 0) AS profit, COALESCE(SUM(' . self::LINE_NET . '), 0) AS net' : ''), false)
                ->join('sale_items', 'sale_items.sale_id = sales.id')
                ->join('store_product_prices spp', 'spp.product_id = sale_items.product_id AND spp.store_id = sales.store_id', 'left')
                ->get()->getRow();

            return [
                'sales' => round((float) $s->total, 2),
                'transactions' => (int) $s->n,
                'average' => (int) $s->n > 0 ? round((float) $s->total / (int) $s->n, 2) : 0.0,
                'units' => round((float) $items->units, 3),
                'customers' => (int) $s->customers,
                'profit' => $canSeeProfit ? round((float) $items->profit, 2) : null,
                'net' => $canSeeProfit ? round((float) $items->net, 2) : null,
            ];
        };
        $today = $figures($start, $end);
        $previous = $figures($prevStart, $prevEnd);

        // ── Hour by hour, today and the day before (whole day, for the chart) ──
        $hourly = fn (string $from, string $to) => $sales($from, $to)
            ->select('HOUR(sales.sale_date) AS hour, COUNT(*) AS sale_count, COALESCE(SUM(sales.total), 0) AS total', false)
            ->groupBy('HOUR(sales.sale_date)')->get()->getResult();

        // ── The last 14 days ending on the date ──
        $trendFrom = date('Y-m-d', strtotime("{$date} -13 days")) . ' 00:00:00';
        $trend = $sales($trendFrom, $end)
            ->select('DATE(sales.sale_date) AS date, COUNT(*) AS sale_count, COALESCE(SUM(sales.total), 0) AS total', false)
            ->groupBy('DATE(sales.sale_date)')->orderBy('date', 'ASC')->get()->getResult();

        // ── What sold ──
        $topProducts = $sales($start, $end)
            ->select("sale_items.product_id, COALESCE(p.name, sale_items.product_name) AS product_name, SUM(sale_items.quantity) AS total_quantity, SUM(sale_items.line_total) AS total_revenue", false)
            ->join('sale_items', 'sale_items.sale_id = sales.id')
            ->join('products p', 'p.id = sale_items.product_id', 'left')
            ->groupBy('sale_items.product_id, p.name, sale_items.product_name')
            ->orderBy('total_revenue', 'DESC')->limit(6)->get()->getResult();
        $categories = $sales($start, $end)
            ->select("c.id AS category_id, COALESCE(c.name, 'Uncategorized') AS name, SUM(sale_items.line_total) AS total", false)
            ->join('sale_items', 'sale_items.sale_id = sales.id')
            ->join('products p', 'p.id = sale_items.product_id', 'left')
            ->join('categories c', 'c.id = p.category_id', 'left')
            ->groupBy('c.id, c.name')->orderBy('total', 'DESC')->limit(6)->get()->getResult();

        // ── How they paid: cash is what was kept, not what was handed over ──
        $payments = $sales($start, $end)
            ->select('p.method, COUNT(*) AS payment_count, COALESCE(SUM(p.amount), 0) AS total_amount', false)
            ->join('payments p', 'p.sale_id = sales.id')
            ->groupBy('p.method')->get()->getResult();
        $change = (float) ($sales($start, $end)->selectSum('sales.change_due', 'c')->get()->getRow()->c ?? 0);
        foreach ($payments as $row) {
            if ($row->method === \App\Models\PaymentModel::METHOD_CASH) {
                $row->total_amount = number_format(max(0, (float) $row->total_amount - $change), 2, '.', '');
            }
        }
        usort($payments, static fn ($a, $b) => (float) $b->total_amount <=> (float) $a->total_amount);

        $byStore = $sales($start, $end)
            ->select('sales.store_id, s.name AS store_name, s.code AS store_code, COUNT(*) AS transaction_count, COALESCE(SUM(sales.total), 0) AS total_sales', false)
            ->join('stores s', 's.id = sales.store_id', 'left')
            ->groupBy('sales.store_id, s.name, s.code')->orderBy('total_sales', 'DESC')->get()->getResult();

        $recent = $sales($start, $end)
            ->select("sales.id, sales.invoice_number, sales.sale_date, sales.total, sales.customer_name, sales.store_name, u.name AS cashier_name, "
                . "(SELECT GROUP_CONCAT(DISTINCT pm.method ORDER BY pm.method SEPARATOR ',') FROM payments pm WHERE pm.sale_id = sales.id) AS methods", false)
            ->join('users u', 'u.id = sales.user_id', 'left')
            ->orderBy('sales.sale_date', 'DESC')->limit(8)->get()->getResult();

        // ── Stock that needs attention (as of now) ──
        $lowStock = $db->table('inventory')
            ->select('inventory.id, inventory.product_id, inventory.store_id, inventory.quantity, inventory.reorder_level, p.name AS product_name, p.sku, s.name AS store_name')
            ->join('products p', 'p.id = inventory.product_id')
            ->join('stores s', 's.id = inventory.store_id')
            ->where('p.is_active', 1)
            ->where('inventory.quantity <=', 'inventory.reorder_level', false)
            ->whereIn('inventory.store_id', $storeIds)
            ->orderBy('inventory.quantity', 'ASC')->limit(8)->get()->getResult();
        $stockCounts = $db->table('inventory')
            ->select('COUNT(*) AS low, COALESCE(SUM(CASE WHEN inventory.quantity <= 0 THEN 1 ELSE 0 END), 0) AS out_of_stock', false)
            ->join('products p', 'p.id = inventory.product_id')
            ->where('p.is_active', 1)
            ->where('inventory.quantity <=', 'inventory.reorder_level', false)
            ->whereIn('inventory.store_id', $storeIds)
            ->get()->getRow();

        // ── The day's other money and people signals ──
        $refunds = $db->table('returns r')
            ->select('COUNT(*) AS n, COALESCE(SUM(r.total_refund), 0) AS total', false)
            ->where('r.status', SalesReturnModel::STATUS_COMPLETED)
            ->whereIn('r.store_id', $storeIds)
            ->where('r.return_date >=', $start)->where('r.return_date <=', $end)
            ->get()->getRow();
        $openDrawers = (int) $db->table('cash_sessions cs')
            ->join('registers rg', 'rg.id = cs.register_id')
            ->where('cs.status', 'open')
            ->whereIn('rg.store_id', $storeIds)
            ->countAllResults();
        $voids = (int) $this->voidEventsBuilder($date, $date)->countAllResults();
        $utang = $db->query(
            'SELECT COUNT(*) AS n, COALESCE(SUM(b), 0) AS total FROM (SELECT SUM(amount) AS b FROM customer_account_entries WHERE company_id = ? GROUP BY customer_id HAVING b > 0) owing',
            [$auth->companyId]
        )->getRow();

        return $this->ok([
            'date' => $date,
            'is_today' => $isToday,
            // The server's hour: sale times are stored on the server's clock, so the chart's 'now' must be too.
            'now_hour' => (int) date('G'),
            'compare_label' => $isToday ? 'same time yesterday' : 'the day before',
            // Kept for older clients.
            'today_sales' => $today['sales'],
            'today_transactions' => $today['transactions'],
            'average_transaction' => $today['average'],
            'figures' => $today,
            'previous' => $previous,
            'hourly' => $hourly($start, $end),
            'hourly_previous' => $hourly($prevStart, "{$prevDate} 23:59:59"),
            'trend' => $trend,
            'top_products' => $topProducts,
            'categories' => $categories,
            'payment_breakdown' => $payments,
            'sales_by_store' => $byStore,
            'recent_sales' => $recent,
            'low_stock' => $lowStock,
            'low_stock_count' => (int) $stockCounts->low,
            'out_of_stock_count' => (int) $stockCounts->out_of_stock,
            'refunds' => ['count' => (int) $refunds->n, 'total' => round((float) $refunds->total, 2)],
            'open_drawers' => $openDrawers,
            'voids' => $voids,
            'utang' => ['customers' => (int) $utang->n, 'total' => round((float) $utang->total, 2)],
            // Terminals with sales from an earlier day that no Z-reading covers yet.
            'missing_z' => count((new ZReadingStatus())->missing(
                array_map('intval', array_column($db->table('registers')->select('id')->whereIn('store_id', $storeIds)->get()->getResultArray(), 'id'))
            )),
        ]);
    }

    /** @return array<int, string> */
    private function userNames(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $map = [];
        foreach (Database::connect()->table('users')->select('id, name')->whereIn('id', $ids)->get()->getResult() as $u) {
            $map[(int) $u->id] = $u->name;
        }

        return $map;
    }
}
