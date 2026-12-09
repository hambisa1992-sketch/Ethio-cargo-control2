CREATE TABLE "approval_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_type" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"requested_by_uid" text NOT NULL,
	"reviewed_by_uid" text,
	"review_note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"reviewed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"correlation_id" text NOT NULL,
	"actor_uid" text NOT NULL,
	"actor_email" text,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"previous_value" jsonb,
	"new_value" jsonb,
	"reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cargo_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name_en" text NOT NULL,
	"name_am" text NOT NULL,
	"name_om" text NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "cargo_categories_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "cargo_movements" (
	"id" serial PRIMARY KEY NOT NULL,
	"cargo_movement_id" text NOT NULL,
	"cargo_owner_id" integer NOT NULL,
	"cargo_category_id" integer NOT NULL,
	"description" text NOT NULL,
	"quantity" numeric(12, 2) NOT NULL,
	"weight_kg" numeric(12, 2) NOT NULL,
	"measurement_unit" text DEFAULT 'KG' NOT NULL,
	"package_count" integer DEFAULT 1 NOT NULL,
	"declared_value_etb" numeric(14, 2),
	"loading_region_id" integer NOT NULL,
	"loading_zone_id" integer NOT NULL,
	"loading_woreda_id" integer NOT NULL,
	"loading_station_id" integer NOT NULL,
	"destination_region_id" integer NOT NULL,
	"destination_zone_id" integer,
	"destination_woreda_id" integer,
	"vehicle_id" integer NOT NULL,
	"driver_id" integer NOT NULL,
	"journey_id" integer,
	"registration_status" text DEFAULT 'DRAFT' NOT NULL,
	"applicable_fee_etb" numeric(12, 2) DEFAULT '0' NOT NULL,
	"fee_schedule_id" integer,
	"fee_calculation_breakdown" jsonb,
	"payment_status" text DEFAULT 'PENDING' NOT NULL,
	"qr_token" text NOT NULL,
	"duplicate_signature" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"registered_by_uid" text NOT NULL,
	"verified_by_uid" text,
	"approved_by_uid" text,
	"correction_reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "cargo_movements_cargo_movement_id_unique" UNIQUE("cargo_movement_id"),
	CONSTRAINT "cargo_movements_qr_token_unique" UNIQUE("qr_token")
);
--> statement-breakpoint
CREATE TABLE "cargo_owners" (
	"id" serial PRIMARY KEY NOT NULL,
	"full_name_or_business" text NOT NULL,
	"phone" text NOT NULL,
	"business_id_number" text,
	"owner_user_uid" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checkpoints" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"corridor_name" text NOT NULL,
	"region_id" integer NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	CONSTRAINT "checkpoints_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "delivery_confirmations" (
	"id" serial PRIMARY KEY NOT NULL,
	"cargo_movement_id" integer NOT NULL,
	"journey_id" integer NOT NULL,
	"confirmed_by_uid" text NOT NULL,
	"recipient_name" text NOT NULL,
	"condition_note" text,
	"confirmed_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_confirmations_cargo_movement_id_unique" UNIQUE("cargo_movement_id")
);
--> statement-breakpoint
CREATE TABLE "drivers" (
	"id" serial PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"phone" text NOT NULL,
	"license_reference" text NOT NULL,
	"assigned_vehicle_id" integer,
	"operator_id" integer,
	"driver_user_uid" text,
	"employment_relation" text DEFAULT 'EMPLOYED' NOT NULL,
	"verification_status" text DEFAULT 'VERIFIED' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "drivers_license_reference_unique" UNIQUE("license_reference")
);
--> statement-breakpoint
CREATE TABLE "fee_schedules" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"fee_type" text DEFAULT 'GOV_REGISTRATION_FEE' NOT NULL,
	"calculation_method" text NOT NULL,
	"rate_etb" numeric(12, 2) DEFAULT '0' NOT NULL,
	"cargo_category_id" integer,
	"region_id" integer,
	"approval_reference" text NOT NULL,
	"authorized_institution" text NOT NULL,
	"legal_basis_note" text NOT NULL,
	"effective_from" timestamp NOT NULL,
	"effective_to" timestamp,
	"approval_status" text DEFAULT 'DRAFT' NOT NULL,
	"is_demo" boolean DEFAULT true NOT NULL,
	"created_by_uid" text NOT NULL,
	"approved_by_uid" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "fee_schedules_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "freight_destinations" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"slug" text NOT NULL,
	"name_en" text NOT NULL,
	"name_am" text NOT NULL,
	"name_om" text NOT NULL,
	"region_id" integer NOT NULL,
	"zone_id" integer,
	"woreda_id" integer,
	"corridor_name" text NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"verification_status" text DEFAULT 'AWAITING_VERIFICATION' NOT NULL,
	"is_publicly_visible" boolean DEFAULT true NOT NULL,
	"operational_notes" text,
	"verified_by_uid" text,
	"verified_at" timestamp,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "freight_destinations_code_unique" UNIQUE("code"),
	CONSTRAINT "freight_destinations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "government_receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"receipt_number" text NOT NULL,
	"payment_id" integer NOT NULL,
	"cargo_movement_id" integer NOT NULL,
	"cargo_movement_code" text NOT NULL,
	"cargo_owner_name" text NOT NULL,
	"amount_etb" numeric(12, 2) NOT NULL,
	"fee_description" text NOT NULL,
	"qr_verification_code" text NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"issued_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "government_receipts_receipt_number_unique" UNIQUE("receipt_number"),
	CONSTRAINT "government_receipts_payment_id_unique" UNIQUE("payment_id"),
	CONSTRAINT "government_receipts_qr_verification_code_unique" UNIQUE("qr_verification_code")
);
--> statement-breakpoint
CREATE TABLE "journey_status_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"journey_id" integer NOT NULL,
	"previous_status" text,
	"new_status" text NOT NULL,
	"note" text,
	"actor_uid" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journeys" (
	"id" serial PRIMARY KEY NOT NULL,
	"journey_code" text NOT NULL,
	"vehicle_id" integer NOT NULL,
	"driver_id" integer NOT NULL,
	"origin_region_id" integer NOT NULL,
	"origin_station_id" integer,
	"destination_region_id" integer NOT NULL,
	"destination_woreda_id" integer,
	"departure_date" timestamp DEFAULT now() NOT NULL,
	"expected_arrival_date" timestamp,
	"actual_arrival_date" timestamp,
	"status" text DEFAULT 'REGISTERED' NOT NULL,
	"latest_location_text" text,
	"latest_latitude" double precision,
	"latest_longitude" double precision,
	"latest_location_source" text DEFAULT 'LOCATION_UNAVAILABLE' NOT NULL,
	"latest_location_at" timestamp,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_by_uid" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "journeys_journey_code_unique" UNIQUE("journey_code")
);
--> statement-breakpoint
CREATE TABLE "loading_activity_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"station_id" integer,
	"loading_point_id" integer,
	"vehicle_id" integer,
	"assignment_id" integer,
	"activity_type" text NOT NULL,
	"previous_status" text,
	"new_status" text NOT NULL,
	"note" text,
	"actor_uid" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loading_point_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"station_id" integer,
	"name" text NOT NULL,
	"local_name" text,
	"neighborhood_or_tera" text,
	"city" text DEFAULT 'Addis Ababa' NOT NULL,
	"sub_city" text,
	"woreda_name" text,
	"kebele" text,
	"region_id" integer NOT NULL,
	"zone_id" integer,
	"woreda_id" integer,
	"point_category" text DEFAULT 'LOADING_STATION' NOT NULL,
	"address" text NOT NULL,
	"directions_text" text,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"geometry_json" jsonb,
	"public_contact_phone" text,
	"public_contact_approved" boolean DEFAULT false NOT NULL,
	"operating_hours_text" text,
	"operating_hours_json" jsonb,
	"operational_status" text DEFAULT 'UNDER_VERIFICATION' NOT NULL,
	"verification_status" text DEFAULT 'UNVERIFIED' NOT NULL,
	"is_publicly_visible" boolean DEFAULT false NOT NULL,
	"merchant_instructions" text,
	"responsible_officer_uid" text,
	"verified_by_uid" text,
	"verified_at" timestamp,
	"last_status_note" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "loading_point_details_code_unique" UNIQUE("code"),
	CONSTRAINT "loading_point_details_station_id_unique" UNIQUE("station_id")
);
--> statement-breakpoint
CREATE TABLE "loading_stations" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"region_id" integer NOT NULL,
	"zone_id" integer NOT NULL,
	"woreda_id" integer NOT NULL,
	"address" text NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "loading_stations_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "map_verification_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" integer NOT NULL,
	"action" text NOT NULL,
	"previous_state" text,
	"new_state" text NOT NULL,
	"field_notes" text,
	"officer_uid" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipient_uid" text,
	"target_role" text,
	"region_id" integer,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"category" text NOT NULL,
	"entity_code" text,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"payment_reference" text NOT NULL,
	"cargo_movement_id" integer NOT NULL,
	"fee_schedule_id" integer,
	"amount_etb" numeric(12, 2) NOT NULL,
	"currency" text DEFAULT 'ETB' NOT NULL,
	"payment_method" text NOT NULL,
	"payment_provider" text NOT NULL,
	"environment_mode" text DEFAULT 'DEMO_ENVIRONMENT' NOT NULL,
	"status" text DEFAULT 'SUBMITTED' NOT NULL,
	"verification_reference" text,
	"verified_by_uid" text,
	"reconciled_by_uid" text,
	"reconciled_at" timestamp,
	"reversal_reason" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"submitted_by_uid" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "payments_payment_reference_unique" UNIQUE("payment_reference")
);
--> statement-breakpoint
CREATE TABLE "regions" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name_en" text NOT NULL,
	"name_am" text NOT NULL,
	"name_om" text NOT NULL,
	"capital_city" text NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "regions_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"scope_level" text NOT NULL,
	"permissions" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "system_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by_uid" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transport_operators" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"license_number" text NOT NULL,
	"phone" text NOT NULL,
	"region_id" integer,
	"owner_user_uid" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "transport_operators_license_number_unique" UNIQUE("license_number")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"phone" text,
	"role_code" text DEFAULT 'CARGO_OWNER' NOT NULL,
	"assigned_region_id" integer,
	"assigned_zone_id" integer,
	"assigned_woreda_id" integer,
	"assigned_station_id" integer,
	"institution_name" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "vehicle_destination_assignments" (
	"id" serial PRIMARY KEY NOT NULL,
	"vehicle_id" integer NOT NULL,
	"destination_id" integer NOT NULL,
	"loading_station_id" integer NOT NULL,
	"journey_id" integer,
	"truck_status" text DEFAULT 'WAITING_FOR_CARGO' NOT NULL,
	"available_capacity_kg" numeric(12, 2),
	"scheduled_departure_at" timestamp,
	"confirmed_departure" boolean DEFAULT false NOT NULL,
	"public_notes" text,
	"is_publicly_visible" boolean DEFAULT true NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"updated_by_uid" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicle_location_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"journey_id" integer NOT NULL,
	"vehicle_id" integer NOT NULL,
	"checkpoint_id" integer,
	"source_type" text NOT NULL,
	"provider_name" text NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"location_label" text NOT NULL,
	"connectivity_mode" text DEFAULT 'ONLINE' NOT NULL,
	"recorded_at" timestamp NOT NULL,
	"created_by_uid" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" serial PRIMARY KEY NOT NULL,
	"plate_number" text NOT NULL,
	"vehicle_type" text NOT NULL,
	"manufacturer" text NOT NULL,
	"model" text NOT NULL,
	"capacity_kg" numeric(12, 2) NOT NULL,
	"registered_owner_name" text NOT NULL,
	"operator_id" integer,
	"gps_device_id" text,
	"monitoring_status" text DEFAULT 'MANUAL_CHECKPOINT_ONLY' NOT NULL,
	"registration_status" text DEFAULT 'VERIFIED' NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "vehicles_plate_number_unique" UNIQUE("plate_number")
);
--> statement-breakpoint
CREATE TABLE "woredas" (
	"id" serial PRIMARY KEY NOT NULL,
	"zone_id" integer NOT NULL,
	"code" text NOT NULL,
	"name_en" text NOT NULL,
	"name_am" text NOT NULL,
	"name_om" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "woredas_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "zones" (
	"id" serial PRIMARY KEY NOT NULL,
	"region_id" integer NOT NULL,
	"code" text NOT NULL,
	"name_en" text NOT NULL,
	"name_am" text NOT NULL,
	"name_om" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "zones_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_cargo_owner_id_cargo_owners_id_fk" FOREIGN KEY ("cargo_owner_id") REFERENCES "public"."cargo_owners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_cargo_category_id_cargo_categories_id_fk" FOREIGN KEY ("cargo_category_id") REFERENCES "public"."cargo_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_loading_region_id_regions_id_fk" FOREIGN KEY ("loading_region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_loading_zone_id_zones_id_fk" FOREIGN KEY ("loading_zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_loading_woreda_id_woredas_id_fk" FOREIGN KEY ("loading_woreda_id") REFERENCES "public"."woredas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_loading_station_id_loading_stations_id_fk" FOREIGN KEY ("loading_station_id") REFERENCES "public"."loading_stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_destination_region_id_regions_id_fk" FOREIGN KEY ("destination_region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_destination_zone_id_zones_id_fk" FOREIGN KEY ("destination_zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_destination_woreda_id_woredas_id_fk" FOREIGN KEY ("destination_woreda_id") REFERENCES "public"."woredas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_driver_id_drivers_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_journey_id_journeys_id_fk" FOREIGN KEY ("journey_id") REFERENCES "public"."journeys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cargo_movements" ADD CONSTRAINT "cargo_movements_fee_schedule_id_fee_schedules_id_fk" FOREIGN KEY ("fee_schedule_id") REFERENCES "public"."fee_schedules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkpoints" ADD CONSTRAINT "checkpoints_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_confirmations" ADD CONSTRAINT "delivery_confirmations_cargo_movement_id_cargo_movements_id_fk" FOREIGN KEY ("cargo_movement_id") REFERENCES "public"."cargo_movements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_confirmations" ADD CONSTRAINT "delivery_confirmations_journey_id_journeys_id_fk" FOREIGN KEY ("journey_id") REFERENCES "public"."journeys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_assigned_vehicle_id_vehicles_id_fk" FOREIGN KEY ("assigned_vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_operator_id_transport_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."transport_operators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_schedules" ADD CONSTRAINT "fee_schedules_cargo_category_id_cargo_categories_id_fk" FOREIGN KEY ("cargo_category_id") REFERENCES "public"."cargo_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_schedules" ADD CONSTRAINT "fee_schedules_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freight_destinations" ADD CONSTRAINT "freight_destinations_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freight_destinations" ADD CONSTRAINT "freight_destinations_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freight_destinations" ADD CONSTRAINT "freight_destinations_woreda_id_woredas_id_fk" FOREIGN KEY ("woreda_id") REFERENCES "public"."woredas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "government_receipts" ADD CONSTRAINT "government_receipts_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "government_receipts" ADD CONSTRAINT "government_receipts_cargo_movement_id_cargo_movements_id_fk" FOREIGN KEY ("cargo_movement_id") REFERENCES "public"."cargo_movements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journey_status_history" ADD CONSTRAINT "journey_status_history_journey_id_journeys_id_fk" FOREIGN KEY ("journey_id") REFERENCES "public"."journeys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journeys" ADD CONSTRAINT "journeys_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journeys" ADD CONSTRAINT "journeys_driver_id_drivers_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journeys" ADD CONSTRAINT "journeys_origin_region_id_regions_id_fk" FOREIGN KEY ("origin_region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journeys" ADD CONSTRAINT "journeys_origin_station_id_loading_stations_id_fk" FOREIGN KEY ("origin_station_id") REFERENCES "public"."loading_stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journeys" ADD CONSTRAINT "journeys_destination_region_id_regions_id_fk" FOREIGN KEY ("destination_region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journeys" ADD CONSTRAINT "journeys_destination_woreda_id_woredas_id_fk" FOREIGN KEY ("destination_woreda_id") REFERENCES "public"."woredas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_activity_events" ADD CONSTRAINT "loading_activity_events_station_id_loading_stations_id_fk" FOREIGN KEY ("station_id") REFERENCES "public"."loading_stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_activity_events" ADD CONSTRAINT "loading_activity_events_loading_point_id_loading_point_details_id_fk" FOREIGN KEY ("loading_point_id") REFERENCES "public"."loading_point_details"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_activity_events" ADD CONSTRAINT "loading_activity_events_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_activity_events" ADD CONSTRAINT "loading_activity_events_assignment_id_vehicle_destination_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."vehicle_destination_assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_point_details" ADD CONSTRAINT "loading_point_details_station_id_loading_stations_id_fk" FOREIGN KEY ("station_id") REFERENCES "public"."loading_stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_point_details" ADD CONSTRAINT "loading_point_details_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_point_details" ADD CONSTRAINT "loading_point_details_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_point_details" ADD CONSTRAINT "loading_point_details_woreda_id_woredas_id_fk" FOREIGN KEY ("woreda_id") REFERENCES "public"."woredas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_stations" ADD CONSTRAINT "loading_stations_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_stations" ADD CONSTRAINT "loading_stations_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loading_stations" ADD CONSTRAINT "loading_stations_woreda_id_woredas_id_fk" FOREIGN KEY ("woreda_id") REFERENCES "public"."woredas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_cargo_movement_id_cargo_movements_id_fk" FOREIGN KEY ("cargo_movement_id") REFERENCES "public"."cargo_movements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_fee_schedule_id_fee_schedules_id_fk" FOREIGN KEY ("fee_schedule_id") REFERENCES "public"."fee_schedules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_operators" ADD CONSTRAINT "transport_operators_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_code_roles_code_fk" FOREIGN KEY ("role_code") REFERENCES "public"."roles"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_destination_assignments" ADD CONSTRAINT "vehicle_destination_assignments_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_destination_assignments" ADD CONSTRAINT "vehicle_destination_assignments_destination_id_freight_destinations_id_fk" FOREIGN KEY ("destination_id") REFERENCES "public"."freight_destinations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_destination_assignments" ADD CONSTRAINT "vehicle_destination_assignments_loading_station_id_loading_stations_id_fk" FOREIGN KEY ("loading_station_id") REFERENCES "public"."loading_stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_destination_assignments" ADD CONSTRAINT "vehicle_destination_assignments_journey_id_journeys_id_fk" FOREIGN KEY ("journey_id") REFERENCES "public"."journeys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_location_events" ADD CONSTRAINT "vehicle_location_events_journey_id_journeys_id_fk" FOREIGN KEY ("journey_id") REFERENCES "public"."journeys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_location_events" ADD CONSTRAINT "vehicle_location_events_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_location_events" ADD CONSTRAINT "vehicle_location_events_checkpoint_id_checkpoints_id_fk" FOREIGN KEY ("checkpoint_id") REFERENCES "public"."checkpoints"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_operator_id_transport_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."transport_operators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "woredas" ADD CONSTRAINT "woredas_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zones" ADD CONSTRAINT "zones_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_time_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "cargo_journey_idx" ON "cargo_movements" USING btree ("journey_id");--> statement-breakpoint
CREATE INDEX "cargo_region_idx" ON "cargo_movements" USING btree ("loading_region_id");--> statement-breakpoint
CREATE INDEX "cargo_zone_idx" ON "cargo_movements" USING btree ("loading_zone_id");--> statement-breakpoint
CREATE INDEX "cargo_station_idx" ON "cargo_movements" USING btree ("loading_station_id");--> statement-breakpoint
CREATE INDEX "cargo_duplicate_idx" ON "cargo_movements" USING btree ("duplicate_signature");--> statement-breakpoint
CREATE INDEX "freight_dest_region_idx" ON "freight_destinations" USING btree ("region_id");--> statement-breakpoint
CREATE INDEX "freight_dest_verif_idx" ON "freight_destinations" USING btree ("verification_status");--> statement-breakpoint
CREATE INDEX "journeys_vehicle_idx" ON "journeys" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "journeys_status_idx" ON "journeys" USING btree ("status");--> statement-breakpoint
CREATE INDEX "lpd_region_idx" ON "loading_point_details" USING btree ("region_id");--> statement-breakpoint
CREATE INDEX "lpd_category_idx" ON "loading_point_details" USING btree ("point_category");--> statement-breakpoint
CREATE INDEX "lpd_visibility_idx" ON "loading_point_details" USING btree ("verification_status","is_publicly_visible");--> statement-breakpoint
CREATE INDEX "payments_cargo_idx" ON "payments" USING btree ("cargo_movement_id");--> statement-breakpoint
CREATE INDEX "payments_status_idx" ON "payments" USING btree ("status");--> statement-breakpoint
CREATE INDEX "users_role_idx" ON "users" USING btree ("role_code");--> statement-breakpoint
CREATE INDEX "users_region_idx" ON "users" USING btree ("assigned_region_id");--> statement-breakpoint
CREATE INDEX "vda_dest_idx" ON "vehicle_destination_assignments" USING btree ("destination_id");--> statement-breakpoint
CREATE INDEX "vda_station_idx" ON "vehicle_destination_assignments" USING btree ("loading_station_id");--> statement-breakpoint
CREATE INDEX "vda_vehicle_idx" ON "vehicle_destination_assignments" USING btree ("vehicle_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vda_veh_dest_stn_idx" ON "vehicle_destination_assignments" USING btree ("vehicle_id","destination_id","loading_station_id");--> statement-breakpoint
CREATE INDEX "location_journey_idx" ON "vehicle_location_events" USING btree ("journey_id","recorded_at");