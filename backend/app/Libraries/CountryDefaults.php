<?php

namespace App\Libraries;

/**
 * What follows from the country a company trades in, keyed by its
 * currency (the same key the tax system is derived from — see the
 * frontend's regional.ts). Used to fill in a new company, and offered
 * when a company switches currency.
 *
 *  - timezone: when its business day starts and ends (see CompanyClock)
 *  - z_readings: whether daily Z-readings are expected. The BIR requires
 *    one per terminal per business day in the Philippines; PNG's IRC
 *    doesn't, so they're optional (off) there.
 */
class CountryDefaults
{
    private const BY_CURRENCY = [
        'PHP' => ['timezone' => 'Asia/Manila', 'z_readings' => true],
        'PGK' => ['timezone' => 'Pacific/Port_Moresby', 'z_readings' => false],
    ];

    /** @return array{timezone: string, z_readings: bool} */
    public static function forCurrency(?string $currency): array
    {
        return self::BY_CURRENCY[strtoupper((string) $currency)] ?? self::BY_CURRENCY['PHP'];
    }
}
