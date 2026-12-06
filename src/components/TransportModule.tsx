import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, MapPin, Plus, Radio, Search, Truck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatEtb, formatEthiopianDateHint } from '../i18n/translations';
import {
  ActorProfile,
  DriverRow,
  JourneyRow,
  ReferenceCatalog,
  VehicleRow,
} from '../types/ecc';

interface FleetAssignmentRow {
  id: number;
  vehicleId: number;
  plateNumber: string;
  vehicleType: string;
  capacityKg: number;
  availableCapacityKg: number | null;
  destinationId: number;
  destinationName: string;
  loadingStationId: number;
  loadingStationName: string;
  truckStatus: string;
  mapStatus: string;
  scheduledDepartureAt: string | null;
  confirmedDeparture: boolean;
  journeyCode: string | null;
  isPubliclyVisible: boolean;
  isDemo: boolean;
}

export const TransportModule: React.FC<{
  subView: 'vehicles' | 'drivers' | 'journeys' | 'gps' | 'checkpoints' | 'delivery';
  actor: ActorProfile;
  catalog: ReferenceCatalog;
  initialSearch?: string;
  onNavigateSubView?: (route: string) => void;
}> = ({ subView: initialSubView, actor, catalog, initialSearch = '', onNavigateSubView }) => {
  const [subView, setSubView] = useState(initialSubView);
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  const [journeys, setJourneys] = useState<JourneyRow[]>([]);
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  useEffect(() => {
    if (initialSearch) setSearchTerm(initialSearch);
  }, [initialSearch]);

  // Vehicle form
  const [plateNumber, setPlateNumber] = useState('');
  const [vehicleType, setVehicleType] = useState('HOWO');
  const [manufacturer, setManufacturer] = useState('Sinotruk');
  const [model, setModel] = useState('');
  const [capacityKg, setCapacityKg] = useState('25000');
  const [registeredOwnerName, setRegisteredOwnerName] = useState('');
  const [vehDemo, setVehDemo] = useState(true);

  // Driver form
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [licenseRef, setLicenseRef] = useState('');
  const [assignedVehId, setAssignedVehId] = useState<string>('');

  // Journey creation form
  const [jVehId, setJVehId] = useState<string>('');
  const [jDrvId, setJDrvId] = useState<string>('');
  const [jOriginReg, setJOriginReg] = useState<number>(actor.assignedRegionId ?? catalog.regions[0]?.id ?? 1);
  const [jDestReg, setJDestReg] = useState<number>(catalog.regions[1]?.id ?? 1);

  // Location / checkpoint logging
  const [locJourneyId, setLocJourneyId] = useState<string>('');
  const [locCheckpointId, setLocCheckpointId] = useState<string>('');
  const [locSourceType, setLocSourceType] = useState<'MANUAL_CHECKPOINT' | 'SIMULATED_DEMO' | 'LAST_KNOWN_GPS' | 'DRIVER_APP'>('MANUAL_CHECKPOINT');
  const [locLabel, setLocLabel] = useState('');
  const [locLat, setLocLat] = useState('8.9833');
  const [locLon, setLocLon] = useState('37.8500');
  const [locConnectivity, setLocConnectivity] = useState<'ONLINE' | 'LOW_BANDWIDTH_SYNC'>('ONLINE');

  // Destination truck assignment state
  const [assignments, setAssignments] = useState<FleetAssignmentRow[]>([]);
  const [assignVehId, setAssignVehId] = useState('');
  const [assignDestId, setAssignDestId] = useState<string>(() =>
    catalog.destinations?.[0] ? String(catalog.destinations[0].id) : ''
  );
  const [assignStnId, setAssignStnId] = useState<string>(() =>
    catalog.loadingStations[0] ? String(catalog.loadingStations[0].id) : ''
  );
  const [assignStatus, setAssignStatus] = useState('WAITING_FOR_CARGO');
  const [assignAvailCap, setAssignAvailCap] = useState('');
  const [assignNotes, setAssignNotes] = useState('');

  const [deliveryModal, setDeliveryModal] = useState<{
    cargoDbId: number;
    code: string;
    recipientName: string;
    conditionNote: string;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const canReadFleet = actor.roleCode !== 'CARGO_OWNER';
      const [vRes, jRes, aRes] = await Promise.all([
        canReadFleet
          ? apiFetch<{ vehicles: VehicleRow[]; drivers: DriverRow[] }>('/api/vehicles', { requireAuth: true })
          : Promise.resolve({ vehicles: [] as VehicleRow[], drivers: [] as DriverRow[] }),
        apiFetch<{ journeys: JourneyRow[] }>('/api/journeys', { requireAuth: true }),
        canReadFleet
          ? apiFetch<{ assignments: FleetAssignmentRow[] }>('/api/fleet/assignments', { requireAuth: true }).catch(() => ({ assignments: [] as FleetAssignmentRow[] }))
          : Promise.resolve({ assignments: [] as FleetAssignmentRow[] }),
      ]);
      setVehicles(vRes.vehicles);
      setDrivers(vRes.drivers);
      setJourneys(jRes.journeys);
      setAssignments(aRes.assignments);
      if (!jVehId && vRes.vehicles[0]) setJVehId(String(vRes.vehicles[0].id));
      if (!assignVehId && vRes.vehicles[0]) setAssignVehId(String(vRes.vehicles[0].id));
      if (!jDrvId && vRes.drivers[0]) setJDrvId(String(vRes.drivers[0].id));
      if (!locJourneyId && jRes.journeys[0]) setLocJourneyId(String(jRes.journeys[0].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load transport data.');
    } finally {
      setLoading(false);
    }
  }, [actor.roleCode, jVehId, assignVehId, jDrvId, locJourneyId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/vehicles', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          plateNumber,
          vehicleType,
          manufacturer,
          model,
          capacityKg: Number(capacityKg),
          registeredOwnerName,
          isDemo: vehDemo,
        }),
      });
      setSuccessMsg(`Vehicle ${plateNumber.toUpperCase()} added to registry.`);
      setPlateNumber('');
      setRegisteredOwnerName('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vehicle creation failed.');
    }
  };

  const handleAddDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/drivers', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          fullName: driverName,
          phone: driverPhone,
          licenseReference: licenseRef,
          assignedVehicleId: assignedVehId ? Number(assignedVehId) : null,
          isDemo: vehDemo,
        }),
      });
      setSuccessMsg(`Driver ${driverName} registered.`);
      setDriverName('');
      setDriverPhone('');
      setLicenseRef('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Driver registration failed.');
    }
  };

  const handleCreateJourney = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      const originStn = catalog.loadingStations.find((s) => s.regionId === jOriginReg);
      await apiFetch('/api/journeys', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          vehicleId: Number(jVehId),
          driverId: Number(jDrvId),
          originRegionId: jOriginReg,
          originStationId: originStn?.id ?? null,
          destinationRegionId: jDestReg,
          isDemo: true,
        }),
      });
      setSuccessMsg('New vehicle journey created. Multiple merchant shipments can now attach to it.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create journey.');
    }
  };

  const handleJourneyStatus = async (id: number, status: string) => {
    setError(null);
    try {
      await apiFetch(`/api/journeys/${id}/status`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ status }),
      });
      setSuccessMsg(`Journey updated to ${status}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Journey transition blocked.');
    }
  };

  const handleRecordLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/journeys/${locJourneyId}/location`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          sourceType: locSourceType,
          checkpointId: locCheckpointId ? Number(locCheckpointId) : null,
          latitude: Number(locLat),
          longitude: Number(locLon),
          locationLabel: locLabel,
          connectivityMode: locConnectivity,
        }),
      });
      setSuccessMsg('Location event recorded with explicit source attribution.');
      setLocLabel('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record location.');
    }
  };

  const handleConfirmDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryModal) return;
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/delivery-confirmations', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          cargoMovementId: deliveryModal.cargoDbId,
          recipientName: deliveryModal.recipientName.trim(),
          conditionNote: deliveryModal.conditionNote.trim() || 'Delivered in verified condition',
        }),
      });
      setSuccessMsg(`Delivery confirmed for ${deliveryModal.code}.`);
      setDeliveryModal(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delivery confirmation failed.');
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/fleet/assignments', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          vehicleId: Number(assignVehId),
          destinationId: Number(assignDestId),
          loadingStationId: Number(assignStnId),
          truckStatus: assignStatus,
          availableCapacityKg: assignAvailCap ? Number(assignAvailCap) : null,
          publicNotes: assignNotes || undefined,
          isPubliclyVisible: true,
        }),
      });
      setSuccessMsg('Vehicle destination assignment saved.');
      setAssignAvailCap('');
      setAssignNotes('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign vehicle to destination.');
    }
  };

  const handleUpdateAssignmentStatus = async (assignmentId: number, truckStatus: string) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/fleet/assignments/${assignmentId}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ truckStatus }),
      });
      setSuccessMsg(`Truck status updated to ${truckStatus.replace(/_/g, ' ')}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update truck assignment status.');
    }
  };

  const filteredVehicles = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return vehicles;
    return vehicles.filter(
      (v) =>
        v.plateNumber.toLowerCase().includes(q) ||
        v.vehicleType.toLowerCase().includes(q) ||
        v.registeredOwnerName.toLowerCase().includes(q)
    );
  }, [vehicles, searchTerm]);

  const filteredDrivers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return drivers;
    return drivers.filter(
      (d) => d.fullName.toLowerCase().includes(q) || d.licenseReference.toLowerCase().includes(q)
    );
  }, [drivers, searchTerm]);

  const filteredJourneys = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return journeys;
    return journeys.filter(
      (j) =>
        j.journeyCode.toLowerCase().includes(q) ||
        j.vehiclePlateNumber.toLowerCase().includes(q) ||
        j.originRegionName.toLowerCase().includes(q) ||
        j.destinationRegionName.toLowerCase().includes(q)
    );
  }, [journeys, searchTerm]);

  const transportTabs: Array<{
    id: 'vehicles' | 'drivers' | 'journeys' | 'checkpoints' | 'gps' | 'delivery';
    label: string;
    route: string;
    hidden?: boolean;
  }> = [
    { id: 'vehicles', label: 'Vehicles Fleet', route: 'vehicles', hidden: actor.roleCode === 'CARGO_OWNER' },
    { id: 'drivers', label: 'Drivers Registry', route: 'drivers', hidden: actor.roleCode === 'CARGO_OWNER' },
    { id: 'journeys', label: 'Journey Monitoring', route: 'journeys' },
    { id: 'checkpoints', label: 'Checkpoints', route: 'checkpoints', hidden: actor.roleCode === 'CARGO_OWNER' },
    { id: 'gps', label: 'GPS Adapter Logs', route: 'gps-monitoring', hidden: actor.roleCode === 'CARGO_OWNER' },
    {
      id: 'delivery',
      label: 'Delivery Confirmations',
      route: 'delivery-confirmation',
      hidden: ['CARGO_OWNER', 'AUDITOR', 'PAYMENT_RECONCILIATION_OFFICER'].includes(actor.roleCode),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {transportTabs
            .filter((t) => !t.hidden)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubView(t.id);
                  onNavigateSubView?.(t.route);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  subView === t.id
                    ? 'bg-[#0B192C] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter plate, journey, driver..."
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
          />
        </div>
      </div>

      {error && <div className="p-4 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{error}</div>}
      {successMsg && <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">{successMsg}</div>}

      {subView === 'vehicles' && (
        <>
          {actor.permissions.includes('CREATE') && (
            <form onSubmit={handleAddVehicle} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="font-display text-lg font-bold text-[#0B192C]">Register Commercial Freight Vehicle</h1>
                <label className="text-xs flex items-center gap-1.5 text-amber-800">
                  <input type="checkbox" checked={vehDemo} onChange={(e) => setVehDemo(e.target.checked)} />
                  DEMO Record
                </label>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  required
                  value={plateNumber}
                  onChange={(e) => setPlateNumber(e.target.value)}
                  placeholder="Plate Number (e.g. 3-77120-AA)"
                  className="px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="Mercedes-Benz">Mercedes-Benz Freight Truck</option>
                  <option value="Isuzu">Isuzu</option>
                  <option value="Sinotruk">Sinotruk</option>
                  <option value="HOWO">HOWO</option>
                  <option value="FAW">FAW</option>
                  <option value="Other Commercial">Other Commercial Freight Vehicle</option>
                </select>
                <input
                  required
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                  placeholder="Manufacturer"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="Model (e.g. FSR / Actros)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <input
                  required
                  type="number"
                  value={capacityKg}
                  onChange={(e) => setCapacityKg(e.target.value)}
                  placeholder="Capacity (kg)"
                  className="px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={registeredOwnerName}
                  onChange={(e) => setRegisteredOwnerName(e.target.value)}
                  placeholder="Registered Owner / Cooperative"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Register Vehicle
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#0B192C]">Registered Freight Vehicles</h2>
              <span className="text-xs font-mono-data text-slate-500">{filteredVehicles.length} vehicles</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Plate Number</th>
                    <th className="text-left px-4 py-3 font-semibold">Type &amp; Model</th>
                    <th className="text-left px-4 py-3 font-semibold">Registered Owner</th>
                    <th className="text-right px-4 py-3 font-semibold">Capacity</th>
                    <th className="text-left px-4 py-3 font-semibold">Latest Assigned Journey &amp; Location</th>
                    <th className="text-left px-4 py-3 font-semibold">Monitoring Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredVehicles.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono-data font-semibold text-[#0B192C]">
                        {v.plateNumber} {v.isDemo ? '· DEMO' : ''}
                      </td>
                      <td className="px-4 py-3">
                        {v.manufacturer} {v.vehicleType} ({v.model})
                      </td>
                      <td className="px-4 py-3">{v.registeredOwnerName}</td>
                      <td className="px-4 py-3 text-right font-mono-data">{Number(v.capacityKg).toLocaleString()} kg</td>
                      <td className="px-4 py-3">
                        {v.latestJourney ? (
                          <div>
                            <div className="font-mono-data font-semibold text-blue-900">
                              {v.latestJourney.journeyCode} · {v.latestJourney.status.replace(/_/g, ' ')}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {v.latestJourney.originRegionName} → {v.latestJourney.destinationRegionName} ·{' '}
                              {v.latestJourney.latestLocationText || 'Station origin'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">No assigned journey ({v.assignedJourneyCount ?? 0})</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{v.monitoringStatus.replace(/_/g, ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Destination Truck Assignments */}
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#0B192C]">
                Destination &amp; Loading Station Truck Assignments
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Controls which registered trucks appear on the public destination discovery portal and their honest loading lifecycle status.
              </p>
            </div>

            {actor.permissions.includes('CREATE') && (
              <form onSubmit={handleCreateAssignment} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end border-b border-slate-200 pb-4">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Vehicle</label>
                  <select
                    value={assignVehId}
                    onChange={(e) => setAssignVehId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plateNumber}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Destination</label>
                  <select
                    value={assignDestId}
                    onChange={(e) => setAssignDestId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {(catalog.destinations ?? []).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nameEn} ({d.verificationStatus})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Loading Station</label>
                  <select
                    value={assignStnId}
                    onChange={(e) => setAssignStnId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {catalog.loadingStations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Loading Status</label>
                  <select
                    value={assignStatus}
                    onChange={(e) => setAssignStatus(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    <option value="WAITING_FOR_CARGO">WAITING FOR CARGO</option>
                    <option value="LOADING">LOADING</option>
                    <option value="FULL_CLOSED_FOR_LOADING">FULL / CLOSED</option>
                    <option value="READY_FOR_DEPARTURE">READY FOR DEPARTURE</option>
                    <option value="DEPARTED">DEPARTED</option>
                    <option value="DELIVERED">DELIVERED</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Avail. kg (Optional)</label>
                  <input
                    type="number"
                    min="0"
                    value={assignAvailCap}
                    onChange={(e) => setAssignAvailCap(e.target.value)}
                    placeholder="Not specified"
                    className="w-full px-2.5 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md hover:bg-slate-800"
                >
                  Save Assignment
                </button>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2.5 font-semibold">Truck</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Destination</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Loading Station</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Available Cap.</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Status Transition</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {assignments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                        No truck destination assignments recorded yet.
                      </td>
                    </tr>
                  ) : (
                    assignments.map((a) => (
                      <tr key={a.id}>
                        <td className="px-3 py-2.5 font-mono-data font-semibold text-[#0B192C]">
                          {a.plateNumber} {a.isDemo ? '· DEMO' : ''}
                        </td>
                        <td className="px-3 py-2.5 font-medium">{a.destinationName}</td>
                        <td className="px-3 py-2.5 text-slate-600">{a.loadingStationName}</td>
                        <td className="px-3 py-2.5 text-right font-mono-data">
                          {a.availableCapacityKg !== null ? `${a.availableCapacityKg.toLocaleString()} kg` : 'Not specified'}
                        </td>
                        <td className="px-3 py-2.5">
                          <select
                            value={a.truckStatus}
                            onChange={(e) => void handleUpdateAssignmentStatus(a.id, e.target.value)}
                            className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          >
                            <option value="WAITING_FOR_CARGO">WAITING FOR CARGO</option>
                            <option value="LOADING">LOADING</option>
                            <option value="FULL_CLOSED_FOR_LOADING">FULL / CLOSED</option>
                            <option value="READY_FOR_DEPARTURE">READY FOR DEPARTURE</option>
                            <option value="DEPARTED">DEPARTED</option>
                            <option value="DELIVERED">DELIVERED</option>
                          </select>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {subView === 'drivers' && (
        <>
          {actor.permissions.includes('CREATE') && (
            <form onSubmit={handleAddDriver} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h1 className="font-display text-lg font-bold text-[#0B192C]">Register Commercial Driver</h1>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <input
                  required
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Driver Full Name"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={driverPhone}
                  onChange={(e) => setDriverPhone(e.target.value)}
                  placeholder="+2519XXXXXXXX"
                  className="px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={licenseRef}
                  onChange={(e) => setLicenseRef(e.target.value)}
                  placeholder="Driving Licence Reference"
                  className="px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
                <select
                  value={assignedVehId}
                  onChange={(e) => setAssignedVehId(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="">Assign Vehicle (Optional)</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plateNumber}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md">
                Save Driver Record
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-[#0B192C]">
                Driver Registry (Confidential Details Restricted to Authorized Officers)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Full Name</th>
                    <th className="text-left px-4 py-3 font-semibold">Phone</th>
                    <th className="text-left px-4 py-3 font-semibold">Licence Reference</th>
                    <th className="text-left px-4 py-3 font-semibold">Assigned Vehicle</th>
                    <th className="text-left px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDrivers.map((d) => {
                    const assignedVeh = vehicles.find((v) => v.id === d.assignedVehicleId);
                    return (
                      <tr key={d.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium">
                          {d.fullName} {d.isDemo ? '· DEMO' : ''}
                        </td>
                        <td className="px-4 py-3 font-mono-data">{d.phone}</td>
                        <td className="px-4 py-3 font-mono-data">{d.licenseReference}</td>
                        <td className="px-4 py-3 font-mono-data text-slate-700">
                          {assignedVeh ? assignedVeh.plateNumber : 'Unassigned'}
                        </td>
                        <td className="px-4 py-3 text-emerald-700 font-semibold">{d.verificationStatus}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {(subView === 'journeys' || subView === 'delivery') && (
        <>
          {subView === 'journeys' && actor.permissions.includes('CREATE') && (
            <form onSubmit={handleCreateJourney} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <h1 className="font-display text-lg font-bold text-[#0B192C]">Create Truck Journey</h1>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select value={jVehId} onChange={(e) => setJVehId(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white">
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plateNumber} ({v.vehicleType})
                    </option>
                  ))}
                </select>
                <select value={jDrvId} onChange={(e) => setJDrvId(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white">
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
                <select value={jOriginReg} onChange={(e) => setJOriginReg(Number(e.target.value))} className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white">
                  {catalog.regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      Origin: {r.nameEn}
                    </option>
                  ))}
                </select>
                <select value={jDestReg} onChange={(e) => setJDestReg(Number(e.target.value))} className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white">
                  {catalog.regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      Dest: {r.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md">
                Open New Consolidated Truck Journey
              </button>
            </form>
          )}

          <div className="space-y-4">
            {loading ? (
              <div className="p-8 bg-white border border-slate-200 rounded-lg text-center text-xs text-slate-500">
                Loading journeys...
              </div>
            ) : filteredJourneys.length === 0 ? (
              <div className="p-8 bg-white border border-slate-200 rounded-lg text-center text-xs text-slate-500">
                No journeys match the current filter.
              </div>
            ) : (
              filteredJourneys.map((j) => (
                <div key={j.id} className="bg-white border border-slate-200 rounded-lg p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <Truck className="w-4 h-4 text-[#0B192C]" />
                        <span className="font-mono-data font-bold text-[#0B192C]">{j.journeyCode}</span>
                        <span>·</span>
                        <span className="font-mono-data">{j.vehiclePlateNumber}</span>
                        <span>·</span>
                        <span>{j.driverName}</span>
                        {j.isDemo && <span className="font-semibold text-amber-700">· DEMO</span>}
                      </div>
                      <div className="text-sm font-semibold text-slate-900 mt-1">
                        {j.originRegionName} → {j.destinationRegionName}
                      </div>
                      <div className="text-xs text-slate-600 mt-1">
                        Latest Location: {j.latestLocationText || 'Location unavailable'} ·{' '}
                        <span className="font-medium text-amber-800">{j.latestLocationSource.replace(/_/g, ' ')}</span>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-xs font-semibold text-blue-800">{j.status.replace(/_/g, ' ')}</div>
                      <div className="text-xs font-mono-data text-slate-500 mt-0.5">
                        {j.shipmentCount} Merchant Shipments · {j.totalLoadedWeightKg.toLocaleString()} /{' '}
                        {j.vehicleCapacityKg.toLocaleString()} kg
                      </div>
                      <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                        {j.status === 'LOADING' && (
                          <button
                            onClick={() => void handleJourneyStatus(j.id, 'IN_TRANSIT')}
                            className="px-2.5 py-1 text-[11px] bg-blue-700 text-white rounded"
                          >
                            Depart (In Transit)
                          </button>
                        )}
                        {(j.status === 'IN_TRANSIT' || j.status === 'AT_CHECKPOINT') && (
                          <>
                            <button
                              onClick={() => void handleJourneyStatus(j.id, 'DELAYED')}
                              className="px-2.5 py-1 text-[11px] border border-amber-400 text-amber-800 rounded"
                            >
                              Mark Delayed
                            </button>
                            <button
                              onClick={() => void handleJourneyStatus(j.id, 'ARRIVED')}
                              className="px-2.5 py-1 text-[11px] bg-emerald-700 text-white rounded"
                            >
                              Mark Arrived
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Consolidated Multi-Merchant Shipments under this Journey */}
                  <div className="mt-4">
                    <div className="text-xs font-semibold text-slate-600 mb-2">
                      Consolidated Cargo Shipments on This Vehicle ({j.shipments.length})
                    </div>
                    {j.shipments.length === 0 ? (
                      <div className="text-xs text-slate-500">No cargo movements attached yet.</div>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                        {j.shipments.map((s) => (
                          <div key={s.id} className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div>
                              <span className="font-mono-data font-semibold text-[#0B192C]">{s.cargoMovementId}</span>
                              <span className="mx-2 text-slate-400">·</span>
                              <span className="font-medium text-slate-800">{s.ownerName}</span>
                              <span className="mx-2 text-slate-400">·</span>
                              <span className="text-slate-600">{s.description}</span>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-mono-data">{s.weightKg.toLocaleString()} kg</span>
                              <span className="font-mono-data text-slate-600">{formatEtb(s.applicableFeeEtb)}</span>
                              <span className="font-medium text-slate-700">{s.paymentStatus}</span>
                              {j.status !== 'DELIVERY_COMPLETED' && actor.roleCode !== 'CARGO_OWNER' && actor.roleCode !== 'AUDITOR' && (
                                <button
                                  onClick={() =>
                                    setDeliveryModal({
                                      cargoDbId: s.id,
                                      code: s.cargoMovementId,
                                      recipientName: '',
                                      conditionNote: '',
                                    })
                                  }
                                  className="px-2 py-1 text-[11px] border border-emerald-600 text-emerald-800 rounded hover:bg-emerald-50 inline-flex items-center gap-1"
                                >
                                  <CheckCircle2 className="w-3 h-3" /> Confirm Delivery
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Journey Status & Location History */}
                  {((j.statusHistory && j.statusHistory.length > 0) || j.locationEvents.length > 0) && (
                    <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-2 gap-4 text-[11px]">
                      <div>
                        <div className="font-semibold text-slate-600 mb-1.5 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Status Transitions
                        </div>
                        <div className="space-y-1">
                          {(j.statusHistory ?? []).slice(0, 4).map((h) => (
                            <div key={h.id} className="text-slate-600 flex justify-between gap-2">
                              <span>
                                <strong className="text-slate-800">{h.newStatus.replace(/_/g, ' ')}</strong>
                                {h.note ? ` · ${h.note}` : ''}
                              </span>
                              <span className="font-mono-data text-slate-400 shrink-0">
                                {formatEthiopianDateHint(h.createdAt).split('(')[0]}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="font-semibold text-slate-600 mb-1.5 inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> Location Telemetry Events
                        </div>
                        <div className="space-y-1">
                          {j.locationEvents.slice(0, 4).map((ev) => (
                            <div key={ev.id} className="text-slate-600 flex justify-between gap-2">
                              <span>
                                {ev.locationLabel} <span className="text-amber-800">({ev.sourceType})</span>
                              </span>
                              <span className="font-mono-data text-slate-400 shrink-0">
                                {formatEthiopianDateHint(ev.recordedAt).split('(')[0]}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}

      {(subView === 'gps' || subView === 'checkpoints') && (
        <div className="space-y-6">
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs text-amber-900">
            <strong>GPS Telemetry Adapter Status:</strong> External live GPS device APIs are currently unconnected. Manual checkpoint updates and simulated demo events are strictly labeled and never presented as Live GPS.
          </div>

          <form onSubmit={handleRecordLocation} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h1 className="font-display text-lg font-bold text-[#0B192C] flex items-center gap-2">
              <Radio className="w-4 h-4 text-blue-700" /> Record Checkpoint / Location Update
            </h1>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <select
                value={locJourneyId}
                onChange={(e) => setLocJourneyId(e.target.value)}
                className="px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md bg-white"
              >
                {journeys.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.journeyCode} ({j.vehiclePlateNumber})
                  </option>
                ))}
              </select>

              <select
                value={locCheckpointId}
                onChange={(e) => {
                  const val = e.target.value;
                  setLocCheckpointId(val);
                  const chk = catalog.checkpoints.find((c) => String(c.id) === val);
                  if (chk) {
                    setLocLabel(`${chk.name} (${chk.corridorName})`);
                    setLocLat(String(chk.latitude));
                    setLocLon(String(chk.longitude));
                  }
                }}
                className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="">Custom Location / Non-Checkpoint</option>
                {catalog.checkpoints.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.corridorName}
                  </option>
                ))}
              </select>

              <select
                value={locSourceType}
                onChange={(e) => setLocSourceType(e.target.value as typeof locSourceType)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="MANUAL_CHECKPOINT">Manual Checkpoint Update</option>
                {(actor.roleCode === 'DRIVER' || actor.roleCode === 'FEDERAL_SUPER_ADMIN') && (
                  <option value="DRIVER_APP">Driver App Location Sharing</option>
                )}
                <option value="LAST_KNOWN_GPS">Last Known Reported Location</option>
                <option value="SIMULATED_DEMO">Simulated Demo Telemetry (Not Live GPS)</option>
              </select>

              <input
                required
                value={locLabel}
                onChange={(e) => setLocLabel(e.target.value)}
                placeholder="Location description (e.g. Ambo Weighbridge)"
                className="px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
              <input
                required
                value={locLat}
                onChange={(e) => setLocLat(e.target.value)}
                placeholder="Latitude"
                className="px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
              />
              <input
                required
                value={locLon}
                onChange={(e) => setLocLon(e.target.value)}
                placeholder="Longitude"
                className="px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
              />
            </div>

            <div className="flex items-center justify-between">
              <select
                value={locConnectivity}
                onChange={(e) => setLocConnectivity(e.target.value as typeof locConnectivity)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
              >
                <option value="ONLINE">Online Telemetry</option>
                <option value="LOW_BANDWIDTH_SYNC">Low-Bandwidth Offline Sync</option>
              </select>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" /> Record Location Event
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-[#0B192C]">Configured Inspection Checkpoints & Recent Events</h2>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Checkpoint</th>
                  <th className="text-left px-4 py-3 font-semibold">Freight Corridor</th>
                  <th className="text-right px-4 py-3 font-semibold">Coordinates</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {catalog.checkpoints.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">{c.name}</td>
                    <td className="px-4 py-3 text-slate-600">{c.corridorName}</td>
                    <td className="px-4 py-3 text-right font-mono-data text-slate-600">
                      {c.latitude.toFixed(4)}, {c.longitude.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Latest Journey Telemetry Logs</h3>
            <div className="space-y-2">
              {journeys.flatMap((j) =>
                j.locationEvents.map((ev) => (
                  <div key={ev.id} className="text-xs flex flex-wrap items-center justify-between gap-2 py-2 border-b border-slate-100">
                    <div>
                      <span className="font-mono-data font-semibold text-[#0B192C]">{j.journeyCode}</span>
                      <span className="mx-2 text-slate-400">·</span>
                      <span>{ev.locationLabel}</span>
                    </div>
                    <div className="text-slate-500 font-mono-data">
                      {ev.sourceType} · {formatEthiopianDateHint(ev.recordedAt)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {deliveryModal && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmDelivery} className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#0B192C]">Confirm Cargo Delivery ({deliveryModal.code})</h3>
              <p className="text-xs text-slate-500 mt-1">
                Records verified delivery receipt in PostgreSQL and checks if all consolidated shipments on this journey are completed.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Recipient Full Name *</label>
              <input
                required
                value={deliveryModal.recipientName}
                onChange={(e) => setDeliveryModal({ ...deliveryModal, recipientName: e.target.value })}
                placeholder="Full name of authorized consignee / receiver"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Condition / Inspection Note</label>
              <input
                value={deliveryModal.conditionNote}
                onChange={(e) => setDeliveryModal({ ...deliveryModal, conditionNote: e.target.value })}
                placeholder="Delivered in intact sealed condition"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeliveryModal(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-md">
                Confirm Delivery
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
