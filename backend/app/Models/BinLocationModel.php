<?php

namespace App\Models;

use CodeIgniter\Model;

/** A place stock sits in a branch — counted bin by bin in a Physical Inventory (see CreatePhysicalInventory). */
class BinLocationModel extends Model
{
    protected $table = 'bin_locations';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = true;
    protected $createdField = 'created_at';
    protected $updatedField = 'updated_at';

    protected $allowedFields = ['company_id', 'store_id', 'code', 'description', 'is_active', 'remarks'];

    protected $validationRules = [
        'company_id' => ['label' => 'Company', 'rules' => 'required|is_natural_no_zero'],
        'store_id' => ['label' => 'Branch', 'rules' => 'required|is_natural_no_zero'],
        'code' => ['label' => 'Bin code', 'rules' => 'required|max_length[40]'],
        'description' => ['label' => 'Description', 'rules' => 'permit_empty|max_length[150]'],
        'is_active' => ['label' => 'Status', 'rules' => 'permit_empty|in_list[0,1]'],
        'remarks' => ['label' => 'Remarks', 'rules' => 'permit_empty|max_length[255]'],
    ];
}
