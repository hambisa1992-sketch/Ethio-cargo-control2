import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  Layers,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { nearestPoint } from '../lib/geo';
import { formatEthiopianDateHint, LangCode, TRANSLATIONS } from '../i18n/translations';
import {
  FreightDestinationItem,
  LoadingPointDetailItem,
  PublicVehicleAssignmentItem,
} from '../types/ecc';

interface PublicLoadingLocation {
  stationId: number;
  stationCode: string;
  stationName: string;
  localName: string | null;
  neighborhoodOrTera: string | null;
  city: string;
  subCity: string | null;
  woredaName: string | null;
  address: string;
  directionsText: string | null;
  latitude: number;
  longitude: number;
  publicContactPhone: string | null;
  operatingHoursText: string | null;
  operationalStatus: string;
  verificationStatus: string;
  merchantInstructions: string;
  counts: {
    waiting: number;
    loading: number;
    ready: number;
    departed: number;
    total: number;
  };
  nextConfirmedDepartureAt: string | null;
}

interface DestinationDiscoveryResponse {
  destination: FreightDestinationItem;
  verified: boolean;
  loadingLocations: PublicLoadingLocation[];
  vehicles: PublicVehicleAssignmentItem[];
  merchantInstruction: string;
}

interface MercatoPublicLayerResponse {
  center: { lat: number; lng: number };
  points: LoadingPointDetailItem[];
  vehicles: PublicVehicleAssignmentItem[];
  notice: string;
}

const ETHIOPIA_CENTER = { lat: 9.145, lng: 40.4897 };
const MERCATO_CENTER = { lat: 9.0315, lng: 38.7385 };

type MapTypeChoice = 'hybrid' | 'satellite' | 'roadmap';

type SelectedPublicEntity =
  | { kind: 'station'; station: PublicLoadingLocation }
  | { kind: 'vehicle'; vehicle: PublicVehicleAssignmentItem }
  | { kind: 'mercatoPoint'; point: LoadingPointDetailItem }
  | null;

const MAP_STATUS_COLOR: Record<PublicVehicleAssignmentItem['mapStatus'], string> = {
  PARKED: '#475569',
  LOADING: '#D97706',
  READY: '#0F766E',
  DEPARTED: '#1D4ED8',
  ON_ROUTE: '#1D4ED8',
  CHECKPOINT: '#B45309',
  DELIVERED: '#059669',
};

const CameraAndTypeController: React.FC<{
  targetCamera: { lat: number; lng: number; zoom: number; seq: number } | null;
  mapTypeId: MapTypeChoice;
}> = ({ targetCamera, mapTypeId }) => {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.setMapTypeId(mapTypeId);
  }, [map, mapTypeId]);

  useEffect(() => {
    if (!map || !targetCamera) return;
    map.panTo({ lat: targetCamera.lat, lng: targetCamera.lng });
    map.setZoom(targetCamera.zoom);
  }, [map, targetCamera]);

  return null;
};

const MercatoVerifiedGeometriesLayer: React.FC<{
  visible: boolean;
  points: LoadingPointDetailItem[];
}> = ({ visible, points }) => {
  const map = useMap();
  const overlaysRef = useRef<Array<google.maps.Polyline | google.maps.Polygon>>([]);

  useEffect(() => {
    overlaysRef.current.forEach((o) => o.setMap(null));
    overlaysRef.current = [];
    if (!map || !visible) return;

    const created: Array<google.maps.Polyline | google.maps.Polygon> = [];
    for (const pt of points) {
      if (!pt.geometryJson || pt.geometryJson.length < 2) continue;
      if (pt.pointCategory === 'TRUCK_ROAD') {
        const line = new google.maps.Polyline({
          path: pt.geometryJson,
          geodesic: true,
          strokeColor: '#0284C7',
          strokeOpacity: 0.88,
          strokeWeight: 4,
          map,
        });
        created.push(line);
      } else if (pt.pointCategory === 'RESTRICTED_ZONE' && pt.geometryJson.length >= 3) {
        const poly = new google.maps.Polygon({
          paths: pt.geometryJson,
          strokeColor: '#DC2626',
          strokeOpacity: 0.85,
          strokeWeight: 2,
          fillColor: '#EF4444',
          fillOpacity: 0.18,
          map,
        });
        created.push(poly);
      }
    }
    overlaysRef.current = created;

    return () => {
      created.forEach((o) => o.setMap(null));
      overlaysRef.current = [];
    };
  }, [map, visible, points]);

  return null;
};

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

const PublicRoadRouteLayer: React.FC<{
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  onSummary: (info: { distanceKm: number; durationMin: number } | null, errorMsg?: string | null) => void;
}> = ({ originLat, originLng, destLat, destLng, onSummary }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const onSummaryRef = useRef(onSummary);
  onSummaryRef.current = onSummary;

  useEffect(() => {
    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${originLat},${originLng}->${destLat},${destLng}:DRIVING`;
    if (lastKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;
    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastKeyRef.current = null;
      activePromise = routesLib.Route.computeRoutes({
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastKeyRef.current = requestKey;
        if (!routes || routes.length === 0) {
          onSummaryRef.current?.(null, 'No driving road route returned by Google Routes API.');
          return;
        }
        const route = routes[0];
        const newPolylines = route.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#0F766E',
            strokeOpacity: 0.92,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;
        if (route.viewport) {
          map.fitBounds(route.viewport);
        }
        const distanceKm = route.distanceMeters ? Math.round((route.distanceMeters / 1000) * 10) / 10 : 0;
        const durationMin = route.durationMillis ? Math.round(route.durationMillis / 60000) : 0;
        onSummaryRef.current?.({ distanceKm, durationMin }, null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastKeyRef.current = requestKey;
        const msg = err instanceof Error ? err.message : 'Routes API unavailable right now.';
        onSummaryRef.current?.(null, msg);
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originLat, originLng, destLat, destLng]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

export const PublicDiscoveryView: React.FC<{
  lang: LangCode;
  onJumpToTracking?: (code: string) => void;
}> = ({ lang }) => {
  const t = TRANSLATIONS[lang];

  const [destinations, setDestinations] = useState<FreightDestinationItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [autocompleteOpen, setAutocompleteOpen] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [discovery, setDiscovery] = useState<DestinationDiscoveryResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Mercato verified public micro-locations overlay
  const [showMercatoLayer, setShowMercatoLayer] = useState(true);
  const [mercatoData, setMercatoData] = useState<MercatoPublicLayerResponse | null>(null);

  // Live map config & interactions
  const buildApiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const buildMapId = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || '').trim();
  const [runtimeConfig, setRuntimeConfig] = useState<{ apiKey: string; mapId: string } | null>(() =>
    buildApiKey ? { apiKey: buildApiKey, mapId: buildMapId || 'DEMO_MAP_ID' } : null
  );
  const [configResolved, setConfigResolved] = useState(Boolean(buildApiKey));
  const [mapTypeId, setMapTypeId] = useState<MapTypeChoice>('hybrid');
  const [targetCamera, setTargetCamera] = useState<{ lat: number; lng: number; zoom: number; seq: number } | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<SelectedPublicEntity>(null);
  const [routeOriginStation, setRouteOriginStation] = useState<PublicLoadingLocation | null>(null);
  const [routeSummary, setRouteSummary] = useState<{ distanceKm: number; durationMin: number } | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Mobile toggle between map view and results sheet
  const [mobilePanel, setMobilePanel] = useState<'list' | 'map'>('list');
  const [refreshingVehicleId, setRefreshingVehicleId] = useState<number | null>(null);

  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const [nearMessage, setNearMessage] = useState<string | null>(null);

  // The visitor's position stays in the browser and is never sent to the server.
  const findNearestPoint = () => {
    if (!navigator.geolocation) return setNearMessage('Location is not supported on this device.');
    setNearMessage('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const best = nearestPoint(coords, mercatoData?.points ?? []);
        if (!best) return setNearMessage('No verified loading point is available yet.');
        setNearMessage(`Nearest verified point: ${best.name}, about ${best.km.toFixed(1)} km away (straight line).`);
        jumpTo(best.latitude, best.longitude, 16, true);
      },
      () => setNearMessage('Location permission was not given or your position is unavailable.'),
      { timeout: 10000 }
    );
  };

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setAutocompleteOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (buildApiKey) return;
    let cancelled = false;
    fetch('/api/public/maps-config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { apiKey?: string; mapId?: string } | null) => {
        if (cancelled) return;
        const resolvedKey = (data?.apiKey || '').trim();
        const resolvedMapId = (data?.mapId || buildMapId || 'DEMO_MAP_ID').trim() || 'DEMO_MAP_ID';
        if (resolvedKey) {
          setRuntimeConfig({ apiKey: resolvedKey, mapId: resolvedMapId });
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setConfigResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, [buildApiKey, buildMapId]);

  const loadDestinations = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const [destRes, mercRes] = await Promise.all([
        apiFetch<{ destinations: FreightDestinationItem[] }>('/api/public/destinations'),
        apiFetch<MercatoPublicLayerResponse>('/api/public/mercato-map').catch(() => null),
      ]);
      setDestinations(destRes.destinations);
      if (mercRes) setMercatoData(mercRes);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Unable to load destinations.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadDestinations();
  }, [loadDestinations]);

  const selectDestination = useCallback(async (slugOrName: string) => {
    setSelectedSlug(slugOrName);
    setAutocompleteOpen(false);
    setDetailLoading(true);
    setDetailError(null);
    setSelectedEntity(null);
    setRouteOriginStation(null);
    setRouteSummary(null);
    setRouteError(null);

    try {
      const res = await apiFetch<DestinationDiscoveryResponse>(
        `/api/public/destinations/${encodeURIComponent(slugOrName)}`
      );
      setDiscovery(res);
      setSearchQuery(res.destination.nameEn);
      if (res.loadingLocations.length > 0) {
        const first = res.loadingLocations[0];
        setTargetCamera((prev) => ({
          lat: first.latitude,
          lng: first.longitude,
          zoom: 13,
          seq: (prev?.seq ?? 0) + 1,
        }));
      } else {
        setTargetCamera((prev) => ({
          lat: res.destination.latitude,
          lng: res.destination.longitude,
          zoom: 9,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    } catch (err) {
      setDiscovery(null);
      setDetailError(err instanceof Error ? err.message : 'Unable to load destination loading points.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handleRefreshVehicleStatus = async (vehicleId: number) => {
    setRefreshingVehicleId(vehicleId);
    try {
      const res = await apiFetch<{ vehicle: PublicVehicleAssignmentItem }>(
        `/api/public/vehicles/${vehicleId}/status`
      );
      setDiscovery((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          vehicles: prev.vehicles.map((v) =>
            v.vehicleId === vehicleId ? res.vehicle : v
          ),
        };
      });
      setSelectedEntity({ kind: 'vehicle', vehicle: res.vehicle });
      setTargetCamera((prev) => ({
        lat: res.vehicle.latitude,
        lng: res.vehicle.longitude,
        zoom: 15,
        seq: (prev?.seq ?? 0) + 1,
      }));
    } catch {
      // Keep current view if status unavailable
    } finally {
      setRefreshingVehicleId(null);
    }
  };

  const handleRouteSummary = useCallback(
    (info: { distanceKm: number; durationMin: number } | null, errorMsg?: string | null) => {
      setRouteSummary(info);
      setRouteError(errorMsg || null);
    },
    []
  );

  const filteredDestinations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return destinations;
    return destinations.filter(
      (d) =>
        d.nameEn.toLowerCase().includes(q) ||
        d.nameAm.toLowerCase().includes(q) ||
        d.nameOm.toLowerCase().includes(q) ||
        d.slug.toLowerCase().includes(q) ||
        d.corridorName.toLowerCase().includes(q) ||
        (d.regionName || '').toLowerCase().includes(q)
    );
  }, [destinations, searchQuery]);

  const jumpTo = useCallback((lat: number, lng: number, zoom: number, forceHybrid = false) => {
    setTargetCamera((prev) => ({ lat, lng, zoom, seq: (prev?.seq ?? 0) + 1 }));
    if (forceHybrid) setMapTypeId('hybrid');
  }, []);

  const formatStationOpStatus = (status: string) => {
    switch (status) {
      case 'OPEN':
        return t.statusOpen;
      case 'TEMPORARILY_CLOSED':
        return t.statusTempClosed;
      case 'FULL':
        return t.statusFull;
      case 'NOT_OPERATIONAL':
        return t.statusNotOperational;
      default:
        return t.statusUnderVerification;
    }
  };

  const formatTruckStatusLabel = (status: string) => {
    switch (status) {
      case 'WAITING_FOR_CARGO':
        return t.truckWaiting;
      case 'LOADING':
        return t.truckLoading;
      case 'FULL_CLOSED_FOR_LOADING':
        return t.truckFullClosed;
      case 'READY_FOR_DEPARTURE':
        return t.truckReady;
      case 'DEPARTED':
        return t.truckDeparted;
      case 'DELIVERED':
        return t.truckDelivered;
      default:
        return status.replace(/_/g, ' ');
    }
  };

  const statusToneClass = (status: string) => {
    if (status === 'OPEN' || status === 'VERIFIED' || status === 'READY_FOR_DEPARTURE' || status === 'DELIVERED') {
      return 'border-emerald-300 bg-emerald-50 text-emerald-900';
    }
    if (status === 'LOADING' || status === 'DEPARTED' || status === 'ON_ROUTE') {
      return 'border-blue-300 bg-blue-50 text-blue-900';
    }
    if (status === 'TEMPORARILY_CLOSED' || status === 'FULL' || status === 'NOT_OPERATIONAL') {
      return 'border-red-300 bg-red-50 text-red-900';
    }
    return 'border-amber-300 bg-amber-50 text-amber-900';
  };

  const apiKey = runtimeConfig?.apiKey || '';
  const activeMapId = runtimeConfig?.mapId || buildMapId || 'DEMO_MAP_ID';

  const mercPointsToRender = useMemo(() => {
    if (!showMercatoLayer || !mercatoData) return [];
    const existingStationIds = new Set(discovery?.loadingLocations.map((l) => l.stationId) ?? []);
    return mercatoData.points.filter((p) => !p.stationId || !existingStationIds.has(p.stationId));
  }, [showMercatoLayer, mercatoData, discovery]);

  return (
    <section className="bg-slate-50 border-b border-slate-200" aria-label="Public Freight Destination Discovery">
      {/* Entry Hero: Where do you want to send your goods? */}
      <div className="bg-[#0B192C] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
          <div className="max-w-3xl">
            <div className="text-xs font-medium text-amber-400 tracking-wide mb-2">
              {t.tagline} · Public Destination &amp; Verified Loading Point Finder
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight">
              {t.discoveryQuestion}
            </h1>
            <p className="text-sm text-slate-300 mt-2 leading-relaxed max-w-2xl">
              {t.discoverySubtitle}
            </p>
          </div>

          {/* Search & Autocomplete */}
          <div ref={searchWrapRef} className="relative mt-6 max-w-2xl">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  id="public-destination-search"
                  type="text"
                  value={searchQuery}
                  onFocus={() => setAutocompleteOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setAutocompleteOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && filteredDestinations[0]) {
                      void selectDestination(filteredDestinations[0].slug);
                    }
                  }}
                  placeholder={t.discoveryPlaceholder}
                  className="w-full min-h-[44px] pl-10 pr-9 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedSlug(null);
                      setDiscovery(null);
                    }}
                    className="absolute right-2.5 top-2.5 p-1 text-slate-400 hover:text-slate-700"
                    aria-label="Clear destination search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (filteredDestinations[0]) {
                    void selectDestination(filteredDestinations[0].slug);
                  } else {
                    setAutocompleteOpen(true);
                  }
                }}
                className="min-h-[44px] px-5 py-2.5 text-sm font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2"
              >
                <Compass className="w-4 h-4" />
                Find Loading Points
              </button>
            </div>

            {autocompleteOpen && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white text-slate-900 border border-slate-200 rounded-md shadow-xl z-30 max-h-80 overflow-y-auto divide-y divide-slate-100">
                {loadingList ? (
                  <div className="p-4 text-xs text-slate-500">Loading destinations from database...</div>
                ) : filteredDestinations.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500">
                    No matching Ethiopian destination found in PostgreSQL records.
                  </div>
                ) : (
                  filteredDestinations.map((dest) => (
                    <button
                      key={dest.id}
                      type="button"
                      onClick={() => void selectDestination(dest.slug)}
                      className="w-full text-left px-4 py-3 hover:bg-slate-50 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#0B192C]">
                          {dest.nameEn}{' '}
                          <span className="text-xs font-normal text-slate-500">
                            · {dest.nameAm}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {dest.corridorName} · {dest.regionName}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] font-semibold border rounded ${statusToneClass(
                            dest.verificationStatus
                          )}`}
                        >
                          {dest.verificationStatus === 'VERIFIED'
                            ? t.verifiedBadge
                            : t.awaitingVerificationBadge}
                        </span>
                        {dest.verificationStatus === 'VERIFIED' && (
                          <div className="text-[11px] font-mono-data text-slate-600 mt-0.5">
                            {dest.verifiedStationCount ?? 0} hubs · {dest.activeTruckCount ?? 0} trucks
                          </div>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Quick-Select Destination Cards from PostgreSQL */}
          {listError ? (
            <div className="mt-4 text-xs text-amber-200">{listError}</div>
          ) : (
            <div className="mt-6">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-2.5">
                Ethiopian Freight Destinations (Database-Verified vs Awaiting Verification)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {destinations.slice(0, 12).map((dest) => {
                  const isActive = selectedSlug === dest.slug || discovery?.destination.id === dest.id;
                  const isVerified = dest.verificationStatus === 'VERIFIED';
                  return (
                    <button
                      key={dest.id}
                      type="button"
                      onClick={() => void selectDestination(dest.slug)}
                      className={`min-h-[44px] text-left p-2.5 rounded-md border transition-colors ${
                        isActive
                          ? 'bg-amber-600 border-amber-400 text-white'
                          : isVerified
                            ? 'bg-slate-900/70 border-slate-700 hover:border-amber-400 text-slate-100'
                            : 'bg-slate-900/40 border-slate-800 hover:border-slate-600 text-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold truncate">{dest.nameEn}</span>
                        <span
                          className={`text-[9px] font-mono-data font-bold px-1 py-0.5 rounded ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : isVerified
                                ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-700'
                                : 'bg-slate-800 text-slate-400 border border-slate-700'
                          }`}
                        >
                          {isVerified ? 'VERIFIED' : 'AWAITING'}
                        </span>
                      </div>
                      <div
                        className={`text-[11px] mt-1 font-mono-data truncate ${
                          isActive ? 'text-amber-100' : 'text-slate-400'
                        }`}
                      >
                        {isVerified
                          ? `${dest.verifiedStationCount ?? 0} hubs · ${dest.activeTruckCount ?? 0} trucks`
                          : 'Awaiting field review'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Discovery Results + Live Truck & Loading Location Map */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {detailError && (
          <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
            {detailError}
          </div>
        )}

        {detailLoading && (
          <div className="mb-4 p-6 bg-white border border-slate-200 rounded-lg text-xs text-slate-600">
            Loading verified loading stations and trucks from PostgreSQL...
          </div>
        )}

        {discovery && !discovery.verified && (
          <div className="mb-6 bg-amber-50 border border-amber-300 rounded-lg p-5">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-bold text-[#0B192C]">
                    {discovery.destination.nameEn} ({discovery.destination.nameAm})
                  </h2>
                  <span className="px-2 py-0.5 text-[11px] font-semibold border border-amber-400 bg-white text-amber-900 rounded">
                    {t.awaitingVerificationBadge}
                  </span>
                </div>
                <p className="text-sm text-amber-950">{discovery.merchantInstruction}</p>
                <div className="text-xs text-amber-800">
                  Corridor: {discovery.destination.corridorName} ·{' '}
                  {discovery.destination.operationalNotes || 'Regional station verification pending.'}
                </div>
              </div>
            </div>
          </div>
        )}

        {discovery && discovery.verified && (
          <div className="mb-5 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 text-sm text-emerald-950">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              <div>
                <span className="font-semibold">
                  {discovery.destination.nameEn} ({discovery.destination.corridorName})
                </span>
                <span className="mx-2 text-emerald-600">·</span>
                <span>{discovery.merchantInstruction}</span>
              </div>
            </div>
            <div className="text-xs font-mono-data text-emerald-900">
              {discovery.loadingLocations.length} verified loading location(s) · {discovery.vehicles.length} truck(s)
            </div>
          </div>
        )}

        {/* Mobile View Toggle (>=44px tap targets) */}
        <div className="lg:hidden grid grid-cols-2 gap-2 mb-4">
          <button
            type="button"
            onClick={() => setMobilePanel('list')}
            className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border ${
              mobilePanel === 'list'
                ? 'bg-[#0B192C] text-white border-[#0B192C]'
                : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            Loading Locations &amp; Trucks
          </button>
          <button
            type="button"
            onClick={() => setMobilePanel('map')}
            className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md border ${
              mobilePanel === 'map'
                ? 'bg-[#0B192C] text-white border-[#0B192C]'
                : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            Live Map &amp; Directions
          </button>
        </div>

        {/* Desktop Split / Mobile Switched Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Panel: Loading Locations & Available Trucks */}
          <div
            className={`lg:col-span-5 space-y-5 ${
              mobilePanel === 'list' ? 'block' : 'hidden lg:block'
            }`}
          >
            {!discovery ? (
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <div className="flex items-center gap-2 text-[#0B192C]">
                  <Navigation className="w-4 h-4 text-amber-700" />
                  <h2 className="font-display text-base font-bold">
                    Select a Destination to Begin
                  </h2>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Choose any verified destination above (such as <strong>Asosa</strong>,{' '}
                  <strong>Dire Dawa</strong>, or <strong>Nekemte</strong>) to view officer-verified loading locations, Mercato parking/gate context, real truck availability, and Google Maps directions.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 text-xs">
                  <button
                    type="button"
                    onClick={() => void selectDestination('asosa')}
                    className="min-h-[44px] px-3 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md text-left"
                  >
                    <div className="font-semibold text-[#0B192C]">Asosa Corridor →</div>
                    <div className="text-[11px] text-slate-500">Mercato &amp; Kality loading points</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void selectDestination('dire-dawa')}
                    className="min-h-[44px] px-3 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md text-left"
                  >
                    <div className="font-semibold text-[#0B192C]">Dire Dawa Corridor →</div>
                    <div className="text-[11px] text-slate-500">Kality freight yard &amp; trucks</div>
                  </button>
                </div>
                <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                  Note: Unverified reference areas (such as Minalesh Tera) are excluded from public loading station results until field verification is approved.
                </div>
              </div>
            ) : (
              <>
                {/* A. Verified Loading Locations */}
                <div className="space-y-3">
                  <h2 className="font-display text-base font-bold text-[#0B192C] flex items-center justify-between">
                    <span>Verified Loading Locations</span>
                    <span className="text-xs font-mono-data font-normal text-slate-500">
                      {discovery.loadingLocations.length} station(s)
                    </span>
                  </h2>

                  {discovery.loadingLocations.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-lg p-5 text-xs text-slate-500">
                      No verified public loading locations currently assigned to this destination.
                    </div>
                  ) : (
                    discovery.loadingLocations.map((loc) => (
                      <div
                        key={loc.stationId}
                        className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display text-sm font-bold text-[#0B192C]">
                                {loc.stationName}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded ${statusToneClass(
                                  loc.operationalStatus
                                )}`}
                              >
                                {formatStationOpStatus(loc.operationalStatus)}
                              </span>
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              {loc.localName ? `${loc.localName} · ` : ''}
                              {loc.neighborhoodOrTera || loc.address}
                            </div>
                          </div>
                          <span className="text-[10px] font-mono-data text-slate-500 shrink-0">
                            {loc.stationCode}
                          </span>
                        </div>

                        <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded p-2.5 space-y-1">
                          <div className="font-medium text-[#0B192C]">{t.takeGoodsBanner}</div>
                          {loc.directionsText && <div className="text-slate-600">{loc.directionsText}</div>}
                          <div className="font-mono-data text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-1 pt-0.5">
                            <span>
                              GPS: {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)}
                            </span>
                            {loc.operatingHoursText && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" /> {loc.operatingHoursText}
                              </span>
                            )}
                            {loc.publicContactPhone && (
                              <span className="inline-flex items-center gap-1 text-slate-700">
                                <Phone className="w-3 h-3" /> {loc.publicContactPhone}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Live Station Truck Counts */}
                        <div className="grid grid-cols-4 gap-2 text-center text-[11px]">
                          <div className="bg-slate-50 border border-slate-200 rounded py-1.5">
                            <div className="font-mono-data font-bold text-slate-900">{loc.counts.waiting}</div>
                            <div className="text-slate-500">Waiting</div>
                          </div>
                          <div className="bg-slate-50 border border-slate-200 rounded py-1.5">
                            <div className="font-mono-data font-bold text-amber-800">{loc.counts.loading}</div>
                            <div className="text-slate-500">Loading</div>
                          </div>
                          <div className="bg-slate-50 border border-slate-200 rounded py-1.5">
                            <div className="font-mono-data font-bold text-emerald-800">{loc.counts.ready}</div>
                            <div className="text-slate-500">Ready</div>
                          </div>
                          <div className="bg-slate-50 border border-slate-200 rounded py-1.5">
                            <div className="font-mono-data font-bold text-blue-800">{loc.counts.departed}</div>
                            <div className="text-slate-500">Departed</div>
                          </div>
                        </div>

                        {loc.nextConfirmedDepartureAt && (
                          <div className="text-[11px] text-emerald-800 font-medium">
                            Next Confirmed Departure:{' '}
                            <span className="font-mono-data">
                              {formatEthiopianDateHint(loc.nextConfirmedDepartureAt)}
                            </span>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEntity({ kind: 'station', station: loc });
                              jumpTo(loc.latitude, loc.longitude, 16, true);
                              setMobilePanel('map');
                            }}
                            className="min-h-[38px] px-3 py-1.5 text-xs font-semibold bg-[#0B192C] text-white rounded hover:bg-slate-800 inline-flex items-center gap-1.5"
                          >
                            <MapPin className="w-3.5 h-3.5" /> Focus Map
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRouteSummary(null);
                              setRouteError(null);
                              setRouteOriginStation((prev) =>
                                prev?.stationId === loc.stationId ? null : loc
                              );
                              setMobilePanel('map');
                            }}
                            className="min-h-[38px] px-3 py-1.5 text-xs font-semibold border border-blue-700 text-blue-800 rounded hover:bg-blue-50 inline-flex items-center gap-1.5"
                          >
                            <Route className="w-3.5 h-3.5" />
                            {routeOriginStation?.stationId === loc.stationId
                              ? 'Hide Route'
                              : t.showRoadRoute}
                          </button>
                          <a
                            href={`https://www.google.com/maps/dir/?api=1&destination=${loc.latitude},${loc.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[38px] px-3 py-1.5 text-xs font-semibold border border-slate-300 text-slate-700 rounded hover:bg-slate-50 inline-flex items-center gap-1"
                          >
                            {t.getDirections} <ArrowUpRight className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* B. Registered Trucks Serving This Destination */}
                <div className="space-y-3">
                  <h2 className="font-display text-base font-bold text-[#0B192C] flex items-center justify-between">
                    <span>Trucks Serving {discovery.destination.nameEn}</span>
                    <span className="text-xs font-mono-data font-normal text-slate-500">
                      {discovery.vehicles.length} vehicle(s)
                    </span>
                  </h2>

                  {discovery.vehicles.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-lg p-5 text-xs text-slate-500">
                      No trucks are currently assigned to {discovery.destination.nameEn}.
                    </div>
                  ) : (
                    discovery.vehicles.map((veh) => (
                      <div
                        key={veh.assignmentId}
                        className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-data text-sm font-bold text-[#0B192C] inline-flex items-center gap-1.5">
                                <Truck className="w-4 h-4 text-blue-700" />
                                {veh.plateNumber}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded ${statusToneClass(
                                  veh.truckStatus
                                )}`}
                              >
                                {formatTruckStatusLabel(veh.truckStatus)}
                              </span>
                              {veh.isDemo && (
                                <span className="text-[10px] font-mono-data font-semibold text-amber-700">
                                  DEMO
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              {veh.vehicleType} ({veh.model}) · {veh.loadingStationName}
                            </div>
                          </div>
                          <span
                            className="px-2 py-0.5 text-[10px] font-mono-data font-semibold text-white rounded shrink-0"
                            style={{ backgroundColor: MAP_STATUS_COLOR[veh.mapStatus] }}
                          >
                            {veh.mapStatus.replace(/_/g, ' ')}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 border border-slate-200 rounded p-2.5">
                          <div>
                            <span className="text-[11px] text-slate-500 block">Verified Capacity</span>
                            <span className="font-mono-data font-semibold text-slate-900">
                              {veh.verifiedCapacityKg.toLocaleString()} kg
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block">Available Capacity</span>
                            <span className="font-mono-data font-semibold text-slate-900">
                              {veh.availableCapacityKg !== null
                                ? `${veh.availableCapacityKg.toLocaleString()} kg`
                                : t.notSpecified}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block">Departure Schedule</span>
                            <span className="font-medium text-slate-800">
                              {veh.confirmedDeparture && veh.scheduledDepartureAt
                                ? formatEthiopianDateHint(veh.scheduledDepartureAt).split('(')[0]
                                : 'Not confirmed'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block">Location Source</span>
                            <span className="text-amber-800 font-medium">
                              {veh.latestLocationSourceLabel}
                            </span>
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Last Reported: <strong>{veh.latestLocationText}</strong>
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedEntity({ kind: 'vehicle', vehicle: veh });
                                jumpTo(veh.latitude, veh.longitude, 15, true);
                                setMobilePanel('map');
                              }}
                              className="px-2.5 py-1 text-xs font-semibold border border-slate-300 rounded hover:bg-slate-50"
                            >
                              View on Map
                            </button>
                            <button
                              type="button"
                              disabled={refreshingVehicleId === veh.vehicleId}
                              onClick={() => void handleRefreshVehicleStatus(veh.vehicleId)}
                              className="px-2.5 py-1 text-xs font-medium text-blue-700 hover:underline inline-flex items-center gap-1"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  refreshingVehicleId === veh.vehicleId ? 'animate-spin' : ''
                                }`}
                              />
                              Refresh
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          {/* Right Panel: Interactive Google Satellite/Street Map */}
          <div
            className={`lg:col-span-7 ${
              mobilePanel === 'map' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              {/* Map Controls Strip */}
              <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => jumpTo(ETHIOPIA_CENTER.lat, ETHIOPIA_CENTER.lng, 6)}
                    className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-300 rounded hover:bg-slate-100"
                  >
                    Ethiopia
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpTo(MERCATO_CENTER.lat, MERCATO_CENTER.lng, 16, true)}
                    className="px-2.5 py-1 text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-950 rounded hover:bg-amber-100"
                  >
                    Mercato Freight Zone
                  </button>
                  <button
                    type="button"
                    onClick={findNearestPoint}
                    className="px-2.5 py-1 text-xs font-semibold bg-white border border-slate-300 text-slate-800 rounded hover:bg-slate-100"
                  >
                    Near me
                  </button>
                  {nearMessage && (
                    <span role="status" className="text-xs text-slate-700">
                      {nearMessage}
                    </span>
                  )}
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 ml-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showMercatoLayer}
                      onChange={(e) => setShowMercatoLayer(e.target.checked)}
                    />
                    <Layers className="w-3.5 h-3.5 text-slate-500" />
                    Mercato Verified Points
                  </label>
                </div>

                <div className="inline-flex rounded border border-slate-300 bg-white overflow-hidden">
                  {(
                    [
                      { id: 'hybrid', label: 'Hybrid' },
                      { id: 'satellite', label: 'Satellite' },
                      { id: 'roadmap', label: 'Streets' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMapTypeId(m.id)}
                      className={`px-2.5 py-1 text-xs font-medium ${
                        mapTypeId === m.id ? 'bg-[#0B192C] text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {routeOriginStation && (
                <div className="px-4 py-2 bg-blue-50 border-b border-blue-200 text-xs text-blue-950 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Corridor Route: <strong>{routeOriginStation.stationName}</strong> →{' '}
                    <strong>{discovery?.destination.nameEn}</strong>
                    {routeSummary
                      ? ` · ${routeSummary.distanceKm} km (~${routeSummary.durationMin} min driving)`
                      : routeError
                        ? ` · ${routeError}`
                        : ' · Calculating via Google Routes API...'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRouteOriginStation(null)}
                    className="text-blue-800 underline font-semibold"
                  >
                    Clear Route
                  </button>
                </div>
              )}

              <div className="h-[460px] lg:h-[620px] w-full relative">
                {!configResolved ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    Loading Google Maps Platform configuration...
                  </div>
                ) : !apiKey ? (
                  <div className="h-full flex flex-col items-center justify-center p-6 text-center text-xs text-amber-900 bg-amber-50 space-y-2">
                    <ShieldCheck className="w-6 h-6 text-amber-700" />
                    <div className="font-semibold">Google Maps Key Not Configured (VITE_GOOGLE_MAPS_API_KEY)</div>
                    <p className="max-w-md text-amber-800">
                      Verified loading station coordinates and live truck statuses remain listed in the discovery panel.
                    </p>
                  </div>
                ) : (
                  <APIProvider
                    apiKey={apiKey}
                    libraries={['marker', 'routes']}
                    region="ET"
                    language={lang === 'am' ? 'am' : 'en'}
                  >
                    <GoogleMap
                      mapId={activeMapId}
                      defaultCenter={MERCATO_CENTER}
                      defaultZoom={12}
                      mapTypeId={mapTypeId}
                      gestureHandling="greedy"
                      streetViewControl={false}
                      mapTypeControl={false}
                      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                      className="w-full h-full"
                    >
                      <CameraAndTypeController targetCamera={targetCamera} mapTypeId={mapTypeId} />

                      {mercatoData && (
                        <MercatoVerifiedGeometriesLayer
                          visible={showMercatoLayer}
                          points={mercatoData.points}
                        />
                      )}

                      {routeOriginStation && discovery && (
                        <PublicRoadRouteLayer
                          originLat={routeOriginStation.latitude}
                          originLng={routeOriginStation.longitude}
                          destLat={discovery.destination.latitude}
                          destLng={discovery.destination.longitude}
                          onSummary={handleRouteSummary}
                        />
                      )}

                      {/* Destination Marker */}
                      {discovery && (
                        <AdvancedMarker
                          position={{
                            lat: discovery.destination.latitude,
                            lng: discovery.destination.longitude,
                          }}
                          title={`Destination: ${discovery.destination.nameEn}`}
                        >
                          <Pin background="#0B192C" borderColor="#F59E0B" glyphColor="#F59E0B" />
                        </AdvancedMarker>
                      )}

                      {/* Verified Loading Locations for Selected Destination */}
                      {discovery?.loadingLocations.map((loc) => (
                        <AdvancedMarker
                          key={`pub-loc-${loc.stationId}`}
                          position={{ lat: loc.latitude, lng: loc.longitude }}
                          title={`${loc.stationName} (${loc.operationalStatus})`}
                          onClick={() => setSelectedEntity({ kind: 'station', station: loc })}
                        >
                          <Pin background="#0F766E" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                        </AdvancedMarker>
                      ))}

                      {/* Verified Public Mercato Micro-Locations (never Minalesh Tera) */}
                      {mercPointsToRender
                        .filter((p) => p.pointCategory !== 'TRUCK_ROAD' && p.pointCategory !== 'RESTRICTED_ZONE')
                        .map((pt) => (
                          <AdvancedMarker
                            key={`merc-pt-${pt.id}`}
                            position={{ lat: pt.latitude, lng: pt.longitude }}
                            title={`${pt.name} (${pt.pointCategory.replace(/_/g, ' ')})`}
                            onClick={() => setSelectedEntity({ kind: 'mercatoPoint', point: pt })}
                          >
                            <Pin
                              background={
                                pt.pointCategory === 'TRUCK_PARKING'
                                  ? '#475569'
                                  : pt.pointCategory === 'DEPARTURE_GATE'
                                    ? '#B45309'
                                    : '#0F766E'
                              }
                              borderColor="#FFFFFF"
                              glyphColor="#FFFFFF"
                            />
                          </AdvancedMarker>
                        ))}

                      {/* Public Sanitized Vehicle Markers */}
                      {discovery?.vehicles.map((veh) => (
                        <AdvancedMarker
                          key={`pub-veh-${veh.assignmentId}`}
                          position={{ lat: veh.latitude, lng: veh.longitude }}
                          title={`${veh.plateNumber} · ${veh.mapStatus}`}
                          onClick={() => setSelectedEntity({ kind: 'vehicle', vehicle: veh })}
                        >
                          <Pin
                            background={MAP_STATUS_COLOR[veh.mapStatus]}
                            borderColor="#FFFFFF"
                            glyphColor="#FFFFFF"
                          />
                        </AdvancedMarker>
                      ))}

                      {selectedEntity && (
                        <InfoWindow
                          position={
                            selectedEntity.kind === 'station'
                              ? { lat: selectedEntity.station.latitude, lng: selectedEntity.station.longitude }
                              : selectedEntity.kind === 'vehicle'
                                ? { lat: selectedEntity.vehicle.latitude, lng: selectedEntity.vehicle.longitude }
                                : { lat: selectedEntity.point.latitude, lng: selectedEntity.point.longitude }
                          }
                          onCloseClick={() => setSelectedEntity(null)}
                        >
                          <div className="p-1 max-w-[260px] text-xs space-y-1.5 text-slate-900">
                            {selectedEntity.kind === 'station' && (
                              <>
                                <div className="font-bold text-[#0B192C] flex items-center gap-1">
                                  <Building2 className="w-3.5 h-3.5 text-teal-700" />
                                  {selectedEntity.station.stationName}
                                </div>
                                <div className="text-[11px] text-slate-600">
                                  {selectedEntity.station.localName || selectedEntity.station.address}
                                </div>
                                <div className="text-[11px] font-semibold text-emerald-800">
                                  {formatStationOpStatus(selectedEntity.station.operationalStatus)} ·{' '}
                                  {selectedEntity.station.counts.total} truck(s)
                                </div>
                                <a
                                  href={`https://www.google.com/maps/dir/?api=1&destination=${selectedEntity.station.latitude},${selectedEntity.station.longitude}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                                >
                                  {t.getDirections} <ArrowUpRight className="w-3 h-3" />
                                </a>
                              </>
                            )}
                            {selectedEntity.kind === 'vehicle' && (
                              <>
                                <div className="font-mono-data font-bold text-[#0B192C]">
                                  {selectedEntity.vehicle.plateNumber} · {selectedEntity.vehicle.mapStatus}
                                </div>
                                <div className="text-[11px] text-slate-700">
                                  Destination: <strong>{selectedEntity.vehicle.destinationName}</strong>
                                </div>
                                <div className="text-[11px] text-slate-600">
                                  Station: {selectedEntity.vehicle.loadingStationName}
                                </div>
                                <div className="text-[11px] text-amber-800">
                                  {selectedEntity.vehicle.latestLocationSourceLabel}
                                </div>
                              </>
                            )}
                            {selectedEntity.kind === 'mercatoPoint' && (
                              <>
                                <div className="font-bold text-[#0B192C]">{selectedEntity.point.name}</div>
                                <div className="text-[11px] text-slate-600">{selectedEntity.point.address}</div>
                                {selectedEntity.point.directionsText && (
                                  <div className="text-[11px] text-slate-500">
                                    {selectedEntity.point.directionsText}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </InfoWindow>
                      )}
                    </GoogleMap>
                  </APIProvider>
                )}

                {/* Map Legend & Privacy/Verification Safeguard */}
                <div className="bg-white/95 backdrop-blur border-t border-slate-200 px-3.5 py-2 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 bg-[#0F766E] inline-block rounded-sm" /> Verified Loading Bay
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 bg-[#D97706] inline-block rounded-sm" /> Loading Truck
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 bg-[#1D4ED8] inline-block rounded-sm" /> Departed / On Route
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 bg-[#DC2626] inline-block rounded-sm" /> Restricted Retail Core
                    </span>
                  </div>
                  <span className="text-slate-500">
                    Public view hides driver phones, licence refs, TINs, and unverified landmarks.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
