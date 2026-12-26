import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { GLOBE_PROFILES } from "../shared/globeProfiles";
import {
  buildArcCurve,
  buildPolygonSurfaceGeometry,
  countryContainsLatLon,
  createProfilePicker,
  forEachPolygon,
  GLOBE_RADIUS,
  GLOBE_ROUTE_RADIUS,
  fitGlobeCameraDistance,
  getProfileCentroid,
  latLonToVector,
  nearestRotation,
  type CountryFeature,
} from "../client/src/lib/globeGeometry";

const countries: CountryFeature[] = JSON.parse(
  readFileSync(
    new URL("../client/public/globe/countries-110m.json", import.meta.url),
    "utf8"
  )
).features;
const country = (iso3: string) =>
  countries.find(item => item.properties.iso3 === iso3)!;

describe("world globe geometry", () => {
  it("keeps every short, long, dateline and antipodal connection above the earth", () => {
    const routes = [
      [
        { lat: 33.59, lon: 53.56 },
        { lat: 40.1, lon: 127.51 },
      ],
      [
        { lat: 34, lon: 54 },
        { lat: 39, lon: -99 },
      ],
      [
        { lat: -5, lon: 179 },
        { lat: 5, lon: -179 },
      ],
      [
        { lat: 0, lon: 0 },
        { lat: 0, lon: 180 },
      ],
      [
        { lat: 33, lon: 35 },
        { lat: 33.1, lon: 35.1 },
      ],
    ] as const;
    for (const [start, end] of routes) {
      const curve = buildArcCurve(start, end);
      const points = curve.getPoints(128);
      expect(
        points[0].distanceTo(
          latLonToVector(start.lat, start.lon, GLOBE_ROUTE_RADIUS)
        )
      ).toBeLessThan(1e-8);
      expect(
        points
          .at(-1)!
          .distanceTo(latLonToVector(end.lat, end.lon, GLOBE_ROUTE_RADIUS))
      ).toBeLessThan(1e-8);
      for (const point of points) {
        expect(point.length()).toBeGreaterThan(GLOBE_RADIUS);
        expect(Number.isFinite(point.length())).toBe(true);
      }
      expect(curve.getPoint(0.5).length()).toBeGreaterThan(points[0].length());
      const geometry = new THREE.TubeGeometry(curve, 128, 0.012, 8, false);
      const position = geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        expect(
          new THREE.Vector3().fromBufferAttribute(position, i).length()
        ).toBeGreaterThan(GLOBE_RADIUS);
      }
      geometry.dispose();
    }
  });

  it("frames long connections without clipping on desktop or narrow viewports", () => {
    const start = { lat: 33, lon: 54 };
    const end = { lat: 39, lon: -99 };
    const rotation = new THREE.Euler(
      THREE.MathUtils.degToRad(start.lat),
      -THREE.MathUtils.degToRad(start.lon),
      0
    );
    const points = buildArcCurve(start, end)
      .getPoints(128)
      .map(point => point.applyEuler(rotation));
    for (const aspect of [2.1, 0.58]) {
      const camera = new THREE.PerspectiveCamera(38, aspect, 0.1, 100);
      camera.position.z = fitGlobeCameraDistance(points, camera.fov, aspect);
      camera.updateMatrixWorld();
      for (const point of points) {
        const projected = point.clone().project(camera);
        expect(Math.abs(projected.x)).toBeLessThan(0.91);
        expect(Math.abs(projected.y)).toBeLessThan(0.91);
      }
    }
  });

  it("takes the shortest rotation across the longitude seam", () => {
    const nearWest = THREE.MathUtils.degToRad(-179);
    const nearEast = THREE.MathUtils.degToRad(179);
    expect(
      THREE.MathUtils.radToDeg(nearestRotation(nearWest, nearEast) - nearWest)
    ).toBeCloseTo(-2);
    expect(
      THREE.MathUtils.radToDeg(nearestRotation(nearEast, nearWest) - nearEast)
    ).toBeCloseTo(2);
  });

  it("puts each selectable country/block anchor inside its territory", () => {
    for (const profile of GLOBE_PROFILES) {
      const resolved = countries.filter(
        feature =>
          profile.iso3s.includes(feature.properties.iso3) ||
          profile.iso3s.includes("name:" + feature.properties.name)
      );
      expect(resolved.length, profile.id).toBeGreaterThan(0);
      const anchor = getProfileCentroid(resolved);
      expect(
        resolved.some(feature =>
          countryContainsLatLon(feature, anchor.lat, anchor.lon)
        ),
        profile.id
      ).toBe(true);
    }
  });

  it("keeps picking order and excludes the ocean", () => {
    const pick = createProfilePicker([
      { profile: "iran", countries: [country("IRN")] },
      { profile: "usa", countries: [country("USA")] },
      { profile: "china", countries: [country("CHN")] },
    ]);
    expect(pick(33, 53)).toBe("iran");
    expect(pick(38, -100)).toBe("usa");
    expect(pick(37, 105)).toBe("china");
    expect(pick(0, -140)).toBeNull();
  });

  it("indexes surface vertices and retains holes", () => {
    const polygon = [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
      [
        [3, 3],
        [7, 3],
        [7, 7],
        [3, 7],
        [3, 3],
      ],
    ];
    const surface = buildPolygonSurfaceGeometry(polygon, GLOBE_RADIUS)!;
    const position = surface.getAttribute("position");
    const uv = surface.getAttribute("uv");
    const index = surface.index!;
    expect(index.count).toBeGreaterThan(position.count * 2);
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2);
      const u = (uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3;
      const v = (uv.getY(a) + uv.getY(b) + uv.getY(c)) / 3;
      expect(u > 0.32 && u < 0.68 && v > 0.32 && v < 0.68).toBe(false);
    }
    surface.dispose();
  });

  it("builds the largest real-world surfaces with bounded vertex counts", () => {
    for (const iso3 of ["RUS", "USA", "CHN"]) {
      forEachPolygon(country(iso3).geometry, polygon => {
        const surface = buildPolygonSurfaceGeometry(polygon, GLOBE_RADIUS);
        if (!surface) return;
        expect(surface.getAttribute("position").count).toBeLessThanOrEqual(
          181 * 181
        );
        expect(surface.index!.count % 3).toBe(0);
        surface.dispose();
      });
    }
  });
});
