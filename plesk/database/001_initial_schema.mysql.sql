-- ETHIO CARGO CONTROL MySQL schema draft
-- Generated from drizzle/0000_early_proudstar.sql on the isolated Plesk migration branch.
-- Target: MySQL 8.0+ / InnoDB / utf8mb4.
-- REVIEW REQUIRED: run only in ethio_cargo_testing first. Never execute against Render or production.
-- Conversion notes:
--   PostgreSQL serial -> MySQL INT AUTO_INCREMENT
--   PostgreSQL timestamp -> DATETIME(3)
--   PostgreSQL numeric -> DECIMAL
--   PostgreSQL jsonb -> JSON
-- Validate MySQL version, index lengths, FK types, defaults and all constraints before use.
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS=0;

CREATE TABLE `approval_requests` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`request_type` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`payload` JSON NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`requested_by_uid` text NOT NULL,
	`reviewed_by_uid` text,
	`review_note` text,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`reviewed_at` DATETIME(3)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `audit_logs` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`correlation_id` text NOT NULL,
	`actor_uid` text NOT NULL,
	`actor_email` text,
	`actor_role` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`previous_value` JSON,
	`new_value` JSON,
	`reason` text,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `cargo_categories` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name_en` text NOT NULL,
	`name_am` text NOT NULL,
	`name_om` text NOT NULL,
	`description` text,
	`is_active` TINYINT(1) DEFAULT 1 NOT NULL,
	CONSTRAINT `cargo_categories_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `cargo_movements` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`cargo_movement_id` text NOT NULL,
	`cargo_owner_id` INT NOT NULL,
	`cargo_category_id` INT NOT NULL,
	`description` text NOT NULL,
	`quantity` DECIMAL(12,2) NOT NULL,
	`weight_kg` DECIMAL(12,2) NOT NULL,
	`measurement_unit` text DEFAULT 'KG' NOT NULL,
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
	`registration_status` text DEFAULT 'DRAFT' NOT NULL,
	`applicable_fee_etb` DECIMAL(12,2) DEFAULT '0' NOT NULL,
	`fee_schedule_id` INT,
	`fee_calculation_breakdown` JSON,
	`payment_status` text DEFAULT 'PENDING' NOT NULL,
	`qr_token` text NOT NULL,
	`duplicate_signature` text,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`registered_by_uid` text NOT NULL,
	`verified_by_uid` text,
	`approved_by_uid` text,
	`correction_reason` text,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `cargo_movements_cargo_movement_id_unique` UNIQUE(`cargo_movement_id`),
	CONSTRAINT `cargo_movements_qr_token_unique` UNIQUE(`qr_token`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `cargo_owners` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`full_name_or_business` text NOT NULL,
	`phone` text NOT NULL,
	`business_id_number` text,
	`owner_user_uid` text,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `checkpoints` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`corridor_name` text NOT NULL,
	`region_id` INT NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	CONSTRAINT `checkpoints_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `delivery_confirmations` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`cargo_movement_id` INT NOT NULL,
	`journey_id` INT NOT NULL,
	`confirmed_by_uid` text NOT NULL,
	`recipient_name` text NOT NULL,
	`condition_note` text,
	`confirmed_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `delivery_confirmations_cargo_movement_id_unique` UNIQUE(`cargo_movement_id`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `drivers` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`full_name` text NOT NULL,
	`phone` text NOT NULL,
	`license_reference` text NOT NULL,
	`assigned_vehicle_id` INT,
	`operator_id` INT,
	`driver_user_uid` text,
	`employment_relation` text DEFAULT 'EMPLOYED' NOT NULL,
	`verification_status` text DEFAULT 'VERIFIED' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `drivers_license_reference_unique` UNIQUE(`license_reference`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `fee_schedules` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`title` text NOT NULL,
	`fee_type` text DEFAULT 'GOV_REGISTRATION_FEE' NOT NULL,
	`calculation_method` text NOT NULL,
	`rate_etb` DECIMAL(12,2) DEFAULT '0' NOT NULL,
	`cargo_category_id` INT,
	`region_id` INT,
	`approval_reference` text NOT NULL,
	`authorized_institution` text NOT NULL,
	`legal_basis_note` text NOT NULL,
	`effective_from` DATETIME(3) NOT NULL,
	`effective_to` DATETIME(3),
	`approval_status` text DEFAULT 'DRAFT' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 1 NOT NULL,
	`created_by_uid` text NOT NULL,
	`approved_by_uid` text,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `fee_schedules_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `freight_destinations` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`slug` text NOT NULL,
	`name_en` text NOT NULL,
	`name_am` text NOT NULL,
	`name_om` text NOT NULL,
	`region_id` INT NOT NULL,
	`zone_id` INT,
	`woreda_id` INT,
	`corridor_name` text NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`verification_status` text DEFAULT 'AWAITING_VERIFICATION' NOT NULL,
	`is_publicly_visible` TINYINT(1) DEFAULT 1 NOT NULL,
	`operational_notes` text,
	`verified_by_uid` text,
	`verified_at` DATETIME(3),
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `freight_destinations_code_unique` UNIQUE(`code`),
	CONSTRAINT `freight_destinations_slug_unique` UNIQUE(`slug`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `government_receipts` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`receipt_number` text NOT NULL,
	`payment_id` INT NOT NULL,
	`cargo_movement_id` INT NOT NULL,
	`cargo_movement_code` text NOT NULL,
	`cargo_owner_name` text NOT NULL,
	`amount_etb` DECIMAL(12,2) NOT NULL,
	`fee_description` text NOT NULL,
	`qr_verification_code` text NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`issued_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `government_receipts_receipt_number_unique` UNIQUE(`receipt_number`),
	CONSTRAINT `government_receipts_payment_id_unique` UNIQUE(`payment_id`),
	CONSTRAINT `government_receipts_qr_verification_code_unique` UNIQUE(`qr_verification_code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `journey_status_history` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`journey_id` INT NOT NULL,
	`previous_status` text,
	`new_status` text NOT NULL,
	`note` text,
	`actor_uid` text NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `journeys` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`journey_code` text NOT NULL,
	`vehicle_id` INT NOT NULL,
	`driver_id` INT NOT NULL,
	`origin_region_id` INT NOT NULL,
	`origin_station_id` INT,
	`destination_region_id` INT NOT NULL,
	`destination_woreda_id` INT,
	`departure_date` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`expected_arrival_date` DATETIME(3),
	`actual_arrival_date` DATETIME(3),
	`status` text DEFAULT 'REGISTERED' NOT NULL,
	`latest_location_text` text,
	`latest_latitude` DOUBLE,
	`latest_longitude` DOUBLE,
	`latest_location_source` text DEFAULT 'LOCATION_UNAVAILABLE' NOT NULL,
	`latest_location_at` DATETIME(3),
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_by_uid` text NOT NULL,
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
	`activity_type` text NOT NULL,
	`previous_status` text,
	`new_status` text NOT NULL,
	`note` text,
	`actor_uid` text NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `loading_point_details` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`station_id` INT,
	`name` text NOT NULL,
	`local_name` text,
	`neighborhood_or_tera` text,
	`city` text DEFAULT 'Addis Ababa' NOT NULL,
	`sub_city` text,
	`woreda_name` text,
	`kebele` text,
	`region_id` INT NOT NULL,
	`zone_id` INT,
	`woreda_id` INT,
	`point_category` text DEFAULT 'LOADING_STATION' NOT NULL,
	`address` text NOT NULL,
	`directions_text` text,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`geometry_json` JSON,
	`public_contact_phone` text,
	`public_contact_approved` TINYINT(1) DEFAULT 0 NOT NULL,
	`operating_hours_text` text,
	`operating_hours_json` JSON,
	`operational_status` text DEFAULT 'UNDER_VERIFICATION' NOT NULL,
	`verification_status` text DEFAULT 'UNVERIFIED' NOT NULL,
	`is_publicly_visible` TINYINT(1) DEFAULT 0 NOT NULL,
	`merchant_instructions` text,
	`responsible_officer_uid` text,
	`verified_by_uid` text,
	`verified_at` DATETIME(3),
	`last_status_note` text,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `loading_point_details_code_unique` UNIQUE(`code`),
	CONSTRAINT `loading_point_details_station_id_unique` UNIQUE(`station_id`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `loading_stations` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`region_id` INT NOT NULL,
	`zone_id` INT NOT NULL,
	`woreda_id` INT NOT NULL,
	`address` text NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `loading_stations_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `map_verification_records` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` INT NOT NULL,
	`action` text NOT NULL,
	`previous_state` text,
	`new_state` text NOT NULL,
	`field_notes` text,
	`officer_uid` text NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `notifications` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`recipient_uid` text,
	`target_role` text,
	`region_id` INT,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`category` text NOT NULL,
	`entity_code` text,
	`is_read` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `payments` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`payment_reference` text NOT NULL,
	`cargo_movement_id` INT NOT NULL,
	`fee_schedule_id` INT,
	`amount_etb` DECIMAL(12,2) NOT NULL,
	`currency` text DEFAULT 'ETB' NOT NULL,
	`payment_method` text NOT NULL,
	`payment_provider` text NOT NULL,
	`environment_mode` text DEFAULT 'DEMO_ENVIRONMENT' NOT NULL,
	`status` text DEFAULT 'SUBMITTED' NOT NULL,
	`verification_reference` text,
	`verified_by_uid` text,
	`reconciled_by_uid` text,
	`reconciled_at` DATETIME(3),
	`reversal_reason` text,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`submitted_by_uid` text NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `payments_payment_reference_unique` UNIQUE(`payment_reference`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `regions` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name_en` text NOT NULL,
	`name_am` text NOT NULL,
	`name_om` text NOT NULL,
	`capital_city` text NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`is_active` TINYINT(1) DEFAULT 1 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `regions_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `roles` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`scope_level` text NOT NULL,
	`permissions` JSON NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `system_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` JSON NOT NULL,
	`updated_by_uid` text,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `transport_operators` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`license_number` text NOT NULL,
	`phone` text NOT NULL,
	`region_id` INT,
	`owner_user_uid` text,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `transport_operators_license_number_unique` UNIQUE(`license_number`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `users` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`uid` text NOT NULL,
	`email` text NOT NULL,
	`full_name` text NOT NULL,
	`phone` text,
	`role_code` text DEFAULT 'CARGO_OWNER' NOT NULL,
	`assigned_region_id` INT,
	`assigned_zone_id` INT,
	`assigned_woreda_id` INT,
	`assigned_station_id` INT,
	`institution_name` text,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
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
	`truck_status` text DEFAULT 'WAITING_FOR_CARGO' NOT NULL,
	`available_capacity_kg` DECIMAL(12,2),
	`scheduled_departure_at` DATETIME(3),
	`confirmed_departure` TINYINT(1) DEFAULT 0 NOT NULL,
	`public_notes` text,
	`is_publicly_visible` TINYINT(1) DEFAULT 1 NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`updated_by_uid` text NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	`updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `vehicle_location_events` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`journey_id` INT NOT NULL,
	`vehicle_id` INT NOT NULL,
	`checkpoint_id` INT,
	`source_type` text NOT NULL,
	`provider_name` text NOT NULL,
	`latitude` DOUBLE NOT NULL,
	`longitude` DOUBLE NOT NULL,
	`location_label` text NOT NULL,
	`connectivity_mode` text DEFAULT 'ONLINE' NOT NULL,
	`recorded_at` DATETIME(3) NOT NULL,
	`created_by_uid` text NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `vehicles` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`plate_number` text NOT NULL,
	`vehicle_type` text NOT NULL,
	`manufacturer` text NOT NULL,
	`model` text NOT NULL,
	`capacity_kg` DECIMAL(12,2) NOT NULL,
	`registered_owner_name` text NOT NULL,
	`operator_id` INT,
	`gps_device_id` text,
	`monitoring_status` text DEFAULT 'MANUAL_CHECKPOINT_ONLY' NOT NULL,
	`registration_status` text DEFAULT 'VERIFIED' NOT NULL,
	`is_demo` TINYINT(1) DEFAULT 0 NOT NULL,
	`created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT `vehicles_plate_number_unique` UNIQUE(`plate_number`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `woredas` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`zone_id` INT NOT NULL,
	`code` text NOT NULL,
	`name_en` text NOT NULL,
	`name_am` text NOT NULL,
	`name_om` text NOT NULL,
	`is_active` TINYINT(1) DEFAULT 1 NOT NULL,
	CONSTRAINT `woredas_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `zones` (
	`id` INT AUTO_INCREMENT PRIMARY KEY NOT NULL,
	`region_id` INT NOT NULL,
	`code` text NOT NULL,
	`name_en` text NOT NULL,
	`name_am` text NOT NULL,
	`name_om` text NOT NULL,
	`is_active` TINYINT(1) DEFAULT 1 NOT NULL,
	CONSTRAINT `zones_code_unique` UNIQUE(`code`)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Foreign keys (added after all tables exist)
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_cargo_owner_id_cargo_owners_id_fk` FOREIGN KEY (`cargo_owner_id`) REFERENCES `cargo_owners`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_cargo_category_id_cargo_categories_id_fk` FOREIGN KEY (`cargo_category_id`) REFERENCES `cargo_categories`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_loading_region_id_regions_id_fk` FOREIGN KEY (`loading_region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_loading_zone_id_zones_id_fk` FOREIGN KEY (`loading_zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_loading_woreda_id_woredas_id_fk` FOREIGN KEY (`loading_woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_loading_station_id_loading_stations_id_fk` FOREIGN KEY (`loading_station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_destination_region_id_regions_id_fk` FOREIGN KEY (`destination_region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_destination_zone_id_zones_id_fk` FOREIGN KEY (`destination_zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_destination_woreda_id_woredas_id_fk` FOREIGN KEY (`destination_woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_driver_id_drivers_id_fk` FOREIGN KEY (`driver_id`) REFERENCES `drivers`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `cargo_movements` ADD CONSTRAINT `cargo_movements_fee_schedule_id_fee_schedules_id_fk` FOREIGN KEY (`fee_schedule_id`) REFERENCES `fee_schedules`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `checkpoints` ADD CONSTRAINT `checkpoints_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `delivery_confirmations` ADD CONSTRAINT `delivery_confirmations_cargo_movement_id_cargo_movements_id_fk` FOREIGN KEY (`cargo_movement_id`) REFERENCES `cargo_movements`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `delivery_confirmations` ADD CONSTRAINT `delivery_confirmations_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `drivers` ADD CONSTRAINT `drivers_assigned_vehicle_id_vehicles_id_fk` FOREIGN KEY (`assigned_vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `drivers` ADD CONSTRAINT `drivers_operator_id_transport_operators_id_fk` FOREIGN KEY (`operator_id`) REFERENCES `transport_operators`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `fee_schedules` ADD CONSTRAINT `fee_schedules_cargo_category_id_cargo_categories_id_fk` FOREIGN KEY (`cargo_category_id`) REFERENCES `cargo_categories`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `fee_schedules` ADD CONSTRAINT `fee_schedules_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `freight_destinations` ADD CONSTRAINT `freight_destinations_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `freight_destinations` ADD CONSTRAINT `freight_destinations_zone_id_zones_id_fk` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `freight_destinations` ADD CONSTRAINT `freight_destinations_woreda_id_woredas_id_fk` FOREIGN KEY (`woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `government_receipts` ADD CONSTRAINT `government_receipts_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `government_receipts` ADD CONSTRAINT `government_receipts_cargo_movement_id_cargo_movements_id_fk` FOREIGN KEY (`cargo_movement_id`) REFERENCES `cargo_movements`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `journey_status_history` ADD CONSTRAINT `journey_status_history_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_driver_id_drivers_id_fk` FOREIGN KEY (`driver_id`) REFERENCES `drivers`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_origin_region_id_regions_id_fk` FOREIGN KEY (`origin_region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_origin_station_id_loading_stations_id_fk` FOREIGN KEY (`origin_station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_destination_region_id_regions_id_fk` FOREIGN KEY (`destination_region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `journeys` ADD CONSTRAINT `journeys_destination_woreda_id_woredas_id_fk` FOREIGN KEY (`destination_woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_activity_events` ADD CONSTRAINT `loading_activity_events_station_id_loading_stations_id_fk` FOREIGN KEY (`station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_activity_events` ADD CONSTRAINT `loading_activity_events_loading_point_id_loading_point_details_id_fk` FOREIGN KEY (`loading_point_id`) REFERENCES `loading_point_details`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_activity_events` ADD CONSTRAINT `loading_activity_events_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_activity_events` ADD CONSTRAINT `loading_activity_events_assignment_id_vehicle_destination_assignments_id_fk` FOREIGN KEY (`assignment_id`) REFERENCES `vehicle_destination_assignments`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_point_details` ADD CONSTRAINT `loading_point_details_station_id_loading_stations_id_fk` FOREIGN KEY (`station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_point_details` ADD CONSTRAINT `loading_point_details_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_point_details` ADD CONSTRAINT `loading_point_details_zone_id_zones_id_fk` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_point_details` ADD CONSTRAINT `loading_point_details_woreda_id_woredas_id_fk` FOREIGN KEY (`woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_stations` ADD CONSTRAINT `loading_stations_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_stations` ADD CONSTRAINT `loading_stations_zone_id_zones_id_fk` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `loading_stations` ADD CONSTRAINT `loading_stations_woreda_id_woredas_id_fk` FOREIGN KEY (`woreda_id`) REFERENCES `woredas`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `payments` ADD CONSTRAINT `payments_cargo_movement_id_cargo_movements_id_fk` FOREIGN KEY (`cargo_movement_id`) REFERENCES `cargo_movements`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `payments` ADD CONSTRAINT `payments_fee_schedule_id_fee_schedules_id_fk` FOREIGN KEY (`fee_schedule_id`) REFERENCES `fee_schedules`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `transport_operators` ADD CONSTRAINT `transport_operators_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `users` ADD CONSTRAINT `users_role_code_roles_code_fk` FOREIGN KEY (`role_code`) REFERENCES `roles`(`code`) ON DELETE RESTRICT;;
ALTER TABLE `vehicle_destination_assignments` ADD CONSTRAINT `vehicle_destination_assignments_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `vehicle_destination_assignments` ADD CONSTRAINT `vehicle_destination_assignments_destination_id_freight_destinations_id_fk` FOREIGN KEY (`destination_id`) REFERENCES `freight_destinations`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `vehicle_destination_assignments` ADD CONSTRAINT `vehicle_destination_assignments_loading_station_id_loading_stations_id_fk` FOREIGN KEY (`loading_station_id`) REFERENCES `loading_stations`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `vehicle_destination_assignments` ADD CONSTRAINT `vehicle_destination_assignments_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `vehicle_location_events` ADD CONSTRAINT `vehicle_location_events_journey_id_journeys_id_fk` FOREIGN KEY (`journey_id`) REFERENCES `journeys`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `vehicle_location_events` ADD CONSTRAINT `vehicle_location_events_vehicle_id_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `vehicle_location_events` ADD CONSTRAINT `vehicle_location_events_checkpoint_id_checkpoints_id_fk` FOREIGN KEY (`checkpoint_id`) REFERENCES `checkpoints`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `vehicles` ADD CONSTRAINT `vehicles_operator_id_transport_operators_id_fk` FOREIGN KEY (`operator_id`) REFERENCES `transport_operators`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `woredas` ADD CONSTRAINT `woredas_zone_id_zones_id_fk` FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON DELETE RESTRICT;;
ALTER TABLE `zones` ADD CONSTRAINT `zones_region_id_regions_id_fk` FOREIGN KEY (`region_id`) REFERENCES `regions`(`id`) ON DELETE RESTRICT;;

-- Secondary indexes
CREATE INDEX `audit_entity_idx` ON `audit_logs`  (`entity_type`,`entity_id`);;
CREATE INDEX `audit_time_idx` ON `audit_logs`  (`created_at`);;
CREATE INDEX `cargo_journey_idx` ON `cargo_movements`  (`journey_id`);;
CREATE INDEX `cargo_region_idx` ON `cargo_movements`  (`loading_region_id`);;
CREATE INDEX `cargo_zone_idx` ON `cargo_movements`  (`loading_zone_id`);;
CREATE INDEX `cargo_station_idx` ON `cargo_movements`  (`loading_station_id`);;
CREATE INDEX `cargo_duplicate_idx` ON `cargo_movements`  (`duplicate_signature`);;
CREATE INDEX `freight_dest_region_idx` ON `freight_destinations`  (`region_id`);;
CREATE INDEX `freight_dest_verif_idx` ON `freight_destinations`  (`verification_status`);;
CREATE INDEX `journeys_vehicle_idx` ON `journeys`  (`vehicle_id`);;
CREATE INDEX `journeys_status_idx` ON `journeys`  (`status`);;
CREATE INDEX `lpd_region_idx` ON `loading_point_details`  (`region_id`);;
CREATE INDEX `lpd_category_idx` ON `loading_point_details`  (`point_category`);;
CREATE INDEX `lpd_visibility_idx` ON `loading_point_details`  (`verification_status`,`is_publicly_visible`);;
CREATE INDEX `payments_cargo_idx` ON `payments`  (`cargo_movement_id`);;
CREATE INDEX `payments_status_idx` ON `payments`  (`status`);;
CREATE INDEX `users_role_idx` ON `users`  (`role_code`);;
CREATE INDEX `users_region_idx` ON `users`  (`assigned_region_id`);;
CREATE INDEX `vda_dest_idx` ON `vehicle_destination_assignments`  (`destination_id`);;
CREATE INDEX `vda_station_idx` ON `vehicle_destination_assignments`  (`loading_station_id`);;
CREATE INDEX `vda_vehicle_idx` ON `vehicle_destination_assignments`  (`vehicle_id`);;
CREATE UNIQUE INDEX `vda_veh_dest_stn_idx` ON `vehicle_destination_assignments`  (`vehicle_id`,`destination_id`,`loading_station_id`);;
CREATE INDEX `location_journey_idx` ON `vehicle_location_events`  (`journey_id`,`recorded_at`);;

SET FOREIGN_KEY_CHECKS=1;
