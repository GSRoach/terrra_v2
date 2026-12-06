"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { GeoJSONSource, Map as MapLibreMap, MapSourceDataEvent, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  bindCountryInteractions,
  countryIdProperty,
  countryLayerId,
  countrySourceId,
  readCountryFromFeature,
  type Country,
} from "./country-map";
import { createLightingSurface } from "./lib/lighting-surface";
import { SPHERE_DISK_RATIO } from "./lib/globe-lighting";
import { getSubsolarPoint } from "./lib/solar";
import type { AdminDivision, CountryAdminData, CountryIndexEntry, Language } from "./lib/types";

const initialCenter: [number, number] = [20, 20];
const mercatorLatitudeLimit = 85.051129;
const tileSize = 512;
const cameraDistanceRatio = 1.5;
const initialDiameterRatio = 0.88;
const pixelBudget = 1_050_000;
const flatMapZoom = 12;
const RAD = Math.PI / 180;

const WORLD_IMAGERY_TILES =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

const EMPTY_FC: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const ADMIN1_SOURCE_ID = "active-admin1";
const ADMIN1_FILL_LAYER_ID = "active-admin1-fill";
const ADMIN1_LINE_LAYER_ID = "active-admin1-line";
const ADMIN_CITIES_SOURCE_ID = "active-admin-cities";
const ADMIN_CITIES_LAYER_ID = "active-admin-cities-layer";

export type GlobeViewMode = "satellite" | "atlas";

export type GlobeFocusTarget = {
  id: string;
  lon: number;
  lat: number;
  zoom?: number;
  maxZoom?: number;
  bounds?: [number, number, number, number];
  label?: string;
  nonce: number;
};

function latitudeScale(latitude: number) {
  return Math.cos((Math.min(Math.abs(latitude), mercatorLatitudeLimit) * Math.PI) / 180);
}

function zoomForDiameter(diameter: number, height: number) {
  const distance = cameraDistanceRatio * height;
  const screenRadius = diameter / 2;
  const radius = (screenRadius * (screenRadius + Math.hypot(screenRadius, distance))) / distance;
  return Math.log2((radius * 2 * Math.PI) / tileSize);
}

function measureViewport(container: HTMLElement, intro: HTMLElement, footer: HTMLElement, isFullscreen: boolean) {
  const { top: origin, width, height } = container.getBoundingClientRect();
  const gap = Math.max(8, Math.min(24, Math.min(width, height) * 0.04));
  const top = isFullscreen
    ? gap
    : Math.max(0, Math.min(height - 1, intro.getBoundingClientRect().bottom - origin + gap));
  const bottom = isFullscreen
    ? height - gap
    : Math.max(top, Math.min(height, footer.getBoundingClientRect().top - origin - gap));
  const diameter = Math.max(1, Math.min(width - gap * 2, bottom - top));
  return {
    width,
    height,
    diameter,
    padding: { top, bottom: height - bottom, left: 0, right: 0 },
    centerY: (top + bottom) / 2,
    openingZoom: zoomForDiameter(diameter * initialDiameterRatio, Math.max(1, height)),
    pixelRatio: Math.min(window.devicePixelRatio, 1.25, Math.sqrt(pixelBudget / Math.max(1, width * height))),
  };
}

function makeGraticule() {
  const range = (start: number, end: number, step: number) =>
    Array.from({ length: (end - start) / step + 1 }, (_, index) => start + index * step);

  const lines = [
    ...range(-180, 150, 30).map((longitude) =>
      range(-85, 85, 5).map((latitude) => [longitude, latitude]),
    ),
    ...range(-60, 60, 30).map((latitude) =>
      range(-180, 180, 5).map((longitude) => [longitude, latitude]),
    ),
  ];

  return {
    type: "Feature" as const,
    properties: {},
    geometry: { type: "MultiLineString" as const, coordinates: lines },
  };
}

function createEarthStyle(imageryTileSize: 256 | 512 = 512): StyleSpecification {
  return {
    version: 8,
    projection: { type: "globe" },
    sky: {
      "sky-color": "transparent",
      "horizon-color": "transparent",
      "fog-color": "transparent",
      "fog-ground-blend": 0,
      "atmosphere-blend": 0,
    },
    sources: {
      "world-imagery": {
        type: "raster",
        tiles: [WORLD_IMAGERY_TILES],
        tileSize: imageryTileSize,
        maxzoom: 17,
        attribution: "Esri, Maxar, Earthstar Geographics, and the GIS User Community",
      },
      [countrySourceId]: {
        type: "geojson",
        data: "/data/countries-50m.geojson",
        promoteId: countryIdProperty,
        maxzoom: 6,
        tolerance: 0.18,
        buffer: 8,
      },
      cities: {
        type: "geojson",
        data: EMPTY_FC,
        maxzoom: 6,
        buffer: 8,
      },
      graticule: {
        type: "geojson",
        data: makeGraticule(),
        maxzoom: 3,
        buffer: 0,
      },
      [ADMIN1_SOURCE_ID]: {
        type: "geojson",
        data: EMPTY_FC,
        promoteId: "id",
        maxzoom: 7,
        tolerance: 0.16,
        buffer: 8,
      },
      [ADMIN_CITIES_SOURCE_ID]: {
        type: "geojson",
        data: EMPTY_FC,
        maxzoom: 8,
        buffer: 8,
      },
    },
    layers: [
      {
        id: "ocean",
        type: "background",
        paint: { "background-color": "#0b2d47" },
      },
      {
        id: "satellite-imagery",
        type: "raster",
        source: "world-imagery",
        paint: {
          "raster-opacity": 1,
          "raster-fade-duration": 0,
        },
      },
      {
        id: countryLayerId,
        type: "fill",
        source: countrySourceId,
        paint: {
          "fill-color": [
            "case",
            ["boolean", ["feature-state", "selected"], false],
            "#9db8a8",
            "#6b8075",
          ],
          "fill-antialias": false,
        },
      },
      {
        id: "graticule",
        type: "line",
        source: "graticule",
        maxzoom: 5,
        paint: {
          "line-color": "#b4d7e6",
          "line-width": 0.6,
          "line-opacity": 0.1,
        },
      },
      {
        id: "country-boundaries",
        type: "line",
        source: countrySourceId,
        paint: {
          "line-color": "#8cb4c2",
          "line-width": 0.65,
          "line-opacity": 0.42,
        },
      },
      {
        id: ADMIN1_FILL_LAYER_ID,
        type: "fill",
        source: ADMIN1_SOURCE_ID,
        paint: {
          "fill-color": [
            "case",
            ["boolean", ["feature-state", "selected"], false],
            "rgba(244, 220, 164, 0.24)",
            "rgba(0, 0, 0, 0)",
          ],
          "fill-antialias": false,
        },
      },
      {
        id: ADMIN1_LINE_LAYER_ID,
        type: "line",
        source: ADMIN1_SOURCE_ID,
        paint: {
          "line-color": "#d4ecf4",
          "line-width": 0.9,
          "line-opacity": 0.68,
          "line-dasharray": [3, 2],
        },
      },
      {
        id: "city-points",
        type: "circle",
        source: "cities",
        minzoom: 4.5,
        paint: {
          "circle-radius": [
            "case",
            ["==", ["get", "capital"], 1],
            3.2,
            1.8,
          ],
          "circle-color": [
            "case",
            ["==", ["get", "capital"], 1],
            "#f4dca4",
            "#d8e9f0",
          ],
          "circle-opacity": [
            "case",
            ["==", ["get", "capital"], 1],
            0.9,
            0.7,
          ],
        },
      },
      {
        id: ADMIN_CITIES_LAYER_ID,
        type: "circle",
        source: ADMIN_CITIES_SOURCE_ID,
        paint: {
          "circle-radius": [
            "match",
            ["get", "capital"],
            "country",
            4.6,
            "admin1",
            3.6,
            2.4,
          ],
          "circle-color": [
            "match",
            ["get", "capital"],
            "country",
            "#ffd97d",
            "admin1",
            "#fff1c9",
            "#9ee3d4",
          ],
          "circle-stroke-color": "#081420",
          "circle-stroke-width": 0.9,
          "circle-opacity": 0.94,
        },
      },
    ],
  };
}

const globeUiCopy = {
  en: {
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    resetView: "Global view",
    fullscreen: "Fullscreen",
    exitFullscreen: "Exit fullscreen",
    autoSpin: "Auto-rotate",
    dayNight: "Solar day / night",
    imageryMode: "Satellite",
    vectorMode: "Atlas",
    imageryFallback: "External imagery unavailable; switched to local vector atlas.",
    attributionBtn: "© Attribution",
    attributionTitle: "Map & Data Attribution",
    attributionClose: "Close attribution",
    attributionImageryHeading: "Satellite Basemap",
    attributionEsriLabel: "Esri World Imagery (Esri, Maxar, Earthstar Geographics, and the GIS User Community)",
    attributionVectorsHeading: "Vector & Administrative Boundaries",
    attributionNe: "Natural Earth 1:10M (China POV, Public Domain)",
    attributionGb: "geoBoundaries gbOpen ADM1 (CC BY 4.0)",
    attributionDataV: "Alibaba DataV.GeoAtlas (China provincial boundaries, GCJ-02 → WGS84)",
    attributionFlags: "flag-icons 7.x (MIT)",
  },
  zh: {
    zoomIn: "放大",
    zoomOut: "缩小",
    resetView: "返回全球视角",
    fullscreen: "全屏沉浸模式",
    exitFullscreen: "退出全屏",
    autoSpin: "缓慢自转",
    dayNight: "昼夜光照",
    imageryMode: "卫星影像",
    vectorMode: "矢量图鉴",
    imageryFallback: "外部影像服务暂不可用，已切换为本站矢量图鉴",
    attributionBtn: "© 数据来源",
    attributionTitle: "地图与地理数据署名",
    attributionClose: "关闭数据来源",
    attributionImageryHeading: "当前影像底图",
    attributionEsriLabel: "Esri World Imagery（Esri, Maxar, Earthstar Geographics 及 GIS 用户社区）",
    attributionVectorsHeading: "矢量底图与行政边界",
    attributionNe: "Natural Earth 1:10M（中国视角，公有领域）",
    attributionGb: "geoBoundaries gbOpen ADM1（CC BY 4.0）",
    attributionDataV: "阿里云 DataV.GeoAtlas（中国省界，已纠偏至 WGS84）",
    attributionFlags: "flag-icons 7.x（MIT）",
  },
};

type EarthGlobeProps = {
  language: Language;
  label: string;
  instructions: string;
  unavailable: string;
  introRef: RefObject<HTMLDivElement | null>;
  footerRef: RefObject<HTMLElement | null>;
  stageRef: RefObject<HTMLElement | null>;
  selectedCountryId: string | null;
  countryIndexMap: Map<string, CountryIndexEntry>;
  adminData: CountryAdminData | null;
  selectedDivisionId: string | null;
  focusTarget: GlobeFocusTarget | null;
  onCountrySelect: (country: Country | null) => void;
  onDivisionSelect: (division: AdminDivision | null) => void;
  onCityClick?: (lon: number, lat: number, label: string) => void;
  onFullscreenChange?: (fullscreen: boolean) => void;
};

const EarthGlobe = memo(function EarthGlobe({
  language,
  label,
  instructions,
  unavailable,
  introRef,
  footerRef,
  stageRef,
  selectedCountryId,
  countryIndexMap,
  adminData,
  selectedDivisionId,
  focusTarget,
  onCountrySelect,
  onDivisionSelect,
  onCityClick,
  onFullscreenChange,
}: EarthGlobeProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const lightingRef = useRef<HTMLDivElement>(null);
  const stopCameraSpin = useRef<(() => void) | null>(null);
  const tileErrors = useRef(0);
  const hoverTagRef = useRef<HTMLDivElement>(null);
  const pinLabelRef = useRef<HTMLDivElement>(null);
  const globeObjRef = useRef<MapLibreMap | null>(null);
  const viewportRef = useRef<ReturnType<typeof measureViewport> | null>(null);
  const selectionRef = useRef(selectedCountryId);
  const countryIndexRef = useRef(countryIndexMap);
  const countriesRef = useRef<ReturnType<typeof bindCountryInteractions> | null>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [viewMode, setViewMode] = useState<GlobeViewMode>("satellite");
  const [hasImagery, setHasImagery] = useState(false);
  const [imageryFallback, setImageryFallback] = useState(false);
  const [showDayNight, setShowDayNight] = useState(true);
  const [autoSpin, setAutoSpin] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dismissedFocusNonce, setDismissedFocusNonce] = useState<number | null>(null);
  const [attributionOpen, setAttributionOpen] = useState(false);
  const attributionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!attributionOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (attributionRef.current && !attributionRef.current.contains(e.target as Node)) {
        setAttributionOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAttributionOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [attributionOpen]);

  const pinnedLabel = useMemo(
    () =>
      focusTarget?.label && dismissedFocusNonce !== focusTarget.nonce
        ? { text: focusTarget.label, lon: focusTarget.lon, lat: focusTarget.lat }
        : null,
    [focusTarget, dismissedFocusNonce],
  );

  const autoSpinRef = useRef(autoSpin);
  const isFullscreenRef = useRef(isFullscreen);
  const languageRef = useRef(language);
  const pinnedLabelRef = useRef(pinnedLabel);
  const adminDataRef = useRef(adminData);
  const selectedDivisionRef = useRef<string | null>(selectedDivisionId);
  const onDivisionSelectRef = useRef(onDivisionSelect);
  const onCityClickRef = useRef(onCityClick);

  useEffect(() => {
    adminDataRef.current = adminData;
  }, [adminData]);

  useEffect(() => {
    onDivisionSelectRef.current = onDivisionSelect;
  }, [onDivisionSelect]);

  useEffect(() => {
    onCityClickRef.current = onCityClick;
  }, [onCityClick]);

  const appliedBoundary = useRef<string | null>(null);
  const hasAdminCities = useRef(false);

  // Sync on-demand Admin-1 boundaries and city markers onto the map
  useEffect(() => {
    const map = globeObjRef.current;
    if (!map || status !== "ready") return;
    const adminSrc = map.getSource(ADMIN1_SOURCE_ID) as GeoJSONSource | undefined;
    const url = adminData?.boundaryUrl ?? null;
    if (adminSrc && appliedBoundary.current !== url) {
      appliedBoundary.current = url;
      void adminSrc.setData(url ?? EMPTY_FC);
    }
  }, [adminData, status]);

  // Sync selected division highlight and show focused cities (selected division's cities or country capitals/provincial capitals)
  useEffect(() => {
    const map = globeObjRef.current;
    const prevId = selectedDivisionRef.current;
    selectedDivisionRef.current = selectedDivisionId;
    if (!map || status !== "ready") return;

    if (prevId && prevId !== selectedDivisionId) {
      map.removeFeatureState({ source: ADMIN1_SOURCE_ID, id: prevId }, "selected");
    }
    if (selectedDivisionId) {
      map.setFeatureState({ source: ADMIN1_SOURCE_ID, id: selectedDivisionId }, { selected: true });
    }

    const citySrc = map.getSource(ADMIN_CITIES_SOURCE_ID) as GeoJSONSource | undefined;
    if (!citySrc) return;
    if (!adminData) {
      if (hasAdminCities.current) void citySrc.setData(EMPTY_FC);
      hasAdminCities.current = false;
      return;
    }

    const activeDiv = selectedDivisionId
      ? adminData.divisions.find((d) => d.id === selectedDivisionId)
      : null;

    const cityList = activeDiv
      ? activeDiv.cities
      : adminData.divisions.flatMap((d) =>
          d.cities.filter((c) => c.capital === "country" || c.capital === "admin1").slice(0, 2),
        );

    hasAdminCities.current = cityList.length > 0;
    void citySrc.setData({
      type: "FeatureCollection",
      features: cityList.map((c, idx) => ({
        type: "Feature",
        id: idx,
        properties: {
          name_en: c.nameEn,
          name_zh: c.nameZh ?? c.nameEn,
          capital: c.capital ?? "city",
        },
        geometry: {
          type: "Point",
          coordinates: [c.lon, c.lat],
        },
      })),
    });
  }, [adminData, selectedDivisionId, status]);

  useEffect(() => {
    countryIndexRef.current = countryIndexMap;
  }, [countryIndexMap]);

  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  useEffect(() => {
    autoSpinRef.current = autoSpin;
  }, [autoSpin]);

  useEffect(() => {
    pinnedLabelRef.current = pinnedLabel;
  }, [pinnedLabel]);

  useEffect(() => {
    selectionRef.current = selectedCountryId;
    countriesRef.current?.select(selectedCountryId);
  }, [selectedCountryId]);

  const stopSpin = useCallback(() => {
    if (autoSpinRef.current) {
      autoSpinRef.current = false;
      stopCameraSpin.current?.();
      setAutoSpin(false);
    }
  }, []);

  useEffect(() => {
    const map = globeObjRef.current;
    if (!map || status !== "ready") return;
    const useSatellite = viewMode === "satellite" && !imageryFallback;
    if (map.getLayer("satellite-imagery")) {
      map.setLayoutProperty("satellite-imagery", "visibility", useSatellite ? "visible" : "none");
    }
    if (map.getLayer(countryLayerId)) {
      map.setPaintProperty(countryLayerId, "fill-color", useSatellite && hasImagery
        ? [
            "case",
            ["boolean", ["feature-state", "selected"], false],
            "rgba(143, 209, 184, 0.28)",
            "rgba(0, 0, 0, 0)",
          ]
        : [
            "case",
            ["boolean", ["feature-state", "selected"], false],
            "#9db8a8",
            "#6b8075",
          ]);
    }
  }, [viewMode, imageryFallback, hasImagery, status]);

  // Refresh solar lighting parameters on toggle or every minute
  useEffect(() => {
    const map = globeObjRef.current;
    if (map && status === "ready") {
      map.triggerRepaint();
    }
  }, [showDayNight, status]);

  const showDayNightRef = useRef(showDayNight);
  const focusTargetRef = useRef(focusTarget);

  useEffect(() => {
    showDayNightRef.current = showDayNight;
  }, [showDayNight]);

  useEffect(() => {
    focusTargetRef.current = focusTarget;
  }, [focusTarget]);

  useEffect(() => {
    const map = globeObjRef.current;
    const vp = viewportRef.current;
    if (!map || !focusTarget || status !== "ready") return;
    stopSpin();

    const padding = vp?.padding ?? { top: 40, bottom: 40, left: 0, right: 0 };
    if (focusTarget.bounds) {
      const [w, s, e, n] = focusTarget.bounds;
      map.fitBounds(
        [
          [w, s],
          [e, n],
        ],
        { padding, maxZoom: focusTarget.maxZoom ?? 6.2, duration: 950 },
      );
    } else {
      map.flyTo({
        center: [focusTarget.lon, focusTarget.lat],
        zoom: focusTarget.zoom ?? 4.6,
        padding,
        duration: 950,
        essential: true,
      });
    }
  }, [focusTarget, status, stopSpin]);

  useEffect(() => {
    if (!autoSpin || status !== "ready") return;
    const map = globeObjRef.current;
    if (!map) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let running = false;
    let nextFrame = 0;
    const advance = () => {
      if (!autoSpinRef.current || document.hidden || motion.matches) return;
      const { lng, lat } = map.getCenter();
      running = true;
      // MapLibre advances the camera on its own render clock.
      map.easeTo({ center: [lng + 4.5, lat], duration: 1000, easing: t => t }, { terraSpin: true });
    };
    const pause = () => {
      cancelAnimationFrame(nextFrame);
      if (running) {
        running = false;
        map.stop();
      }
    };
    const ended = (event: object) => {
      if (!running || !("terraSpin" in event)) return;
      running = false;
      nextFrame = requestAnimationFrame(advance);
    };
    const sync = () => {
      pause();
      advance();
    };
    const canvas = map.getCanvas();
    canvas.addEventListener("pointerdown", stopSpin, true);
    canvas.addEventListener("wheel", stopSpin, { capture: true, passive: true });
    canvas.addEventListener("keydown", stopSpin, true);
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    map.on("moveend", ended);
    stopCameraSpin.current = pause;
    advance();
    return () => {
      stopCameraSpin.current = null;
      map.off("moveend", ended);
      canvas.removeEventListener("pointerdown", stopSpin, true);
      canvas.removeEventListener("wheel", stopSpin, true);
      canvas.removeEventListener("keydown", stopSpin, true);
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
      pause();
    };
  }, [autoSpin, status, stopSpin]);

  useEffect(() => {
    const handleFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      isFullscreenRef.current = active;
      setIsFullscreen(active);
      onFullscreenChange?.(active);
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, [onFullscreenChange]);

  useEffect(() => {
    const container = mapRef.current;
    const lighting = lightingRef.current;
    const intro = introRef.current;
    const footer = footerRef.current;
    if (!container || !lighting || !intro || !footer) return;

    let disposed = false;
    let map: MapLibreMap | undefined;
    let observer: ResizeObserver | undefined;

    let lightingRenderer: ReturnType<typeof createLightingSurface> | undefined;
    let solarTimer: number | undefined;
    let refreshSolar: (() => void) | undefined;

    async function start() {
      const {
        Map,
        getVersion,
        setMaxParallelImageRequests,
        setWorkerCount,
        setWorkerUrl,
      } = await import("maplibre-gl");
      if (disposed || !container || !lighting || !intro || !footer) return;

      setWorkerUrl(`/maplibre-worker.mjs?v=${getVersion()}`);
      setWorkerCount(Math.min(2, navigator.hardwareConcurrency || 1));
      setMaxParallelImageRequests(12);
      let viewport = measureViewport(container, intro, footer, isFullscreenRef.current);
      viewportRef.current = viewport;

      const params = new URLSearchParams(window.location.search);
      const imageryTileSize: 256 | 512 = params.get("tileSize") === "256" ? 256 : 512;
      const initialZoomParam = Number(params.get("z"));
      const initialLonParam = Number(params.get("lon"));
      const initialLatParam = Number(params.get("lat"));
      const hasCustomCenter = Number.isFinite(initialLonParam) && Number.isFinite(initialLatParam) && params.has("lon") && params.has("lat");
      const startCenter: [number, number] = hasCustomCenter ? [initialLonParam, initialLatParam] : initialCenter;
      const startZoom =
        params.has("z") && Number.isFinite(initialZoomParam)
          ? Math.max(0.4, Math.min(17, initialZoomParam))
          : viewport.openingZoom + Math.log2(latitudeScale(startCenter[1]));

      const globe = new Map({
        container,
        style: createEarthStyle(imageryTileSize),
        center: startCenter,
        zoom: startZoom,
        minZoom: 0.4,
        maxZoom: 17,
        zoomSnap: 0,
        minPitch: 0,
        maxPitch: 0,
        clickTolerance: 2,
        dragPan: { deceleration: 5200, maxSpeed: 1000 },
        dragRotate: false,
        scrollZoom: true,
        doubleClickZoom: false,
        trackResize: false,
        attributionControl: false,
        fadeDuration: 0,
        refreshExpiredTiles: false,
        renderWorldCopies: false,
        crossSourceCollisions: false,
        collectResourceTiming: false,
        validateStyle: false,
        cancelPendingTileRequestsWhileZooming: true,
        maxTileCacheZoomLevels: 10,
        zoomLevelsToOverscale: 14,
        pixelRatio: viewport.pixelRatio,
        canvasContextAttributes: { antialias: true, powerPreference: "high-performance" },
      });
      map = globe;
      lightingRenderer = createLightingSurface(lighting);
      appliedBoundary.current = null;
      hasAdminCities.current = false;
      const loadCitiesWhenVisible = () => {
        if (globe.getZoom() < 4) return;
        const cities = globe.getSource<GeoJSONSource>("cities");
        if (!cities) return;
        globe.off("zoom", loadCitiesWhenVisible);
        void cities.setData("/data/cities.geojson");
      };
      globe.on("zoom", loadCitiesWhenVisible);
      globe.once("style.load", loadCitiesWhenVisible);
      globeObjRef.current = globe;
      globe.jumpTo({ padding: viewport.padding });
      globe.touchZoomRotate.disableRotation();
      globe.scrollZoom.setWheelZoomRate(1 / 260);
      globe.scrollZoom.setZoomRate(1 / 95);

      globe.on("dragstart", stopSpin);
      globe.on("zoomstart", stopSpin);

      globe.on("dblclick", (event) => {
        event.preventDefault();
        stopSpin();
        if (!event.originalEvent.shiftKey && adminDataRef.current) {
          const divHit = globe.queryRenderedFeatures(event.point, { layers: [ADMIN1_FILL_LAYER_ID] })[0];
          const divId = typeof divHit?.id === "string" ? divHit.id : undefined;
          const div = divId ? adminDataRef.current.divisions.find((d) => d.id === divId) : undefined;
          if (div) {
            onDivisionSelectRef.current(div);
            return;
          }
        }
        const feature = countriesRef.current?.getCountryAt(event.point);
        if (feature && !event.originalEvent.shiftKey) {
          const country = readCountryFromFeature(feature);
          const meta = country ? countryIndexRef.current.get(country.id) : undefined;
          if (country && meta?.bounds) {
            countriesRef.current?.select(country.id);
            onCountrySelect(country);
            const [w, s, e, n] = meta.bounds;
            globe.fitBounds(
              [
                [w, s],
                [e, n],
              ],
              { padding: viewport.padding, maxZoom: 6.0, duration: 750 },
            );
            return;
          }
        }
        const step = event.originalEvent.shiftKey ? -1 : 1.25;
        queueMicrotask(() => {
          if (disposed) return;
          const zoom = globe.getZoom();
          globe.zoomTo(Math.max(globe.getMinZoom(), Math.min(globe.getMaxZoom(), zoom + step)), {
            duration: 240,
            around: Math.min(zoom, zoom + step) > flatMapZoom ? event.lngLat : undefined,
          });
        });
      });

      // Click on an active city marker or on a province/state within the selected country
      globe.on("click", (event) => {
        if (globe.isMoving() || globe.isZooming()) return;
        const cityHit = globe.queryRenderedFeatures(event.point, { layers: [ADMIN_CITIES_LAYER_ID] })[0];
        if (cityHit && cityHit.geometry.type === "Point") {
          const [lon, lat] = cityHit.geometry.coordinates as [number, number];
          const props = cityHit.properties as { name_en?: string; name_zh?: string };
          const cityLabel =
            languageRef.current === "zh"
              ? props.name_zh ?? props.name_en ?? ""
              : props.name_en ?? props.name_zh ?? "";
          if (cityLabel && onCityClickRef.current) {
            stopSpin();
            onCityClickRef.current(lon, lat, cityLabel);
          }
          return;
        }
        const activeAdmin = adminDataRef.current;
        if (activeAdmin) {
          const divHit = globe.queryRenderedFeatures(event.point, { layers: [ADMIN1_FILL_LAYER_ID] })[0];
          const divId = typeof divHit?.id === "string" ? divHit.id : undefined;
          if (divId) {
            const div = activeAdmin.divisions.find((d) => d.id === divId);
            if (div) {
              stopSpin();
              onDivisionSelectRef.current(div);
            }
          }
        }
      });

      let lightingViewport: typeof viewport | undefined;
      let previousZoom: number | undefined;
      let previousLatitude: number | undefined;
      let previousLongitude: number | undefined;
      let previousPin: typeof pinnedLabelRef.current | undefined;
      let previousDayNight: boolean | undefined;
      let renderedSunLat: number | undefined;
      let renderedSunLon: number | undefined;
      let renderedDayNight: boolean | undefined;
      let previousScale = -1;
      let previousOpacity = -1;
      let cachedSun = getSubsolarPoint();
      let sunChanged = false;
      refreshSolar = () => {
        if (document.hidden || !showDayNightRef.current) return;
        cachedSun = getSubsolarPoint();
        sunChanged = true;
        previousDayNight = undefined;
        updateLightingAndLabels();
      };

      const updateLightingAndLabels = () => {
        if (!viewport.width || !viewport.height) return;
        const zoom = globe.getZoom();
        const center = globe.getCenter();
        const latitude = center.lat;
        const longitude = center.lng;

        const activePin = pinnedLabelRef.current;
        const dayNightOn = showDayNightRef.current;
        if (
          lightingViewport === viewport &&
          previousZoom === zoom &&
          previousLatitude === latitude &&
          previousLongitude === longitude &&
          previousDayNight === dayNightOn && previousPin === activePin
        ) {
          return;
        }
        previousPin = activePin;
        const pinEl = pinLabelRef.current;
        if (pinEl) {
          if (activePin) {
            const pt = globe.project([activePin.lon, activePin.lat]);
            if (pt.x >= 0 && pt.x <= viewport.width && pt.y >= 0 && pt.y <= viewport.height) {
              pinEl.style.transform = `translate3d(${pt.x}px, ${pt.y}px, 0) translate(-50%, -135%)`;
              pinEl.hidden = false;
            } else {
              pinEl.hidden = true;
            }
          } else {
            pinEl.hidden = true;
          }
        }

        if (lightingViewport !== viewport) {
          lighting.style.setProperty("--earth-center-y", `${viewport.centerY}px`);
          lighting.style.setProperty(
            "--earth-lighting-size",
            `${(viewport.diameter / SPHERE_DISK_RATIO).toFixed(2)}px`,
          );
          lightingViewport = viewport;
        }
        previousZoom = zoom;
        previousLatitude = latitude;
        previousLongitude = longitude;
        previousDayNight = dayNightOn;

        const radius = (tileSize * 2 ** zoom) / (2 * Math.PI * latitudeScale(latitude));
        const distance = viewport.height * cameraDistanceRatio;
        const diameter = (2 * distance * radius) / Math.sqrt(distance ** 2 + 2 * distance * radius);
        const coverage = diameter / Math.min(viewport.width, viewport.height);
        const opacity = Math.max(0, Math.min(1, (1.14 - coverage) / 0.22));
        if (opacity === 0) {
          if (!lighting.hidden) lighting.hidden = true;
          return;
        }
        if (lighting.hidden) lighting.hidden = false;
        if (Math.abs(opacity - previousOpacity) >= 0.005) {
          lighting.style.opacity = String(opacity);
          previousOpacity = opacity;
        }
        const scale = diameter / viewport.diameter;
        if (Math.abs(scale - previousScale) >= 0.002) {
          lighting.style.transform = `translate3d(-50%, -50%, 0) scale(${scale.toFixed(4)})`;
          previousScale = scale;
        }

        // Spherical day/night terminator via N·L dot product + gradient twilight & limb atmosphere
        if (lightingRenderer) {
          const angleChanged = renderedDayNight !== dayNightOn ||
            (dayNightOn && (sunChanged || renderedSunLat === undefined || renderedSunLon === undefined ||
              Math.abs(latitude - renderedSunLat) >= 0.2 || Math.abs(longitude - renderedSunLon) >= 0.2));

          if (angleChanged) {
            if (dayNightOn && renderedDayNight === false) cachedSun = getSubsolarPoint();
            sunChanged = false;
            renderedDayNight = dayNightOn;
            renderedSunLat = latitude;
            renderedSunLon = longitude;

            const dLon = (cachedSun.lon - longitude) * RAD;
            const sunLat = cachedSun.lat * RAD;
            const camLat = latitude * RAD;
            const sx = Math.cos(sunLat) * Math.sin(dLon);
            const syNorth =
              Math.cos(camLat) * Math.sin(sunLat) - Math.sin(camLat) * Math.cos(sunLat) * Math.cos(dLon);
            const sz =
              Math.sin(camLat) * Math.sin(sunLat) + Math.cos(camLat) * Math.cos(sunLat) * Math.cos(dLon);

            lightingRenderer.render(sx, syNorth, sz, dayNightOn);
          }
        }
      };

      globe.on("render", updateLightingAndLabels);
      solarTimer = window.setInterval(refreshSolar, 60_000);
      document.addEventListener("visibilitychange", refreshSolar);

      let loaded = false;
      let loadFailed = false;
      const ready = () => {
        if (loaded || loadFailed || disposed) return;
        loaded = true;
        if (globe.getProjection()?.type !== "globe") {
          console.error("TERRA globe projection did not initialize");
          setStatus("unavailable");
          return;
        }
        setStatus("ready");
        const countries = bindCountryInteractions(
          globe,
          (country) => {
            stopSpin();
            if (country && focusTargetRef.current) setDismissedFocusNonce(focusTargetRef.current.nonce);
            onCountrySelect(country);
          },
          () => globe.isZooming() || (globe.isMoving() && !autoSpinRef.current),
          (hovered, point) => {
            const el = hoverTagRef.current;
            if (!el) return;
            if (!hovered || !point) {
              el.hidden = true;
              return;
            }
            let labelText =
              languageRef.current === "zh"
                ? hovered.nameZh ?? hovered.nameEn ?? hovered.admin
                : hovered.nameEn ?? hovered.admin ?? hovered.nameZh;

            // If hovering inside the currently selected country with loaded Admin-1 boundaries, show Province/State
            if (adminDataRef.current && hovered.id === adminDataRef.current.countryId) {
              const divHit = globe.queryRenderedFeatures([point.x, point.y], {
                layers: [ADMIN1_FILL_LAYER_ID],
              })[0];
              if (divHit?.properties) {
                const dp = divHit.properties as { name_en?: string; name_zh?: string };
                const divName =
                  languageRef.current === "zh" ? dp.name_zh ?? dp.name_en : dp.name_en ?? dp.name_zh;
                if (divName && labelText) {
                  labelText = `${labelText} · ${divName}`;
                }
              }
            }

            if (labelText) {
              el.textContent = labelText;
              el.style.transform = `translate3d(${point.x}px, ${point.y}px, 0) translate(12px, -28px)`;
              el.hidden = false;
            } else {
              el.hidden = true;
            }
          },
        );
        countriesRef.current = countries;
        countries.select(selectionRef.current);
      };
      let sawCountryTile = false;
      let sawImageryTile = false;
      let imageryReady = false;
      const onInitialTile = (event: MapSourceDataEvent) => {
        if (event.sourceId === countrySourceId && !loaded) {
          sawCountryTile ||= event.tile?.state === "loaded";
          if (sawCountryTile && event.isSourceLoaded) globe.once("render", ready);
        }
        if (event.sourceId === "world-imagery" && !imageryReady) {
          sawImageryTile ||= event.tile?.state === "loaded";
          if (sawImageryTile && event.isSourceLoaded) {
            imageryReady = true;
            setHasImagery(true);
          }
        }
        if (loaded && imageryReady) globe.off("sourcedata", onInitialTile);
      };
      globe.on("sourcedata", onInitialTile);
      globe.once("load", ready);

      globe.on("error", (err) => {
        const sourceId = (err as { sourceId?: string }).sourceId;
        if (sourceId === "world-imagery") {
          tileErrors.current += 1;
          if (tileErrors.current === 5) {
            setImageryFallback(true);
          }
          return;
        }
        console.error("TERRA MapLibre error:", err);
        if (!loaded) {
          loadFailed = true;
          setStatus("unavailable");
        }
      });

      globe.on("webglcontextlost", () => {
        countriesRef.current?.suspend();
        setStatus("unavailable");
      });
      globe.on("webglcontextrestored", () => {
        if (!loadFailed) {
          globe.once("idle", () => {
            countriesRef.current?.resume();
            setStatus("ready");
          });
        }
      });

      observer = new ResizeObserver(() => {
        const next = measureViewport(container, intro, footer, isFullscreenRef.current);
        if (!next.width || !next.height) return;
        const sizeChanged = next.width !== viewport.width || next.height !== viewport.height;
        if (!sizeChanged && next.centerY === viewport.centerY && next.diameter === viewport.diameter) return;
        const zoom = globe.getZoom() + (lighting.hidden ? 0 : next.openingZoom - viewport.openingZoom);
        const pixelRatioChanged = Math.abs(next.pixelRatio - globe.getPixelRatio()) > 0.01;
        viewport = next;
        viewportRef.current = next;
        if (pixelRatioChanged) globe.setPixelRatio(next.pixelRatio);
        else if (sizeChanged) globe.resize();
        globe.jumpTo({ zoom, padding: next.padding });
      });
      observer.observe(container);
      observer.observe(intro);
      observer.observe(footer);
    }

    void start().catch((error: unknown) => {
      if (disposed) return;
      console.error("Unable to initialize the TERRA globe", error);
      setStatus("unavailable");
    });

    return () => {
      disposed = true;
      observer?.disconnect();
      window.clearInterval(solarTimer);
      if (refreshSolar) document.removeEventListener("visibilitychange", refreshSolar);
      lightingRenderer?.remove();
      countriesRef.current?.remove();
      countriesRef.current = null;
      globeObjRef.current = null;
      map?.remove();
    };
  }, [introRef, footerRef, onCountrySelect, stopSpin]);

  const handleZoomBy = (delta: number) => {
    const map = globeObjRef.current;
    if (!map) return;
    stopSpin();
    const target = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), map.getZoom() + delta));
    map.easeTo({ zoom: target, duration: 280 });
  };

  const handleResetView = () => {
    const map = globeObjRef.current;
    const vp = viewportRef.current;
    if (!map || !vp) return;
    stopSpin();
    if (focusTargetRef.current) setDismissedFocusNonce(focusTargetRef.current.nonce);
    map.flyTo({
      center: initialCenter,
      zoom: vp.openingZoom + Math.log2(latitudeScale(initialCenter[1])),
      padding: vp.padding,
      duration: 850,
      essential: true,
    });
  };

  const handleToggleFullscreen = async () => {
    const target = stageRef.current?.closest(".terra-home") ?? document.documentElement;
    try {
      if (!document.fullscreenElement) {
        await target.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if fullscreen is blocked by browser policy
    }
  };

  const ui = globeUiCopy[language];
  const isSatelliteActive = viewMode === "satellite" && !imageryFallback;

  return (
    <div
      className="earth-scene"
      data-earth-engine="maplibre"
      data-earth-status={status}
      data-view-mode={isSatelliteActive ? "satellite" : "atlas"}
      data-imagery-fallback={imageryFallback}
      role="region"
      aria-label={label}
      aria-describedby="terra-globe-instructions"
    >
      <span id="terra-globe-instructions" className="sr-only">
        {instructions}
      </span>
      <div className="earth-viewport">
        <div className="earth-map" ref={mapRef} />
      </div>
      <div className="earth-lighting" ref={lightingRef} aria-hidden="true" />

      <div className="earth-hover-tag" ref={hoverTagRef} hidden aria-hidden="true" />

      <div className="earth-pin-label" ref={pinLabelRef} hidden={!pinnedLabel}>
        <span className="earth-pin-dot" aria-hidden="true" />
        <span>{pinnedLabel?.text ?? ""}</span>
      </div>

      {imageryFallback && viewMode === "satellite" && (
        <div className="earth-notice" role="status">
          {ui.imageryFallback}
        </div>
      )}

      {status === "ready" && (
        <div className="earth-controls" role="toolbar" aria-label={label}>
          <div className="earth-control-group">
            <button
              type="button"
              className="earth-ctrl-btn"
              onClick={() => handleZoomBy(1.1)}
              aria-label={ui.zoomIn}
              title={ui.zoomIn}
            >
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              className="earth-ctrl-btn"
              onClick={() => handleZoomBy(-1.1)}
              aria-label={ui.zoomOut}
              title={ui.zoomOut}
            >
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M4 10h12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
            <button
              type="button"
              className="earth-ctrl-btn"
              onClick={handleResetView}
              aria-label={ui.resetView}
              title={ui.resetView}
            >
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <circle cx="10" cy="10" r="6.5" stroke="currentColor" strokeWidth="1.4" />
                <path d="M3.8 10h12.4M10 3.5c2 2 2 11 0 13M10 3.5c-2 2-2 11 0 13" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </button>
          </div>

          <div className="earth-control-group">
            <button
              type="button"
              className="earth-ctrl-btn"
              aria-pressed={autoSpin}
              onClick={() => setAutoSpin((v) => !v)}
              aria-label={ui.autoSpin}
              title={ui.autoSpin}
            >
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M16 10a6 6 0 1 1-1.76-4.24" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                <path d="M16 3.5v3h-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <button
              type="button"
              className="earth-ctrl-btn"
              aria-pressed={showDayNight}
              onClick={() => setShowDayNight((v) => !v)}
              aria-label={ui.dayNight}
              title={ui.dayNight}
            >
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <circle cx="10" cy="10" r="6" stroke="currentColor" strokeWidth="1.4" />
                <path d="M10 4a6 6 0 0 0 0 12V4Z" fill="currentColor" opacity="0.8" />
              </svg>
            </button>
            <button
              type="button"
              className="earth-ctrl-btn earth-ctrl-pill"
              aria-pressed={viewMode === "satellite" && !imageryFallback}
              onClick={() => {
                tileErrors.current = 0;
                setViewMode(viewMode === "satellite" && !imageryFallback ? "atlas" : "satellite");
                setImageryFallback(false);
              }}
              title={viewMode === "satellite" && !imageryFallback ? ui.vectorMode : ui.imageryMode}
            >
              {viewMode === "satellite" && !imageryFallback ? ui.imageryMode : ui.vectorMode}
            </button>
            <button
              type="button"
              className="earth-ctrl-btn"
              aria-pressed={isFullscreen}
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? ui.exitFullscreen : ui.fullscreen}
              title={isFullscreen ? ui.exitFullscreen : ui.fullscreen}
            >
              {isFullscreen ? (
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M7.5 3.5v4h-4M12.5 3.5v4h4M7.5 16.5v-4h-4M12.5 16.5v-4h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          </div>
        </div>
      )}

      {status === "ready" && (
        <div className="earth-attribution-wrap" ref={attributionRef}>
          <button
            type="button"
            className="earth-attribution-btn"
            aria-expanded={attributionOpen}
            aria-controls="terra-attribution-popover"
            onClick={() => setAttributionOpen((v) => !v)}
          >
            {ui.attributionBtn}
          </button>
          {attributionOpen && (
            <div
              id="terra-attribution-popover"
              className="earth-attribution-popover"
              role="dialog"
              aria-label={ui.attributionTitle}
            >
              <div className="earth-attribution-head">
                <strong>{ui.attributionTitle}</strong>
                <button
                  type="button"
                  className="earth-attribution-close"
                  aria-label={ui.attributionClose}
                  onClick={() => setAttributionOpen(false)}
                >
                  ×
                </button>
              </div>
              {isSatelliteActive && (
                <div className="earth-attribution-group">
                  <span>{ui.attributionImageryHeading}</span>
                  <a
                    href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {ui.attributionEsriLabel}
                  </a>
                </div>
              )}
              <div className="earth-attribution-group">
                <span>{ui.attributionVectorsHeading}</span>
                <ul>
                  <li>
                    <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">
                      {ui.attributionNe}
                    </a>
                  </li>
                  <li>
                    <a href="https://www.geoboundaries.org/" target="_blank" rel="noreferrer">
                      {ui.attributionGb}
                    </a>
                  </li>
                  <li>
                    <a
                      href="https://datav.aliyun.com/portal/school/atlas/area_selector"
                      target="_blank"
                      rel="noreferrer"
                    >
                      {ui.attributionDataV}
                    </a>
                  </li>
                  <li>
                    <a href="https://github.com/lipis/flag-icons" target="_blank" rel="noreferrer">
                      {ui.attributionFlags}
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          )}
        </div>
      )}

      {status === "unavailable" && (
        <p className="earth-unavailable" role="status">
          {unavailable}
        </p>
      )}
    </div>
  );
});

export default EarthGlobe;
