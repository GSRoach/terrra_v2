import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Country } from "./country-map";
import { capitalRoleLabels, countryEditorial, geographyZh } from "./lib/countries-data";
import { getPlacesForCountry } from "./lib/places-data";
import type {
  AdminDivision,
  CountryAdminData,
  CountryIndexEntry,
  Language,
  Place,
  SeatType,
} from "./lib/types";

const seatTypeBadgeLabels: Record<Language, Record<SeatType, string>> = {
  en: {
    capital: "Capital",
    provincial_capital: "Provincial Capital",
    autonomous_capital: "Autonomous Capital",
    municipality: "Municipality Seat",
    sar_center: "SAR Center",
    none: "",
  },
  zh: {
    capital: "首都",
    provincial_capital: "省会",
    autonomous_capital: "自治区首府",
    municipality: "直辖市驻地",
    sar_center: "特别行政区行政中心",
    none: "",
  },
};

const labels = {
  en: {
    section: "Country profile",
    close: "Close country profile",
    flagAlt: (name?: string) => (name ? `${name} flag` : "Country flag"),
    flyTo: "Focus on globe",
    iso: "ISO code",
    capital: "Capital",
    geography: "Geography",
    continent: "Continent",
    region: "Region",
    subregion: "Subregion",
    population: "Population estimate",
    populationEstimate: "Estimate",
    divisions: "Provinces / States & Cities",
    divisionsLoading: "Loading administrative divisions...",
    divisionsError: "Failed to load administrative divisions.",
    divisionsRetry: "Retry",
    divisionsNotAvailable: "No first-level administrative divisions indexed for this territory.",
    divisionsSearch: "Search province, state or city...",
    divisionsCount: (divs: number, cities: number) => `${divs} divisions · ${cities} cities`,
    divisionsEmpty: "No matching provinces or cities.",
    backToDivisions: "All divisions",
    focusDivision: "Focus region",
    divisionCities: "Cities in this region",
    noCitiesInDivision: "No major cities indexed in this division.",
    capitalBadge: "Capital",
    provCapitalBadge: "Seat",
    cityCountSuffix: (n: number) => `${n} cities`,
    featuredPlaces: "Featured Atlas Places",
    overview: "Geography & culture",
    overviewEmpty: "Curated cultural notes for this territory are not yet added. Factual geographic records are shown above.",
    landscapes: "Notable landscapes",
    cities: "Major cities",
    wikidata: "View Wikidata Entity",
    wikipedia: "Search Wikipedia",
    source: "Source: Natural Earth 1:10m / geoBoundaries / DataV",
  },
  zh: {
    section: "国家与地区资料",
    close: "关闭资料面板",
    flagAlt: (name?: string) => (name ? `${name}国旗或区旗` : "国家或地区旗帜"),
    flyTo: "飞往该国视角",
    iso: "ISO 代码",
    capital: "首都",
    geography: "地理信息",
    continent: "所属大洲",
    region: "所属地区",
    subregion: "次级地区",
    population: "估算人口",
    populationEstimate: "估算",
    divisions: "行政区划（省 / 州与城市）",
    divisionsLoading: "正在加载行政区划边界与城市数据...",
    divisionsError: "行政区划数据加载失败",
    divisionsRetry: "重试",
    divisionsNotAvailable: "暂无一级行政区收录",
    divisionsSearch: "搜索省、州、直辖市或城市名...",
    divisionsCount: (divs: number, cities: number) => `${divs} 个一级行政区 · ${cities} 座城市`,
    divisionsEmpty: "未找到匹配的省市。",
    backToDivisions: "返回全部省 / 州",
    focusDivision: "飞往该省视角",
    divisionCities: "下属主要城市",
    noCitiesInDivision: "该行政区暂未收录主要城市条目。",
    capitalBadge: "首都",
    provCapitalBadge: "驻地",
    cityCountSuffix: (n: number) => `${n} 城`,
    featuredPlaces: "相关精选地点",
    overview: "地理与文化简介",
    overviewEmpty: "该国家/地区的人文地理长篇简介暂未收录，上方为基于真实地理数据的客观档案。",
    landscapes: "代表性自然景观",
    cities: "代表性城市",
    wikidata: "查看 Wikidata 实体",
    wikipedia: "搜索维基百科",
    source: "数据来源：Natural Earth 1:10M / geoBoundaries / DataV",
  },
};

const peopleNumber = {
  en: new Intl.NumberFormat("en", { maximumFractionDigits: 0 }),
  zh: new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 }),
};

export type AdminPanelStatus = "idle" | "loading" | "ok" | "not_available" | "error";

type CountryPanelProps = {
  country: Country | null;
  countryMeta: CountryIndexEntry | null;
  adminData: CountryAdminData | null;
  adminStatus: AdminPanelStatus;
  adminError?: string | null;
  selectedDivisionId: string | null;
  open: boolean;
  language: Language;
  onClose: () => void;
  onRetryAdmin?: () => void;
  onSelectDivision: (division: AdminDivision | null) => void;
  onSelectPlace?: (place: Place) => void;
  onFlyToBounds: (
    bounds: [number, number, number, number],
    lon: number,
    lat: number,
    label?: string,
    maxZoom?: number,
  ) => void;
  onFlyToPoint: (lon: number, lat: number, zoom: number, label: string) => void;
  extraContent?: React.ReactNode;
};

export default function CountryPanel({
  country,
  countryMeta,
  adminData,
  adminStatus,
  adminError,
  selectedDivisionId,
  open,
  language,
  onClose,
  onRetryAdmin,
  onSelectDivision,
  onSelectPlace,
  onFlyToBounds,
  onFlyToPoint,
  extraContent,
}: CountryPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const [adminQuery, setAdminQuery] = useState("");
  const [lastCountryId, setLastCountryId] = useState<string | undefined>(undefined);
  const text = labels[language];

  const activeId = country?.id ?? countryMeta?.id;
  if (activeId !== lastCountryId) {
    setLastCountryId(activeId);
    if (adminQuery) setAdminQuery("");
  }

  const close = useCallback(() => {
    if (panelRef.current?.contains(document.activeElement)) {
      document.querySelector<HTMLCanvasElement>(".earth-map .maplibregl-canvas")?.focus({ preventScroll: true });
    }
    onClose();
  }, [onClose]);

  useLayoutEffect(() => {
    if (open && panelRef.current) panelRef.current.scrollTop = 0;
  }, [country?.id, open]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      close();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [close, open]);

  const name = language === "zh"
    ? countryMeta?.nameZh ?? country?.nameZh ?? countryMeta?.nameEn ?? country?.nameEn ?? country?.admin
    : countryMeta?.nameEn ?? country?.nameEn ?? country?.admin ?? countryMeta?.nameZh ?? country?.nameZh;

  const secondaryName = language === "zh"
    ? countryMeta?.nameEn ?? country?.nameEn
    : countryMeta?.nameZh ?? country?.nameZh;

  const iso = [countryMeta?.iso2 ?? country?.iso2, countryMeta?.iso3 ?? country?.iso3].filter(Boolean).join(" / ");
  const continent = countryMeta?.continent ?? country?.continent;
  const region = countryMeta?.region ?? country?.region;
  const subregion = countryMeta?.subregion ?? country?.subregion;
  const population = countryMeta?.population ?? country?.population;
  const populationYearVal = countryMeta?.populationYear ?? country?.populationYear;

  const geography = [
    { term: text.continent, value: continent },
    { term: text.region, value: region },
    { term: text.subregion, value: subregion },
  ].filter((row): row is { term: string; value: string } => Boolean(row.value));

  const translateRegion = (value: string) => (language === "zh" ? geographyZh[value] ?? value : value);
  const populationYearLabel =
    populationYearVal !== undefined
      ? language === "zh"
        ? `${populationYearVal} 年`
        : `${populationYearVal}`
      : text.populationEstimate;

  const capitals = countryMeta?.capitals ?? [];
  const cities = countryMeta?.cities ?? [];
  const editorial = activeId ? countryEditorial[activeId] : undefined;
  const relatedPlaces = useMemo(() => (activeId ? getPlacesForCountry(activeId) : []), [activeId]);
  const flagCode = countryMeta?.flag;
  const wikiQuery = countryMeta?.nameEn ?? country?.nameEn;

  const totalAdminCities = useMemo(
    () => (adminData ? adminData.divisions.reduce((sum, d) => sum + d.cities.length, 0) : 0),
    [adminData],
  );

  const selectedDivision = useMemo(
    () => (adminData && selectedDivisionId ? adminData.divisions.find((d) => d.id === selectedDivisionId) ?? null : null),
    [adminData, selectedDivisionId],
  );

  const filteredDivisions = useMemo(() => {
    if (!adminData) return [];
    const q = adminQuery.trim().toLowerCase();
    if (!q) return adminData.divisions.map((div) => ({ div, matchedCities: [] as AdminDivision["cities"] }));

    const results: { div: AdminDivision; matchedCities: AdminDivision["cities"] }[] = [];
    for (const div of adminData.divisions) {
      const divHit =
        div.nameEn.toLowerCase().includes(q) ||
        div.nameZh?.toLowerCase().includes(q) ||
        div.iso?.toLowerCase().includes(q);
      const matchedCities = div.cities.filter(
        (c) => c.nameEn.toLowerCase().includes(q) || c.nameZh?.toLowerCase().includes(q),
      );
      if (divHit || matchedCities.length > 0) {
        results.push({ div, matchedCities });
      }
    }
    return results;
  }, [adminData, adminQuery]);

  const formatSeatBadge = (citySeat?: SeatType, capitalKind?: "country" | "admin1", div?: AdminDivision) => {
    if (capitalKind === "country" || citySeat === "capital") {
      return { label: seatTypeBadgeLabels[language].capital, isCountry: true };
    }
    if (citySeat && citySeat !== "none") {
      return { label: seatTypeBadgeLabels[language][citySeat], isCountry: false };
    }
    if (capitalKind === "admin1") {
      if (div?.seatType && div.seatType !== "none") {
        return { label: seatTypeBadgeLabels[language][div.seatType], isCountry: false };
      }
      return { label: text.provCapitalBadge, isCountry: false };
    }
    return null;
  };

  return (
    <aside
      className="country-panel"
      ref={panelRef}
      data-open={open}
      data-country-id={activeId ?? ""}
      aria-label={text.section}
      aria-hidden={!open}
      inert={!open}
    >
      <div className="country-panel-header">
        <span>{text.section}</span>
        <button type="button" className="country-panel-close" aria-label={text.close} onClick={close}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
            <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="country-panel-content" key={activeId} aria-live="polite" aria-atomic="false">
        <div className="country-panel-hero">
          {flagCode && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/flags/${flagCode}.svg`}
              alt={text.flagAlt(name)}
              className="country-panel-flag"
              width={48}
              height={36}
            />
          )}
          <div className="country-panel-title-wrap">
            {name && <h2>{name}</h2>}
            {secondaryName && secondaryName !== name && (
              <p className="country-panel-subname">{secondaryName}</p>
            )}
          </div>
        </div>

        <div className="country-panel-actions">
          {countryMeta?.bounds && (
            <button
              type="button"
              className="country-panel-action-btn"
              onClick={() => {
                onSelectDivision(null);
                onFlyToBounds(countryMeta.bounds, countryMeta.label[0], countryMeta.label[1], name, 6.2);
              }}
            >
              {text.flyTo}
            </button>
          )}
          {iso && <span className="country-panel-iso-badge">{iso}</span>}
        </div>

        {capitals.length > 0 && (
          <section className="country-panel-section" aria-label={text.capital}>
            <h3>{text.capital}</h3>
            <ul className="country-panel-chip-list">
              {capitals.map((cap) => {
                const capName = language === "zh" ? cap.nameZh ?? cap.nameEn : cap.nameEn;
                const roleLabel = cap.role ? capitalRoleLabels[language][cap.role] : null;
                return (
                  <li key={cap.nameEn}>
                    <button
                      type="button"
                      className="country-panel-chip"
                      onClick={() => onFlyToPoint(cap.lon, cap.lat, 8.8, capName)}
                    >
                      <span className="country-panel-chip-dot is-capital" aria-hidden="true" />
                      <span>{capName}</span>
                      {roleLabel && <small>{roleLabel}</small>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Provinces / States & Cities drilldown with explicit loading / error / not_available states */}
        {adminStatus !== "idle" && (
          <section className="country-panel-section" aria-label={text.divisions} data-admin-status={adminStatus}>
            <div className="country-admin-head">
              <h3>{text.divisions}</h3>
              {adminStatus === "ok" && adminData && (
                <span className="country-admin-stat">
                  {text.divisionsCount(adminData.divisions.length, totalAdminCities)}
                </span>
              )}
            </div>

            {adminStatus === "loading" ? (
              <p className="country-panel-overview is-muted" role="status">
                {text.divisionsLoading}
              </p>
            ) : adminStatus === "error" ? (
              <div className="country-admin-error" role="alert">
                <p>{text.divisionsError}</p>
                {adminError && <small>{adminError}</small>}
                {onRetryAdmin && (
                  <button
                    type="button"
                    className="country-panel-action-btn"
                    onClick={onRetryAdmin}
                  >
                    {text.divisionsRetry}
                  </button>
                )}
              </div>
            ) : adminStatus === "not_available" || !adminData || adminData.divisions.length === 0 ? (
              <p className="country-panel-overview is-muted">{text.divisionsNotAvailable}</p>
            ) : selectedDivision ? (
              <div className="country-admin-detail" data-selected-division={selectedDivision.id}>
                <div className="country-admin-nav">
                  <button
                    type="button"
                    className="country-admin-back"
                    onClick={() => onSelectDivision(null)}
                  >
                    ← {text.backToDivisions}
                  </button>
                  <button
                    type="button"
                    className="country-admin-focus"
                    onClick={() =>
                      onFlyToBounds(
                        selectedDivision.bounds,
                        selectedDivision.center[0],
                        selectedDivision.center[1],
                        language === "zh"
                          ? selectedDivision.nameZh ?? selectedDivision.nameEn
                          : selectedDivision.nameEn,
                        9.2,
                      )
                    }
                  >
                    {text.focusDivision}
                  </button>
                </div>

                <div className="country-admin-title">
                  <strong>
                    {language === "zh"
                      ? selectedDivision.nameZh ?? selectedDivision.nameEn
                      : selectedDivision.nameEn}
                  </strong>
                  <span>
                    {[
                      language === "zh" ? selectedDivision.nameEn : selectedDivision.nameZh,
                      language === "zh"
                        ? selectedDivision.typeZh ?? selectedDivision.typeEn
                        : selectedDivision.typeEn,
                      selectedDivision.iso,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>

                <p className="country-admin-sublabel">{text.divisionCities}</p>
                {selectedDivision.cities.length === 0 ? (
                  <p className="country-panel-overview is-muted">{text.noCitiesInDivision}</p>
                ) : (
                  <ul className="country-admin-city-list">
                    {selectedDivision.cities.map((city) => {
                      const cityName = language === "zh" ? city.nameZh ?? city.nameEn : city.nameEn;
                      const citySub =
                        language === "zh" && city.nameZh && city.nameZh !== city.nameEn
                          ? city.nameEn
                          : language === "en" && city.nameZh
                            ? city.nameZh
                            : undefined;
                      const badge = formatSeatBadge(city.seatType, city.capital, selectedDivision);
                      return (
                        <li key={`${city.nameEn}-${city.lon}-${city.lat}`}>
                          <button
                            type="button"
                            className="country-admin-city-btn"
                            onClick={() => onFlyToPoint(city.lon, city.lat, 9.6, cityName)}
                          >
                            <span className="country-admin-city-main">
                              <span
                                className={`country-panel-chip-dot${city.capital ? " is-capital" : ""}`}
                                aria-hidden="true"
                              />
                              <span>{cityName}</span>
                              {citySub && <small className="country-admin-city-en">{citySub}</small>}
                            </span>
                            <span className="country-admin-city-meta">
                              {badge && (
                                <em className={`country-admin-badge${badge.isCountry ? " is-country" : ""}`}>
                                  {badge.label}
                                </em>
                              )}
                              {city.pop !== undefined && (
                                <small>{peopleNumber[language].format(city.pop)}</small>
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : (
              <div className="country-admin-browser">
                <input
                  type="search"
                  className="country-admin-search"
                  value={adminQuery}
                  onChange={(e) => setAdminQuery(e.target.value)}
                  placeholder={text.divisionsSearch}
                  aria-label={text.divisionsSearch}
                />
                {filteredDivisions.length === 0 ? (
                  <p className="country-panel-overview is-muted">{text.divisionsEmpty}</p>
                ) : (
                  <ul className="country-admin-list">
                    {filteredDivisions.map(({ div, matchedCities }) => {
                      const divName = language === "zh" ? div.nameZh ?? div.nameEn : div.nameEn;
                      const divType = language === "zh" ? div.typeZh ?? div.typeEn : div.typeEn;
                      return (
                        <li key={div.id}>
                          <button
                            type="button"
                            className="country-admin-row"
                            onClick={() => onSelectDivision(div)}
                          >
                            <span className="country-admin-row-title">
                              <strong>{divName}</strong>
                              {divType && <small>{divType}</small>}
                            </span>
                            <span className="country-admin-row-count">
                              {div.cities.length > 0 ? text.cityCountSuffix(div.cities.length) : "→"}
                            </span>
                          </button>
                          {matchedCities.length > 0 && (
                            <div className="country-admin-city-hits">
                              {matchedCities.slice(0, 4).map((city) => {
                                const cname = language === "zh" ? city.nameZh ?? city.nameEn : city.nameEn;
                                return (
                                  <button
                                    key={`${city.nameEn}-${city.lon}`}
                                    type="button"
                                    className="country-panel-chip"
                                    onClick={() => {
                                      onSelectDivision(div);
                                      onFlyToPoint(city.lon, city.lat, 9.6, cname);
                                    }}
                                  >
                                    <span
                                      className={`country-panel-chip-dot${city.capital ? " is-capital" : ""}`}
                                      aria-hidden="true"
                                    />
                                    <span>{cname}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </section>
        )}

        {relatedPlaces.length > 0 && (
          <section className="country-panel-section" aria-label={text.featuredPlaces}>
            <h3>{text.featuredPlaces}</h3>
            <ul className="country-panel-place-list">
              {relatedPlaces.map((place) => {
                const title = language === "zh" ? place.nameZh : place.nameEn;
                const sub = language === "zh" ? place.countryZh : place.countryEn;
                return (
                  <li key={place.id}>
                    <button
                      type="button"
                      className="country-panel-place-btn"
                      data-related-place-id={place.id}
                      onClick={() =>
                        onSelectPlace ? onSelectPlace(place) : onFlyToPoint(place.lon, place.lat, 7.2, title)
                      }
                    >
                      <span>{title}</span>
                      <small>{sub}</small>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {geography.length > 0 && (
          <section className="country-panel-section" aria-label={text.geography}>
            <h3>{text.geography}</h3>
            <dl className="country-panel-fields">
              {geography.map(({ term, value }) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{translateRegion(value)}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {population !== undefined && (
          <dl className="country-panel-section country-panel-population">
            <dt>{text.population}</dt>
            <dd>
              <span>{peopleNumber[language].format(population)}</span>
              <small>{populationYearLabel}</small>
            </dd>
          </dl>
        )}

        <section className="country-panel-section" aria-label={text.overview}>
          <h3>{text.overview}</h3>
          {editorial ? (
            <p className="country-panel-overview">
              {language === "zh" ? editorial.summaryZh : editorial.summaryEn}
            </p>
          ) : (
            <p className="country-panel-overview is-muted">{text.overviewEmpty}</p>
          )}
        </section>

        {editorial && editorial.landscapes.length > 0 && (
          <section className="country-panel-section" aria-label={text.landscapes}>
            <h3>{text.landscapes}</h3>
            <ul className="country-panel-place-list">
              {editorial.landscapes.map((place) => {
                const title = language === "zh" ? place.nameZh : place.nameEn;
                const typeLabel = language === "zh" ? place.typeZh : place.typeEn;
                return (
                  <li key={place.nameEn}>
                    <button
                      type="button"
                      className="country-panel-place-btn"
                      onClick={() => onFlyToPoint(place.lon, place.lat, 8.2, title)}
                    >
                      <span>{title}</span>
                      <small>{typeLabel}</small>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {!adminData && cities.length > 0 && (
          <section className="country-panel-section" aria-label={text.cities}>
            <h3>{text.cities}</h3>
            <ul className="country-panel-chip-list">
              {cities.map((city) => {
                const cityName = language === "zh" ? city.nameZh ?? city.nameEn : city.nameEn;
                return (
                  <li key={city.nameEn}>
                    <button
                      type="button"
                      className="country-panel-chip"
                      onClick={() => onFlyToPoint(city.lon, city.lat, 8.8, cityName)}
                    >
                      <span className="country-panel-chip-dot" aria-hidden="true" />
                      <span>{cityName}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {extraContent}
      </div>

      <div className="country-panel-links">
        <a
          className="country-panel-source"
          href="https://www.naturalearthdata.com/downloads/10m-cultural-vectors/"
          target="_blank"
          rel="noreferrer"
        >
          {text.source}
        </a>
        <div className="country-panel-ext">
          {countryMeta?.wikidata && (
            <a
              href={`https://www.wikidata.org/wiki/${countryMeta.wikidata}`}
              target="_blank"
              rel="noreferrer"
            >
              {text.wikidata}
            </a>
          )}
          {wikiQuery && (
            <a
              href={
                language === "zh"
                  ? `https://zh.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(name ?? wikiQuery)}`
                  : `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(wikiQuery)}`
              }
              target="_blank"
              rel="noreferrer"
            >
              {text.wikipedia}
            </a>
          )}
        </div>
      </div>
    </aside>
  );
}
