-- ============================================================================
-- Update: Physical Inventory (migration 2026-10-27-000119)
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
--   - tables bin_locations, physical_inventories, physical_inventory_stock,
--     physical_inventory_bins, physical_inventory_lines
--   - permission inventory.count ("Count Stock"), granted to every role that
--     already has inventory.adjust (review in Team -> Roles; give it to a
--     counter role that should only scan bins)
--   - one row in `migrations`
--
-- Run 2026-10-26_allow_zero_stock_sales.sql first if it hasn't been run.
-- ============================================================================

-- ── Tables ──────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS `bin_locations` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `code` varchar(40) NOT NULL,
  `description` varchar(150) DEFAULT NULL,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `remarks` varchar(255) DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `store_id_code` (`store_id`,`code`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `bin_locations_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `bin_locations_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `physical_inventories` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `reference` varchar(40) NOT NULL,
  `status` enum('in_progress','completed','cancelled') NOT NULL DEFAULT 'in_progress',
  `notes` varchar(255) DEFAULT NULL,
  `started_by` bigint(20) unsigned DEFAULT NULL,
  `completed_by` bigint(20) unsigned DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_reference` (`company_id`,`reference`),
  KEY `store_id_status` (`store_id`,`status`),
  CONSTRAINT `physical_inventories_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `physical_inventories_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `physical_inventory_stock` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `physical_inventory_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `quantity` decimal(15,4) NOT NULL DEFAULT 0.0000,
  `unit_cost` decimal(15,2) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `physical_inventory_id_product_id` (`physical_inventory_id`,`product_id`),
  KEY `product_id` (`product_id`),
  CONSTRAINT `physical_inventory_stock_physical_inventory_id_foreign` FOREIGN KEY (`physical_inventory_id`) REFERENCES `physical_inventories` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `physical_inventory_stock_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `physical_inventory_bins` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `physical_inventory_id` bigint(20) unsigned NOT NULL,
  `bin_location_id` bigint(20) unsigned NOT NULL,
  `status` enum('open','closed') NOT NULL DEFAULT 'open',
  `opened_by` bigint(20) unsigned DEFAULT NULL,
  `opened_at` datetime DEFAULT NULL,
  `closed_by` bigint(20) unsigned DEFAULT NULL,
  `closed_at` datetime DEFAULT NULL,
  `reopened_by` bigint(20) unsigned DEFAULT NULL,
  `reopened_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `physical_inventory_id_bin_location_id` (`physical_inventory_id`,`bin_location_id`),
  KEY `bin_location_id` (`bin_location_id`),
  CONSTRAINT `physical_inventory_bins_bin_location_id_foreign` FOREIGN KEY (`bin_location_id`) REFERENCES `bin_locations` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `physical_inventory_bins_physical_inventory_id_foreign` FOREIGN KEY (`physical_inventory_id`) REFERENCES `physical_inventories` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `physical_inventory_lines` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `physical_inventory_id` bigint(20) unsigned NOT NULL,
  `count_bin_id` bigint(20) unsigned NOT NULL,
  `line_no` int(11) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `counted_quantity` decimal(15,4) DEFAULT NULL,
  `audited_quantity` decimal(15,4) DEFAULT NULL,
  `is_removed` tinyint(1) unsigned NOT NULL DEFAULT 0,
  `counted_by` bigint(20) unsigned DEFAULT NULL,
  `counted_at` datetime DEFAULT NULL,
  `audited_by` bigint(20) unsigned DEFAULT NULL,
  `audited_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `count_bin_id_line_no` (`count_bin_id`,`line_no`),
  KEY `physical_inventory_id_product_id` (`physical_inventory_id`,`product_id`),
  KEY `product_id` (`product_id`),
  CONSTRAINT `physical_inventory_lines_count_bin_id_foreign` FOREIGN KEY (`count_bin_id`) REFERENCES `physical_inventory_bins` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `physical_inventory_lines_physical_inventory_id_foreign` FOREIGN KEY (`physical_inventory_id`) REFERENCES `physical_inventories` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `physical_inventory_lines_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ── Permission ──────────────────────────────────────────────────────────────

INSERT INTO `permissions` (`name`, `slug`, `description`, `created_at`, `updated_at`)
SELECT 'Count Stock', 'inventory.count', 'Can open, scan and close bins in a physical inventory count', NOW(), NOW() FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `slug` = 'inventory.count');

-- Every role that can already adjust stock gets it.
INSERT INTO `role_permissions` (`role_id`, `permission_id`, `created_at`)
SELECT DISTINCT rp.`role_id`, newp.`id`, NOW()
FROM `role_permissions` rp
JOIN `permissions` basep ON basep.`id` = rp.`permission_id` AND basep.`slug` = 'inventory.adjust'
JOIN `permissions` newp ON newp.`slug` = 'inventory.count'
WHERE NOT EXISTS (
  SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = rp.`role_id` AND x.`permission_id` = newp.`id`
);

-- ── Record the migration as run ─────────────────────────────────────────────

SET @batch = (SELECT COALESCE(MAX(`batch`), 0) + 1 FROM `migrations`);

INSERT INTO `migrations` (`version`, `class`, `group`, `namespace`, `time`, `batch`)
SELECT '2026-10-27-000119', 'App\\Database\\Migrations\\CreatePhysicalInventory', 'default', 'App', UNIX_TIMESTAMP(), @batch FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `version` = '2026-10-27-000119');
