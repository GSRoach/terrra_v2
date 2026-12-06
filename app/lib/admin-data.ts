import type { CountryAdminData } from "./types";

type AdminIndex = Omit<CountryAdminData, "boundaryUrl">;

export type AdminLoadResult =
  | { status: "ok"; data: CountryAdminData }
  | { status: "not_available" }
  | { status: "error"; error: string };

const maxCachedCountries = 8;
const recent = new Map<string, CountryAdminData>();
const pending = new Map<string, Promise<AdminLoadResult>>();
let manifestCache: Record<string, number> | null = null;
let manifestPromise: Promise<Record<string, number>> | undefined;

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} loading ${url}`);
  }
  return response.json();
}

async function getManifest(): Promise<Record<string, number>> {
  if (manifestCache) return manifestCache;
  manifestPromise ??= readJson<Record<string, number>>("/data/admin1/_manifest.json")
    .then((data) => {
      manifestCache = data;
      return data;
    })
    .catch((error) => {
      manifestPromise = undefined;
      throw error;
    });
  return manifestPromise;
}

async function readAdmin(countryId: string): Promise<AdminLoadResult> {
  try {
    const manifest = await getManifest();
    if (!manifest[countryId]) {
      return { status: "not_available" };
    }

    const base = "/data/admin1/" + encodeURIComponent(countryId);
    const index = await readJson<AdminIndex>(base + ".json");
    const data: CountryAdminData = { ...index, boundaryUrl: base + ".geojson" };
    recent.set(countryId, data);
    if (recent.size > maxCachedCountries) {
      const oldest = recent.keys().next().value;
      if (oldest !== undefined) recent.delete(oldest);
    }
    return { status: "ok", data };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("Unable to load administrative data", error);
    return { status: "error", error: message };
  }
}

export function clearCountryAdminCache(countryId?: string): void {
  if (countryId) {
    recent.delete(countryId);
    pending.delete(countryId);
  } else {
    recent.clear();
    pending.clear();
    manifestCache = null;
    manifestPromise = undefined;
  }
}

export function loadCountryAdmin(
  countryId: string,
  options?: { force?: boolean },
): Promise<AdminLoadResult> {
  if (options?.force) {
    clearCountryAdminCache(countryId);
    if (!manifestCache) manifestPromise = undefined;
  }

  const cached = recent.get(countryId);
  if (cached) {
    recent.delete(countryId);
    recent.set(countryId, cached);
    return Promise.resolve({ status: "ok", data: cached });
  }

  const existing = pending.get(countryId);
  if (existing) return existing;

  const task = readAdmin(countryId).finally(() => pending.delete(countryId));
  pending.set(countryId, task);
  return task;
}
