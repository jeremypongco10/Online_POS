<?php

namespace App\Models;

use CodeIgniter\Model;

/**
 * One numbered line on a bin's count sheet. counted_quantity is the
 * counter's figure and stays as entered once the bin closes; an auditor's
 * correction goes in audited_quantity beside it.
 */
class PhysicalInventoryLineModel extends Model
{
    protected $table = 'physical_inventory_lines';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = true;
    protected $createdField = 'created_at';
    protected $updatedField = 'updated_at';

    protected $allowedFields = [
        'physical_inventory_id', 'count_bin_id', 'line_no', 'product_id',
        'counted_quantity', 'audited_quantity', 'is_removed',
        'counted_by', 'counted_at', 'audited_by', 'audited_at',
    ];
}
