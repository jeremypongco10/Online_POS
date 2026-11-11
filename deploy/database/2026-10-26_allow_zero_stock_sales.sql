-- ============================================================================
-- Update: "Sell items with no stock" setting (migration 2026-10-26-000118)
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
-- Adds one column, companies.allow_zero_stock_sales, set to 1 (on) for every
-- company — the POS keeps selling at no stock exactly as before until it is
-- turned off in Settings -> Security -> Selling.
-- ============================================================================

-- MySQL has no ADD COLUMN IF NOT EXISTS, so check information_schema first.
SET @has_col = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'companies' AND COLUMN_NAME = 'allow_zero_stock_sales'
);
SET @ddl = IF(@has_col = 0,
  'ALTER TABLE `companies` ADD COLUMN `allow_zero_stock_sales` TINYINT(1) UNSIGNED NOT NULL DEFAULT 1 AFTER `require_manual_discount_approval`',
  'SELECT 1');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- ── Record the migration as run ─────────────────────────────────────────────

SET @batch = (SELECT COALESCE(MAX(`batch`), 0) + 1 FROM `migrations`);

INSERT INTO `migrations` (`version`, `class`, `group`, `namespace`, `time`, `batch`)
SELECT '2026-10-26-000118', 'App\\Database\\Migrations\\AddAllowZeroStockSalesToCompanies', 'default', 'App', UNIX_TIMESTAMP(), @batch FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `version` = '2026-10-26-000118');
