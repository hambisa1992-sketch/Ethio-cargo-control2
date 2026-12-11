<?php

declare(strict_types=1);

namespace EthioCargo\Domain;

use EthioCargo\Auth\AuthenticatedActor;
use PDO;

final class GeographyRepository
{
    public function __construct(private readonly PDO $db)
    {
    }

    public function regions(AuthenticatedActor $actor): array
    {
        if ($this->isFederal($actor)) {
            return $this->all('SELECT id, code, name_en, name_am, name_om, capital_city, latitude, longitude FROM regions WHERE is_active = 1 ORDER BY name_en');
        }
        if (in_array($actor->roleCode, ['REGIONAL_ADMIN', 'REGIONAL_TRANSPORT_OFFICER', 'ZONE_TRANSPORT_OFFICER', 'WOREDA_TRANSPORT_OFFICER', 'LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'], true) && $actor->assignedRegionId !== null) {
            return $this->many(
                'SELECT id, code, name_en, name_am, name_om, capital_city, latitude, longitude FROM regions WHERE is_active = 1 AND id = :region_id ORDER BY name_en',
                ['region_id' => $actor->assignedRegionId]
            );
        }
        return [];
    }

    public function zones(AuthenticatedActor $actor, ?int $regionId): array
    {
        $sql = 'SELECT z.id, z.region_id, z.code, z.name_en, z.name_am, z.name_om FROM zones z WHERE z.is_active = 1';
        $params = [];
        if ($this->isFederal($actor)) {
            if ($regionId !== null) {
                $sql .= ' AND z.region_id = :region_id';
                $params['region_id'] = $regionId;
            }
        } elseif ($this->hasRegionalScope($actor) && $actor->assignedRegionId !== null) {
            $sql .= ' AND z.region_id = :actor_region_id';
            $params['actor_region_id'] = $actor->assignedRegionId;
            if ($regionId !== null && $regionId !== $actor->assignedRegionId) return [];
        } elseif ($actor->roleCode === 'ZONE_TRANSPORT_OFFICER' && $actor->assignedZoneId !== null) {
            $sql .= ' AND z.id = :zone_id';
            $params['zone_id'] = $actor->assignedZoneId;
        } elseif ($actor->roleCode === 'WOREDA_TRANSPORT_OFFICER' && $actor->assignedZoneId !== null) {
            $sql .= ' AND z.id = :zone_id';
            $params['zone_id'] = $actor->assignedZoneId;
        } elseif (in_array($actor->roleCode, ['LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'], true) && $actor->assignedRegionId !== null && $actor->assignedZoneId !== null) {
            $sql .= ' AND z.region_id = :actor_region_id AND z.id = :zone_id';
            $params['actor_region_id'] = $actor->assignedRegionId;
            $params['zone_id'] = $actor->assignedZoneId;
        } else {
            return [];
        }
        $sql .= ' ORDER BY z.name_en';
        return $this->many($sql, $params);
    }

    public function woredas(AuthenticatedActor $actor, ?int $zoneId): array
    {
        $sql = 'SELECT w.id, w.zone_id, z.region_id, w.code, w.name_en, w.name_am, w.name_om FROM woredas w INNER JOIN zones z ON z.id = w.zone_id WHERE w.is_active = 1 AND z.is_active = 1';
        $params = [];
        if ($this->isFederal($actor)) {
            if ($zoneId !== null) {
                $sql .= ' AND w.zone_id = :zone_id';
                $params['zone_id'] = $zoneId;
            }
        } elseif ($this->hasRegionalScope($actor) && $actor->assignedRegionId !== null) {
            $sql .= ' AND z.region_id = :region_id';
            $params['region_id'] = $actor->assignedRegionId;
            if ($zoneId !== null) {
                $sql .= ' AND w.zone_id = :requested_zone_id';
                $params['requested_zone_id'] = $zoneId;
            }
        } elseif ($actor->roleCode === 'ZONE_TRANSPORT_OFFICER' && $actor->assignedZoneId !== null) {
            $sql .= ' AND w.zone_id = :actor_zone_id';
            $params['actor_zone_id'] = $actor->assignedZoneId;
            if ($zoneId !== null && $zoneId !== $actor->assignedZoneId) return [];
        } elseif ($actor->roleCode === 'WOREDA_TRANSPORT_OFFICER' && $actor->assignedWoredaId !== null) {
            $sql .= ' AND w.id = :woreda_id';
            $params['woreda_id'] = $actor->assignedWoredaId;
        } elseif (in_array($actor->roleCode, ['LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'], true) && $actor->assignedZoneId !== null && $actor->assignedWoredaId !== null) {
            $sql .= ' AND w.zone_id = :actor_zone_id AND w.id = :woreda_id';
            $params['actor_zone_id'] = $actor->assignedZoneId;
            $params['woreda_id'] = $actor->assignedWoredaId;
        } else {
            return [];
        }
        $sql .= ' ORDER BY w.name_en';
        return $this->many($sql, $params);
    }

    public function stations(AuthenticatedActor $actor, ?int $regionId, ?int $woredaId): array
    {
        $sql = 'SELECT id, code, name, region_id, zone_id, woreda_id, address, latitude, longitude FROM loading_stations WHERE status = \'ACTIVE\'';
        $params = [];
        if ($this->isFederal($actor)) {
            if ($regionId !== null) {
                $sql .= ' AND region_id = :region_id';
                $params['region_id'] = $regionId;
            }
            if ($woredaId !== null) {
                $sql .= ' AND woreda_id = :woreda_id';
                $params['woreda_id'] = $woredaId;
            }
        } elseif ($this->hasRegionalScope($actor) && $actor->assignedRegionId !== null) {
            $sql .= ' AND region_id = :actor_region_id';
            $params['actor_region_id'] = $actor->assignedRegionId;
            if ($regionId !== null && $regionId !== $actor->assignedRegionId) return [];
            if ($woredaId !== null) {
                $sql .= ' AND woreda_id = :woreda_id';
                $params['woreda_id'] = $woredaId;
            }
        } elseif ($actor->roleCode === 'ZONE_TRANSPORT_OFFICER' && $actor->assignedZoneId !== null) {
            $sql .= ' AND zone_id = :zone_id';
            $params['zone_id'] = $actor->assignedZoneId;
            if ($woredaId !== null) {
                $sql .= ' AND woreda_id = :woreda_id';
                $params['woreda_id'] = $woredaId;
            }
        } elseif ($actor->roleCode === 'WOREDA_TRANSPORT_OFFICER' && $actor->assignedWoredaId !== null) {
            $sql .= ' AND woreda_id = :actor_woreda_id';
            $params['actor_woreda_id'] = $actor->assignedWoredaId;
            if ($woredaId !== null && $woredaId !== $actor->assignedWoredaId) return [];
        } elseif (in_array($actor->roleCode, ['LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'], true) && $actor->assignedStationId !== null) {
            $sql .= ' AND id = :station_id';
            $params['station_id'] = $actor->assignedStationId;
        } else {
            return [];
        }
        $sql .= ' ORDER BY name';
        return $this->many($sql, $params);
    }

    public function checkpoints(AuthenticatedActor $actor): array
    {
        if ($this->isFederal($actor)) {
            return $this->all('SELECT id, code, name, corridor_name, region_id, latitude, longitude FROM checkpoints WHERE status = \'ACTIVE\' ORDER BY name');
        }
        if (in_array($actor->roleCode, ['REGIONAL_ADMIN', 'REGIONAL_TRANSPORT_OFFICER', 'ZONE_TRANSPORT_OFFICER', 'WOREDA_TRANSPORT_OFFICER', 'LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'], true) && $actor->assignedRegionId !== null) {
            return $this->many(
                'SELECT id, code, name, corridor_name, region_id, latitude, longitude FROM checkpoints WHERE status = \'ACTIVE\' AND region_id = :region_id ORDER BY name',
                ['region_id' => $actor->assignedRegionId]
            );
        }
        return [];
    }

    private function isFederal(AuthenticatedActor $actor): bool
    {
        return in_array($actor->roleCode, ['FEDERAL_SUPER_ADMIN', 'FEDERAL_OFFICER', 'AUDITOR', 'PAYMENT_RECONCILIATION_OFFICER'], true);
    }

    private function hasRegionalScope(AuthenticatedActor $actor): bool
    {
        return in_array($actor->roleCode, ['REGIONAL_ADMIN', 'REGIONAL_TRANSPORT_OFFICER'], true);
    }

    private function all(string $sql): array
    {
        return $this->db->query($sql)->fetchAll();
    }

    private function many(string $sql, array $params): array
    {
        $statement = $this->db->prepare($sql);
        $statement->execute($params);
        return $statement->fetchAll();
    }
}
