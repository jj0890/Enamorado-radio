/**
 * The one place that reads station settings. Nothing here has a default address: what is
 * not configured is not contacted.
 *
 * STATION_MODE decides whether the app may change anything on a station:
 *   off        (default) nothing is uploaded, scheduled or controlled
 *   simulated  a stand-in station in memory; configured addresses are ignored
 *   test       a separate test station; refused if it points at the live one
 *   live       the live station, and only in a production process
 */
export type StationMode = "off" | "simulated" | "test" | "live";

/** Where the live station is known to be. Only `live` mode may change anything there. */
const LIVE_HOSTS = ["24.199.109.18"];

export const SIMULATED_URL = "http://station.sim";

export interface StationSettings {
  mode: StationMode;
  /** Why changes are refused, or null when they are allowed. */
  refusal: string | null;
  baseUrl: string | null;
  apiKey: string | null;
  stationId: string | null;
  shortName: string | null;
  streamUrl: string | null;
  sftp: { host: string; port: number; username: string; password: string } | null;
  timeZone: string;
}

const hostOf = (value: string | null) => {
  if (!value) return null;
  try { return new URL(value.includes("://") ? value : `ssh://${value}`).hostname.toLowerCase(); } catch { return value.toLowerCase(); }
};

export function stationSettings(env: NodeJS.ProcessEnv = process.env): StationSettings {
  const read = (...names: string[]) => names.map(n => env[n]?.trim()).find(Boolean) ?? null;
  const asked = read("STATION_MODE")?.toLowerCase() ?? "off";
  const mode: StationMode = (["off", "simulated", "test", "live"] as const).find(m => m === asked) ?? "off";
  const timeZone = read("AZ_STATION_TIMEZONE") ?? "America/Chicago";

  if (mode === "simulated") {
    return {
      mode, refusal: null, baseUrl: SIMULATED_URL, apiKey: "simulated", stationId: "1", shortName: "simulated",
      streamUrl: null, sftp: { host: "station.sim", port: 2022, username: "simulated", password: "simulated" }, timeZone,
    };
  }

  const host = read("SFTP_HOST", "AZ_SFTP_HOST");
  const username = read("SFTP_USER", "AZ_SFTP_USER");
  const password = read("SFTP_PASS", "AZ_SFTP_PASS");
  const settings: StationSettings = {
    mode,
    refusal: null,
    baseUrl: read("AZURACAST_BASE_URL")?.replace(/\/+$/, "") ?? null,
    apiKey: read("AZURACAST_API_KEY"),
    stationId: read("AZURACAST_STATION_ID", "AZURACAST_STATION", "AZURACAST_STATION_SLUG"),
    shortName: read("AZURACAST_STATION_SLUG", "AZURACAST_STATION"),
    streamUrl: read("AZ_STREAM_URL"),
    sftp: host && username && password ? { host, port: Number(read("SFTP_PORT", "AZ_SFTP_PORT") ?? 2022), username, password } : null,
    timeZone,
  };

  const liveHosts = [...LIVE_HOSTS, ...(read("STATION_LIVE_HOSTS")?.toLowerCase().split(",").map(h => h.trim()) ?? [])];
  const pointsAtLive = [hostOf(settings.baseUrl), hostOf(settings.sftp?.host ?? null)].some(h => h && liveHosts.includes(h));

  if (mode === "off") {
    settings.refusal = asked === "off"
      ? "Broadcasting is switched off on this copy (STATION_MODE is not set)."
      : `Broadcasting is switched off: "${asked}" is not a station mode. Use off, simulated, test or live.`;
  } else if (mode === "test" && pointsAtLive) {
    settings.refusal = "Broadcasting is switched off: this test copy is pointed at the live station.";
  } else if (mode === "live" && env.NODE_ENV !== "production") {
    settings.refusal = "Broadcasting is switched off: the live station can only be changed by a production server.";
  } else if (!settings.baseUrl || !settings.apiKey || !settings.stationId) {
    settings.refusal = "Broadcasting is switched off: set AZURACAST_BASE_URL, AZURACAST_API_KEY and AZURACAST_STATION_ID.";
  }
  return settings;
}

/** A page in the station's own control panel, for staff to open. */
export function stationLink(page: string, s: StationSettings = stationSettings()) {
  return s.mode !== "simulated" && s.baseUrl && s.stationId ? `${s.baseUrl}/station/${s.stationId}/${page}` : null;
}

/** What staff screens may know about the station. No key, user name or password. */
export function stationStatus(s: StationSettings = stationSettings()) {
  const real = s.mode !== "simulated" && s.baseUrl;
  return {
    mode: s.mode,
    refusal: s.refusal,
    adminUrl: real ? s.baseUrl : null,
    publicUrl: real && s.shortName ? `${s.baseUrl}/public/${s.shortName}` : null,
    stationId: s.stationId,
    streamConfigured: Boolean(s.streamUrl),
  };
}

/** One line for the startup log. Never includes a key or password. */
export function describeStation(s: StationSettings = stationSettings()) {
  if (s.refusal) return `[station] mode ${s.mode}: ${s.refusal}`;
  return `[station] mode ${s.mode}: changes allowed on ${s.baseUrl}${s.sftp ? "" : " (uploads are not configured)"}`;
}
