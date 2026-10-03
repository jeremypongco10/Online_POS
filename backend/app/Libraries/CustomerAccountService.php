<?php

namespace App\Libraries;

use Config\Database;

/**
 * A customer's utang account: charges add to what they owe, payments take
 * it down. The one place entries are written, so balance_after on every
 * row is always the running total — the customer row is locked while an
 * entry is added, so two registers can't both read the same old balance.
 * Callers run this inside their own transaction (a charge is part of the
 * sale that caused it).
 */
class CustomerAccountService
{
    public const TYPE_CHARGE = 'charge';
    public const TYPE_PAYMENT = 'payment';

    /** What the customer owes right now. */
    public function balance(int $customerId): float
    {
        $row = Database::connect()->table('customer_account_entries')
            ->selectSum('amount')
            ->where('customer_id', $customerId)
            ->get()->getRow();

        return round((float) ($row->amount ?? 0), 2);
    }

    /**
     * Adds one entry. $amount is signed: positive for a charge, negative
     * for a payment. Returns the new entry id, or false.
     *
     * @param array{company_id:int, customer_id:int, store_id?:?int, type:string, amount:float, sale_id?:?int,
     *              method?:?string, reference?:?string, cash_session_id?:?int, notes?:?string,
     *              approved_by?:?int, created_by?:?int} $entry
     */
    public function record(array $entry): int|false
    {
        $db = Database::connect();
        $forUpdate = $db->DBDriver === 'MySQLi' ? ' FOR UPDATE' : '';
        $db->query('SELECT id FROM customers WHERE id = ?' . $forUpdate, [$entry['customer_id']]);

        $balance = $this->balance((int) $entry['customer_id']) + (float) $entry['amount'];
        $now = date('Y-m-d H:i:s');

        $ok = $db->table('customer_account_entries')->insert([
            'company_id' => $entry['company_id'],
            'customer_id' => $entry['customer_id'],
            'store_id' => $entry['store_id'] ?? null,
            'type' => $entry['type'],
            'amount' => round((float) $entry['amount'], 2),
            'balance_after' => round($balance, 2),
            'sale_id' => $entry['sale_id'] ?? null,
            'method' => $entry['method'] ?? null,
            'reference' => $entry['reference'] ?? null,
            'cash_session_id' => $entry['cash_session_id'] ?? null,
            'notes' => $entry['notes'] ?? null,
            'approved_by' => $entry['approved_by'] ?? null,
            'created_by' => $entry['created_by'] ?? null,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        return $ok ? (int) $db->insertID() : false;
    }

    /**
     * How old the money owed is, oldest first: the balance is matched to
     * the most recent charges (payments clear the oldest debt first), and
     * each charge's share lands in a bucket by its age in days.
     *
     * @return array{current: float, days_31_60: float, days_61_90: float, over_90: float, oldest_days: ?int}
     */
    public function aging(int $customerId, ?float $balance = null): array
    {
        $buckets = ['current' => 0.0, 'days_31_60' => 0.0, 'days_61_90' => 0.0, 'over_90' => 0.0, 'oldest_days' => null];
        $remaining = $balance ?? $this->balance($customerId);
        if ($remaining <= 0) {
            return $buckets;
        }

        $charges = Database::connect()->table('customer_account_entries')
            ->select('amount, created_at')
            ->where('customer_id', $customerId)
            ->where('amount >', 0)
            ->orderBy('created_at', 'DESC')
            ->orderBy('id', 'DESC')
            ->get()->getResult();

        $now = time();
        foreach ($charges as $charge) {
            if ($remaining <= 0) {
                break;
            }
            $part = min($remaining, (float) $charge->amount);
            $remaining -= $part;
            $days = (int) floor(($now - strtotime($charge->created_at)) / 86400);
            $key = $days <= 30 ? 'current' : ($days <= 60 ? 'days_31_60' : ($days <= 90 ? 'days_61_90' : 'over_90'));
            $buckets[$key] = round($buckets[$key] + $part, 2);
            $buckets['oldest_days'] = max($buckets['oldest_days'] ?? 0, $days);
        }

        return $buckets;
    }
}
