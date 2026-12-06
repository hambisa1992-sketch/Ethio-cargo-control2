import React, { useCallback, useEffect, useState } from 'react';
import { Check, MapPin, RefreshCcw, ShieldAlert, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatEthiopianDateHint } from '../i18n/translations';
import {
  ActorProfile,
  FreightDestinationItem,
  LoadingPointDetailItem,
  ReferenceCatalog,
} from '../types/ecc';

interface UserRow {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  roleCode: string;
  assignedRegionId: number | null;
  assignedZoneId: number | null;
  assignedWoredaId: number | null;
  assignedStationId: number | null;
  institutionName: string | null;
  status: string;
}

interface RoleRow {
  code: string;
  name: string;
  description: string;
  scopeLevel: string;
  permissions: string[];
}

interface ApprovalRow {
  id: number;
  requestType: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
  reason: string;
  status: string;
  requestedByUid: string;
  reviewedByUid: string | null;
  reviewNote: string | null;
  createdAt: string;
}

interface AuditRow {
  id: number;
  correlationId: string;
  actorUid: string;
  actorEmail: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  reason: string | null;
  createdAt: string;
}

export const AdminAndNetworkModule: React.FC<{
  subView: 'stations' | 'geography' | 'users' | 'approvals' | 'audit' | 'settings';
  actor: ActorProfile;
  catalog: ReferenceCatalog;
  onRefreshCatalog: () => Promise<void>;
  onNavigateSubView?: (route: string) => void;
}> = ({ subView: initialSubView, actor, catalog, onRefreshCatalog, onNavigateSubView }) => {
  const [subView, setSubView] = useState(initialSubView);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  // New station form
  const [stnName, setStnName] = useState('');
  const [stnRegionId, setStnRegionId] = useState<number>(actor.assignedRegionId ?? catalog.regions[0]?.id ?? 1);
  const [stnZoneId, setStnZoneId] = useState<number>(catalog.zones[0]?.id ?? 1);
  const [stnWoredaId, setStnWoredaId] = useState<number>(catalog.woredas[0]?.id ?? 1);
  const [stnAddress, setStnAddress] = useState('');

  // GIS Verification Queue, Destinations & Mercato Micro-Locations
  const [loadingPoints, setLoadingPoints] = useState<LoadingPointDetailItem[]>([]);
  const [destinations, setDestinations] = useState<FreightDestinationItem[]>([]);
  const [verifHistory, setVerifHistory] = useState<
    Array<{
      id: number;
      entityType: string;
      entityId: number;
      action: string;
      previousState: string | null;
      newState: string;
      fieldNotes: string | null;
      officerUid: string;
      createdAt: string;
    }>
  >([]);

  // New Destination form
  const [destName, setDestName] = useState('');
  const [destRegionId, setDestRegionId] = useState<number>(actor.assignedRegionId ?? catalog.regions[0]?.id ?? 1);
  const [destCorridor, setDestCorridor] = useState('');
  const [destLat, setDestLat] = useState('9.0300');
  const [destLng, setDestLng] = useState('38.7400');

  // New Micro-Location mapping form
  const [ptName, setPtName] = useState('');
  const [ptLocalName, setPtLocalName] = useState('');
  const [ptCategory, setPtCategory] = useState('TRUCK_PARKING');
  const [ptRegionId, setPtRegionId] = useState<number>(actor.assignedRegionId ?? catalog.regions[0]?.id ?? 1);
  const [ptAddress, setPtAddress] = useState('');
  const [ptDirections, setPtDirections] = useState('');
  const [ptLat, setPtLat] = useState('9.0315');
  const [ptLng, setPtLng] = useState('38.7385');
  const [ptVerifyNow, setPtVerifyNow] = useState(false);

  const loadAdminData = useCallback(async () => {
    setError(null);
    try {
      if (subView === 'users') {
        const res = await apiFetch<{ users: UserRow[]; roles: RoleRow[] }>('/api/admin/users', { requireAuth: true });
        setUsers(res.users);
        setRoles(res.roles);
      } else if (subView === 'approvals') {
        const res = await apiFetch<{ approvals: ApprovalRow[] }>('/api/approvals', { requireAuth: true });
        setApprovals(res.approvals);
      } else if (subView === 'audit') {
        const res = await apiFetch<{ auditLogs: AuditRow[] }>('/api/audit-logs', { requireAuth: true });
        setAuditLogs(res.auditLogs);
      } else if (subView === 'stations' || subView === 'geography') {
        const res = await apiFetch<{
          loadingPoints: LoadingPointDetailItem[];
          destinations: FreightDestinationItem[];
          verificationHistory: typeof verifHistory;
        }>('/api/geography/loading-points', { requireAuth: true });
        setLoadingPoints(res.loadingPoints);
        setDestinations(res.destinations);
        setVerifHistory(res.verificationHistory);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load administrative records.');
    }
  }, [subView]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const handleUpdateUser = async (userId: number, patch: Partial<UserRow>) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify(patch),
      });
      setSuccessMsg('User role & jurisdiction updated and recorded in audit log.');
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user.');
    }
  };

  const handleDecision = async (approvalId: number, decision: 'APPROVED' | 'REJECTED') => {
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/approvals/${approvalId}/decide`, {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({ decision }),
      });
      setSuccessMsg(`Approval request ${decision}.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process decision.');
    }
  };

  const handleCreateStation = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/geography/stations', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          name: stnName,
          regionId: stnRegionId,
          zoneId: stnZoneId,
          woredaId: stnWoredaId,
          address: stnAddress,
        }),
      });
      setSuccessMsg(`Loading Station "${stnName}" created.`);
      setStnName('');
      setStnAddress('');
      await onRefreshCatalog();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create loading station.');
    }
  };

  const handleResetDemo = async () => {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/demo/reset', {
        method: 'POST',
        requireAuth: true,
      });
      setSuccessMsg(res.message);
      await Promise.all([onRefreshCatalog(), loadAdminData()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset demo dataset.');
    }
  };

  const handleToggleDestinationStatus = async (dest: FreightDestinationItem) => {
    setError(null);
    setSuccessMsg(null);
    const nextStatus = dest.verificationStatus === 'VERIFIED' ? 'AWAITING_VERIFICATION' : 'VERIFIED';
    try {
      await apiFetch(`/api/geography/destinations/${dest.id}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify({ verificationStatus: nextStatus }),
      });
      setSuccessMsg(`Destination ${dest.nameEn} set to ${nextStatus}.`);
      await Promise.all([onRefreshCatalog(), loadAdminData()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update destination verification.');
    }
  };

  const handleCreateDestination = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/geography/destinations', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          nameEn: destName,
          regionId: destRegionId,
          corridorName: destCorridor,
          latitude: Number(destLat),
          longitude: Number(destLng),
          verificationStatus: 'AWAITING_VERIFICATION',
        }),
      });
      setSuccessMsg(`Destination ${destName} saved as AWAITING VERIFICATION.`);
      setDestName('');
      setDestCorridor('');
      await Promise.all([onRefreshCatalog(), loadAdminData()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create destination.');
    }
  };

  const handleCreateMicroPoint = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/geography/loading-points', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          name: ptName,
          localName: ptLocalName || undefined,
          pointCategory: ptCategory,
          regionId: ptRegionId,
          address: ptAddress,
          directionsText: ptDirections || undefined,
          latitude: Number(ptLat),
          longitude: Number(ptLng),
          verifyImmediately: ptVerifyNow,
          isPubliclyVisible: ptVerifyNow,
        }),
      });
      setSuccessMsg(`Mapped point "${ptName}" saved.`);
      setPtName('');
      setPtLocalName('');
      setPtAddress('');
      setPtDirections('');
      await Promise.all([onRefreshCatalog(), loadAdminData()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save mapped loading point.');
    }
  };

  const handleUpdateLoadingPoint = async (
    pointId: number,
    patch: Partial<{
      operationalStatus: string;
      verificationStatus: string;
      isPubliclyVisible: boolean;
      lastStatusNote: string;
    }>
  ) => {
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/geography/loading-points/${pointId}`, {
        method: 'PATCH',
        requireAuth: true,
        body: JSON.stringify(patch),
      });
      setSuccessMsg('Loading point status/verification updated and logged.');
      await Promise.all([onRefreshCatalog(), loadAdminData()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update loading point.');
    }
  };

  return (
    <div className="space-y-6">
      {(subView === 'stations' || subView === 'geography') && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => {
              setSubView('stations');
              onNavigateSubView?.('loading-stations');
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subView === 'stations'
                ? 'bg-[#0B192C] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Loading Stations
          </button>
          <button
            type="button"
            onClick={() => {
              setSubView('geography');
              onNavigateSubView?.('geography');
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subView === 'geography'
                ? 'bg-[#0B192C] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            Regions, Zones &amp; Woredas
          </button>
        </div>
      )}

      {error && <div className="p-4 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">{error}</div>}
      {successMsg && <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">{successMsg}</div>}

      {subView === 'stations' && (
        <>
          {(actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'REGIONAL_ADMIN') && (
            <form onSubmit={handleCreateStation} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h1 className="font-display text-lg font-bold text-[#0B192C]">Add Authorized Loading Station</h1>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <input
                  required
                  value={stnName}
                  onChange={(e) => setStnName(e.target.value)}
                  placeholder="Station Name"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <select value={stnRegionId} onChange={(e) => setStnRegionId(Number(e.target.value))} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                  {catalog.regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nameEn}
                    </option>
                  ))}
                </select>
                <select value={stnZoneId} onChange={(e) => setStnZoneId(Number(e.target.value))} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                  {catalog.zones
                    .filter((z) => z.regionId === stnRegionId)
                    .map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.nameEn}
                      </option>
                    ))}
                </select>
                <select value={stnWoredaId} onChange={(e) => setStnWoredaId(Number(e.target.value))} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                  {catalog.woredas
                    .filter((w) => w.zoneId === stnZoneId)
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.nameEn}
                      </option>
                    ))}
                </select>
                <input
                  required
                  value={stnAddress}
                  onChange={(e) => setStnAddress(e.target.value)}
                  placeholder="Physical Yard / Terminal Address"
                  className="md:col-span-3 px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md">
                Register Loading Station
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-[#0B192C]">National Loading Station Network</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Code</th>
                    <th className="text-left px-4 py-3 font-semibold">Station Name</th>
                    <th className="text-left px-4 py-3 font-semibold">Region</th>
                    <th className="text-left px-4 py-3 font-semibold">Address</th>
                    <th className="text-left px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {catalog.loadingStations.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-3 font-mono-data font-semibold text-[#0B192C]">{s.code}</td>
                      <td className="px-4 py-3 font-medium">{s.name}</td>
                      <td className="px-4 py-3">{catalog.regions.find((r) => r.id === s.regionId)?.nameEn}</td>
                      <td className="px-4 py-3 text-slate-600">{s.address}</td>
                      <td className="px-4 py-3 text-emerald-700 font-semibold">{s.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#0B192C]">
                  GIS Loading Points, Mercato Micro-Locations &amp; Verification Queue
                </h2>
                <p className="text-xs text-slate-500">
                  Minalesh Tera (REF-AA-MINALESH) and unverified points remain hidden from public listings unless verified by Federal Super Admin or Regional Admin.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Point &amp; Local Tera</th>
                    <th className="text-left px-4 py-3 font-semibold">Category</th>
                    <th className="text-left px-4 py-3 font-semibold">Operational Status</th>
                    <th className="text-left px-4 py-3 font-semibold">Verification / Public</th>
                    <th className="text-right px-4 py-3 font-semibold">Officer Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingPoints.map((pt) => {
                    const canPublish = actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'REGIONAL_ADMIN';
                    return (
                      <tr key={pt.id} className={pt.verificationStatus !== 'VERIFIED' ? 'bg-amber-50/40' : ''}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#0B192C]">{pt.name}</div>
                          <div className="font-mono-data text-[11px] text-slate-500">
                            {pt.code} {pt.localName ? `· ${pt.localName}` : ''} · {pt.latitude.toFixed(4)}, {pt.longitude.toFixed(4)}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono-data text-[11px] text-slate-700">
                          {pt.pointCategory.replace(/_/g, ' ')}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            disabled={!['FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'LOADING_STATION_ADMIN'].includes(actor.roleCode)}
                            value={pt.operationalStatus}
                            onChange={(e) =>
                              void handleUpdateLoadingPoint(pt.id, { operationalStatus: e.target.value })
                            }
                            className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          >
                            <option value="OPEN">OPEN</option>
                            <option value="TEMPORARILY_CLOSED">TEMPORARILY CLOSED</option>
                            <option value="FULL">FULL</option>
                            <option value="NOT_OPERATIONAL">NOT OPERATIONAL</option>
                            <option value="UNDER_VERIFICATION">UNDER VERIFICATION</option>
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <div className={`font-semibold ${pt.verificationStatus === 'VERIFIED' ? 'text-emerald-700' : 'text-amber-800'}`}>
                            {pt.verificationStatus}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {pt.isPubliclyVisible ? 'Publicly Visible' : 'Hidden from Public'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          {canPublish && pt.verificationStatus !== 'VERIFIED' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateLoadingPoint(pt.id, {
                                  verificationStatus: 'VERIFIED',
                                  isPubliclyVisible: true,
                                  operationalStatus: 'OPEN',
                                  lastStatusNote: 'Field verified and published by authorized administrator.',
                                })
                              }
                              className="px-2.5 py-1 bg-emerald-700 text-white rounded text-[11px] font-semibold"
                            >
                              Verify &amp; Publish
                            </button>
                          )}
                          {canPublish && pt.isPubliclyVisible && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateLoadingPoint(pt.id, {
                                  verificationStatus: 'UNVERIFIED',
                                  isPubliclyVisible: false,
                                  lastStatusNote: 'Held unverified from public view by administrator.',
                                })
                              }
                              className="px-2.5 py-1 border border-amber-400 text-amber-900 rounded text-[11px]"
                            >
                              Hold Unverified
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {(actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'REGIONAL_ADMIN' || actor.roleCode === 'LOADING_STATION_ADMIN') && (
            <form onSubmit={handleCreateMicroPoint} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-blue-700" />
                <h2 className="font-display text-base font-bold text-[#0B192C]">
                  Map Micro-Location (Truck Parking, Gate, Loading Bay, Reference)
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  required
                  value={ptName}
                  onChange={(e) => setPtName(e.target.value)}
                  placeholder="Point Name (e.g. Mercato West Truck Bay)"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                <input
                  value={ptLocalName}
                  onChange={(e) => setPtLocalName(e.target.value)}
                  placeholder="Local Name / Tera (Optional)"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                <select
                  value={ptCategory}
                  onChange={(e) => setPtCategory(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="TRUCK_PARKING">TRUCK_PARKING</option>
                  <option value="LOADING_AREA">LOADING_AREA</option>
                  <option value="UNLOADING_AREA">UNLOADING_AREA</option>
                  <option value="WAREHOUSE">WAREHOUSE</option>
                  <option value="DEPARTURE_GATE">DEPARTURE_GATE</option>
                  <option value="TRUCK_ROAD">TRUCK_ROAD</option>
                  <option value="RESTRICTED_ZONE">RESTRICTED_ZONE</option>
                  <option value="REFERENCE_LANDMARK">REFERENCE_LANDMARK</option>
                </select>
                <select
                  value={ptRegionId}
                  onChange={(e) => setPtRegionId(Number(e.target.value))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {catalog.regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nameEn}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={ptAddress}
                  onChange={(e) => setPtAddress(e.target.value)}
                  placeholder="Street / Sub-City Address"
                  className="md:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={ptLat}
                  onChange={(e) => setPtLat(e.target.value)}
                  placeholder="Latitude"
                  className="px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={ptLng}
                  onChange={(e) => setPtLng(e.target.value)}
                  placeholder="Longitude"
                  className="px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
                />
                <input
                  value={ptDirections}
                  onChange={(e) => setPtDirections(e.target.value)}
                  placeholder="Merchant directions / notes"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                {(actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'REGIONAL_ADMIN') ? (
                  <label className="text-xs flex items-center gap-2 text-slate-700">
                    <input type="checkbox" checked={ptVerifyNow} onChange={(e) => setPtVerifyNow(e.target.checked)} />
                    Verify and publish immediately (otherwise saved Under Verification)
                  </label>
                ) : (
                  <span className="text-xs text-slate-500">Submitted Under Verification for Regional/Federal review.</span>
                )}
                <button type="submit" className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md">
                  Save Mapped Point
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {subView === 'geography' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h1 className="font-display text-lg font-bold text-[#0B192C]">Public Freight Destinations &amp; Verification Status</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Only VERIFIED destinations publish active loading locations to the public discovery portal.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Destination</th>
                    <th className="text-left px-4 py-3 font-semibold">Corridor</th>
                    <th className="text-left px-4 py-3 font-semibold">Coordinates</th>
                    <th className="text-left px-4 py-3 font-semibold">Verification Status</th>
                    <th className="text-right px-4 py-3 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {destinations.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-3 font-semibold text-[#0B192C]">
                        {d.nameEn} <span className="text-slate-500 font-normal">· {d.nameAm}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{d.corridorName}</td>
                      <td className="px-4 py-3 font-mono-data text-slate-500">
                        {d.latitude.toFixed(4)}, {d.longitude.toFixed(4)}
                      </td>
                      <td className={`px-4 py-3 font-semibold ${d.verificationStatus === 'VERIFIED' ? 'text-emerald-700' : 'text-amber-800'}`}>
                        {d.verificationStatus}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {(actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'REGIONAL_ADMIN') && (
                          <button
                            type="button"
                            onClick={() => void handleToggleDestinationStatus(d)}
                            className="px-2.5 py-1 text-[11px] font-semibold border border-slate-300 rounded hover:bg-slate-50"
                          >
                            {d.verificationStatus === 'VERIFIED' ? 'Mark Awaiting Verification' : 'Verify Destination'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {(actor.roleCode === 'FEDERAL_SUPER_ADMIN' || actor.roleCode === 'REGIONAL_ADMIN') && (
            <form onSubmit={handleCreateDestination} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h2 className="font-display text-base font-bold text-[#0B192C]">Register New Freight Destination</h2>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                <input
                  required
                  value={destName}
                  onChange={(e) => setDestName(e.target.value)}
                  placeholder="City Name (EN)"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                <select
                  value={destRegionId}
                  onChange={(e) => setDestRegionId(Number(e.target.value))}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  {catalog.regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nameEn}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={destCorridor}
                  onChange={(e) => setDestCorridor(e.target.value)}
                  placeholder="Corridor Name"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={destLat}
                  onChange={(e) => setDestLat(e.target.value)}
                  placeholder="Latitude"
                  className="px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
                />
                <input
                  required
                  value={destLng}
                  onChange={(e) => setDestLng(e.target.value)}
                  placeholder="Longitude"
                  className="px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md"
                />
              </div>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md">
                Add Destination (Awaiting Verification)
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-[#0B192C]">Configurable Ethiopian Administrative Hierarchy</h2>
              <p className="text-xs text-slate-500 mt-0.5">Regions, City Administrations, Zones, and Woredas (English · Amharic · Afaan Oromoo)</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Code</th>
                    <th className="text-left px-4 py-3 font-semibold">Region (EN)</th>
                    <th className="text-left px-4 py-3 font-semibold">Amharic (አማርኛ)</th>
                    <th className="text-left px-4 py-3 font-semibold">Afaan Oromoo</th>
                    <th className="text-right px-4 py-3 font-semibold">Zones / Stations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {catalog.regions.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3 font-mono-data font-semibold text-[#0B192C]">{r.code}</td>
                      <td className="px-4 py-3 font-medium">{r.nameEn}</td>
                      <td className="px-4 py-3">{r.nameAm}</td>
                      <td className="px-4 py-3">{r.nameOm}</td>
                      <td className="px-4 py-3 text-right font-mono-data">
                        {catalog.zones.filter((z) => z.regionId === r.id).length} zones ·{' '}
                        {catalog.loadingStations.filter((s) => s.regionId === r.id).length} stations
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {verifHistory.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-sm font-semibold text-[#0B192C] mb-3">Recent GIS Verification Audit Records</h3>
              <div className="space-y-2 text-xs">
                {verifHistory.slice(0, 8).map((vh) => (
                  <div key={vh.id} className="flex flex-wrap justify-between gap-2 py-1.5 border-b border-slate-100">
                    <span>
                      <strong className="font-mono-data">{vh.entityType} #{vh.entityId}</strong> · {vh.action} ({vh.previousState || 'NEW'} → {vh.newState})
                      {vh.fieldNotes ? ` · ${vh.fieldNotes}` : ''}
                    </span>
                    <span className="font-mono-data text-slate-400">{formatEthiopianDateHint(vh.createdAt).split('(')[0]}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {subView === 'users' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h1 className="font-display text-lg font-bold text-[#0B192C]">Government & Platform Users</h1>
              <p className="text-xs text-slate-500">Assign least-privilege roles, regional jurisdictions, and loading stations.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">User</th>
                    <th className="text-left px-4 py-3 font-semibold">Role</th>
                    <th className="text-left px-4 py-3 font-semibold">Assigned Region</th>
                    <th className="text-left px-4 py-3 font-semibold">Zone / Woreda</th>
                    <th className="text-left px-4 py-3 font-semibold">Assigned Station</th>
                    <th className="text-left px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const regionZones = u.assignedRegionId
                    ? catalog.zones.filter((z) => z.regionId === u.assignedRegionId)
                    : [];
                  const zoneWoredas = u.assignedZoneId
                    ? catalog.woredas.filter((w) => w.zoneId === u.assignedZoneId)
                    : [];
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{u.fullName}</div>
                        <div className="font-mono-data text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          disabled={actor.roleCode !== 'FEDERAL_SUPER_ADMIN'}
                          value={u.roleCode}
                          onChange={(e) => void handleUpdateUser(u.id, { roleCode: e.target.value })}
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          {roles.map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          disabled={actor.roleCode !== 'FEDERAL_SUPER_ADMIN'}
                          value={u.assignedRegionId ?? ''}
                          onChange={(e) =>
                            void handleUpdateUser(u.id, {
                              assignedRegionId: e.target.value ? Number(e.target.value) : null,
                              assignedZoneId: null,
                              assignedWoredaId: null,
                            })
                          }
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="">National / Unscoped</option>
                          {catalog.regions.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.nameEn}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 space-y-1">
                        <select
                          disabled={actor.roleCode !== 'FEDERAL_SUPER_ADMIN' || !u.assignedRegionId}
                          value={u.assignedZoneId ?? ''}
                          onChange={(e) =>
                            void handleUpdateUser(u.id, {
                              assignedZoneId: e.target.value ? Number(e.target.value) : null,
                              assignedWoredaId: null,
                            })
                          }
                          className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="">All Zones</option>
                          {regionZones.map((z) => (
                            <option key={z.id} value={z.id}>
                              {z.nameEn}
                            </option>
                          ))}
                        </select>
                        <select
                          disabled={actor.roleCode !== 'FEDERAL_SUPER_ADMIN' || !u.assignedZoneId}
                          value={u.assignedWoredaId ?? ''}
                          onChange={(e) =>
                            void handleUpdateUser(u.id, {
                              assignedWoredaId: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="">All Woredas</option>
                          {zoneWoredas.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.nameEn}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          disabled={actor.roleCode !== 'FEDERAL_SUPER_ADMIN'}
                          value={u.assignedStationId ?? ''}
                          onChange={(e) =>
                            void handleUpdateUser(u.id, { assignedStationId: e.target.value ? Number(e.target.value) : null })
                          }
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="">None</option>
                          {catalog.loadingStations.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 font-semibold text-emerald-700">{u.status}</td>
                    </tr>
                  );
                })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-[#0B192C]">13-Role RBAC Permission Matrix</h2>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Role</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Scope</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Permissions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roles.map((r) => (
                  <tr key={r.code}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{r.name}</td>
                    <td className="px-4 py-2.5 font-mono-data text-slate-600">{r.scopeLevel}</td>
                    <td className="px-4 py-2.5 font-mono-data text-slate-600">{r.permissions.join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subView === 'approvals' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h1 className="font-display text-lg font-bold text-[#0B192C]">Maker-Checker Approval Queue</h1>
            <p className="text-xs text-slate-500">Server-enforced separation of duties: requesters cannot approve their own requests.</p>
          </div>
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-4 py-3 font-semibold">Type & Entity</th>
                <th className="text-left px-4 py-3 font-semibold">Reason</th>
                <th className="text-left px-4 py-3 font-semibold">Status</th>
                <th className="text-right px-4 py-3 font-semibold">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {approvals.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                    No pending maker-checker requests.
                  </td>
                </tr>
              ) : (
                approvals.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{a.requestType.replace(/_/g, ' ')}</div>
                      <div className="font-mono-data text-[11px] text-slate-500">
                        {a.entityType} #{a.entityId}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{a.reason}</td>
                    <td className="px-4 py-3 font-semibold">{a.status}</td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {a.status === 'PENDING' && a.requestedByUid !== actor.uid && (
                        <>
                          <button
                            onClick={() => void handleDecision(a.id, 'APPROVED')}
                            className="px-2.5 py-1 bg-emerald-700 text-white rounded inline-flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" /> Approve
                          </button>
                          <button
                            onClick={() => void handleDecision(a.id, 'REJECTED')}
                            className="px-2.5 py-1 bg-red-700 text-white rounded inline-flex items-center gap-1"
                          >
                            <X className="w-3 h-3" /> Reject
                          </button>
                        </>
                      )}
                      {a.status === 'PENDING' && a.requestedByUid === actor.uid && (
                        <span className="text-[11px] text-amber-700">Awaiting second checker</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subView === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h1 className="font-display text-lg font-bold text-[#0B192C]">Immutable Accountability & Audit Trail</h1>
            <p className="text-xs text-slate-500">Every sensitive authentication, registration, tariff, payment, and location action.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Timestamp</th>
                  <th className="text-left px-4 py-3 font-semibold">Actor</th>
                  <th className="text-left px-4 py-3 font-semibold">Action</th>
                  <th className="text-left px-4 py-3 font-semibold">Entity</th>
                  <th className="text-left px-4 py-3 font-semibold">Correlation ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono-data text-slate-600 whitespace-nowrap">
                      {formatEthiopianDateHint(log.createdAt)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900">{log.actorEmail || log.actorUid}</div>
                      <div className="text-[11px] text-slate-500">{log.actorRole}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono-data font-semibold text-[#0B192C]">{log.action}</td>
                    <td className="px-4 py-2.5 font-mono-data text-slate-700">
                      {log.entityType} · {log.entityId}
                    </td>
                    <td className="px-4 py-2.5 font-mono-data text-[11px] text-slate-500">{log.correlationId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subView === 'settings' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6">
            <h1 className="font-display text-lg font-bold text-[#0B192C]">System Settings & External Integrations</h1>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4 text-xs">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                <div className="font-semibold text-slate-900">Payment Gateways (Telebirr / Banks)</div>
                <div className="text-amber-800 font-medium mt-1">Disabled — Demonstration Environment</div>
                <p className="text-slate-600 mt-1">Requires official institutional merchant & government treasury credentials before activation.</p>
              </div>
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                <div className="font-semibold text-slate-900">GPS Telematics Provider Adapters</div>
                <div className="text-amber-800 font-medium mt-1">Unconnected — Adapter Interface Ready</div>
                <p className="text-slate-600 mt-1">Manual checkpoint updates and simulated demo events remain clearly distinguished from Live GPS.</p>
              </div>
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                <div className="font-semibold text-slate-900">SMS / Email / WhatsApp Alerts</div>
                <div className="text-amber-800 font-medium mt-1">Disabled Until Authorized Credentials</div>
                <p className="text-slate-600 mt-1">In-app notifications are active for operational workflow tracking.</p>
              </div>
            </div>
          </div>

          {actor.roleCode === 'FEDERAL_SUPER_ADMIN' && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldAlert className="w-4 h-4 text-amber-700" />
                  Resettable Demonstration Environment
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Resets ONLY records flagged as <span className="font-mono-data">isDemo = true</span> (ECC-2026-000001..000003). Real operational records are preserved untouched.
                </p>
              </div>
              <button
                onClick={() => void handleResetDemo()}
                className="px-4 py-2 text-xs font-semibold bg-amber-700 text-white rounded-md hover:bg-amber-800 inline-flex items-center gap-1.5"
              >
                <RefreshCcw className="w-3.5 h-3.5" /> Reset Demo Records
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
