export interface GeoPoint { latitude: number; longitude: number }

export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function nearestPoint<T extends GeoPoint>(from: GeoPoint, points: T[]): (T & { km: number }) | null {
  let best: (T & { km: number }) | null = null;
  for (const p of points) {
    const km = distanceKm(from, p);
    if (!best || km < best.km) best = { ...p, km };
  }
  return best;
}
