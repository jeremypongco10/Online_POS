-- ============================================================================
-- Update: Quotations + Stocktakes (migrations 2026-10-22-000116 and -000117)
--
-- The phpMyAdmin alternative to `php spark migrate`, for a cPanel plan with
-- no Terminal. Does exactly what those two migrations do, and records them as
-- run so a later `php spark migrate` doesn't try to apply them again.
--
-- How to run:
--   1. Back up first: phpMyAdmin -> your POS database -> Export -> Go.
--   2. phpMyAdmin -> select your POS database -> Import -> choose this file -> Go.
--
-- Safe to run more than once: every step skips what already exists.
-- Changes no existing rows. Adds:
--   - tables quotations, quotation_items, stocktakes, stocktake_items
--   - permissions quotations.view and quotations.manage, granted to every
--     role that already has customers.update (review in Team -> Roles)
--   - two rows in `migrations`
-- ============================================================================

-- ── Quotations ──────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `quotations` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned DEFAULT NULL,
  `user_id` bigint(20) unsigned DEFAULT NULL,
  `quote_number` varchar(40) NOT NULL,
  `status` enum('draft','sent','converted','cancelled') NOT NULL DEFAULT 'draft',
  `quote_date` date DEFAULT NULL,
  `valid_until` date DEFAULT NULL,
  `customer_name` varchar(150) DEFAULT NULL,
  `customer_phone` varchar(50) DEFAULT NULL,
  `customer_email` varchar(150) DEFAULT NULL,
  `customer_address` varchar(255) DEFAULT NULL,
  `subtotal` decimal(15,2) NOT NULL DEFAULT 0.00,
  `discount_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `tax_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `notes` varchar(500) DEFAULT NULL,
  `sent_at` datetime DEFAULT NULL,
  `sale_id` bigint(20) unsigned DEFAULT NULL,
  `converted_at` datetime DEFAULT NULL,
  `converted_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_quote_number` (`company_id`,`quote_number`),
  KEY `quotations_user_id_foreign` (`user_id`),
  KEY `store_id` (`store_id`),
  KEY `customer_id` (`customer_id`),
  KEY `sale_id` (`sale_id`),
  KEY `company_id_status` (`company_id`,`status`),
  CONSTRAINT `quotations_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `quotations_customer_id_foreign` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `quotations_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `quotations_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `quotation_items` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `quotation_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `product_name` varchar(255) DEFAULT NULL,
  `product_sku` varchar(100) DEFAULT NULL,
  `tax_rate_id` bigint(20) unsigned DEFAULT NULL,
  `quantity` decimal(15,4) NOT NULL,
  `unit_price` decimal(15,2) NOT NULL,
  `discount` decimal(15,2) NOT NULL DEFAULT 0.00,
  `tax_rate` decimal(7,4) NOT NULL DEFAULT 0.0000,
  `tax_amount` decimal(15,2) NOT NULL DEFAULT 0.00,
  `line_total` decimal(15,2) NOT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `quotation_id` (`quotation_id`),
  KEY `product_id` (`product_id`),
  CONSTRAINT `quotation_items_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `quotation_items_quotation_id_foreign` FOREIGN KEY (`quotation_id`) REFERENCES `quotations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `permissions` (`name`, `slug`, `description`, `created_at`, `updated_at`)
SELECT 'View Quotations', 'quotations.view', 'Can view customer quotations', NOW(), NOW() FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `slug` = 'quotations.view');

INSERT INTO `permissions` (`name`, `slug`, `description`, `created_at`, `updated_at`)
SELECT 'Manage Quotations', 'quotations.manage', 'Can create, edit, send and cancel customer quotations', NOW(), NOW() FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `slug` = 'quotations.manage');

-- Every role that can already edit customers gets both.
INSERT INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT DISTINCT rp.`role_id`, newp.`id`, NOW()
FROM `role_permissions` rp
JOIN `permissions` basep ON basep.`id` = rp.`permission_id` AND basep.`slug` = 'customers.update'
JOIN `permissions` newp ON newp.`slug` IN ('quotations.view', 'quotations.manage')
WHERE NOT EXISTS (
  SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = rp.`role_id` AND x.`permission_id` = newp.`id`
);

-- ── Stocktakes ──────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `stocktakes` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `reference` varchar(40) NOT NULL,
  `status` enum('in_progress','completed','cancelled') NOT NULL DEFAULT 'in_progress',
  `category_id` bigint(20) unsigned DEFAULT NULL,
  `notes` varchar(255) DEFAULT NULL,
  `started_by` bigint(20) unsigned DEFAULT NULL,
  `completed_by` bigint(20) unsigned DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_reference` (`company_id`,`reference`),
  KEY `stocktakes_category_id_foreign` (`category_id`),
  KEY `store_id_status` (`store_id`,`status`),
  CONSTRAINT `stocktakes_category_id_foreign` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `stocktakes_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `stocktakes_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `stocktake_items` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `stocktake_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `counted_quantity` decimal(15,4) DEFAULT NULL,
  `system_quantity` decimal(15,4) DEFAULT NULL,
  `adjusted_quantity` decimal(15,4) DEFAULT NULL,
  `counted_by` bigint(20) unsigned DEFAULT NULL,
  `counted_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stocktake_id_product_id` (`stocktake_id`,`product_id`),
  KEY `product_id` (`product_id`),
  CONSTRAINT `stocktake_items_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `stocktake_items_stocktake_id_foreign` FOREIGN KEY (`stocktake_id`) REFERENCES `stocktakes` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ── Record both migrations as run ───────────────────────────────────────────

SET @batch = (SELECT COALESCE(MAX(`batch`), 0) + 1 FROM `migrations`);

INSERT INTO `migrations` (`version`, `class`, `group`, `namespace`, `time`, `batch`)
SELECT '2026-10-22-000116', 'App\\Database\\Migrations\\CreateQuotations', 'default', 'App', UNIX_TIMESTAMP(), @batch FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `version` = '2026-10-22-000116');

INSERT INTO `migrations` (`version`, `class`, `group`, `namespace`, `time`, `batch`)
SELECT '2026-10-22-000117', 'App\\Database\\Migrations\\CreateStocktakes', 'default', 'App', UNIX_TIMESTAMP(), @batch FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `version` = '2026-10-22-000117');
