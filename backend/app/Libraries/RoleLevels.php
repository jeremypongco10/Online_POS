<?php

namespace App\Libraries;

use App\Models\RoleModel;
use Config\Services;

/**
 * Who sits above whom in Team, by role name:
 *
 *   2 — Super Admin, Dev Admin (top-level, the system's own administrators)
 *   1 — Company Admin (runs the whole company)
 *   0 — every other role, including custom ones (branch staff)
 *
 * A user only sees, manages and hands out roles at their own level or
 * below — so a Store Admin never sees the Company Admin or top-level
 * accounts above them, and can't promote anyone into them. Dev Admin
 * stays hidden from everyone but another Dev Admin (see RolesController).
 */
class RoleLevels
{
    public const TOP_LEVEL = ['Super Admin', 'Dev Admin'];
    public const COMPANY_LEVEL = ['Company Admin'];

    public static function levelOf(?string $roleName): int
    {
        if ($roleName === null) {
            return 0;
        }
        if (in_array($roleName, self::TOP_LEVEL, true)) {
            return 2;
        }

        return in_array($roleName, self::COMPANY_LEVEL, true) ? 1 : 0;
    }

    public static function callerRoleName(): ?string
    {
        $roleId = Services::authContext()->roleId;
        if ($roleId === null) {
            return null;
        }
        $role = model(RoleModel::class)->find($roleId);

        return $role !== null ? $role->name : null;
    }

    public static function callerLevel(): int
    {
        return self::levelOf(self::callerRoleName());
    }

    /** Role names above the caller — the ones they must not see or assign. */
    public static function namesAboveCaller(): array
    {
        $level = self::callerLevel();

        return array_values(array_filter(
            [...self::TOP_LEVEL, ...self::COMPANY_LEVEL],
            static fn (string $name) => self::levelOf($name) > $level
        ));
    }
}
