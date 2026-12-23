import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  Globe,
  Lock,
  MapPin,
  Package,
  QrCode,
  Search,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatEtb, formatEthiopianDateHint, LangCode, TRANSLATIONS } from '../i18n/translations';
import { PublicDiscoveryView } from './PublicDiscoveryView';

type PublicTab = 'home' | 'about' | 'how-it-works' | 'tracking' | 'contact' | 'login';

interface PublicTrackingResult {
  tracking: {
    cargoMovementId: string;
    registrationStatus: string;
    cargoCategory: string;
    cargoDescription: string;
    registeredWeightKg: number;
    measurementUnit: string;
    packageCount: number;
    origin: string;
    destination: string;
    vehiclePlateNumber: string;
    journeyCode: string | null;
    journeyStatus: string;
    latestLocation: string;
    latestLocationSource: string;
    latestLocationSourceLabel: string;
    lastUpdateAt: string | null;
    officialFeeEtb: number;
    paymentStatus: string;
    deliveryConfirmed: boolean;
    deliveryConfirmedAt: string | null;
    registeredAt: string;
    isDemo: boolean;
    detailsHidden: boolean;
  };
  qrDataUrl: string;
}

interface PublicStats {
  totalShipments: number;
  demoShipments: number;
  productionShipments: number;
  totalWeightKg: number;
  activeJourneys: number;
  completedDeliveries: number;
  activeStations: number;
  disclaimer: string;
}

export const PublicPortal: React.FC<{
  lang: LangCode;
  onChangeLang: (l: LangCode) => void;
  onSignIn: () => Promise<void>;
  authLoading: boolean;
  authError: string | null;
  initialTrackingCode?: string;
}> = ({ lang, onChangeLang, onSignIn, authLoading, authError, initialTrackingCode }) => {
  const t = TRANSLATIONS[lang];
  const [activeTab, setActiveTab] = useState<PublicTab>(initialTrackingCode ? 'tracking' : 'home');
  const [trackingQuery, setTrackingQuery] = useState(initialTrackingCode || '');
  const [trackingResult, setTrackingResult] = useState<PublicTrackingResult | null>(null);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [stats, setStats] = useState<PublicStats | null>(null);

  useEffect(() => {
    apiFetch<PublicStats>('/api/public/stats')
      .then(setStats)
      .catch(() => setStats(null));
  }, []);

  useEffect(() => {
    if (initialTrackingCode) {
      void runTrackingLookup(initialTrackingCode);
    }
  }, [initialTrackingCode]);

  const runTrackingLookup = async (codeOverride?: string) => {
    const query = (codeOverride ?? trackingQuery).trim();
    if (!query) {
      setTrackingError('Please enter a Cargo Movement ID (for example ECC-2026-000001).');
      return;
    }
    setTrackingLoading(true);
    setTrackingError(null);
    try {
      const data = await apiFetch<PublicTrackingResult>(`/api/public/track/${encodeURIComponent(query)}`);
      setTrackingResult(data);
      setActiveTab('tracking');
    } catch (err) {
      setTrackingResult(null);
      setTrackingError(err instanceof Error ? err.message : 'Unable to locate cargo movement.');
    } finally {
      setTrackingLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Legal & Demonstration Mode Disclosure Strip */}
      <div className="bg-[#0B192C] text-slate-200 border-b border-slate-800 px-6 py-2 text-xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <span>{t.demoNotice}</span>
          <div className="flex items-center gap-2 shrink-0">
            <Globe className="w-3.5 h-3.5 text-amber-400" />
            {(['en', 'am', 'om'] as LangCode[]).map((code) => (
              <button
                key={code}
                onClick={() => onChangeLang(code)}
                className={`px-2 py-0.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  lang === code ? 'bg-amber-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {code === 'en' ? 'EN' : code === 'am' ? 'አማርኛ' : 'Afaan Oromoo'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top Bar Contract: 3 zones (Wordmark — 4-5 single-line nav links — 1 primary CTA) */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            onClick={() => setActiveTab('home')}
            className="font-display text-lg font-bold tracking-tight text-[#0B192C] whitespace-nowrap shrink-0 text-left"
          >
            {t.brand}
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              onClick={() => setActiveTab('home')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'home' ? 'text-[#0B192C] font-semibold underline underline-offset-8 decoration-2 decoration-amber-600' : ''
              }`}
            >
              {t.navHome}
            </button>
            <button
              onClick={() => setActiveTab('about')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'about' ? 'text-[#0B192C] font-semibold underline underline-offset-8 decoration-2 decoration-amber-600' : ''
              }`}
            >
              {t.navAbout}
            </button>
            <button
              onClick={() => setActiveTab('how-it-works')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'how-it-works' ? 'text-[#0B192C] font-semibold underline underline-offset-8 decoration-2 decoration-amber-600' : ''
              }`}
            >
              {t.navHowItWorks}
            </button>
            <button
              onClick={() => setActiveTab('tracking')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'tracking' ? 'text-[#0B192C] font-semibold underline underline-offset-8 decoration-2 decoration-amber-600' : ''
              }`}
            >
              {t.navTrack}
            </button>
            <button
              onClick={() => setActiveTab('contact')}
              className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'contact' ? 'text-[#0B192C] font-semibold underline underline-offset-8 decoration-2 decoration-amber-600' : ''
              }`}
            >
              {t.navContact}
            </button>
          </nav>

          <div className="shrink-0">
            <button
              onClick={() => setActiveTab('login')}
              className="px-4 py-2 text-xs font-semibold bg-[#0B192C] text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {t.navLogin}
            </button>
          </div>
        </div>
        <div className="md:hidden border-t border-slate-100 px-4 py-1.5 flex items-center gap-2 overflow-x-auto bg-slate-50">
          {(
            [
              { id: 'home', label: t.navHome },
              { id: 'tracking', label: t.navTrack },
              { id: 'how-it-works', label: t.navHowItWorks },
              { id: 'about', label: t.navAbout },
              { id: 'contact', label: t.navContact },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[36px] px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                activeTab === item.id ? 'bg-[#0B192C] text-white' : 'text-slate-700 hover:bg-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="flex-1">
        {activeTab === 'home' && (
          <>
            <PublicDiscoveryView
              lang={lang}
              onJumpToTracking={(code) => {
                setTrackingQuery(code);
                void runTrackingLookup(code);
              }}
            />

            {/* Hero / Quick Cargo Tracking + Institutional Overview */}
            <section className="bg-white border-b border-slate-200">
              <div className="max-w-7xl mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
                <div className="lg:col-span-7 flex flex-col justify-center">
                  <div className="text-xs font-semibold text-amber-700 tracking-wide mb-3">
                    {t.tagline} · National Domestic Freight Infrastructure
                  </div>
                  <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#0B192C] leading-[1.15] max-w-2xl">
                    Accountable Domestic Road Freight Registration &amp; Monitoring
                  </h2>
                  <p className="text-sm sm:text-base text-slate-600 mt-4 max-w-xl leading-relaxed">
                    {t.subtitle}. Register cargo movements at loading stations, support multiple merchant shipments per truck journey, record authorized fees with verifiable QR receipts, and give cargo owners instant public tracking.
                  </p>

                  {/* Inline Quick Cargo Tracking Bar */}
                  <div className="mt-8 bg-slate-50 border border-slate-200 rounded-lg p-4 max-w-xl">
                    <label htmlFor="hero-track-input" className="block text-xs font-semibold text-slate-700 mb-2">
                      {t.trackHeadline}
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="hero-track-input"
                        type="text"
                        value={trackingQuery}
                        onChange={(e) => setTrackingQuery(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && runTrackingLookup()}
                        placeholder={t.trackPlaceholder}
                        className="flex-1 px-3.5 py-2.5 text-sm font-mono-data bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
                      />
                      <button
                        onClick={() => runTrackingLookup()}
                        disabled={trackingLoading}
                        className="px-5 py-2.5 text-sm font-semibold bg-[#1D4ED8] text-white rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-2"
                      >
                        <Search className="w-4 h-4" />
                        {t.trackButton}
                      </button>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>Sample Demo IDs:</span>
                      {['ECC-2026-000001', 'ECC-2026-000002', 'ECC-2026-000003'].map((sample) => (
                        <button
                          key={sample}
                          onClick={() => {
                            setTrackingQuery(sample);
                            void runTrackingLookup(sample);
                          }}
                          className="font-mono-data text-blue-700 hover:underline whitespace-nowrap shrink-0"
                        >
                          {sample}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="h-full min-h-[280px] rounded-lg overflow-hidden border border-slate-200 bg-slate-900 relative">
                    <img
                      src="/src/assets/images/ethio_freight_corridor_1796503642450.jpg"
                      alt="Commercial heavy freight trucks operating on Ethiopian highland road corridor"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-transparent p-5 text-white">
                      <div className="text-xs text-amber-300 font-medium">Domestic Road Freight Corridors</div>
                      <div className="text-sm font-semibold mt-0.5">
                        One Vehicle Journey · Multiple Independent Merchant Shipments
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Full-width 4-column Live Database Metrics Strip */}
              <div className="border-t border-slate-200 bg-slate-50/70">
                <div className="max-w-7xl mx-auto px-6 py-6 grid grid-cols-2 lg:grid-cols-4 gap-6">
                  <div>
                    <div className="text-xs text-slate-500">Registered Cargo Movements</div>
                    <div className="text-2xl font-bold font-mono-data text-[#0B192C] mt-1">
                      {stats ? stats.totalShipments.toLocaleString() : '—'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {stats ? `${stats.demoShipments} DEMO · ${stats.productionShipments} Operational` : 'From PostgreSQL'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Total Registered Weight</div>
                    <div className="text-2xl font-bold font-mono-data text-[#0B192C] mt-1">
                      {stats ? `${(stats.totalWeightKg / 1000).toFixed(2)} t` : '—'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {stats ? `${stats.totalWeightKg.toLocaleString()} kg verified` : 'Metric tonnes'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Active Truck Journeys</div>
                    <div className="text-2xl font-bold font-mono-data text-[#0B192C] mt-1">
                      {stats ? stats.activeJourneys.toLocaleString() : '—'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {stats ? `${stats.completedDeliveries} completed deliveries` : 'Live database state'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Active Loading Stations</div>
                    <div className="text-2xl font-bold font-mono-data text-[#0B192C] mt-1">
                      {stats ? stats.activeStations.toLocaleString() : '—'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">Regional freight hubs</div>
                  </div>
                </div>
              </div>
            </section>

            {/* Core Capabilities */}
            <section className="max-w-7xl mx-auto px-6 py-14">
              <div className="max-w-2xl mb-10">
                <h2 className="font-display text-2xl font-bold text-[#0B192C]">
                  Built for Government Accountability, Not Freight Brokering
                </h2>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  ETHIO CARGO CONTROL focuses strictly on public-interest freight registration, transparent authorized fee administration, verifiable digital receipts, and corridor visibility.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white border border-slate-200 rounded-lg p-6">
                  <div className="text-xs font-mono-data text-blue-700 font-semibold mb-2">01 · Multi-Merchant Journeys</div>
                  <h3 className="text-base font-semibold text-slate-900">Separate Cargo IDs Per Merchant</h3>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    One commercial truck can consolidate cargo for multiple merchants. Each merchant receives an independent Cargo Movement ID and QR receipt linked to a single vehicle journey.
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-6">
                  <div className="text-xs font-mono-data text-blue-700 font-semibold mb-2">02 · Legal Fee Safeguards</div>
                  <h3 className="text-base font-semibold text-slate-900">Authorized Tariff & Zero-Fee Support</h3>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    Every active fee requires an authorized institutional approval reference and maker-checker sign-off. Where no fee is legally enacted, zero-fee registration is enforced.
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-6">
                  <div className="text-xs font-mono-data text-blue-700 font-semibold mb-2">03 · Honest Location Telemetry</div>
                  <h3 className="text-base font-semibold text-slate-900">Clear GPS vs Checkpoint Distinction</h3>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                    Manual checkpoint updates are never misrepresented as live GPS. Tracking preserves exact source labels, timestamps, and works smoothly in low-bandwidth stations.
                  </p>
                </div>
              </div>
            </section>
          </>
        )}

        {activeTab === 'tracking' && (
          <section className="max-w-5xl mx-auto px-6 py-12">
            <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B192C]">{t.trackHeadline}</h1>
                  <p className="text-sm text-slate-600 mt-1">{t.trackSubtitle}</p>
                </div>
                <QrCode className="w-8 h-8 text-slate-400 shrink-0" />
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={trackingQuery}
                  onChange={(e) => setTrackingQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && runTrackingLookup()}
                  placeholder={t.trackPlaceholder}
                  className="flex-1 px-4 py-3 text-sm font-mono-data bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
                <button
                  onClick={() => runTrackingLookup()}
                  disabled={trackingLoading}
                  className="px-6 py-3 text-sm font-semibold bg-[#0B192C] text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  {trackingLoading ? 'Searching...' : t.trackButton}
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>Try demonstration shipments:</span>
                {['ECC-2026-000001', 'ECC-2026-000002', 'ECC-2026-000003'].map((id) => (
                  <button
                    key={id}
                    onClick={() => {
                      setTrackingQuery(id);
                      void runTrackingLookup(id);
                    }}
                    className="font-mono-data text-blue-700 hover:underline"
                  >
                    {id}
                  </button>
                ))}
              </div>

              {trackingError && (
                <div className="mt-6 p-4 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
                  {trackingError}
                </div>
              )}

              {trackingResult?.tracking.detailsHidden && (
                <div className="mt-8 border-t border-slate-200 pt-8 text-sm text-slate-900">
                  <div className="font-mono-data font-semibold">{trackingResult.tracking.cargoMovementId}</div>
                  <div className="mt-2">Status: {trackingResult.tracking.registrationStatus}</div>
                  <div>From: {trackingResult.tracking.origin}</div>
                  <div>To: {trackingResult.tracking.destination}</div>
                  <p className="mt-3 text-xs text-slate-500">
                    For full details, scan the shipment QR code and enter the code it contains (it starts with QR-).
                  </p>
                </div>
              )}

              {trackingResult && !trackingResult.tracking.detailsHidden && (
                <div className="mt-8 border-t border-slate-200 pt-8">
                  <div className="flex flex-wrap items-start justify-between gap-6">
                    <div>
                      <div className="flex items-center gap-3 text-xs text-slate-500">
                        <span className="font-mono-data font-semibold text-[#0B192C]">
                          {trackingResult.tracking.cargoMovementId}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{trackingResult.tracking.cargoCategory}</span>
                        {trackingResult.tracking.isDemo && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-amber-700">DEMO RECORD</span>
                          </>
                        )}
                      </div>
                      <h2 className="text-xl font-bold text-slate-900 mt-1">
                        {trackingResult.tracking.cargoDescription}
                      </h2>
                      <div className="text-xs text-slate-500 mt-1">
                        Registered: {formatEthiopianDateHint(trackingResult.tracking.registeredAt)}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 bg-slate-50 border border-slate-200 rounded-md p-3">
                      <img
                        src={trackingResult.qrDataUrl}
                        alt={`QR verification code for ${trackingResult.tracking.cargoMovementId}`}
                        className="w-20 h-20"
                      />
                      <div className="text-xs">
                        <div className="font-semibold text-slate-900">Verifiable QR Tag</div>
                        <div className="font-mono-data text-slate-600 mt-0.5">
                          {trackingResult.tracking.cargoMovementId}
                        </div>
                        <div className="text-slate-500 mt-1">
                          Status: {trackingResult.tracking.registrationStatus}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-6">
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                      <div className="text-xs text-slate-500">Origin & Destination</div>
                      <div className="text-sm font-semibold text-slate-900 mt-1">
                        {trackingResult.tracking.origin}
                      </div>
                      <div className="text-xs text-slate-500 my-1 flex items-center gap-1">
                        <ArrowRight className="w-3.5 h-3.5" /> Destination
                      </div>
                      <div className="text-sm font-semibold text-slate-900">
                        {trackingResult.tracking.destination}
                      </div>
                    </div>

                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                      <div className="text-xs text-slate-500">Registered Cargo & Vehicle</div>
                      <div className="text-sm font-semibold font-mono-data text-slate-900 mt-1">
                        {trackingResult.tracking.registeredWeightKg.toLocaleString()} kg ({trackingResult.tracking.packageCount} pkgs)
                      </div>
                      <div className="text-xs text-slate-600 mt-2">
                        Vehicle Plate: <span className="font-mono-data font-semibold">{trackingResult.tracking.vehiclePlateNumber}</span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1">
                        Journey Status: <span className="font-semibold text-blue-800">{trackingResult.tracking.journeyStatus.replace(/_/g, ' ')}</span>
                      </div>
                    </div>

                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                      <div className="text-xs text-slate-500">Latest Reported Location</div>
                      <div className="text-sm font-semibold text-slate-900 mt-1">
                        {trackingResult.tracking.latestLocation}
                      </div>
                      <div className="text-xs text-amber-800 font-medium mt-1.5">
                        Source: {trackingResult.tracking.latestLocationSourceLabel}
                      </div>
                      <div className="text-xs text-slate-500 mt-1">
                        Updated: {formatEthiopianDateHint(trackingResult.tracking.lastUpdateAt)}
                      </div>
                    </div>

                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                      <div className="text-xs text-slate-500">Fee & Payment Status</div>
                      <div className="text-sm font-semibold font-mono-data text-slate-900 mt-1">
                        {trackingResult.tracking.officialFeeEtb > 0
                          ? formatEtb(trackingResult.tracking.officialFeeEtb)
                          : 'ETB 0.00 (No Fee Applicable)'}
                      </div>
                      <div className="text-xs text-slate-600 mt-1">
                        Payment Status: <span className="font-semibold">{trackingResult.tracking.paymentStatus}</span>
                      </div>
                    </div>

                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-md sm:col-span-2">
                      <div className="text-xs text-slate-500">Delivery Confirmation & Privacy Safeguard</div>
                      <div className="text-sm font-semibold text-slate-900 mt-1 flex items-center gap-2">
                        <CheckCircle2 className={`w-4 h-4 ${trackingResult.tracking.deliveryConfirmed ? 'text-emerald-600' : 'text-slate-400'}`} />
                        {trackingResult.tracking.deliveryConfirmed
                          ? `Delivered (${formatEthiopianDateHint(trackingResult.tracking.deliveryConfirmedAt)})`
                          : 'Delivery confirmation pending arrival at destination'}
                      </div>
                      <p className="text-xs text-slate-500 mt-2">
                        In compliance with Ethiopian personal data protection principles, driver licence numbers, private phone numbers, business TINs, and other merchants' consignments on the same truck are strictly hidden from public tracking.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === 'about' && (
          <section className="max-w-5xl mx-auto px-6 py-12 space-y-6">
            <div className="bg-white border border-slate-200 rounded-lg p-8 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
              <div className="md:col-span-7">
                <h1 className="font-display text-2xl font-bold text-[#0B192C]">About ETHIO CARGO CONTROL</h1>
                <p className="text-sm text-slate-600 mt-3 leading-relaxed">
                  ETHIO CARGO CONTROL is a purpose-built domestic road freight registration, authorized revenue administration, and shipment monitoring platform engineered for Ethiopian transport corridors.
                </p>
                <p className="text-sm text-slate-600 mt-3 leading-relaxed">
                  <strong>Institutional & Legal Disclaimer:</strong> This platform is currently deployed in an evaluation and demonstration configuration. It does not claim official government endorsement, does not display unauthorized government seals, and does not collect live statutory taxes or compulsory fees without legal enactment and authorized payment gateway integration.
                </p>
              </div>
              <div className="md:col-span-5">
                <img
                  src="/src/assets/images/cargo_loading_terminal_1796503643298.jpg"
                  alt="Inland commercial road freight loading station operations"
                  referrerPolicy="no-referrer"
                  className="w-full h-56 object-cover rounded-md border border-slate-200"
                />
              </div>
            </div>
          </section>
        )}

        {activeTab === 'how-it-works' && (
          <section className="max-w-5xl mx-auto px-6 py-12">
            <div className="bg-white border border-slate-200 rounded-lg p-8">
              <h1 className="font-display text-2xl font-bold text-[#0B192C]">End-to-End Domestic Freight Workflow</h1>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-6">
                {[
                  { icon: Package, step: '01. Cargo Loading', text: 'Station officer records merchant, cargo category, verified weight, and destination.' },
                  { icon: FileCheck2, step: '02. Fee & Payment', text: 'System applies only approved tariffs (or zero-fee regime) and verifies payment reference.' },
                  { icon: Truck, step: '03. Shared Journey', text: 'Multiple merchant shipments attach to one truck journey with independent Cargo IDs.' },
                  { icon: MapPin, step: '04. Tracking & Delivery', text: 'QR tracking shows corridor progress with honest GPS/checkpoint source labels.' },
                ].map((item) => (
                  <div key={item.step} className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                    <item.icon className="w-5 h-5 text-blue-700 mb-3" />
                    <div className="text-sm font-semibold text-slate-900">{item.step}</div>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{item.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {activeTab === 'contact' && (
          <section className="max-w-4xl mx-auto px-6 py-12">
            <div className="bg-white border border-slate-200 rounded-lg p-8">
              <h1 className="font-display text-2xl font-bold text-[#0B192C]">Institutional Integration & Contact</h1>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Designed for phased integration with Federal and Regional Transport Bureaus, authorized loading station administrations, licensed Ethiopian Payment Service Providers (PSPs), and licensed GPS telematics providers.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6 text-sm">
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                  <div className="font-semibold text-slate-900">Technical Integration Standards</div>
                  <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                    <li>• PostgreSQL relational persistence with immutable audit trail</li>
                    <li>• Role-based & region-isolated server authorization</li>
                    <li>• Payment & GPS provider adapter interfaces (disabled until licensed credentials are set)</li>
                  </ul>
                </div>
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-md">
                  <div className="font-semibold text-slate-900">Customs & Regulatory Boundary</div>
                  <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                    <li>• Domestic road freight focus (avoids duplicating international customs declarations)</li>
                    <li>• Compliant with Ethiopian Personal Data Protection principles</li>
                    <li>• Configurable regional/zone/woreda hierarchy</li>
                  </ul>
                </div>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'login' && (
          <section className="max-w-md mx-auto px-6 py-16">
            <div className="bg-white border border-slate-200 rounded-lg p-8">
              <div className="flex items-center gap-2.5 text-[#0B192C] mb-2">
                <ShieldCheck className="w-5 h-5 text-blue-700" />
                <span className="text-xs font-semibold uppercase tracking-wide text-blue-800">Authorized Personnel</span>
              </div>
              <h1 className="font-display text-2xl font-bold text-[#0B192C]">Government & Station Portal Sign In</h1>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                Authenticate using your authorized Google account. Every action is verified server-side against your assigned institutional role and regional jurisdiction.
              </p>

              {authError && (
                <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                  {authError}
                </div>
              )}

              <button
                onClick={onSignIn}
                disabled={authLoading}
                className="mt-6 w-full py-3 px-4 bg-[#0B192C] text-white text-sm font-semibold rounded-md hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Lock className="w-4 h-4" />
                {authLoading ? 'Verifying Credentials...' : 'Sign In with Institutional Google Account'}
              </button>

              <p className="mt-4 text-xs text-slate-500 leading-relaxed">
                Note: New institutional sign-ins default to least-privilege Cargo Owner scope. Fresh deployments require explicit one-time Federal Super Administrator bootstrap authorization before administrative roles can be assigned.
              </p>
            </div>
          </section>
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 py-6 px-6 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>ETHIO CARGO CONTROL · Register. Monitor. Deliver.</span>
          <span>Demonstration & Institutional Evaluation Build · All metrics reflect database records</span>
        </div>
      </footer>
    </div>
  );
};
