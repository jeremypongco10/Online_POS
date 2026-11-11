<?php

namespace App\Libraries;

use Config\Auth as AuthConfig;
use Firebase\JWT\ExpiredException;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Firebase\JWT\SignatureInvalidException;
use stdClass;
use UnexpectedValueException;

/**
 * Encodes/decodes access and refresh JWTs for the API.
 */
class JwtService
{
    private AuthConfig $config;

    public function __construct()
    {
        $this->config = config(AuthConfig::class);
    }

    /**
     * When a sign-in made at $authTime must end: `ends` is when the app
     * signs out, `hard` is the backstop no token outlives.
     *
     * @return array{ends: int, hard: int}
     */
    public function sessionLimits(int $authTime): array
    {
        $ends = $authTime + $this->config->sessionMaxTTL;

        return ['ends' => $ends, 'hard' => $ends + $this->config->sessionGraceTTL];
    }

    public function issueAccessToken(int $userId, int $companyId, ?int $roleId, array $permissions, ?int $authTime = null): string
    {
        $now = time();
        $hard = $this->sessionLimits($authTime ?? $now)['hard'];

        $payload = [
            'iat' => $now,
            'exp' => min($now + $this->config->accessTokenTTL, $hard),
            'jti' => $this->newJti(),
            'sub' => $userId,
            'type' => 'access',
            'company_id' => $companyId,
            'role_id' => $roleId,
            'permissions' => $permissions,
        ];

        return JWT::encode($payload, $this->config->jwtSecret, $this->config->jwtAlgo);
    }

    /**
     * $authTime is when the password was entered; a refreshed token keeps
     * the original one, so refreshing never stretches the session.
     */
    public function issueRefreshToken(int $userId, ?int $authTime = null): string
    {
        $now = time();
        $authTime ??= $now;
        $limits = $this->sessionLimits($authTime);

        $payload = [
            'iat' => $now,
            'exp' => min($now + $this->config->refreshTokenTTL, $limits['hard']),
            'jti' => $this->newJti(),
            'sub' => $userId,
            'type' => 'refresh',
            'auth_time' => $authTime,
            // Read by the app to sign out on time (see sessionTimeout.ts).
            'session_ends' => $limits['ends'],
        ];

        return JWT::encode($payload, $this->config->jwtSecret, $this->config->jwtAlgo);
    }

    private function newJti(): string
    {
        return bin2hex(random_bytes(16));
    }

    /**
     * @throws ExpiredException|SignatureInvalidException|UnexpectedValueException
     */
    public function decode(string $token): stdClass
    {
        return JWT::decode($token, new Key($this->config->jwtSecret, $this->config->jwtAlgo));
    }
}
