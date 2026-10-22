<?php

namespace App\Models;

use CodeIgniter\Model;

class StocktakeItemModel extends Model
{
    protected $table = 'stocktake_items';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = true;
    protected $createdField = 'created_at';
    protected $updatedField = 'updated_at';

    protected $allowedFields = [
        'stocktake_id', 'product_id', 'counted_quantity', 'system_quantity',
        'adjusted_quantity', 'counted_by', 'counted_at',
    ];
}
