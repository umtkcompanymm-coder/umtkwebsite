// Spherical polygon area calculation (same method as Turf.js / Google Maps)
// Returns area in square meters. Works for GeoJSON rings or [lat,lng] arrays.

const EARTH_RADIUS_M = 6378137; // WGS84 equatorial radius

function ringAreaM2(coords) {
  // coords: array of [lng, lat] or [lat, lng]? We normalize to [lng, lat] inside.
  let area = 0;
  const n = coords.length;
  if (n < 3) return 0;
  for (let i = 0; i < n; i++) {
    const p1 = coords[i];
    const p2 = coords[(i + 1) % n];
    const x1 = (p1[1] * Math.PI) / 180;
    const y1 = (p1[0] * Math.PI) / 180;
    const x2 = (p2[1] * Math.PI) / 180;
    const y2 = (p2[0] * Math.PI) / 180;
    area += (x2 - x1) * (2 + Math.sin(y1) + Math.sin(y2));
  }
  return (area * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2;
}

// Accepts GeoJSON geometry or a raw array of [lat,lng] pairs
export function polygonAreaM2(input) {
  let rings = [];
  if (!input) return 0;
  if (input.type === 'Polygon') {
    rings = input.coordinates; // rings of [lng,lat]
  } else if (input.type === 'MultiPolygon') {
    for (const poly of input.coordinates) rings = rings.concat(poly);
  } else if (Array.isArray(input)) {
    // assume array of [lat, lng] (Leaflet gives [lat,lng])
    const ring = input.map((p) => [p[1], p[0]]);
    rings = [ring];
  } else if (input.type === 'Feature' && input.geometry) {
    return polygonAreaM2(input.geometry);
  }
  let total = 0;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    total += ringAreaM2(ring);
  }
  return Math.abs(total);
}

export function areaConversions(sqm) {
  return {
    sqm,
    sqft: sqm * 10.763910417,
    acres: sqm / 4046.8564224,
    perches: sqm / 25.29285264,
    sq_yds: sqm * 1.1959900463,
  };
}

// Display formatting per unit
export function formatArea(value, unit = 'acres', digits) {
  if (value === null || value === undefined || isNaN(value)) return '—';
  const d = digits !== undefined ? digits : unit === 'acres' || unit === 'perches' ? 3 : 0;
  return Number(value).toLocaleString(undefined, {
    maximumFractionDigits: d,
  });
}

export function computePolygonAreas(geoJson) {
  const sqm = polygonAreaM2(geoJson);
  return areaConversions(sqm);
}
