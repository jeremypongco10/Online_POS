<?php

namespace App\Filters;

use CodeIgniter\Filters\FilterInterface;
use CodeIgniter\HTTP\RequestInterface;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Services;

/**
 * Route filter argument is the required permission slug, e.g.
 * 'permission:products.create'. Must run after JwtAuthFilter.
 */
class PermissionFilter implements FilterInterface
{
    public function before(RequestInterface $request, $arguments = null)
    {
        // 'permission:a' needs a; 'permission:a,b,c' needs any one of them —
        // for read-only lists several screens depend on (the branches you
        // work at, your terminals), so a role isn't cut off from its own
        // job by lacking the permission to *manage* that list in Settings.
        $required = array_values(array_filter((array) $arguments, static fn ($p) => is_string($p) && $p !== ''));

        if ($required === []) {
            return $request;
        }

        $auth = Services::authContext();

        if (! $auth->authenticated) {
            return $this->deny('Authentication required', 401);
        }

        $allowed = false;
        foreach ($required as $permission) {
            if ($auth->hasPermission($permission)) {
                $allowed = true;
                break;
            }
        }

        if (! $allowed) {
            return $this->deny('You do not have permission to perform this action', 403);
        }

        return $request;
    }

    public function after(RequestInterface $request, ResponseInterface $response, $arguments = null)
    {
        // no-op
    }

    private function deny(string $message, int $status)
    {
        return Services::response()->setStatusCode($status)->setJSON([
            'success' => false,
            'message' => $message,
            'data' => null,
            'errors' => null,
            'meta' => null,
        ]);
    }
}
