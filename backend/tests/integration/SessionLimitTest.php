<?php

use App\Models\CompanyModel;
use App\Models\RoleModel;
use App\Models\UserModel;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;
use Firebase\JWT\JWT;

/**
 * A sign-in lasts 12 hours however active it is (Config\Auth::$sessionMaxTTL),
 * with a 1-hour server backstop on top for a POS finishing a sale.
 * Refreshing keeps the original sign-in time, so it can't stretch the
 * session — before this, every refresh started a fresh 14 days and a tab
 * left open stayed signed in indefinitely.
 *
 * @internal
 */
final class SessionLimitTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate = false;
    protected $refresh = false;
    protected $seed = '';

    private int $companyId;
    private int $userId;
    private string $username;

    protected function setUp(): void
    {
        parent::setUp();

        $suffix = bin2hex(random_bytes(4));
        $this->companyId = (int) model(CompanyModel::class)->insert(['trade_name' => "Session Co {$suffix}"], true);
        $role = (int) model(RoleModel::class)->insert(['company_id' => $this->companyId, 'name' => 'Session Tester'], true);
        $this->username = "session_{$suffix}";
        $this->userId = (int) model(UserModel::class)->insert([
            'company_id' => $this->companyId, 'role_id' => $role, 'name' => 'Session Tester',
            'email' => "session-{$suffix}@example.com", 'username' => $this->username, 'password' => 'Password123!', 'is_active' => 1,
        ], true);
    }

    protected function tearDown(): void
    {
        $db = \Config\Database::connect();
        $db->table('revoked_tokens')->where('user_id', $this->userId)->delete();
        $db->table('audit_logs')->where('company_id', $this->companyId)->delete();
        $db->table('users')->where('company_id', $this->companyId)->delete();
        $db->table('roles')->where('company_id', $this->companyId)->delete();
        $db->table('companies')->where('id', $this->companyId)->delete();

        parent::tearDown();
    }

    private function claims(string $token): object
    {
        return json_decode(base64_decode(strtr(explode('.', $token)[1], '-_', '+/')));
    }

    /** A refresh token as an earlier sign-in would have left it. */
    private function refreshToken(int $iat, ?int $authTime): string
    {
        $config = config(\Config\Auth::class);
        $payload = ['iat' => $iat, 'exp' => time() + 3600, 'jti' => bin2hex(random_bytes(16)), 'sub' => $this->userId, 'type' => 'refresh'];
        if ($authTime !== null) {
            $payload['auth_time'] = $authTime;
        }

        return JWT::encode($payload, $config->jwtSecret, $config->jwtAlgo);
    }

    private function refresh(string $token)
    {
        return $this->withBodyFormat('json')->post('/api/v1/auth/refresh', ['refresh_token' => $token]);
    }

    public function testSignInStartsATwelveHourSession(): void
    {
        $before = time();
        $response = $this->withBodyFormat('json')->post('/api/v1/auth/login', ['identifier' => $this->username, 'password' => 'Password123!']);
        $response->assertStatus(200);
        $data = json_decode($response->getJSON(), true)['data'];

        $refresh = $this->claims($data['refresh_token']);
        $this->assertGreaterThanOrEqual($before, $refresh->auth_time);
        $this->assertSame($refresh->auth_time + 43200, $refresh->session_ends);
        $this->assertLessThanOrEqual($refresh->auth_time + 43200 + 3600, $refresh->exp, 'No longer than the 14 days it used to be');
    }

    public function testRefreshingKeepsTheOriginalSignInTime(): void
    {
        $signedIn = time() - 2 * 3600;
        $response = $this->refresh($this->refreshToken(time() - 600, $signedIn));
        $response->assertStatus(200);
        $data = json_decode($response->getJSON(), true)['data'];

        $refresh = $this->claims($data['refresh_token']);
        $this->assertSame($signedIn, $refresh->auth_time);
        $this->assertSame($signedIn + 43200, $refresh->session_ends);
        $this->assertLessThanOrEqual($signedIn + 46800, $this->claims($data['access_token'])->exp);
    }

    public function testASessionPastItsLimitCannotBeRenewed(): void
    {
        // 12 hours plus the 1-hour backstop have passed since signing in.
        $this->refresh($this->refreshToken(time() - 600, time() - 13 * 3600 - 60))->assertStatus(401);

        // Inside the backstop hour (a POS finishing a sale) it still renews.
        $this->refresh($this->refreshToken(time() - 600, time() - 12 * 3600 - 60))->assertStatus(200);
    }

    public function testATokenFromBeforeTheLimitEndsTooAndCarriesItsIssueTime(): void
    {
        $issued = time() - 600;
        $response = $this->refresh($this->refreshToken($issued, null));
        $response->assertStatus(200);
        $this->assertSame($issued, $this->claims(json_decode($response->getJSON(), true)['data']['refresh_token'])->auth_time);

        $this->refresh($this->refreshToken(time() - 14 * 3600, null))->assertStatus(401);
    }
}
