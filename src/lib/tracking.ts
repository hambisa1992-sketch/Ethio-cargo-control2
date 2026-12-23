interface TrackingSummary {
  cargoMovementId: string;
  registrationStatus: string;
  origin: string;
  destination: string;
  isDemo: boolean;
}

export function limitPublicTracking<T extends TrackingSummary>(full: T, lookup: string, qrToken: string) {
  if (lookup.toUpperCase() === qrToken.toUpperCase()) return { ...full, detailsHidden: false as const };
  const { cargoMovementId, registrationStatus, origin, destination, isDemo } = full;
  return { cargoMovementId, registrationStatus, origin, destination, isDemo, detailsHidden: true as const };
}
