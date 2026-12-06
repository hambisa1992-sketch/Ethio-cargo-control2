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
  Building2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Layers,
  MapPin,
  Navigation,
  Package,
  Radio,
  RefreshCw,
  Route,
  Search,
  ShieldAlert,
  Truck,
  X,
} from 'lucide-react';
import { formatEtb, formatEthiopianDateHint, LangCode } from '../i18n/translations';
import {
  ActorProfile,
  CargoMovementRow,
  CheckpointItem,
  JourneyRow,
  LoadingPointDetailItem,
  LoadingStationItem,
  ReferenceCatalog,
  RegionItem,
  VehicleRow,
} from '../types/ecc';
import { apiFetch } from '../lib/api';

const ETHIOPIA_CENTER = { lat: 9.145, lng: 40.4897 };
const MERCATO_CENTER = { lat: 9.0315, lng: 38.7385 };

type MapTypeChoice = 'hybrid' | 'satellite' | 'roadmap';

type SelectedEntity =
  | { kind: 'journey'; journey: JourneyRow }
  | { kind: 'station'; station: LoadingStationItem }
  | { kind: 'checkpoint'; checkpoint: CheckpointItem }
  | { kind: 'microPoint'; point: LoadingPointDetailItem }
  | { kind: 'place'; name: string; address: string; lat: number; lng: number }
  | null;

interface PlaceSuggestionItem {
  id: string;
  label: string;
  secondary: string;
  source: 'google_place' | 'station' | 'checkpoint' | 'region' | 'journey';
  placePrediction?: google.maps.places.PlacePrediction;
  lat?: number;
  lng?: number;
  zoom?: number;
  journey?: JourneyRow;
  station?: LoadingStationItem;
  checkpoint?: CheckpointItem;
}

function classifyGmpServiceError(err: unknown, featureLabel: string): {
  userMessage: string;
  isQuota: boolean;
  code: string;
} {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const upper = raw.toUpperCase();
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('OVER_QUERY_LIMIT') || upper.includes('429')) {
    return {
      code: 'quota_exceeded',
      isQuota: true,
      userMessage: `${featureLabel} quota limit reached.`,
    };
  }
  if (upper.includes('REFERER') || upper.includes('REFERRER')) {
    return {
      code: 'referrer_restricted',
      isQuota: false,
      userMessage: `${featureLabel} blocked by HTTP referrer restriction for ${window.location.origin}.`,
    };
  }
  if (upper.includes('BILLING')) {
    return {
      code: 'billing_unavailable',
      isQuota: false,
      userMessage: `${featureLabel} requires active Google Cloud billing.`,
    };
  }
  if (upper.includes('HAS NOT BEEN USED') || upper.includes('API_NOT_ACTIVATED') || upper.includes('DISABLED')) {
    return {
      code: 'api_not_activated',
      isQuota: false,
      userMessage: `${featureLabel} API is not enabled in Google Cloud Console.`,
    };
  }
  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || upper.includes('403')) {
    return {
      code: 'api_key_restricted',
      isQuota: false,
      userMessage: `${featureLabel} denied (check API restrictions and HTTP referrers on VITE_GOOGLE_MAPS_API_KEY).`,
    };
  }
  return {
    code: 'service_error',
    isQuota: false,
    userMessage: `${featureLabel} unavailable right now.`,
  };
}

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

const CorridorPolylinesLayer: React.FC<{
  showCorridors: boolean;
  showJourneyRoutes: boolean;
  journeys: JourneyRow[];
  selectedJourneyId: number | null;
}> = ({ showCorridors, showJourneyRoutes, journeys, selectedJourneyId }) => {
  const map = useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    if (!map || (!showCorridors && !showJourneyRoutes)) return;

    const created: google.maps.Polyline[] = [];

    if (showCorridors) {
      const seenPairs: Record<string, boolean> = {};
      for (const j of journeys) {
        if (
          j.originLatitude == null ||
          j.originLongitude == null ||
          j.destinationLatitude == null ||
          j.destinationLongitude == null
        ) {
          continue;
        }
        const pairKey = `${j.originRegionId}-${j.destinationRegionId}`;
        if (seenPairs[pairKey]) continue;
        seenPairs[pairKey] = true;

        const line = new google.maps.Polyline({
          path: [
            { lat: j.originLatitude, lng: j.originLongitude },
            { lat: j.destinationLatitude, lng: j.destinationLongitude },
          ],
          geodesic: true,
          strokeColor: '#1D4ED8',
          strokeOpacity: 0.45,
          strokeWeight: 3,
          map,
        });
        created.push(line);
      }
    }

    if (showJourneyRoutes) {
      for (const j of journeys) {
        const pts: google.maps.LatLngLiteral[] = [];
        if (j.originLatitude != null && j.originLongitude != null) {
          pts.push({ lat: j.originLatitude, lng: j.originLongitude });
        }
        const sortedEvents = [...j.locationEvents].sort(
          (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime()
        );
        for (const ev of sortedEvents) {
          pts.push({ lat: ev.latitude, lng: ev.longitude });
        }
        if (j.latestLatitude != null && j.latestLongitude != null) {
          const last = pts[pts.length - 1];
          if (!last || last.lat !== j.latestLatitude || last.lng !== j.latestLongitude) {
            pts.push({ lat: j.latestLatitude, lng: j.latestLongitude });
          }
        }
        if (j.status === 'DELIVERY_COMPLETED' && j.destinationLatitude != null && j.destinationLongitude != null) {
          pts.push({ lat: j.destinationLatitude, lng: j.destinationLongitude });
        }
        if (pts.length >= 2) {
          const isSelected = selectedJourneyId === j.id;
          const line = new google.maps.Polyline({
            path: pts,
            geodesic: true,
            strokeColor: isSelected ? '#F59E0B' : j.status === 'DELIVERY_COMPLETED' ? '#059669' : '#0F172A',
            strokeOpacity: isSelected ? 0.95 : 0.72,
            strokeWeight: isSelected ? 4.5 : 2.5,
            map,
          });
          created.push(line);
        }
      }
    }

    polylinesRef.current = created;

    return () => {
      created.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, showCorridors, showJourneyRoutes, journeys, selectedJourneyId]);

  return null;
};

const OfficerMicroGeometriesLayer: React.FC<{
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
        created.push(
          new google.maps.Polyline({
            path: pt.geometryJson,
            geodesic: true,
            strokeColor: '#0284C7',
            strokeOpacity: 0.9,
            strokeWeight: 4,
            map,
          })
        );
      } else if (pt.pointCategory === 'RESTRICTED_ZONE' && pt.geometryJson.length >= 3) {
        created.push(
          new google.maps.Polygon({
            paths: pt.geometryJson,
            strokeColor: '#DC2626',
            strokeOpacity: 0.85,
            strokeWeight: 2,
            fillColor: '#EF4444',
            fillOpacity: 0.18,
            map,
          })
        );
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

const JourneyDrivingRouteLayer: React.FC<{
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  onSummary?: (info: { distanceKm: number; durationMin: number } | null, errorMsg?: string | null) => void;
}> = ({ originLat, originLng, destLat, destLng, onSummary }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const onSummaryRef = useRef(onSummary);
  onSummaryRef.current = onSummary;

  useEffect(() => {
    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${originLat},${originLng}->${destLat},${destLng}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      activePromise = routesLib.Route.computeRoutes({
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then((res: any) => {
        const routes = res.routes;
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastFetchedKeyRef.current = requestKey;
        if (!routes || routes.length === 0) {
          onSummaryRef.current?.(null, 'No road route returned between origin and destination.');
          return;
        }
        const route = routes[0];
        const newPolylines = route.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#0284C7',
            strokeOpacity: 0.95,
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
      .catch((error: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastFetchedKeyRef.current = requestKey;
        const classified = classifyGmpServiceError(error, 'Routes API');
        if (classified.isQuota) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded', { detail: { message: classified.userMessage } }));
        }
        onSummaryRef.current?.(null, classified.userMessage);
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

const MapLocationSearchBar: React.FC<{
  catalog: ReferenceCatalog;
  journeys: JourneyRow[];
  onPickResult: (item: PlaceSuggestionItem) => void;
}> = ({ catalog, journeys, onPickResult }) => {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [placeSuggestions, setPlaceSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loadingPlaces, setLoadingPlaces] = useState(false);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2 || !placesLib) {
      setPlaceSuggestions([]);
      return;
    }

    const reqKey = trimmed.toLowerCase();
    if (lastFetchedKeyRef.current === reqKey) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        setLoadingPlaces(true);
        setSearchError(null);
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const { suggestions } = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['et'],
        });
        if (cancelled) return;
        lastFetchedKeyRef.current = reqKey;
        setPlaceSuggestions(suggestions);
      } catch (err) {
        if (cancelled) return;
        lastFetchedKeyRef.current = reqKey;
        const classified = classifyGmpServiceError(err, 'Google Places');
        if (classified.isQuota) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded', { detail: { message: classified.userMessage } }));
        }
        setSearchError(classified.userMessage);
      } finally {
        if (!cancelled) setLoadingPlaces(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, placesLib]);

  const localMatches = useMemo<PlaceSuggestionItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const items: PlaceSuggestionItem[] = [];

    for (const s of catalog.loadingStations) {
      if (s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q) || s.address.toLowerCase().includes(q)) {
        items.push({
          id: `stn-${s.id}`,
          label: s.name,
          secondary: `Loading Station · ${s.code} · ${s.address}`,
          source: 'station',
          lat: s.latitude,
          lng: s.longitude,
          zoom: 15,
          station: s,
        });
      }
    }
    for (const c of catalog.checkpoints) {
      if (c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || c.corridorName.toLowerCase().includes(q)) {
        items.push({
          id: `chk-${c.id}`,
          label: c.name,
          secondary: `Checkpoint · ${c.corridorName}`,
          source: 'checkpoint',
          lat: c.latitude,
          lng: c.longitude,
          zoom: 13,
          checkpoint: c,
        });
      }
    }
    for (const r of catalog.regions) {
      if (r.nameEn.toLowerCase().includes(q) || r.capitalCity.toLowerCase().includes(q)) {
        items.push({
          id: `reg-${r.id}`,
          label: `${r.nameEn} (${r.capitalCity})`,
          secondary: `Region · ${r.code}`,
          source: 'region',
          lat: r.latitude,
          lng: r.longitude,
          zoom: r.code === 'AA' || r.code === 'DD' ? 12 : 8,
        });
      }
    }
    for (const j of journeys) {
      if (
        j.journeyCode.toLowerCase().includes(q) ||
        j.vehiclePlateNumber.toLowerCase().includes(q) ||
        (j.latestLocationText ?? '').toLowerCase().includes(q)
      ) {
        const lat = j.latestLatitude ?? j.originLatitude;
        const lng = j.latestLongitude ?? j.originLongitude;
        if (lat != null && lng != null) {
          items.push({
            id: `jrn-${j.id}`,
            label: `${j.journeyCode} · ${j.vehiclePlateNumber}`,
            secondary: `${j.originRegionName} → ${j.destinationRegionName} · ${j.status.replace(/_/g, ' ')}`,
            source: 'journey',
            lat,
            lng,
            zoom: 13,
            journey: j,
          });
        }
      }
    }
    return items.slice(0, 6);
  }, [query, catalog, journeys]);

  const handleSelectGooglePlace = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    const prediction = suggestion.placePrediction;
    if (!prediction) return;
    try {
      const place = prediction.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
      sessionTokenRef.current = null;
      const loc = place.location;
      if (loc) {
        onPickResult({
          id: `gp-${prediction.placeId}`,
          label: place.displayName || prediction.mainText?.text || 'Location',
          secondary: place.formattedAddress || prediction.secondaryText?.text || 'Ethiopia',
          source: 'google_place',
          lat: loc.lat(),
          lng: loc.lng(),
          zoom: 15,
        });
        setQuery(place.displayName || prediction.mainText?.text || '');
        setOpen(false);
      }
    } catch (err) {
      const classified = classifyGmpServiceError(err, 'Google Places');
      setSearchError(classified.userMessage);
      if (classified.isQuota) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded', { detail: { message: classified.userMessage } }));
      }
    }
  };

  return (
    <div className="relative w-full md:w-80">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
        <input
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            lastFetchedKeyRef.current = null;
          }}
          placeholder="Search location, Mercato, station, plate..."
          className="w-full pl-8 pr-8 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setPlaceSuggestions([]);
              setSearchError(null);
            }}
            className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
            aria-label="Clear map search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && query.trim().length >= 1 && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-xl z-40 max-h-80 overflow-y-auto divide-y divide-slate-100">
          {localMatches.length > 0 && (
            <div className="p-1.5">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Freight Network & Active Journeys
              </div>
              {localMatches.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onPickResult(item);
                    setOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded hover:bg-slate-50 flex items-start gap-2"
                >
                  <MapPin className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">{item.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{item.secondary}</div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {searchError ? (
            <div className="px-3 py-2.5 text-[11px] text-amber-800 bg-amber-50 flex items-center justify-between gap-2">
              <span>{searchError}</span>
              <button
                type="button"
                onClick={() => {
                  lastFetchedKeyRef.current = null;
                  setSearchError(null);
                }}
                className="underline font-semibold shrink-0"
              >
                Retry
              </button>
            </div>
          ) : (
            placeSuggestions.length > 0 && (
              <div className="p-1.5">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Ethiopia Places & Streets {loadingPlaces ? '· Searching...' : ''}
                </div>
                {placeSuggestions.map((s, idx) => (
                  <button
                    key={s.placePrediction?.placeId || idx}
                    type="button"
                    onClick={() => void handleSelectGooglePlace(s)}
                    className="w-full text-left px-2.5 py-2 rounded hover:bg-slate-50 flex items-start gap-2"
                  >
                    <Compass className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 truncate">
                        {s.placePrediction?.mainText?.text || s.placePrediction?.text?.text}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {s.placePrediction?.secondaryText?.text || 'Ethiopia'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )
          )}

          {localMatches.length === 0 && placeSuggestions.length === 0 && !loadingPlaces && !searchError && (
            <div className="px-3 py-4 text-center text-xs text-slate-500">
              No matching Ethiopia freight points or addresses found.
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export interface NationalLiveMapProps {
  mode: 'national' | 'mercato' | 'embedded';
  lang: LangCode;
  actor: ActorProfile;
  catalog: ReferenceCatalog;
  journeys: JourneyRow[];
  vehicles: VehicleRow[];
  cargos: CargoMovementRow[];
  selectedRegionId: number | null;
  onSelectRegion?: (regionId: number | null) => void;
  onRefreshData?: () => Promise<void> | void;
  onNavigateRoute?: (route: string) => void;
}

export const NationalLiveMap: React.FC<NationalLiveMapProps> = ({
  mode,
  lang,
  actor,
  catalog,
  journeys,
  vehicles,
  cargos,
  selectedRegionId,
  onSelectRegion,
  onRefreshData,
  onNavigateRoute,
}) => {
  const buildApiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const buildMapId = (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || '').trim();
  const [runtimeConfig, setRuntimeConfig] = useState<{ apiKey: string; mapId: string } | null>(() =>
    buildApiKey ? { apiKey: buildApiKey, mapId: buildMapId || 'DEMO_MAP_ID' } : null
  );
  const [configResolved, setConfigResolved] = useState<boolean>(Boolean(buildApiKey));
  const [mapRuntimeError, setMapRuntimeError] = useState<{ code: string; message: string } | null>(null);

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
      .catch(() => {
        // Keep missing-key state
      })
      .finally(() => {
        if (!cancelled) setConfigResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, [buildApiKey, buildMapId]);

  useEffect(() => {
    const onMapError = (evt: Event) => {
      const detail = (evt as CustomEvent<{ code?: string; message?: string }>).detail;
      if (detail?.message) {
        setMapRuntimeError({
          code: detail.code || 'maps_error',
          message: detail.message,
        });
      }
    };
    window.addEventListener('gmp-map-error', onMapError);
    return () => window.removeEventListener('gmp-map-error', onMapError);
  }, []);

  const apiKey = runtimeConfig?.apiKey || '';
  const activeMapId = runtimeConfig?.mapId || buildMapId || 'DEMO_MAP_ID';

  const [mapTypeId, setMapTypeId] = useState<MapTypeChoice>('hybrid');
  const [targetCamera, setTargetCamera] = useState<{ lat: number; lng: number; zoom: number; seq: number } | null>(() =>
    mode === 'mercato' ? { ...MERCATO_CENTER, zoom: 16, seq: 1 } : null
  );
  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity>(null);
  const [computeRouteJourneyId, setComputeRouteJourneyId] = useState<number | null>(null);
  const [computedRouteSummary, setComputedRouteSummary] = useState<{ distanceKm: number; durationMin: number } | null>(
    null
  );
  const [computedRouteError, setComputedRouteError] = useState<string | null>(null);

  // Operational layers (real reported location events shown by default; optional station origin fallback disabled by default)
  const [showVehicles, setShowVehicles] = useState(true);
  const [showStationOriginTrucks, setShowStationOriginTrucks] = useState(false);
  const [showStations, setShowStations] = useState(true);
  const [showCheckpoints, setShowCheckpoints] = useState(true);
  const [showCorridors, setShowCorridors] = useState(mode !== 'mercato');
  const [showJourneyRoutes, setShowJourneyRoutes] = useState(true);
  const [showMicroLocations, setShowMicroLocations] = useState(true);
  const [showUnverifiedReferences, setShowUnverifiedReferences] = useState(false);
  const [officerPoints, setOfficerPoints] = useState<LoadingPointDetailItem[]>(
    () => catalog.loadingPointDetails ?? []
  );
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Mercato Operations collapsible panel
  const [mercatoPanelOpen, setMercatoPanelOpen] = useState(mode === 'mercato');
  const [mercatoTab, setMercatoTab] = useState<'journeys' | 'trucks' | 'cargo' | 'stations'>('journeys');

  useEffect(() => {
    if (mode === 'embedded' || ['CARGO_OWNER', 'DRIVER', 'TRANSPORT_OPERATOR'].includes(actor.roleCode)) {
      setOfficerPoints(catalog.loadingPointDetails ?? []);
      return;
    }
    let cancelled = false;
    apiFetch<{ loadingPoints: LoadingPointDetailItem[] }>('/api/geography/loading-points', { requireAuth: true })
      .then((res) => {
        if (!cancelled) setOfficerPoints(res.loadingPoints);
      })
      .catch(() => {
        if (!cancelled) setOfficerPoints(catalog.loadingPointDetails ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, actor.roleCode, catalog.loadingPointDetails]);

  useEffect(() => {
    if (mode === 'mercato') {
      setTargetCamera((prev) => ({ ...MERCATO_CENTER, zoom: 16, seq: (prev?.seq ?? 0) + 1 }));
      setMapTypeId('hybrid');
      setMercatoPanelOpen(true);
    }
  }, [mode]);

  useEffect(() => {
    if (!selectedRegionId || mode === 'mercato') return;
    const reg = catalog.regions.find((r) => r.id === selectedRegionId);
    if (reg) {
      setTargetCamera((prev) => ({
        lat: reg.latitude,
        lng: reg.longitude,
        zoom: reg.code === 'AA' || reg.code === 'DD' ? 12 : 8,
        seq: (prev?.seq ?? 0) + 1,
      }));
    }
  }, [selectedRegionId, catalog.regions, mode]);

  const jumpTo = useCallback((lat: number, lng: number, zoom: number, forceHybrid = false) => {
    setTargetCamera((prev) => ({ lat, lng, zoom, seq: (prev?.seq ?? 0) + 1 }));
    if (forceHybrid) setMapTypeId('hybrid');
  }, []);

  const scopedJourneys = useMemo(() => {
    if (!selectedRegionId) return journeys;
    return journeys.filter(
      (j) => j.originRegionId === selectedRegionId || j.destinationRegionId === selectedRegionId
    );
  }, [journeys, selectedRegionId]);

  const addisRegion = useMemo(() => catalog.regions.find((r) => r.code === 'AA') ?? null, [catalog.regions]);
  const mercatoStations = useMemo(
    () =>
      catalog.loadingStations.filter(
        (s) => s.code.includes('MERCATO') || (addisRegion ? s.regionId === addisRegion.id : false)
      ),
    [catalog.loadingStations, addisRegion]
  );
  const mercatoCheckpoints = useMemo(
    () =>
      catalog.checkpoints.filter(
        (c) => c.code.includes('MERCATO') || (addisRegion ? c.regionId === addisRegion.id : false)
      ),
    [catalog.checkpoints, addisRegion]
  );

  // Addis Ababa / Mercato operational scope
  const mercatoJourneys = useMemo(() => {
    const aaId = addisRegion?.id;
    return journeys.filter((j) => {
      const touchesAA = aaId ? j.originRegionId === aaId || j.destinationRegionId === aaId : false;
      const nearMercato =
        j.latestLatitude != null &&
        j.latestLongitude != null &&
        Math.abs(j.latestLatitude - MERCATO_CENTER.lat) < 0.08 &&
        Math.abs(j.latestLongitude - MERCATO_CENTER.lng) < 0.08;
      return touchesAA || nearMercato;
    });
  }, [journeys, addisRegion]);

  const mercatoCargos = useMemo(() => {
    const aaId = addisRegion?.id;
    return cargos.filter(
      (c) => (aaId && c.loadingRegionId === aaId) || c.loadingStationName.toLowerCase().includes('mercato')
    );
  }, [cargos, addisRegion]);

  const activeMercatoJourneys = useMemo(
    () =>
      mercatoJourneys.filter((j) =>
        ['REGISTERED', 'LOADING', 'READY_FOR_DEPARTURE', 'IN_TRANSIT', 'AT_CHECKPOINT', 'DELAYED'].includes(j.status)
      ),
    [mercatoJourneys]
  );
  const completedMercatoDeliveries = useMemo(
    () => mercatoJourneys.filter((j) => j.status === 'DELIVERY_COMPLETED'),
    [mercatoJourneys]
  );
  const pendingMercatoRegistrations = useMemo(
    () => mercatoCargos.filter((c) => c.registrationStatus === 'DRAFT'),
    [mercatoCargos]
  );

  // Plottable vehicle markers based strictly on real coordinates
  const vehicleMarkers = useMemo(() => {
    return scopedJourneys
      .map((j) => {
        const hasReportedCoords = j.latestLatitude != null && j.latestLongitude != null;
        if (hasReportedCoords) {
          return {
            journey: j,
            lat: j.latestLatitude!,
            lng: j.latestLongitude!,
            isStationFallback: false,
          };
        }
        if (
          showStationOriginTrucks &&
          j.originLatitude != null &&
          j.originLongitude != null &&
          !['DELIVERY_COMPLETED', 'CANCELLED'].includes(j.status)
        ) {
          return {
            journey: j,
            lat: j.originLatitude,
            lng: j.originLongitude,
            isStationFallback: true,
          };
        }
        return null;
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);
  }, [scopedJourneys, showStationOriginTrucks]);

  const activeRouteJourney = useMemo(
    () => journeys.find((j) => j.id === computeRouteJourneyId) ?? null,
    [journeys, computeRouteJourneyId]
  );

  const handleRouteSummary = useCallback(
    (info: { distanceKm: number; durationMin: number } | null, errorMsg?: string | null) => {
      setComputedRouteSummary(info);
      setComputedRouteError(errorMsg || null);
    },
    []
  );

  const containerHeightClass =
    mode === 'embedded'
      ? 'h-[360px]'
      : 'h-[calc(100vh-12.5rem)] min-h-[540px]';

  if (!configResolved) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 text-xs text-slate-600">
        Checking Google Maps Platform configuration...
      </div>
    );
  }

  if (!apiKey) {
    return (
      <div className="bg-amber-50 border border-amber-300 rounded-lg p-6 text-xs text-amber-950 space-y-2.5">
        <div className="font-semibold flex items-center gap-2 text-sm">
          <ShieldAlert className="w-4 h-4 text-amber-700" />
          Google Maps Platform API Key Missing (<code>VITE_GOOGLE_MAPS_API_KEY</code>)
        </div>
        <p>
          Configure <code>VITE_GOOGLE_MAPS_API_KEY</code> in Google AI Studio Secrets / Environment Variables to enable live Satellite &amp; Hybrid Ethiopia imagery, Places search, and Routes calculation.
        </p>
        <div className="text-[11px] text-amber-900 space-y-1">
          <div>
            <strong>Mandatory variable:</strong> <code>VITE_GOOGLE_MAPS_API_KEY</code> (shared by Maps JavaScript API, Places API New, and Routes API)
          </div>
          <div>
            <strong>Optional variable:</strong> <code>VITE_GOOGLE_MAPS_MAP_ID</code> (defaults to <code>DEMO_MAP_ID</code>)
          </div>
        </div>
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={apiKey}
      libraries={['marker', 'places', 'routes']}
      region="ET"
      language={lang === 'am' ? 'am' : 'en'}
      onError={(err) => {
        const msg = err instanceof Error ? err.message : 'Unable to load Google Maps JavaScript SDK script.';
        setMapRuntimeError({ code: 'sdk_load_error', message: msg });
      }}
    >
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
        {mapRuntimeError && (
          <div className="bg-red-50 border-b border-red-200 px-4 py-3 text-xs text-red-950 flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
                Google Maps Runtime Diagnostic ({mapRuntimeError.code})
              </div>
              <div>{mapRuntimeError.message}</div>
              <div className="text-[11px] text-red-800">
                Required Google Cloud APIs: <strong>Maps JavaScript API</strong>, <strong>Places API (New)</strong>, <strong>Routes API</strong> · Allowed origin: <code>{window.location.origin}/*</code>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMapRuntimeError(null)}
              className="text-red-800 hover:text-red-950 font-semibold shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}
        {/* Top GIS Operational Toolbar */}
        {mode !== 'embedded' && (
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Quick Spatial Presets */}
              <div className="inline-flex rounded-md border border-slate-300 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    onSelectRegion?.(null);
                    jumpTo(ETHIOPIA_CENTER.lat, ETHIOPIA_CENTER.lng, 6);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border-r border-slate-200 whitespace-nowrap"
                >
                  Ethiopia Wide
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (addisRegion) onSelectRegion?.(addisRegion.id);
                    jumpTo(MERCATO_CENTER.lat, MERCATO_CENTER.lng, 16, true);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-[#0B192C] bg-amber-50 hover:bg-amber-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Navigation className="w-3.5 h-3.5 text-amber-700" />
                  Mercato, Addis Ababa
                </button>
              </div>

              {/* Region Jump Selector */}
              <select
                value={selectedRegionId ?? ''}
                onChange={(e) => {
                  const id = e.target.value ? Number(e.target.value) : null;
                  onSelectRegion?.(id);
                  if (!id) {
                    jumpTo(ETHIOPIA_CENTER.lat, ETHIOPIA_CENTER.lng, 6);
                  } else {
                    const reg = catalog.regions.find((r) => r.id === id);
                    if (reg) jumpTo(reg.latitude, reg.longitude, reg.code === 'AA' || reg.code === 'DD' ? 12 : 8);
                  }
                }}
                disabled={Boolean(actor.assignedRegionId && actor.scopeLevel !== 'FEDERAL')}
                className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                aria-label="Navigate to Ethiopian Region"
              >
                <option value="">All Regions (National)</option>
                {catalog.regions.map((r: RegionItem) => (
                  <option key={r.id} value={r.id}>
                    {r.nameEn} ({r.capitalCity})
                  </option>
                ))}
              </select>

              {/* Places + Operational Catalog Search */}
              <MapLocationSearchBar
                catalog={catalog}
                journeys={journeys}
                onPickResult={(item) => {
                  if (item.lat != null && item.lng != null) {
                    jumpTo(item.lat, item.lng, item.zoom ?? 15);
                  }
                  if (item.journey) {
                    setSelectedEntity({ kind: 'journey', journey: item.journey });
                  } else if (item.station) {
                    setSelectedEntity({ kind: 'station', station: item.station });
                  } else if (item.checkpoint) {
                    setSelectedEntity({ kind: 'checkpoint', checkpoint: item.checkpoint });
                  } else if (item.lat != null && item.lng != null) {
                    setSelectedEntity({
                      kind: 'place',
                      name: item.label,
                      address: item.secondary,
                      lat: item.lat,
                      lng: item.lng,
                    });
                  }
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Base Imagery Switcher */}
              <div className="inline-flex rounded-md border border-slate-300 bg-white overflow-hidden">
                {(
                  [
                    { id: 'hybrid', label: 'Hybrid (Sat + Streets)' },
                    { id: 'satellite', label: 'Satellite' },
                    { id: 'roadmap', label: 'Streets' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMapTypeId(opt.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                      mapTypeId === opt.id
                        ? 'bg-[#0B192C] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Operational Map Layers Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setFiltersOpen((o) => !o)}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5 text-slate-600" />
                  Map Layers
                </button>
                {filtersOpen && (
                  <div className="absolute right-0 mt-1.5 w-64 bg-white border border-slate-200 rounded-lg shadow-xl z-40 p-3 space-y-2 text-xs">
                    <div className="font-semibold text-slate-900 pb-1 border-b border-slate-100 flex items-center justify-between">
                      <span>Operational Map Layers</span>
                      <button type="button" onClick={() => setFiltersOpen(false)} className="text-slate-400">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={showVehicles} onChange={(e) => setShowVehicles(e.target.checked)} />
                      <span>Active Freight Vehicles ({vehicleMarkers.length})</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer pl-4 text-[11px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={showStationOriginTrucks}
                        onChange={(e) => setShowStationOriginTrucks(e.target.checked)}
                      />
                      <span>Include station-origin trucks (no GPS)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={showStations} onChange={(e) => setShowStations(e.target.checked)} />
                      <span>Loading Stations ({catalog.loadingStations.length})</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showCheckpoints}
                        onChange={(e) => setShowCheckpoints(e.target.checked)}
                      />
                      <span>Checkpoints ({catalog.checkpoints.length})</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showCorridors}
                        onChange={(e) => setShowCorridors(e.target.checked)}
                      />
                      <span>Freight Corridors</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showJourneyRoutes}
                        onChange={(e) => setShowJourneyRoutes(e.target.checked)}
                      />
                      <span>Reported Journey Paths</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showMicroLocations}
                        onChange={(e) => setShowMicroLocations(e.target.checked)}
                      />
                      <span>Mercato Truck Parks, Gates &amp; Roads</span>
                    </label>
                    {!['CARGO_OWNER', 'DRIVER', 'TRANSPORT_OPERATOR'].includes(actor.roleCode) && (
                      <label className="flex items-center gap-2 cursor-pointer pl-3 text-[11px] text-amber-800">
                        <input
                          type="checkbox"
                          checked={showUnverifiedReferences}
                          onChange={(e) => setShowUnverifiedReferences(e.target.checked)}
                        />
                        <span>Show Unverified Mapping References (e.g. Minalesh Tera)</span>
                      </label>
                    )}
                  </div>
                )}
              </div>

              {onRefreshData && (
                <button
                  type="button"
                  onClick={() => void onRefreshData()}
                  className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-100 inline-flex items-center gap-1"
                  title="Refresh database coordinates"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              )}

              {mode === 'mercato' && (
                <button
                  type="button"
                  onClick={() => setMercatoPanelOpen((o) => !o)}
                  className="px-3 py-1.5 text-xs font-semibold bg-[#0B192C] text-white rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                >
                  {mercatoPanelOpen ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                  Mercato Ops Panel
                </button>
              )}
            </div>
          </div>
        )}

        {/* Map + Operational Sidebars */}
        <div className="relative flex-1 flex flex-col lg:flex-row">
          {/* Interactive Google Map Canvas */}
          <div className={`relative flex-1 w-full ${containerHeightClass}`}>
            <GoogleMap
              mapId={activeMapId}
              defaultCenter={mode === 'mercato' ? MERCATO_CENTER : ETHIOPIA_CENTER}
              defaultZoom={mode === 'mercato' ? 16 : 6}
              mapTypeId={mapTypeId}
              gestureHandling="greedy"
              streetViewControl={false}
              fullscreenControl={mode !== 'embedded'}
              mapTypeControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
            >
              <CameraAndTypeController targetCamera={targetCamera} mapTypeId={mapTypeId} />

              <CorridorPolylinesLayer
                showCorridors={showCorridors}
                showJourneyRoutes={showJourneyRoutes}
                journeys={scopedJourneys}
                selectedJourneyId={selectedEntity?.kind === 'journey' ? selectedEntity.journey.id : null}
              />

              {activeRouteJourney &&
                activeRouteJourney.originLatitude != null &&
                activeRouteJourney.originLongitude != null &&
                activeRouteJourney.destinationLatitude != null &&
                activeRouteJourney.destinationLongitude != null && (
                  <JourneyDrivingRouteLayer
                    originLat={activeRouteJourney.originLatitude}
                    originLng={activeRouteJourney.originLongitude}
                    destLat={activeRouteJourney.destinationLatitude}
                    destLng={activeRouteJourney.destinationLongitude}
                    onSummary={handleRouteSummary}
                  />
                )}

              {/* Loading Station Markers */}
              {showStations &&
                catalog.loadingStations.map((stn) => (
                  <AdvancedMarker
                    key={`stn-${stn.id}`}
                    position={{ lat: stn.latitude, lng: stn.longitude }}
                    title={`${stn.name} (${stn.code})`}
                    onClick={() => setSelectedEntity({ kind: 'station', station: stn })}
                  >
                    <Pin
                      background={stn.code === 'STN-AA-MERCATO' ? '#0B192C' : '#0F766E'}
                      borderColor="#FFFFFF"
                      glyphColor="#FFFFFF"
                    />
                  </AdvancedMarker>
                ))}

              {/* Checkpoint Markers */}
              {showCheckpoints &&
                catalog.checkpoints.map((chk) => (
                  <AdvancedMarker
                    key={`chk-${chk.id}`}
                    position={{ lat: chk.latitude, lng: chk.longitude }}
                    title={`${chk.name} (${chk.corridorName})`}
                    onClick={() => setSelectedEntity({ kind: 'checkpoint', checkpoint: chk })}
                  >
                    <Pin background="#B45309" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                  </AdvancedMarker>
                ))}

              {/* Vehicle / Journey Markers (Real DB Coordinates Only) */}
              {showVehicles &&
                vehicleMarkers.map(({ journey }) => {
                  const lat = journey.latestLatitude ?? journey.originLatitude!;
                  const lng = journey.latestLongitude ?? journey.originLongitude!;
                  const pinColor =
                    journey.status === 'DELAYED'
                      ? '#DC2626'
                      : journey.status === 'DELIVERY_COMPLETED'
                        ? '#059669'
                        : '#1D4ED8';
                  return (
                    <AdvancedMarker
                      key={`jrn-${journey.id}`}
                      position={{ lat, lng }}
                      title={`${journey.vehiclePlateNumber} · ${journey.journeyCode}`}
                      onClick={() => {
                        setSelectedEntity({ kind: 'journey', journey });
                      }}
                    >
                      <Pin background={pinColor} borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                    </AdvancedMarker>
                  );
                })}

              <OfficerMicroGeometriesLayer
                visible={showMicroLocations}
                points={officerPoints.filter(
                  (p) => p.verificationStatus === 'VERIFIED' || showUnverifiedReferences
                )}
              />

              {/* Mercato Micro-Location Markers (Parking, Gates, Reference Landmarks) */}
              {showMicroLocations &&
                officerPoints
                  .filter(
                    (p) =>
                      p.stationId == null &&
                      p.pointCategory !== 'TRUCK_ROAD' &&
                      p.pointCategory !== 'RESTRICTED_ZONE' &&
                      (p.verificationStatus === 'VERIFIED' || showUnverifiedReferences)
                  )
                  .map((pt) => {
                    const isUnverified = pt.verificationStatus !== 'VERIFIED' || !pt.isPubliclyVisible;
                    return (
                      <AdvancedMarker
                        key={`micro-${pt.id}`}
                        position={{ lat: pt.latitude, lng: pt.longitude }}
                        title={`${pt.name}${isUnverified ? ' (UNVERIFIED — NOT PUBLIC)' : ''}`}
                        onClick={() => setSelectedEntity({ kind: 'microPoint', point: pt })}
                      >
                        <Pin
                          background={
                            isUnverified
                              ? '#DC2626'
                              : pt.pointCategory === 'TRUCK_PARKING'
                                ? '#475569'
                                : pt.pointCategory === 'DEPARTURE_GATE'
                                  ? '#B45309'
                                  : '#0F766E'
                          }
                          borderColor="#FFFFFF"
                          glyphColor="#FFFFFF"
                        />
                      </AdvancedMarker>
                    );
                  })}

              {/* Google Place Pin when searched */}
              {selectedEntity?.kind === 'place' && (
                <AdvancedMarker
                  position={{ lat: selectedEntity.lat, lng: selectedEntity.lng }}
                  title={selectedEntity.name}
                >
                  <Pin background="#0B192C" borderColor="#F59E0B" glyphColor="#F59E0B" />
                </AdvancedMarker>
              )}

              {/* Map InfoWindow for clicked marker */}
              {selectedEntity && (
                <InfoWindow
                  position={
                    selectedEntity.kind === 'journey'
                      ? {
                          lat: selectedEntity.journey.latestLatitude ?? selectedEntity.journey.originLatitude ?? ETHIOPIA_CENTER.lat,
                          lng: selectedEntity.journey.latestLongitude ?? selectedEntity.journey.originLongitude ?? ETHIOPIA_CENTER.lng,
                        }
                      : selectedEntity.kind === 'station'
                        ? { lat: selectedEntity.station.latitude, lng: selectedEntity.station.longitude }
                        : selectedEntity.kind === 'checkpoint'
                          ? { lat: selectedEntity.checkpoint.latitude, lng: selectedEntity.checkpoint.longitude }
                          : selectedEntity.kind === 'microPoint'
                            ? { lat: selectedEntity.point.latitude, lng: selectedEntity.point.longitude }
                            : { lat: selectedEntity.lat, lng: selectedEntity.lng }
                  }
                  onCloseClick={() => setSelectedEntity(null)}
                >
                  <div className="p-1 max-w-[260px] text-xs space-y-1.5 text-slate-900">
                    {selectedEntity.kind === 'journey' && (
                      <>
                        <div className="font-mono-data font-bold text-[#0B192C]">
                          {selectedEntity.journey.vehiclePlateNumber} · {selectedEntity.journey.journeyCode}
                        </div>
                        <div className="text-slate-700 font-medium">
                          {selectedEntity.journey.originRegionName} → {selectedEntity.journey.destinationRegionName}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Status: <strong>{selectedEntity.journey.status.replace(/_/g, ' ')}</strong> ·{' '}
                          {selectedEntity.journey.shipmentCount} shipments (
                          {selectedEntity.journey.totalLoadedWeightKg.toLocaleString()} kg)
                        </div>
                        <div className="text-[11px] text-amber-800">
                          Source: {selectedEntity.journey.latestLocationSource.replace(/_/g, ' ')}
                        </div>
                      </>
                    )}
                    {selectedEntity.kind === 'station' && (
                      <>
                        <div className="font-semibold text-[#0B192C]">{selectedEntity.station.name}</div>
                        <div className="font-mono-data text-[11px] text-slate-600">{selectedEntity.station.code}</div>
                        <div className="text-[11px] text-slate-600">{selectedEntity.station.address}</div>
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&destination=${selectedEntity.station.latitude},${selectedEntity.station.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block text-[11px] font-semibold text-blue-700 hover:underline"
                        >
                          Get Directions →
                        </a>
                      </>
                    )}
                    {selectedEntity.kind === 'checkpoint' && (
                      <>
                        <div className="font-semibold text-[#0B192C]">{selectedEntity.checkpoint.name}</div>
                        <div className="text-[11px] text-slate-600">{selectedEntity.checkpoint.corridorName}</div>
                        <div className="font-mono-data text-[11px] text-slate-500">
                          {selectedEntity.checkpoint.latitude.toFixed(4)}, {selectedEntity.checkpoint.longitude.toFixed(4)}
                        </div>
                      </>
                    )}
                    {selectedEntity.kind === 'microPoint' && (
                      <>
                        <div className="font-semibold text-[#0B192C]">{selectedEntity.point.name}</div>
                        <div className="text-[11px] font-mono-data text-slate-600">
                          {selectedEntity.point.code} · {selectedEntity.point.pointCategory.replace(/_/g, ' ')}
                        </div>
                        {selectedEntity.point.verificationStatus !== 'VERIFIED' || !selectedEntity.point.isPubliclyVisible ? (
                          <div className="text-[11px] font-semibold text-red-700">
                            UNVERIFIED — NOT PUBLIC
                          </div>
                        ) : null}
                        <div className="text-[11px] text-slate-600">{selectedEntity.point.address}</div>
                      </>
                    )}
                    {selectedEntity.kind === 'place' && (
                      <>
                        <div className="font-semibold text-[#0B192C]">{selectedEntity.name}</div>
                        <div className="text-[11px] text-slate-600">{selectedEntity.address}</div>
                      </>
                    )}
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>

            {/* Bottom-left Compact Legend & Honest Telemetry Notice */}
            <div className="absolute bottom-3 left-3 bg-white/95 backdrop-blur border border-slate-200 rounded-md px-3 py-2 text-[11px] shadow-sm max-w-md space-y-1 pointer-events-auto">
              <div className="flex flex-wrap items-center gap-3 font-medium text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#1D4ED8] inline-block" /> Vehicles ({vehicleMarkers.length})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#0F766E] inline-block" /> Loading Stations
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#B45309] inline-block" /> Checkpoints
                </span>
              </div>
              <div className="text-[10px] text-slate-500 flex items-center gap-1">
                <Radio className="w-3 h-3 text-amber-700 shrink-0" />
                <span>
                  Satellite/Street imagery live via Google Maps · Truck positions show manual checkpoint logs, simulated demo telemetry, or registered station origin (external live GPS hardware disconnected).
                </span>
              </div>
            </div>

            {/* Selected Operational Detail Card Overlay (on desktop bottom-right when an entity is inspected) */}
            {mode !== 'embedded' && selectedEntity && selectedEntity.kind !== 'place' && (
              <div className="absolute top-3 left-3 w-80 max-w-[calc(100%-1.5rem)] bg-white border border-slate-200 rounded-lg shadow-xl p-4 text-xs z-20 max-h-[calc(100%-5rem)] overflow-y-auto">
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      {selectedEntity.kind === 'journey'
                        ? 'Journey & Vehicle Inspector'
                        : selectedEntity.kind === 'station'
                          ? 'Loading Station Inspector'
                          : 'Corridor Checkpoint Inspector'}
                    </div>
                    <div className="font-display text-sm font-bold text-[#0B192C] mt-0.5">
                      {selectedEntity.kind === 'journey'
                        ? `${selectedEntity.journey.journeyCode} · ${selectedEntity.journey.vehiclePlateNumber}`
                        : selectedEntity.kind === 'station'
                          ? selectedEntity.station.name
                          : selectedEntity.kind === 'checkpoint'
                            ? selectedEntity.checkpoint.name
                            : selectedEntity.kind === 'microPoint'
                              ? selectedEntity.point.name
                              : 'Location Details'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedEntity(null);
                      setComputeRouteJourneyId(null);
                      setComputedRouteSummary(null);
                      setComputedRouteError(null);
                    }}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {selectedEntity.kind === 'journey' && (
                  <div className="pt-3 space-y-3">
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-400 block">Status</span>
                        <span className="font-semibold text-blue-800">
                          {selectedEntity.journey.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Driver</span>
                        <span className="font-medium text-slate-900">{selectedEntity.journey.driverName}</span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-400 block">Corridor</span>
                        <span className="font-medium text-slate-900">
                          {selectedEntity.journey.originRegionName}
                          {selectedEntity.journey.originStationName ? ` (${selectedEntity.journey.originStationName})` : ''} →{' '}
                          {selectedEntity.journey.destinationRegionName}
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-400 block">Latest Reported Location</span>
                        <span className="text-slate-800">{selectedEntity.journey.latestLocationText || 'Not reported'}</span>
                        <div className="text-[10px] font-mono-data text-amber-800 mt-0.5">
                          {selectedEntity.journey.latestLocationSource.replace(/_/g, ' ')} ·{' '}
                          {formatEthiopianDateHint(selectedEntity.journey.latestLocationAt).split('(')[0]}
                        </div>
                      </div>
                    </div>

                    {selectedEntity.journey.originLatitude != null &&
                      selectedEntity.journey.destinationLatitude != null && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setComputedRouteSummary(null);
                              setComputedRouteError(null);
                              setComputeRouteJourneyId((prev) =>
                                prev === selectedEntity.journey.id ? null : selectedEntity.journey.id
                              );
                            }}
                            className="w-full px-3 py-1.5 text-[11px] font-semibold border border-blue-700 text-blue-800 rounded hover:bg-blue-50 inline-flex items-center justify-center gap-1.5"
                          >
                            <Route className="w-3.5 h-3.5" />
                            {computeRouteJourneyId === selectedEntity.journey.id
                              ? 'Hide Google Driving Route'
                              : 'Plot Official Road Route'}
                          </button>
                          {computeRouteJourneyId === selectedEntity.journey.id && computedRouteSummary && (
                            <div className="mt-1.5 text-[11px] font-mono-data text-blue-900 bg-blue-50 px-2.5 py-1.5 rounded">
                              Road distance: {computedRouteSummary.distanceKm} km · Est. {computedRouteSummary.durationMin} min
                            </div>
                          )}
                          {computeRouteJourneyId === selectedEntity.journey.id && computedRouteError && (
                            <div className="mt-1.5 text-[11px] text-amber-800">{computedRouteError}</div>
                          )}
                        </div>
                      )}

                    <div>
                      <div className="text-[11px] font-semibold text-slate-600 mb-1">
                        Consolidated Shipments ({selectedEntity.journey.shipments.length})
                      </div>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {selectedEntity.journey.shipments.map((s) => (
                          <div key={s.id} className="p-2 bg-slate-50 border border-slate-200 rounded text-[11px]">
                            <div className="flex justify-between font-mono-data font-semibold text-[#0B192C]">
                              <span>{s.cargoMovementId}</span>
                              <span>{s.weightKg.toLocaleString()} kg</span>
                            </div>
                            <div className="text-slate-600 truncate">{s.ownerName}</div>
                            <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                              <span>{s.registrationStatus}</span>
                              <span>
                                {s.paymentStatus} · {formatEtb(s.applicableFeeEtb)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {onNavigateRoute && (
                      <button
                        type="button"
                        onClick={() => onNavigateRoute('journeys')}
                        className="w-full py-1.5 text-[11px] font-semibold bg-[#0B192C] text-white rounded hover:bg-slate-800"
                      >
                        Open in Journey Monitoring
                      </button>
                    )}
                  </div>
                )}

                {selectedEntity.kind === 'station' && (
                  <div className="pt-3 space-y-2 text-[11px]">
                    <div className="font-mono-data text-slate-600">Code: {selectedEntity.station.code}</div>
                    <div className="text-slate-700">{selectedEntity.station.address}</div>
                    <div className="font-mono-data text-slate-500">
                      Coordinates: {selectedEntity.station.latitude.toFixed(4)}, {selectedEntity.station.longitude.toFixed(4)}
                    </div>
                    <div className="text-emerald-700 font-semibold">
                      {cargos.filter((c) => c.loadingStationId === selectedEntity.station.id).length} registered cargo movements
                    </div>
                    {onNavigateRoute && (
                      <button
                        type="button"
                        onClick={() => onNavigateRoute('loading-stations')}
                        className="w-full py-1.5 text-[11px] font-semibold bg-[#0B192C] text-white rounded hover:bg-slate-800"
                      >
                        View Loading Stations
                      </button>
                    )}
                  </div>
                )}

                {selectedEntity.kind === 'checkpoint' && (
                  <div className="pt-3 space-y-2 text-[11px]">
                    <div className="font-mono-data text-slate-600">Code: {selectedEntity.checkpoint.code}</div>
                    <div className="text-slate-700">Corridor: {selectedEntity.checkpoint.corridorName}</div>
                    <div className="font-mono-data text-slate-500">
                      Coordinates: {selectedEntity.checkpoint.latitude.toFixed(4)},{' '}
                      {selectedEntity.checkpoint.longitude.toFixed(4)}
                    </div>
                    {onNavigateRoute && (
                      <button
                        type="button"
                        onClick={() => onNavigateRoute('checkpoints')}
                        className="w-full py-1.5 text-[11px] font-semibold bg-[#0B192C] text-white rounded hover:bg-slate-800"
                      >
                        Record Checkpoint Event
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dedicated Collapsible Mercato Operations Workspace Panel */}
          {mode === 'mercato' && mercatoPanelOpen && (
            <aside className="w-full lg:w-[400px] border-t lg:border-t-0 lg:border-l border-slate-200 bg-white flex flex-col max-h-[560px] lg:max-h-[calc(100vh-12.5rem)]">
              <div className="px-4 py-3 border-b border-slate-200 bg-[#0B192C] text-white flex items-center justify-between">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-amber-400 font-semibold">
                    Priority Commercial Hub · Addis Ketema
                  </div>
                  <h2 className="font-display text-sm font-bold">Mercato Freight Operations</h2>
                </div>
                <button
                  type="button"
                  onClick={() => jumpTo(MERCATO_CENTER.lat, MERCATO_CENTER.lng, 16, true)}
                  className="px-2 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 rounded text-slate-100 whitespace-nowrap"
                >
                  Re-center
                </button>
              </div>

              {/* Real PostgreSQL KPI Strip for Mercato / Addis Ababa */}
              <div className="grid grid-cols-3 gap-px bg-slate-200 border-b border-slate-200 text-center">
                <div className="bg-white p-2.5">
                  <div className="text-[10px] text-slate-500">Active Journeys</div>
                  <div className="font-mono-data text-base font-bold text-blue-800">{activeMercatoJourneys.length}</div>
                </div>
                <div className="bg-white p-2.5">
                  <div className="text-[10px] text-slate-500">Registered Trucks</div>
                  <div className="font-mono-data text-base font-bold text-[#0B192C]">{vehicles.length}</div>
                </div>
                <div className="bg-white p-2.5">
                  <div className="text-[10px] text-slate-500">Cargo Records</div>
                  <div className="font-mono-data text-base font-bold text-slate-900">{mercatoCargos.length}</div>
                </div>
                <div className="bg-white p-2.5">
                  <div className="text-[10px] text-slate-500">Pending Drafts</div>
                  <div className="font-mono-data text-base font-bold text-amber-700">
                    {pendingMercatoRegistrations.length}
                  </div>
                </div>
                <div className="bg-white p-2.5">
                  <div className="text-[10px] text-slate-500">Completed</div>
                  <div className="font-mono-data text-base font-bold text-emerald-700">
                    {completedMercatoDeliveries.length}
                  </div>
                </div>
                <div className="bg-white p-2.5">
                  <div className="text-[10px] text-slate-500">Verified Hubs</div>
                  <div className="font-mono-data text-base font-bold text-teal-700">
                    {mercatoStations.length + mercatoCheckpoints.length}
                  </div>
                </div>
              </div>

              {/* Honest Verification Status Notice */}
              <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900">
                <strong>Mapping &amp; Telemetry Verification:</strong> Streets, Gojjam Ber gate, and Mercato Hub coordinates verified in PostgreSQL · Live truck GPS hardware unconnected (manual checkpoints active).
              </div>

              {/* Mercato Sub-Tabs */}
              <div className="grid grid-cols-4 border-b border-slate-200 text-[11px] font-semibold bg-slate-50">
                {(
                  [
                    { id: 'journeys', label: 'Journeys' },
                    { id: 'trucks', label: 'Trucks' },
                    { id: 'cargo', label: 'Loading' },
                    { id: 'stations', label: 'Hubs' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setMercatoTab(t.id)}
                    className={`py-2 text-center border-b-2 transition-colors ${
                      mercatoTab === t.id
                        ? 'border-[#0B192C] text-[#0B192C] bg-white'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Mercato Operational Lists */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {mercatoTab === 'journeys' &&
                  (mercatoJourneys.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">No Addis Ababa / Mercato journeys recorded yet.</div>
                  ) : (
                    mercatoJourneys.map((j) => (
                      <button
                        key={j.id}
                        type="button"
                        onClick={() => {
                          const lat = j.latestLatitude ?? j.originLatitude;
                          const lng = j.latestLongitude ?? j.originLongitude;
                          if (lat != null && lng != null) jumpTo(lat, lng, 14);
                          setSelectedEntity({ kind: 'journey', journey: j });
                        }}
                        className="w-full text-left p-3.5 hover:bg-slate-50 transition-colors space-y-1"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono-data font-bold text-[#0B192C]">{j.journeyCode}</span>
                          <span className="text-[11px] font-semibold text-blue-800">{j.status.replace(/_/g, ' ')}</span>
                        </div>
                        <div className="text-xs text-slate-800 font-medium">
                          {j.originRegionName} → {j.destinationRegionName}
                        </div>
                        <div className="text-[11px] text-slate-500 flex justify-between">
                          <span className="font-mono-data">{j.vehiclePlateNumber}</span>
                          <span>{j.shipmentCount} shipments · {j.totalLoadedWeightKg.toLocaleString()} kg</span>
                        </div>
                      </button>
                    ))
                  ))}

                {mercatoTab === 'trucks' &&
                  (actor.roleCode === 'CARGO_OWNER' ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Fleet registry access is restricted to transport officers, operators, and administrators.
                    </div>
                  ) : vehicles.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">No registered freight trucks found.</div>
                  ) : (
                    vehicles.map((v) => (
                      <div key={v.id} className="p-3.5 space-y-1 text-xs hover:bg-slate-50">
                        <div className="flex items-center justify-between">
                          <span className="font-mono-data font-bold text-[#0B192C] inline-flex items-center gap-1.5">
                            <Truck className="w-3.5 h-3.5 text-slate-500" />
                            {v.plateNumber}
                          </span>
                          <span className="text-[11px] font-mono-data text-slate-600">
                            {Number(v.capacityKg).toLocaleString()} kg
                          </span>
                        </div>
                        <div className="text-slate-700">
                          {v.manufacturer} {v.vehicleType} · {v.registeredOwnerName}
                        </div>
                        <div className="text-[11px] text-amber-800">
                          {v.monitoringStatus.replace(/_/g, ' ')}
                          {v.latestJourney ? ` · ${v.latestJourney.journeyCode} (${v.latestJourney.status.replace(/_/g, ' ')})` : ''}
                        </div>
                      </div>
                    ))
                  ))}

                {mercatoTab === 'cargo' &&
                  (mercatoCargos.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">No Mercato / Addis Ababa cargo activity recorded.</div>
                  ) : (
                    mercatoCargos.map((c) => (
                      <div key={c.id} className="p-3.5 space-y-1 text-xs hover:bg-slate-50">
                        <div className="flex items-center justify-between">
                          <span className="font-mono-data font-bold text-[#0B192C] inline-flex items-center gap-1.5">
                            <Package className="w-3.5 h-3.5 text-slate-500" />
                            {c.cargoMovementId}
                          </span>
                          <span className="text-[11px] font-semibold text-emerald-700">{c.registrationStatus}</span>
                        </div>
                        <div className="text-slate-800 font-medium truncate">{c.ownerName}</div>
                        <div className="text-[11px] text-slate-500 flex justify-between">
                          <span>{c.loadingStationName}</span>
                          <span className="font-mono-data">{Number(c.weightKg).toLocaleString()} kg</span>
                        </div>
                      </div>
                    ))
                  ))}

                {mercatoTab === 'stations' && (
                  <div className="divide-y divide-slate-100">
                    {mercatoStations.map((s) => (
                      <button
                        key={`ms-${s.id}`}
                        type="button"
                        onClick={() => {
                          jumpTo(s.latitude, s.longitude, 16, true);
                          setSelectedEntity({ kind: 'station', station: s });
                        }}
                        className="w-full text-left p-3.5 hover:bg-slate-50 space-y-1"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#0B192C] inline-flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-teal-700" />
                            {s.name}
                          </span>
                          <span className="font-mono-data text-[10px] text-slate-500">{s.code}</span>
                        </div>
                        <div className="text-[11px] text-slate-600">{s.address}</div>
                      </button>
                    ))}
                    {mercatoCheckpoints.map((c) => (
                      <button
                        key={`mc-${c.id}`}
                        type="button"
                        onClick={() => {
                          jumpTo(c.latitude, c.longitude, 16, true);
                          setSelectedEntity({ kind: 'checkpoint', checkpoint: c });
                        }}
                        className="w-full text-left p-3.5 hover:bg-slate-50 space-y-1"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-amber-900 inline-flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-amber-700" />
                            {c.name}
                          </span>
                          <span className="font-mono-data text-[10px] text-slate-500">{c.code}</span>
                        </div>
                        <div className="text-[11px] text-slate-600">{c.corridorName}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
    </APIProvider>
  );
};
