/**
 * The only doors to the station. Every API call and every SFTP session goes through here,
 * so a copy that may not change the station has no way to.
 */
import SftpClient from "ssh2-sftp-client";
import { stationSettings } from "./config";
import { createStation } from "./simulated";

export class StationUnavailable extends Error {
  status = 503;
}

let simulator: ReturnType<typeof createStation> | null = null;
/** The stand-in used in simulated mode. */
export const simulatedStation = () => (simulator ??= createStation());

/** `path` starts with "/api/". Anything but reading needs a mode that allows changes. */
export async function stationFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const settings = stationSettings();
  const method = (init.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD" && settings.refusal) throw new StationUnavailable(settings.refusal);
  if (!settings.baseUrl) throw new StationUnavailable(settings.refusal ?? "No station address is configured.");

  const headers = { Accept: "application/json", ...(init.headers as Record<string, string> | undefined), ...(settings.apiKey ? { "X-API-Key": settings.apiKey } : {}) };
  const url = `${settings.baseUrl}${path}`;
  return settings.mode === "simulated" ? simulatedStation().fetch(url, { ...init, headers }) : fetch(url, { ...init, headers });
}

/** Calls the API and returns the parsed answer, or throws with the station's status. */
export async function stationJson<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await stationFetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`AzuraCast answered ${response.status} to ${method} ${path}`);
  return (await response.json().catch(() => null)) as T;
}

/** A connected SFTP session on the station. The caller ends it. */
export async function openStationSftp(): Promise<SftpClient> {
  const settings = stationSettings();
  if (settings.refusal) throw new StationUnavailable(settings.refusal);
  if (!settings.sftp) throw new StationUnavailable("Uploads are not configured: set SFTP_HOST, SFTP_USER and SFTP_PASS.");

  if (settings.mode === "simulated") {
    const put = async (_local: unknown, remote: string) => { await simulatedStation().put(remote); return remote; };
    return { put, fastPut: put, async mkdir() {}, async list() { return []; }, async end() {} } as unknown as SftpClient;
  }
  const sftp = new SftpClient();
  try {
    await sftp.connect({ ...settings.sftp, readyTimeout: 10_000 });
  } catch (error) {
    await sftp.end().catch(() => {});
    throw error;
  }
  return sftp;
}

/** Where the configured station keeps its media. There is no built-in station name. */
export function stationMediaDir(root = "/var/azuracast"): string {
  const { shortName } = stationSettings();
  if (!shortName) throw new StationUnavailable("Set AZURACAST_STATION_SLUG to the station's short name before uploading.");
  return `${root}/stations/${shortName}/media`;
}
