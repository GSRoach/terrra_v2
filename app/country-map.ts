import type { Map as MapLibreMap, MapGeoJSONFeature, MapMouseEvent, Point } from "maplibre-gl";

export const countrySourceId = "countries";
export const countryLayerId = "land";
export const countryIdProperty = "adm0_a3";

export type Country = {
  id: string;
  admin?: string;
  nameEn?: string;
  nameZh?: string;
  iso2?: string;
  iso3?: string;
  continent?: string;
  region?: string;
  subregion?: string;
  population?: number;
  populationYear?: number;
};

export function readCountryFromFeature(feature: MapGeoJSONFeature): Country | null {
  if (typeof feature.id !== "string") return null;
  const fields = feature.properties;
  const text = (key: string) => {
    const value = fields[key];
    return typeof value === "string" && value.length > 0 ? value : undefined;
  };
  const number = (key: string) => {
    const value = fields[key];
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
  };
  return {
    id: feature.id,
    admin: text("admin"),
    nameEn: text("name_en"),
    nameZh: text("name_zh"),
    iso2: text("iso_a2"),
    iso3: text("iso_a3"),
    continent: text("continent"),
    region: text("region_un"),
    subregion: text("subregion"),
    population: number("pop_est"),
    populationYear: number("pop_year"),
  };
}

export function bindCountryInteractions(
  map: MapLibreMap,
  onSelectionChange: (country: Country | null) => void,
  cameraBlocksPicking: () => boolean,
  onCountryHover?: (country: Country | null, point?: { x: number; y: number }) => void,
) {
  const canvas = map.getCanvas();
  let hoveredId: string | null = null;
  let selectedId: string | null = null;
  let pendingPoint: Point | undefined;
  let frame: number | undefined;
  let suspended = false;

  const getCountryAt = (point: Point) =>
    map.queryRenderedFeatures(point, { layers: [countryLayerId] })[0];

  function setHighlight(state: "hover" | "selected", previous: string | null, next: string | null) {
    if (previous === next || suspended) return;
    if (previous) map.removeFeatureState({ source: countrySourceId, id: previous }, state);
    if (next) map.setFeatureState({ source: countrySourceId, id: next }, { [state]: true });
  }

  function select(id: string | null) {
    setHighlight("selected", selectedId, id);
    selectedId = id;
  }

  function hover(id: string | null, feature?: MapGeoJSONFeature, point?: Point) {
    if (hoveredId !== id) {
      hoveredId = id;
      canvas.style.cursor = id ? "pointer" : "";
    }
    if (onCountryHover) {
      if (id && feature && point) {
        onCountryHover(readCountryFromFeature(feature), { x: point.x, y: point.y });
      } else {
        onCountryHover(null);
      }
    }
  }

  let hoverTimer: number | undefined;

  function clearHover() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    if (hoverTimer !== undefined) window.clearTimeout(hoverTimer);
    frame = undefined;
    hoverTimer = undefined;
    pendingPoint = undefined;
    hover(null);
  }

  const isMoving = () => suspended || cameraBlocksPicking();

  function pickHover() {
    frame = undefined;
    const point = pendingPoint;
    pendingPoint = undefined;
    if (!point || isMoving()) {
      hover(null);
      return;
    }
    const feature = getCountryAt(point);
    hover(typeof feature?.id === "string" ? feature.id : null, feature, point);
  }

  function handleMouseMove(event: MapMouseEvent) {
    if (event.originalEvent.buttons !== 0 || isMoving()) {
      clearHover();
      return;
    }
    pendingPoint = event.point;
    if (hoverTimer !== undefined) window.clearTimeout(hoverTimer);
    hoverTimer = window.setTimeout(() => {
      hoverTimer = undefined;
      if (frame === undefined) frame = requestAnimationFrame(pickHover);
    }, 55);
  }

  function handleClick(event: MapMouseEvent) {
    if (isMoving()) return;
    const feature = getCountryAt(event.point);
    const next = feature ? readCountryFromFeature(feature) : null;
    if ((next?.id ?? null) === selectedId) return;
    select(next?.id ?? null);
    onSelectionChange(next);
  }

  map.on("mousemove", handleMouseMove);
  map.on("mouseout", clearHover);
  map.on("dragstart", clearHover);
  map.on("zoomstart", clearHover);
  map.on("click", handleClick);

  return {
    select,
    getCountryAt,
    suspend() {
      suspended = true;
      clearHover();
    },
    resume() {
      suspended = false;
      if (selectedId) map.setFeatureState({ source: countrySourceId, id: selectedId }, { selected: true });
    },
    remove() {
      suspended = true;
      clearHover();
      map.off("mousemove", handleMouseMove);
      map.off("mouseout", clearHover);
      map.off("dragstart", clearHover);
      map.off("zoomstart", clearHover);
      map.off("click", handleClick);
    },
  };
}
