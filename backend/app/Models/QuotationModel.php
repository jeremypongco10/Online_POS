<?php

namespace App\Models;

use CodeIgniter\Model;

class QuotationModel extends Model
{
    public const STATUS_DRAFT = 'draft';
    public const STATUS_SENT = 'sent';
    public const STATUS_CONVERTED = 'converted';
    public const STATUS_CANCELLED = 'cancelled';

    /** Still on offer: can be edited, sent, cancelled or rung up. */
    public const OPEN_STATUSES = [self::STATUS_DRAFT, self::STATUS_SENT];

    protected $table = 'quotations';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = true;
    protected $createdField = 'created_at';
    protected $updatedField = 'updated_at';

    protected $allowedFields = [
        'company_id', 'store_id', 'customer_id', 'user_id', 'quote_number', 'status',
        'quote_date', 'valid_until', 'customer_name', 'customer_phone', 'customer_email', 'customer_address',
        'subtotal', 'discount_total', 'tax_total', 'total', 'notes',
        'sent_at', 'sale_id', 'converted_at', 'converted_by',
    ];

    protected $validationRules = [
        'company_id' => ['label' => 'Company', 'rules' => 'required|is_natural_no_zero'],
        'store_id' => ['label' => 'Branch', 'rules' => 'required|is_natural_no_zero'],
        'customer_id' => ['label' => 'Customer', 'rules' => 'permit_empty|is_natural_no_zero'],
        'quote_number' => ['label' => 'Quote number', 'rules' => 'required|max_length[40]'],
        'status' => ['label' => 'Status', 'rules' => 'permit_empty|in_list[draft,sent,converted,cancelled]'],
        'quote_date' => ['label' => 'Quote date', 'rules' => 'permit_empty|valid_date[Y-m-d]'],
        'valid_until' => ['label' => 'Valid until', 'rules' => 'permit_empty|valid_date[Y-m-d]'],
        'customer_name' => ['label' => 'Customer name', 'rules' => 'permit_empty|max_length[150]'],
        'customer_phone' => ['label' => 'Phone', 'rules' => 'permit_empty|max_length[50]'],
        'customer_email' => ['label' => 'Email', 'rules' => 'permit_empty|valid_email|max_length[150]'],
        'customer_address' => ['label' => 'Address', 'rules' => 'permit_empty|max_length[255]'],
        'notes' => ['label' => 'Notes', 'rules' => 'permit_empty|max_length[500]'],
        'subtotal' => ['label' => 'Subtotal', 'rules' => 'permit_empty|decimal'],
        'discount_total' => ['label' => 'Discount total', 'rules' => 'permit_empty|decimal'],
        'tax_total' => ['label' => 'Tax total', 'rules' => 'permit_empty|decimal'],
        'total' => ['label' => 'Total', 'rules' => 'permit_empty|decimal'],
    ];
}
