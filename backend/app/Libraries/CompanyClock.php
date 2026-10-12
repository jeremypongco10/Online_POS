<?php

namespace App\Libraries;

use App\Models\CompanyModel;
use Config\Database;
use DateTimeZone;
use Throwable;

/**
 * Runs each request on the company's own clock.
 *
 * Every timestamp in the system is written by PHP (date(), the models'
 * created_at/updated_at), and every "today", business date and report
 * day boundary is read the same way. Left on the server's default (UTC),
 * a Philippine store's day began at 8am local time — a sale at 7am landed
 * on the previous business day, in the dashboard, the reports and the
 * Z-reading. This sets PHP's default timezone to the company's (Settings →
 * Business Information), and the database session to the same offset so
 * any date arithmetic done in SQL agrees with it.
 */
class CompanyClock
{
    public const DEFAULT = 'Asia/Manila';

    /** @var array<int, string> */
    private static array $cache = [];

    public static function apply(?int $companyId): void
    {
        if ($companyId === null) {
            return;
        }

        $zone = self::$cache[$companyId] ??= self::zoneFor($companyId);
        date_default_timezone_set($zone);

        try {
            $offset = (new \DateTime('now', new DateTimeZone($zone)))->format('P');
            Database::connect()->query('SET time_zone = ?', [$offset]);
        } catch (Throwable) {
            // The PHP clock is what every timestamp uses; a database that
            // refuses the session setting only loses SQL-side date maths.
        }
    }

    public static function isValid(?string $zone): bool
    {
        return is_string($zone) && $zone !== '' && in_array($zone, DateTimeZone::listIdentifiers(), true);
    }

    private static function zoneFor(int $companyId): string
    {
        $company = model(CompanyModel::class)->select('timezone')->find($companyId);
        $zone = $company->timezone ?? null;

        return self::isValid($zone) ? $zone : self::DEFAULT;
    }
}
