<?php

namespace App\Models;

use CodeIgniter\Model;

class StocktakeModel extends Model
{
    public const STATUS_IN_PROGRESS = 'in_progress';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_CANCELLED = 'cancelled';

    protected $table = 'stocktakes';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = true;
    protected $createdField = 'created_at';
    protected $updatedField = 'updated_at';

    protected $allowedFields = [
        'company_id', 'store_id', 'reference', 'status', 'category_id', 'notes',
        'started_by', 'completed_by', 'completed_at', 'cancelled_at',
    ];

    protected $validationRules = [
        'company_id' => ['label' => 'Company', 'rules' => 'required|is_natural_no_zero'],
        'store_id' => ['label' => 'Branch', 'rules' => 'required|is_natural_no_zero'],
        'reference' => ['label' => 'Reference', 'rules' => 'required|max_length[40]'],
        'status' => ['label' => 'Status', 'rules' => 'permit_empty|in_list[in_progress,completed,cancelled]'],
        'category_id' => ['label' => 'Category', 'rules' => 'permit_empty|is_natural_no_zero'],
        'notes' => ['label' => 'Notes', 'rules' => 'permit_empty|max_length[255]'],
    ];
}
