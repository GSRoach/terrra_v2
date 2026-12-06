"use client";

import { useMemo, useState } from "react";
import { geographyZh } from "../lib/countries-data";
import { curatedPlaces, placeCategories } from "../lib/places-data";
import type { CountryIndexEntry, Language, NavSection, Place, PlaceCategory } from "../lib/types";

const copy = {
  en: {
    close: "Close",
    discoverTitle: "Discover the Living Earth",
    discoverSubtitle: "Curated natural wonders, historic sites, and geographic landmarks positioned with real coordinates.",
    atlasTitle: "Global Atlas",
    atlasSubtitle: "Browse places across 8 geographic & cultural categories, or search countries and territories worldwide.",
    aboutTitle: "About TERRA",
    aboutSubtitle: "The Living Atlas of Our World",
    tabPlaces: "Places",
    tabCountries: "Countries & Territories",
    categoriesLabel: "Place categories",
    allCategories: "All",
    searchPlaceholder: "Search places, countries, capitals...",
    flyToPlace: "Locate on globe",
    sourcePrefix: "Source",
    reviewedPrefix: "Reviewed",
    emptyResults: "No matching entries found.",
    communityNote: "Extensible Open Atlas Architecture — designed to welcome community-contributed place records, field notes, and cultural stories.",
    aboutMissionTitle: "Mission",
    aboutMission:
      "TERRA is built around a simple conviction: everyone should be able to explore our planet, understand its geography and cultures, and leave their own authentic records of places worth remembering.",
    aboutDataTitle: "Real Geographic Data",
    aboutDataItems: [
      "Globe projection & vector rendering: MapLibre GL JS (WebGL)",
      "Satellite imagery: Esri World Imagery (256×256 native tiles, resolution varies by region; automatically falls back to local vector atlas when external imagery fails)",
      "Country boundaries: 244 countries & territories from Natural Earth 1:10M (China POV) with tiered simplification; 240 flag references across 235 unique SVGs (238 SVG files in directory)",
      "First-level administrative boundaries (241 shards): geoBoundaries gbOpen ADM1 (CC BY 4.0, topology-preserving simplification) globally, and Alibaba DataV.GeoAtlas for China's 34 provincial divisions (transformed GCJ-02 → WGS84)",
      "Curated content: 16 country/territory editorial profiles and 32 curated places across 8 categories with structured source citations",
      "Day/night lighting: Subsolar point estimated from current UTC time; terminator shaded via surface-normal and light-vector dot product (N·L) with gradient twilight & limb atmosphere approximation",
    ],
    aboutControlsTitle: "Navigation & Controls",
    aboutControlsItems: [
      "Drag to rotate the globe with natural inertia",
      "Scroll wheel for smooth zoom; double-click a country to fly into its borders",
      "Single-click any country to inspect its flag, capital, administrative divisions, and related landmarks",
      "Use the bottom-left toolbar to toggle satellite/vector views, day/night lighting, auto-rotation, or fullscreen mode, and the bottom-right button for full map attribution",
    ],
  },
  zh: {
    close: "返回地球视图",
    discoverTitle: "发现地球的多元面貌",
    discoverSubtitle: "基于真实地理坐标精选的自然奇观、世界名城与人类文化遗产，点击即可飞往现场。",
    atlasTitle: "全球地点与国家图鉴",
    atlasSubtitle: "涵盖 8 大地理与人文分类，并支持检索全球 244 个国家与地区。",
    aboutTitle: "关于 TERRA",
    aboutSubtitle: "The Living Atlas of Our World — 不断生长的世界地图",
    tabPlaces: "全球地点图鉴",
    tabCountries: "国家与地区索引",
    categoriesLabel: "地点分类",
    allCategories: "全部",
    searchPlaceholder: "搜索地点、国家或首都...",
    flyToPlace: "定位到地球",
    sourcePrefix: "来源",
    reviewedPrefix: "核查",
    emptyResults: "未找到匹配的地理条目。",
    communityNote: "可扩展图鉴架构 —— 支持本机个人观察记录，并为未来社区共建地理与文化档案预留结构化数据模型。",
    aboutMissionTitle: "核心理念",
    aboutMission:
      "TERRA 致力于让每一个人都能探索世界、认识世界，并为世界留下属于自己的真实地理与文化记录。",
    aboutDataTitle: "真实地理数据与技术口径",
    aboutDataItems: [
      "三维地球渲染引擎：MapLibre GL JS 原生球体投影（WebGL）",
      "全球卫星影像：Esri World Imagery（原生瓦片 256×256 像素，分辨率随地区而异；外部影像服务失败时自动回退至本站矢量图鉴）",
      "国家与地区边界：244 个国家/地区实体，采用 Natural Earth 1:10M 中国视角数据并经分档简化；旗帜索引引用 240 条，对应 235 个去重 SVG（目录共 238 个 SVG 文件）",
      "一级行政区省界（241 个分片）：全球采用 geoBoundaries gbOpen ADM1（CC BY 4.0，保持拓扑抽稀），中国 34 个省级行政区采用阿里云 DataV.GeoAtlas 并完成 GCJ-02 → WGS84 纠偏",
      "编辑内容与精选图鉴：包含 16 个国家/地区编辑简介与 32 个精选地点（8 大分类每类 4 个），均附数据来源与核查日期",
      "昼夜光照渲染：按当前 UTC 时间估算太阳直射点，通过球面法向量与光向量的点积（N·L，天顶角余弦/高度角正弦）绘制明暗交界，晨昏带与大气边缘采用渐变近似",
    ],
    aboutControlsTitle: "交互指南",
    aboutControlsItems: [
      "鼠标拖动可带惯性平滑旋转地球",
      "滚轮平滑缩放；双击任意国家可平滑飞入该国边界",
      "单击国家可打开侧边资料面板，查看国旗、首都、一级行政区与相关精选地点",
      "左下角控制栏可切换卫星/矢量视图、昼夜光照、缓慢自转与全屏模式，右下角入口可随时查看完整数据署名",
    ],
  },
};

type ExploreDrawerProps = {
  section: Exclude<NavSection, "explore">;
  language: Language;
  countries: CountryIndexEntry[];
  onClose: () => void;
  onSelectPlace: (place: Place) => void;
  onSelectCountry: (country: CountryIndexEntry) => void;
};

export default function ExploreDrawer({
  section,
  language,
  countries,
  onClose,
  onSelectPlace,
  onSelectCountry,
}: ExploreDrawerProps) {
  const [atlasTab, setAtlasTab] = useState<"places" | "countries">("places");
  const [activeCategory, setActiveCategory] = useState<PlaceCategory | "all">("all");
  const [query, setQuery] = useState("");

  const text = copy[language];

  const drawerHeading =
    section === "discover"
      ? text.discoverTitle
      : section === "atlas"
        ? text.atlasTitle
        : text.aboutTitle;

  const categoryMap = useMemo(
    () => new Map(placeCategories.map((c) => [c.id, language === "zh" ? c.labelZh : c.labelEn])),
    [language],
  );

  const filteredPlaces = useMemo(() => {
    const q = query.trim().toLowerCase();
    return curatedPlaces.filter((place) => {
      if (section === "atlas" && activeCategory !== "all" && place.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        place.nameEn.toLowerCase().includes(q) ||
        place.nameZh.toLowerCase().includes(q) ||
        place.countryEn.toLowerCase().includes(q) ||
        place.countryZh.toLowerCase().includes(q) ||
        place.countryIds.some((cid) => cid.toLowerCase().includes(q)) ||
        (place.aliases ?? []).some((alias) => alias.toLowerCase().includes(q))
      );
    });
  }, [section, activeCategory, query]);

  const filteredCountries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return countries.filter((c) => {
      if (!q) return true;
      const capHit = c.capitals.some(
        (cap) => cap.nameEn.toLowerCase().includes(q) || cap.nameZh?.toLowerCase().includes(q),
      );
      return (
        c.nameEn?.toLowerCase().includes(q) ||
        c.nameZh?.toLowerCase().includes(q) ||
        c.iso2?.toLowerCase().includes(q) ||
        c.iso3?.toLowerCase().includes(q) ||
        capHit
      );
    });
  }, [countries, query]);

  // Discover highlights: 1 representative place per category
  const discoverHighlights = useMemo(() => {
    const seen = new Set<PlaceCategory>();
    return curatedPlaces.filter((p) => {
      if (seen.has(p.category)) return false;
      seen.add(p.category);
      return true;
    });
  }, []);

  const renderPlaceProvenance = (place: Place) => {
    const primarySource = place.meta.sources[0]?.label;
    return (
      <p className="terra-place-provenance">
        {primarySource ? `${text.sourcePrefix}: ${primarySource} · ` : ""}
        {text.reviewedPrefix}: {place.meta.lastReviewedAt}
      </p>
    );
  };

  return (
    <section className="terra-drawer" aria-label={drawerHeading}>
      <div className="terra-drawer-header">
        <div>
          <h2>{drawerHeading}</h2>
          <p className="terra-drawer-sub">
            {section === "discover"
              ? text.discoverSubtitle
              : section === "atlas"
                ? text.atlasSubtitle
                : text.aboutSubtitle}
          </p>
        </div>
        <button type="button" className="terra-drawer-close" onClick={onClose} aria-label={text.close}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {section === "discover" && (
        <div className="terra-drawer-body">
          <div className="terra-card-grid">
            {discoverHighlights.map((place) => (
              <button
                key={place.id}
                type="button"
                className="terra-place-card"
                onClick={() => onSelectPlace(place)}
              >
                <span className="terra-place-badge">{categoryMap.get(place.category)}</span>
                <h3>{language === "zh" ? place.nameZh : place.nameEn}</h3>
                <p className="terra-place-loc">
                  {language === "zh" ? place.countryZh : place.countryEn}
                </p>
                <p className="terra-place-desc">
                  {language === "zh" ? place.summaryZh : place.summaryEn}
                </p>
                {renderPlaceProvenance(place)}
                <span className="terra-place-cta">{text.flyToPlace} →</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {section === "atlas" && (
        <div className="terra-drawer-body">
          <div className="terra-atlas-toolbar">
            <div className="terra-atlas-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={atlasTab === "places"}
                className={atlasTab === "places" ? "is-active" : ""}
                onClick={() => setAtlasTab("places")}
              >
                {text.tabPlaces} ({curatedPlaces.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={atlasTab === "countries"}
                className={atlasTab === "countries" ? "is-active" : ""}
                onClick={() => setAtlasTab("countries")}
              >
                {text.tabCountries} ({countries.length})
              </button>
            </div>
            <input
              type="search"
              className="terra-atlas-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={text.searchPlaceholder}
              aria-label={text.searchPlaceholder}
            />
          </div>

          {atlasTab === "places" ? (
            <>
              <div className="terra-cat-pills" role="group" aria-label={text.categoriesLabel}>
                <button
                  type="button"
                  className={activeCategory === "all" ? "is-active" : ""}
                  onClick={() => setActiveCategory("all")}
                >
                  {text.allCategories}
                </button>
                {placeCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={activeCategory === cat.id ? "is-active" : ""}
                    onClick={() => setActiveCategory(cat.id)}
                  >
                    {language === "zh" ? cat.labelZh : cat.labelEn}
                  </button>
                ))}
              </div>

              {filteredPlaces.length === 0 ? (
                <p className="terra-empty">{text.emptyResults}</p>
              ) : (
                <div className="terra-card-grid">
                  {filteredPlaces.map((place) => (
                    <button
                      key={place.id}
                      type="button"
                      className="terra-place-card"
                      onClick={() => onSelectPlace(place)}
                    >
                      <span className="terra-place-badge">{categoryMap.get(place.category)}</span>
                      <h3>{language === "zh" ? place.nameZh : place.nameEn}</h3>
                      <p className="terra-place-loc">
                        {language === "zh" ? place.countryZh : place.countryEn}
                        {place.factsEn && (
                          <span> · {language === "zh" ? place.factsZh : place.factsEn}</span>
                        )}
                      </p>
                      <p className="terra-place-desc">
                        {language === "zh" ? place.summaryZh : place.summaryEn}
                      </p>
                      {renderPlaceProvenance(place)}
                    </button>
                  ))}
                </div>
              )}
              <p className="terra-community-note">{text.communityNote}</p>
            </>
          ) : filteredCountries.length === 0 ? (
            <p className="terra-empty">{text.emptyResults}</p>
          ) : (
            <div className="terra-country-grid">
              {filteredCountries.map((country) => {
                const cname =
                  language === "zh"
                    ? country.nameZh ?? country.nameEn ?? country.id
                    : country.nameEn ?? country.nameZh ?? country.id;
                const cap = country.capitals[0];
                const capName = cap ? (language === "zh" ? cap.nameZh ?? cap.nameEn : cap.nameEn) : null;
                const cont = country.continent
                  ? language === "zh"
                    ? geographyZh[country.continent] ?? country.continent
                    : country.continent
                  : null;
                return (
                  <button
                    key={country.id}
                    type="button"
                    className="terra-country-row"
                    onClick={() => onSelectCountry(country)}
                  >
                    {country.flag ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img loading="lazy" decoding="async" src={`/flags/${country.flag}.svg`} alt="" width={28} height={21} />
                    ) : (
                      <span className="terra-flag-placeholder" aria-hidden="true" />
                    )}
                    <div className="terra-country-row-info">
                      <strong>{cname}</strong>
                      <span>
                        {[cont, capName].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === "about" && (
        <div className="terra-drawer-body terra-about-grid">
          <div className="terra-about-block">
            <h3>{text.aboutMissionTitle}</h3>
            <p>{text.aboutMission}</p>
          </div>
          <div className="terra-about-block">
            <h3>{text.aboutDataTitle}</h3>
            <ul>
              {text.aboutDataItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="terra-about-block">
            <h3>{text.aboutControlsTitle}</h3>
            <ul>
              {text.aboutControlsItems.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
