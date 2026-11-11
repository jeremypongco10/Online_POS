<?php

namespace Config;

use CodeIgniter\Config\BaseConfig;

class Auth extends BaseConfig
{
    public string $jwtSecret;
    public string $jwtAlgo = 'HS256';
    public int $accessTokenTTL = 3600;       // 1 hour
    public int $refreshTokenTTL = 1209600;   // 14 days

    /**
     * How long one sign-in lasts, however active: the app signs out this
     * long after the password was entered (the POS waits for a sale in
     * progress to finish). Refreshing a token never extends it.
     */
    public int $sessionMaxTTL = 43200;       // 12 hours

    /** Server backstop past $sessionMaxTTL: no token is issued or renewed beyond it. */
    public int $sessionGraceTTL = 3600;      // 1 hour

    public int $maxLoginAttempts = 5;
    public int $lockoutMinutes = 15;

    public function __construct()
    {
        parent::__construct();

        $this->jwtSecret = (string) (env('JWT_SECRET') ?? '');
    }
}
