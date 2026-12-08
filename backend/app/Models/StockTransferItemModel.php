<?php

namespace App\Models;

use CodeIgniter\Model;

/** One product on a stock transfer: quantity sent, and received_quantity once it arrives. */
class StockTransferItemModel extends Model
{
    protected $table = 'stock_transfer_items';
    protected $primaryKey = 'id';
    protected $useAutoIncrement = true;
    protected $returnType = 'object';
    protected $useTimestamps = false;

    protected $allowedFields = ['stock_transfer_id', 'product_id', 'quantity', 'received_quantity'];
}
