<?php

namespace App\Libraries;

use App\Models\ZReadingModel;
use Config\Database;

/**
 * Has each terminal had its Z-reading?
 *
 * BIR expects one Z per terminal per business day, numbered without gaps.
 * A terminal "is missing its Z" when it has sales from a day before today
 * that no Z-reading covers yet — the period a Z covers starts where the
 * previous one ended (see ReadingsController::periodStart), so those are
 * exactly the sales after the last Z's covers_to and before midnight.
 * Same sales the reading itself counts: non-training, completed or voided.
 *
 * "Today" is the company's own day (see CompanyClock), so this must run
 * after the request's clock is set.
 */
class ZReadingStatus
{
    /** Whether the caller's company uses daily Z-readings (Settings → Tax). */
    public static function enabled(): bool
    {
        $companyId = \Config\Services::authContext()->companyId;
        if ($companyId === null) {
            return true;
        }
        $company = model(\App\Models\CompanyModel::class)->select('z_readings_enabled')->find($companyId);

        return (int) ($company->z_readings_enabled ?? 1) === 1;
    }

    /**
     * @return array{last_z: ?object, unreported_count: int, unreported_from: ?string, unreported_to: ?string, days: int, open_session: ?object}
     */
    public function forRegister(int $registerId): array
    {
        $db = Database::connect();
        $last = model(ZReadingModel::class)
            ->select('id, z_counter, business_date, covers_to')
            ->where('register_id', $registerId)
            ->orderBy('z_counter', 'DESC')
            ->first();
        $since = $last->covers_to ?? '1970-01-01 00:00:00';

        $row = $db->table('sales')
            ->select('COUNT(*) AS n, MIN(sale_date) AS first_sale, MAX(sale_date) AS last_sale, COUNT(DISTINCT DATE(sale_date)) AS days', false)
            ->where('register_id', $registerId)
            ->where('is_training', 0)
            ->whereIn('status', ['completed', 'voided'])
            ->where('sale_date >', $since)
            ->where('sale_date <', date('Y-m-d') . ' 00:00:00')
            ->get()->getRow();

        $open = $db->table('cash_sessions cs')
            ->select('cs.id, cs.opened_at, u.name AS cashier_name')
            ->join('users u', 'u.id = cs.user_id', 'left')
            ->where('cs.register_id', $registerId)
            ->where('cs.status', 'open')
            ->get()->getRow();

        $enabled = self::enabled();

        return [
            // Whether this company expects daily Z-readings at all; when it
            // doesn't, nothing is reported as unreported.
            'enabled' => $enabled,
            'last_z' => $last ?: null,
            'unreported_count' => $enabled ? (int) $row->n : 0,
            'unreported_from' => $row->first_sale,
            'unreported_to' => $row->last_sale,
            'days' => (int) $row->days,
            'open_session' => $open ?: null,
        ];
    }

    /**
     * Every terminal (of those given) that is missing a Z-reading, with
     * which days are uncovered.
     *
     * @param int[] $registerIds
     *
     * @return list<array<string, mixed>>
     */
    public function missing(array $registerIds): array
    {
        // A company that doesn't use daily Z-readings (e.g. GST / Papua New
        // Guinea) has nothing "missing" — no alerts, no morning warning.
        if ($registerIds === [] || ! self::enabled()) {
            return [];
        }
        $registers = Database::connect()->table('registers r')
            ->select('r.id, r.name, r.code, s.name AS store_name, s.code AS store_code')
            ->join('stores s', 's.id = r.store_id')
            ->whereIn('r.id', $registerIds)
            ->where('r.is_active', 1)
            ->where('r.is_training_mode', 0)
            ->orderBy('s.name')->orderBy('r.name')
            ->get()->getResult();

        $out = [];
        foreach ($registers as $register) {
            $status = $this->forRegister((int) $register->id);
            if ($status['unreported_count'] > 0) {
                $out[] = [
                    'register_id' => (int) $register->id,
                    'register_name' => $register->name,
                    'register_code' => $register->code,
                    'store_name' => $register->store_name,
                    'store_code' => $register->store_code,
                    'unreported_count' => $status['unreported_count'],
                    'unreported_from' => $status['unreported_from'],
                    'unreported_to' => $status['unreported_to'],
                    'days' => $status['days'],
                    'drawer_open' => $status['open_session'] !== null,
                    'last_z_date' => $status['last_z']->business_date ?? null,
                ];
            }
        }

        return $out;
    }
}
