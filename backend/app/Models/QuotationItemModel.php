<?php

namespace App\Models;

use CodeIgniter\Model;

class QuotationItemModel extends Model
{
    protected $table = 'quotation_items';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = true;
    protected $createdField = 'created_at';
    protected $updatedField = 'updated_at';

    protected $allowedFields = [
        'quotation_id', 'product_id', 'product_name', 'product_sku', 'tax_rate_id',
        'quantity', 'unit_price', 'discount', 'tax_rate', 'tax_amount', 'line_total',
    ];

    protected $validationRules = [
        'quotation_id' => ['label' => 'Quotation', 'rules' => 'required|is_natural_no_zero'],
        'product_id' => ['label' => 'Product', 'rules' => 'required|is_natural_no_zero'],
        'tax_rate_id' => ['label' => 'Tax rate', 'rules' => 'permit_empty|is_natural_no_zero'],
        'quantity' => ['label' => 'Quantity', 'rules' => 'required|decimal'],
        'unit_price' => ['label' => 'Unit price', 'rules' => 'required|decimal'],
        'discount' => ['label' => 'Discount', 'rules' => 'permit_empty|decimal'],
        'tax_rate' => ['label' => 'Tax rate percentage', 'rules' => 'permit_empty|decimal'],
        'tax_amount' => ['label' => 'Tax amount', 'rules' => 'permit_empty|decimal'],
        'line_total' => ['label' => 'Line total', 'rules' => 'required|decimal'],
    ];
}
