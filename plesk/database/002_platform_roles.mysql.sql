-- Exact platform role catalogue from src/db/seed.ts (main).
-- Safe reference-data seed only: no users, permissions beyond source definitions, or demo data.
-- Review and execute only after 001_initial_schema.mysql.sql has been validated in ethio_cargo_testing.
INSERT INTO `roles` (`code`, `name`, `description`, `scope_level`, `permissions`)
VALUES
('FEDERAL_SUPER_ADMIN','Federal Super Administrator','Full national oversight, maker-checker governance, and system configuration.','FEDERAL','["VIEW","CREATE","EDIT","VERIFY","APPROVE","CANCEL","RECONCILE","EXPORT","CONFIGURE"]'),
('FEDERAL_OFFICER','Federal Government Officer','National cargo intelligence, cross-regional monitoring, and consolidated reporting.','FEDERAL','["VIEW","VERIFY","EXPORT"]'),
('REGIONAL_ADMIN','Regional Administrator','Regional bureau administration, station oversight, and regional approvals.','REGIONAL','["VIEW","CREATE","EDIT","VERIFY","APPROVE","CANCEL","EXPORT"]'),
('REGIONAL_TRANSPORT_OFFICER','Regional Transport Officer','Regional freight monitoring, journey oversight, and regional reports.','REGIONAL','["VIEW","VERIFY","EXPORT"]'),
('ZONE_TRANSPORT_OFFICER','Zone Transport Officer','Zone-level cargo verification and checkpoint oversight.','ZONE','["VIEW","VERIFY","EXPORT"]'),
('WOREDA_TRANSPORT_OFFICER','Woreda Transport Officer','Woreda-level station monitoring and delivery verification.','WOREDA','["VIEW","VERIFY"]'),
('LOADING_STATION_ADMIN','Loading Station Administrator','Manages loading station operations, vehicles, journeys, and station officers.','STATION','["VIEW","CREATE","EDIT","VERIFY","CANCEL"]'),
('CARGO_REGISTRATION_OFFICER','Cargo Registration Officer','Registers merchants, cargo movements, weight verification, and QR receipts at assigned station.','STATION','["VIEW","CREATE","EDIT"]'),
('PAYMENT_RECONCILIATION_OFFICER','Payment Reconciliation Officer','Verifies bank/PSP references, reconciles receipts, and initiates reversal approvals.','FEDERAL','["VIEW","VERIFY","RECONCILE","EXPORT"]'),
('AUDITOR','Auditor','Read-only access to financial ledgers, audit logs, and compliance reports.','FEDERAL','["VIEW","EXPORT"]'),
('TRANSPORT_OPERATOR','Transport Operator','Views fleet vehicles, drivers, and assigned transport journeys.','EXTERNAL','["VIEW"]'),
('DRIVER','Driver','Views assigned active journeys and submits permitted location/arrival checkpoints.','EXTERNAL','["VIEW","CREATE"]'),
('CARGO_OWNER','Cargo Owner','Views only own registered cargo movements and digital receipts.','EXTERNAL','["VIEW"]')
ON DUPLICATE KEY UPDATE
  `name` = VALUES(`name`),
  `description` = VALUES(`description`),
  `scope_level` = VALUES(`scope_level`),
  `permissions` = VALUES(`permissions`);
