"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { curatedPlaces } from "../lib/places-data";
import type { CountryIndexEntry, Language, Place } from "../lib/types";

type SearchIndexPayload = {
  // [id, nameEn, nameZh, lon, lat, iso2]
  c: [string, string, string, number, number, string][];
  // [divId, countryId, nameEn, nameZh, lon, lat]
  d: [string, string, string, string, number, number][];
  // [countryId, divId, nameEn, nameZh, lon, lat, rank]
  p: [string, string, string, string, number, number, number][];
};

export type SearchSelection =
  | { kind: "country"; countryId: string }
  | { kind: "division"; countryId: string; divisionId: string; lon: number; lat: number; label: string }
  | { kind: "city"; countryId: string; divisionId: string; lon: number; lat: number; label: string }
  | { kind: "place"; place: Place };

type SearchResultItem = {
  key: string;
  kind: "country" | "division" | "city" | "place";
  title: string;
  subtitle: string;
  flag?: string;
  score: number;
  selection: SearchSelection;
};

type IndexStatus = "idle" | "loading" | "ready" | "error";

const resultLimit = 12;

type GeographicEntry = {
  kind: "division" | "city";
  countryId: string;
  divisionId: string;
  nameEn: string;
  nameZh: string;
  englishKey: string;
  chineseKey: string;
  lon: number;
  lat: number;
  bonus: number;
};

function prepareGeographicIndex(data: SearchIndexPayload): GeographicEntry[] {
  const entries: GeographicEntry[] = [];
  function add(
    kind: GeographicEntry["kind"],
    countryId: string,
    divisionId: string,
    nameEn: string,
    nameZh: string,
    lon: number,
    lat: number,
    bonus: number,
  ) {
    entries.push({
      kind,
      countryId,
      divisionId,
      nameEn,
      nameZh,
      englishKey: nameEn.toLowerCase(),
      chineseKey: nameZh.toLowerCase(),
      lon,
      lat,
      bonus,
    });
  }
  for (const [divisionId, countryId, en, zh, lon, lat] of data.d) {
    add("division", countryId, divisionId, en, zh, lon, lat, countryId === "CHN" ? 16 : 12);
  }
  for (const [countryId, divisionId, en, zh, lon, lat, rank] of data.p) {
    add("city", countryId, divisionId, en, zh, lon, lat, rank * 4);
  }
  return entries;
}

let indexCache: GeographicEntry[] | null = null;
let indexPromise: Promise<GeographicEntry[]> | null = null;

function loadSearchIndex(force = false): Promise<GeographicEntry[]> {
  if (!force && indexCache) return Promise.resolve(indexCache);
  if (force) {
    indexCache = null;
    indexPromise = null;
  }
  indexPromise ??= fetch("/data/search-index.json")
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} loading search index`);
      const parsed = prepareGeographicIndex(await res.json());
      indexCache = parsed;
      return parsed;
    })
    .catch((err) => {
      indexPromise = null;
      throw err;
    });
  return indexPromise;
}

const copy = {
  en: {
    placeholder: "Search countries, provinces, cities, landmarks...",
    shortcut: "/",
    clear: "Clear search",
    loading: "Loading global province & city index...",
    error: "Failed to load global province & city index.",
    retry: "Retry",
    empty: "No matching places found",
    kind: {
      country: "Country",
      division: "Province / State",
      city: "City",
      place: "Landmark",
    },
  },
  zh: {
    placeholder: "搜索国家、省/州、城市或地理奇观...",
    shortcut: "/",
    clear: "清除搜索",
    loading: "正在加载全球省市索引...",
    error: "全球省市索引加载失败",
    retry: "重试",
    empty: "未找到匹配的地点",
    kind: {
      country: "国家/地区",
      division: "省 / 州",
      city: "城市",
      place: "图鉴地点",
    },
  },
};

type GlobalSearchProps = {
  language: Language;
  countryIndexMap: Map<string, CountryIndexEntry>;
  onSelect: (selection: SearchSelection) => void;
};

export default function GlobalSearch({ language, countryIndexMap, onSelect }: GlobalSearchProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchData, setSearchData] = useState<GeographicEntry[] | null>(() => indexCache);
  const [indexStatus, setIndexStatus] = useState<IndexStatus>(() => (indexCache ? "ready" : "idle"));

  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<IndexStatus>(indexStatus);
  const text = copy[language];

  useEffect(() => {
    statusRef.current = indexStatus;
  }, [indexStatus]);

  const fetchIndex = useCallback((force = false) => {
    if (!force && (statusRef.current === "loading" || statusRef.current === "ready")) return;
    statusRef.current = "loading";
    setIndexStatus("loading");
    loadSearchIndex(force)
      .then((data) => {
        setSearchData(data);
        statusRef.current = "ready";
        setIndexStatus("ready");
      })
      .catch(() => {
        statusRef.current = "error";
        setIndexStatus("error");
      });
  }, []);

  const ensureLoaded = useCallback(() => {
    fetchIndex(false);
  }, [fetchIndex]);

  // Global "/" keyboard shortcut to focus search bar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (e.key === "/" && !isInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        ensureLoaded();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ensureLoaded]);

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const matches: SearchResultItem[] = [];
    const countryName = (id: string) => {
      const entry = countryIndexMap.get(id);
      if (!entry) return id;
      return language === "zh" ? entry.nameZh ?? entry.nameEn ?? id : entry.nameEn ?? entry.nameZh ?? id;
    };

    const scoreText = (a: string, b: string) => {
      if (a === q || b === q) return 100;
      if (a.startsWith(q) || b.startsWith(q)) return 80;
      if (a.includes(q) || b.includes(q)) return 50;
      return 0;
    };

    // 1. Countries (always available from countryIndexMap even before full index loads)
    for (const c of countryIndexMap.values()) {
      const s = Math.max(
        scoreText(c.nameEn?.toLowerCase() ?? "", c.nameZh?.toLowerCase() ?? ""),
        c.iso2?.toLowerCase() === q || c.iso3?.toLowerCase() === q ? 95 : 0,
      );
      if (s > 0) {
        const title = language === "zh" ? c.nameZh ?? c.nameEn ?? c.id : c.nameEn ?? c.nameZh ?? c.id;
        const sub = language === "zh" ? c.nameEn ?? c.id : c.nameZh ?? c.iso3 ?? "";
        matches.push({
          key: `c-${c.id}`,
          kind: "country",
          title,
          subtitle: sub,
          flag: c.flag,
          score: s + 25,
          selection: { kind: "country", countryId: c.id },
        });
      }
    }

    // 2. Curated Atlas places (also check aliases)
    for (const place of curatedPlaces) {
      const aliasScore = (place.aliases ?? []).reduce(
        (bestScore, alias) => Math.max(bestScore, scoreText(alias.toLowerCase(), "")),
        0,
      );
      const s = Math.max(scoreText(place.nameEn.toLowerCase(), place.nameZh.toLowerCase()), aliasScore);
      if (s > 0) {
        matches.push({
          key: `l-${place.id}`,
          kind: "place",
          title: language === "zh" ? place.nameZh : place.nameEn,
          subtitle: language === "zh" ? place.countryZh : place.countryEn,
          score: s + 18,
          selection: { kind: "place", place },
        });
      }
    }

    // Keep the original insertion order for ties, including ties across categories.
    const best = matches.sort((a, b) => b.score - a.score).slice(0, resultLimit);
    if (!searchData) return best;
    for (const entry of searchData) {
      const textScore = scoreText(entry.englishKey, entry.chineseKey);
      if (!textScore) continue;
      const score = textScore + entry.bonus;
      if (best.length === resultLimit && score <= best[resultLimit - 1].score) continue;

      const { countryId, divisionId, nameEn, nameZh, lon, lat, kind } = entry;
      const title = language === "zh" ? nameZh || nameEn : nameEn || nameZh;
      let position = best.length;
      while (position > 0 && best[position - 1].score < score) position--;
      if (best.length === resultLimit) best.pop();
      best.splice(position, 0, {
        key: kind === "division" ? `d-${countryId}-${divisionId}` : `p-${countryId}-${divisionId}-${nameEn}-${lon}`,
        kind,
        title,
        subtitle: countryName(countryId),
        flag: countryIndexMap.get(countryId)?.flag,
        score,
        selection: { kind, countryId, divisionId, lon, lat, label: title },
      });
    }
    return best;
  }, [query, searchData, countryIndexMap, language]);

  const handleChoose = useCallback(
    (item: SearchResultItem) => {
      onSelect(item.selection);
      setQuery("");
      setOpen(false);
    },
    [onSelect],
  );

  return (
    <div className="terra-search" ref={wrapRef} role="search" data-index-status={indexStatus}>
      <div className="terra-search-box">
        <svg className="terra-search-icon" width={16} height={16} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M13.2 13.2 17 17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          className="terra-search-input"
          value={query}
          placeholder={text.placeholder}
          aria-label={text.placeholder}
          aria-controls="terra-search-listbox"
          aria-expanded={open && query.trim().length > 0}
          aria-autocomplete="list"
          onFocus={() => {
            ensureLoaded();
            setOpen(true);
          }}
          onChange={(e) => {
            ensureLoaded();
            setQuery(e.target.value);
            setActiveIndex(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              inputRef.current?.blur();
            } else if (e.key === "ArrowDown" && results.length > 0) {
              e.preventDefault();
              setActiveIndex((i) => (i + 1) % results.length);
            } else if (e.key === "ArrowUp" && results.length > 0) {
              e.preventDefault();
              setActiveIndex((i) => (i - 1 + results.length) % results.length);
            } else if (e.key === "Enter" && results.length > 0) {
              e.preventDefault();
              handleChoose(results[Math.min(activeIndex, results.length - 1)]);
              e.currentTarget.blur();
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className="terra-search-clear"
            aria-label={text.clear}
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        ) : (
          <kbd className="terra-search-kbd" aria-hidden="true">
            {text.shortcut}
          </kbd>
        )}
      </div>

      {open && query.trim().length > 0 && (
        <div id="terra-search-listbox" className="terra-search-dropdown" role="listbox">
          {results.length > 0 &&
            results.map((item, idx) => (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                className={`terra-search-item${idx === activeIndex ? " is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => handleChoose(item)}
              >
                <div className="terra-search-item-main">
                  {item.flag && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/flags/${item.flag}.svg`} alt="" width={20} height={15} />
                  )}
                  <strong>{item.title}</strong>
                  {item.subtitle && <span>{item.subtitle}</span>}
                </div>
                <em className={`terra-search-tag is-${item.kind}`}>{text.kind[item.kind]}</em>
              </button>
            ))}

          {indexStatus === "loading" && (
            <div className="terra-search-state" role="status">
              {text.loading}
            </div>
          )}

          {indexStatus === "error" && (
            <div className="terra-search-state is-error" role="status">
              <span>{text.error}</span>
              <button
                type="button"
                className="terra-inline-retry"
                onClick={() => fetchIndex(true)}
              >
                {text.retry}
              </button>
            </div>
          )}

          {indexStatus === "ready" && results.length === 0 && (
            <div className="terra-search-state">{text.empty}</div>
          )}
        </div>
      )}
    </div>
  );
}
