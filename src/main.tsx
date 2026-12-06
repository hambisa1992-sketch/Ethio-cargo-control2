import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Tier 1 Google Maps Platform Quota & Auth Failure Guardrail (dispatch before React mounts)
let gmpQuotaDispatched = false;
function dispatchQuotaExceeded(detailMessage: string) {
  if (gmpQuotaDispatched) return;
  gmpQuotaDispatched = true;
  window.dispatchEvent(
    new CustomEvent('gmp-quota-exceeded', {
      detail: { message: detailMessage },
    })
  );
}

function dispatchMapError(code: string, message: string) {
  window.dispatchEvent(
    new CustomEvent('gmp-map-error', {
      detail: { code, message },
    })
  );
}

(window as Window & { gm_authFailure?: () => void }).gm_authFailure = () => {
  const msg =
    'Google Maps authentication failed. Verify VITE_GOOGLE_MAPS_API_KEY, HTTP referrer allowlist, Cloud billing, and enabled APIs (Maps JavaScript API, Places API New, Routes API).';
  dispatchMapError('auth_failure', msg);
  dispatchQuotaExceeded(msg);
};

const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  origConsoleError(...args);
  try {
    const joined = args.map((a) => (typeof a === 'string' ? a : String(a ?? ''))).join(' ');
    if (joined.includes('RefererNotAllowedMapError')) {
      dispatchMapError(
        'referrer_restricted',
        `HTTP referrer restriction blocked this origin (${window.location.origin}). Add this URL pattern to your Google Cloud API key HTTP referrers.`
      );
    } else if (joined.includes('BillingNotEnabledMapError')) {
      dispatchMapError(
        'billing_unavailable',
        'Google Cloud billing is not enabled for the Maps project associated with VITE_GOOGLE_MAPS_API_KEY.'
      );
    } else if (joined.includes('ApiNotActivatedMapError')) {
      dispatchMapError(
        'api_not_activated',
        'Required Google Maps API is not activated. Enable Maps JavaScript API, Places API (New), and Routes API in Google Cloud.'
      );
    } else if (joined.includes('InvalidKeyMapError') || joined.includes('ExpiredKeyMapError')) {
      dispatchMapError(
        'invalid_api_key',
        'The configured VITE_GOOGLE_MAPS_API_KEY is invalid or expired.'
      );
    } else if (joined.includes('MissingKeyMapError')) {
      dispatchMapError(
        'missing_api_key',
        'VITE_GOOGLE_MAPS_API_KEY is missing from the application environment.'
      );
    } else if (joined.includes('ApiProjectMapError')) {
      dispatchMapError(
        'invalid_map_id',
        'Google Maps Map ID mismatch or invalid project configuration for VITE_GOOGLE_MAPS_MAP_ID.'
      );
    } else if (
      joined.includes('OverQuotaMapError') ||
      joined.includes('QuotaExceededError') ||
      joined.includes('OVER_QUERY_LIMIT')
    ) {
      dispatchMapError('quota_exceeded', 'Google Maps Platform quota limit reached.');
      dispatchQuotaExceeded('Google Maps Platform quota limit reached.');
    }
  } catch {
    // Ignore console parsing errors
  }
};

createRoot(document.getElementById('root')!).render(<App />);
