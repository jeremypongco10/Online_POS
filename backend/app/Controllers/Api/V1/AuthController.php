<?php

namespace App\Controllers\Api\V1;

use App\Controllers\BaseApiController;
use App\Libraries\CompanyClock;
use App\Models\CompanyModel;
use App\Models\RevokedTokenModel;
use App\Models\RoleModel;
use App\Models\UserModel;
use Config\Auth as AuthConfig;
use Config\Services;
use Firebase\JWT\ExpiredException;
use Throwable;

class AuthController extends BaseApiController
{
    public function login()
    {
        $rules = [
            'identifier' => ['label' => 'Email or username', 'rules' => 'required'],
            'password' => ['label' => 'Password', 'rules' => 'required'],
        ];

        if (! $this->validateData($this->request->getJSON(true) ?? [], $rules)) {
            return $this->validationFail($this->validator->getErrors());
        }

        $payload = $this->request->getJSON(true);
        $userModel = model(UserModel::class);
        $user = $userModel->findByIdentifier($payload['identifier']);
        $authConfig = config(AuthConfig::class);

        // On the company's clock before anything below compares or stamps
        // a time (lockout, last login, the single-session stamp) — the
        // same clock JwtAuthFilter reads those stamps back with.
        if ($user) {
            CompanyClock::apply((int) $user->company_id);
        }

        // Both checked before verifying the password — neither depends on
        // what was submitted, so checking them first means a locked or
        // deactivated account never leaks whether the password itself was
        // correct (an attacker can't distinguish "right password, locked
        // account" from "wrong password, locked account").
        if ($user && $userModel->isLocked($user)) {
            $minutesLeft = (int) ceil((strtotime($user->locked_until) - time()) / 60);
            Services::auditLogger()->logAuthEvent((int) $user->company_id, (int) $user->id, $user->name, 'login-failed', 'Account locked');

            return $this->apiFail("Account is locked due to too many failed login attempts. Try again in {$minutesLeft} minute(s).", 423);
        }

        if ($user && ! (bool) $user->is_active) {
            Services::auditLogger()->logAuthEvent((int) $user->company_id, (int) $user->id, $user->name, 'login-failed', 'Account inactive');

            return $this->unauthorized('Account is no longer active');
        }

        // A null password_hash means an account (Bagger role — see
        // UsersController::create()) that was never given a password at
        // all, since it's never meant to sign in itself; password_verify()
        // only accepts a string, so this is checked before calling it
        // rather than left to fail some other way.
        if (! $user || $user->password_hash === null || ! password_verify($payload['password'], $user->password_hash)) {
            // A $user with no match at all has no company to attribute the
            // attempt to — nothing meaningful to log there. A found user
            // with the wrong password does, and is worth recording: a
            // string of these against one account is exactly what an
            // admin reviewing the trail would want to see.
            if ($user) {
                $userModel->registerFailedLogin($user->id, $authConfig->maxLoginAttempts, $authConfig->lockoutMinutes);
                Services::auditLogger()->logAuthEvent((int) $user->company_id, (int) $user->id, $user->name, 'login-failed', 'Incorrect password');
            }

            return $this->apiFail('Invalid credentials', 401);
        }

        $userModel->clearLoginLock($user->id);
        $userModel->update($user->id, ['last_login_at' => date('Y-m-d H:i:s')]);
        $userModel->rehashPasswordIfNeeded((int) $user->id, $payload['password'], $user->password_hash);
        Services::auditLogger()->logAuthEvent((int) $user->company_id, (int) $user->id, $user->name, 'login');

        // Roles held to one session at a time (cashiers) drop any earlier
        // sign-in here: the newest terminal wins and the previous one is
        // bounced on its next request. Stamped before the token is issued
        // below so this login's own token isn't caught by its own stamp.
        if ($userModel->isSingleSessionRole($user->role_id !== null ? (int) $user->role_id : null)) {
            $userModel->startExclusiveSession((int) $user->id);
            // Re-read so tokenResponse and the response body carry the
            // stamp that was just written rather than the stale row.
            $user = $userModel->find($user->id);
        }

        return $this->tokenResponse($user);
    }

    /** POST /api/v1/auth/logout — revokes the current access token, and the refresh token if supplied. */
    public function logout()
    {
        $auth = Services::authContext();
        $revokedModel = model(RevokedTokenModel::class);

        // logout() runs behind the jwtAuth filter (unlike login()), so
        // AuthContext is already populated here — the plain log() path
        // applies, same as any other authenticated action.
        Services::auditLogger()->log('logout', 'User', $auth->userId, null);

        if ($auth->jti !== null && $auth->tokenExpiresAt !== null) {
            $revokedModel->revoke($auth->jti, $auth->userId, $auth->tokenExpiresAt);
        }

        $payload = $this->request->getJSON(true) ?? [];
        $refreshToken = $payload['refresh_token'] ?? null;

        if ($refreshToken !== null) {
            try {
                $claims = Services::jwtService()->decode($refreshToken);
                if (($claims->type ?? null) === 'refresh') {
                    $revokedModel->revoke($claims->jti, (int) $claims->sub, (int) $claims->exp);
                }
            } catch (Throwable $e) {
                // Already invalid/expired — nothing to revoke.
            }
        }

        return $this->ok(null, 'Logged out');
    }

    public function refresh()
    {
        $payload = $this->request->getJSON(true) ?? [];
        $refreshToken = $payload['refresh_token'] ?? '';

        if ($refreshToken === '') {
            return $this->apiFail('refresh_token is required', 422);
        }

        try {
            $claims = Services::jwtService()->decode($refreshToken);
        } catch (ExpiredException $e) {
            return $this->unauthorized('Refresh token has expired');
        } catch (Throwable $e) {
            return $this->unauthorized('Invalid refresh token');
        }

        if (($claims->type ?? null) !== 'refresh') {
            return $this->unauthorized('Invalid token type');
        }

        // Tokens from before the session limit have no auth_time: their
        // own issue time stands in, so they too end within the limit.
        $authTime = (int) ($claims->auth_time ?? $claims->iat);
        if (time() >= Services::jwtService()->sessionLimits($authTime)['hard']) {
            return $this->unauthorized('Your session has ended. Please sign in again.');
        }

        $revokedModel = model(RevokedTokenModel::class);
        if ($revokedModel->isRevoked($claims->jti ?? '')) {
            return $this->unauthorized('Refresh token has been revoked');
        }

        $user = model(UserModel::class)->find((int) $claims->sub);

        if (! $user || ! (bool) $user->is_active) {
            return $this->unauthorized('Account is no longer active');
        }

        // The stamps compared below were written on the company's clock.
        CompanyClock::apply((int) $user->company_id);

        // This endpoint is public — it takes the refresh token in the body
        // rather than passing through JwtAuthFilter — so the filter's
        // "issued before X" checks have to be repeated here. Without them a
        // superseded session could simply refresh itself a brand new access
        // token (iat = now, so past every check) and walk straight back in,
        // defeating both the single-session rule and password invalidation.
        if ($user->password_changed_at !== null && (int) $claims->iat < strtotime($user->password_changed_at)) {
            return $this->unauthorized('Session invalidated by a password change. Please log in again.');
        }

        if ($user->session_valid_from !== null && (int) $claims->iat < strtotime($user->session_valid_from)) {
            return $this->unauthorized('Signed in on another device. Please log in again.');
        }

        // Rotate: the old refresh token is single-use.
        $revokedModel->revoke($claims->jti, (int) $claims->sub, (int) $claims->exp);

        return $this->tokenResponse($user, $authTime);
    }

    /**
     * POST /api/v1/auth/change-password  body: { current_password, new_password }
     * Self-service — any logged-in user changes their own password. Unlike
     * UsersController::resetPassword() (an admin acting on someone else),
     * this requires proving the current password rather than an
     * administrative permission.
     *
     * UserModel::hashPassword() stamps password_changed_at on write, which
     * JwtAuthFilter checks against every token's `iat` — so this one write
     * also invalidates every token issued before it, on every device. We
     * issue a fresh pair in the same response (iat = now, after the stamp)
     * so the caller isn't logged out by their own change.
     */
    public function changePassword()
    {
        $rules = [
            'current_password' => ['label' => 'Current password', 'rules' => 'required'],
            'new_password' => ['label' => 'New password', 'rules' => 'required|min_length[8]'],
        ];

        if (! $this->validateData($this->request->getJSON(true) ?? [], $rules)) {
            return $this->validationFail($this->validator->getErrors());
        }

        $payload = $this->request->getJSON(true);
        $auth = Services::authContext();
        $userModel = model(UserModel::class);
        $user = $userModel->find($auth->userId);

        if (! $user || ! password_verify($payload['current_password'], $user->password_hash)) {
            return $this->validationFail(['current_password' => 'Current password is incorrect.']);
        }

        if ($payload['new_password'] === $payload['current_password']) {
            return $this->validationFail(['new_password' => 'New password must be different from your current password.']);
        }

        $userModel->update($user->id, ['password' => $payload['new_password']]);

        return $this->tokenResponse($userModel->find($user->id));
    }

    /**
     * POST /api/v1/auth/verify-password — unlocks the POS screen's idle/
     * manual lock overlay by re-checking the currently authenticated
     * user's own password. No identifier in the body: $auth->userId
     * (from the Bearer token this request already carries) is who gets
     * checked, so there's no way to unlock one cashier's screen with a
     * different account's credentials.
     *
     * Deliberately NOT a second call to login(). That issues a fresh
     * token pair and, for a single-session role (isSingleSessionRole),
     * stamps session_valid_from to the moment of the call — which would
     * invalidate the very session this request is running on, logging
     * the cashier straight back out on their next click. This checks the
     * password and nothing else: no tokens, no session-validity stamp,
     * no audit noise that reads like a second login. Found and avoided
     * while building this, not discovered by a bug report — see
     * PosLockTest, which asserts the original token is still accepted
     * after a successful unlock.
     *
     * Lockout and failed-attempt tracking mirror login() on purpose — a
     * lock screen sitting on a public-facing counter is exactly the kind
     * of surface a brute-force attempt targets, and it shouldn't get a
     * free pass past the same defence a normal login attempt is held to.
     * A cashier who locks their own account out this way isn't stranded:
     * the POS lock screen's own Log out link still works (it only
     * revokes the current token, which needs no password), and they can
     * sign back in normally once the lockout window passes.
     */
    public function verifyPassword()
    {
        $rules = [
            'password' => ['label' => 'Password', 'rules' => 'required'],
        ];

        if (! $this->validateData($this->request->getJSON(true) ?? [], $rules)) {
            return $this->validationFail($this->validator->getErrors());
        }

        $payload = $this->request->getJSON(true);
        $auth = Services::authContext();
        $userModel = model(UserModel::class);
        $user = $userModel->find($auth->userId);
        $authConfig = config(AuthConfig::class);

        if (! $user) {
            return $this->notFound('User not found');
        }

        // Checked before verifying the password, same ordering as
        // login() and for the same reason: whether the account is
        // locked shouldn't depend on, or leak, whether this particular
        // password attempt was correct.
        if ($userModel->isLocked($user)) {
            $minutesLeft = (int) ceil((strtotime($user->locked_until) - time()) / 60);
            Services::auditLogger()->log('unlock-failed', 'User', $user->id, $user->name, ['reason' => 'Account locked']);

            return $this->apiFail("Account is locked due to too many failed attempts. Try again in {$minutesLeft} minute(s).", 423);
        }

        if (! password_verify($payload['password'], $user->password_hash)) {
            $userModel->registerFailedLogin($user->id, $authConfig->maxLoginAttempts, $authConfig->lockoutMinutes);
            Services::auditLogger()->log('unlock-failed', 'User', $user->id, $user->name, ['reason' => 'Incorrect password']);

            return $this->apiFail('Incorrect password', 401);
        }

        $userModel->clearLoginLock($user->id);
        $userModel->rehashPasswordIfNeeded((int) $user->id, $payload['password'], $user->password_hash);
        Services::auditLogger()->log('unlock', 'User', $user->id, $user->name);

        return $this->ok(null, 'Unlocked');
    }

    public function me()
    {
        $auth = Services::authContext();
        $user = model(UserModel::class)->find($auth->userId);

        if (! $user) {
            return $this->notFound('User not found');
        }

        unset($user->password_hash);
        $user->permissions = $auth->permissions;
        $this->attachRoleName($user);
        $this->attachCompanyProfile($user);

        return $this->ok($user);
    }

    /**
     * The frontend needs the role's name (not just its id) to decide
     * whether a freshly-logged-in user should land on the POS screen by
     * default — permissions alone don't distinguish Cashier/Cashier
     * Supervisor from Bagger, which has an equally narrow set.
     */
    private function attachRoleName(object $user): void
    {
        $role = $user->role_id !== null ? model(RoleModel::class)->find((int) $user->role_id) : null;
        $user->role_name = $role !== null ? $role->name : null;
    }

    /**
     * Currency, tax-system wording, and the POS idle-lock timeout —
     * carried on the auth payload rather than behind an endpoint of
     * their own.
     *
     * All three are needed by every signed-in user the moment the app
     * paints — the peso sign on a discount field, whether a receipt says
     * VAT or GST, how long the till waits before locking itself — and
     * permissions are exactly what makes a dedicated endpoint awkward.
     * The full company record sits behind companies.view, which a
     * Cashier deliberately lacks; the POS-facing /sales/*-policy routes
     * sit behind sales.create, which a reports-only back-office role
     * equally lacks. These scalars belong to nobody's permission in
     * particular, so they ride along with the identity every role
     * already fetches.
     *
     * Defaults rather than nulls: a company row predating whichever of
     * these was added most recently reads as PHP/vat/never-auto-locks —
     * exactly what the system did before each became configurable.
     */
    private function attachCompanyProfile(object $user): void
    {
        $company = $user->company_id !== null ? model(CompanyModel::class)->find((int) $user->company_id) : null;
        $user->currency = $company->currency ?? 'PHP';
        $user->tax_system = $company->tax_system ?? 'vat';
        // Off = the business isn't charging tax yet (is_bir_registered) —
        // the PO form only previews Sales Tax when it will be charged.
        $user->tax_enabled = $company === null || (bool) $company->is_bir_registered;
        // The company's clock — the frontend works out "today" (report date
        // presets, the dashboard) on it, not on the computer's own clock,
        // which may be in another timezone entirely.
        $user->timezone = \App\Libraries\CompanyClock::isValid($company->timezone ?? null) ? $company->timezone : \App\Libraries\CompanyClock::DEFAULT;
        $user->pos_lock_idle_minutes = (int) ($company->pos_lock_idle_minutes ?? 0);
        // Lets the POS and Customers screen hide every loyalty-related UI
        // element outright, without a second request, the same way
        // pos_lock_idle_minutes above already rides the auth payload.
        $user->loyalty_enabled = (int) ($company->loyalty_enabled ?? 1) === 1;
        // Whether end-of-day Z-readings are expected (BIR, Philippines) —
        // drives the POS's close-and-Z option and the missing-Z warnings.
        $user->z_readings_enabled = (int) ($company->z_readings_enabled ?? 1) === 1;
    }

    /** $authTime: when the password was entered — now for a sign-in, carried over on a refresh. */
    private function tokenResponse(object $user, ?int $authTime = null)
    {
        $permissions = model(UserModel::class)->permissionSlugs($user->id);
        $authTime ??= time();

        $jwt = Services::jwtService();
        $accessToken = $jwt->issueAccessToken($user->id, (int) $user->company_id, $user->role_id !== null ? (int) $user->role_id : null, $permissions, $authTime);
        $refreshToken = $jwt->issueRefreshToken($user->id, $authTime);

        unset($user->password_hash);
        $this->attachRoleName($user);
        $this->attachCompanyProfile($user);

        return $this->ok([
            'access_token' => $accessToken,
            'refresh_token' => $refreshToken,
            'token_type' => 'Bearer',
            'user' => $user,
        ], 'Authenticated');
    }
}
