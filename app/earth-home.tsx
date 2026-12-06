"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import EarthGlobe, { type GlobeFocusTarget } from "./earth-globe";
import GlobalSearch, { type SearchSelection } from "./components/global-search";
import type { AdminPanelStatus } from "./country-panel";
import type { Country } from "./country-map";
import { clearCountryAdminCache, loadCountryAdmin } from "./lib/admin-data";
import { loadCountriesIndex } from "./lib/countries-data";
import { findCuratedPlaceById } from "./lib/places-data";
import type {
  AdminDivision,
  CountryAdminData,
  CountryIndexEntry,
  Language,
  NavSection,
  Place,
} from "./lib/types";

const CountryPanel = dynamic(() => import("./country-panel"));
const ExploreDrawer = dynamic(() => import("./components/explore-views"));
const PlaceDetailCard = dynamic(() => import("./components/place-detail-card"));
const UserNotesSection = dynamic(() => import("./components/user-notes-section"), { ssr: false });

const VALID_VIEWS = new Set<NavSection>(["explore", "discover", "atlas", "about"]);

const copy = {
  en: {
    title: "The world is waiting.",
    description: "A living atlas of places worth discovering.",
    earth: "Interactive 3D globe",
    earthInstructions:
      "Drag to rotate, scroll or double-click to zoom. Click a country to explore its provinces and cities. Keyboard: arrow keys to move, plus or minus to zoom.",
    earthUnavailable: "The globe could not load. Try refreshing in a browser with WebGL enabled.",
    navigation: "Main navigation",
    language: "Language",
    nav: {
      explore: "EXPLORE",
      discover: "DISCOVER",
      atlas: "ATLAS",
      about: "ABOUT",
    },
  },
  zh: {
    title: "世界，等你发现。",
    description: "一本不断生长的地图，记录值得抵达的地方。",
    earth: "交互式三维地球",
    earthInstructions:
      "拖动旋转，滚轮或双击缩放。点击国家可查看并下钻到具体省市。键盘可用方向键移动，加号或减号缩放。",
    earthUnavailable: "地球暂时无法显示，请在支持 WebGL 的浏览器中刷新。",
    navigation: "主导航",
    language: "语言",
    nav: {
      explore: "探索",
      discover: "发现",
      atlas: "图鉴",
      about: "关于",
    },
  },
};

function toCountryRecord(entry: CountryIndexEntry): Country {
  return {
    id: entry.id,
    nameEn: entry.nameEn,
    nameZh: entry.nameZh,
    iso2: entry.iso2,
    iso3: entry.iso3,
    continent: entry.continent,
    region: entry.region,
    subregion: entry.subregion,
    population: entry.population,
    populationYear: entry.populationYear,
  };
}

export default function EarthHome() {
  const [language, setLanguage] = useState<Language>("en");
  const [section, setSection] = useState<NavSection>("explore");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [countriesIndex, setCountriesIndex] = useState<CountryIndexEntry[]>([]);
  const [focusTarget, setFocusTarget] = useState<GlobeFocusTarget | null>(null);
  const [activePlace, setActivePlace] = useState<Place | null>(null);
  const [countryPanel, setCountryPanel] = useState<{ country: Country | null; open: boolean }>({
    country: null,
    open: false,
  });
  const [adminState, setAdminState] = useState<{
    countryId: string | null;
    status: AdminPanelStatus;
    data: CountryAdminData | null;
    error: string | null;
  }>({ countryId: null, status: "idle", data: null, error: null });
  const [adminRetryTick, setAdminRetryTick] = useState(0);
  const [selectedDivisionId, setSelectedDivisionId] = useState<string | null>(null);
  const [urlHydrated, setUrlHydrated] = useState(false);

  const introRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const nonceRef = useRef(1);

  const text = copy[language];

  const triggerFocus = useCallback((target: Omit<GlobeFocusTarget, "nonce">) => {
    nonceRef.current += 1;
    setFocusTarget({ ...target, nonce: nonceRef.current });
  }, []);

  useEffect(() => {
    let active = true;
    const applyUrlState = (list: CountryIndexEntry[]) => {
      if (!active) return;
      const params = new URLSearchParams(window.location.search);
      const viewParam = params.get("view") as NavSection | null;
      const placeParam = params.get("place");
      const countryParam = params.get("country");
      const admin1Param = params.get("admin1");

      if (viewParam && VALID_VIEWS.has(viewParam)) {
        setSection(viewParam);
      }

      if (placeParam) {
        const matchedPlace = findCuratedPlaceById(placeParam);
        if (matchedPlace) {
          setActivePlace(matchedPlace);
          triggerFocus({
            id: matchedPlace.id,
            lon: matchedPlace.lon,
            lat: matchedPlace.lat,
            zoom: 7.2,
            label: matchedPlace.nameEn,
          });
        }
      }

      if (countryParam) {
        const entry = list.find((c) => c.id === countryParam.toUpperCase());
        if (entry) {
          setActivePlace(null);
          setCountryPanel({ country: toCountryRecord(entry), open: true });
          if (admin1Param) {
            setSelectedDivisionId(admin1Param);
            const requestedNonce = nonceRef.current;
            loadCountryAdmin(entry.id).then((res) => {
              if (!active || nonceRef.current !== requestedNonce) return;
              if (res.status === "ok") {
                const div = res.data.divisions.find((d) => d.id === admin1Param);
                if (div) {
                  triggerFocus({
                    id: `div-${div.id}`,
                    bounds: div.bounds,
                    lon: div.center[0],
                    lat: div.center[1],
                    maxZoom: 9.2,
                    label: div.nameEn,
                  });
                  return;
                }
              }
              triggerFocus({
                id: entry.id,
                lon: entry.label[0],
                lat: entry.label[1],
                bounds: entry.bounds,
                maxZoom: 6.2,
                label: entry.nameEn ?? entry.id,
              });
            });
          } else {
            triggerFocus({
              id: entry.id,
              lon: entry.label[0],
              lat: entry.label[1],
              bounds: entry.bounds,
              maxZoom: 6.2,
              label: entry.nameEn ?? entry.id,
            });
          }
        }
      }

      setUrlHydrated(true);
    };

    loadCountriesIndex()
      .then((list) => {
        if (!active) return;
        setCountriesIndex(list);
        applyUrlState(list);
      })
      .catch((err) => {
        console.error("Unable to load countries index", err);
        applyUrlState([]);
      });
    return () => {
      active = false;
    };
  }, [triggerFocus]);

  const countryIndexMap = useMemo(
    () => new Map(countriesIndex.map((c) => [c.id, c])),
    [countriesIndex],
  );

  const selectedCountryId = countryPanel.open ? countryPanel.country?.id ?? null : null;

  // Keep URL query parameters synced with active view / country / admin1 / place
  useEffect(() => {
    if (!urlHydrated) return;
    const params = new URLSearchParams(window.location.search);

    if (section !== "explore") params.set("view", section);
    else params.delete("view");

    if (selectedCountryId) params.set("country", selectedCountryId);
    else params.delete("country");

    if (selectedCountryId && selectedDivisionId) params.set("admin1", selectedDivisionId);
    else params.delete("admin1");

    if (activePlace) params.set("place", activePlace.id);
    else params.delete("place");

    const nextQuery = params.toString();
    const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ""}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [urlHydrated, section, selectedCountryId, selectedDivisionId, activePlace]);

  // On-demand per-country Admin-1 (provinces/states) and city hierarchy loader
  useEffect(() => {
    if (!selectedCountryId) return;
    let active = true;
    const force = adminRetryTick > 0;
    loadCountryAdmin(selectedCountryId, { force }).then((res) => {
      if (!active) return;
      if (res.status === "ok") {
        setAdminState({ countryId: selectedCountryId, status: "ok", data: res.data, error: null });
      } else if (res.status === "not_available") {
        setAdminState({ countryId: selectedCountryId, status: "not_available", data: null, error: null });
      } else {
        setAdminState({ countryId: selectedCountryId, status: "error", data: null, error: res.error });
      }
    });
    return () => {
      active = false;
    };
  }, [selectedCountryId, adminRetryTick]);

  const activeAdminData =
    selectedCountryId && adminState.countryId === selectedCountryId && adminState.status === "ok"
      ? adminState.data
      : null;

  const activeAdminStatus: AdminPanelStatus = !selectedCountryId
    ? "idle"
    : adminState.countryId !== selectedCountryId
      ? "loading"
      : adminState.status;

  const activeAdminError =
    selectedCountryId && adminState.countryId === selectedCountryId ? adminState.error : null;

  const handleRetryAdmin = useCallback(() => {
    if (!selectedCountryId) return;
    clearCountryAdminCache(selectedCountryId);
    setAdminState({ countryId: selectedCountryId, status: "loading", data: null, error: null });
    setAdminRetryTick((n) => n + 1);
  }, [selectedCountryId]);

  const selectCountry = useCallback((country: Country | null) => {
    nonceRef.current += 1;
    setSelectedDivisionId(null);
    if (country) setActivePlace(null);
    setCountryPanel((current) =>
      country
        ? { country, open: true }
        : current.open
          ? { ...current, open: false }
          : current,
    );
  }, []);

  const closeCountry = useCallback(() => selectCountry(null), [selectCountry]);

  const activeCountryMeta = countryPanel.country?.id
    ? countryIndexMap.get(countryPanel.country.id) ?? null
    : null;

  const openPlace = useCallback(
    (place: Place) => {
      setSection("explore");
      setCountryPanel((current) => (current.open ? { ...current, open: false } : current));
      setSelectedDivisionId(null);
      setActivePlace(place);
      const label = language === "zh" ? place.nameZh : place.nameEn;
      triggerFocus({ id: place.id, lon: place.lon, lat: place.lat, zoom: 7.2, label });
    },
    [language, triggerFocus],
  );

  const openCountryById = useCallback(
    (countryId: string) => {
      const entry = countryIndexMap.get(countryId);
      if (!entry) return;
      setSection("explore");
      setActivePlace(null);
      setSelectedDivisionId(null);
      const label = language === "zh" ? entry.nameZh ?? entry.nameEn : entry.nameEn ?? entry.nameZh;
      setCountryPanel({ country: toCountryRecord(entry), open: true });
      triggerFocus({
        id: entry.id,
        lon: entry.label[0],
        lat: entry.label[1],
        bounds: entry.bounds,
        maxZoom: 6.2,
        label,
      });
    },
    [countryIndexMap, language, triggerFocus],
  );

  const handleFlyToBounds = useCallback(
    (
      bounds: [number, number, number, number],
      lon: number,
      lat: number,
      label?: string,
      maxZoom?: number,
    ) => {
      triggerFocus({ id: `bounds-${lon}-${lat}`, bounds, lon, lat, label, maxZoom });
    },
    [triggerFocus],
  );

  const handleFlyToPoint = useCallback(
    (lon: number, lat: number, zoom: number, label: string) => {
      triggerFocus({ id: `pt-${lon}-${lat}`, lon, lat, zoom, label });
    },
    [triggerFocus],
  );

  const handleSelectDivision = useCallback(
    (division: AdminDivision | null) => {
      setSelectedDivisionId(division?.id ?? null);
      if (division) {
        const label = language === "zh" ? division.nameZh ?? division.nameEn : division.nameEn;
        triggerFocus({
          id: `div-${division.id}`,
          bounds: division.bounds,
          lon: division.center[0],
          lat: division.center[1],
          maxZoom: 9.2,
          label,
        });
      }
    },
    [language, triggerFocus],
  );

  const handleCityClickFromGlobe = useCallback(
    (lon: number, lat: number, label: string) => {
      triggerFocus({ id: `city-${lon}-${lat}`, lon, lat, zoom: 9.6, label });
    },
    [triggerFocus],
  );

  const handleGlobalSearchSelect = useCallback(
    (selection: SearchSelection) => {
      setSection("explore");
      if (selection.kind === "place") {
        openPlace(selection.place);
        return;
      }

      const entry = countryIndexMap.get(selection.countryId);
      setActivePlace(null);
      if (entry) {
        setCountryPanel({
          country: toCountryRecord(entry),
          open: true,
        });
      }

      if (selection.kind === "country" && entry) {
        setSelectedDivisionId(null);
        const label = language === "zh" ? entry.nameZh ?? entry.nameEn : entry.nameEn ?? entry.nameZh;
        triggerFocus({
          id: entry.id,
          lon: entry.label[0],
          lat: entry.label[1],
          bounds: entry.bounds,
          maxZoom: 6.2,
          label,
        });
      } else if (selection.kind === "division") {
        setSelectedDivisionId(selection.divisionId);
        triggerFocus({
          id: `div-${selection.divisionId}`,
          lon: selection.lon,
          lat: selection.lat,
          zoom: 6.5,
          label: selection.label,
        });
        const requestedFocus = nonceRef.current;
        loadCountryAdmin(selection.countryId).then((res) => {
          if (nonceRef.current !== requestedFocus || res.status !== "ok") return;
          const div = res.data.divisions.find((d) => d.id === selection.divisionId);
          if (div) {
            triggerFocus({
              id: `div-bounds-${div.id}`,
              bounds: div.bounds,
              lon: div.center[0],
              lat: div.center[1],
              maxZoom: 9.2,
              label: selection.label,
            });
          }
        });
      } else if (selection.kind === "city") {
        setSelectedDivisionId(selection.divisionId);
        triggerFocus({
          id: `city-${selection.lon}-${selection.lat}`,
          lon: selection.lon,
          lat: selection.lat,
          zoom: 9.6,
          label: selection.label,
        });
      }
    },
    [countryIndexMap, language, openPlace, triggerFocus],
  );

  const handleSelectCountryFromDrawer = useCallback(
    (entry: CountryIndexEntry) => {
      openCountryById(entry.id);
    },
    [openCountryById],
  );

  return (
    <div
      className="terra-home"
      lang={language === "zh" ? "zh-CN" : "en"}
      data-fullscreen={isFullscreen}
    >
      <header className="terra-header">
        <a
          className="terra-wordmark"
          href="#explore"
          aria-label="TERRA"
          onClick={(e) => {
            e.preventDefault();
            setSection("explore");
          }}
        >
          TERRA
        </a>
        <nav className="terra-nav" aria-label={text.navigation}>
          {(["explore", "discover", "atlas", "about"] as NavSection[]).map((item) => {
            const active = section === item;
            return (
              <button
                key={item}
                type="button"
                className={active ? "terra-nav-active" : undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => setSection(item)}
              >
                {text.nav[item]}
              </button>
            );
          })}
        </nav>
        <div className="terra-language" role="group" aria-label={text.language}>
          <button
            type="button"
            lang="zh-CN"
            aria-label="切换为中文"
            aria-pressed={language === "zh"}
            onClick={() => setLanguage("zh")}
          >
            中
          </button>
          <span aria-hidden="true">/</span>
          <button
            type="button"
            lang="en"
            aria-label="Switch to English"
            aria-pressed={language === "en"}
            onClick={() => setLanguage("en")}
          >
            EN
          </button>
        </div>
      </header>

      <main className="terra-stage" id="earth" ref={stageRef}>
        <div className="terra-intro" ref={introRef}>
          <h1>{text.title}</h1>
          <p>{text.description}</p>
          <GlobalSearch
            language={language}
            countryIndexMap={countryIndexMap}
            onSelect={handleGlobalSearchSelect}
          />
        </div>
        <EarthGlobe
          language={language}
          label={text.earth}
          instructions={text.earthInstructions}
          unavailable={text.earthUnavailable}
          introRef={introRef}
          footerRef={footerRef}
          stageRef={stageRef}
          selectedCountryId={selectedCountryId}
          countryIndexMap={countryIndexMap}
          adminData={activeAdminData}
          selectedDivisionId={selectedDivisionId}
          focusTarget={focusTarget}
          onCountrySelect={selectCountry}
          onDivisionSelect={handleSelectDivision}
          onCityClick={handleCityClickFromGlobe}
          onFullscreenChange={setIsFullscreen}
        />
      </main>

      {section !== "explore" && (
        <ExploreDrawer
          section={section}
          language={language}
          countries={countriesIndex}
          onClose={() => setSection("explore")}
          onSelectPlace={openPlace}
          onSelectCountry={handleSelectCountryFromDrawer}
        />
      )}

      {activePlace && section === "explore" && (
        <PlaceDetailCard
          place={activePlace}
          language={language}
          countryIndexMap={countryIndexMap}
          onClose={() => setActivePlace(null)}
          onRefocus={openPlace}
          onViewCountry={openCountryById}
          extraContent={
            <UserNotesSection
              key={`place:${activePlace.id}`}
              targetType="place"
              targetId={activePlace.id}
              language={language}
            />
          }
        />
      )}

      {countryPanel.country && (
        <CountryPanel
          country={countryPanel.country}
          countryMeta={activeCountryMeta}
          adminData={activeAdminData}
          adminStatus={activeAdminStatus}
          adminError={activeAdminError}
          selectedDivisionId={selectedDivisionId}
          open={countryPanel.open}
          language={language}
          onClose={closeCountry}
          onRetryAdmin={handleRetryAdmin}
          onSelectDivision={handleSelectDivision}
          onSelectPlace={openPlace}
          onFlyToBounds={handleFlyToBounds}
          onFlyToPoint={handleFlyToPoint}
          extraContent={
            <UserNotesSection
              key={`country:${countryPanel.country.id}`}
              targetType="country"
              targetId={countryPanel.country.id}
              language={language}
            />
          }
        />
      )}

      <footer className="terra-footer" ref={footerRef} aria-hidden="true">
        <span>TERRA</span>
        <span>A LIVING ATLAS</span>
        <span>EARTH</span>
      </footer>
    </div>
  );
}
