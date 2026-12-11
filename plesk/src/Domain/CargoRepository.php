<?php

declare(strict_types=1);

namespace EthioCargo\Domain;

use EthioCargo\Auth\AuthenticatedActor;
use PDO;

final class CargoRepository
{
    public function __construct(private readonly PDO $db)
    {
    }

    public function listVisible(
        AuthenticatedActor $actor,
        string $search = '',
        string $status = '',
        ?int $regionId = null
    ): array {
        if ($regionId !== null && !$this->canFilterRegion($actor, $regionId)) {
            throw new \DomainException('region_access_denied');
        }

        $where = [];
        $params = [];

        if ($this->isFederal($actor)) {
            // Federal roles may inspect all cargo movements.
        } elseif (in_array($actor->roleCode, ['REGIONAL_ADMIN', 'REGIONAL_TRANSPORT_OFFICER'], true)) {
            if ($actor->assignedRegionId === null) return [];
            $where[] = 'c.loading_region_id = :actor_region_id';
            $params['actor_region_id'] = $actor->assignedRegionId;
        } elseif ($actor->roleCode === 'ZONE_TRANSPORT_OFFICER') {
            if ($actor->assignedZoneId === null) return [];
            $where[] = '(c.loading_zone_id = :loading_zone_id OR c.destination_zone_id = :destination_zone_id)';
            $params['loading_zone_id'] = $actor->assignedZoneId;
            $params['destination_zone_id'] = $actor->assignedZoneId;
        } elseif ($actor->roleCode === 'WOREDA_TRANSPORT_OFFICER') {
            if ($actor->assignedWoredaId === null) return [];
            $where[] = '(c.loading_woreda_id = :loading_woreda_id OR c.destination_woreda_id = :destination_woreda_id)';
            $params['loading_woreda_id'] = $actor->assignedWoredaId;
            $params['destination_woreda_id'] = $actor->assignedWoredaId;
        } elseif (in_array($actor->roleCode, ['LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'], true)) {
            if ($actor->assignedStationId === null) return [];
            $where[] = 'c.loading_station_id = :station_id';
            $params['station_id'] = $actor->assignedStationId;
        } elseif ($actor->roleCode === 'CARGO_OWNER') {
            $where[] = 'o.owner_user_uid = :owner_uid';
            $params['owner_uid'] = $actor->uid;
        } elseif ($actor->roleCode === 'DRIVER') {
            $where[] = 'EXISTS (
                SELECT 1 FROM drivers actor_driver
                WHERE actor_driver.id = c.driver_id
                  AND (
                    actor_driver.driver_user_uid = :driver_uid
                    OR (
                      :driver_phone_check <> \'\'
                      AND CASE
                        WHEN LEFT(REPLACE(REPLACE(actor_driver.phone, \' \', \'\'), \'-\', \'\'), 1) = \'0\'
                         AND CHAR_LENGTH(REPLACE(REPLACE(actor_driver.phone, \' \', \'\'), \'-\', \'\')) = 10
                        THEN CONCAT(\'+251\', SUBSTRING(REPLACE(REPLACE(actor_driver.phone, \' \', \'\'), \'-\', \'\'), 2))
                        ELSE REPLACE(REPLACE(actor_driver.phone, \' \', \'\'), \'-\', \'\')
                      END = :driver_phone_match
                    )
                  )
            )';
            $params['driver_uid'] = $actor->uid;
            $params['driver_phone_check'] = $this->normalizePhone($actor->phone);\n            $params['driver_phone_match'] = $this->normalizePhone($actor->phone);
        } elseif ($actor->roleCode === 'TRANSPORT_OPERATOR') {
            $where[] = 'EXISTS (
                SELECT 1
                FROM vehicles actor_vehicle
                INNER JOIN transport_operators actor_operator ON actor_operator.id = actor_vehicle.operator_id
                WHERE actor_vehicle.id = c.vehicle_id
                  AND (
                    actor_operator.owner_user_uid = :operator_uid
                    OR (
                      :operator_phone_check <> \'\'
                      AND CASE
                        WHEN LEFT(REPLACE(REPLACE(actor_operator.phone, \' \', \'\'), \'-\', \'\'), 1) = \'0\'
                         AND CHAR_LENGTH(REPLACE(REPLACE(actor_operator.phone, \' \', \'\'), \'-\', \'\')) = 10
                        THEN CONCAT(\'+251\', SUBSTRING(REPLACE(REPLACE(actor_operator.phone, \' \', \'\'), \'-\', \'\'), 2))
                        ELSE REPLACE(REPLACE(actor_operator.phone, \' \', \'\'), \'-\', \'\')
                      END = :operator_phone_match
                    )
                  )
            )';
            $params['operator_uid'] = $actor->uid;
            $params['operator_phone_check'] = $this->normalizePhone($actor->phone);\n            $params['operator_phone_match'] = $this->normalizePhone($actor->phone);
        } else {
            return [];
        }

        if ($status !== '') {
            $where[] = 'c.registration_status = :registration_status';
            $params['registration_status'] = $status;
        }
        if ($regionId !== null) {
            $where[] = 'c.loading_region_id = :requested_region_id';
            $params['requested_region_id'] = $regionId;
        }
        if ($search !== '') {
            $where[] = '(LOWER(c.cargo_movement_id) LIKE :search_code
                OR LOWER(o.full_name_or_business) LIKE :search_owner
                OR LOWER(v.plate_number) LIKE :search_plate
                OR LOWER(c.description) LIKE :search_description)';
            $needle = '%' . mb_strtolower($search, 'UTF-8') . '%';
            $params['search_code'] = $needle;
            $params['search_owner'] = $needle;
            $params['search_plate'] = $needle;
            $params['search_description'] = $needle;
        }

        $sql = 'SELECT
                    c.*,
                    o.full_name_or_business AS owner_name,
                    o.phone AS owner_phone,
                    cat.name_en AS category_name,
                    load_region.name_en AS loading_region_name,
                    dest_region.name_en AS destination_region_name,
                    station.name AS loading_station_name,
                    v.plate_number AS vehicle_plate_number,
                    v.vehicle_type AS vehicle_type,
                    d.full_name AS driver_name,
                    j.journey_code AS journey_code,
                    j.status AS journey_status
                FROM cargo_movements c
                INNER JOIN cargo_owners o ON o.id = c.cargo_owner_id
                LEFT JOIN cargo_categories cat ON cat.id = c.cargo_category_id
                LEFT JOIN regions load_region ON load_region.id = c.loading_region_id
                LEFT JOIN regions dest_region ON dest_region.id = c.destination_region_id
                LEFT JOIN loading_stations station ON station.id = c.loading_station_id
                LEFT JOIN vehicles v ON v.id = c.vehicle_id
                LEFT JOIN drivers d ON d.id = c.driver_id
                LEFT JOIN journeys j ON j.id = c.journey_id';

        if ($where !== []) {
            $sql .= ' WHERE ' . implode(' AND ', $where);
        }
        $sql .= ' ORDER BY c.created_at DESC';

        $statement = $this->db->prepare($sql);
        $statement->execute($params);
        $rows = $statement->fetchAll();

        if (in_array($actor->roleCode, ['DRIVER', 'TRANSPORT_OPERATOR'], true)) {
            foreach ($rows as &$row) {
                $row['owner_phone'] = 'Restricted';
            }
            unset($row);
        }

        return $rows;
    }

    private function isFederal(AuthenticatedActor $actor): bool
    {
        return in_array($actor->roleCode, ['FEDERAL_SUPER_ADMIN', 'FEDERAL_OFFICER', 'AUDITOR', 'PAYMENT_RECONCILIATION_OFFICER'], true);
    }

    private function canFilterRegion(AuthenticatedActor $actor, int $regionId): bool
    {
        if ($this->isFederal($actor)) return true;
        return in_array($actor->roleCode, ['REGIONAL_ADMIN', 'REGIONAL_TRANSPORT_OFFICER'], true)
            && $actor->assignedRegionId !== null
            && $actor->assignedRegionId === $regionId;
    }

    private function normalizePhone(?string $phone): string
    {
        if ($phone === null || $phone === '') return '';
        $cleaned = preg_replace('/[\s-]/u', '', $phone) ?? '';
        if (str_starts_with($cleaned, '0') && strlen($cleaned) === 10) {
            return '+251' . substr($cleaned, 1);
        }
        return $cleaned;
    }
}
