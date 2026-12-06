import React, { useCallback, useEffect, useState } from 'react';
import { Check, Edit3, Printer, QrCode, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatEtb, formatEthiopianDateHint } from '../i18n/translations';
import { ActorProfile, CargoMovementRow, JourneyRow, ReferenceCatalog } from '../types/ecc';

interface VehicleOption {
  id: number;
  plateNumber: string;
  vehicleType: string;
  capacityKg: string;
}

interface DriverOption {
  id: number;
  fullName: string;
  licenseReference: string;
  assignedVehicleId: number | null;
}

interface FeePreview {
  applicableFeeEtb: number;
  calculationMethod: string;
  noFeeApplicable: boolean;
  isDemoTariff: boolean;
  legalDisclaimer: string;
  breakdownText: string;
}

export const CargoModule: React.FC<{
  subView: 'register' | 'registry' | 'verification' | 'categories';
  actor: ActorProfile;
  catalog: ReferenceCatalog;
  initialSearch?: string;
  onNavigateSubView?: (route: string) => void;
}> = ({ subView: initialSubView, actor, catalog, initialSearch = '', onNavigateSubView }) => {
  const [subView, setSubView] = useState(initialSubView);
  const [cargos, setCargos] = useState<CargoMovementRow[]>([]);
  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [drivers, setDrivers] = useState<DriverOption[]>([]);
  const [journeys, setJourneys] = useState<JourneyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState(initialSubView === 'verification' ? 'DRAFT' : '');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [selectedCargo, setSelectedCargo] = useState<CargoMovementRow | null>(null);

  useEffect(() => {
    setSubView(initialSubView);
    setStatusFilter(initialSubView === 'verification' ? 'DRAFT' : '');
  }, [initialSubView]);

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
  }, [initialSearch]);

  // Registration form state
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerBusinessId, setOwnerBusinessId] = useState('');
  const [cargoCategoryId, setCargoCategoryId] = useState<number>(catalog.cargoCategories[0]?.id ?? 1);
  const [description, setDescription] = useState('');
  const [weight, setWeight] = useState('1000');
  const [measurementUnit, setMeasurementUnit] = useState<'KG' | 'QUINTAL' | 'TONNE' | 'PACKAGE' | 'SHIPMENT'>('KG');
  const [packageCount, setPackageCount] = useState('20');
  const [declaredValueEtb, setDeclaredValueEtb] = useState('');

  const defaultRegionId = actor.assignedRegionId ?? catalog.regions[0]?.id ?? 1;
  const [loadingRegionId, setLoadingRegionId] = useState<number>(defaultRegionId);
  const [loadingZoneId, setLoadingZoneId] = useState<number>(0);
  const [loadingWoredaId, setLoadingWoredaId] = useState<number>(0);
  const [loadingStationId, setLoadingStationId] = useState<number>(actor.assignedStationId ?? 0);

  const [destinationRegionId, setDestinationRegionId] = useState<number>(catalog.regions[1]?.id ?? defaultRegionId);
  const [destinationZoneId, setDestinationZoneId] = useState<number>(0);
  const [destinationWoredaId, setDestinationWoredaId] = useState<number>(0);

  const [vehicleId, setVehicleId] = useState<number>(0);
  const [driverId, setDriverId] = useState<number>(0);
  const [journeyId, setJourneyId] = useState<string>('');
  const [isDemo, setIsDemo] = useState<boolean>(true);
  const [saveAsDraft, setSaveAsDraft] = useState<boolean>(false);
  const [allowDuplicateOverride, setAllowDuplicateOverride] = useState<boolean>(false);
  const [feePreview, setFeePreview] = useState<FeePreview | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [qrModal, setQrModal] = useState<{ code: string; qrDataUrl: string; owner: string; fee: string } | null>(null);
  const [cancelModal, setCancelModal] = useState<{ id: number; code: string; reason: string } | null>(null);
  const [correctModal, setCorrectModal] = useState<{
    id: number;
    code: string;
    registrationStatus: string;
    description: string;
    weight: string;
    packageCount: string;
    reason: string;
  } | null>(null);

  // Sync cascading loading geography
  const loadingZones = catalog.zones.filter((z) => z.regionId === loadingRegionId);
  const loadingWoredas = catalog.woredas.filter((w) => w.zoneId === loadingZoneId);
  const regionStations = catalog.loadingStations.filter((s) => s.regionId === loadingRegionId);
  const destZones = catalog.zones.filter((z) => z.regionId === destinationRegionId);
  const destWoredas = catalog.woredas.filter((w) => w.zoneId === destinationZoneId);

  useEffect(() => {
    if (loadingZones.length > 0 && !loadingZones.some((z) => z.id === loadingZoneId)) {
      setLoadingZoneId(loadingZones[0].id);
    }
  }, [loadingRegionId, loadingZones, loadingZoneId]);

  useEffect(() => {
    if (loadingWoredas.length > 0 && !loadingWoredas.some((w) => w.id === loadingWoredaId)) {
      setLoadingWoredaId(loadingWoredas[0].id);
    }
  }, [loadingZoneId, loadingWoredas, loadingWoredaId]);

  useEffect(() => {
    if (regionStations.length > 0 && !regionStations.some((s) => s.id === loadingStationId)) {
      setLoadingStationId(regionStations[0].id);
    }
  }, [loadingRegionId, regionStations, loadingStationId]);

  useEffect(() => {
    if (destZones.length > 0 && !destZones.some((z) => z.id === destinationZoneId)) {
      setDestinationZoneId(destZones[0].id);
    } else if (destZones.length === 0) {
      setDestinationZoneId(0);
    }
  }, [destinationRegionId, destZones, destinationZoneId]);

  useEffect(() => {
    if (destWoredas.length > 0 && !destWoredas.some((w) => w.id === destinationWoredaId)) {
      setDestinationWoredaId(destWoredas[0].id);
    } else if (destWoredas.length === 0) {
      setDestinationWoredaId(0);
    }
  }, [destinationZoneId, destWoredas, destinationWoredaId]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const canReadFleet = actor.roleCode !== 'CARGO_OWNER';
      const [cargoRes, vehRes, jrnRes] = await Promise.all([
        apiFetch<{ cargos: CargoMovementRow[] }>(
          `/api/cargo?q=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`,
          { requireAuth: true }
        ),
        canReadFleet
          ? apiFetch<{ vehicles: VehicleOption[]; drivers: DriverOption[] }>('/api/vehicles', { requireAuth: true })
          : Promise.resolve({ vehicles: [] as VehicleOption[], drivers: [] as DriverOption[] }),
        apiFetch<{ journeys: JourneyRow[] }>('/api/journeys', { requireAuth: true }),
      ]);
      setCargos(cargoRes.cargos);
      setVehicles(vehRes.vehicles);
      setDrivers(vehRes.drivers);
      setJourneys(jrnRes.journeys);
      if (!vehicleId && vehRes.vehicles[0]) setVehicleId(vehRes.vehicles[0].id);
      if (!driverId && vehRes.drivers[0]) setDriverId(vehRes.drivers[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load cargo data.');
    } finally {
      setLoading(false);
    }
  }, [actor.roleCode, search, statusFilter, vehicleId, driverId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (subView !== 'register') return;
    const w = Number(weight);
    if (!Number.isFinite(w) || w <= 0) return;
    apiFetch<{ preview: FeePreview }>('/api/fees/preview', {
      method: 'POST',
      requireAuth: true,
      body: JSON.stringify({
        weight: w,
        measurementUnit,
        packageCount: Number(packageCount || 1),
        cargoCategoryId,
        loadingRegionId,
      }),
    })
      .then((res) => setFeePreview(res.preview))
      .catch(() => setFeePreview(null));
  }, [subView, weight, measurementUnit, packageCount, cargoCategoryId, loadingRegionId]);

  const handleRegisterCargo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ cargo: CargoMovementRow; feeCalculation: FeePreview; qrDataUrl: string }>(
        '/api/cargo',
        {
          method: 'POST',
          requireAuth: true,
          body: JSON.stringify({
            ownerName,
            ownerPhone,
            ownerBusinessId: ownerBusinessId || null,
            cargoCategoryId,
            description,
            weight: Number(weight),
            measurementUnit,
            packageCount: Number(packageCount || 1),
            declaredValueEtb: declaredValueEtb ? Number(declaredValueEtb) : null,
            loadingRegionId,
            loadingZoneId,
            loadingWoredaId,
            loadingStationId,
            destinationRegionId,
            destinationZoneId: destinationZoneId || null,
            destinationWoredaId: destinationWoredaId || null,
            vehicleId,
            driverId,
            journeyId: journeyId ? Number(journeyId) : null,
            saveAsDraft,
            isDemo,
            allowDuplicateOverride,
          }),
        }
      );

      setSuccessMsg(`Cargo Movement ${res.cargo.cargoMovementId} registered and persisted to PostgreSQL.`);
      setQrModal({
        code: res.cargo.cargoMovementId,
        qrDataUrl: res.qrDataUrl,
        owner: ownerName,
        fee: formatEtb(res.cargo.applicableFeeEtb),
      });
      setOwnerName('');
      setOwnerPhone('');
      setDescription('');
      setAllowDuplicateOverride(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cargo registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (id: number, status: 'VERIFIED' | 'APPROVED' | 'CANCELLED', reason = '') => {
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/cargo/${id}/status`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ status, reason }),
      });
      setSuccessMsg(`Cargo status updated to ${status}.`);
      setCancelModal(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update cargo status.');
    }
  };

  const handleCorrectCargo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctModal) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ pendingApproval: boolean; message?: string }>(`/api/cargo/${correctModal.id}/correct`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          description: correctModal.description,
          weight: Number(correctModal.weight),
          packageCount: Number(correctModal.packageCount),
          reason: correctModal.reason,
        }),
      });
      setSuccessMsg(
        res.pendingApproval
          ? res.message || `Correction for ${correctModal.code} submitted for Maker-Checker dual approval.`
          : `Cargo movement ${correctModal.code} updated and logged in audit trail.`
      );
      setCorrectModal(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit cargo correction.');
    }
  };

  const openQrForRow = async (row: CargoMovementRow) => {
    try {
      const res = await apiFetch<{ dataUrl: string }>(`/api/qr?value=${encodeURIComponent(row.cargoMovementId)}`);
      setQrModal({
        code: row.cargoMovementId,
        qrDataUrl: res.dataUrl,
        owner: row.ownerName,
        fee: formatEtb(row.applicableFeeEtb),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to render QR code.');
    }
  };

  const canVerifyQueue = [
    'FEDERAL_SUPER_ADMIN',
    'REGIONAL_ADMIN',
    'FEDERAL_OFFICER',
    'REGIONAL_TRANSPORT_OFFICER',
    'LOADING_STATION_ADMIN',
    'AUDITOR',
  ].includes(actor.roleCode);

  const cargoTabs: Array<{ id: 'registry' | 'register' | 'verification' | 'categories'; label: string; route: string; hidden?: boolean }> = [
    { id: 'registry', label: 'Cargo Movements', route: 'cargo-registry' },
    { id: 'register', label: 'New Cargo Registration', route: 'register-cargo', hidden: !actor.permissions.includes('CREATE') },
    { id: 'verification', label: 'Verification Queue', route: 'cargo-verification', hidden: !canVerifyQueue },
    { id: 'categories', label: 'Cargo Categories', route: 'cargo-categories' },
  ];

  const tabBar = (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3">
      {cargoTabs
        .filter((t) => !t.hidden)
        .map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setSubView(t.id);
              setStatusFilter(t.id === 'verification' ? 'DRAFT' : '');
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
  );

  if (subView === 'categories') {
    return (
      <div className="space-y-4">
        {tabBar}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h1 className="font-display text-lg font-bold text-[#0B192C]">Authorized Cargo Categories</h1>
            <p className="text-xs text-slate-500 mt-0.5">Multilingual classification table (English · Amharic · Afaan Oromoo)</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Code</th>
                  <th className="text-left px-4 py-3 font-semibold">English</th>
                  <th className="text-left px-4 py-3 font-semibold">Amharic (አማርኛ)</th>
                  <th className="text-left px-4 py-3 font-semibold">Afaan Oromoo</th>
                  <th className="text-left px-4 py-3 font-semibold">Scope</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {catalog.cargoCategories.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono-data font-semibold text-[#0B192C]">{c.code}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{c.nameEn}</td>
                    <td className="px-4 py-3 text-slate-700">{c.nameAm}</td>
                    <td className="px-4 py-3 text-slate-700">{c.nameOm}</td>
                    <td className="px-4 py-3 text-slate-500">{c.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {tabBar}
      {error && <div className="p-4 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{error}</div>}
      {successMsg && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">{successMsg}</div>
      )}

      {subView === 'register' && (
        <form onSubmit={handleRegisterCargo} className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h1 className="font-display text-lg font-bold text-[#0B192C]">Register Domestic Cargo Movement</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Assigns a unique Cargo Movement ID (ECC-YYYY-NNNNNN) and supports multi-merchant consolidation on one truck journey.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-md">
              <input type="checkbox" checked={isDemo} onChange={(e) => setIsDemo(e.target.checked)} />
              Tag as DEMO Record (Isolated Evaluation)
            </label>
          </div>

          {/* 1. Cargo Owner */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">01. Cargo Owner / Merchant</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name or Business Name *</label>
                <input
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="e.g. Abay Trading PLC"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ethiopian Phone (+251 / 09) *</label>
                <input
                  required
                  value={ownerPhone}
                  onChange={(e) => setOwnerPhone(e.target.value)}
                  placeholder="+251911223344"
                  className="w-full px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Business TIN / ID (Optional)</label>
                <input
                  value={ownerBusinessId}
                  onChange={(e) => setOwnerBusinessId(e.target.value)}
                  placeholder="Optional business registration"
                  className="w-full px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
              </div>
            </div>
          </div>

          {/* 2. Cargo Specification */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">02. Cargo & Verified Weight</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cargo Category *</label>
                <select
                  value={cargoCategoryId}
                  onChange={(e) => setCargoCategoryId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {catalog.cargoCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Cargo Description *</label>
                <input
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Specify goods, packaging, and consignment notes"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Verified Quantity / Weight *</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.1"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Measurement Unit *</label>
                <select
                  value={measurementUnit}
                  onChange={(e) => setMeasurementUnit(e.target.value as typeof measurementUnit)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="KG">Kilogram (kg)</option>
                  <option value="QUINTAL">Quintal (100 kg)</option>
                  <option value="TONNE">Metric Tonne (1,000 kg)</option>
                  <option value="PACKAGE">Package</option>
                  <option value="SHIPMENT">Whole Shipment</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Packages</label>
                <input
                  type="number"
                  min="1"
                  value={packageCount}
                  onChange={(e) => setPackageCount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Declared Value ETB (Optional)</label>
                <input
                  type="number"
                  min="0"
                  value={declaredValueEtb}
                  onChange={(e) => setDeclaredValueEtb(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md"
                />
              </div>
            </div>
          </div>

          {/* 3. Loading & Destination Geography + Vehicle / Shared Journey */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              03. Origin, Destination & Transport Journey Assignment
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Loading Region *</label>
                <select
                  value={loadingRegionId}
                  onChange={(e) => setLoadingRegionId(Number(e.target.value))}
                  disabled={Boolean(actor.assignedRegionId && actor.scopeLevel !== 'FEDERAL')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {catalog.regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Loading Zone *</label>
                <select
                  value={loadingZoneId}
                  onChange={(e) => setLoadingZoneId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {loadingZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Loading Woreda *</label>
                <select
                  value={loadingWoredaId}
                  onChange={(e) => setLoadingWoredaId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {loadingWoredas.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Loading Station *</label>
                <select
                  value={loadingStationId}
                  onChange={(e) => setLoadingStationId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {regionStations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Destination Region *</label>
                <select
                  value={destinationRegionId}
                  onChange={(e) => setDestinationRegionId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {catalog.regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nameEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Destination Woreda</label>
                <select
                  value={destinationWoredaId}
                  onChange={(e) => setDestinationWoredaId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value={0}>Region Center / Unspecified</option>
                  {destWoredas.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.nameEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Transport Vehicle *</label>
                <select
                  value={vehicleId}
                  onChange={(e) => setVehicleId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md bg-white"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plateNumber} ({v.vehicleType})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Driver *</label>
                <select
                  value={driverId}
                  onChange={(e) => setDriverId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Consolidate onto Existing Truck Journey (Multi-Merchant Support)
              </label>
              <select
                value={journeyId}
                onChange={(e) => setJourneyId(e.target.value)}
                className="w-full md:w-1/2 px-3 py-2 text-sm font-mono-data border border-slate-300 rounded-md bg-white"
              >
                <option value="">Create New Truck Journey Automatically</option>
                {journeys
                  .filter((j) => !['DELIVERY_COMPLETED', 'CANCELLED'].includes(j.status))
                  .map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.journeyCode} · {j.vehiclePlateNumber} ({j.originRegionName} → {j.destinationRegionName}, {j.shipmentCount} existing shipments)
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {/* 4. Authorized Fee Preview */}
          {feePreview && (
            <div className="bg-slate-50 border border-slate-200 rounded-md p-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-slate-700">
                    Calculated Official / Demonstration Registration Fee
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">{feePreview.breakdownText}</div>
                  <div className="text-[11px] text-amber-800 mt-1">{feePreview.legalDisclaimer}</div>
                </div>
                <div className="text-xl font-bold font-mono-data text-[#0B192C]">
                  {formatEtb(feePreview.applicableFeeEtb)}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={saveAsDraft} onChange={(e) => setSaveAsDraft(e.target.checked)} />
                Save as Draft (requires verification)
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={allowDuplicateOverride}
                  onChange={(e) => setAllowDuplicateOverride(e.target.checked)}
                />
                Allow Separate Consignment Override
              </label>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 bg-[#0B192C] text-white text-sm font-semibold rounded-md hover:bg-slate-800 transition-colors disabled:opacity-60"
            >
              {submitting ? 'Registering Cargo...' : 'Generate Cargo Movement ID & QR'}
            </button>
          </div>
        </form>
      )}

      {/* Cargo Registry & Verification Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#0B192C]">
              {subView === 'verification' ? 'Cargo Verification Queue' : 'Registered Cargo Movements'}
            </h2>
            <p className="text-xs text-slate-500">Each merchant consignment retains an independent Cargo Movement ID and payment ledger.</p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, owner, plate..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">All Statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="VERIFIED">Verified</option>
              <option value="APPROVED">Approved</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-3 font-semibold">Cargo Movement ID</th>
                <th className="text-left px-4 py-3 font-semibold">Cargo Owner</th>
                <th className="text-left px-4 py-3 font-semibold">Route & Journey</th>
                <th className="text-right px-4 py-3 font-semibold">Weight</th>
                <th className="text-right px-4 py-3 font-semibold">Fee (ETB)</th>
                <th className="text-left px-4 py-3 font-semibold">Status</th>
                <th className="text-right px-4 py-3 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Loading cargo registry...
                  </td>
                </tr>
              ) : cargos.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No cargo movements match the selected filters.
                  </td>
                </tr>
              ) : (
                cargos.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedCargo(row)}
                    className={`cursor-pointer transition-colors ${
                      selectedCargo?.id === row.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-mono-data font-semibold text-[#0B192C]">{row.cargoMovementId}</div>
                      <div className="text-[11px] text-slate-500">
                        {row.categoryName}
                        {row.isDemo ? ' · DEMO' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{row.ownerName}</div>
                      <div className="text-[11px] font-mono-data text-slate-500">{row.ownerPhone}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-800">
                        {row.loadingRegionName} → {row.destinationRegionName}
                      </div>
                      <div className="text-[11px] font-mono-data text-slate-500">
                        {row.vehiclePlateNumber} · {row.journeyCode ?? 'Unassigned'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data">
                      {Number(row.weightKg).toLocaleString()} kg
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-mono-data font-medium">{formatEtb(row.applicableFeeEtb)}</div>
                      <div className="text-[11px] text-slate-500">{row.paymentStatus}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-semibold ${
                          row.registrationStatus === 'APPROVED'
                            ? 'text-emerald-700'
                            : row.registrationStatus === 'CANCELLED'
                              ? 'text-red-700'
                              : row.registrationStatus === 'VERIFIED'
                                ? 'text-blue-700'
                                : 'text-amber-700'
                        }`}
                      >
                        {row.registrationStatus}
                      </span>
                      <div className="text-[11px] text-slate-400">{formatEthiopianDateHint(row.createdAt).split('(')[0]}</div>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => void openQrForRow(row)}
                        className="px-2 py-1 border border-slate-300 rounded text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                      >
                        <QrCode className="w-3 h-3" /> QR
                      </button>
                      {row.registrationStatus === 'DRAFT' && actor.permissions.includes('VERIFY') && (
                        <button
                          onClick={() => void handleStatusChange(row.id, 'VERIFIED')}
                          className="px-2 py-1 bg-blue-700 text-white rounded hover:bg-blue-800 inline-flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" /> Verify
                        </button>
                      )}
                      {row.registrationStatus === 'VERIFIED' && actor.permissions.includes('APPROVE') && (
                        <button
                          onClick={() => void handleStatusChange(row.id, 'APPROVED')}
                          className="px-2 py-1 bg-emerald-700 text-white rounded hover:bg-emerald-800"
                        >
                          Approve
                        </button>
                      )}
                      {row.registrationStatus !== 'CANCELLED' &&
                        ['FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN', 'CARGO_REGISTRATION_OFFICER'].includes(
                          actor.roleCode
                        ) && (
                          <button
                            onClick={() =>
                              setCorrectModal({
                                id: row.id,
                                code: row.cargoMovementId,
                                registrationStatus: row.registrationStatus,
                                description: row.description,
                                weight: String(row.quantity || row.weightKg),
                                packageCount: String(row.packageCount),
                                reason: '',
                              })
                            }
                            className="px-2 py-1 border border-slate-300 rounded text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" /> Correct
                          </button>
                        )}
                      {row.registrationStatus !== 'CANCELLED' && actor.permissions.includes('CANCEL') && (
                        <button
                          onClick={() => setCancelModal({ id: row.id, code: row.cargoMovementId, reason: '' })}
                          className="px-2 py-1 text-red-700 hover:underline"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cargo Movement Detail Inspection Panel */}
      {selectedCargo && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Selected Cargo Movement Detail
              </div>
              <h3 className="font-display text-base font-bold text-[#0B192C] mt-0.5">
                {selectedCargo.cargoMovementId} · {selectedCargo.ownerName}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void openQrForRow(selectedCargo)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <QrCode className="w-3.5 h-3.5" /> View &amp; Print QR Tag
              </button>
              <button
                type="button"
                onClick={() => setSelectedCargo(null)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900"
              >
                Close
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
            <div>
              <div className="text-slate-400">Cargo Description</div>
              <div className="font-medium text-slate-900 mt-0.5">{selectedCargo.description}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Category: {selectedCargo.categoryName}</div>
            </div>
            <div>
              <div className="text-slate-400">Origin &amp; Destination</div>
              <div className="font-medium text-slate-900 mt-0.5">
                {selectedCargo.loadingRegionName} → {selectedCargo.destinationRegionName}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Station: {selectedCargo.loadingStationName}</div>
            </div>
            <div>
              <div className="text-slate-400">Fleet &amp; Journey</div>
              <div className="font-mono-data font-medium text-slate-900 mt-0.5">
                {selectedCargo.vehiclePlateNumber} · {selectedCargo.journeyCode || 'Unassigned'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Driver: {selectedCargo.driverName} · Status: {selectedCargo.journeyStatus || '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Weight &amp; Fee Ledger</div>
              <div className="font-mono-data font-bold text-[#0B192C] mt-0.5">
                {Number(selectedCargo.weightKg).toLocaleString()} kg ({selectedCargo.packageCount} pkgs)
              </div>
              <div className="font-mono-data text-[11px] text-slate-600 mt-0.5">
                {formatEtb(selectedCargo.applicableFeeEtb)} · {selectedCargo.paymentStatus}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Inline Cancellation Justification Modal */}
      {cancelModal && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleStatusChange(cancelModal.id, 'CANCELLED', cancelModal.reason.trim());
            }}
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4"
          >
            <div>
              <h3 className="font-display text-base font-bold text-[#0B192C]">Cancel Cargo Movement {cancelModal.code}</h3>
              <p className="text-xs text-slate-500 mt-1">
                Cancelled cargo records are permanently flagged and logged in the immutable audit trail.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mandatory Cancellation Justification *</label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={cancelModal.reason}
                onChange={(e) => setCancelModal({ ...cancelModal, reason: e.target.value })}
                placeholder="State official operational or merchant cancellation reason..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelModal(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md"
              >
                Keep Record
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md">
                Confirm Cancellation
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inline Authorized Correction Modal */}
      {correctModal && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCorrectCargo} className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#0B192C]">Correct Cargo Record {correctModal.code}</h3>
              <p className="text-xs text-slate-500 mt-1">
                {correctModal.registrationStatus === 'APPROVED'
                  ? 'Approved records require Maker-Checker dual approval before changes take effect.'
                  : 'Authorized corrections recalculate fees (if unpaid) and create an audit entry.'}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cargo Description *</label>
              <input
                required
                value={correctModal.description}
                onChange={(e) => setCorrectModal({ ...correctModal, description: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Quantity / Weight *</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.1"
                  value={correctModal.weight}
                  onChange={(e) => setCorrectModal({ ...correctModal, weight: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Packages *</label>
                <input
                  required
                  type="number"
                  min="1"
                  value={correctModal.packageCount}
                  onChange={(e) => setCorrectModal({ ...correctModal, packageCount: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mandatory Audit Justification *</label>
              <textarea
                required
                minLength={5}
                rows={2}
                value={correctModal.reason}
                onChange={(e) => setCorrectModal({ ...correctModal, reason: e.target.value })}
                placeholder="Explain discrepancy or weighbridge correction..."
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCorrectModal(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md">
                {correctModal.registrationStatus === 'APPROVED' ? 'Submit for Dual Approval' : 'Apply Correction'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable QR Modal */}
      {qrModal && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-6 text-center">
            <div className="text-xs font-semibold text-amber-700 mb-1">ETHIO CARGO CONTROL</div>
            <h3 className="font-display text-lg font-bold text-[#0B192C]">{qrModal.code}</h3>
            <p className="text-xs text-slate-500 mt-0.5">{qrModal.owner}</p>
            <img src={qrModal.qrDataUrl} alt={`QR code for ${qrModal.code}`} className="w-44 h-44 mx-auto my-4 border border-slate-200 p-2 rounded" />
            <div className="text-xs font-mono-data text-slate-700 mb-4">Applicable Fee: {qrModal.fee}</div>
            <div className="flex items-center justify-center gap-3 no-print">
              <button
                onClick={() => window.print()}
                className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print Tag
              </button>
              <button
                onClick={() => setQrModal(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
