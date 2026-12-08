-- ============================================================================
-- Update: Stock Transfers (migration 2026-12-07-000121)
--
-- The phpMyAdmin alternative to `php spark migrate`, for a cPanel plan with
-- no Terminal. Does exactly what the migration does, and records it as run
-- so a later `php spark migrate` doesn't try to apply it again.
--
-- How to run:
--   1. Back up first: phpMyAdmin -> your POS database -> Export -> Go.
--   2. phpMyAdmin -> select your POS database in the left sidebar ->
--      Import -> choose this file -> Go.
--
-- Safe to run more than once: every step skips what already exists.
-- Changes no existing rows. Adds:
--   - tables stock_transfers, stock_transfer_items (bulk transfers,
--     TR-000001, sent by one branch and received by the other)
--   - one row in `migrations`
-- No new permission: it uses the existing inventory.transfer.
--
-- Upload the new API at the same time (or right after): the new
-- Inventory -> Transfers tab needs both.
-- ============================================================================

-- ── Tables ──────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `stock_transfers` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `reference` varchar(40) NOT NULL,
  `from_store_id` bigint(20) unsigned NOT NULL,
  `to_store_id` bigint(20) unsigned NOT NULL,
  `status` enum('draft','in_transit','received','cancelled') NOT NULL DEFAULT 'draft',
  `notes` varchar(255) DEFAULT NULL,
  `receive_notes` varchar(255) DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `sent_by` bigint(20) unsigned DEFAULT NULL,
  `sent_at` datetime DEFAULT NULL,
  `received_by` bigint(20) unsigned DEFAULT NULL,
  `received_at` datetime DEFAULT NULL,
  `cancelled_by` bigint(20) unsigned DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_reference` (`company_id`,`reference`),
  KEY `from_store_id_status` (`from_store_id`,`status`),
  KEY `to_store_id_status` (`to_store_id`,`status`),
  CONSTRAINT `stock_transfers_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `stock_transfers_from_store_id_foreign` FOREIGN KEY (`from_store_id`) REFERENCES `stores` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `stock_transfers_to_store_id_foreign` FOREIGN KEY (`to_store_id`) REFERENCES `stores` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `stock_transfer_items` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `stock_transfer_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `quantity` decimal(15,4) NOT NULL DEFAULT 0.0000,
  `received_quantity` decimal(15,4) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stock_transfer_id_product_id` (`stock_transfer_id`,`product_id`),
  KEY `product_id` (`product_id`),
  CONSTRAINT `stock_transfer_items_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `stock_transfer_items_stock_transfer_id_foreign` FOREIGN KEY (`stock_transfer_id`) REFERENCES `stock_transfers` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ── Record the migration as run ─────────────────────────────────────────────

SET @batch = (SELECT COALESCE(MAX(`batch`), 0) + 1 FROM `migrations`);

INSERT INTO `migrations` (`version`, `class`, `group`, `namespace`, `time`, `batch`)
SELECT '2026-12-07-000121', 'App\\Database\\Migrations\\CreateStockTransfers', 'default', 'App', UNIX_TIMESTAMP(), @batch FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `version` = '2026-12-07-000121');
