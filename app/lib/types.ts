export type Language = "en" | "zh";

export type NavSection = "explore" | "discover" | "atlas" | "about";

export type CapitalRole = "executive" | "legislative" | "judicial" | "constitutional" | "seat" | "official";

export type SeatType =
  | "capital"
  | "provincial_capital"
  | "autonomous_capital"
  | "municipality"
  | "sar_center"
  | "none";

export type PlaceAssignMethod = "geometry" | "admin_name" | "nearest_center" | "manual";

export type CityRef = {
  nameEn: string;
  nameZh?: string;
  lon: number;
  lat: number;
  role?: CapitalRole;
};

export type CountryIndexEntry = {
  id: string;
  iso2?: string;
  iso3?: string;
  nameEn?: string;
  nameZh?: string;
  formalEn?: string;
  continent?: string;
  region?: string;
  subregion?: string;
  population?: number;
  populationYear?: number;
  wikidata?: string;
  label: [number, number];
  bounds: [number, number, number, number];
  capitals: CityRef[];
  cities: CityRef[];
  flag?: string;
};

export type AdminCity = {
  sourceId?: string;
  assignMethod?: PlaceAssignMethod;
  nameEn: string;
  nameZh?: string;
  lon: number;
  lat: number;
  capital?: "country" | "admin1";
  seatType?: SeatType;
  pop?: number;
};

export type AdminDivision = {
  id: string;
  iso?: string;
  nameEn: string;
  nameZh?: string;
  typeEn?: string;
  typeZh?: string;
  seatType?: SeatType;
  seatLabelEn?: string;
  seatLabelZh?: string;
  center: [number, number];
  bounds: [number, number, number, number];
  cities: AdminCity[];
};

export type CountryAdminData = {
  countryId: string;
  source: string;
  boundarySource?: "datav_wgs84" | "geoboundaries" | "natural_earth";
  divisions: AdminDivision[];
  boundaryUrl: string;
};

export type CountryEditorial = {
  summaryEn: string;
  summaryZh: string;
  landscapes: {
    nameEn: string;
    nameZh: string;
    typeEn: string;
    typeZh: string;
    lon: number;
    lat: number;
  }[];
};

export type PlaceCategory =
  | "natural-wonders"
  | "mountains"
  | "lakes-rivers"
  | "cities"
  | "architecture"
  | "cultural-heritage"
  | "historical-sites"
  | "travel-destinations";

export type PlaceSource = {
  label: string;
  url?: string;
  year?: number;
};

/**
 * Extensible schema for global places and future community contributions.
 */
export type PlaceContributionMeta = {
  source: "curated" | "natural-earth" | "community";
  contributor?: string;
  contributedAt?: string;
  sources: PlaceSource[];
  lastReviewedAt: string;
};

export type Place = {
  id: string;
  aliases?: string[];
  category: PlaceCategory;
  nameEn: string;
  nameZh: string;
  /** Primary country ID kept for backward compatibility */
  countryId: string;
  /** Authoritative list of associated sovereign country IDs (supports transboundary landmarks) */
  countryIds: string[];
  countryEn: string;
  countryZh: string;
  continent: string;
  lon: number;
  lat: number;
  elevationM?: number;
  summaryEn: string;
  summaryZh: string;
  factsEn?: string;
  factsZh?: string;
  meta: PlaceContributionMeta;
};
