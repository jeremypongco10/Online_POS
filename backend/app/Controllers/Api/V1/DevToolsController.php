<?php

namespace App\Controllers\Api\V1;

use App\Controllers\BaseApiController;
use App\Libraries\ConfigurationResetService;
use App\Libraries\FullResetService;
use App\Libraries\RoleLevels;
use App\Libraries\TransactionResetService;
use App\Models\UserModel;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Services;
use RuntimeException;

/**
 * POST /api/v1/dev/reset-transactions — the HTTP twin of
 * `php spark dev:reset-transactions`, for whoever would rather click a
 * button in Settings > Security than open a terminal. Same work, same
 * TransactionResetService, same refusal once ENVIRONMENT is production —
 * this controller only adds the things an HTTP-reachable destructive
 * endpoint needs that a local CLI command doesn't: the companies.manage
 * permission gate (Routes.php) and a typed confirmation checked
 * server-side, exactly the pattern SystemResetController::reset() already
 * uses for the same reason (a destructive endpoint should not be one
 * stray POST away from firing for anything holding the token).
 *
 * The frontend button itself only renders in a dev build (see
 * ResetTransactionsCard in SettingsScreen.tsx) — this route staying live
 * in a production API is what the ENVIRONMENT check below is actually for.
 */
class DevToolsController extends BaseApiController
{
    public function resetTransactions(): ResponseInterface
    {
        $payload = $this->request->getJSON(true) ?? [];

        if (($payload['confirm'] ?? null) !== 'RESET') {
            return $this->apiFail('Send confirm: "RESET" to run this.', 422);
        }

        try {
            $tables = (new TransactionResetService())->reset();
        } catch (RuntimeException $e) {
            return $this->apiFail($e->getMessage(), 403);
        }

        Services::auditLogger()->log('dev-reset', 'System', null, 'Transaction data reset', ['tables' => $tables]);

        return $this->ok(['tables' => $tables], 'Transaction data cleared and counters rewound.');
    }

    /**
     * POST /api/v1/dev/reset-all
     * body: { confirm: "RESET ALL DATA", password, include_catalog?, include_config? }
     *
     * Wipes this company back to an empty system — see FullResetService
     * for exactly what goes and what stays. Guarded three ways: typed
     * confirmation, the caller's own password, and a Company Admin or
     * higher role (on top of the route's companies.manage). Refused on a
     * production system.
     */
    public function resetAll(): ResponseInterface
    {
        $payload = $this->request->getJSON(true) ?? [];
        $auth = Services::authContext();

        if (($payload['confirm'] ?? null) !== 'RESET ALL DATA') {
            return $this->apiFail('Type RESET ALL DATA to confirm.', 422);
        }
        if (RoleLevels::callerLevel() < 1) {
            return $this->apiFail('Only a Company Admin can reset all data.', 403);
        }
        $user = model(UserModel::class)->find($auth->userId);
        if (! $user || $user->password_hash === null || ! password_verify((string) ($payload['password'] ?? ''), $user->password_hash)) {
            return $this->apiFail('That password is not correct.', 422);
        }

        $catalog = (bool) ($payload['include_catalog'] ?? false);
        $config = (bool) ($payload['include_config'] ?? false);

        try {
            $result = (new FullResetService())->reset((int) $auth->companyId, $catalog, $config);
        } catch (RuntimeException $e) {
            return $this->apiFail($e->getMessage(), ENVIRONMENT === 'production' ? 403 : 500);
        }
        ConfigurationResetService::removeLogoFile($result['old_logo']);

        // Written after the wipe, so the new, empty audit trail starts with this.
        Services::auditLogger()->log('reset-all', 'System', null, 'All data reset', [
            'cleared' => $result['cleared'],
            'included_catalog' => $catalog,
            'included_configuration' => $config,
        ]);

        return $this->ok(['cleared' => $result['cleared']], 'All data has been reset.');
    }
}
