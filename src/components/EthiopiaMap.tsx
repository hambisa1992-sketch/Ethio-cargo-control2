import React from 'react';
import { ActorProfile, JourneyRow, ReferenceCatalog } from '../types/ecc';
import { LangCode } from '../i18n/translations';
import { NationalLiveMap } from './NationalLiveMap';

export const EthiopiaMap: React.FC<{
  lang?: LangCode;
  actor: ActorProfile;
  catalog: ReferenceCatalog;
  journeys?: JourneyRow[];
  selectedRegionId?: number | null;
  onSelectRegion?: (regionId: number | null) => void;
  onNavigateRoute?: (route: string) => void;
}> = ({
  lang = 'en',
  actor,
  catalog,
  journeys = [],
  selectedRegionId = null,
  onSelectRegion,
  onNavigateRoute,
}) => {
  return (
    <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Ethiopia National Freight Satellite &amp; Corridor Map
          </h3>
          <p className="text-xs text-slate-500">
            Live Google Maps satellite &amp; street corridors · Click any station, checkpoint, or vehicle
          </p>
        </div>
        {onNavigateRoute && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateRoute('mercato-operations')}
              className="px-2.5 py-1 text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-900 rounded hover:bg-amber-100 whitespace-nowrap"
            >
              Mercato Workspace
            </button>
            <button
              type="button"
              onClick={() => onNavigateRoute('national-live-map')}
              className="px-2.5 py-1 text-xs font-semibold bg-[#0B192C] text-white rounded hover:bg-slate-800 whitespace-nowrap"
            >
              Full Live Map
            </button>
          </div>
        )}
      </div>

      <NationalLiveMap
        mode="embedded"
        lang={lang}
        actor={actor}
        catalog={catalog}
        journeys={journeys}
        vehicles={[]}
        cargos={[]}
        selectedRegionId={selectedRegionId}
        onSelectRegion={onSelectRegion}
        onNavigateRoute={onNavigateRoute}
      />
    </div>
  );
};
