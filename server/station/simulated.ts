/**
 * A stand-in for AzuraCast and its SFTP door, used by the tests and by STATION_MODE=simulated. It answers only calls that exist in AzuraCast's
 * published API (plus the batch body AzuraCast's own screens send), so code that calls
 * something invented gets a 404 here too. It is not a substitute for testing on a real station.
 */
import { SIMULATED_URL } from "./config";

export const STATION_URL = SIMULATED_URL;

type Failure = null | "upload" | "import" | "playlist" | "schedule";

export interface Station {
  uploads: string[];
  media: Set<string>;
  playlists: { id: number; name: string; files: string[]; schedule_items: any[] }[];
  calls: string[];
  failNext: Failure;
  held: string[];
  takes(kind: Failure): boolean;
  put(remotePath: string): Promise<void>;
  fetch(url: string, init?: RequestInit): Promise<Response>;
}

export function createStation() {
  const station: Station = {
    uploads: [] as string[],                  // every SFTP upload, to catch duplicates
    media: new Set<string>(),                 // the library, as media-relative paths
    playlists: [] as { id: number; name: string; files: string[]; schedule_items: any[] }[],
    calls: [] as string[],
    failNext: null as Failure,
    held: [] as string[],                     // uploaded but not yet imported

    takes(kind: Failure): boolean {
      if (station.failNext !== kind) return false;
      station.failNext = null;
      return true;
    },

    async put(remotePath: string): Promise<void> {
      if (station.takes("upload")) throw new Error("connection reset during upload");
      station.uploads.push(remotePath);
      const media = remotePath.replace(/^.*\/media\//, "");
      if (station.takes("import")) station.held.push(media);
      else station.media.add(media);
    },

    async fetch(url: string, init: RequestInit = {}): Promise<Response> {
      const method = init.method ?? "GET";
      const route = url.slice(STATION_URL.length).replace(/^\/api\/station\/(1|simulated)\//, "");
      station.calls.push(`${method} ${route}`);
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

      // The library catches up by itself a little later
      if (method === "GET" && route === "files") {
        const answer = Array.from(station.media).map((path, i) => ({ id: i + 1, path }));
        station.held.splice(0).forEach(path => station.media.add(path));
        return json(answer);
      }
      if (method === "PUT" && route === "files/batch" && body.do === "playlist") {
        for (const list of station.playlists) {
          if (body.playlists.includes(list.id)) list.files = Array.from(new Set([...list.files, ...body.files]));
        }
        return json({ success: true });
      }
      if (method === "GET" && route.startsWith("/api/nowplaying")) {
        return json({ now_playing: null, live: { is_live: false, streamer_name: "" }, listeners: { current: 0 } });
      }
      if (method === "POST" && (route === "backend/skip" || route === "backend/disconnect")) return json({ success: true });
      if (method === "GET" && route === "playlists") return json(station.playlists);
      if (method === "POST" && route === "playlists") {
        if (station.takes("playlist")) return json({ message: "Server error" }, 500);
        const made = { id: station.playlists.length + 1, name: body.name, files: [], schedule_items: [] };
        station.playlists.push(made);
        return json(made);
      }
      const one = route.match(/^playlist\/(\d+)$/);
      if (method === "PUT" && one) {
        if (station.takes("schedule")) return json({ message: "Server error" }, 500);
        const list = station.playlists.find(p => p.id === Number(one[1]));
        if (!list) return json({ message: "Not found" }, 404);
        list.schedule_items = body.schedule_items;
        return json({ success: true });
      }
      return json({ message: "No such endpoint" }, 404);
    },
  };
  return station;
}

