<?php

namespace App\Controllers\Api\V1;

use App\Controllers\Api\BaseCrudController;
use App\Models\AuditLogModel;
use App\Models\CashMovementModel;
use App\Models\CashSessionModel;
use App\Models\PaymentModel;
use App\Models\RegisterModel;
use App\Models\SalesReturnModel;
use App\Models\StoreModel;
use CodeIgniter\Model;
use Config\Database;
use Config\Services;

/**
 * Phase 17 flow: Open Register -> Opening Cash -> Sales -> Cash
 * movements -> Close Register -> Expected Cash -> Actual Cash ->
 * Difference.
 *
 * Expected Cash = opening_balance + cash-tendered sales + cash-ins -
 * cash-outs. Only the CASH portion of a sale's payments counts — a
 * sale split between cash and GCash only puts the cash amount in the
 * physical drawer.
 */
class CashSessionsController extends BaseCrudController
{
    protected string $modelClass = CashSessionModel::class;
    protected array $allowedFilters = ['register_id', 'user_id', 'status'];
    protected array $allowedSorts = ['id', 'opened_at', 'closed_at', 'created_at'];
    protected array $searchableFields = [];
    protected string $defaultSort = '-opened_at';

    /** cash_sessions has no company_id column of its own — scope indirectly through the register's store. */
    protected function applyScope(): Model
    {
        return $this->model->whereIn('register_id', $this->allowedRegisterIds() ?: [0]);
    }

    /** Register IDs belonging to the caller's own (and, if store-restricted, assigned) stores. */
    private function allowedRegisterIds(): array
    {
        $auth = Services::authContext();
        $storeIds = model(\App\Models\StoreModel::class)->where('company_id', $auth->companyId)->findColumn('id') ?: [];

        if ($auth->allowedStoreIds !== null) {
            $storeIds = array_values(array_intersect($storeIds, $auth->allowedStoreIds));
        }

        return array_map('intval', model(RegisterModel::class)->whereIn('store_id', $storeIds ?: [0])->findColumn('id') ?: []);
    }

    /**
     * POST /api/v1/cash-sessions/open  body: { register_id, opening_balance? }
     *
     * `opening_balance` is only actually used when the register's own
     * STORE is in manual mode (StoreModel::OPENING_FLOAT_MANUAL, the
     * default, and the only mode that existed before opening floats were
     * configurable) — a cashier counting the drawer and typing what they
     * counted. A store configured with a fixed float opens every one of
     * its registers at that configured figure regardless of what the
     * client sends here, whether that's the omitted value the frontend
     * now sends for 'fixed'/'fixed_confirm' or, if a client sent one
     * anyway, a mismatched number: the whole point of a fixed float is
     * that it can't be talked into opening at a different one,
     * cashier-typed client or otherwise. See StoreModel's own note on
     * the three modes, AddOpeningFloatToStores for why this — not the
     * frontend — is where that's enforced, and RegisterModel::
     * resolveOpeningFloat() (what this endpoint actually calls) for why a
     * register carries none of this configuration itself at all.
     */
    public function open()
    {
        $payload = $this->request->getJSON(true) ?? [];

        $rules = [
            'register_id' => ['label' => 'POS Terminal', 'rules' => 'required|is_natural_no_zero'],
            'opening_balance' => ['label' => 'Opening balance', 'rules' => 'permit_empty|decimal'],
        ];

        if (! $this->validateData($payload, $rules)) {
            return $this->validationFail($this->validator->getErrors());
        }

        if (! in_array((int) $payload['register_id'], $this->allowedRegisterIds(), true)) {
            return $this->apiFail('You do not have access to this POS terminal', 403);
        }

        $register = model(RegisterModel::class)->find($payload['register_id']);
        if ($register === null) {
            return $this->notFound();
        }

        [$mode, $configuredFloat] = model(RegisterModel::class)->resolveOpeningFloat($register);
        if ($mode !== StoreModel::OPENING_FLOAT_MANUAL && $configuredFloat !== null) {
            $openingBalance = (float) $configuredFloat;
        } elseif (array_key_exists('opening_balance', $payload) && $payload['opening_balance'] !== null && $payload['opening_balance'] !== '') {
            $openingBalance = (float) $payload['opening_balance'];
        } else {
            // Either genuinely manual mode with nothing typed, or a
            // fixed-mode store somehow left without a configured float
            // (StoresController's own validation should have already
            // ruled that out at save time, but this is the actual
            // money-recording endpoint, so it checks again rather than
            // trusting that upstream guard was never bypassed).
            return $this->apiFail('Opening balance is required to open this POS terminal.', 422);
        }

        $alreadyOpen = $this->model
            ->where('register_id', $payload['register_id'])
            ->where('status', 'open')
            ->first();

        if ($alreadyOpen) {
            return $this->apiFail('This POS terminal already has an open cash session', 422);
        }

        $id = $this->model->insert([
            'register_id' => $payload['register_id'],
            'user_id' => Services::authContext()->userId,
            'opened_at' => date('Y-m-d H:i:s'),
            'opening_balance' => $openingBalance,
            'status' => 'open',
        ], true);

        return $this->created($this->model->find($id));
    }

    private const EXPORT_LIMIT = 5000;

    /**
     * GET /api/v1/cash-sessions/directory
     * The Back Office list: terminal, branch and cashier names joined in,
     * filtered by branch, terminal, dates and outcome (open, short, over,
     * balanced). An open drawer's Expected is computed live; a closed one
     * keeps the figure frozen at close.
     */
    public function directory()
    {
        $builder = $this->directoryQuery()
            ->select('cs.id, cs.register_id, cs.user_id, cs.opened_at, cs.closed_at, cs.opening_balance, cs.closing_balance, '
                . 'cs.expected_balance, cs.difference, cs.status, cs.notes, '
                . 'rg.name AS register_name, rg.store_id, s.name AS store_name, u.name AS cashier_name', false);

        if ($this->request->getGet('all') === '1') {
            [$perPage, $page] = [self::EXPORT_LIMIT, 1];
        } else {
            $perPage = max(1, min((int) ($this->request->getGet('per_page') ?? 15), 100));
            $page = max(1, (int) ($this->request->getGet('page') ?? 1));
        }
        $total = $builder->countAllResults(false);

        $sortParam = (string) $this->request->getGet('sort');
        $direction = str_starts_with($sortParam, '-') ? 'DESC' : 'ASC';
        $column = match (ltrim($sortParam, '-')) {
            'closed_at' => 'cs.closed_at',
            'difference' => 'cs.difference',
            'closing_balance' => 'cs.closing_balance',
            'opened_at' => 'cs.opened_at',
            default => null,
        };
        if ($column === null) {
            [$column, $direction] = ['cs.opened_at', 'DESC'];
        }
        $rows = $builder->orderBy($column, $direction)->orderBy('cs.id', 'DESC')->get($perPage, ($page - 1) * $perPage)->getResult();

        foreach ($rows as $row) {
            if ($row->status === 'open') {
                $row->expected_balance = (string) $this->buildSummary($row)['expected_balance'];
            }
        }

        return $this->ok($rows, '', [
            'page' => $page,
            'per_page' => $perPage,
            'total' => $total,
            'last_page' => (int) ceil($total / $perPage) ?: 1,
        ]);
    }

    /**
     * GET /api/v1/cash-sessions/directory/summary — the cards above the list.
     * Open drawers are counted as of now (whatever the dates); the closed
     * figures follow the branch, terminal and date filters.
     */
    public function directorySummary()
    {
        $open = $this->directoryQuery(false, false)
            ->select('COUNT(*) AS n, COALESCE(SUM(cs.opening_balance), 0) AS opening', false)
            ->where('cs.status', 'open')
            ->get()->getRow();

        $closed = $this->directoryQuery(false)
            ->select('COUNT(*) AS n, '
                . 'COALESCE(SUM(CASE WHEN cs.difference < 0 THEN 1 ELSE 0 END), 0) AS short_count, '
                . 'COALESCE(SUM(CASE WHEN cs.difference < 0 THEN cs.difference ELSE 0 END), 0) AS short_total, '
                . 'COALESCE(SUM(CASE WHEN cs.difference > 0 THEN 1 ELSE 0 END), 0) AS over_count, '
                . 'COALESCE(SUM(CASE WHEN cs.difference > 0 THEN cs.difference ELSE 0 END), 0) AS over_total, '
                . 'COALESCE(SUM(CASE WHEN cs.difference = 0 THEN 1 ELSE 0 END), 0) AS balanced_count, '
                . 'COALESCE(SUM(cs.closing_balance), 0) AS counted_total', false)
            ->where('cs.status', 'closed')
            ->get()->getRow();

        $company = model(\App\Models\CompanyModel::class)->find(Services::authContext()->companyId);

        return $this->ok([
            'open_count' => (int) $open->n,
            'open_float' => round((float) $open->opening, 2),
            'closed_count' => (int) $closed->n,
            'short_count' => (int) $closed->short_count,
            'short_total' => round((float) $closed->short_total, 2),
            'over_count' => (int) $closed->over_count,
            'over_total' => round((float) $closed->over_total, 2),
            'balanced_count' => (int) $closed->balanced_count,
            'net_difference' => round((float) $closed->short_total + (float) $closed->over_total, 2),
            'counted_total' => round((float) $closed->counted_total, 2),
            'company_name' => $company->trade_name ?? null,
        ]);
    }

    /**
     * Sessions the caller may see, with the list's filters applied.
     * $withOutcome=false leaves out the open/short/over/balanced pick (the
     * cards count each outcome themselves); $withDates=false leaves out the
     * date range (an open drawer is open now, whenever it was opened).
     */
    private function directoryQuery(bool $withOutcome = true, bool $withDates = true): \CodeIgniter\Database\BaseBuilder
    {
        $get = fn (string $key) => trim((string) ($this->request->getGet($key) ?? ''));

        $builder = Database::connect()->table('cash_sessions cs')
            ->join('registers rg', 'rg.id = cs.register_id', 'left')
            ->join('stores s', 's.id = rg.store_id', 'left')
            ->join('users u', 'u.id = cs.user_id', 'left')
            ->whereIn('cs.register_id', $this->allowedRegisterIds() ?: [0]);

        if ($get('store_id') !== '') {
            $builder->where('rg.store_id', (int) $get('store_id'));
        }
        if ($get('register_id') !== '') {
            $builder->where('cs.register_id', (int) $get('register_id'));
        }

        $outcome = $withOutcome ? $get('outcome') : '';
        // An open drawer is listed whatever its opening date.
        if ($withDates && $outcome !== 'open') {
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $get('date_from'))) {
                $builder->where('cs.opened_at >=', $get('date_from') . ' 00:00:00');
            }
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $get('date_to'))) {
                $builder->where('cs.opened_at <=', $get('date_to') . ' 23:59:59');
            }
        }

        match ($outcome) {
            'open' => $builder->where('cs.status', 'open'),
            'closed' => $builder->where('cs.status', 'closed'),
            'short' => $builder->where('cs.status', 'closed')->where('cs.difference <', 0),
            'over' => $builder->where('cs.status', 'closed')->where('cs.difference >', 0),
            'balanced' => $builder->where('cs.status', 'closed')->where('cs.difference', 0),
            default => null,
        };

        if ($get('q') !== '') {
            $builder->groupStart()
                ->like('u.name', $get('q'))
                ->orLike('rg.name', $get('q'))
                ->orLike('cs.notes', $get('q'))
                ->groupEnd();
        }

        return $builder;
    }

    /** GET /api/v1/cash-sessions/{id}/movements */
    public function movements($id = null)
    {
        if (! $this->applyScope()->find($id)) {
            return $this->notFound();
        }

        return $this->ok(model(CashMovementModel::class)
            ->select('cash_movements.*, u.name AS user_name')
            ->join('users u', 'u.id = cash_movements.user_id', 'left')
            ->where('cash_session_id', $id)
            ->orderBy('cash_movements.id', 'DESC')
            ->findAll());
    }

    /**
     * POST /api/v1/cash-sessions/{id}/movements
     * body: { type: cash_in|cash_out, amount, reason? }
     * Paid-in/paid-out against an open drawer — a petty cash withdrawal,
     * a change fund top-up, etc. Only allowed while the session is open.
     */
    public function addMovement($id = null)
    {
        $session = $this->applyScope()->find($id);

        if (! $session) {
            return $this->notFound();
        }

        if ($session->status !== 'open') {
            return $this->apiFail('Cannot record a cash movement on a closed session', 422);
        }

        $payload = $this->request->getJSON(true) ?? [];
        $movementModel = model(CashMovementModel::class);

        $movementId = $movementModel->insert([
            'cash_session_id' => (int) $id,
            'type' => $payload['type'] ?? null,
            'amount' => $payload['amount'] ?? null,
            'reason' => $payload['reason'] ?? null,
            'user_id' => Services::authContext()->userId,
        ], true);

        if ($movementId === false) {
            return $this->validationFail($movementModel->errors());
        }

        return $this->created($movementModel->find($movementId));
    }

    /**
     * GET /api/v1/cash-sessions/{id}/summary
     * A live preview of the close-out math — lets the POS show Expected
     * Cash to the cashier before they count the drawer and submit
     * Actual Cash, without actually closing the session.
     */
    public function summary($id = null)
    {
        $session = $this->applyScope()->find($id);

        if (! $session) {
            return $this->notFound();
        }

        return $this->ok($this->buildSummary($session));
    }

    /** POST /api/v1/cash-sessions/{id}/close  body: { closing_balance, notes? } */
    public function close($id = null)
    {
        $session = $this->applyScope()->find($id);

        if (! $session) {
            return $this->notFound();
        }

        if ($session->status === 'closed') {
            return $this->apiFail('Cash session is already closed', 422);
        }

        $payload = $this->request->getJSON(true) ?? [];

        if (! $this->validateData($payload, ['closing_balance' => ['label' => 'Closing balance', 'rules' => 'required|decimal']])) {
            return $this->validationFail($this->validator->getErrors());
        }

        $summary = $this->buildSummary($session);
        $expected = $summary['expected_balance'];
        $actual = (float) $payload['closing_balance'];

        $this->model->update($id, [
            'closed_at' => date('Y-m-d H:i:s'),
            'closing_balance' => $actual,
            'expected_balance' => $expected,
            'difference' => round($actual - $expected, 2),
            'status' => 'closed',
            'notes' => $payload['notes'] ?? $session->notes,
        ]);

        return $this->ok($this->model->find($id), 'Cash session closed');
    }

    /**
     * @return array{opening_balance: float, cash_sales_total: float,
     *   cash_in_total: float, cash_out_total: float, expected_balance: float,
     *   void_count: int, void_total: float, cancel_count: int}
     */
    private function buildSummary(object $session): array
    {
        $opening = (float) $session->opening_balance;
        $cashSales = $this->cashSalesTotal((int) $session->id);
        $movementModel = model(CashMovementModel::class);
        $cashIn = $movementModel->where('cash_session_id', $session->id)->where('type', CashMovementModel::TYPE_CASH_IN)->selectSum('amount')->first()->amount ?? 0;
        $cashOut = $movementModel->where('cash_session_id', $session->id)->where('type', CashMovementModel::TYPE_CASH_OUT)->selectSum('amount')->first()->amount ?? 0;

        $cashRefunds = $this->cashRefundsTotal((int) $session->id);
        $collections = $this->cashCollectionsTotal((int) $session->id);

        $expected = $opening + $cashSales + $collections + (float) $cashIn - (float) $cashOut - $cashRefunds;

        return [
            'opening_balance' => round($opening, 2),
            'cash_sales_total' => round($cashSales, 2),
            'cash_in_total' => round((float) $cashIn, 2),
            'cash_out_total' => round((float) $cashOut, 2),
            'cash_refund_total' => round($cashRefunds, 2),
            'collections_total' => round($collections, 2),
            'expected_balance' => round($expected, 2),
            ...$this->voidSummary($session),
        ];
    }

    /**
     * Voids and cancellations this cashier performed during this shift.
     *
     * This is the number that actually catches abuse: an approval prompt
     * on every void gets normalised away (and the supervisor's password
     * shared), whereas "14 voids, ₱6,200" sitting on a close-out sheet is
     * an outlier a supervisor spots instantly. Surfaced here rather than
     * buried in the audit trail because closing the drawer is the one
     * moment someone is already checking this cashier's shift.
     *
     * Drawn from audit_logs, which is where both the approved and the
     * un-approved void paths write (SalesController::authorizeItemVoid
     * and ::logVoid) — so switching approval off changes who signed for
     * a void, never whether it was counted.
     *
     * Scoped by cashier + time window rather than by session id: an
     * in-progress cart isn't attached to a cash session yet, so a void
     * against it has no session to record.
     */
    private function voidSummary(object $session): array
    {
        $until = $session->closed_at ?? date('Y-m-d H:i:s');

        $rows = model(AuditLogModel::class)
            ->select("action, COUNT(*) AS n, COALESCE(SUM(JSON_EXTRACT(changes, '$.amount')), 0) AS amount")
            ->where('user_id', $session->user_id)
            ->whereIn('action', ['item-void', 'cart-void'])
            ->where('created_at >=', $session->opened_at)
            ->where('created_at <=', $until)
            ->groupBy('action')
            ->findAll();

        $byAction = [];
        foreach ($rows as $row) {
            $byAction[$row->action] = $row;
        }

        return [
            'void_count' => (int) ($byAction['item-void']->n ?? 0),
            'void_total' => round((float) ($byAction['item-void']->amount ?? 0), 2),
            'cancel_count' => (int) ($byAction['cart-void']->n ?? 0),
        ];
    }

    /**
     * Cash handed back over this drawer for returns done at the POS —
     * ReturnsController::posReturn() ties a cash refund to the cashier's
     * open session, and the money physically leaves this drawer.
     */
    private function cashRefundsTotal(int $cashSessionId): float
    {
        $result = model(SalesReturnModel::class)->builder()
            ->selectSum('total_refund')
            ->where('cash_session_id', $cashSessionId)
            ->where('status', SalesReturnModel::STATUS_COMPLETED)
            ->where('refund_method', PaymentModel::METHOD_CASH)
            ->get()->getRow();

        return (float) ($result->total_refund ?? 0);
    }

    /**
     * Cash taken at this register toward customers' utang (see
     * CustomersController::receivePayment) — it went into this drawer.
     * Payment entries are stored negative, hence the sign flip.
     */
    private function cashCollectionsTotal(int $cashSessionId): float
    {
        $row = Database::connect()->table('customer_account_entries')
            ->selectSum('amount')
            ->where('cash_session_id', $cashSessionId)
            ->where('type', 'payment')
            ->where('method', PaymentModel::METHOD_CASH)
            ->get()->getRow();

        return -(float) ($row->amount ?? 0);
    }

    /**
     * Cash this session's completed sales actually left in the drawer: the
     * cash tendered, minus the change handed back. A payment records what
     * the customer handed over (₱500 for a ₱450 sale), so summing payments
     * alone overstated the drawer by every peso of change — and change is
     * always given in cash, even when an exchange credit or e-wallet
     * overpaid the sale.
     */
    private function cashSalesTotal(int $cashSessionId): float
    {
        $tendered = model(PaymentModel::class)->builder()
            ->selectSum('payments.amount')
            ->join('sales', 'sales.id = payments.sale_id')
            ->where('sales.cash_session_id', $cashSessionId)
            ->where('sales.status', 'completed')
            ->where('payments.method', PaymentModel::METHOD_CASH)
            ->get()->getRow();

        $change = Database::connect()->table('sales')
            ->selectSum('change_due')
            ->where('cash_session_id', $cashSessionId)
            ->where('status', 'completed')
            ->get()->getRow();

        return (float) ($tendered->amount ?? 0) - (float) ($change->change_due ?? 0);
    }
}
