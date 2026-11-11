<?php

namespace App\Models;

use CodeIgniter\Model;

/** A bin being counted in a Physical Inventory: open while scanned, closed when done. */
class PhysicalInventoryBinModel extends Model
{
    public const STATUS_OPEN = 'open';
    public const STATUS_CLOSED = 'closed';

    protected $table = 'physical_inventory_bins';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = true;
    protected $createdField = 'created_at';
    protected $updatedField = 'updated_at';

    protected $allowedFields = [
        'physical_inventory_id', 'bin_location_id', 'status',
        'opened_by', 'opened_at', 'closed_by', 'closed_at', 'reopened_by', 'reopened_at',
    ];
}
