<?php

namespace App\Controllers\Api\V1;

use App\Controllers\Api\BaseCrudController;
use App\Models\BinLocationModel;
use App\Models\StoreModel;
use Config\Database;
use Config\Services;

/**
 * /api/v1/bin-locations — the places stock sits in a branch (LD001A,
 * HALLWAY, …), counted one by one in a Physical Inventory.
 *
 * A code is unique within its branch and stored upper-case, since it is
 * scanned from a printed label. An inactive bin is excluded from counting,
 * and `remarks` says why. A bin already used in a count can't be deleted —
 * its count lines point at it — so it is made inactive instead.
 */
class BinLocationsController extends BaseCrudController
{
    protected string $modelClass = BinLocationModel::class;
    protected array $allowedFilters = ['store_id', 'is_active'];
    protected array $allowedSorts = ['id', 'code', 'description', 'created_at'];
    protected array $searchableFields = ['code', 'description', 'remarks'];
    protected string $defaultSort = 'code';
    protected ?string $storeColumn = 'store_id';

    public function index()
    {
        $result = $this->listResource($this->applyScope(), $this->allowedFilters, $this->allowedSorts, $this->searchableFields, $this->defaultSort);

        return $this->ok($this->withUsage($result['data']), '', $result['meta']);
    }

    /** POST /api/v1/bin-locations  body: { store_id, code, description?, is_active?, remarks? } */
    public function create()
    {
        $payload = $this->payload();
        $storeId = (int) ($payload['store_id'] ?? 0);
        if (! $this->ownStore($storeId)) {
            return $this->validationFail(['store_id' => 'Pick one of your branches']);
        }

        $fields = $this->fields($payload);
        if (is_array($fields) && isset($fields['error'])) {
            return $this->validationFail($fields['error']);
        }
        if ($this->model->where('store_id', $storeId)->where('code', $fields['code'])->first()) {
            return $this->validationFail(['code' => "Bin {$fields['code']} already exists at this branch"]);
        }

        $id = $this->model->insert(['company_id' => Services::authContext()->companyId, 'store_id' => $storeId, ...$fields], true);
        if ($id === false) {
            return $this->validationFail($this->model->errors());
        }
        $bin = $this->model->find($id);
        Services::auditLogger()->log('create', 'Bin Location', (int) $id, $bin->code, (array) $bin);

        return $this->created($this->withUsage([$bin])[0]);
    }

    /** PUT /api/v1/bin-locations/{id}  body: { code?, description?, is_active?, remarks? } — the branch never changes. */
    public function update($id = null)
    {
        $bin = $this->applyScope()->find($id);
        if (! $bin) {
            return $this->notFound();
        }

        $payload = $this->payload() + ['code' => $bin->code];
        $fields = $this->fields($payload, $bin);
        if (is_array($fields) && isset($fields['error'])) {
            return $this->validationFail($fields['error']);
        }
        if ($fields['code'] !== $bin->code && $this->model->where('store_id', $bin->store_id)->where('code', $fields['code'])->where('id !=', $bin->id)->first()) {
            return $this->validationFail(['code' => "Bin {$fields['code']} already exists at this branch"]);
        }
        if ($fields['code'] !== $bin->code && $this->usedInCounts([(int) $bin->id]) !== []) {
            return $this->validationFail(['code' => 'This bin has already been counted, so its code can no longer change']);
        }

        $this->model->update($bin->id, $fields);
        $after = $this->model->find($bin->id);
        Services::auditLogger()->log('update', 'Bin Location', (int) $bin->id, $after->code, ['before' => (array) $bin, 'after' => (array) $after]);

        return $this->ok($this->withUsage([$after])[0]);
    }

    public function delete($id = null)
    {
        $bin = $this->applyScope()->find($id);
        if (! $bin) {
            return $this->notFound();
        }
        if ($this->usedInCounts([(int) $bin->id]) !== []) {
            return $this->apiFail("Bin {$bin->code} has been counted before, so it can't be deleted. Make it inactive instead.", 422);
        }

        $this->model->delete($bin->id);
        Services::auditLogger()->log('delete', 'Bin Location', (int) $bin->id, $bin->code, (array) $bin);

        return $this->noContentOk();
    }

    /**
     * POST /api/v1/bin-locations/import  body: { store_id, bins: [{ code, description? }] }
     * Adds the bins a branch doesn't have yet, by code; a code it already
     * has gets the description if one is given. Returns what happened.
     */
    public function import()
    {
        $payload = $this->payload();
        $storeId = (int) ($payload['store_id'] ?? 0);
        if (! $this->ownStore($storeId)) {
            return $this->validationFail(['store_id' => 'Pick one of your branches']);
        }
        $rows = is_array($payload['bins'] ?? null) ? $payload['bins'] : [];
        if ($rows === [] || count($rows) > 5000) {
            return $this->validationFail(['bins' => 'Give between 1 and 5,000 bins']);
        }

        $existing = [];
        foreach ($this->model->where('store_id', $storeId)->findAll() as $bin) {
            $existing[$bin->code] = $bin;
        }

        $added = $updated = 0;
        $skipped = [];
        $now = date('Y-m-d H:i:s');
        $companyId = Services::authContext()->companyId;
        $db = Database::connect();
        $db->transStart();
        foreach ($rows as $i => $row) {
            $code = self::normalizeCode((string) ($row['code'] ?? ''));
            $description = trim((string) ($row['description'] ?? '')) ?: null;
            if ($code === '' || strlen($code) > 40 || ($description !== null && mb_strlen($description) > 150)) {
                $skipped[] = ['row' => $i + 1, 'code' => $code, 'reason' => $code === '' ? 'No code' : 'Too long'];

                continue;
            }
            if (isset($existing[$code])) {
                if ($description !== null && $description !== $existing[$code]->description) {
                    $this->model->update($existing[$code]->id, ['description' => $description]);
                    $existing[$code]->description = $description;
                    $updated++;
                }

                continue;
            }
            $db->table('bin_locations')->insert([
                'company_id' => $companyId, 'store_id' => $storeId, 'code' => $code, 'description' => $description,
                'is_active' => 1, 'created_at' => $now, 'updated_at' => $now,
            ]);
            $existing[$code] = (object) ['id' => $db->insertID(), 'code' => $code, 'description' => $description];
            $added++;
        }
        $db->transComplete();

        Services::auditLogger()->log('import', 'Bin Location', null, "{$added} added", [
            'store_id' => ['old' => null, 'new' => $storeId],
            'added' => ['old' => null, 'new' => $added],
            'updated' => ['old' => null, 'new' => $updated],
        ]);

        return $this->ok(['added' => $added, 'updated' => $updated, 'skipped' => $skipped], "{$added} bin" . ($added === 1 ? '' : 's') . ' added');
    }

    /** Bin codes are scanned from labels: trimmed, upper-case, inner spaces kept. */
    public static function normalizeCode(string $code): string
    {
        return strtoupper(trim($code));
    }

    /** The editable fields from a payload, or ['error' => [...]]. */
    private function fields(array $payload, ?object $current = null): array
    {
        $code = self::normalizeCode((string) ($payload['code'] ?? ''));
        if ($code === '') {
            return ['error' => ['code' => 'Enter the bin code']];
        }
        if (strlen($code) > 40) {
            return ['error' => ['code' => 'Keep the bin code to 40 characters']];
        }
        $fields = ['code' => $code];
        foreach (['description' => 150, 'remarks' => 255] as $field => $max) {
            if (array_key_exists($field, $payload) || $current === null) {
                $value = trim((string) ($payload[$field] ?? '')) ?: null;
                if ($value !== null && mb_strlen($value) > $max) {
                    return ['error' => [$field => "Keep it to {$max} characters"]];
                }
                $fields[$field] = $value;
            }
        }
        if (array_key_exists('is_active', $payload) || $current === null) {
            $fields['is_active'] = filter_var($payload['is_active'] ?? true, FILTER_VALIDATE_BOOLEAN) ? 1 : 0;
        }

        return $fields;
    }

    private function ownStore(int $storeId): bool
    {
        $auth = Services::authContext();
        $store = $storeId > 0 ? model(StoreModel::class)->find($storeId) : null;

        return $store && (int) $store->company_id === (int) $auth->companyId && $auth->canAccessStore($storeId);
    }

    /** @return int[] which of these bins appear in any count */
    private function usedInCounts(array $binIds): array
    {
        if ($binIds === []) {
            return [];
        }

        return array_map('intval', array_column(Database::connect()->table('physical_inventory_bins')
            ->select('bin_location_id')->distinct()->whereIn('bin_location_id', $binIds)->get()->getResultArray(), 'bin_location_id'));
    }

    /** Adds store_name, and times_counted so the screen knows which bins can still be deleted or renamed. */
    private function withUsage(array $rows): array
    {
        if ($rows === []) {
            return $rows;
        }
        $stores = [];
        foreach (model(StoreModel::class)->whereIn('id', array_unique(array_map(static fn ($r) => (int) $r->store_id, $rows)))->findAll() as $s) {
            $stores[(int) $s->id] = $s->name;
        }
        $counts = [];
        $usage = Database::connect()->table('physical_inventory_bins')
            ->select('bin_location_id, COUNT(*) AS n')
            ->whereIn('bin_location_id', array_map(static fn ($r) => (int) $r->id, $rows))
            ->groupBy('bin_location_id')->get()->getResult();
        foreach ($usage as $u) {
            $counts[(int) $u->bin_location_id] = (int) $u->n;
        }
        foreach ($rows as $row) {
            $row->id = (int) $row->id;
            $row->store_id = (int) $row->store_id;
            $row->is_active = (int) $row->is_active === 1;
            $row->store_name = $stores[$row->store_id] ?? null;
            $row->times_counted = $counts[$row->id] ?? 0;
        }

        return $rows;
    }
}
