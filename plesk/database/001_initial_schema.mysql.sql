-- ETHIO CARGO CONTROL MySQL schema conversion draft
-- Source: main/drizzle/0000_early_proudstar.sql
-- Target: MySQL 8.0+ / InnoDB / utf8mb4.
-- REVIEW REQUIRED: import only into ethio_cargo_testing after validating host version.
-- Text columns participating in PK/unique/index/default constraints are VARCHAR(191);
-- remaining free-form text columns stay TEXT. Review max lengths against real records.
-- This is a schema draft, not a verified production migration.
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS=0;

CREATE TABLE `approval_requests` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`request_type` TEXT NOT NULL,
	`entity_type` TEXT NOT NULL,
	`entity_id` TEXT NOT NULL,
	`payload` JSON NOT NULL,
	`reason` TEXT NOT NULL,
	`status` VARCHAR(191) DEFAULT 'PENDING' NOT NULL,
	`requested_by_uid` TEXT NOT NULL,
	`reviewed_by_uid` TEXT,
	`review_note` TEXT,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`reviewed_at` DATETIME(3)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `audit_logs` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`correlation_id` TEXT NOT NULL,
	`actor_uid` TEXT NOT NULL,
	`actor_email` TEXT,
	`actor_role` TEXT NOT NULL,
	`action` TEXT NOT NULL,
	`entity_type` VARCHAR(191) NOT NULL,
	`entity_id` VARCHAR(191) NOT NULL,
	`previous_value` JSON,
	`new_value` JSON,
	`reason` TEXT,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `cargo_categories` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` VARCHAR(191) NOT NULL,
	`name_en` TEXT NOT NULL,
	`name_am` TEXT NOT NULL,
	`name_om` TEXT NOT NULL,
	`description` TEXT,
	`is_active` TINYINT(1) DEFAULT 1 NOT NULL,
	CONSTRAINT `cargo_categories_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `cargo_movements` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`cargo_movement_id` VARCHAR(191) NOT NULL,
	`cargo_owner_id` INT NOT NULL,
	`cargo_category_id` INT NOT NULL,
	`description` TEXT NOT NULL,
	`quantity` DECIMAL(12,2) NOT NULL,
	`weight_kg` DECIMAL(12,2) NOT NULL,
	`measurement_unit` VARCHAR(191) DEFAULT 'KG' NOT NULL,
	`package_count` INT DEFAULT 1 NOT NULL,
	`declared_value_etb` DECIMAL(14,2),
	`loading_region_id` INT NOT NULL,
	`loading_zone_id` INT NOT NULL,
	`loading_woreda_id` INT NOT NULL,
	`loading_station_id` INT NOT NULL,
	`destination_region_id` INT NOT NULL,
	`destination_zone_id` INT,
	`destination_woreda_id` INT,
	`vehicle_id` INT NOT NULL,
	`driver_id` INT NOT NULL,
	`journey_id` INT,
	`registration_status` VARCHAR(191) DEFAULT 'DRAFT' NOT NULL,
	`applicable_fee_etb` DECIMAL(12,2) DEFAULT '0' NOT NULL,
	`fee_schedule_id` INT,
	`fee_calculation_breakdown` JSON,
	`payment_status` VARCHAR(191) DEFAULT 'PENDING' NOT NULL,
	`qr_token` VARCHAR(191) NOT NULL,
	`duplicate_signature` VARCHAR(191),
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`registered_by_uid` TEXT NOT NULL,
	`verified_by_uid` TEXT,
	`approved_by_uid` TEXT,
	`correction_reason` TEXT,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `cargo_movements_cargo_movement_id_unique` UNIQUE(`cargo_movement_id`),
	CONSTRAINT `cargo_movements_qr_token_unique` UNIQUE(`qr_token`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `cargo_owners` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`full_name_or_business` TEXT NOT NULL,
	`phone` TEXT NOT NULL,
	`business_id_number` TEXT,
	`owner_user_uid` TEXT,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `checkpoints` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` VARCHAR(191) NOT NULL,
	`name` TEXT NOT NULL,
	`corridor_name` TEXT NOT NULL,
	`region_id` INT NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`status` VARCHAR(191) DEFAULT 'ACTIVE' NOT NULL,
	CONSTRAINT `checkpoints_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `delivery_confirmations` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`cargo_movement_id` INT NOT NULL,
	`journey_id` INT NOT NULL,
	`confirmed_by_uid` TEXT NOT NULL,
	`recipient_name` TEXT NOT NULL,
	`condition_note` TEXT,
	`confirmed_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `delivery_confirmations_cargo_movement_id_unique` UNIQUE(`cargo_movement_id`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `drivers` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`full_name` TEXT NOT NULL,
	`phone` TEXT NOT NULL,
	`license_reference` VARCHAR(191) NOT NULL,
	`assigned_vehicle_id` INT,
	`operator_id` INT,
	`driver_user_uid` TEXT,
	`employment_relation` VARCHAR(191) DEFAULT 'EMPLOYED' NOT NULL,
	`verification_status` VARCHAR(191) DEFAULT 'VERIFIED' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `drivers_license_reference_unique` UNIQUE(`license_reference`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `fee_schedules` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` VARCHAR(191) NOT NULL,
	`title` TEXT NOT NULL,
	`fee_type` VARCHAR(191) DEFAULT 'GOV_REGISTRATION_FEE' NOT NULL,
	`calculation_method` TEXT NOT NULL,
	`rate_etb` DECIMAL(12,2) DEFAULT '0' NOT NULL,
	`cargo_category_id` INT,
	`region_id` INT,
	`approval_reference` TEXT NOT NULL,
	`authorized_institution` TEXT NOT NULL,
	`legal_basis_note` TEXT NOT NULL,
	`effective_from` DATETIME(3) NOT NULL,
	`effective_to` DATETIME(3),
	`approval_status` VARCHAR(191) DEFAULT 'DRAFT' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 1 NOT NULL,
	`created_by_uid` TEXT NOT NULL,
	`approved_by_uid` TEXT,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `fee_schedules_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `freight_destinations` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` VARCHAR(191) NOT NULL,
	`slug` VARCHAR(191) NOT NULL,
	`name_en` TEXT NOT NULL,
	`name_am` TEXT NOT NULL,
	`name_om` TEXT NOT NULL,
	`region_id` INT NOT NULL,
	`zone_id` INT,
	`woreda_id` INT,
	`corridor_name` TEXT NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`verification_status` VARCHAR(191) DEFAULT 'AWAITING_VERIFICATION' NOT NULL,
	`is_publicly_visible` TINYINT(1) DEFAULT 1 NOT NULL,
	`operational_notes` TEXT,
	`verified_by_uid` TEXT,
	`verified_at` DATETIME(3),
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `freight_destinations_code_unique` UNIQUE(`code`),
	CONSTRAINT `freight_destinations_slug_unique` UNIQUE(`slug`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `government_receipts` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`receipt_number` VARCHAR(191) NOT NULL,
	`payment_id` INT NOT NULL,
	`cargo_movement_id` INT NOT NULL,
	`cargo_movement_code` TEXT NOT NULL,
	`cargo_owner_name` TEXT NOT NULL,
	`amount_etb` DECIMAL(12,2) NOT NULL,
	`fee_description` TEXT NOT NULL,
	`qr_verification_code` VARCHAR(191) NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`issued_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `government_receipts_receipt_number_unique` UNIQUE(`receipt_number`),
	CONSTRAINT `government_receipts_payment_id_unique` UNIQUE(`payment_id`),
	CONSTRAINT `government_receipts_qr_verification_code_unique` UNIQUE(`qr_verification_code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `journey_status_history` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`journey_id` INT NOT NULL,
	`previous_status` TEXT,
	`new_status` TEXT NOT NULL,
	`note` TEXT,
	`actor_uid` TEXT NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `journeys` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`journey_code` VARCHAR(191) NOT NULL,
	`vehicle_id` INT NOT NULL,
	`driver_id` INT NOT NULL,
	`origin_region_id` INT NOT NULL,
	`origin_station_id` INT,
	`destination_region_id` INT NOT NULL,
	`destination_woreda_id` INT,
	`departure_date` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`expected_arrival_date` DATETIME(3),
	`actual_arrival_date` DATETIME(3),
	`status` VARCHAR(191) DEFAULT 'REGISTERED' NOT NULL,
	`latest_location_text` TEXT,
	`latest_latitude` DOUBLE,
	`latest_longitude` DOUBLE,
	`latest_location_source` VARCHAR(191) DEFAULT 'LOCATION_UNAVAILABLE' NOT NULL,
	`latest_location_at` DATETIME(3),
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_by_uid` TEXT NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `journeys_journey_code_unique` UNIQUE(`journey_code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `loading_activity_events` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`station_id` INT,
	`loading_point_id` INT,
	`vehicle_id` INT,
	`assignment_id` INT,
	`activity_type` TEXT NOT NULL,
	`previous_status` TEXT,
	`new_status` TEXT NOT NULL,
	`note` TEXT,
	`actor_uid` TEXT NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `loading_point_details` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` VARCHAR(191) NOT NULL,
	`station_id` INT,
	`name` TEXT NOT NULL,
	`local_name` TEXT,
	`neighborhood_or_tera` TEXT,
	`city` VARCHAR(191) DEFAULT 'Addis Ababa' NOT NULL,
	`sub_city` TEXT,
	`woreda_name` TEXT,
	`kebele` TEXT,
	`region_id` INT NOT NULL,
	`zone_id` INT,
	`woreda_id` INT,
	`point_category` VARCHAR(191) DEFAULT 'LOADING_STATION' NOT NULL,
	`address` TEXT NOT NULL,
	`directions_text` TEXT,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`geometry_json` JSON,
	`public_contact_phone` TEXT,
	`public_contact_approved` TINYINT(1) DEFAULT 0 NOT NULL,
	`operating_hours_text` TEXT,
	`operating_hours_json` JSON,
	`operational_status` VARCHAR(191) DEFAULT 'UNDER_VERIFICATION' NOT NULL,
	`verification_status` VARCHAR(191) DEFAULT 'UNVERIFIED' NOT NULL,
	`is_publicly_visible` TINYINT(1) DEFAULT 0 NOT NULL,
	`merchant_instructions` TEXT,
	`responsible_officer_uid` TEXT,
	`verified_by_uid` TEXT,
	`verified_at` DATETIME(3),
	`last_status_note` TEXT,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `loading_point_details_code_unique` UNIQUE(`code`),
	CONSTRAINT `loading_point_details_station_id_unique` UNIQUE(`station_id`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `loading_stations` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` VARCHAR(191) NOT NULL,
	`name` TEXT NOT NULL,
	`region_id` INT NOT NULL,
	`zone_id` INT NOT NULL,
	`woreda_id` INT NOT NULL,
	`address` TEXT NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`status` VARCHAR(191) DEFAULT 'ACTIVE' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `loading_stations_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `map_verification_records` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`entity_type` TEXT NOT NULL,
	`entity_id` INT NOT NULL,
	`action` TEXT NOT NULL,
	`previous_state` TEXT,
	`new_state` TEXT NOT NULL,
	`field_notes` TEXT,
	`officer_uid` TEXT NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `notifications` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`recipient_uid` TEXT,
	`target_role` TEXT,
	`region_id` INT,
	`title` TEXT NOT NULL,
	`message` TEXT NOT NULL,
	`category` TEXT NOT NULL,
	`entity_code` TEXT,
	`is_read` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `payments` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`payment_reference` VARCHAR(191) NOT NULL,
	`cargo_movement_id` INT NOT NULL,
	`fee_schedule_id` INT,
	`amount_etb` DECIMAL(12,2) NOT NULL,
	`currency` VARCHAR(191) DEFAULT 'ETB' NOT NULL,
	`payment_method` TEXT NOT NULL,
	`payment_provider` TEXT NOT NULL,
	`environment_mode` VARCHAR(191) DEFAULT 'DEMO_ENVIRONMENT' NOT NULL,
	`status` VARCHAR(191) DEFAULT 'SUBMITTED' NOT NULL,
	`verification_reference` TEXT,
	`verified_by_uid` TEXT,
	`reconciled_by_uid` TEXT,
	`reconciled_at` DATETIME(3),
	`reversal_reason` TEXT,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`submitted_by_uid` TEXT NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `payments_payment_reference_unique` UNIQUE(`payment_reference`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `regions` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` VARCHAR(191) NOT NULL,
	`name_en` TEXT NOT NULL,
	`name_am` TEXT NOT NULL,
	`name_om` TEXT NOT NULL,
	`capital_city` TEXT NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`is_active` TINYINT(1) DEFAULT 1 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `regions_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `roles` (
	`code` VARCHAR(191) PRIMARY KEY NOT NULL,
	`name` TEXT NOT NULL,
	`description` TEXT NOT NULL,
	`scope_level` TEXT NOT NULL,
	`permissions` JSON NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `system_settings` (
	`key` VARCHAR(191) PRIMARY KEY NOT NULL,
	`value` JSON NOT NULL,
	`updated_by_uid` TEXT,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `transport_operators` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`name` TEXT NOT NULL,
	`license_number` VARCHAR(191) NOT NULL,
	`phone` TEXT NOT NULL,
	`region_id` INT,
	`owner_user_uid` TEXT,
	`status` VARCHAR(191) DEFAULT 'ACTIVE' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `transport_operators_license_number_unique` UNIQUE(`license_number`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `users` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`uid` VARCHAR(191) NOT NULL,
	`email` VARCHAR(191) NOT NULL,
	`full_name` TEXT NOT NULL,
	`phone` TEXT,
	`role_code` VARCHAR(191) DEFAULT 'CARGO_OWNER' NOT NULL,
	`assigned_region_id` INT,
	`assigned_zone_id` INT,
	`assigned_woreda_id` INT,
	`assigned_station_id` INT,
	`institution_name` TEXT,
	`status` VARCHAR(191) DEFAULT 'ACTIVE' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `users_uid_unique` UNIQUE(`uid`),
	CONSTRAINT `users_email_unique` UNIQUE(`email`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `vehicle_destination_assignments` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`vehicle_id` INT NOT NULL,
	`destination_id` INT NOT NULL,
	`loading_station_id` INT NOT NULL,
	`journey_id` INT,
	`truck_status` VARCHAR(191) DEFAULT 'WAITING_FOR_CARGO' NOT NULL,
	`available_capacity_kg` DECIMAL(12,2),
	`scheduled_departure_at` DATETIME(3),
	`confirmed_departure` TINYINT(1) DEFAULT 0 NOT NULL,
	`public_notes` TEXT,
	`is_publicly_visible` TINYINT(1) DEFAULT 1 NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`updated_by_uid` TEXT NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `vehicle_location_events` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`journey_id` INT NOT NULL,
	`vehicle_id` INT NOT NULL,
	`checkpoint_id` INT,
	`source_type` TEXT NOT NULL,
	`provider_name` TEXT NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`location_label` TEXT NOT NULL,
	`connectivity_mode` VARCHAR(191) DEFAULT 'ONLINE' NOT NULL,
	`recorded_at` DATETIME(3) NOT NULL,
	`created_by_uid` TEXT NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `vehicles` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`plate_number` VARCHAR(191) NOT NULL,
	`vehicle_type` TEXT NOT NULL,
	`manufacturer` TEXT NOT NULL,
	`model` TEXT NOT NULL,
	`capacity_kg` DECIMAL(12,2) NOT NULL,
	`registered_owner_name` TEXT NOT NULL,
	`operator_id` INT,
	`gps_device_id` TEXT,
	`monitoring_status` VARCHAR(191) DEFAULT 'MANUAL_CHECKPOINT_ONLY' NOT NULL,
	`registration_status` VARCHAR(191) DEFAULT 'VERIFIED' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `vehicles_plate_number_unique` UNIQUE(`plate_number`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `woredas` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`zone_id` INT NOT NULL,
	`code` VARCHAR(191) NOT NULL,
	`name_en` TEXT NOT NULL,
	`name_am` TEXT NOT NULL,
	`name_om` TEXT NOT NULL,
	`is_active` TINYINT(1) DEFAULT 1 NOT NULL,
	CONSTRAINT `woredas_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `zones` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`region_id` INT NOT NULL,
	`code` VARCHAR(191) NOT NULL,
	`name_en` TEXT NOT NULL,
	`name_am` TEXT NOT NULL,
	`name_om` TEXT NOT NULL,
	`is_active` TINYINT(1) DEFAULT 1 NOT NULL,
	CONSTRAINT `zones_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Foreign keys
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_cargo_owner_id_cargo_owners_id_fk` FOREIGN KEY (`cargo_owner_id`) REFERENCES `cargo_owners`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_cargo_category_id_cargo_categories_id_fk` FOREIGN KEY (`cargo_category_id`) REFERENCES `cargo_categories`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_loading_region_id_regions_id_fk` FOREIGN KEY (`loading_region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_loading_zone_id_zones_id_fk` FOREIGN KEY (`loading_zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_loading_woreda_id_woredas_id_fk` FOREIGN KEY (`loading_woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_loading_station_id_loading_stations_id_fk` FOREIGN KEY (`loading_station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_destination_region_id_regions_id_fk` FOREIGN KEY (`destination_region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_destination_zone_id_zones_id_fk` FOREIGN KEY (`destination_zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_destination_woreda_id_woredas_id_fk` FOREIGN KEY (`destination_woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_driver_id_drivers_id_fk` FOREIGN KEY (`driver_id`) REFERENCES `drivers`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_fee_schedule_id_fee_schedules_id_fk` FOREIGN KEY (`fee_schedule_id`) REFERENCES `fee_schedules`(`id`) ON DELETE RESTRICT;
ALTER TABLE `checkpoints` ADD CONSTRAINT `checkpoints_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `delivery_confirmations` ADD CONSTRAINT `delivery_confirmations_cargo_movement_id_cargo_movements_id_fk` FOREIGN KEY (`cargo_movement_id`) REFERENCES `cargo_movements`(`id`) ON DELETE RESTRICT;
ALTER TABLE `delivery_confirmations` ADD CONSTRAINT `delivery_confirmations_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;
ALTER TABLE `drivers` ADD CONSTRAINT `drivers_assigned_vehicle_id_vehicles_id_fk` FOREIGN KEY (`assigned_vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;
ALTER TABLE `drivers` ADD CONSTRAINT `drivers_operator_id_transport_operators_id_fk` FOREIGN KEY (`operator_id`) REFERENCES `transport_operators`(`id`) ON DELETE RESTRICT;
ALTER TABLE `fee_schedules` ADD CONSTRAINT `fee_schedules_cargo_category_id_cargo_categories_id_fk` FOREIGN KEY (`cargo_category_id`) REFERENCES `cargo_categories`(`id`) ON DELETE RESTRICT;
ALTER TABLE `fee_schedules` ADD CONSTRAINT `fee_schedules_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `freight_destinations` ADD CONSTRAINT `freight_destinations_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `freight_destinations` ADD CONSTRAINT `freight_destinations_zone_id_zones_id_fk` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;
ALTER TABLE `freight_destinations` ADD CONSTRAINT `freight_destinations_woreda_id_woredas_id_fk` FOREIGN KEY (`woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;
ALTER TABLE `government_receipts` ADD CONSTRAINT `government_receipts_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT;
ALTER TABLE `government_receipts` ADD CONSTRAINT `government_receipts_cargo_movement_id_cargo_movements_id_fk` FOREIGN KEY (`cargo_movement_id`) REFERENCES `cargo_movements`(`id`) ON DELETE RESTRICT;
ALTER TABLE `journey_status_history` ADD CONSTRAINT `journey_status_history_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_driver_id_drivers_id_fk` FOREIGN KEY (`driver_id`) REFERENCES `drivers`(`id`) ON DELETE RESTRICT;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_origin_region_id_regions_id_fk` FOREIGN KEY (`origin_region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_origin_station_id_loading_stations_id_fk` FOREIGN KEY (`origin_station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_destination_region_id_regions_id_fk` FOREIGN KEY (`destination_region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_destination_woreda_id_woredas_id_fk` FOREIGN KEY (`destination_woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_activity_events` ADD CONSTRAINT `loading_activity_events_station_id_loading_stations_id_fk` FOREIGN KEY (`station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_activity_events` ADD CONSTRAINT `loading_activity_events_loading_point_id_loading_point_details_id_fk` FOREIGN KEY (`loading_point_id`) REFERENCES `loading_point_details`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_activity_events` ADD CONSTRAINT `loading_activity_events_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_activity_events` ADD CONSTRAINT `loading_activity_events_assignment_id_vehicle_destination_assignments_id_fk` FOREIGN KEY (`assignment_id`) REFERENCES `vehicle_destination_assignments`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_point_details` ADD CONSTRAINT `loading_point_details_station_id_loading_stations_id_fk` FOREIGN KEY (`station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_point_details` ADD CONSTRAINT `loading_point_details_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_point_details` ADD CONSTRAINT `loading_point_details_zone_id_zones_id_fk` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_point_details` ADD CONSTRAINT `loading_point_details_woreda_id_woredas_id_fk` FOREIGN KEY (`woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_stations` ADD CONSTRAINT `loading_stations_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_stations` ADD CONSTRAINT `loading_stations_zone_id_zones_id_fk` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;
ALTER TABLE `loading_stations` ADD CONSTRAINT `loading_stations_woreda_id_woredas_id_fk` FOREIGN KEY (`woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;
ALTER TABLE `payments` ADD CONSTRAINT `payments_cargo_movement_id_cargo_movements_id_fk` FOREIGN KEY (`cargo_movement_id`) REFERENCES `cargo_movements`(`id`) ON DELETE RESTRICT;
ALTER TABLE `payments` ADD CONSTRAINT `payments_fee_schedule_id_fee_schedules_id_fk` FOREIGN KEY (`fee_schedule_id`) REFERENCES `fee_schedules`(`id`) ON DELETE RESTRICT;
ALTER TABLE `transport_operators` ADD CONSTRAINT `transport_operators_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;
ALTER TABLE `users` ADD CONSTRAINT `users_role_code_roles_code_fk` FOREIGN KEY (`role_code`) REFERENCES `roles`(`code`) ON DELETE RESTRICT;
ALTER TABLE `vehicle_destination_assignments` ADD CONSTRAINT `vehicle_destination_assignments_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;
ALTER TABLE `vehicle_destination_assignments` ADD CONSTRAINT `vehicle_destination_assignments_destination_id_freight_destinations_id_fk` FOREIGN KEY (`destination_id`) REFERENCES `freight_destinations`(`id`) ON DELETE RESTRICT;
ALTER TABLE `vehicle_destination_assignments` ADD CONSTRAINT `vehicle_destination_assignments_loading_station_id_loading_stations_id_fk` FOREIGN KEY (`loading_station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;
ALTER TABLE `vehicle_destination_assignments` ADD CONSTRAINT `vehicle_destination_assignments_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;
ALTER TABLE `vehicle_location_events` ADD CONSTRAINT `vehicle_location_events_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;
ALTER TABLE `vehicle_location_events` ADD CONSTRAINT `vehicle_location_events_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;
ALTER TABLE `vehicle_location_events` ADD CONSTRAINT `vehicle_location_events_checkpoint_id_checkpoints_id_fk` FOREIGN KEY (`checkpoint_id`) REFERENCES `checkpoints`(`id`) ON DELETE RESTRICT;
ALTER TABLE `vehicles` ADD CONSTRAINT `vehicles_operator_id_transport_operators_id_fk` FOREIGN KEY (`operator_id`) REFERENCES `transport_operators`(`id`) ON DELETE RESTRICT;
ALTER TABLE `woredas` ADD CONSTRAINT `woredas_zone_id_zones_id_fk` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;
ALTER TABLE `zones` ADD CONSTRAINT `zones_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;

-- Secondary indexes
CREATE INDEX `audit_entity_idx` ON `audit_logs`  (`entity_type`,`entity_id`);
CREATE INDEX `audit_time_idx` ON `audit_logs`  (`created_at`);
CREATE INDEX `cargo_journey_idx` ON `cargo_movements`  (`journey_id`);
CREATE INDEX `cargo_region_idx` ON `cargo_movements`  (`loading_region_id`);
CREATE INDEX `cargo_zone_idx` ON `cargo_movements`  (`loading_zone_id`);
CREATE INDEX `cargo_station_idx` ON `cargo_movements`  (`loading_station_id`);
CREATE INDEX `cargo_duplicate_idx` ON `cargo_movements`  (`duplicate_signature`);
CREATE INDEX `freight_dest_region_idx` ON `freight_destinations`  (`region_id`);
CREATE INDEX `freight_dest_verif_idx` ON `freight_destinations`  (`verification_status`);
CREATE INDEX `journeys_vehicle_idx` ON `journeys`  (`vehicle_id`);
CREATE INDEX `journeys_status_idx` ON `journeys`  (`status`);
CREATE INDEX `lpd_region_idx` ON `loading_point_details`  (`region_id`);
CREATE INDEX `lpd_category_idx` ON `loading_point_details`  (`point_category`);
CREATE INDEX `lpd_visibility_idx` ON `loading_point_details`  (`verification_status`,`is_publicly_visible`);
CREATE INDEX `payments_cargo_idx` ON `payments`  (`cargo_movement_id`);
CREATE INDEX `payments_status_idx` ON `payments`  (`status`);
CREATE INDEX `users_role_idx` ON `users`  (`role_code`);
CREATE INDEX `users_region_idx` ON `users`  (`assigned_region_id`);
CREATE INDEX `vda_dest_idx` ON `vehicle_destination_assignments`  (`destination_id`);
CREATE INDEX `vda_station_idx` ON `vehicle_destination_assignments`  (`loading_station_id`);
CREATE INDEX `vda_vehicle_idx` ON `vehicle_destination_assignments`  (`vehicle_id`);
CREATE UNIQUE INDEX `vda_veh_dest_stn_idx` ON `vehicle_destination_assignments`  (`vehicle_id`,`destination_id`,`loading_station_id`);
CREATE INDEX `location_journey_idx` ON `vehicle_location_events`  (`journey_id`,`recorded_at`);

SET FOREIGN_KEY_CHECKS=1;
