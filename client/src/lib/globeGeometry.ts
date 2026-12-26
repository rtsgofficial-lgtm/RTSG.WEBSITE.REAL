import * as THREE from "three";
import type { GlobeProfile } from "@shared/globeProfiles";

export const GLOBE_RADIUS = 2;
export const GLOBE_ROUTE_RADIUS = GLOBE_RADIUS * 1.025;

export type CountryFeature = {
  type: "Feature";
  properties: {
    name: string;
    shortName: string;
    iso3: string;
    continent: string;
    subregion: string;
    population: number;
    gdp: number;
    centroid: {
      lat: number;
      lon: number;
    };
  };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
};

export function latLonToVector(
  lat: number,
  lon: number,
  radius = GLOBE_RADIUS
) {
  const latRad = THREE.MathUtils.degToRad(lat);
  const lonRad = THREE.MathUtils.degToRad(lon);

  return new THREE.Vector3(
    radius * Math.cos(latRad) * Math.sin(lonRad),
    radius * Math.sin(latRad),
    radius * Math.cos(latRad) * Math.cos(lonRad)
  );
}

export function forEachRing(
  geometry: CountryFeature["geometry"],
  callback: (ring: number[][]) => void
) {
  if (geometry.type === "Polygon") {
    (geometry.coordinates as number[][][]).forEach(callback);
    return;
  }

  (geometry.coordinates as number[][][][]).forEach(polygon =>
    polygon.forEach(callback)
  );
}

export function forEachPolygon(
  geometry: CountryFeature["geometry"],
  callback: (polygon: number[][][]) => void
) {
  if (geometry.type === "Polygon") {
    callback(geometry.coordinates as number[][][]);
    return;
  }

  (geometry.coordinates as number[][][][]).forEach(callback);
}

function pointInRing(lon: number, lat: number, ring: number[][]) {
  let inside = false;

  for (
    let index = 0, previous = ring.length - 1;
    index < ring.length;
    previous = index, index += 1
  ) {
    const [lonA, latA] = ring[index];
    const [lonB, latB] = ring[previous];
    const intersects =
      latA > lat !== latB > lat &&
      lon < ((lonB - lonA) * (lat - latA)) / (latB - latA) + lonA;

    if (intersects) inside = !inside;
  }

  return inside;
}

export function pointInPolygon(
  lon: number,
  lat: number,
  polygon: number[][][]
) {
  const [outerRing, ...holes] = polygon;
  if (!outerRing || !pointInRing(lon, lat, outerRing)) return false;
  return !holes.some(hole => pointInRing(lon, lat, hole));
}

export function countryContainsLatLon(
  country: CountryFeature,
  lat: number,
  lon: number
) {
  let contains = false;

  forEachPolygon(country.geometry, polygon => {
    if (!contains && pointInPolygon(lon, lat, polygon)) {
      contains = true;
    }
  });

  return contains;
}

type LatLon = { lat: number; lon: number };

/** Wrap the destination around the current angle so focusing never takes the long way round. */
export function nearestRotation(current: number, destination: number) {
  return (
    current +
    Math.atan2(Math.sin(destination - current), Math.cos(destination - current))
  );
}

/** Great-circle-based route, raised and gently bowed so it reads as a curve from the focused country. */
export function buildArcCurve(
  start: LatLon,
  end: LatLon
): THREE.Curve<THREE.Vector3> {
  const from = latLonToVector(start.lat, start.lon, 1);
  const to = latLonToVector(end.lat, end.lon, 1);
  const dot = THREE.MathUtils.clamp(from.dot(to), -1, 1);
  const angle = Math.acos(dot);
  const tangent = to.clone().addScaledVector(from, -dot);
  if (tangent.lengthSq() < 1e-16) {
    tangent.crossVectors(
      from,
      Math.abs(from.y) < 0.9
        ? new THREE.Vector3(0, 1, 0)
        : new THREE.Vector3(1, 0, 0)
    );
  }
  tangent.normalize();
  const lateral = new THREE.Vector3().crossVectors(from, tangent).normalize();
  const bow = Math.min(0.19, angle * 0.18);
  const height = GLOBE_RADIUS * THREE.MathUtils.clamp(angle * 0.15, 0.02, 0.24);
  const endpointRadius = GLOBE_ROUTE_RADIUS;

  class GlobeArc extends THREE.Curve<THREE.Vector3> {
    constructor() {
      super();
    }

    getPoint(t: number, target = new THREE.Vector3()) {
      if (t <= 0) return target.copy(from).multiplyScalar(endpointRadius);
      if (t >= 1) return target.copy(to).multiplyScalar(endpointRadius);
      return (
        target
          .copy(from)
          .multiplyScalar(Math.cos(angle * t))
          .addScaledVector(tangent, Math.sin(angle * t))
          // A true great circle looks like a straight radial line when the
          // camera is aligned with its origin. A subtle lateral bow keeps the
          // route legible as a curved link without moving either endpoint.
          .addScaledVector(lateral, bow * Math.sin(Math.PI * t) ** 2)
          .normalize()
          .multiplyScalar(endpointRadius + height * Math.sin(Math.PI * t))
      );
    }
  }
  return new GlobeArc();
}

function ringBounds(ring: number[][]) {
  let minLon = Infinity,
    maxLon = -Infinity,
    minLat = Infinity,
    maxLat = -Infinity;
  for (const [lon, lat] of ring) {
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  return { minLon, maxLon, minLat, maxLat };
}

/** A scanline crosses a polygon (including holes) in alternating inside/outside intervals. */
function scanlineCrossings(lat: number, polygon: number[][][]) {
  const crossings: number[] = [];
  for (const ring of polygon) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[j];
      if (ay > lat !== by > lat) {
        crossings.push(ax + ((bx - ax) * (lat - ay)) / (by - ay));
      }
    }
  }
  return crossings.sort((a, b) => a - b);
}

function polygonArea(ring: number[][]) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  const bounds = ringBounds(ring);
  return (
    Math.abs(area) *
    Math.cos(THREE.MathUtils.degToRad((bounds.minLat + bounds.maxLat) / 2))
  );
}

/** Use a point inside the largest polygon when the data centroid falls offshore. */
function countryAnchor(country: CountryFeature): LatLon {
  let primary: number[][][] | undefined;
  let largest = -1;
  forEachPolygon(country.geometry, polygon => {
    const area = polygonArea(polygon[0]);
    if (area > largest) {
      primary = polygon;
      largest = area;
    }
  });
  const centroid = country.properties.centroid;
  if (!primary || pointInPolygon(centroid.lon, centroid.lat, primary))
    return centroid;
  const { minLon, maxLon, minLat, maxLat } = ringBounds(primary[0]);
  const centerLon = (minLon + maxLon) / 2;
  const centerLat = (minLat + maxLat) / 2;
  let best = centroid;
  let bestScore = Infinity;
  for (let i = 0; i < 32; i++) {
    const lat = minLat + ((maxLat - minLat) * (i + 0.5)) / 32;
    const crossings = scanlineCrossings(lat, primary);
    for (let j = 0; j + 1 < crossings.length; j += 2) {
      const lon = (crossings[j] + crossings[j + 1]) / 2;
      const score = Math.hypot(lon - centerLon, lat - centerLat);
      if (score < bestScore) {
        bestScore = score;
        best = { lat, lon };
      }
    }
  }
  return best;
}

export function getProfileCentroid(countries: CountryFeature[]): LatLon {
  if (!countries.length) return { lat: 18, lon: 20 };
  const anchors = countries.map(countryAnchor);
  const vectors = anchors.map(({ lat, lon }) => latLonToVector(lat, lon, 1));
  const center = vectors
    .reduce((sum, point) => sum.add(point), new THREE.Vector3())
    .normalize();
  const centroid = {
    lat: THREE.MathUtils.radToDeg(Math.asin(center.y)),
    lon: THREE.MathUtils.radToDeg(Math.atan2(center.x, center.z)),
  };
  if (
    countries.some(country =>
      countryContainsLatLon(country, centroid.lat, centroid.lon)
    )
  )
    return centroid;
  // In multi-country regions, choose a real land anchor nearest to the aggregate center.
  let closest = 0;
  for (let i = 1; i < vectors.length; i++) {
    if (center.dot(vectors[i]) > center.dot(vectors[closest])) closest = i;
  }
  return anchors[closest];
}

/** Resolve profile polygons/bounds once instead of scanning every country ring on every pointer event. */
export function createProfilePicker<T>(
  entries: { profile: T; countries: CountryFeature[] }[]
) {
  const polygons = entries.flatMap(({ profile, countries }) =>
    countries.flatMap(country => {
      const shapes: {
        profile: T;
        polygon: number[][][];
        bounds: ReturnType<typeof ringBounds>;
      }[] = [];
      forEachPolygon(country.geometry, polygon => {
        shapes.push({ profile, polygon, bounds: ringBounds(polygon[0]) });
      });
      return shapes;
    })
  );
  return (lat: number, lon: number): T | null => {
    for (const { profile, polygon, bounds } of polygons) {
      if (
        lat < bounds.minLat ||
        lat > bounds.maxLat ||
        lon < bounds.minLon ||
        lon > bounds.maxLon
      )
        continue;
      if (pointInPolygon(lon, lat, polygon)) return profile;
    }
    return null;
  };
}

/** Indexed spherical surface, using one polygon scan per row rather than per grid cell. */
export function buildPolygonSurfaceGeometry(
  polygon: number[][][],
  radius: number,
  flagFocus?: GlobeProfile["flagFocus"]
) {
  const outerRing = polygon[0];
  if (!outerRing || outerRing.length < 4) return null;
  const { minLon, maxLon, minLat, maxLat } = ringBounds(outerRing);
  const lonSpan = Math.max(maxLon - minLon, 0.000001);
  const latSpan = Math.max(maxLat - minLat, 0.000001);
  if (lonSpan > 220) return null;

  const lonSteps = THREE.MathUtils.clamp(Math.ceil(lonSpan * 4.2), 18, 180);
  const latSteps = THREE.MathUtils.clamp(Math.ceil(latSpan * 4.2), 18, 180);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const vertices = new Int32Array((lonSteps + 1) * (latSteps + 1)).fill(-1);
  const point = new THREE.Vector3();

  const vertex = (x: number, y: number) => {
    const slot = y * (lonSteps + 1) + x;
    if (vertices[slot] >= 0) return vertices[slot];
    const u = x / lonSteps;
    const v = y / latSteps;
    const lat = THREE.MathUtils.degToRad(minLat + latSpan * v);
    const lon = THREE.MathUtils.degToRad(minLon + lonSpan * u);
    point.set(
      radius * Math.cos(lat) * Math.sin(lon),
      radius * Math.sin(lat),
      radius * Math.cos(lat) * Math.cos(lon)
    );
    const index = positions.length / 3;
    positions.push(point.x, point.y, point.z);
    uvs.push(
      flagFocus ? (u - 0.5) / flagFocus.scale + flagFocus.u : u,
      flagFocus ? (v - 0.5) / flagFocus.scale + flagFocus.v : v
    );
    vertices[slot] = index;
    return index;
  };

  for (let y = 0; y < latSteps; y++) {
    const crossings = scanlineCrossings(
      minLat + (latSpan * (y + 0.5)) / latSteps,
      polygon
    );
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const first = Math.max(
        0,
        Math.ceil(((crossings[i] - minLon) / lonSpan) * lonSteps - 0.5)
      );
      const end = Math.min(
        lonSteps,
        Math.ceil(((crossings[i + 1] - minLon) / lonSpan) * lonSteps - 0.5)
      );
      for (let x = first; x < end; x++) {
        const a = vertex(x, y),
          b = vertex(x + 1, y),
          c = vertex(x + 1, y + 1),
          d = vertex(x, y + 1);
        indices.push(a, b, c, a, c, d);
      }
    }
  }
  if (!indices.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** Minimum camera distance that keeps the globe and the focused routes in frame. */
export function fitGlobeCameraDistance(
  points: THREE.Vector3[],
  verticalFov: number,
  aspect: number
) {
  const tanY = Math.tan(THREE.MathUtils.degToRad(verticalFov / 2));
  const tanX = tanY * Math.max(0.1, aspect);
  const limitingSlope = Math.min(tanX, tanY) * 0.97;
  const globeFit = GLOBE_RADIUS * 1.035 * Math.sqrt(1 + 1 / limitingSlope ** 2);
  let distance = Math.max(6.4, globeFit);
  for (const point of points) {
    // Perspective-projected x/y stay inside the central 90% of the canvas.
    distance = Math.max(
      distance,
      point.z +
        Math.max(
          Math.abs(point.x) / (tanX * 0.9),
          Math.abs(point.y) / (tanY * 0.9)
        )
    );
  }
  return distance;
}
