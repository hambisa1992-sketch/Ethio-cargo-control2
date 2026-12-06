import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatEtb } from '../i18n/translations';
import { ActorProfile, JourneyRow, ReferenceCatalog } from '../types/ecc';
import { LangCode } from '../i18n/translations';
import { EthiopiaMap } from './EthiopiaMap';

interface DashboardResponse {
  emptyBecauseUnassigned?: boolean;
  metrics: {
    totalMovements: number;
    movementsToday: number;
    totalWeightKg: number;
    activeJourneys: number;
    completedDeliveries: number;
    pendingRegistrations: number;
    paymentsRecorded: number;
    verifiedRevenueEtb: number;
    demoMovements?: number;
    productionMovements?: number;
  };
  byRegion: Array<{
    regionId: number;
    code: string;
    nameEn: string;
    latitude: number;
    longitude: number;
    shipmentCount: number;
    weightKg: number;
    demoCount: number;
  }>;
  byCategory: Array<{
    categoryId: number;
    code: string;
    nameEn: string;
    shipmentCount: number;
    weightKg: number;
  }>;
  byStation: Array<{
    stationId: number;
    code: string;
    name: string;
    regionId: number;
    shipmentCount: number;
    weightKg: number;
  }>;
  corridors: Array<{
    origin: string;
    destination: string;
    shipments: number;
    weightKg: number;
  }>;
}

export const OverviewModules: React.FC<{
  mode: 'national' | 'regional' | 'intelligence';
  lang?: LangCode;
  actor: ActorProfile;
  catalog: ReferenceCatalog;
  journeys?: JourneyRow[];
  selectedRegionId?: number | null;
  onSelectRegion?: (regionId: number | null) => void;
  onNavigateRoute?: (route: string) => void;
}> = ({
  mode,
  lang = 'en',
  actor,
  catalog,
  journeys = [],
  selectedRegionId = null,
  onSelectRegion,
  onNavigateRoute,
}) => {
  const [dateRange, setDateRange] = useState<string>('ALL');
  const [regionId, setRegionId] = useState<string>(
    selectedRegionId
      ? String(selectedRegionId)
      : mode === 'regional' && actor.assignedRegionId
        ? String(actor.assignedRegionId)
        : ''
  );
  const [stationId, setStationId] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [journeyStatus, setJourneyStatus] = useState<string>('');
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedRegionId !== undefined && (!actor.assignedRegionId || actor.scopeLevel === 'FEDERAL')) {
      setRegionId(selectedRegionId ? String(selectedRegionId) : '');
    }
  }, [selectedRegionId, actor.assignedRegionId, actor.scopeLevel]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (dateRange) qs.set('dateRange', dateRange);
      if (regionId) qs.set('regionId', regionId);
      if (stationId) qs.set('stationId', stationId);
      if (categoryId) qs.set('categoryId', categoryId);
      if (journeyStatus) qs.set('journeyStatus', journeyStatus);
      const res = await apiFetch<DashboardResponse>(`/api/dashboard?${qs.toString()}`, { requireAuth: true });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load metrics.');
    } finally {
      setLoading(false);
    }
  }, [dateRange, regionId, stationId, categoryId, journeyStatus]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleExportCsv = async () => {
    try {
      const csv = await apiFetch<string>('/api/reports/export', { requireAuth: true });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ethio-cargo-control-${mode}-report.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export CSV.');
    }
  };

  const maxCategoryWeight = Math.max(1, ...(data?.byCategory.map((c) => c.weightKg) || [1]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[#0B192C]">
            {mode === 'national'
              ? 'National Freight Administration Dashboard'
              : mode === 'regional'
                ? 'Regional Government Freight Dashboard'
                : 'National Cargo Intelligence Center'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Metrics computed directly from PostgreSQL · Registered cargo reflects platform entries only (DEMO records labeled explicitly)
          </p>
        </div>

        <div className="flex items-center gap-2 no-print">
          <button
            onClick={() => void loadDashboard()}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          {actor.permissions.includes('EXPORT') && (
            <button
              onClick={handleExportCsv}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          <button
            onClick={() => window.print()}
            className="px-3 py-2 text-xs font-medium bg-[#0B192C] text-white rounded-md hover:bg-slate-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 no-print">
        <select
          value={dateRange}
          onChange={(e) => setDateRange(e.target.value)}
          className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-md"
        >
          <option value="ALL">All Time</option>
          <option value="TODAY">Today</option>
          <option value="YESTERDAY">Yesterday</option>
          <option value="LAST_7_DAYS">Last 7 Days</option>
          <option value="THIS_MONTH">This Month</option>
          <option value="THIS_QUARTER">This Quarter</option>
          <option value="THIS_YEAR">This Year</option>
        </select>

        <select
          value={regionId}
          onChange={(e) => setRegionId(e.target.value)}
          disabled={Boolean(actor.assignedRegionId && actor.scopeLevel !== 'FEDERAL')}
          className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-md disabled:opacity-70"
        >
          <option value="">All Regions</option>
          {catalog.regions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.nameEn}
            </option>
          ))}
        </select>

        <select
          value={stationId}
          onChange={(e) => setStationId(e.target.value)}
          className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-md"
        >
          <option value="">All Loading Stations</option>
          {catalog.loadingStations.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-md"
        >
          <option value="">All Cargo Categories</option>
          {catalog.cargoCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nameEn}
            </option>
          ))}
        </select>

        <select
          value={journeyStatus}
          onChange={(e) => setJourneyStatus(e.target.value)}
          className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-md"
        >
          <option value="">All Journey Statuses</option>
          <option value="REGISTERED">Registered</option>
          <option value="LOADING">Loading</option>
          <option value="IN_TRANSIT">In Transit</option>
          <option value="AT_CHECKPOINT">At Checkpoint</option>
          <option value="DELAYED">Delayed</option>
          <option value="DELIVERY_COMPLETED">Delivery Completed</option>
        </select>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{error}</div>
      )}

      {data?.emptyBecauseUnassigned && (
        <div className="p-6 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
          Your regional account is not yet assigned to a specific region. Ask a Federal Super Administrator to assign your regional jurisdiction in Administration → Users & Permissions.
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Cargo Movements</div>
          <div className="text-2xl font-bold font-mono-data text-[#0B192C] mt-1">
            {loading ? '—' : (data?.metrics.totalMovements ?? 0).toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Today: {data?.metrics.movementsToday ?? 0} · Pending: {data?.metrics.pendingRegistrations ?? 0}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Registered Cargo Weight</div>
          <div className="text-2xl font-bold font-mono-data text-[#0B192C] mt-1">
            {loading ? '—' : `${((data?.metrics.totalWeightKg ?? 0) / 1000).toFixed(2)} t`}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {(data?.metrics.totalWeightKg ?? 0).toLocaleString()} kg total
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Active Truck Journeys</div>
          <div className="text-2xl font-bold font-mono-data text-blue-800 mt-1">
            {loading ? '—' : (data?.metrics.activeJourneys ?? 0).toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Completed Deliveries: {data?.metrics.completedDeliveries ?? 0}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Verified Fee Revenue</div>
          <div className="text-2xl font-bold font-mono-data text-emerald-800 mt-1">
            {loading ? '—' : formatEtb(data?.metrics.verifiedRevenueEtb ?? 0)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Payments Recorded: {data?.metrics.paymentsRecorded ?? 0}
          </div>
        </div>
      </div>

      {/* Map & Category Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7">
          <EthiopiaMap
            lang={lang}
            actor={actor}
            catalog={catalog}
            journeys={journeys}
            selectedRegionId={regionId ? Number(regionId) : null}
            onSelectRegion={(id) => {
              if (!actor.assignedRegionId || actor.scopeLevel === 'FEDERAL') {
                setRegionId(id ? String(id) : '');
                onSelectRegion?.(id);
              }
            }}
            onNavigateRoute={onNavigateRoute}
          />
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5">
          <h3 className="text-sm font-semibold text-slate-900">Cargo Weight by Category</h3>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Registered domestic freight breakdown</p>
          <div className="space-y-3">
            {(data?.byCategory ?? []).map((cat) => (
              <div key={cat.categoryId}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium text-slate-800">{cat.nameEn}</span>
                  <span className="font-mono-data text-slate-600">
                    {cat.weightKg.toLocaleString()} kg · {cat.shipmentCount} shipments
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#0B192C]"
                    style={{ width: `${Math.min(100, (cat.weightKg / maxCategoryWeight) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Loading Stations & Freight Corridors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Loading Station Activity</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Station</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Shipments</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Weight (kg)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.byStation ?? []).map((stn) => (
                  <tr key={stn.stationId} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-800">{stn.name}</td>
                    <td className="px-4 py-2.5 text-right font-mono-data">{stn.shipmentCount}</td>
                    <td className="px-4 py-2.5 text-right font-mono-data">{stn.weightKg.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Active Origin–Destination Corridors</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Corridor</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Shipments</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Weight (kg)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.corridors ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                      No corridor movements match the current filter.
                    </td>
                  </tr>
                ) : (
                  (data?.corridors ?? []).map((cor, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-800">
                        {cor.origin} → {cor.destination}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-data">{cor.shipments}</td>
                      <td className="px-4 py-2.5 text-right font-mono-data">{cor.weightKg.toLocaleString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
