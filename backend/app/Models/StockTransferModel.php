<?php

namespace App\Models;

use CodeIgniter\Model;

/** One stock transfer between two branches (TR-000001) — see CreateStockTransfers. */
class StockTransferModel extends Model
{
    public const STATUS_DRAFT = 'draft';
    public const STATUS_IN_TRANSIT = 'in_transit';
    public const STATUS_RECEIVED = 'received';
    public const STATUS_CANCELLED = 'cancelled';

    protected $table = 'stock_transfers';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = true;
    protected $createdField = 'created_at';
    protected $updatedField = 'updated_at';

    protected $allowedFields = [
        'company_id', 'reference', 'from_store_id', 'to_store_id', 'status', 'notes', 'receive_notes',
        'created_by', 'sent_by', 'sent_at', 'received_by', 'received_at', 'cancelled_by', 'cancelled_at',
    ];

    protected $validationRules = [
        'company_id' => ['label' => 'Company', 'rules' => 'required|is_natural_no_zero'],
        'reference' => ['label' => 'Reference', 'rules' => 'required|max_length[40]'],
        'from_store_id' => ['label' => 'From branch', 'rules' => 'required|is_natural_no_zero'],
        'to_store_id' => ['label' => 'To branch', 'rules' => 'required|is_natural_no_zero'],
        'status' => ['label' => 'Status', 'rules' => 'permit_empty|in_list[draft,in_transit,received,cancelled]'],
        'notes' => ['label' => 'Notes', 'rules' => 'permit_empty|max_length[255]'],
        'receive_notes' => ['label' => 'Receiving notes', 'rules' => 'permit_empty|max_length[255]'],
    ];
}
