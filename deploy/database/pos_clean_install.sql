
/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;
DROP TABLE IF EXISTS `audit_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `audit_logs` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned DEFAULT NULL,
  `user_name` varchar(150) DEFAULT NULL,
  `action` varchar(30) NOT NULL,
  `entity_type` varchar(60) NOT NULL,
  `entity_id` bigint(20) unsigned DEFAULT NULL,
  `entity_label` varchar(150) DEFAULT NULL,
  `changes` text DEFAULT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `company_id` (`company_id`),
  KEY `entity_type_entity_id` (`entity_type`,`entity_id`),
  KEY `user_id` (`user_id`),
  KEY `created_at` (`created_at`),
  CONSTRAINT `audit_logs_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `audit_logs_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `audit_logs` WRITE;
/*!40000 ALTER TABLE `audit_logs` DISABLE KEYS */;
/*!40000 ALTER TABLE `audit_logs` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `bin_locations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `bin_locations` (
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
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `bin_locations` WRITE;
/*!40000 ALTER TABLE `bin_locations` DISABLE KEYS */;
/*!40000 ALTER TABLE `bin_locations` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `cash_movements`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `cash_movements` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `cash_session_id` bigint(20) unsigned NOT NULL,
  `type` enum('cash_in','cash_out') NOT NULL,
  `amount` decimal(15,2) NOT NULL,
  `reason` varchar(255) DEFAULT NULL,
  `user_id` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `cash_session_id` (`cash_session_id`),
  KEY `cash_movements_user_id_foreign` (`user_id`),
  CONSTRAINT `cash_movements_cash_session_id_foreign` FOREIGN KEY (`cash_session_id`) REFERENCES `cash_sessions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `cash_movements_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `cash_movements` WRITE;
/*!40000 ALTER TABLE `cash_movements` DISABLE KEYS */;
/*!40000 ALTER TABLE `cash_movements` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `cash_sessions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `cash_sessions` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `register_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `opened_at` datetime NOT NULL,
  `closed_at` datetime DEFAULT NULL,
  `opening_balance` decimal(15,2) NOT NULL DEFAULT 0.00,
  `closing_balance` decimal(15,2) DEFAULT NULL,
  `expected_balance` decimal(15,2) DEFAULT NULL,
  `difference` decimal(15,2) DEFAULT NULL,
  `status` enum('open','closed') NOT NULL DEFAULT 'open',
  `notes` varchar(255) DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `register_id` (`register_id`),
  KEY `user_id` (`user_id`),
  KEY `status` (`status`),
  CONSTRAINT `cash_sessions_register_id_foreign` FOREIGN KEY (`register_id`) REFERENCES `registers` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `cash_sessions_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `cash_sessions` WRITE;
/*!40000 ALTER TABLE `cash_sessions` DISABLE KEYS */;
/*!40000 ALTER TABLE `cash_sessions` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `categories`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `categories` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `parent_id` bigint(20) unsigned DEFAULT NULL,
  `name` varchar(100) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_name` (`company_id`,`name`),
  KEY `company_id` (`company_id`),
  KEY `parent_id` (`parent_id`),
  CONSTRAINT `categories_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `categories_parent_id_foreign` FOREIGN KEY (`parent_id`) REFERENCES `categories` (`id`) ON DELETE CASCADE ON UPDATE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `categories` WRITE;
/*!40000 ALTER TABLE `categories` DISABLE KEYS */;
/*!40000 ALTER TABLE `categories` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `category_discount_eligibility`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `category_discount_eligibility` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `category_id` bigint(20) unsigned NOT NULL,
  `discount_type` varchar(30) NOT NULL,
  `eligible` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `category_id_discount_type` (`category_id`,`discount_type`),
  KEY `category_id` (`category_id`),
  CONSTRAINT `category_discount_eligibility_category_id_foreign` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `category_discount_eligibility` WRITE;
/*!40000 ALTER TABLE `category_discount_eligibility` DISABLE KEYS */;
/*!40000 ALTER TABLE `category_discount_eligibility` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `chat_conversation_participants`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `chat_conversation_participants` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `conversation_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `joined_at` datetime DEFAULT NULL,
  `left_at` datetime DEFAULT NULL,
  `last_read_message_id` bigint(20) unsigned DEFAULT NULL,
  `added_by` bigint(20) unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `conversation_id_user_id` (`conversation_id`,`user_id`),
  KEY `user_id_left_at` (`user_id`,`left_at`),
  KEY `conversation_id_left_at` (`conversation_id`,`left_at`),
  KEY `chat_conversation_participants_added_by_foreign` (`added_by`),
  CONSTRAINT `chat_conversation_participants_added_by_foreign` FOREIGN KEY (`added_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `chat_conversation_participants_conversation_id_foreign` FOREIGN KEY (`conversation_id`) REFERENCES `chat_conversations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `chat_conversation_participants_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `chat_conversation_participants` WRITE;
/*!40000 ALTER TABLE `chat_conversation_participants` DISABLE KEYS */;
/*!40000 ALTER TABLE `chat_conversation_participants` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `chat_conversations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `chat_conversations` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `type` enum('direct','group') NOT NULL DEFAULT 'direct',
  `name` varchar(191) DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `last_message_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `company_id_type` (`company_id`,`type`),
  KEY `chat_conversations_created_by_foreign` (`created_by`),
  CONSTRAINT `chat_conversations_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `chat_conversations_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `chat_conversations` WRITE;
/*!40000 ALTER TABLE `chat_conversations` DISABLE KEYS */;
/*!40000 ALTER TABLE `chat_conversations` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `chat_messages`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `chat_messages` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `conversation_id` bigint(20) unsigned NOT NULL,
  `sender_id` bigint(20) unsigned NOT NULL,
  `body` text NOT NULL,
  `deleted_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `company_id` (`company_id`),
  KEY `conversation_id_created_at` (`conversation_id`,`created_at`),
  KEY `chat_messages_sender_id_foreign` (`sender_id`),
  CONSTRAINT `chat_messages_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `chat_messages_conversation_id_foreign` FOREIGN KEY (`conversation_id`) REFERENCES `chat_conversations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `chat_messages_sender_id_foreign` FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `chat_messages` WRITE;
/*!40000 ALTER TABLE `chat_messages` DISABLE KEYS */;
/*!40000 ALTER TABLE `chat_messages` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `companies`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `companies` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `trade_name` varchar(150) NOT NULL,
  `logo_path` varchar(255) DEFAULT NULL,
  `legal_name` varchar(150) DEFAULT NULL,
  `tax_id` varchar(50) DEFAULT NULL,
  `is_vat_registered` tinyint(1) unsigned DEFAULT 0,
  `vat_registration_number` varchar(50) DEFAULT NULL,
  `is_bir_registered` tinyint(1) NOT NULL DEFAULT 1,
  `email` varchar(150) DEFAULT NULL,
  `phone` varchar(30) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `currency` varchar(3) NOT NULL DEFAULT 'USD',
  `tax_system` varchar(10) NOT NULL DEFAULT 'vat',
  `pos_lock_idle_minutes` int(11) unsigned NOT NULL DEFAULT 0,
  `transaction_no_reset_rule` enum('per_session','per_register','per_day') NOT NULL DEFAULT 'per_session',
  `transaction_no_prefix` varchar(20) DEFAULT NULL,
  `transaction_no_length` tinyint(3) unsigned NOT NULL DEFAULT 0,
  `timezone` varchar(64) DEFAULT 'Asia/Manila',
  `z_readings_enabled` tinyint(1) unsigned DEFAULT 1,
  `loyalty_points_per_100` int(10) unsigned NOT NULL DEFAULT 0,
  `loyalty_enabled` tinyint(1) unsigned DEFAULT 1,
  `require_item_void_approval` tinyint(3) unsigned NOT NULL DEFAULT 0,
  `require_cancel_approval` tinyint(3) unsigned NOT NULL DEFAULT 1,
  `require_return_approval` tinyint(1) unsigned DEFAULT 1,
  `require_charge_approval` tinyint(1) unsigned DEFAULT 1,
  `require_manual_discount_approval` tinyint(3) unsigned NOT NULL DEFAULT 1,
  `allow_zero_stock_sales` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `default_regular_discount_percent` decimal(5,2) DEFAULT NULL,
  `default_promo_discount_percent` decimal(5,2) DEFAULT NULL,
  `default_employee_discount_percent` decimal(5,2) DEFAULT NULL,
  `default_member_discount_percent` decimal(5,2) DEFAULT NULL,
  `default_wholesale_discount_percent` decimal(5,2) DEFAULT NULL,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`trade_name`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `companies` WRITE;
/*!40000 ALTER TABLE `companies` DISABLE KEYS */;
INSERT INTO `companies` VALUES (1,'Default Company',NULL,'Default Company',NULL,0,NULL,1,NULL,NULL,NULL,'PHP','vat',0,'per_session',NULL,0,'Asia/Manila',1,0,1,0,1,1,1,1,1,NULL,NULL,NULL,NULL,NULL,1,'2026-10-10 16:02:56','2026-10-10 16:02:56');
/*!40000 ALTER TABLE `companies` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `customer_account_entries`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `customer_account_entries` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `customer_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned DEFAULT NULL,
  `type` enum('charge','payment','adjustment') NOT NULL,
  `amount` decimal(15,2) NOT NULL,
  `balance_after` decimal(15,2) NOT NULL,
  `sale_id` bigint(20) unsigned DEFAULT NULL,
  `method` varchar(30) DEFAULT NULL,
  `reference` varchar(100) DEFAULT NULL,
  `cash_session_id` bigint(20) unsigned DEFAULT NULL,
  `notes` varchar(255) DEFAULT NULL,
  `approved_by` bigint(20) unsigned DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `customer_account_entries_customer_id_foreign` (`customer_id`),
  KEY `company_id_customer_id` (`company_id`,`customer_id`),
  KEY `sale_id` (`sale_id`),
  KEY `cash_session_id` (`cash_session_id`),
  CONSTRAINT `customer_account_entries_customer_id_foreign` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `customer_account_entries` WRITE;
/*!40000 ALTER TABLE `customer_account_entries` DISABLE KEYS */;
/*!40000 ALTER TABLE `customer_account_entries` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `customers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `customers` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `customer_code` varchar(30) DEFAULT NULL,
  `first_name` varchar(75) NOT NULL,
  `last_name` varchar(75) NOT NULL,
  `name` varchar(150) NOT NULL,
  `email` varchar(150) DEFAULT NULL,
  `mobile` varchar(30) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `tax_id` varchar(50) DEFAULT NULL,
  `business_style` varchar(150) DEFAULT NULL,
  `credit_limit` decimal(15,2) NOT NULL DEFAULT 0.00,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `customers_company_code_unique` (`company_id`,`customer_code`),
  KEY `company_id` (`company_id`),
  KEY `phone` (`mobile`),
  KEY `email` (`email`),
  CONSTRAINT `customers_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `customers` WRITE;
/*!40000 ALTER TABLE `customers` DISABLE KEYS */;
/*!40000 ALTER TABLE `customers` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `inventory`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `inventory` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `product_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `quantity` decimal(15,4) NOT NULL DEFAULT 0.0000,
  `reorder_level` decimal(15,4) NOT NULL DEFAULT 0.0000,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `product_id_store_id` (`product_id`,`store_id`),
  KEY `store_id` (`store_id`),
  CONSTRAINT `inventory_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `inventory_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `inventory` WRITE;
/*!40000 ALTER TABLE `inventory` DISABLE KEYS */;
/*!40000 ALTER TABLE `inventory` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `inventory_transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `inventory_transactions` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `inventory_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `type` enum('purchase','sale','return','adjustment','transfer_in','transfer_out') NOT NULL,
  `quantity` decimal(15,4) NOT NULL,
  `balance_after` decimal(15,4) NOT NULL,
  `reference_type` varchar(60) DEFAULT NULL,
  `reference_id` bigint(20) unsigned DEFAULT NULL,
  `user_id` bigint(20) unsigned DEFAULT NULL,
  `notes` varchar(255) DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `inventory_id` (`inventory_id`),
  KEY `product_id` (`product_id`),
  KEY `store_id` (`store_id`),
  KEY `reference_type_reference_id` (`reference_type`,`reference_id`),
  KEY `idx_invtx_store_type_created` (`store_id`,`type`,`created_at`),
  KEY `inventory_transactions_user_id_foreign` (`user_id`),
  CONSTRAINT `inventory_transactions_inventory_id_foreign` FOREIGN KEY (`inventory_id`) REFERENCES `inventory` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `inventory_transactions_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE,
  CONSTRAINT `inventory_transactions_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE,
  CONSTRAINT `inventory_transactions_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `inventory_transactions` WRITE;
/*!40000 ALTER TABLE `inventory_transactions` DISABLE KEYS */;
/*!40000 ALTER TABLE `inventory_transactions` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `invoice_sequences`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `invoice_sequences` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `type` enum('sale','purchase_order','return') NOT NULL,
  `prefix` varchar(20) DEFAULT NULL,
  `last_number` bigint(20) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_store_id_type` (`company_id`,`store_id`,`type`),
  KEY `company_id` (`company_id`),
  KEY `store_id` (`store_id`),
  CONSTRAINT `invoice_sequences_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `invoice_sequences_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `invoice_sequences` WRITE;
/*!40000 ALTER TABLE `invoice_sequences` DISABLE KEYS */;
/*!40000 ALTER TABLE `invoice_sequences` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `invoice_series`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `invoice_series` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `invoice_type` varchar(60) NOT NULL,
  `series_code` varchar(30) NOT NULL,
  `prefix` varchar(20) DEFAULT NULL,
  `suffix` varchar(20) DEFAULT NULL,
  `starting_number` bigint(20) unsigned NOT NULL,
  `current_number` bigint(20) unsigned NOT NULL,
  `maximum_number` bigint(20) unsigned NOT NULL,
  `number_length` tinyint(3) unsigned NOT NULL,
  `warning_threshold` int(10) unsigned NOT NULL DEFAULT 10000,
  `critical_threshold` int(10) unsigned NOT NULL DEFAULT 1000,
  `effective_from` date NOT NULL,
  `effective_to` date DEFAULT NULL,
  `status` enum('active','inactive','exhausted') NOT NULL DEFAULT 'inactive',
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `updated_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_store_id_invoice_type_series_code` (`company_id`,`store_id`,`invoice_type`,`series_code`),
  KEY `company_id` (`company_id`),
  KEY `store_id` (`store_id`),
  KEY `status` (`status`),
  KEY `invoice_series_created_by_foreign` (`created_by`),
  KEY `invoice_series_updated_by_foreign` (`updated_by`),
  CONSTRAINT `invoice_series_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `invoice_series_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `invoice_series_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE,
  CONSTRAINT `invoice_series_updated_by_foreign` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `invoice_series` WRITE;
/*!40000 ALTER TABLE `invoice_series` DISABLE KEYS */;
/*!40000 ALTER TABLE `invoice_series` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `loyalty_cards`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `loyalty_cards` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `customer_id` bigint(20) unsigned NOT NULL,
  `card_number` varchar(40) NOT NULL,
  `status` enum('active','inactive','blocked','lost') NOT NULL DEFAULT 'inactive',
  `points` bigint(20) NOT NULL DEFAULT 0,
  `balance` decimal(15,2) NOT NULL DEFAULT 0.00,
  `issued_at` datetime DEFAULT NULL,
  `activated_at` datetime DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `card_number` (`card_number`),
  KEY `customer_id` (`customer_id`),
  CONSTRAINT `loyalty_cards_customer_id_foreign` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `loyalty_cards` WRITE;
/*!40000 ALTER TABLE `loyalty_cards` DISABLE KEYS */;
/*!40000 ALTER TABLE `loyalty_cards` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `loyalty_point_transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `loyalty_point_transactions` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `customer_id` bigint(20) unsigned NOT NULL,
  `loyalty_card_id` bigint(20) unsigned NOT NULL,
  `points_delta` bigint(20) NOT NULL,
  `balance_after` bigint(20) NOT NULL,
  `note` varchar(255) DEFAULT NULL,
  `created_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `customer_id` (`customer_id`),
  KEY `loyalty_card_id` (`loyalty_card_id`),
  KEY `loyalty_point_transactions_created_by_foreign` (`created_by`),
  CONSTRAINT `loyalty_point_transactions_created_by_foreign` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `loyalty_point_transactions_customer_id_foreign` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `loyalty_point_transactions_loyalty_card_id_foreign` FOREIGN KEY (`loyalty_card_id`) REFERENCES `loyalty_cards` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `loyalty_point_transactions` WRITE;
/*!40000 ALTER TABLE `loyalty_point_transactions` DISABLE KEYS */;
/*!40000 ALTER TABLE `loyalty_point_transactions` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `migrations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `migrations` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `version` varchar(255) NOT NULL,
  `class` varchar(255) NOT NULL,
  `group` varchar(255) NOT NULL,
  `namespace` varchar(255) NOT NULL,
  `time` int(11) NOT NULL,
  `batch` int(11) unsigned NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=121 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `migrations` WRITE;
/*!40000 ALTER TABLE `migrations` DISABLE KEYS */;
INSERT INTO `migrations` VALUES (1,'2026-08-15-000001','App\\Database\\Migrations\\CreateCompanies','default','App',1791648167,1),(2,'2026-08-15-000002','App\\Database\\Migrations\\CreateStores','default','App',1791648167,1),(3,'2026-08-15-000003','App\\Database\\Migrations\\CreateRoles','default','App',1791648167,1),(4,'2026-08-15-000004','App\\Database\\Migrations\\CreatePermissions','default','App',1791648167,1),(5,'2026-08-15-000005','App\\Database\\Migrations\\CreateRolePermissions','default','App',1791648167,1),(6,'2026-08-15-000006','App\\Database\\Migrations\\CreateUsers','default','App',1791648167,1),(7,'2026-08-15-000007','App\\Database\\Migrations\\CreateUserStores','default','App',1791648167,1),(8,'2026-08-15-000008','App\\Database\\Migrations\\CreateRegisters','default','App',1791648167,1),(9,'2026-08-15-000009','App\\Database\\Migrations\\CreateCashSessions','default','App',1791648168,1),(10,'2026-08-15-000010','App\\Database\\Migrations\\CreateUnits','default','App',1791648168,1),(11,'2026-08-15-000011','App\\Database\\Migrations\\CreateCategories','default','App',1791648168,1),(12,'2026-08-15-000012','App\\Database\\Migrations\\CreateTaxRates','default','App',1791648168,1),(13,'2026-08-15-000013','App\\Database\\Migrations\\CreateProducts','default','App',1791648168,1),(14,'2026-08-15-000014','App\\Database\\Migrations\\CreateProductPrices','default','App',1791648168,1),(15,'2026-08-15-000015','App\\Database\\Migrations\\CreateInventory','default','App',1791648168,1),(16,'2026-08-15-000016','App\\Database\\Migrations\\CreateInventoryTransactions','default','App',1791648168,1),(17,'2026-08-15-000017','App\\Database\\Migrations\\CreateCustomers','default','App',1791648168,1),(18,'2026-08-15-000018','App\\Database\\Migrations\\CreateLoyaltyCards','default','App',1791648169,1),(19,'2026-08-15-000019','App\\Database\\Migrations\\CreateSuppliers','default','App',1791648169,1),(20,'2026-08-15-000020','App\\Database\\Migrations\\CreatePurchaseOrders','default','App',1791648169,1),(21,'2026-08-15-000021','App\\Database\\Migrations\\CreatePurchaseOrderItems','default','App',1791648169,1),(22,'2026-08-15-000022','App\\Database\\Migrations\\CreateSales','default','App',1791648169,1),(23,'2026-08-15-000023','App\\Database\\Migrations\\CreateSaleItems','default','App',1791648169,1),(24,'2026-08-15-000024','App\\Database\\Migrations\\CreatePayments','default','App',1791648169,1),(25,'2026-08-15-000025','App\\Database\\Migrations\\CreateReturns','default','App',1791648169,1),(26,'2026-08-15-000026','App\\Database\\Migrations\\CreateReturnItems','default','App',1791648169,1),(27,'2026-08-15-000027','App\\Database\\Migrations\\CreateInvoiceSequences','default','App',1791648169,1),(28,'2026-08-15-000028','App\\Database\\Migrations\\AddLoginSecurityToUsers','default','App',1791648169,1),(29,'2026-08-15-000029','App\\Database\\Migrations\\CreateRevokedTokens','default','App',1791648169,1),(30,'2026-08-15-000030','App\\Database\\Migrations\\UpdateCompanyFields','default','App',1791648169,1),(31,'2026-08-15-000031','App\\Database\\Migrations\\EnforceCompanyTradeNameNotNull','default','App',1791648169,1),(32,'2026-08-16-000032','App\\Database\\Migrations\\AddPasswordChangedAtToUsers','default','App',1791648169,1),(33,'2026-08-16-000033','App\\Database\\Migrations\\AddPrecisionToUnits','default','App',1791648169,1),(34,'2026-08-16-000034','App\\Database\\Migrations\\AddSellingPriceAndMinStockToProducts','default','App',1791648169,1),(35,'2026-08-16-000035','App\\Database\\Migrations\\AddTaxRateIdToLineItems','default','App',1791648169,1),(36,'2026-08-16-000036','App\\Database\\Migrations\\SplitTransferTransactionType','default','App',1791648169,1),(37,'2026-08-16-000037','App\\Database\\Migrations\\UpdateCustomerFields','default','App',1791648169,1),(38,'2026-08-16-000038','App\\Database\\Migrations\\UpdateLoyaltyCardFields','default','App',1791648169,1),(39,'2026-08-16-000039','App\\Database\\Migrations\\EnforceCustomerNameFieldsNotNull','default','App',1791648169,1),(40,'2026-08-16-000040','App\\Database\\Migrations\\AddApprovalToPurchaseOrders','default','App',1791648169,1),(41,'2026-08-16-000041','App\\Database\\Migrations\\AddBaggerIdToSales','default','App',1791648170,1),(42,'2026-08-16-000042','App\\Database\\Migrations\\UpdatePaymentMethods','default','App',1791648170,1),(43,'2026-08-16-000043','App\\Database\\Migrations\\CreateCashMovements','default','App',1791648170,1),(44,'2026-08-16-000044','App\\Database\\Migrations\\AddInvoiceSnapshotFields','default','App',1791648170,1),(45,'2026-08-16-000045','App\\Database\\Migrations\\AddApprovalToReturns','default','App',1791648170,1),(46,'2026-08-16-000046','App\\Database\\Migrations\\AddPerformanceIndexes','default','App',1791648171,1),(47,'2026-08-16-000047','App\\Database\\Migrations\\MakeSalesReportIndexCovering','default','App',1791648171,1),(48,'2026-08-16-000048','App\\Database\\Migrations\\MakeSaleItemsJoinIndexCovering','default','App',1791648171,1),(49,'2026-08-18-000049','App\\Database\\Migrations\\DropUnusedProductPrices','default','App',1791648171,1),(50,'2026-08-18-000050','App\\Database\\Migrations\\CreateStoreProductPrices','default','App',1791648171,1),(51,'2026-08-18-000051','App\\Database\\Migrations\\DropProductPriceColumns','default','App',1791648171,1),(52,'2026-08-23-000052','App\\Database\\Migrations\\CreateLoyaltyPointTransactions','default','App',1791648171,1),(53,'2026-08-25-000053','App\\Database\\Migrations\\AddImagePathToProducts','default','App',1791648171,1),(54,'2026-08-27-000054','App\\Database\\Migrations\\AddLoyaltyPointsRateToCompanies','default','App',1791648171,1),(55,'2026-08-28-000055','App\\Database\\Migrations\\CreateAuditLogs','default','App',1791648171,1),(56,'2026-08-30-000056','App\\Database\\Migrations\\CreatePaymentMethods','default','App',1791648171,1),(57,'2026-08-30-000057','App\\Database\\Migrations\\SeedPaymentMethodsAndWidenPaymentsMethod','default','App',1791648171,1),(58,'2026-08-30-000058','App\\Database\\Migrations\\GrantPaymentMethodPermissionsToExistingRoles','default','App',1791648171,1),(59,'2026-08-31-000059','App\\Database\\Migrations\\MakeSaleItemsProductIdNullable','default','App',1791648171,1),(60,'2026-08-31-000060','App\\Database\\Migrations\\GrantCategoriesViewToExistingCashierRole','default','App',1791648171,1),(61,'2026-09-01-000061','App\\Database\\Migrations\\AddRequireVoidApprovalToCompanies','default','App',1791648171,1),(62,'2026-09-01-000062','App\\Database\\Migrations\\SplitVoidApprovalSettings','default','App',1791648171,1),(63,'2026-09-02-000063','App\\Database\\Migrations\\AddSessionValidFromToUsers','default','App',1791648171,1),(64,'2026-09-02-000064','App\\Database\\Migrations\\AddReceiptHeaderNoteToStores','default','App',1791648171,1),(65,'2026-09-02-000065','App\\Database\\Migrations\\AddBirPosFieldsToStores','default','App',1791648171,1),(66,'2026-09-02-000066','App\\Database\\Migrations\\AddShowBirDetailsToStores','default','App',1791648171,1),(67,'2026-09-02-000067','App\\Database\\Migrations\\AddShowBirDetailsToSales','default','App',1791648171,1),(68,'2026-09-02-000068','App\\Database\\Migrations\\RenameReceiptHeaderNoteToFooter','default','App',1791648171,1),(69,'2026-09-07-000069','App\\Database\\Migrations\\AddDiscountTypeToSaleItems','default','App',1791648171,1),(70,'2026-09-07-000070','App\\Database\\Migrations\\AddDiscountHolderToSales','default','App',1791648171,1),(71,'2026-09-07-000071','App\\Database\\Migrations\\AddRequireManualDiscountApprovalToCompanies','default','App',1791648171,1),(72,'2026-09-07-000072','App\\Database\\Migrations\\AddSalesDiscountPermission','default','App',1791648171,1),(73,'2026-09-07-000073','App\\Database\\Migrations\\AddDiscountDefaultsToCompanies','default','App',1791648172,1),(74,'2026-09-08-000074','App\\Database\\Migrations\\CreateDiscountEligibilityTables','default','App',1791648172,1),(75,'2026-09-09-000075','App\\Database\\Migrations\\AddTaxSystemToCompanies','default','App',1791648172,1),(76,'2026-09-09-000076','App\\Database\\Migrations\\AddTaxSystemToTaxRates','default','App',1791648172,1),(77,'2026-09-11-000077','App\\Database\\Migrations\\AddOpeningFloatToRegisters','default','App',1791648172,1),(78,'2026-09-12-000078','App\\Database\\Migrations\\AddPosLockIdleMinutesToCompanies','default','App',1791648172,1),(79,'2026-09-13-000079','App\\Database\\Migrations\\CreateInvoiceSeries','default','App',1791648172,1),(80,'2026-09-13-000080','App\\Database\\Migrations\\BackfillInvoiceSeriesFromSequences','default','App',1791648172,1),(81,'2026-09-13-000081','App\\Database\\Migrations\\GrantInvoiceSeriesPermissionsToExistingRoles','default','App',1791648172,1),(82,'2026-09-13-000082','App\\Database\\Migrations\\AddTransactionNoToSalesAndCashSessions','default','App',1791648172,1),(83,'2026-09-13-000083','App\\Database\\Migrations\\AddTransactionNumberSettingsToCompanies','default','App',1791648172,1),(84,'2026-09-13-000084','App\\Database\\Migrations\\CreateTransactionCounters','default','App',1791648172,1),(85,'2026-09-13-000085','App\\Database\\Migrations\\ReworkTransactionNoOnSales','default','App',1791648172,1),(86,'2026-09-14-000086','App\\Database\\Migrations\\AddBirAccreditationFields','default','App',1791648172,1),(87,'2026-09-14-000087','App\\Database\\Migrations\\CreateZReadings','default','App',1791648172,1),(88,'2026-09-14-000088','App\\Database\\Migrations\\GrantReadingPermissionsToExistingRoles','default','App',1791648172,1),(89,'2026-09-14-000089','App\\Database\\Migrations\\AddBirRegisteredToCompanies','default','App',1791648172,1),(90,'2026-09-21-000090','App\\Database\\Migrations\\AddIsSystemToTaxRates','default','App',1791648172,1),(91,'2026-09-21-000091','App\\Database\\Migrations\\SeedProtectedDefaultTaxRates','default','App',1791648172,1),(92,'2026-09-21-000092','App\\Database\\Migrations\\SeedRemainingVatClassificationRates','default','App',1791648172,1),(93,'2026-09-22-000093','App\\Database\\Migrations\\CreateStoreProductFavorites','default','App',1791648172,1),(94,'2026-09-23-000094','App\\Database\\Migrations\\AddLogoPathToCompanies','default','App',1791648172,1),(95,'2026-09-24-000095','App\\Database\\Migrations\\CreateChatMessages','default','App',1791648172,1),(96,'2026-09-24-000096','App\\Database\\Migrations\\GrantChatPermissionToExistingRoles','default','App',1791648172,1),(97,'2026-09-24-000097','App\\Database\\Migrations\\AddDeletedAtToChatMessages','default','App',1791648172,1),(98,'2026-09-24-000098','App\\Database\\Migrations\\CreateChatConversations','default','App',1791648172,1),(99,'2026-09-24-000099','App\\Database\\Migrations\\RestructureChatMessagesForConversations','default','App',1791648173,1),(100,'2026-09-25-000100','App\\Database\\Migrations\\AddOpeningFloatToStores','default','App',1791648173,1),(101,'2026-09-25-000101','App\\Database\\Migrations\\ChangeRegistersOpeningFloatDefaultToInherit','default','App',1791648173,1),(102,'2026-09-25-000102','App\\Database\\Migrations\\DropOpeningFloatFromRegisters','default','App',1791648173,1),(103,'2026-09-25-000103','App\\Database\\Migrations\\FixUsersForeignKeyDeleteRules','default','App',1791648175,1),(104,'2026-09-25-000104','App\\Database\\Migrations\\AddUsersDeletePermission','default','App',1791648175,1),(105,'2026-09-26-000105','App\\Database\\Migrations\\MakeUsersEmailNullable','default','App',1791648175,1),(106,'2026-09-26-000106','App\\Database\\Migrations\\MakeUsersPasswordHashNullable','default','App',1791648176,1),(107,'2026-09-28-000107','App\\Database\\Migrations\\AddLoyaltyEnabledToCompanies','default','App',1791648176,1),(108,'2026-10-02-000108','App\\Database\\Migrations\\AddRefundDrawerFieldsToReturns','default','App',1791648176,1),(109,'2026-10-02-000109','App\\Database\\Migrations\\AddRegisterIdToReturns','default','App',1791648176,1),(110,'2026-10-02-000110','App\\Database\\Migrations\\AddReturnApprovalAndExchanges','default','App',1791648176,1),(111,'2026-10-03-000111','App\\Database\\Migrations\\AddCustomerAccounts','default','App',1791648176,1),(112,'2026-10-04-000112','App\\Database\\Migrations\\AddUnitCostToSaleItems','default','App',1791648176,1),(113,'2026-10-05-000113','App\\Database\\Migrations\\SetCompanyTimezones','default','App',1791648176,1),(114,'2026-10-05-000114','App\\Database\\Migrations\\AddZReadingsEnabledToCompanies','default','App',1791648176,1),(115,'2026-10-07-000115','App\\Database\\Migrations\\AddExtraPaymentReferences','default','App',1791648176,1),(116,'2026-10-22-000116','App\\Database\\Migrations\\CreateQuotations','default','App',1793667592,2),(117,'2026-10-22-000117','App\\Database\\Migrations\\CreateStocktakes','default','App',1793667592,2),(118,'2026-10-26-000118','App\\Database\\Migrations\\AddAllowZeroStockSalesToCompanies','default','App',1793667592,3),(119,'2026-10-27-000119','App\\Database\\Migrations\\CreatePhysicalInventory','default','App',1793667592,4),(120,'2026-11-02-000120','App\\Database\\Migrations\\RenameBaggerRoleToSalesman','default','App',1793667592,5),(121,'2026-12-07-000121','App\\Database\\Migrations\\CreateStockTransfers','default','App',1796694000,6);
/*!40000 ALTER TABLE `migrations` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `payment_methods`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `payment_methods` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `name` varchar(100) NOT NULL,
  `code` varchar(60) NOT NULL,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_code` (`company_id`,`code`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `payment_methods_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=7 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `payment_methods` WRITE;
/*!40000 ALTER TABLE `payment_methods` DISABLE KEYS */;
INSERT INTO `payment_methods` VALUES (1,1,'Cash','cash',1,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(2,1,'Card','card',1,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(3,1,'GCash','gcash',1,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(4,1,'Maya','maya',1,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(5,1,'Bank Transfer','bank_transfer',1,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(6,1,'Other','other',1,'2026-10-10 16:02:58','2026-10-10 16:02:58');
/*!40000 ALTER TABLE `payment_methods` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `payments`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `payments` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `sale_id` bigint(20) unsigned NOT NULL,
  `method` varchar(60) NOT NULL,
  `amount` decimal(15,2) NOT NULL,
  `reference` varchar(100) DEFAULT NULL,
  `reference_2` varchar(100) DEFAULT NULL,
  `reference_3` varchar(100) DEFAULT NULL,
  `reference_4` varchar(100) DEFAULT NULL,
  `paid_at` datetime NOT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `sale_id` (`sale_id`),
  KEY `method` (`method`),
  CONSTRAINT `payments_sale_id_foreign` FOREIGN KEY (`sale_id`) REFERENCES `sales` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `payments` WRITE;
/*!40000 ALTER TABLE `payments` DISABLE KEYS */;
/*!40000 ALTER TABLE `payments` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `permissions` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `slug` varchar(100) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `slug` (`slug`)
) ENGINE=InnoDB AUTO_INCREMENT=62 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `permissions` WRITE;
/*!40000 ALTER TABLE `permissions` DISABLE KEYS */;
INSERT INTO `permissions` VALUES (1,'Approve Discounts','sales.discount','Can approve a manual/discretionary discount that falls outside the standard discount types','2026-10-10 16:02:51','2026-10-10 16:02:51'),(2,'View Invoice Series','invoice-series.view','Can view sales invoice numbering series and their configuration','2026-10-10 16:02:52','2026-10-10 16:02:52'),(3,'Manage Invoice Series','invoice-series.manage','Can create, edit, activate, and deactivate sales invoice numbering series','2026-10-10 16:02:52','2026-10-10 16:02:52'),(4,'View X/Z Readings','readings.view','Can take an X-reading and view issued Z-readings','2026-10-10 16:02:52','2026-10-10 16:02:52'),(5,'Generate Z-Readings','readings.manage','Can close the period and issue a Z-reading','2026-10-10 16:02:52','2026-10-10 16:02:52'),(6,'Access Chat','chat.access','Can send and receive Back Office direct messages','2026-10-10 16:02:52','2026-10-10 16:02:52'),(7,'Delete Users','users.delete','Can permanently delete a user account (not deactivate) — bypasses the normal deactivate-only workflow','2026-10-10 16:02:55','2026-10-10 16:02:55'),(8,'Approve Charge Sales','credit.approve','Can approve a sale charged to a customer account at the register','2026-10-10 16:02:56','2026-10-10 16:02:56'),(9,'Collect Account Payments','credit.collect','Can receive a payment toward a customer account balance','2026-10-10 16:02:56','2026-10-10 16:02:56'),(10,'View Products','products.view','Can view product records','2026-10-10 16:02:56','2026-10-10 16:02:56'),(11,'Create Products','products.create','Can create new products','2026-10-10 16:02:56','2026-10-10 16:02:56'),(12,'Update Products','products.update','Can edit existing products','2026-10-10 16:02:56','2026-10-10 16:02:56'),(13,'Delete Products','products.delete','Can delete products','2026-10-10 16:02:56','2026-10-10 16:02:56'),(14,'View Inventory','inventory.view','Can view stock levels','2026-10-10 16:02:56','2026-10-10 16:02:56'),(15,'Adjust Inventory','inventory.adjust','Can make manual stock adjustments','2026-10-10 16:02:56','2026-10-10 16:02:56'),(16,'Transfer Inventory','inventory.transfer','Can transfer stock between stores','2026-10-10 16:02:56','2026-10-10 16:02:56'),(17,'Create Sales','sales.create','Can ring up new sales','2026-10-10 16:02:56','2026-10-10 16:02:56'),(18,'View Sales','sales.view','Can view sales history','2026-10-10 16:02:56','2026-10-10 16:02:56'),(19,'Void Sales','sales.void','Can void a sale','2026-10-10 16:02:56','2026-10-10 16:02:56'),(20,'Refund Sales','sales.refund','Can process a refund','2026-10-10 16:02:56','2026-10-10 16:02:56'),(21,'View Customers','customers.view','Can view customer records','2026-10-10 16:02:56','2026-10-10 16:02:56'),(22,'Create Customers','customers.create','Can create new customers','2026-10-10 16:02:56','2026-10-10 16:02:56'),(23,'Update Customers','customers.update','Can edit existing customers','2026-10-10 16:02:56','2026-10-10 16:02:56'),(24,'View Loyalty','loyalty.view','Can view loyalty card balances and points','2026-10-10 16:02:56','2026-10-10 16:02:56'),(25,'Manage Loyalty','loyalty.manage','Can issue cards and adjust points/balance','2026-10-10 16:02:56','2026-10-10 16:02:56'),(26,'View Dashboard','dashboard.view','Can view the dashboard\'s daily snapshot','2026-10-10 16:02:56','2026-10-10 16:02:56'),(27,'View Reports','reports.view','Can view sales and inventory reports','2026-10-10 16:02:56','2026-10-10 16:02:56'),(28,'View Users','users.view','Can view user accounts','2026-10-10 16:02:56','2026-10-10 16:02:56'),(29,'Create Users','users.create','Can create new user accounts','2026-10-10 16:02:56','2026-10-10 16:02:56'),(30,'Update Users','users.update','Can edit existing user accounts','2026-10-10 16:02:56','2026-10-10 16:02:56'),(31,'View Stores','stores.view','Can view store records','2026-10-10 16:02:56','2026-10-10 16:02:56'),(32,'Manage Stores','stores.manage','Can create and edit stores','2026-10-10 16:02:56','2026-10-10 16:02:56'),(33,'View Companies','companies.view','Can view company records','2026-10-10 16:02:56','2026-10-10 16:02:56'),(34,'Manage Companies','companies.manage','Can create and edit companies','2026-10-10 16:02:56','2026-10-10 16:02:56'),(35,'View Roles','roles.view','Can view roles and their permissions','2026-10-10 16:02:56','2026-10-10 16:02:56'),(36,'Manage Roles','roles.manage','Can create/edit roles and assign permissions','2026-10-10 16:02:56','2026-10-10 16:02:56'),(37,'View Categories','categories.view','Can view product categories','2026-10-10 16:02:56','2026-10-10 16:02:56'),(38,'Manage Categories','categories.manage','Can create and edit categories','2026-10-10 16:02:56','2026-10-10 16:02:56'),(39,'View Units','units.view','Can view units of measure','2026-10-10 16:02:56','2026-10-10 16:02:56'),(40,'Manage Units','units.manage','Can create and edit units of measure','2026-10-10 16:02:56','2026-10-10 16:02:56'),(41,'View Taxes','taxes.view','Can view tax rate configuration','2026-10-10 16:02:56','2026-10-10 16:02:56'),(42,'Manage Taxes','taxes.manage','Can create and edit tax rates','2026-10-10 16:02:56','2026-10-10 16:02:56'),(43,'View Suppliers','suppliers.view','Can view supplier records','2026-10-10 16:02:56','2026-10-10 16:02:56'),(44,'Manage Suppliers','suppliers.manage','Can create and edit suppliers','2026-10-10 16:02:56','2026-10-10 16:02:56'),(45,'View Purchases','purchases.view','Can view purchase orders','2026-10-10 16:02:56','2026-10-10 16:02:56'),(46,'Create Purchases','purchases.create','Can create purchase orders','2026-10-10 16:02:56','2026-10-10 16:02:56'),(47,'Manage Purchases','purchases.manage','Can edit and receive purchase orders','2026-10-10 16:02:56','2026-10-10 16:02:56'),(48,'View POS Terminals','registers.view','Can view POS terminals','2026-10-10 16:02:56','2026-10-10 16:02:56'),(49,'Manage POS Terminals','registers.manage','Can create and edit POS terminals','2026-10-10 16:02:56','2026-10-10 16:02:56'),(50,'View Cash Sessions','cash-sessions.view','Can view cash drawer sessions','2026-10-10 16:02:56','2026-10-10 16:02:56'),(51,'Manage Cash Sessions','cash-sessions.manage','Can open and close cash drawer sessions','2026-10-10 16:02:56','2026-10-10 16:02:56'),(52,'View Payments','payments.view','Can view sale payments','2026-10-10 16:02:56','2026-10-10 16:02:56'),(53,'View Payment Methods','payment-methods.view','Can view the payment methods offered at checkout','2026-10-10 16:02:56','2026-10-10 16:02:56'),(54,'Manage Payment Methods','payment-methods.manage','Can add, rename, and activate/deactivate payment methods','2026-10-10 16:02:56','2026-10-10 16:02:56'),(55,'View Returns','returns.view','Can view sales returns','2026-10-10 16:02:56','2026-10-10 16:02:56'),(56,'Create Returns','returns.create','Can request a sales return','2026-10-10 16:02:56','2026-10-10 16:02:56'),(57,'Approve Returns','returns.approve','Can approve a pending return, issuing the refund and restocking inventory','2026-10-10 16:02:56','2026-10-10 16:02:56'),(58,'View Audit Trail','audit.view','Can view the audit trail of who did what, and when','2026-10-10 16:02:56','2026-10-10 16:02:56'),(59,'View Quotations','quotations.view','Can view customer quotations','2026-11-02 19:59:52','2026-11-02 19:59:52'),(60,'Manage Quotations','quotations.manage','Can create, edit, send and cancel customer quotations','2026-11-02 19:59:52','2026-11-02 19:59:52'),(61,'Count Stock','inventory.count','Can open, scan and close bins in a physical inventory count','2026-11-02 19:59:52','2026-11-02 19:59:52');
/*!40000 ALTER TABLE `permissions` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `physical_inventories`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `physical_inventories` (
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
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `physical_inventories` WRITE;
/*!40000 ALTER TABLE `physical_inventories` DISABLE KEYS */;
/*!40000 ALTER TABLE `physical_inventories` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `physical_inventory_bins`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `physical_inventory_bins` (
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
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `physical_inventory_bins` WRITE;
/*!40000 ALTER TABLE `physical_inventory_bins` DISABLE KEYS */;
/*!40000 ALTER TABLE `physical_inventory_bins` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `physical_inventory_lines`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `physical_inventory_lines` (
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
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `physical_inventory_lines` WRITE;
/*!40000 ALTER TABLE `physical_inventory_lines` DISABLE KEYS */;
/*!40000 ALTER TABLE `physical_inventory_lines` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `physical_inventory_stock`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `physical_inventory_stock` (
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
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `physical_inventory_stock` WRITE;
/*!40000 ALTER TABLE `physical_inventory_stock` DISABLE KEYS */;
/*!40000 ALTER TABLE `physical_inventory_stock` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `product_discount_eligibility`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `product_discount_eligibility` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `product_id` bigint(20) unsigned NOT NULL,
  `discount_type` varchar(30) NOT NULL,
  `eligible` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `product_id_discount_type` (`product_id`,`discount_type`),
  KEY `product_id` (`product_id`),
  CONSTRAINT `product_discount_eligibility_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `product_discount_eligibility` WRITE;
/*!40000 ALTER TABLE `product_discount_eligibility` DISABLE KEYS */;
/*!40000 ALTER TABLE `product_discount_eligibility` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `products`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `products` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `category_id` bigint(20) unsigned DEFAULT NULL,
  `unit_id` bigint(20) unsigned DEFAULT NULL,
  `tax_rate_id` bigint(20) unsigned DEFAULT NULL,
  `sku` varchar(60) NOT NULL,
  `barcode` varchar(60) DEFAULT NULL,
  `name` varchar(150) NOT NULL,
  `description` text DEFAULT NULL,
  `image_path` varchar(255) DEFAULT NULL,
  `minimum_stock` decimal(15,4) DEFAULT 0.0000,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `track_inventory` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_sku` (`company_id`,`sku`),
  UNIQUE KEY `company_id_barcode` (`company_id`,`barcode`),
  KEY `company_id` (`company_id`),
  KEY `category_id` (`category_id`),
  KEY `unit_id` (`unit_id`),
  KEY `tax_rate_id` (`tax_rate_id`),
  KEY `name` (`name`),
  KEY `idx_products_company_active` (`company_id`,`is_active`),
  CONSTRAINT `products_category_id_foreign` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`) ON DELETE CASCADE ON UPDATE SET NULL,
  CONSTRAINT `products_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `products_tax_rate_id_foreign` FOREIGN KEY (`tax_rate_id`) REFERENCES `tax_rates` (`id`) ON DELETE CASCADE ON UPDATE SET NULL,
  CONSTRAINT `products_unit_id_foreign` FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`) ON DELETE CASCADE ON UPDATE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `products` WRITE;
/*!40000 ALTER TABLE `products` DISABLE KEYS */;
/*!40000 ALTER TABLE `products` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `purchase_order_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `purchase_order_items` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `purchase_order_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `tax_rate_id` bigint(20) unsigned DEFAULT NULL,
  `quantity` decimal(15,4) NOT NULL,
  `unit_cost` decimal(15,2) NOT NULL,
  `tax_rate` decimal(7,4) NOT NULL DEFAULT 0.0000,
  `line_total` decimal(15,2) NOT NULL,
  `received_quantity` decimal(15,4) NOT NULL DEFAULT 0.0000,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `purchase_order_id` (`purchase_order_id`),
  KEY `product_id` (`product_id`),
  KEY `poi_tax_rate_id_fk` (`tax_rate_id`),
  CONSTRAINT `poi_tax_rate_id_fk` FOREIGN KEY (`tax_rate_id`) REFERENCES `tax_rates` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `purchase_order_items_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE,
  CONSTRAINT `purchase_order_items_purchase_order_id_foreign` FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `purchase_order_items` WRITE;
/*!40000 ALTER TABLE `purchase_order_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `purchase_order_items` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `purchase_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `purchase_orders` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `supplier_id` bigint(20) unsigned NOT NULL,
  `user_id` bigint(20) unsigned DEFAULT NULL,
  `approved_by` bigint(20) unsigned DEFAULT NULL,
  `po_number` varchar(40) NOT NULL,
  `status` enum('draft','approved','received','cancelled') NOT NULL DEFAULT 'draft',
  `order_date` date DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL,
  `expected_date` date DEFAULT NULL,
  `received_date` date DEFAULT NULL,
  `subtotal` decimal(15,2) NOT NULL DEFAULT 0.00,
  `tax_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `notes` varchar(255) DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_po_number` (`company_id`,`po_number`),
  KEY `company_id` (`company_id`),
  KEY `store_id` (`store_id`),
  KEY `supplier_id` (`supplier_id`),
  KEY `status` (`status`),
  KEY `po_approved_by_fk` (`approved_by`),
  KEY `purchase_orders_user_id_foreign` (`user_id`),
  CONSTRAINT `po_approved_by_fk` FOREIGN KEY (`approved_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `purchase_orders_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `purchase_orders_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE,
  CONSTRAINT `purchase_orders_supplier_id_foreign` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `purchase_orders_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `purchase_orders` WRITE;
/*!40000 ALTER TABLE `purchase_orders` DISABLE KEYS */;
/*!40000 ALTER TABLE `purchase_orders` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `quotation_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `quotation_items` (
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
  CONSTRAINT `quotation_items_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `quotation_items_quotation_id_foreign` FOREIGN KEY (`quotation_id`) REFERENCES `quotations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `quotation_items` WRITE;
/*!40000 ALTER TABLE `quotation_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `quotation_items` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `quotations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `quotations` (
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
  CONSTRAINT `quotations_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `quotations_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `quotations` WRITE;
/*!40000 ALTER TABLE `quotations` DISABLE KEYS */;
/*!40000 ALTER TABLE `quotations` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `registers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `registers` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `store_id` bigint(20) unsigned NOT NULL,
  `name` varchar(100) NOT NULL,
  `code` varchar(30) NOT NULL,
  `grand_total` decimal(18,2) NOT NULL DEFAULT 0.00,
  `z_counter` int(10) unsigned NOT NULL DEFAULT 0,
  `reset_counter` int(10) unsigned NOT NULL DEFAULT 0,
  `is_training_mode` tinyint(1) NOT NULL DEFAULT 0,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `store_id_code` (`store_id`,`code`),
  KEY `store_id` (`store_id`),
  CONSTRAINT `registers_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `registers` WRITE;
/*!40000 ALTER TABLE `registers` DISABLE KEYS */;
/*!40000 ALTER TABLE `registers` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `return_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `return_items` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `return_id` bigint(20) unsigned NOT NULL,
  `sale_item_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `quantity` decimal(15,4) NOT NULL,
  `unit_price` decimal(15,2) NOT NULL,
  `refund_amount` decimal(15,2) NOT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `return_id` (`return_id`),
  KEY `sale_item_id` (`sale_item_id`),
  KEY `product_id` (`product_id`),
  CONSTRAINT `return_items_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE,
  CONSTRAINT `return_items_return_id_foreign` FOREIGN KEY (`return_id`) REFERENCES `returns` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `return_items_sale_item_id_foreign` FOREIGN KEY (`sale_item_id`) REFERENCES `sale_items` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `return_items` WRITE;
/*!40000 ALTER TABLE `return_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `return_items` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `returns`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `returns` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `sale_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `register_id` bigint(20) unsigned DEFAULT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `approved_by` bigint(20) unsigned DEFAULT NULL,
  `customer_id` bigint(20) unsigned DEFAULT NULL,
  `return_number` varchar(40) NOT NULL,
  `reason` varchar(255) DEFAULT NULL,
  `status` enum('pending','completed','cancelled') NOT NULL DEFAULT 'pending',
  `total_refund` decimal(15,2) NOT NULL DEFAULT 0.00,
  `refund_method` varchar(30) DEFAULT NULL,
  `cash_session_id` bigint(20) unsigned DEFAULT NULL,
  `exchange_sale_id` bigint(20) unsigned DEFAULT NULL,
  `return_date` datetime NOT NULL,
  `approved_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `return_number` (`return_number`),
  KEY `sale_id` (`sale_id`),
  KEY `store_id` (`store_id`),
  KEY `user_id` (`user_id`),
  KEY `customer_id` (`customer_id`),
  KEY `returns_approved_by_fk` (`approved_by`),
  KEY `returns_cash_session_id` (`cash_session_id`),
  KEY `returns_register_id` (`register_id`),
  KEY `returns_exchange_sale_id` (`exchange_sale_id`),
  CONSTRAINT `returns_approved_by_fk` FOREIGN KEY (`approved_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `returns_customer_id_foreign` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE ON UPDATE SET NULL,
  CONSTRAINT `returns_sale_id_foreign` FOREIGN KEY (`sale_id`) REFERENCES `sales` (`id`) ON DELETE CASCADE,
  CONSTRAINT `returns_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE,
  CONSTRAINT `returns_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `returns` WRITE;
/*!40000 ALTER TABLE `returns` DISABLE KEYS */;
/*!40000 ALTER TABLE `returns` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `revoked_tokens`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `revoked_tokens` (
  `jti` varchar(36) NOT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `expires_at` datetime NOT NULL,
  `revoked_at` datetime NOT NULL,
  PRIMARY KEY (`jti`),
  KEY `user_id` (`user_id`),
  KEY `expires_at` (`expires_at`),
  CONSTRAINT `revoked_tokens_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `revoked_tokens` WRITE;
/*!40000 ALTER TABLE `revoked_tokens` DISABLE KEYS */;
/*!40000 ALTER TABLE `revoked_tokens` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `role_permissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `role_permissions` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `role_id` bigint(20) unsigned NOT NULL,
  `permission_id` bigint(20) unsigned NOT NULL,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `role_id_permission_id` (`role_id`,`permission_id`),
  KEY `role_permissions_permission_id_foreign` (`permission_id`),
  CONSTRAINT `role_permissions_permission_id_foreign` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `role_permissions_role_id_foreign` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=349 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `role_permissions` WRITE;
/*!40000 ALTER TABLE `role_permissions` DISABLE KEYS */;
INSERT INTO `role_permissions` VALUES (1,1,1,'2026-10-10 16:02:57'),(2,1,2,'2026-10-10 16:02:57'),(3,1,3,'2026-10-10 16:02:57'),(4,1,4,'2026-10-10 16:02:57'),(5,1,5,'2026-10-10 16:02:57'),(6,1,6,'2026-10-10 16:02:57'),(7,1,7,'2026-10-10 16:02:57'),(8,1,8,'2026-10-10 16:02:57'),(9,1,9,'2026-10-10 16:02:57'),(10,1,10,'2026-10-10 16:02:57'),(11,1,11,'2026-10-10 16:02:57'),(12,1,12,'2026-10-10 16:02:57'),(13,1,13,'2026-10-10 16:02:57'),(14,1,14,'2026-10-10 16:02:57'),(15,1,15,'2026-10-10 16:02:57'),(16,1,16,'2026-10-10 16:02:57'),(17,1,17,'2026-10-10 16:02:57'),(18,1,18,'2026-10-10 16:02:57'),(19,1,19,'2026-10-10 16:02:57'),(20,1,20,'2026-10-10 16:02:57'),(21,1,21,'2026-10-10 16:02:57'),(22,1,22,'2026-10-10 16:02:57'),(23,1,23,'2026-10-10 16:02:57'),(24,1,24,'2026-10-10 16:02:57'),(25,1,25,'2026-10-10 16:02:57'),(26,1,26,'2026-10-10 16:02:57'),(27,1,27,'2026-10-10 16:02:57'),(28,1,28,'2026-10-10 16:02:57'),(29,1,29,'2026-10-10 16:02:57'),(30,1,30,'2026-10-10 16:02:57'),(31,1,31,'2026-10-10 16:02:57'),(32,1,32,'2026-10-10 16:02:57'),(33,1,33,'2026-10-10 16:02:57'),(34,1,34,'2026-10-10 16:02:57'),(35,1,35,'2026-10-10 16:02:57'),(36,1,36,'2026-10-10 16:02:57'),(37,1,37,'2026-10-10 16:02:57'),(38,1,38,'2026-10-10 16:02:57'),(39,1,39,'2026-10-10 16:02:57'),(40,1,40,'2026-10-10 16:02:57'),(41,1,41,'2026-10-10 16:02:57'),(42,1,42,'2026-10-10 16:02:57'),(43,1,43,'2026-10-10 16:02:57'),(44,1,44,'2026-10-10 16:02:57'),(45,1,45,'2026-10-10 16:02:57'),(46,1,46,'2026-10-10 16:02:57'),(47,1,47,'2026-10-10 16:02:57'),(48,1,48,'2026-10-10 16:02:57'),(49,1,49,'2026-10-10 16:02:57'),(50,1,50,'2026-10-10 16:02:57'),(51,1,51,'2026-10-10 16:02:57'),(52,1,52,'2026-10-10 16:02:57'),(53,1,53,'2026-10-10 16:02:57'),(54,1,54,'2026-10-10 16:02:57'),(55,1,55,'2026-10-10 16:02:57'),(56,1,56,'2026-10-10 16:02:57'),(57,1,57,'2026-10-10 16:02:57'),(58,1,58,'2026-10-10 16:02:57'),(59,2,1,'2026-10-10 16:02:57'),(60,2,2,'2026-10-10 16:02:57'),(61,2,3,'2026-10-10 16:02:57'),(62,2,4,'2026-10-10 16:02:57'),(63,2,5,'2026-10-10 16:02:57'),(64,2,6,'2026-10-10 16:02:57'),(65,2,7,'2026-10-10 16:02:57'),(66,2,8,'2026-10-10 16:02:57'),(67,2,9,'2026-10-10 16:02:57'),(68,2,10,'2026-10-10 16:02:57'),(69,2,11,'2026-10-10 16:02:57'),(70,2,12,'2026-10-10 16:02:57'),(71,2,13,'2026-10-10 16:02:57'),(72,2,14,'2026-10-10 16:02:57'),(73,2,15,'2026-10-10 16:02:57'),(74,2,16,'2026-10-10 16:02:57'),(75,2,17,'2026-10-10 16:02:57'),(76,2,18,'2026-10-10 16:02:57'),(77,2,19,'2026-10-10 16:02:57'),(78,2,20,'2026-10-10 16:02:57'),(79,2,21,'2026-10-10 16:02:57'),(80,2,22,'2026-10-10 16:02:57'),(81,2,23,'2026-10-10 16:02:57'),(82,2,24,'2026-10-10 16:02:57'),(83,2,25,'2026-10-10 16:02:57'),(84,2,26,'2026-10-10 16:02:57'),(85,2,27,'2026-10-10 16:02:57'),(86,2,28,'2026-10-10 16:02:57'),(87,2,29,'2026-10-10 16:02:57'),(88,2,30,'2026-10-10 16:02:57'),(89,2,31,'2026-10-10 16:02:57'),(90,2,32,'2026-10-10 16:02:57'),(91,2,33,'2026-10-10 16:02:57'),(92,2,34,'2026-10-10 16:02:57'),(93,2,35,'2026-10-10 16:02:57'),(94,2,36,'2026-10-10 16:02:57'),(95,2,37,'2026-10-10 16:02:57'),(96,2,38,'2026-10-10 16:02:57'),(97,2,39,'2026-10-10 16:02:57'),(98,2,40,'2026-10-10 16:02:57'),(99,2,41,'2026-10-10 16:02:57'),(100,2,42,'2026-10-10 16:02:57'),(101,2,43,'2026-10-10 16:02:57'),(102,2,44,'2026-10-10 16:02:57'),(103,2,45,'2026-10-10 16:02:57'),(104,2,46,'2026-10-10 16:02:57'),(105,2,47,'2026-10-10 16:02:57'),(106,2,48,'2026-10-10 16:02:57'),(107,2,49,'2026-10-10 16:02:57'),(108,2,50,'2026-10-10 16:02:57'),(109,2,51,'2026-10-10 16:02:57'),(110,2,52,'2026-10-10 16:02:57'),(111,2,53,'2026-10-10 16:02:57'),(112,2,54,'2026-10-10 16:02:57'),(113,2,55,'2026-10-10 16:02:57'),(114,2,56,'2026-10-10 16:02:57'),(115,2,57,'2026-10-10 16:02:57'),(116,2,58,'2026-10-10 16:02:57'),(117,3,1,'2026-10-10 16:02:57'),(118,3,2,'2026-10-10 16:02:57'),(119,3,3,'2026-10-10 16:02:57'),(120,3,4,'2026-10-10 16:02:57'),(121,3,5,'2026-10-10 16:02:57'),(122,3,6,'2026-10-10 16:02:57'),(123,3,7,'2026-10-10 16:02:57'),(124,3,8,'2026-10-10 16:02:57'),(125,3,9,'2026-10-10 16:02:57'),(126,3,10,'2026-10-10 16:02:57'),(127,3,11,'2026-10-10 16:02:57'),(128,3,12,'2026-10-10 16:02:57'),(129,3,13,'2026-10-10 16:02:57'),(130,3,14,'2026-10-10 16:02:57'),(131,3,15,'2026-10-10 16:02:57'),(132,3,16,'2026-10-10 16:02:57'),(133,3,17,'2026-10-10 16:02:57'),(134,3,18,'2026-10-10 16:02:57'),(135,3,19,'2026-10-10 16:02:57'),(136,3,20,'2026-10-10 16:02:57'),(137,3,21,'2026-10-10 16:02:57'),(138,3,22,'2026-10-10 16:02:57'),(139,3,23,'2026-10-10 16:02:57'),(140,3,24,'2026-10-10 16:02:57'),(141,3,25,'2026-10-10 16:02:57'),(142,3,26,'2026-10-10 16:02:57'),(143,3,27,'2026-10-10 16:02:57'),(144,3,28,'2026-10-10 16:02:57'),(145,3,29,'2026-10-10 16:02:57'),(146,3,30,'2026-10-10 16:02:57'),(147,3,31,'2026-10-10 16:02:57'),(148,3,32,'2026-10-10 16:02:57'),(149,3,33,'2026-10-10 16:02:57'),(150,3,34,'2026-10-10 16:02:57'),(151,3,35,'2026-10-10 16:02:57'),(152,3,36,'2026-10-10 16:02:57'),(153,3,37,'2026-10-10 16:02:57'),(154,3,38,'2026-10-10 16:02:57'),(155,3,39,'2026-10-10 16:02:57'),(156,3,40,'2026-10-10 16:02:57'),(157,3,41,'2026-10-10 16:02:57'),(158,3,42,'2026-10-10 16:02:57'),(159,3,43,'2026-10-10 16:02:57'),(160,3,44,'2026-10-10 16:02:57'),(161,3,45,'2026-10-10 16:02:57'),(162,3,46,'2026-10-10 16:02:57'),(163,3,47,'2026-10-10 16:02:57'),(164,3,48,'2026-10-10 16:02:57'),(165,3,49,'2026-10-10 16:02:57'),(166,3,50,'2026-10-10 16:02:57'),(167,3,51,'2026-10-10 16:02:57'),(168,3,52,'2026-10-10 16:02:57'),(169,3,53,'2026-10-10 16:02:57'),(170,3,54,'2026-10-10 16:02:57'),(171,3,55,'2026-10-10 16:02:57'),(172,3,56,'2026-10-10 16:02:57'),(173,3,57,'2026-10-10 16:02:57'),(174,3,58,'2026-10-10 16:02:57'),(175,4,10,'2026-10-10 16:02:57'),(176,4,14,'2026-10-10 16:02:57'),(177,4,15,'2026-10-10 16:02:57'),(178,4,16,'2026-10-10 16:02:57'),(179,4,17,'2026-10-10 16:02:57'),(180,4,18,'2026-10-10 16:02:57'),(181,4,19,'2026-10-10 16:02:57'),(182,4,20,'2026-10-10 16:02:57'),(183,4,1,'2026-10-10 16:02:57'),(184,4,21,'2026-10-10 16:02:57'),(185,4,22,'2026-10-10 16:02:57'),(186,4,23,'2026-10-10 16:02:57'),(187,4,24,'2026-10-10 16:02:57'),(188,4,25,'2026-10-10 16:02:57'),(189,4,26,'2026-10-10 16:02:57'),(190,4,27,'2026-10-10 16:02:57'),(191,4,28,'2026-10-10 16:02:57'),(192,4,31,'2026-10-10 16:02:57'),(193,4,32,'2026-10-10 16:02:57'),(194,4,37,'2026-10-10 16:02:57'),(195,4,38,'2026-10-10 16:02:57'),(196,4,39,'2026-10-10 16:02:57'),(197,4,41,'2026-10-10 16:02:57'),(198,4,43,'2026-10-10 16:02:57'),(199,4,44,'2026-10-10 16:02:57'),(200,4,45,'2026-10-10 16:02:57'),(201,4,46,'2026-10-10 16:02:57'),(202,4,47,'2026-10-10 16:02:57'),(203,4,48,'2026-10-10 16:02:57'),(204,4,49,'2026-10-10 16:02:57'),(205,4,50,'2026-10-10 16:02:57'),(206,4,51,'2026-10-10 16:02:57'),(207,4,52,'2026-10-10 16:02:57'),(208,4,53,'2026-10-10 16:02:57'),(209,4,54,'2026-10-10 16:02:57'),(210,4,2,'2026-10-10 16:02:57'),(211,4,3,'2026-10-10 16:02:57'),(212,4,4,'2026-10-10 16:02:57'),(213,4,5,'2026-10-10 16:02:57'),(214,4,55,'2026-10-10 16:02:57'),(215,4,56,'2026-10-10 16:02:57'),(216,4,57,'2026-10-10 16:02:57'),(217,4,8,'2026-10-10 16:02:57'),(218,4,9,'2026-10-10 16:02:57'),(219,4,6,'2026-10-10 16:02:57'),(220,5,10,'2026-10-10 16:02:57'),(221,5,14,'2026-10-10 16:02:57'),(222,5,17,'2026-10-10 16:02:57'),(223,5,18,'2026-10-10 16:02:57'),(224,5,19,'2026-10-10 16:02:57'),(225,5,1,'2026-10-10 16:02:57'),(226,5,21,'2026-10-10 16:02:57'),(227,5,22,'2026-10-10 16:02:57'),(228,5,24,'2026-10-10 16:02:57'),(229,5,25,'2026-10-10 16:02:57'),(230,5,37,'2026-10-10 16:02:57'),(231,5,39,'2026-10-10 16:02:57'),(232,5,41,'2026-10-10 16:02:57'),(233,5,31,'2026-10-10 16:02:57'),(234,5,48,'2026-10-10 16:02:57'),(235,5,50,'2026-10-10 16:02:57'),(236,5,51,'2026-10-10 16:02:57'),(237,5,52,'2026-10-10 16:02:57'),(238,5,53,'2026-10-10 16:02:57'),(239,5,4,'2026-10-10 16:02:57'),(240,5,5,'2026-10-10 16:02:57'),(241,5,55,'2026-10-10 16:02:57'),(242,5,56,'2026-10-10 16:02:57'),(243,5,57,'2026-10-10 16:02:57'),(244,5,8,'2026-10-10 16:02:57'),(245,5,9,'2026-10-10 16:02:57'),(246,6,10,'2026-10-10 16:02:57'),(247,6,14,'2026-10-10 16:02:57'),(248,6,17,'2026-10-10 16:02:57'),(249,6,18,'2026-10-10 16:02:57'),(250,6,21,'2026-10-10 16:02:57'),(251,6,22,'2026-10-10 16:02:57'),(252,6,24,'2026-10-10 16:02:57'),(253,6,25,'2026-10-10 16:02:57'),(254,6,37,'2026-10-10 16:02:57'),(255,6,39,'2026-10-10 16:02:57'),(256,6,41,'2026-10-10 16:02:57'),(257,6,31,'2026-10-10 16:02:57'),(258,6,48,'2026-10-10 16:02:57'),(259,6,50,'2026-10-10 16:02:57'),(260,6,51,'2026-10-10 16:02:57'),(261,6,52,'2026-10-10 16:02:57'),(262,6,53,'2026-10-10 16:02:57'),(263,6,4,'2026-10-10 16:02:57'),(264,6,55,'2026-10-10 16:02:57'),(265,6,56,'2026-10-10 16:02:57'),(266,6,9,'2026-10-10 16:02:57'),(267,7,10,'2026-10-10 16:02:57'),(268,7,14,'2026-10-10 16:02:57'),(269,8,58,'2026-10-10 16:02:58'),(270,8,51,'2026-10-10 16:02:58'),(271,8,50,'2026-10-10 16:02:58'),(272,8,38,'2026-10-10 16:02:58'),(273,8,37,'2026-10-10 16:02:58'),(274,8,6,'2026-10-10 16:02:58'),(275,8,34,'2026-10-10 16:02:58'),(276,8,33,'2026-10-10 16:02:58'),(277,8,8,'2026-10-10 16:02:58'),(278,8,9,'2026-10-10 16:02:58'),(279,8,22,'2026-10-10 16:02:58'),(280,8,23,'2026-10-10 16:02:58'),(281,8,21,'2026-10-10 16:02:58'),(282,8,26,'2026-10-10 16:02:58'),(283,8,15,'2026-10-10 16:02:58'),(284,8,16,'2026-10-10 16:02:58'),(285,8,14,'2026-10-10 16:02:58'),(286,8,3,'2026-10-10 16:02:58'),(287,8,2,'2026-10-10 16:02:58'),(288,8,25,'2026-10-10 16:02:58'),(289,8,24,'2026-10-10 16:02:58'),(290,8,54,'2026-10-10 16:02:58'),(291,8,53,'2026-10-10 16:02:58'),(292,8,52,'2026-10-10 16:02:58'),(293,8,11,'2026-10-10 16:02:58'),(294,8,13,'2026-10-10 16:02:58'),(295,8,12,'2026-10-10 16:02:58'),(296,8,10,'2026-10-10 16:02:58'),(297,8,46,'2026-10-10 16:02:58'),(298,8,47,'2026-10-10 16:02:58'),(299,8,45,'2026-10-10 16:02:58'),(300,8,5,'2026-10-10 16:02:58'),(301,8,4,'2026-10-10 16:02:58'),(302,8,49,'2026-10-10 16:02:58'),(303,8,48,'2026-10-10 16:02:58'),(304,8,27,'2026-10-10 16:02:58'),(305,8,57,'2026-10-10 16:02:58'),(306,8,56,'2026-10-10 16:02:58'),(307,8,55,'2026-10-10 16:02:58'),(308,8,36,'2026-10-10 16:02:58'),(309,8,35,'2026-10-10 16:02:58'),(310,8,17,'2026-10-10 16:02:58'),(311,8,1,'2026-10-10 16:02:58'),(312,8,20,'2026-10-10 16:02:58'),(313,8,18,'2026-10-10 16:02:58'),(314,8,19,'2026-10-10 16:02:58'),(315,8,32,'2026-10-10 16:02:58'),(316,8,31,'2026-10-10 16:02:58'),(317,8,44,'2026-10-10 16:02:58'),(318,8,43,'2026-10-10 16:02:58'),(319,8,42,'2026-10-10 16:02:58'),(320,8,41,'2026-10-10 16:02:58'),(321,8,40,'2026-10-10 16:02:58'),(322,8,39,'2026-10-10 16:02:58'),(323,8,29,'2026-10-10 16:02:58'),(324,8,7,'2026-10-10 16:02:58'),(325,8,30,'2026-10-10 16:02:58'),(326,8,28,'2026-10-10 16:02:58'),(327,1,60,'2026-11-02 19:59:52'),(328,2,60,'2026-11-02 19:59:52'),(329,3,60,'2026-11-02 19:59:52'),(330,4,60,'2026-11-02 19:59:52'),(331,8,60,'2026-11-02 19:59:52'),(332,1,59,'2026-11-02 19:59:52'),(333,2,59,'2026-11-02 19:59:52'),(334,3,59,'2026-11-02 19:59:52'),(335,4,59,'2026-11-02 19:59:52'),(336,8,59,'2026-11-02 19:59:52'),(342,1,61,'2026-11-02 19:59:52'),(343,2,61,'2026-11-02 19:59:52'),(344,3,61,'2026-11-02 19:59:52'),(345,4,61,'2026-11-02 19:59:52'),(346,8,61,'2026-11-02 19:59:52');
/*!40000 ALTER TABLE `role_permissions` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `roles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `roles` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `name` varchar(100) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `is_system` tinyint(1) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_name` (`company_id`,`name`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `roles_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=9 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `roles` WRITE;
/*!40000 ALTER TABLE `roles` DISABLE KEYS */;
INSERT INTO `roles` VALUES (1,1,'Super Admin','Full access across the entire system',1,'2026-10-10 16:02:57','2026-10-10 16:02:57'),(2,1,'Company Admin','Full access within their company',1,'2026-10-10 16:02:57','2026-10-10 16:02:57'),(3,1,'Store Admin','Full access, typically scoped to specific stores via Store Access',1,'2026-10-10 16:02:57','2026-10-10 16:02:57'),(4,1,'Store Manager','Manages day-to-day store operations',1,'2026-10-10 16:02:57','2026-10-10 16:02:57'),(5,1,'Cashier Supervisor','Supervises cashiers — can void sales and approve returns',1,'2026-10-10 16:02:57','2026-10-10 16:02:57'),(6,1,'Cashier','Rings up sales at the POS terminal',1,'2026-10-10 16:02:57','2026-10-10 16:02:57'),(7,1,'Salesman','Credited on the sales they help with; never signs in',1,'2026-10-10 16:02:57','2026-10-10 16:02:57'),(8,1,'Dev Admin','Full access across the entire system, for the installer/maintainer — same permissions as Super Admin, but Custom (not System) so it can be edited.',0,'2026-10-10 16:02:58','2026-10-10 16:02:58');
/*!40000 ALTER TABLE `roles` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `sale_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `sale_items` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `sale_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned DEFAULT NULL,
  `product_name` varchar(150) DEFAULT NULL,
  `product_sku` varchar(60) DEFAULT NULL,
  `tax_rate_id` bigint(20) unsigned DEFAULT NULL,
  `tax_type` varchar(20) DEFAULT NULL,
  `quantity` decimal(15,4) NOT NULL,
  `unit_price` decimal(15,2) NOT NULL,
  `unit_cost` decimal(15,2) DEFAULT NULL,
  `discount` decimal(15,2) NOT NULL DEFAULT 0.00,
  `discount_type` varchar(30) DEFAULT NULL,
  `tax_rate` decimal(7,4) NOT NULL DEFAULT 0.0000,
  `tax_amount` decimal(15,2) NOT NULL DEFAULT 0.00,
  `line_total` decimal(15,2) NOT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `sale_id` (`sale_id`),
  KEY `product_id` (`product_id`),
  KEY `sale_items_tax_rate_id_fk` (`tax_rate_id`),
  KEY `idx_sale_items_report_covering` (`sale_id`,`product_id`,`quantity`,`line_total`),
  CONSTRAINT `sale_items_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE,
  CONSTRAINT `sale_items_sale_id_foreign` FOREIGN KEY (`sale_id`) REFERENCES `sales` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `sale_items_tax_rate_id_fk` FOREIGN KEY (`tax_rate_id`) REFERENCES `tax_rates` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `sale_items` WRITE;
/*!40000 ALTER TABLE `sale_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `sale_items` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `sales`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `sales` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `company_name` varchar(150) DEFAULT NULL,
  `company_tin` varchar(50) DEFAULT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `store_name` varchar(150) DEFAULT NULL,
  `store_address` varchar(255) DEFAULT NULL,
  `store_receipt_footer_note` text DEFAULT NULL,
  `store_vat_reg_tin` varchar(30) DEFAULT NULL,
  `store_pos_serial_no` varchar(50) DEFAULT NULL,
  `store_min_no` varchar(50) DEFAULT NULL,
  `show_bir_details` tinyint(3) unsigned NOT NULL DEFAULT 1,
  `register_id` bigint(20) unsigned NOT NULL,
  `cash_session_id` bigint(20) unsigned DEFAULT NULL,
  `customer_id` bigint(20) unsigned DEFAULT NULL,
  `customer_name` varchar(150) DEFAULT NULL,
  `customer_address` varchar(255) DEFAULT NULL,
  `customer_tin` varchar(50) DEFAULT NULL,
  `customer_business_style` varchar(150) DEFAULT NULL,
  `loyalty_card_id` bigint(20) unsigned DEFAULT NULL,
  `loyalty_card_number` varchar(40) DEFAULT NULL,
  `user_id` bigint(20) unsigned NOT NULL,
  `cashier_name` varchar(150) DEFAULT NULL,
  `bagger_id` bigint(20) unsigned DEFAULT NULL,
  `bagger_name` varchar(150) DEFAULT NULL,
  `invoice_number` varchar(40) NOT NULL,
  `transaction_no` varchar(40) DEFAULT NULL,
  `print_count` int(10) unsigned NOT NULL DEFAULT 0,
  `status` enum('completed','voided','held') NOT NULL DEFAULT 'completed',
  `is_training` tinyint(1) NOT NULL DEFAULT 0,
  `sale_date` datetime NOT NULL,
  `subtotal` decimal(15,2) NOT NULL DEFAULT 0.00,
  `discount_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `discount_holder_name` varchar(150) DEFAULT NULL,
  `discount_id_number` varchar(60) DEFAULT NULL,
  `tax_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `amount_paid` decimal(15,2) NOT NULL DEFAULT 0.00,
  `change_due` decimal(15,2) NOT NULL DEFAULT 0.00,
  `notes` varchar(255) DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_invoice_number` (`company_id`,`invoice_number`),
  KEY `company_id` (`company_id`),
  KEY `store_id` (`store_id`),
  KEY `register_id` (`register_id`),
  KEY `cash_session_id` (`cash_session_id`),
  KEY `customer_id` (`customer_id`),
  KEY `user_id` (`user_id`),
  KEY `sale_date` (`sale_date`),
  KEY `sales_bagger_id_fk` (`bagger_id`),
  KEY `sales_loyalty_card_id_fk` (`loyalty_card_id`),
  KEY `idx_sales_company_status_date` (`company_id`,`status`,`sale_date`),
  KEY `idx_sales_store_status_date` (`store_id`,`status`,`sale_date`),
  KEY `idx_sales_report_covering` (`company_id`,`status`,`sale_date`,`subtotal`,`discount_total`,`tax_total`,`total`),
  CONSTRAINT `sales_bagger_id_fk` FOREIGN KEY (`bagger_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `sales_cash_session_id_foreign` FOREIGN KEY (`cash_session_id`) REFERENCES `cash_sessions` (`id`) ON DELETE CASCADE ON UPDATE SET NULL,
  CONSTRAINT `sales_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `sales_customer_id_foreign` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE CASCADE ON UPDATE SET NULL,
  CONSTRAINT `sales_loyalty_card_id_fk` FOREIGN KEY (`loyalty_card_id`) REFERENCES `loyalty_cards` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `sales_register_id_foreign` FOREIGN KEY (`register_id`) REFERENCES `registers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `sales_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE,
  CONSTRAINT `sales_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `sales` WRITE;
/*!40000 ALTER TABLE `sales` DISABLE KEYS */;
/*!40000 ALTER TABLE `sales` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `stock_transfer_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `stock_transfer_items` (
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
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stock_transfer_items` WRITE;
/*!40000 ALTER TABLE `stock_transfer_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `stock_transfer_items` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `stock_transfers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `stock_transfers` (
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
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stock_transfers` WRITE;
/*!40000 ALTER TABLE `stock_transfers` DISABLE KEYS */;
/*!40000 ALTER TABLE `stock_transfers` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `stocktake_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `stocktake_items` (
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
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stocktake_items` WRITE;
/*!40000 ALTER TABLE `stocktake_items` DISABLE KEYS */;
/*!40000 ALTER TABLE `stocktake_items` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `stocktakes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `stocktakes` (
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
  CONSTRAINT `stocktakes_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stocktakes` WRITE;
/*!40000 ALTER TABLE `stocktakes` DISABLE KEYS */;
/*!40000 ALTER TABLE `stocktakes` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `store_product_favorites`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `store_product_favorites` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `store_id` bigint(20) unsigned NOT NULL,
  `product_id` bigint(20) unsigned NOT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `store_id_product_id` (`store_id`,`product_id`),
  KEY `product_id` (`product_id`),
  CONSTRAINT `store_product_favorites_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `store_product_favorites_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `store_product_favorites` WRITE;
/*!40000 ALTER TABLE `store_product_favorites` DISABLE KEYS */;
/*!40000 ALTER TABLE `store_product_favorites` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `store_product_prices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `store_product_prices` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `product_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `cost_price` decimal(15,2) NOT NULL DEFAULT 0.00,
  `selling_price` decimal(15,2) NOT NULL DEFAULT 0.00,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `product_id_store_id` (`product_id`,`store_id`),
  KEY `store_id` (`store_id`),
  CONSTRAINT `store_product_prices_product_id_foreign` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `store_product_prices_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `store_product_prices` WRITE;
/*!40000 ALTER TABLE `store_product_prices` DISABLE KEYS */;
/*!40000 ALTER TABLE `store_product_prices` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `stores`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `stores` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `name` varchar(150) NOT NULL,
  `code` varchar(30) NOT NULL,
  `opening_float_mode` varchar(20) NOT NULL DEFAULT 'manual',
  `default_opening_float` decimal(15,2) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `receipt_footer_note` text DEFAULT NULL,
  `vat_reg_tin` varchar(30) DEFAULT NULL,
  `pos_serial_no` varchar(50) DEFAULT NULL,
  `min_no` varchar(50) DEFAULT NULL,
  `ptu_number` varchar(60) DEFAULT NULL,
  `ptu_date_issued` date DEFAULT NULL,
  `ptu_valid_until` date DEFAULT NULL,
  `show_bir_details` tinyint(3) unsigned NOT NULL DEFAULT 1,
  `phone` varchar(30) DEFAULT NULL,
  `email` varchar(150) DEFAULT NULL,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_code` (`company_id`,`code`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `stores_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `stores` WRITE;
/*!40000 ALTER TABLE `stores` DISABLE KEYS */;
/*!40000 ALTER TABLE `stores` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `suppliers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `suppliers` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `name` varchar(150) NOT NULL,
  `contact_name` varchar(150) DEFAULT NULL,
  `email` varchar(150) DEFAULT NULL,
  `phone` varchar(30) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `tax_id` varchar(50) DEFAULT NULL,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `suppliers_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `suppliers` WRITE;
/*!40000 ALTER TABLE `suppliers` DISABLE KEYS */;
/*!40000 ALTER TABLE `suppliers` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `tax_rates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `tax_rates` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `name` varchar(100) NOT NULL,
  `tax_system` varchar(10) NOT NULL DEFAULT 'vat',
  `rate` decimal(7,4) NOT NULL,
  `is_default` tinyint(1) unsigned NOT NULL DEFAULT 0,
  `is_system` tinyint(1) unsigned NOT NULL DEFAULT 0,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `company_id_name` (`company_id`,`name`),
  KEY `company_id` (`company_id`),
  CONSTRAINT `tax_rates_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `tax_rates` WRITE;
/*!40000 ALTER TABLE `tax_rates` DISABLE KEYS */;
INSERT INTO `tax_rates` VALUES (1,1,'VAT','vat',12.0000,1,1,1,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(2,1,'GST','gst',10.0000,1,1,1,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(3,1,'VAT EXEMPT','vat',0.0000,0,1,1,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(4,1,'ZERO RATED','vat',0.0000,0,1,1,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(5,1,'NON VAT','vat',0.0000,0,1,1,'2026-10-10 16:02:58','2026-10-10 16:02:58');
/*!40000 ALTER TABLE `tax_rates` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `transaction_counters`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `transaction_counters` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `register_id` bigint(20) unsigned NOT NULL,
  `scope_key` varchar(40) NOT NULL,
  `next_number` int(10) unsigned NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `register_id_scope_key` (`register_id`,`scope_key`),
  CONSTRAINT `transaction_counters_register_id_foreign` FOREIGN KEY (`register_id`) REFERENCES `registers` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `transaction_counters` WRITE;
/*!40000 ALTER TABLE `transaction_counters` DISABLE KEYS */;
/*!40000 ALTER TABLE `transaction_counters` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `units`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `units` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(50) NOT NULL,
  `abbreviation` varchar(10) NOT NULL,
  `decimal_places` tinyint(3) unsigned DEFAULT 2,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `abbreviation` (`abbreviation`)
) ENGINE=InnoDB AUTO_INCREMENT=8 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `units` WRITE;
/*!40000 ALTER TABLE `units` DISABLE KEYS */;
INSERT INTO `units` VALUES (1,'Pieces','PCS',0,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(2,'Kilogram','KG',3,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(3,'Gram','G',0,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(4,'Liter','L',3,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(5,'Milliliter','ML',0,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(6,'Meter','M',3,'2026-10-10 16:02:58','2026-10-10 16:02:58'),(7,'Box','BOX',0,'2026-10-10 16:02:58','2026-10-10 16:02:58');
/*!40000 ALTER TABLE `units` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `user_stores`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `user_stores` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `user_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `is_default` tinyint(1) unsigned NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_id_store_id` (`user_id`,`store_id`),
  KEY `store_id` (`store_id`),
  CONSTRAINT `user_stores_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `user_stores_user_id_foreign` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `user_stores` WRITE;
/*!40000 ALTER TABLE `user_stores` DISABLE KEYS */;
/*!40000 ALTER TABLE `user_stores` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `users` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `role_id` bigint(20) unsigned DEFAULT NULL,
  `name` varchar(150) NOT NULL,
  `email` varchar(150) DEFAULT NULL,
  `username` varchar(60) NOT NULL,
  `password_hash` varchar(255) DEFAULT NULL,
  `failed_login_attempts` int(10) unsigned DEFAULT 0,
  `locked_until` datetime DEFAULT NULL,
  `password_changed_at` datetime DEFAULT NULL,
  `session_valid_from` datetime DEFAULT NULL COMMENT 'Tokens issued before this are rejected — set on login for roles held to one session at a time.',
  `phone` varchar(30) DEFAULT NULL,
  `is_active` tinyint(1) unsigned NOT NULL DEFAULT 1,
  `last_login_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`),
  UNIQUE KEY `email` (`email`),
  KEY `company_id` (`company_id`),
  KEY `role_id` (`role_id`),
  CONSTRAINT `users_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `users_role_id_foreign` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE ON UPDATE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `users` WRITE;
/*!40000 ALTER TABLE `users` DISABLE KEYS */;
INSERT INTO `users` VALUES (1,1,8,'Administrator',NULL,'admin','$2y$10$HGGY6kq8M8qwKgpvI7GOT.OC4pK5b2iktc9hKJcCYoKbWditVsTai',0,NULL,'2026-10-10 16:02:59',NULL,NULL,1,NULL,'2026-10-10 16:02:59','2026-10-11 00:03:13');
/*!40000 ALTER TABLE `users` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `z_readings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8 */;
CREATE TABLE `z_readings` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `company_id` bigint(20) unsigned NOT NULL,
  `store_id` bigint(20) unsigned NOT NULL,
  `register_id` bigint(20) unsigned NOT NULL,
  `z_counter` int(10) unsigned NOT NULL,
  `reset_counter` int(10) unsigned NOT NULL DEFAULT 0,
  `business_date` date NOT NULL,
  `covers_from` datetime NOT NULL,
  `covers_to` datetime NOT NULL,
  `min_no` varchar(60) DEFAULT NULL,
  `pos_serial_no` varchar(60) DEFAULT NULL,
  `ptu_number` varchar(60) DEFAULT NULL,
  `beginning_invoice_number` varchar(40) DEFAULT NULL,
  `ending_invoice_number` varchar(40) DEFAULT NULL,
  `beginning_grand_total` decimal(18,2) NOT NULL DEFAULT 0.00,
  `ending_grand_total` decimal(18,2) NOT NULL DEFAULT 0.00,
  `transaction_count` int(10) unsigned NOT NULL DEFAULT 0,
  `gross_sales` decimal(15,2) NOT NULL DEFAULT 0.00,
  `discount_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `net_sales` decimal(15,2) NOT NULL DEFAULT 0.00,
  `vatable_sales` decimal(15,2) NOT NULL DEFAULT 0.00,
  `vat_amount` decimal(15,2) NOT NULL DEFAULT 0.00,
  `vat_exempt_sales` decimal(15,2) NOT NULL DEFAULT 0.00,
  `zero_rated_sales` decimal(15,2) NOT NULL DEFAULT 0.00,
  `non_vat_sales` decimal(15,2) NOT NULL DEFAULT 0.00,
  `sc_discount_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `pwd_discount_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `bnpc_discount_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `other_discount_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `void_count` int(10) unsigned NOT NULL DEFAULT 0,
  `void_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `return_count` int(10) unsigned NOT NULL DEFAULT 0,
  `return_total` decimal(15,2) NOT NULL DEFAULT 0.00,
  `generated_by` bigint(20) unsigned DEFAULT NULL,
  `created_at` datetime DEFAULT NULL,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `register_id_z_counter` (`register_id`,`z_counter`),
  KEY `z_readings_store_id_foreign` (`store_id`),
  KEY `company_id` (`company_id`),
  KEY `register_id_business_date` (`register_id`,`business_date`),
  KEY `z_readings_generated_by_foreign` (`generated_by`),
  CONSTRAINT `z_readings_company_id_foreign` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `z_readings_generated_by_foreign` FOREIGN KEY (`generated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `z_readings_register_id_foreign` FOREIGN KEY (`register_id`) REFERENCES `registers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `z_readings_store_id_foreign` FOREIGN KEY (`store_id`) REFERENCES `stores` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `z_readings` WRITE;
/*!40000 ALTER TABLE `z_readings` DISABLE KEYS */;
/*!40000 ALTER TABLE `z_readings` ENABLE KEYS */;
UNLOCK TABLES;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

