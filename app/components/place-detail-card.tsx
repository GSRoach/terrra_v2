"use client";

import { useEffect, useMemo } from "react";
import { placeCategories } from "../lib/places-data";
import type { CountryIndexEntry, Language, Place } from "../lib/types";

const copy = {
  en: {
    section: "Featured Place",
    close: "Close place card",
    refocus: "Center on globe",
    coordinates: "Coordinates",
    elevation: "Elevation",
    viewCountry: "View country",
    viewCountries: "Associated countries",
    sourcesTitle: "Sources & Verification",
    lastReviewed: "Last reviewed",
  },
  zh: {
    section: "精选地点档案",
    close: "关闭地点卡片",
    refocus: "重新定位坐标",
    coordinates: "地理坐标",
    elevation: "海拔高度",
    viewCountry: "查看所属国家",
    viewCountries: "查看所属国家",
    sourcesTitle: "数据来源与核查日期",
    lastReviewed: "核查日期",
  },
};

type PlaceDetailCardProps = {
  place: Place;
  language: Language;
  countryIndexMap: Map<string, CountryIndexEntry>;
  onClose: () => void;
  onRefocus: (place: Place) => void;
  onViewCountry: (countryId: string) => void;
  extraContent?: React.ReactNode;
};

export default function PlaceDetailCard({
  place,
  language,
  countryIndexMap,
  onClose,
  onRefocus,
  onViewCountry,
  extraContent,
}: PlaceDetailCardProps) {
  const text = copy[language];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const categoryLabel = useMemo(() => {
    const found = placeCategories.find((c) => c.id === place.category);
    if (!found) return place.category;
    return language === "zh" ? found.labelZh : found.labelEn;
  }, [place.category, language]);

  const title = language === "zh" ? place.nameZh : place.nameEn;
  const subTitle = language === "zh" ? place.nameEn : place.nameZh;
  const summary = language === "zh" ? place.summaryZh : place.summaryEn;
  const facts = language === "zh" ? place.factsZh : place.factsEn;

  const coordText = `${Math.abs(place.lat).toFixed(4)}°${place.lat >= 0 ? "N" : "S"}, ${Math.abs(place.lon).toFixed(4)}°${place.lon >= 0 ? "E" : "W"}`;

  return (
    <aside
      className="place-detail-card"
      data-place-card-id={place.id}
      aria-label={text.section}
    >
      <div className="country-panel-header">
        <span>{text.section}</span>
        <button type="button" className="country-panel-close" aria-label={text.close} onClick={onClose}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
            <path d="M6 6L18 18M18 6L6 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="place-detail-body">
        <span className="terra-place-badge">{categoryLabel}</span>
        <h2>{title}</h2>
        {subTitle && subTitle !== title && <p className="country-panel-subname">{subTitle}</p>}

        <p className="place-detail-loc">
          {language === "zh" ? place.countryZh : place.countryEn}
          {facts ? ` · ${facts}` : ""}
        </p>

        <p className="country-panel-overview">{summary}</p>

        <dl className="place-detail-meta-grid">
          <div>
            <dt>{text.coordinates}</dt>
            <dd>{coordText}</dd>
          </div>
          {place.elevationM !== undefined && (
            <div>
              <dt>{text.elevation}</dt>
              <dd>{place.elevationM.toLocaleString()} m</dd>
            </div>
          )}
        </dl>

        <div className="place-detail-actions">
          <button
            type="button"
            className="country-panel-action-btn"
            onClick={() => onRefocus(place)}
          >
            {text.refocus}
          </button>
        </div>

        <section className="country-panel-section" aria-label={text.viewCountries}>
          <h3>{text.viewCountries}</h3>
          <div className="country-panel-chip-list">
            {place.countryIds.map((cid) => {
              const entry = countryIndexMap.get(cid);
              const cname = entry
                ? language === "zh"
                  ? entry.nameZh ?? entry.nameEn ?? cid
                  : entry.nameEn ?? entry.nameZh ?? cid
                : cid;
              return (
                <button
                  key={cid}
                  type="button"
                  className="country-panel-chip"
                  data-view-country-id={cid}
                  onClick={() => onViewCountry(cid)}
                >
                  {entry?.flag && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/flags/${entry.flag}.svg`}
                      alt=""
                      width={16}
                      height={12}
                      className="place-detail-flag"
                    />
                  )}
                  <span>{text.viewCountry}: {cname}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="country-panel-section place-detail-sources" aria-label={text.sourcesTitle}>
          <div className="country-admin-head">
            <h3>{text.sourcesTitle}</h3>
            <span className="country-admin-stat">
              {text.lastReviewed}: {place.meta.lastReviewedAt}
            </span>
          </div>
          <ul className="place-source-list">
            {place.meta.sources.map((src) => (
              <li key={src.label}>
                {src.url ? (
                  <a href={src.url} target="_blank" rel="noreferrer">
                    {src.label}
                  </a>
                ) : (
                  <span>{src.label}</span>
                )}
                {src.year && <small> ({src.year})</small>}
              </li>
            ))}
          </ul>
        </section>

        {extraContent}
      </div>
    </aside>
  );
}
