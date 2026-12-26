import { ArrowLeft, ChevronDown, ExternalLink, Globe2, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { Link } from "wouter";
import { GLOBE_PROFILES, type GlobeProfile } from "@shared/globeProfiles";
import { trpc } from "@/lib/trpc";
import {
  GLOBE_RADIUS, GLOBE_ROUTE_RADIUS, latLonToVector, forEachRing, forEachPolygon,
  pointInPolygon, getProfileCentroid, buildArcCurve, buildPolygonSurfaceGeometry,
  nearestRotation, createProfilePicker, fitGlobeCameraDistance, type CountryFeature,
} from "@/lib/globeGeometry";

type CityLight = {
  name: string;
  country: string;
  population: number;
  lat: number;
  lon: number;
};

type GlobeData = {
  type: "FeatureCollection";
  features: CountryFeature[];
};

type ArcAnimation = {
  material: THREE.ShaderMaterial;
  endpoint: THREE.MeshBasicMaterial;
  startedAt: number;
  duration: number;
  pulse: boolean;
};

const COUNTRIES_URL = "/globe/countries-110m.json";
const CITY_LIGHTS_URL = "/globe/city-lights-110m.json";
const EARTH_TEXTURE_URL = "https://threejs.org/examples/textures/planets/earth_atmos_2048.jpg";
const EARTH_BUMP_URL = "https://threejs.org/examples/textures/planets/earth_bump_2048.jpg";
const EARTH_TEXTURE_LONGITUDE_OFFSET = 0.25;
const PROFILE_CONNECTIONS: Record<string, string[]> = {
  iran: ["china", "soviet-union", "north-korea", "palestine", "lebanon"],
  china: ["north-korea", "soviet-union"],
  "north-korea": ["soviet-union", "china", "iran", "palestine"],
  cuba: ["angola", "china", "soviet-union"],
  europe: ["united-states"],
};
const US_IRAN_CONNECTION = ["united-states", "iran"];
const EUROPE_UKRAINE_CONNECTION = ["europe", "UKR"];
const TERMINAL_BOOT_LINES = [
  "opening world module...",
  "loading countries...",
  "loading statistics...",
  "loading alliances...",
  "simplifying country geometry...",
  "loading revolutionary fronts...",
  "calibrating globe projection...",
  "warming render pipeline...",
  "done",
];

function buildMultiCountryLineGeometry(countries: CountryFeature[], radius: number) {
  const positions: number[] = [];

  countries.forEach((country) => {
    forEachRing(country.geometry, (ring) => {
      for (let index = 0; index < ring.length - 1; index += 1) {
        const [lonA, latA] = ring[index];
        const [lonB, latB] = ring[index + 1];
        const pointA = latLonToVector(latA, lonA, radius);
        const pointB = latLonToVector(latB, lonB, radius);

        positions.push(pointA.x, pointA.y, pointA.z, pointB.x, pointB.y, pointB.z);
      }
    });
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

function buildCountryHatchLineGeometry(country: CountryFeature, radius: number) {
  const positions: number[] = [];

  forEachPolygon(country.geometry, (polygon) => {
    const outerRing = polygon[0];
    if (!outerRing) return;

    const lonValues = outerRing.map(([lon]) => lon);
    const latValues = outerRing.map(([, lat]) => lat);
    const minLon = Math.min(...lonValues);
    const maxLon = Math.max(...lonValues);
    const minLat = Math.min(...latValues);
    const maxLat = Math.max(...latValues);
    const lonSpan = Math.max(maxLon - minLon, 0.01);
    const latSpan = Math.max(maxLat - minLat, 0.01);

    for (let lineIndex = -1; lineIndex <= 5; lineIndex += 1) {
      let segmentStart: THREE.Vector3 | null = null;
      let previousPoint: THREE.Vector3 | null = null;

      for (let step = 0; step <= 72; step += 1) {
        const progress = step / 72;
        const lon = minLon + lonSpan * progress;
        const lat = minLat + latSpan * (progress + (lineIndex - 2) / 4.2);
        const inside = pointInPolygon(lon, lat, polygon);

        if (inside) {
          const point = latLonToVector(lat, lon, radius);
          segmentStart ??= point;
          previousPoint = point;
        } else if (segmentStart && previousPoint && segmentStart.distanceTo(previousPoint) > 0.015) {
          positions.push(segmentStart.x, segmentStart.y, segmentStart.z, previousPoint.x, previousPoint.y, previousPoint.z);
          segmentStart = null;
          previousPoint = null;
        }
      }

      if (segmentStart && previousPoint && segmentStart.distanceTo(previousPoint) > 0.015) {
        positions.push(segmentStart.x, segmentStart.y, segmentStart.z, previousPoint.x, previousPoint.y, previousPoint.z);
      }
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return geometry;
}

function vectorToLatLon(vector: THREE.Vector3) {
  const normalized = vector.clone().normalize();

  return {
    lat: THREE.MathUtils.radToDeg(Math.asin(normalized.y)),
    lon: THREE.MathUtils.radToDeg(Math.atan2(normalized.x, normalized.z)),
  };
}

function resolveProfileCountries(
  profile: GlobeProfile,
  countries: CountryFeature[],
  countryByIso3 = new Map(countries.map((country) => [country.properties.iso3, country]))
) {
  const resolvedCountries = new Set<CountryFeature>();

  profile.iso3s.forEach((code) => {
    if (code.startsWith("name:")) {
      const targetName = code.slice("name:".length).trim().toLowerCase();
      const country = countries.find((item) => {
        return (
          item.properties.name.toLowerCase() === targetName ||
          item.properties.shortName.toLowerCase() === targetName
        );
      });

      if (country) resolvedCountries.add(country);
      return;
    }

    const country = countryByIso3.get(code);
    if (country) resolvedCountries.add(country);
  });

  return Array.from(resolvedCountries);
}

function createSurfaceDecal(
  texture: THREE.Texture,
  lat: number,
  lon: number,
  size: number,
  radius: number
) {
  const material = new THREE.SpriteMaterial({
    map: texture,
    color: 0xffe27a,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sprite = new THREE.Sprite(material);
  const position = latLonToVector(lat, lon, radius);

  sprite.position.copy(position);
  sprite.scale.set(size, size, 1);
  sprite.renderOrder = 8;

  return sprite;
}

export default function Globe() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const connectorLineRef = useRef<SVGLineElement>(null);
  const infoCardRef = useRef<HTMLDivElement>(null);
  const connectorDirtyRef = useRef(true);
  const globeApiRef = useRef<{
    focusProfile: (profileId: string | null) => void;
    dispose: () => void;
  } | null>(null);

  const [countries, setCountries] = useState<CountryFeature[]>([]);
  const [cityLights, setCityLights] = useState<CityLight[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>("iran");
  const [searchQuery, setSearchQuery] = useState("");
  const [countryListOpen, setCountryListOpen] = useState(false);
  const [infoCardPosition, setInfoCardPosition] = useState<{ x: number; y: number } | null>(null);
  const [showBootScreen, setShowBootScreen] = useState(true);
  const [bootLineCount, setBootLineCount] = useState(1);
  const { data: globeProfiles = GLOBE_PROFILES } = trpc.world.listProfiles.useQuery();

  useEffect(() => {
    window.requestAnimationFrame(() => {
      infoCardRef.current?.scrollTo({ top: 0 });
    });
  }, [selectedProfileId]);

  useEffect(() => {
    const lineTimer = window.setInterval(() => {
      setBootLineCount((count) => {
        if (count >= TERMINAL_BOOT_LINES.length) {
          window.clearInterval(lineTimer);
          return count;
        }

        return count + 1;
      });
    }, 620);
    const exitTimer = window.setTimeout(() => setShowBootScreen(false), 6200);

    return () => {
      window.clearInterval(lineTimer);
      window.clearTimeout(exitTimer);
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    Promise.all([
      fetch(COUNTRIES_URL).then((response) => response.json() as Promise<GlobeData>),
      fetch(CITY_LIGHTS_URL).then((response) => response.json() as Promise<CityLight[]>),
    ])
      .then(([countryData, lightsData]) => {
        if (!isMounted) return;
        setCountries(countryData.features);
        setCityLights(lightsData);
      })
      .catch((error) => {
        console.error("[Globe] Failed to load Natural Earth data:", error);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const selectedProfile = useMemo(
    () => globeProfiles.find((profile) => profile.id === selectedProfileId) ?? null,
    [globeProfiles, selectedProfileId]
  );

  useEffect(() => {
    connectorDirtyRef.current = true;
  }, [selectedProfile, infoCardPosition]);

  const filteredProfiles = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return globeProfiles;

    return globeProfiles.filter((profile) => {
      return (
        profile.displayName.toLowerCase().includes(query) ||
        profile.officialName.toLowerCase().includes(query) ||
        profile.region.toLowerCase().includes(query) ||
        profile.alliance.toLowerCase().includes(query)
      );
    });
  }, [globeProfiles, searchQuery]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage || countries.length === 0) return;
    const isMobileViewport = window.matchMedia("(max-width: 640px)").matches;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobileViewport ? 1.25 : 1.5));
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(0, 0, 6.4);

    const globeGroup = new THREE.Group();
    scene.add(globeGroup);

    const textureLoader = new THREE.TextureLoader();
    textureLoader.setCrossOrigin("anonymous");

    const earthTexture = textureLoader.load(EARTH_TEXTURE_URL);
    earthTexture.wrapS = THREE.RepeatWrapping;
    earthTexture.offset.x = EARTH_TEXTURE_LONGITUDE_OFFSET;
    earthTexture.colorSpace = THREE.SRGBColorSpace;
    earthTexture.anisotropy = 8;

    const earthBump = textureLoader.load(EARTH_BUMP_URL);
    earthBump.wrapS = THREE.RepeatWrapping;
    earthBump.offset.x = EARTH_TEXTURE_LONGITUDE_OFFSET;

    const globeMesh = new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE_RADIUS, isMobileViewport ? 48 : 64, isMobileViewport ? 48 : 64),
      new THREE.MeshStandardMaterial({
        color: 0x343436,
        map: earthTexture,
        bumpMap: earthBump,
        bumpScale: 0.035,
        roughness: 0.9,
        metalness: 0.02,
        emissive: 0x070707,
        emissiveIntensity: 0.34,
      })
    );
    globeGroup.add(globeMesh);

    const redAtmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE_RADIUS * 1.035, isMobileViewport ? 48 : 64, isMobileViewport ? 48 : 64),
      new THREE.MeshBasicMaterial({
        color: 0xff1638,
        transparent: true,
        opacity: 0.065,
        side: THREE.BackSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    globeGroup.add(redAtmosphere);

    const borders = new THREE.LineSegments(
      buildMultiCountryLineGeometry(countries, GLOBE_RADIUS * 1.004),
      new THREE.LineBasicMaterial({
        color: 0xd7d2ca,
        transparent: true,
        opacity: 0.38,
      })
    );
    globeGroup.add(borders);

    const lightStep = isMobileViewport ? 3 : 1;
    const lightPositions = cityLights.flatMap((light, index) => {
      if (index % lightStep !== 0) return [];
      const point = latLonToVector(light.lat, light.lon, GLOBE_RADIUS * 1.012);
      return [point.x, point.y, point.z];
    });
    const lightGeometry = new THREE.BufferGeometry();
    lightGeometry.setAttribute("position", new THREE.Float32BufferAttribute(lightPositions, 3));
    const lightPoints = new THREE.Points(
      lightGeometry,
      new THREE.PointsMaterial({
        color: 0xffdfba,
        size: 0.028,
        transparent: true,
        opacity: 0.66,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    globeGroup.add(lightPoints);

    const starPositions: number[] = [];
    for (let index = 0; index < (isMobileViewport ? 120 : 260); index += 1) {
      const radius = 18 + Math.random() * 12;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPositions.push(
        radius * Math.sin(phi) * Math.cos(theta),
        radius * Math.sin(phi) * Math.sin(theta),
        radius * Math.cos(phi)
      );
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.03,
        transparent: true,
        opacity: 0.28,
      })
    );
    scene.add(stars);

    scene.add(new THREE.AmbientLight(0xffffff, 0.42));
    const redLight = new THREE.PointLight(0xff1433, 5.8, 18);
    redLight.position.set(-4, 2.4, 4.8);
    scene.add(redLight);
    const whiteLight = new THREE.PointLight(0xffffff, 2.8, 20);
    whiteLight.position.set(3.2, 2.2, 5);
    scene.add(whiteLight);

    const selectedMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 20, 20),
      new THREE.MeshBasicMaterial({
        color: 0xff1f3d,
        transparent: true,
        opacity: 0.98,
      })
    );
    selectedMarker.visible = false;
    selectedMarker.renderOrder = 8;
    globeGroup.add(selectedMarker);

    let selectedBorder: THREE.LineSegments | null = null;
    let selectedFillGroup: THREE.Group | null = null;
    let selectedGlow: THREE.MeshBasicMaterial | null = null;
    let selectedConnectionGroup: THREE.Group | null = null;
    let hoverFillGroup: THREE.Group | null = null;
    let hoverProfileId: string | null = null;
    let hoverMaterial: THREE.MeshBasicMaterial | null = null;
    let hoverBorderMaterial: THREE.LineBasicMaterial | null = null;
    let connectionAnimations: ArcAnimation[] = [];
    let selectedProfileRef: GlobeProfile | null = null;
    let selectedCentroid: { lat: number; lon: number } | null = null;
    let targetCameraZ = 6.4;
    let currentCameraZ = targetCameraZ;
    let fittedCameraZ = targetCameraZ;
    let manualZoomOffset = 0;
    const arcFitPoints: THREE.Vector3[] = [];
    let targetRotationX = 0.35;
    let targetRotationY = -1.4;
    let currentRotationX = targetRotationX;
    let currentRotationY = targetRotationY;
    let isDragging = false;
    let hasMovedPointer = false;
    let isTabVisible = !document.hidden;
    let disposed = false;
    let previousPointer = { x: 0, y: 0 };
    let pointerStart = { x: 0, y: 0 };
    let hoverPointer: { clientX: number; clientY: number } | null = null;
    let hoverDirty = false;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const pickSphere = new THREE.Sphere(new THREE.Vector3(), GLOBE_RADIUS);
    const hitPoint = new THREE.Vector3();
    const localCountryByIso3 = new Map(countries.map((country) => [country.properties.iso3, country]));

    // Only the text fields of these profiles are editable on the server. Keep the
    // render data stable when a background profile query finishes or refreshes.
    const profileEntries = GLOBE_PROFILES.map(profile => ({
      profile,
      countries: resolveProfileCountries(profile, countries, localCountryByIso3),
    }));
    const profileById = new Map(profileEntries.map(entry => [entry.profile.id, entry]));
    const profileCenters = new Map(profileEntries.filter(entry => entry.countries.length).map(entry => [
      entry.profile.id, getProfileCentroid(entry.countries),
    ]));
    const findProfileAtLatLon = createProfilePicker(profileEntries);
    const getProfileCenter = (id: string) => profileCenters.get(id) ?? null;
    const getCountryCenter = (iso3: string) => {
      const country = localCountryByIso3.get(iso3);
      return country ? getProfileCentroid([country]) : null;
    };

    // A single merged surface per profile is shared by hover and selection.
    // Retain these buffers until the scene is disposed, not until the next click.
    const geometryCache = new Map<string, {
      surface: THREE.BufferGeometry | null;
      border: THREE.BufferGeometry;
      wideBorder: LineSegmentsGeometry;
    }>();
    const cachedGeometries = new Set<THREE.BufferGeometry>();
    const getProfileGeometry = (id: string) => {
      const cached = geometryCache.get(id);
      if (cached) return cached;
      const entry = profileById.get(id)!;
      const parts: THREE.BufferGeometry[] = [];
      entry.countries.forEach(country => forEachPolygon(country.geometry, polygon => {
        const geometry = buildPolygonSurfaceGeometry(polygon, GLOBE_RADIUS * 1.014, entry.profile.flagFocus);
        if (geometry) parts.push(geometry);
      }));
      const surface = parts.length ? mergeGeometries(parts) : null;
      parts.forEach(part => part.dispose());
      const border = buildMultiCountryLineGeometry(entry.countries, GLOBE_RADIUS * 1.022);
      if (surface) cachedGeometries.add(surface);
      cachedGeometries.add(border);
      const wideBorder = new LineSegmentsGeometry().setPositions(border.getAttribute("position").array as Float32Array);
      cachedGeometries.add(wideBorder);
      const result = { surface, border, wideBorder };
      geometryCache.set(id, result);
      return result;
    };

    // Warm one profile at a time during the existing boot animation, without
    // blocking the first frame or repeatedly tessellating large regions.
    const warmQueue = profileEntries.map(entry => entry.profile.id);
    let warmTimer = 0;
    const warmNext = () => {
      if (disposed || warmQueue.length === 0) return;
      if (typeof window.requestIdleCallback === "function") {
        warmTimer = window.requestIdleCallback(() => {
          getProfileGeometry(warmQueue.shift()!);
          warmNext();
        }, { timeout: 250 });
      } else {
        warmTimer = window.setTimeout(() => {
          getProfileGeometry(warmQueue.shift()!);
          warmNext();
        }, 24);
      }
    };
    warmNext();

    const textures = new Set<THREE.Texture>([earthTexture, earthBump]);
    const textureCache = new Map<string, Promise<THREE.Texture | null>>();
    const getTexture = (url: string) => {
      let result = textureCache.get(url);
      if (!result) {
        result = new Promise<THREE.Texture | null>(resolve => {
          const texture = textureLoader.load(url, loaded => {
            if (disposed) {
              loaded.dispose();
              resolve(null);
              return;
            }
            loaded.colorSpace = THREE.SRGBColorSpace;
            loaded.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            resolve(loaded);
          }, undefined, () => resolve(null));
          textures.add(texture);
        });
        textureCache.set(url, result);
      }
      return result;
    };

    const disposeObjectMaterial = (material: THREE.Material | THREE.Material[] | undefined) => {
      if (Array.isArray(material)) {
        material.forEach((item) => item.dispose());
      } else {
        material?.dispose?.();
      }
    };

    const disposeGroup = (group: THREE.Object3D) => {
      const materials = new Set<THREE.Material>();
      group.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry && !cachedGeometries.has(mesh.geometry)) mesh.geometry.dispose();
        if (mesh.material) {
          (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(material => materials.add(material));
        }
      });
      materials.forEach(material => disposeObjectMaterial(material));
    };

    const createConnectionArc = (
      start: { lat: number; lon: number },
      end: { lat: number; lon: number },
      options: { color: number; opacity: number; duration: number; pulse?: boolean; thick?: boolean }
    ) => {
      const curve = buildArcCurve(start, end);
      arcFitPoints.push(...curve.getPoints(48));
      // The tube is static: animate its UV-space reveal and traveling highlight
      // in the shader, eliminating jagged draw ranges and per-frame GPU uploads.
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(options.color) },
          uOpacity: { value: options.opacity },
          uReveal: { value: 0 },
          uPulse: { value: -1 },
        },
        vertexShader: `
          varying vec2 vArcUv;
          varying vec3 vNormal;
          varying vec3 vView;
          void main() {
            vArcUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform float uReveal;
          uniform float uPulse;
          varying vec2 vArcUv;
          varying vec3 vNormal;
          varying vec3 vView;
          void main() {
            float t = vArcUv.x;
            float reveal = 1.0 - smoothstep(uReveal - 0.014, uReveal, t);
            if (reveal < 0.001) discard;
            float rim = pow(max(0.0, dot(normalize(vNormal), normalize(vView))), 0.65);
            float headDistance = (t - uReveal + 0.012) / 0.03;
            float pulseDistance = (t - uPulse) / 0.055;
            float head = exp(-headDistance * headDistance) * (1.0 - step(1.01, uReveal));
            float pulse = exp(-pulseDistance * pulseDistance);
            vec3 color = mix(uColor, vec3(1.0, 0.83, 0.83), max(head, pulse) * 0.85);
            gl_FragColor = vec4(color, uOpacity * reveal * (0.3 + 0.7 * rim));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, isMobileViewport ? 80 : 128, options.thick ? 0.012 : 0.006, 8, false),
        material
      );
      mesh.renderOrder = 7;
      const group = new THREE.Group();
      const endpoint = new THREE.MeshBasicMaterial({
        color: options.color,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const arrival = new THREE.Mesh(new THREE.SphereGeometry(options.thick ? 0.022 : 0.016, 12, 8), endpoint);
      arrival.position.copy(curve.getPoint(1));
      arrival.renderOrder = 8;
      group.add(mesh, arrival);
      connectionAnimations.push({ material, endpoint, startedAt: performance.now(), duration: options.duration, pulse: !!options.pulse });
      return group;
    };

    const clearConnectionMeshes = () => {
      connectionAnimations = [];
      arcFitPoints.length = 0;

      if (selectedConnectionGroup) {
        globeGroup.remove(selectedConnectionGroup);
        disposeGroup(selectedConnectionGroup);
        selectedConnectionGroup = null;
      }
    };

    const clearHoverMeshes = () => {
      hoverProfileId = null;
      if (hoverFillGroup) {
        globeGroup.remove(hoverFillGroup);
        disposeGroup(hoverFillGroup);
        hoverFillGroup = null;
      }
      hoverMaterial = null;
      hoverBorderMaterial = null;
    };

    const updateHoverProfile = (profile: GlobeProfile | null) => {
      const nextId = profile && profile.id !== selectedProfileRef?.id ? profile.id : null;
      if (nextId === hoverProfileId) return;
      clearHoverMeshes();
      if (!nextId) return;

      const { surface, border, wideBorder } = getProfileGeometry(nextId);
      hoverProfileId = nextId;
      hoverFillGroup = new THREE.Group();
      // Bright additive scarlet fill, visible even for tiny territories.
      hoverMaterial = new THREE.MeshBasicMaterial({
        color: 0xff1035,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        side: THREE.FrontSide,
        blending: THREE.AdditiveBlending,
      });
      if (surface) {
        const mesh = new THREE.Mesh(surface, hoverMaterial);
        mesh.renderOrder = 4;
        hoverFillGroup.add(mesh);
      } else {
        hoverMaterial.dispose();
        hoverMaterial = null;
      }
      hoverBorderMaterial = new THREE.LineBasicMaterial({
        color: 0xff4158,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      // Screen-space halo gives the country a visible glow without a full-scene bloom pass.
      const haloMaterial = new LineMaterial({
        color: 0xff1738,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      haloMaterial.linewidth = 4;
      const halo = new LineSegments2(wideBorder, haloMaterial);
      halo.renderOrder = 5;
      const outline = new THREE.LineSegments(border, hoverBorderMaterial);
      outline.renderOrder = 6;
      hoverFillGroup.add(halo, outline);
      globeGroup.add(hoverFillGroup);
    };

    const clearSelectedMeshes = () => {
      selectedMarker.visible = false;
      clearConnectionMeshes();

      if (selectedBorder) {
        globeGroup.remove(selectedBorder);
        disposeGroup(selectedBorder);
        selectedBorder = null;
      }
      if (selectedFillGroup) {
        globeGroup.remove(selectedFillGroup);
        disposeGroup(selectedFillGroup);
        selectedFillGroup = null;
      }
      selectedGlow = null;
    };

    const buildSelectedConnections = (profile: GlobeProfile) => {
      const start = selectedCentroid;
      if (!start) return;

      selectedConnectionGroup = new THREE.Group();
      const targetIds = PROFILE_CONNECTIONS[profile.id] ?? [];

      targetIds.forEach((targetId) => {
        const end = getProfileCenter(targetId);
        if (!end) return;
        selectedConnectionGroup?.add(
          createConnectionArc(start, end, {
            color: 0xffffff,
            opacity: 0.62,
            duration: 950,
          })
        );
      });

      if (US_IRAN_CONNECTION.includes(profile.id)) {
        const us = getProfileCenter("united-states");
        const iran = getProfileCenter("iran");
        if (us && iran) {
          selectedConnectionGroup.add(
            createConnectionArc(profile.id === "iran" ? iran : us, profile.id === "iran" ? us : iran, {
              color: 0xff183c,
              opacity: 0.95,
              duration: 1150,
              pulse: true,
              thick: true,
            })
          );
        }
      }

      if (profile.id === EUROPE_UKRAINE_CONNECTION[0]) {
        const ukraine = getCountryCenter(EUROPE_UKRAINE_CONNECTION[1]);
        if (ukraine) {
          selectedConnectionGroup.add(
            createConnectionArc(start, ukraine, {
              color: 0xff183c,
              opacity: 0.95,
              duration: 1150,
              pulse: true,
              thick: true,
            })
          );
        }
      }

      if (selectedConnectionGroup.children.length > 0) {
        globeGroup.add(selectedConnectionGroup);
      } else {
        selectedConnectionGroup = null;
      }
    };

    const getProfileAtPointer = (event: { clientX: number; clientY: number }) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height ||
          event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) return null;
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
      raycaster.setFromCamera(pointer, camera);
      // Analytic sphere intersection avoids raycasting thousands of globe triangles.
      if (!raycaster.ray.intersectSphere(pickSphere, hitPoint)) return null;
      globeGroup.worldToLocal(hitPoint);
      const { lat, lon } = vectorToLatLon(hitPoint);
      return findProfileAtLatLon(lat, lon);
    };

    const fitCamera = () => {
      const rotation = new THREE.Euler(targetRotationX, targetRotationY, 0);
      const projected = arcFitPoints.map(point => point.clone().applyEuler(rotation));
      fittedCameraZ = fitGlobeCameraDistance(projected, camera.fov, camera.aspect);
      targetCameraZ = THREE.MathUtils.clamp(fittedCameraZ + manualZoomOffset, 4.55, fittedCameraZ + 1.8);
    };

    const updateSelectedProfile = (profileId: string | null) => {
      if (profileId === (selectedProfileRef?.id ?? null)) return;
      const entry = profileId ? profileById.get(profileId) : undefined;
      const profile = entry?.profile ?? null;
      selectedProfileRef = profile;
      selectedCentroid = profile ? getProfileCenter(profile.id) : null;
      clearHoverMeshes();
      clearSelectedMeshes();
      hoverDirty = true;
      connectorDirtyRef.current = true;

      if (!profile || !selectedCentroid) {
        fitCamera();
        return;
      }
      targetRotationX = THREE.MathUtils.degToRad(selectedCentroid.lat);
      targetRotationY = nearestRotation(currentRotationY, -THREE.MathUtils.degToRad(selectedCentroid.lon));

      const { surface, border } = getProfileGeometry(profile.id);
      selectedBorder = new THREE.LineSegments(border, new THREE.LineBasicMaterial({
        color: 0xff334c,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      }));
      selectedBorder.renderOrder = 4;
      globeGroup.add(selectedBorder);

      selectedFillGroup = new THREE.Group();
      const currentGroup = selectedFillGroup;
      if (surface) {
        selectedGlow = new THREE.MeshBasicMaterial({
          color: profile.id === "europe" ? 0x1f4dff : 0xff1235,
          transparent: true,
          opacity: 0.28,
          side: THREE.FrontSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const fill = new THREE.Mesh(surface, selectedGlow);
        fill.renderOrder = 2;
        currentGroup.add(fill);
        // Display the highlight immediately; add the flag only when its image is ready.
        void getTexture(profile.flagUrl).then(texture => {
          if (!texture || disposed || selectedFillGroup !== currentGroup) return;
          const flag = new THREE.Mesh(surface, new THREE.MeshBasicMaterial({
            map: texture,
            transparent: true,
            opacity: profile.id === "europe" ? 0.62 : 0.36,
            side: THREE.FrontSide,
            depthWrite: false,
          }));
          flag.renderOrder = 3;
          currentGroup.add(flag);
        });
      }
      globeGroup.add(currentGroup);

      if (profile.id === "china") {
        const taiwan = localCountryByIso3.get("TWN");
        if (taiwan) {
          const taiwanHatch = new THREE.LineSegments(
            buildCountryHatchLineGeometry(taiwan, GLOBE_RADIUS * 1.024),
            new THREE.LineBasicMaterial({
              color: 0xff1734,
              transparent: true,
              opacity: 0.58,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              linewidth: 3,
            })
          );
          taiwanHatch.renderOrder = 8;
          selectedFillGroup.add(taiwanHatch);
        }
      }

      if (profile.id === "europe") {
        const unitedKingdom = localCountryByIso3.get("GBR");
        if (unitedKingdom) {
          const britainHatch = new THREE.LineSegments(
            buildCountryHatchLineGeometry(unitedKingdom, GLOBE_RADIUS * 1.024),
            new THREE.LineBasicMaterial({
              color: 0xff1734,
              transparent: true,
              opacity: 0.58,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              linewidth: 3,
            })
          );
          britainHatch.renderOrder = 8;
          selectedFillGroup.add(britainHatch);
        }
      }

      if (profile.symbolDecal) {
        const symbolDecal = profile.symbolDecal;
        void getTexture(symbolDecal.url).then(texture => {
          if (!texture || disposed || selectedFillGroup !== currentGroup) return;
          currentGroup.add(createSurfaceDecal(texture, symbolDecal.lat, symbolDecal.lon, symbolDecal.size, GLOBE_RADIUS * 1.075));
        });
      }

      const markerPosition = latLonToVector(
        selectedCentroid.lat,
        selectedCentroid.lon,
        GLOBE_ROUTE_RADIUS
      );
      selectedMarker.position.copy(markerPosition);
      selectedMarker.visible = true;
      buildSelectedConnections(profile);
      fitCamera();
    };

    const resize = () => {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      fitCamera();
      hoverDirty = true;
      connectorDirtyRef.current = true;
    };

    let activePointerId: number | null = null;
    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || activePointerId !== null) return;
      activePointerId = event.pointerId;
      isDragging = true;
      hasMovedPointer = false;
      pointerStart = { x: event.clientX, y: event.clientY };
      previousPointer = { x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      if (!isDragging) {
        if (event.pointerType !== "touch") {
          hoverPointer = { clientX: event.clientX, clientY: event.clientY };
          hoverDirty = true;
        }
        return;
      }
      if (activePointerId !== event.pointerId) return;
      if (!hasMovedPointer && Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) <= 5) return;
      if (!hasMovedPointer) {
        hasMovedPointer = true;
        targetRotationX = currentRotationX;
        targetRotationY = currentRotationY;
        clearHoverMeshes();
        hoverPointer = null;
      }
      const deltaX = event.clientX - previousPointer.x;
      const deltaY = event.clientY - previousPointer.y;
      previousPointer = { x: event.clientX, y: event.clientY };
      targetRotationY += deltaX * 0.006;
      targetRotationX = THREE.MathUtils.clamp(targetRotationX + deltaY * 0.006, -1.35, 1.35);
    };

    const onPointerLeave = () => {
      hoverPointer = null;
      hoverDirty = false;
      if (!isDragging) {
        clearHoverMeshes();
        canvas.style.cursor = "grab";
      }
    };

    const finishPointer = (event: PointerEvent, cancelled: boolean) => {
      if (event.pointerId !== activePointerId) return;
      isDragging = false;
      activePointerId = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      if (cancelled) {
        onPointerLeave();
        return;
      }
      if (!hasMovedPointer) {
        const profile = getProfileAtPointer(event);
        if (profile) {
          updateSelectedProfile(profile.id);
          setSelectedProfileId(profile.id);
        }
      }
      if (event.pointerType !== "touch") {
        hoverPointer = { clientX: event.clientX, clientY: event.clientY };
        hoverDirty = true;
      }
    };
    const onPointerUp = (event: PointerEvent) => finishPointer(event, false);
    const onPointerCancel = (event: PointerEvent) => finishPointer(event, true);

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      targetCameraZ = THREE.MathUtils.clamp(targetCameraZ + event.deltaY * 0.0032, 4.55, fittedCameraZ + 1.8);
      manualZoomOffset = targetCameraZ - fittedCameraZ;
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("resize", resize);

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);
    const connectorPoint = new THREE.Vector3();
    const cameraDirection = new THREE.Vector3();
    const projectedPoint = new THREE.Vector3();
    const lineAttributes = new Map<string, string>();
    const updateConnector = () => {
      const line = connectorLineRef.current;
      const infoCard = infoCardRef.current;
      if (!line) return;
      const setAttribute = (name: string, value: string) => {
        if (lineAttributes.get(name) !== value) {
          line.setAttribute(name, value);
          lineAttributes.set(name, value);
        }
      };
      if (!infoCard || !selectedProfileRef || !selectedCentroid) {
        setAttribute("opacity", "0");
        return;
      }

      // Use the same current matrix and marker as the WebGL render. Never draw
      // the screen-space connector through the planet from a hidden marker.
      connectorPoint.copy(selectedMarker.position).applyMatrix4(globeGroup.matrixWorld);
      cameraDirection.copy(camera.position).sub(connectorPoint);
      if (connectorPoint.dot(cameraDirection) <= 0) {
        setAttribute("opacity", "0");
        return;
      }
      projectedPoint.copy(connectorPoint).project(camera);
      const stageRect = stage.getBoundingClientRect();
      const cardRect = infoCard.getBoundingClientRect();
      const x1 = ((projectedPoint.x + 1) / 2) * stageRect.width;
      const y1 = ((-projectedPoint.y + 1) / 2) * stageRect.height;
      const x2 = cardRect.left - stageRect.left + 18;
      const y2 = cardRect.top - stageRect.top + Math.min(cardRect.height * 0.5, 96);

      setAttribute("x1", x1.toFixed(1));
      setAttribute("y1", y1.toFixed(1));
      setAttribute("x2", x2.toFixed(1));
      setAttribute("y2", y2.toFixed(1));
      setAttribute("opacity", projectedPoint.z < 1 ? "0.8" : "0");
    };

    let animationFrame = 0;
    let lastFrameTime = performance.now();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animate = (now: number) => {
      animationFrame = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      if (!isTabVisible) return;

      const moving = Math.abs(currentRotationX - targetRotationX) > 0.0001 ||
        Math.abs(currentRotationY - targetRotationY) > 0.0001 ||
        Math.abs(currentCameraZ - targetCameraZ) > 0.0001;
      // Frame-rate independent damping, faster selection and shortest-path rotation.
      const damping = reducedMotion ? 1 : 1 - Math.exp(-dt * (isDragging ? 23 : 10));
      currentRotationX = THREE.MathUtils.lerp(currentRotationX, targetRotationX, damping);
      currentRotationY = THREE.MathUtils.lerp(currentRotationY, targetRotationY, damping);
      currentCameraZ = THREE.MathUtils.lerp(currentCameraZ, targetCameraZ, reducedMotion ? 1 : 1 - Math.exp(-dt * 12));
      if (!moving) {
        currentRotationX = targetRotationX;
        currentRotationY = targetRotationY;
        currentCameraZ = targetCameraZ;
      }
      camera.position.z = currentCameraZ;
      camera.updateMatrixWorld();
      globeGroup.rotation.x = currentRotationX;
      globeGroup.rotation.y = currentRotationY;
      globeGroup.updateWorldMatrix(true, false);

      // Process the most recent pointer once per animation frame, including
      // stationary cursors while a selected country rotates into view.
      if (!isDragging && hoverPointer && (hoverDirty || moving)) {
        const profile = getProfileAtPointer(hoverPointer);
        updateHoverProfile(profile);
        canvas.style.cursor = profile ? "pointer" : "grab";
        hoverDirty = false;
      }

      if (selectedGlow) {
        selectedGlow.opacity = 0.25 + (reducedMotion ? 0 : Math.sin(now * 0.0024) * 0.035);
      }
      if (hoverMaterial) {
        hoverMaterial.opacity = THREE.MathUtils.lerp(hoverMaterial.opacity, 0.76, reducedMotion ? 1 : 1 - Math.exp(-dt * 22));
      }
      if (hoverBorderMaterial) {
        hoverBorderMaterial.opacity = THREE.MathUtils.lerp(hoverBorderMaterial.opacity, 1, reducedMotion ? 1 : 1 - Math.exp(-dt * 22));
      }
      for (const animation of connectionAnimations) {
        const elapsed = Math.max(0, now - animation.startedAt);
        const reveal = reducedMotion ? 1 : THREE.MathUtils.smoothstep(elapsed / animation.duration, 0, 1);
        animation.material.uniforms.uReveal.value = reveal >= 1 ? 1.015 : reveal;
        animation.endpoint.opacity = 0.9 * THREE.MathUtils.smoothstep(reveal, 0.9, 1);
        if (animation.pulse && !reducedMotion && elapsed >= animation.duration) {
          animation.material.uniforms.uPulse.value = ((elapsed - animation.duration) / 2300 % 1) * 1.2 - 0.1;
        }
      }
      if (!isMobileViewport && !reducedMotion) {
        stars.rotation.y += dt * 0.0132;
      }
      renderer.render(scene, camera);
      if (moving || connectorDirtyRef.current) {
        updateConnector();
        connectorDirtyRef.current = false;
      }
    };

    resize();
    updateSelectedProfile(selectedProfileId);
    animationFrame = requestAnimationFrame(animate);

    globeApiRef.current = {
      focusProfile: updateSelectedProfile,
      dispose: () => {
        disposed = true;
        cancelAnimationFrame(animationFrame);
        if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(warmTimer);
        else window.clearTimeout(warmTimer);
        resizeObserver.disconnect();
        window.removeEventListener("resize", resize);
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", onPointerUp);
        canvas.removeEventListener("pointercancel", onPointerCancel);
        canvas.removeEventListener("pointerleave", onPointerLeave);
        canvas.removeEventListener("wheel", onWheel);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        disposeGroup(scene);
        cachedGeometries.forEach(geometry => geometry.dispose());
        textures.forEach(texture => texture.dispose());
        renderer.dispose();
      },
    };

    return () => {
      globeApiRef.current?.dispose();
      globeApiRef.current = null;
    };
  }, [countries, cityLights]);

  useEffect(() => {
    globeApiRef.current?.focusProfile(selectedProfileId);
  }, [selectedProfileId]);

  const startInfoCardDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    const card = infoCardRef.current;
    if (!stage || !card) return;

    const stageRect = stage.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const offset = {
      x: event.clientX - cardRect.left,
      y: event.clientY - cardRect.top,
    };

    event.currentTarget.setPointerCapture(event.pointerId);

    const moveCard = (moveEvent: PointerEvent) => {
      const nextX = THREE.MathUtils.clamp(
        moveEvent.clientX - stageRect.left - offset.x,
        12,
        Math.max(12, stageRect.width - cardRect.width - 12)
      );
      const nextY = THREE.MathUtils.clamp(
        moveEvent.clientY - stageRect.top - offset.y,
        12,
        Math.max(12, stageRect.height - cardRect.height - 12)
      );

      setInfoCardPosition({ x: nextX, y: nextY });
    };

    const stopDrag = () => {
      window.removeEventListener("pointermove", moveCard);
      window.removeEventListener("pointerup", stopDrag);
    };

    window.addEventListener("pointermove", moveCard);
    window.addEventListener("pointerup", stopDrag, { once: true });
  };

  return (
    <div className="globe-page">
      {showBootScreen && (
        <div className="world-terminal-loader" role="status" aria-live="polite">
          <div className="world-terminal-window">
            <div className="world-terminal-header">
              <span />
              <span />
              <span />
              <strong>RTSG_WORLD_BOOT</strong>
            </div>
            <div className="world-terminal-body">
              <p className="world-terminal-prefix">root@rtsg:/world$ ./initialize-map</p>
              {TERMINAL_BOOT_LINES.slice(0, bootLineCount).map((line, index) => (
                <p key={line} className={line === "done" ? "world-terminal-done" : undefined}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  {line}
                </p>
              ))}
              <p className="world-terminal-cursor" aria-hidden="true">
                _
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="container relative z-[2] mx-auto max-w-[94rem] py-10 sm:py-14">
        <Link href="/" className="mb-8 inline-flex items-center gap-2 text-sm text-white/54 hover:text-primary">
          <ArrowLeft className="h-4 w-4" />
          Back home
        </Link>

        <div className="mb-8 max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full glass-red px-4 py-1.5 text-xs font-medium text-primary">
            <Globe2 className="h-3.5 w-3.5" />
            RTSG Worldview
          </div>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-foreground sm:text-6xl">
            Interactive world network
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-white/64 sm:text-base">
            Select a country or historical territory to rotate the globe, highlight its position, and open a connected
            information panel.
          </p>
        </div>

        <div className="globe-layout">
          <section className="globe-stage" ref={stageRef}>
            <div className="globe-country-tab">
              <button
                type="button"
                className="globe-country-tab-toggle"
                onClick={() => setCountryListOpen((isOpen) => !isOpen)}
                aria-expanded={countryListOpen}
                aria-controls="globe-country-drawer"
              >
                <span>
                  <Globe2 className="h-4 w-4" />
                  Countries
                </span>
                <small>{selectedProfile?.tag ?? selectedProfile?.iso3s[0] ?? "ALL"}</small>
                <ChevronDown className="h-4 w-4" />
              </button>

              {countryListOpen && (
                <div id="globe-country-drawer" className="globe-country-drawer">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/38" />
                    <input
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-3 pl-10 pr-4 text-sm text-foreground outline-none transition placeholder:text-white/30 focus:border-primary/50 focus:ring-1 focus:ring-primary/30"
                      placeholder="Search countries"
                    />
                  </div>

                  <div className="globe-country-scroll">
                    {filteredProfiles.map((profile) => {
                      const isSelected = profile.id === selectedProfile?.id;

                      return (
                        <button
                          key={profile.id}
                          type="button"
                          onClick={() => {
                            setSelectedProfileId(isSelected ? null : profile.id);
                            setCountryListOpen(false);
                          }}
                          className="globe-country-button"
                          data-selected={isSelected ? "true" : undefined}
                        >
                          <span>
                            <strong>{profile.officialName}</strong>
                            <small>{profile.region} · {profile.alliance}</small>
                          </span>
                          <span>{profile.tag ?? (profile.iso3s.length > 1 ? "GROUP" : profile.iso3s[0])}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="globe-country-drawer-note">
                    Natural Earth 110m countries are loaded locally. Flag overlays are fetched from public image sources.
                  </div>
                </div>
              )}
            </div>

            <canvas ref={canvasRef} className="globe-canvas" aria-label="Interactive 3D globe" />
            <svg className="globe-connector" aria-hidden="true">
              <line ref={connectorLineRef} opacity="0" />
            </svg>
            {selectedProfile && (
              <div
                className="globe-info-card"
                ref={infoCardRef}
                style={
                  infoCardPosition
                    ? {
                        left: infoCardPosition.x,
                        top: infoCardPosition.y,
                        right: "auto",
                      }
                    : undefined
                }
              >
                <div className="globe-info-card-header flex items-start justify-between gap-4" onPointerDown={startInfoCardDrag}>
                  <div>
                    <p className="text-xs uppercase tracking-[0.22em] text-primary">Selected Country</p>
                    <h2 className="mt-2 text-2xl font-bold text-foreground">{selectedProfile.officialName}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedProfileId(null)}
                    onPointerDown={(event) => event.stopPropagation()}
                    className="globe-deselect-button"
                    aria-label="Deselect country"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-white/64">
                  {selectedProfile.description}
                </p>
                <div className="mt-5 space-y-3 text-xs text-white/58">
                  {selectedProfile.researchTitle && selectedProfile.researchUrl && (
                    <div className="globe-info-row globe-info-row-research">
                      <span>Research</span>
                      <a href={selectedProfile.researchUrl} target="_blank" rel="noreferrer">
                        {selectedProfile.researchTitle}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                  <div className="globe-info-row">
                    <span>Population</span>
                    <strong>{selectedProfile.population}</strong>
                  </div>
                  <div className="globe-info-row">
                    <span>Region</span>
                    <strong>{selectedProfile.region}</strong>
                  </div>
                  <div className="globe-info-row">
                    <span>Alliance</span>
                    <strong>{selectedProfile.alliance}</strong>
                  </div>
                  <div className="globe-info-row">
                    <span>Military strength</span>
                    <strong>{selectedProfile.militaryStrength}</strong>
                  </div>
                  <div className="globe-info-row">
                    <span>Ruling party</span>
                    <strong>{selectedProfile.rulingParty}</strong>
                  </div>
                  {selectedProfile.communistParty && (
                    <div className="globe-info-row">
                      <span>Communist party</span>
                      {selectedProfile.communistPartyUrl ? (
                        <a href={selectedProfile.communistPartyUrl} target="_blank" rel="noreferrer">
                          {selectedProfile.communistParty}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <strong>{selectedProfile.communistParty}</strong>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
