import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CheckSquare,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  Globe,
  Landmark,
  LogOut,
  Map as MapIcon,
  MapPin,
  Menu,
  Navigation,
  PackagePlus,
  Route,
  Search,
  Settings,
  ShieldCheck,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase';
import { apiFetch } from './lib/api';
import { LangCode, TRANSLATIONS } from './i18n/translations';
import {
  ActorProfile,
  CargoMovementRow,
  GlobalSearchResult,
  JourneyRow,
  ReferenceCatalog,
  VehicleRow,
} from './types/ecc';
import { PublicPortal } from './components/PublicPortal';
import { OverviewModules } from './components/OverviewModules';
import { NationalLiveMap } from './components/NationalLiveMap';
import { CargoModule } from './components/CargoModule';
import { TransportModule } from './components/TransportModule';
import { RevenueModule } from './components/RevenueModule';
import { AdminAndNetworkModule } from './components/AdminAndNetworkModule';

export type WorkspaceRoute =
  | 'national-dashboard'
  | 'national-live-map'
  | 'mercato-operations'
  | 'regional-dashboard'
  | 'cargo-intelligence'
  | 'register-cargo'
  | 'cargo-registry'
  | 'cargo-verification'
  | 'cargo-categories'
  | 'vehicles'
  | 'drivers'
  | 'journeys'
  | 'gps-monitoring'
  | 'checkpoints'
  | 'fee-config'
  | 'payments'
  | 'reconciliation'
  | 'loading-stations'
  | 'geography'
  | 'delivery-confirmation'
  | 'users'
  | 'approvals'
  | 'audit-logs'
  | 'settings';

interface NotificationItem {
  id: number;
  title: string;
  message: string;
  category: string;
  entityCode: string | null;
  isRead: boolean;
  createdAt: string;
}

export default function App() {
  const [lang, setLang] = useState<LangCode>('en');
  const [authReady, setAuthReady] = useState(false);
  const [actor, setActor] = useState<ActorProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [catalog, setCatalog] = useState<ReferenceCatalog | null>(null);
  const [activeRoute, setActiveRoute] = useState<WorkspaceRoute>('national-live-map');
  const [selectedRegionId, setSelectedRegionId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [publicTrackingMode, setPublicTrackingMode] = useState(false);

  // Live operational feeds shared across Live Map, Mercato Operations & Overview
  const [mapJourneys, setMapJourneys] = useState<JourneyRow[]>([]);
  const [mapVehicles, setMapVehicles] = useState<VehicleRow[]>([]);
  const [mapCargos, setMapCargos] = useState<CargoMovementRow[]>([]);

  // Top-bar Global Search state
  const [globalQuery, setGlobalQuery] = useState('');
  const [globalResults, setGlobalResults] = useState<GlobalSearchResult | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearchLoading, setGlobalSearchLoading] = useState(false);
  const [moduleSearchSeed, setModuleSearchSeed] = useState('');
  const globalSearchWrapRef = useRef<HTMLDivElement | null>(null);

  // Case A Google Maps Quota Exceeded Banner state
  const [gmpQuotaBanner, setGmpQuotaBanner] = useState<string | null>(null);

  // One-time Federal Super Admin Bootstrap state
  const [bootstrapStatus, setBootstrapStatus] = useState<{
    bootstrapRequired: boolean;
    secretRequired: boolean;
    emailRestricted: boolean;
    actorEmailAllowed: boolean;
  } | null>(null);
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [setupPasscode, setSetupPasscode] = useState('');
  const [bootstrapInstitution, setBootstrapInstitution] = useState('National Freight Administration');
  const [bootstrapSubmitting, setBootstrapSubmitting] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [bootstrapSuccess, setBootstrapSuccess] = useState<string | null>(null);

  const t = TRANSLATIONS[lang];

  useEffect(() => {
    const onQuotaExceeded = (evt: Event) => {
      const detail = (evt as CustomEvent<{ message?: string }>).detail;
      setGmpQuotaBanner(
        detail?.message ||
          'Google Maps Platform quota or authentication limit exceeded. Map tiles or Places requests may be temporarily unavailable.'
      );
    };
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      if (globalSearchWrapRef.current && !globalSearchWrapRef.current.contains(e.target as Node)) {
        setGlobalSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      const ref = await apiFetch<ReferenceCatalog>('/api/public/reference');
      setCatalog(ref);
    } catch (err) {
      console.error('Reference catalog load failed:', err);
    }
  }, []);

  const loadLiveOperationalDatasets = useCallback(async (roleCode: string) => {
    if (!auth.currentUser) return;
    try {
      const canReadFleet = roleCode !== 'CARGO_OWNER';
      const [jRes, vRes, cRes] = await Promise.all([
        apiFetch<{ journeys: JourneyRow[] }>('/api/journeys', { requireAuth: true }),
        canReadFleet
          ? apiFetch<{ vehicles: VehicleRow[] }>('/api/vehicles', { requireAuth: true })
          : Promise.resolve({ vehicles: [] as VehicleRow[] }),
        apiFetch<{ cargos: CargoMovementRow[] }>('/api/cargo', { requireAuth: true }),
      ]);
      setMapJourneys(jRes.journeys);
      setMapVehicles(vRes.vehicles);
      setMapCargos(cRes.cargos);
    } catch {
      // Operational views expose detailed errors directly when active
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications', { requireAuth: true });
      setNotifications(res.notifications);
    } catch {
      // Ignore transient notification fetch failures
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const loadActorContext = useCallback(async () => {
    if (!auth.currentUser) return;
    const res = await apiFetch<{ user: ActorProfile }>('/api/me', { requireAuth: true });
    setActor(res.user);
    setAuthError(null);
    if (res.user.assignedRegionId && res.user.scopeLevel !== 'FEDERAL') {
      setSelectedRegionId(res.user.assignedRegionId);
    }
    await Promise.all([loadNotifications(), loadLiveOperationalDatasets(res.user.roleCode)]);
    if (res.user.roleCode !== 'FEDERAL_SUPER_ADMIN') {
      try {
        const bs = await apiFetch<{
          bootstrapRequired: boolean;
          secretRequired: boolean;
          emailRestricted: boolean;
          actorEmailAllowed: boolean;
        }>('/api/admin/bootstrap-status', { requireAuth: true });
        setBootstrapStatus(bs);
      } catch {
        setBootstrapStatus(null);
      }
    } else {
      setBootstrapStatus({
        bootstrapRequired: false,
        secretRequired: false,
        emailRestricted: false,
        actorEmailAllowed: true,
      });
    }
  }, [loadNotifications, loadLiveOperationalDatasets]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setActor(null);
        setBootstrapStatus(null);
        setMapJourneys([]);
        setMapVehicles([]);
        setMapCargos([]);
        setAuthReady(true);
        return;
      }
      try {
        await loadActorContext();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to verify profile.');
        setActor(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, [loadActorContext]);

  // Global RBAC-enforced Search
  useEffect(() => {
    if (!actor || !globalQuery.trim()) {
      setGlobalResults(null);
      setGlobalSearchLoading(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setGlobalSearchLoading(true);
      try {
        const res = await apiFetch<GlobalSearchResult>(
          `/api/search?q=${encodeURIComponent(globalQuery.trim())}`,
          { requireAuth: true }
        );
        if (!cancelled) setGlobalResults(res);
      } catch {
        if (!cancelled) setGlobalResults(null);
      } finally {
        if (!cancelled) setGlobalSearchLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [actor, globalQuery]);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      setPublicTrackingMode(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign in cancelled or failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActor(null);
    setPublicTrackingMode(false);
  };

  const handleMarkRead = async (id: number) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH', requireAuth: true });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
  };

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBootstrapSubmitting(true);
    setBootstrapError(null);
    setBootstrapSuccess(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/admin/bootstrap', {
        method: 'POST',
        requireAuth: true,
        body: JSON.stringify({
          bootstrapSecret: bootstrapSecret || undefined,
          setupPasscode: setupPasscode || undefined,
          institutionName: bootstrapInstitution,
        }),
      });
      setBootstrapSuccess(res.message);
      setBootstrapSecret('');
      setSetupPasscode('');
      await loadActorContext();
    } catch (err) {
      setBootstrapError(err instanceof Error ? err.message : 'Bootstrap provisioning failed.');
    } finally {
      setBootstrapSubmitting(false);
    }
  };

  const navigateTo = useCallback((route: string, searchSeed = '') => {
    setModuleSearchSeed(searchSeed);
    setActiveRoute(route as WorkspaceRoute);
    setMobileMenuOpen(false);
    setGlobalSearchOpen(false);
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        Initializing ETHIO CARGO CONTROL...
      </div>
    );
  }

  if (!actor || publicTrackingMode) {
    return (
      <div>
        {actor && publicTrackingMode && (
          <div className="bg-blue-900 text-white px-6 py-2 text-xs flex items-center justify-between">
            <span>Viewing Public Portal as authenticated officer ({actor.email})</span>
            <button
              onClick={() => setPublicTrackingMode(false)}
              className="underline font-semibold whitespace-nowrap shrink-0"
            >
              Return to Operations Console
            </button>
          </div>
        )}
        <PublicPortal
          lang={lang}
          onChangeLang={setLang}
          onSignIn={handleSignIn}
          authLoading={authLoading}
          authError={authError}
          initialTrackingCode={publicTrackingMode ? 'ECC-2026-000001' : undefined}
        />
      </div>
    );
  }

  // Exact 16-item National Freight Operations Sidebar (with role-scoped visibility)
  const navGroups: Array<{
    title: string;
    items: Array<{ id: WorkspaceRoute; label: string; icon: React.ComponentType<{ className?: string }>; hidden?: boolean }>;
  }> = [
    {
      title: t.overview,
      items: [
        { id: 'national-dashboard', label: t.nationalDashboard, icon: BarChart3 },
        { id: 'national-live-map', label: t.nationalLiveMap, icon: MapIcon },
        { id: 'mercato-operations', label: t.mercatoOperations, icon: Navigation },
      ],
    },
    {
      title: t.cargoManagement,
      items: [
        { id: 'register-cargo', label: t.registerCargo, icon: PackagePlus, hidden: !actor.permissions.includes('CREATE') },
        { id: 'cargo-registry', label: t.cargoMovements, icon: ClipboardList },
      ],
    },
    {
      title: t.transportManagement,
      items: [
        { id: 'vehicles', label: t.vehiclesAndDrivers, icon: Truck, hidden: actor.roleCode === 'CARGO_OWNER' },
        { id: 'journeys', label: t.journeyMonitoring, icon: Route },
        { id: 'loading-stations', label: t.loadingStations, icon: Building2, hidden: ['CARGO_OWNER', 'DRIVER', 'TRANSPORT_OPERATOR'].includes(actor.roleCode) },
        { id: 'checkpoints', label: t.checkpoints, icon: MapPin, hidden: actor.roleCode === 'CARGO_OWNER' },
      ],
    },
    {
      title: t.revenueAdmin,
      items: [
        { id: 'fee-config', label: t.governmentRevenue, icon: Landmark, hidden: ['DRIVER', 'TRANSPORT_OPERATOR'].includes(actor.roleCode) },
        { id: 'payments', label: t.payments, icon: CreditCard, hidden: ['DRIVER', 'TRANSPORT_OPERATOR'].includes(actor.roleCode) },
        { id: 'cargo-intelligence', label: t.freightIntelligence, icon: FileSpreadsheet },
      ],
    },
    {
      title: t.administration,
      items: [
        {
          id: 'users',
          label: t.usersAndRoles,
          icon: Users,
          hidden: !['FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'AUDITOR'].includes(actor.roleCode),
        },
        {
          id: 'approvals',
          label: t.approvals,
          icon: CheckSquare,
          hidden: ![
            'FEDERAL_SUPER_ADMIN',
            'REGIONAL_ADMIN',
            'FEDERAL_OFFICER',
            'AUDITOR',
            'PAYMENT_RECONCILIATION_OFFICER',
          ].includes(actor.roleCode),
        },
        {
          id: 'audit-logs',
          label: t.auditLogs,
          icon: ShieldCheck,
          hidden: !['FEDERAL_SUPER_ADMIN', 'REGIONAL_ADMIN', 'AUDITOR', 'FEDERAL_OFFICER'].includes(actor.roleCode),
        },
        { id: 'settings', label: t.systemSettings, icon: Settings },
      ],
    },
  ];

  const isSidebarItemActive = (id: WorkspaceRoute) => {
    if (activeRoute === id) return true;
    if (id === 'cargo-registry' && ['cargo-verification', 'cargo-categories'].includes(activeRoute)) return true;
    if (id === 'vehicles' && activeRoute === 'drivers') return true;
    if (id === 'journeys' && ['delivery-confirmation', 'gps-monitoring'].includes(activeRoute)) return true;
    if (id === 'loading-stations' && activeRoute === 'geography') return true;
    if (id === 'payments' && activeRoute === 'reconciliation') return true;
    if (id === 'national-dashboard' && activeRoute === 'regional-dashboard') return true;
    return false;
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const isFullViewportMap = activeRoute === 'national-live-map' || activeRoute === 'mercato-operations';
  const totalSearchHits = globalResults
    ? globalResults.cargos.length +
      globalResults.journeys.length +
      globalResults.vehicles.length +
      globalResults.loadingStations.length +
      globalResults.checkpoints.length
    : 0;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Left Navigation Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#0B192C] text-slate-200 flex flex-col border-r border-slate-800 transform transition-transform lg:static lg:translate-x-0 no-print ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800 shrink-0">
          <div>
            <div className="font-display text-sm font-bold tracking-tight text-white">ETHIO CARGO CONTROL</div>
            <div className="text-[11px] text-amber-400">{t.tagline}</div>
          </div>
          <button onClick={() => setMobileMenuOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.map((group) => {
            const visibleItems = group.items.filter((i) => !i.hidden);
            if (visibleItems.length === 0) return null;
            return (
              <div key={group.title}>
                <div className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {group.title}
                </div>
                <div className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const active = isSidebarItemActive(item.id);
                    return (
                      <button
                        key={item.id}
                        onClick={() => navigateTo(item.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors text-left ${
                          active ? 'bg-blue-700 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        <item.icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs space-y-2">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Public Service</div>
          <button
            onClick={() => setPublicTrackingMode(true)}
            className="w-full py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5" /> Public Cargo Tracking
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Case A Google Maps API Quota Exceeded Sticky Alert */}
        {gmpQuotaBanner && (
          <div className="bg-amber-50 border-b border-amber-300 px-6 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3 z-30 no-print">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                <strong>Google Maps API Notice:</strong> {gmpQuotaBanner}{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noreferrer"
                  className="underline font-semibold"
                >
                  Resolve Quota / Billing
                </a>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setGmpQuotaBanner(null)}
              className="text-amber-800 hover:text-amber-950 font-semibold"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Navigation Bar */}
        <header className="min-h-16 py-2 bg-white border-b border-slate-200 px-4 lg:px-6 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setMobileMenuOpen(true)} className="lg:hidden text-slate-700">
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-slate-500 truncate hidden xl:block">
              <span className="font-semibold text-slate-900">ETHIO CARGO CONTROL</span>
              <span className="mx-1.5">/</span>
              <span className="capitalize text-slate-700">{activeRoute.replace(/-/g, ' ')}</span>
              <span className="mx-1.5 text-slate-300">·</span>
              <span className="text-amber-700 font-medium">DEMO ENV</span>
            </div>
          </div>

          {/* Global Search */}
          <div ref={globalSearchWrapRef} className="relative flex-1 max-w-md min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={globalQuery}
              onFocus={() => setGlobalSearchOpen(true)}
              onChange={(e) => {
                setGlobalQuery(e.target.value);
                setGlobalSearchOpen(true);
              }}
              placeholder={t.globalSearchPlaceholder}
              className="w-full pl-8 pr-8 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md focus:bg-white focus:outline-none focus:border-blue-600"
            />
            {globalQuery && (
              <button
                type="button"
                onClick={() => {
                  setGlobalQuery('');
                  setGlobalResults(null);
                }}
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
                aria-label="Clear global search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {globalSearchOpen && globalQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-xl z-50 max-h-96 overflow-y-auto divide-y divide-slate-100 text-xs">
                {globalSearchLoading ? (
                  <div className="p-4 text-center text-slate-500">Searching authorized records...</div>
                ) : totalSearchHits === 0 ? (
                  <div className="p-4 text-center text-slate-500">No authorized records matched "{globalQuery}".</div>
                ) : (
                  <>
                    {globalResults!.cargos.length > 0 && (
                      <div className="p-2">
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Cargo Movements
                        </div>
                        {globalResults!.cargos.map((c) => (
                          <button
                            key={`sc-${c.id}`}
                            type="button"
                            onClick={() => navigateTo('cargo-registry', c.cargoMovementId)}
                            className="w-full text-left px-2.5 py-2 rounded hover:bg-slate-50"
                          >
                            <div className="font-mono-data font-semibold text-[#0B192C]">
                              {c.cargoMovementId} · {c.ownerName}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {c.loadingRegionName} → {c.destinationRegionName} · {c.registrationStatus}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {globalResults!.journeys.length > 0 && (
                      <div className="p-2">
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Journeys
                        </div>
                        {globalResults!.journeys.map((j) => (
                          <button
                            key={`sj-${j.id}`}
                            type="button"
                            onClick={() => navigateTo('journeys', j.journeyCode)}
                            className="w-full text-left px-2.5 py-2 rounded hover:bg-slate-50"
                          >
                            <div className="font-mono-data font-semibold text-blue-900">
                              {j.journeyCode} · {j.vehiclePlateNumber}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {j.originRegionName} → {j.destinationRegionName} · {j.status.replace(/_/g, ' ')}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {globalResults!.vehicles.length > 0 && (
                      <div className="p-2">
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Vehicles
                        </div>
                        {globalResults!.vehicles.map((v) => (
                          <button
                            key={`sv-${v.id}`}
                            type="button"
                            onClick={() => navigateTo('vehicles', v.plateNumber)}
                            className="w-full text-left px-2.5 py-2 rounded hover:bg-slate-50"
                          >
                            <div className="font-mono-data font-semibold text-slate-900">
                              {v.plateNumber} ({v.vehicleType})
                            </div>
                            <div className="text-[11px] text-slate-500">{v.registeredOwnerName}</div>
                          </button>
                        ))}
                      </div>
                    )}
                    {globalResults!.loadingStations.length > 0 && (
                      <div className="p-2">
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Loading Stations
                        </div>
                        {globalResults!.loadingStations.map((s) => (
                          <button
                            key={`ss-${s.id}`}
                            type="button"
                            onClick={() => {
                              setSelectedRegionId(s.regionId);
                              navigateTo(s.code.includes('MERCATO') ? 'mercato-operations' : 'national-live-map');
                            }}
                            className="w-full text-left px-2.5 py-2 rounded hover:bg-slate-50"
                          >
                            <div className="font-semibold text-teal-900">{s.name}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {s.code} · {s.address}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {globalResults!.checkpoints.length > 0 && (
                      <div className="p-2">
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Checkpoints
                        </div>
                        {globalResults!.checkpoints.map((c) => (
                          <button
                            key={`sk-${c.id}`}
                            type="button"
                            onClick={() => {
                              setSelectedRegionId(c.regionId);
                              navigateTo(c.code.includes('MERCATO') ? 'mercato-operations' : 'checkpoints');
                            }}
                            className="w-full text-left px-2.5 py-2 rounded hover:bg-slate-50"
                          >
                            <div className="font-semibold text-amber-900">{c.name}</div>
                            <div className="text-[11px] text-slate-500 truncate">{c.corridorName}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Jurisdiction / Region Selector */}
            {catalog && (
              <select
                value={selectedRegionId ?? ''}
                onChange={(e) => setSelectedRegionId(e.target.value ? Number(e.target.value) : null)}
                disabled={Boolean(actor.assignedRegionId && actor.scopeLevel !== 'FEDERAL')}
                className="hidden md:block px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-md disabled:opacity-70"
                aria-label="Jurisdiction Region Filter"
              >
                <option value="">All Ethiopia (Federal Scope)</option>
                {catalog.regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nameEn}
                  </option>
                ))}
              </select>
            )}

            {/* Language Switcher */}
            <div className="hidden sm:flex items-center gap-1 bg-slate-100 p-1 rounded-md">
              {(['en', 'am', 'om'] as LangCode[]).map((code) => (
                <button
                  key={code}
                  onClick={() => setLang(code)}
                  className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors ${
                    lang === code ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="p-2 text-slate-600 hover:text-slate-900 relative inline-flex items-center gap-1"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="font-mono-data text-[10px] font-bold text-amber-700">{unreadCount}</span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-lg shadow-lg z-50 p-3">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <span className="text-xs font-semibold text-slate-900">Notifications</span>
                    <button onClick={() => setNotifOpen(false)} className="text-xs text-slate-500">
                      Close
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">No notifications</div>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className={`py-2.5 text-xs ${n.isRead ? 'opacity-60' : ''}`}>
                          <div className="font-semibold text-slate-900">{n.title}</div>
                          <div className="text-slate-600 mt-0.5">{n.message}</div>
                          {!n.isRead && (
                            <button
                              onClick={() => void handleMarkRead(n.id)}
                              className="mt-1 text-[11px] text-blue-700 hover:underline"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Actor Profile & Sign Out */}
            <div className="flex items-center gap-3 pl-3 border-l border-slate-200">
              <div className="text-right hidden md:block">
                <div className="text-xs font-semibold text-slate-900">{actor.fullName}</div>
                <div className="text-[11px] text-slate-500">{actor.roleCode.replace(/_/g, ' ')}</div>
              </div>
              <button
                onClick={handleSignOut}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main
          className={`flex-1 w-full mx-auto space-y-5 ${
            isFullViewportMap ? 'p-4 max-w-none' : 'p-6 max-w-7xl'
          }`}
        >
          {bootstrapSuccess && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
              {bootstrapSuccess}
            </div>
          )}

          {bootstrapStatus?.bootstrapRequired && (
            <form
              onSubmit={handleBootstrapAdmin}
              className="bg-amber-50 border border-amber-300 rounded-lg p-5 space-y-4"
            >
              <div>
                <h2 className="font-display text-base font-bold text-[#0B192C]">
                  One-Time Federal Super Administrator Provisioning Required
                </h2>
                <p className="text-xs text-slate-700 mt-1">
                  Automatic first-user admin elevation is disabled. New accounts start in least-privilege Cargo Owner scope until an authorized operator completes this one-time bootstrap, after which bootstrap permanently locks.
                </p>
              </div>

              {bootstrapError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800">
                  {bootstrapError}
                </div>
              )}

              {!bootstrapStatus.actorEmailAllowed ? (
                <div className="text-xs font-medium text-red-800">
                  Your signed-in email ({actor.email}) does not match the configured authorized bootstrap administrator email.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Institution Name *</label>
                    <input
                      required
                      value={bootstrapInstitution}
                      onChange={(e) => setBootstrapInstitution(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {bootstrapStatus.secretRequired
                        ? 'Server Bootstrap Secret (ECC_BOOTSTRAP_ADMIN_SECRET) *'
                        : 'One-Time Setup Claim Passcode (Min 10 chars) *'}
                    </label>
                    <input
                      required
                      type="password"
                      minLength={bootstrapStatus.secretRequired ? 1 : 10}
                      value={bootstrapStatus.secretRequired ? bootstrapSecret : setupPasscode}
                      onChange={(e) =>
                        bootstrapStatus.secretRequired
                          ? setBootstrapSecret(e.target.value)
                          : setSetupPasscode(e.target.value)
                      }
                      placeholder={
                        bootstrapStatus.secretRequired ? 'Enter server bootstrap secret' : 'Enter min 10-character claim passcode'
                      }
                      className="w-full px-3 py-2 text-xs font-mono-data border border-slate-300 rounded-md bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={bootstrapSubmitting}
                    className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md hover:bg-slate-800 disabled:opacity-60"
                  >
                    {bootstrapSubmitting ? 'Provisioning Admin...' : 'Provision Federal Super Admin'}
                  </button>
                </div>
              )}
            </form>
          )}

          {!catalog ? (
            <div className="p-8 bg-white border border-slate-200 rounded-lg text-center text-xs text-slate-500">
              Loading Ethiopian geography &amp; reference catalog...
            </div>
          ) : (
            <>
              {(activeRoute === 'national-live-map' || activeRoute === 'mercato-operations') && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h1 className="font-display text-lg font-bold text-[#0B192C]">
                        {activeRoute === 'mercato-operations'
                          ? 'Mercato Freight Operations — Addis Ketema Live GIS Workspace'
                          : 'National Live Freight Satellite & Corridor Map'}
                      </h1>
                      <p className="text-xs text-slate-500">
                        {activeRoute === 'mercato-operations'
                          ? 'Street-level Mercato hybrid imagery, verified hubs, checkpoints, and registered Addis Ababa cargo & truck activity.'
                          : 'Ethiopia-wide satellite & hybrid street map synchronized with PostgreSQL journeys, stations, and checkpoints.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => navigateTo('national-live-map')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                          activeRoute === 'national-live-map'
                            ? 'bg-[#0B192C] text-white'
                            : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        Ethiopia National View
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateTo('mercato-operations')}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap ${
                          activeRoute === 'mercato-operations'
                            ? 'bg-amber-700 text-white'
                            : 'bg-white border border-amber-300 text-amber-900 hover:bg-amber-50'
                        }`}
                      >
                        Mercato Operations
                      </button>
                    </div>
                  </div>

                  <NationalLiveMap
                    mode={activeRoute === 'mercato-operations' ? 'mercato' : 'national'}
                    lang={lang}
                    actor={actor}
                    catalog={catalog}
                    journeys={mapJourneys}
                    vehicles={mapVehicles}
                    cargos={mapCargos}
                    selectedRegionId={selectedRegionId}
                    onSelectRegion={setSelectedRegionId}
                    onRefreshData={() => loadLiveOperationalDatasets(actor.roleCode)}
                    onNavigateRoute={(r) => navigateTo(r)}
                  />
                </div>
              )}

              {activeRoute === 'national-dashboard' && (
                <OverviewModules
                  mode="national"
                  lang={lang}
                  actor={actor}
                  catalog={catalog}
                  journeys={mapJourneys}
                  selectedRegionId={selectedRegionId}
                  onSelectRegion={setSelectedRegionId}
                  onNavigateRoute={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'regional-dashboard' && (
                <OverviewModules
                  mode="regional"
                  lang={lang}
                  actor={actor}
                  catalog={catalog}
                  journeys={mapJourneys}
                  selectedRegionId={selectedRegionId}
                  onSelectRegion={setSelectedRegionId}
                  onNavigateRoute={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'cargo-intelligence' && (
                <OverviewModules
                  mode="intelligence"
                  lang={lang}
                  actor={actor}
                  catalog={catalog}
                  journeys={mapJourneys}
                  selectedRegionId={selectedRegionId}
                  onSelectRegion={setSelectedRegionId}
                  onNavigateRoute={(r) => navigateTo(r)}
                />
              )}

              {activeRoute === 'register-cargo' && (
                <CargoModule
                  subView="register"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'cargo-registry' && (
                <CargoModule
                  subView="registry"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'cargo-verification' && (
                <CargoModule
                  subView="verification"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'cargo-categories' && (
                <CargoModule
                  subView="categories"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}

              {activeRoute === 'vehicles' && (
                <TransportModule
                  subView="vehicles"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'drivers' && (
                <TransportModule
                  subView="drivers"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'journeys' && (
                <TransportModule
                  subView="journeys"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'gps-monitoring' && (
                <TransportModule
                  subView="gps"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'checkpoints' && (
                <TransportModule
                  subView="checkpoints"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'delivery-confirmation' && (
                <TransportModule
                  subView="delivery"
                  actor={actor}
                  catalog={catalog}
                  initialSearch={moduleSearchSeed}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}

              {activeRoute === 'fee-config' && (
                <RevenueModule
                  subView="fees"
                  actor={actor}
                  catalog={catalog}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'payments' && (
                <RevenueModule
                  subView="payments"
                  actor={actor}
                  catalog={catalog}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'reconciliation' && (
                <RevenueModule
                  subView="reconciliation"
                  actor={actor}
                  catalog={catalog}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}

              {activeRoute === 'loading-stations' && (
                <AdminAndNetworkModule
                  subView="stations"
                  actor={actor}
                  catalog={catalog}
                  onRefreshCatalog={loadCatalog}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'geography' && (
                <AdminAndNetworkModule
                  subView="geography"
                  actor={actor}
                  catalog={catalog}
                  onRefreshCatalog={loadCatalog}
                  onNavigateSubView={(r) => navigateTo(r)}
                />
              )}
              {activeRoute === 'users' && (
                <AdminAndNetworkModule
                  subView="users"
                  actor={actor}
                  catalog={catalog}
                  onRefreshCatalog={loadCatalog}
                />
              )}
              {activeRoute === 'approvals' && (
                <AdminAndNetworkModule
                  subView="approvals"
                  actor={actor}
                  catalog={catalog}
                  onRefreshCatalog={loadCatalog}
                />
              )}
              {activeRoute === 'audit-logs' && (
                <AdminAndNetworkModule
                  subView="audit"
                  actor={actor}
                  catalog={catalog}
                  onRefreshCatalog={loadCatalog}
                />
              )}
              {activeRoute === 'settings' && (
                <AdminAndNetworkModule
                  subView="settings"
                  actor={actor}
                  catalog={catalog}
                  onRefreshCatalog={loadCatalog}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
