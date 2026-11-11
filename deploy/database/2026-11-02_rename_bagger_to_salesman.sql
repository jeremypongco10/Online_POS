-- ============================================================================
-- Update: the "Bagger" role is renamed "Salesman" (migration 2026-11-02-000120)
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
-- Safe to run more than once. Only the role's name (and its description, if
-- it was never edited) changes: the same people keep the role, and past
-- sales stay credited to them. A company that already has its own role
-- called "Salesman" is left alone.
--
-- Upload the new API at the same time: it looks the role up by its new name,
-- so with the old API the POS salesman list would come up empty, and with
-- the new API but without this script it would too.
-- ============================================================================

UPDATE `roles` SET `name` = 'Salesman'
WHERE `name` = 'Bagger'
  AND `company_id` NOT IN (
    SELECT `company_id` FROM (SELECT `company_id` FROM `roles` WHERE `name` = 'Salesman' AND `company_id` IS NOT NULL) AS taken
  );

UPDATE `roles` SET `description` = 'Credited on the sales they help with; never signs in'
WHERE `name` = 'Salesman' AND `description` = 'Assists with packing and stock visibility only';

SET @batch = (SELECT COALESCE(MAX(`batch`), 0) + 1 FROM `migrations`);

INSERT INTO `migrations` (`version`, `class`, `group`, `namespace`, `time`, `batch`)
SELECT '2026-11-02-000120', 'App\\Database\\Migrations\\RenameBaggerRoleToSalesman', 'default', 'App', UNIX_TIMESTAMP(), @batch FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `migrations` WHERE `version` = '2026-11-02-000120');
