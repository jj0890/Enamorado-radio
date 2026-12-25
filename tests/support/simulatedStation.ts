/**
 * A stand-in for AzuraCast and its SFTP door. It answers only calls that exist in AzuraCast's
 * published API (plus the batch body AzuraCast's own screens send), so code that calls
 * something invented gets a 404 here too. It is not a substitute for testing on a real station.
 */
export const STATION_URL = "http://station.sim";

export function createStation() {
  const station = {
    uploads: [] as string[],                  // every SFTP upload, to catch duplicates
    media: new Set<string>(),                 // the library, as media-relative paths
    playlists: [] as { id: number; name: string; files: string[]; schedule_items: any[] }[],
    calls: [] as string[],
    failNext: null as null | "upload" | "import" | "playlist" | "schedule",
    held: [] as string[],                     // uploaded but not yet imported

    takes(kind: typeof station.failNext) {
      if (station.failNext !== kind) return false;
      station.failNext = null;
      return true;
    },

    async put(remotePath: string) {
      if (station.takes("upload")) throw new Error("connection reset during upload");
      station.uploads.push(remotePath);
      const media = remotePath.replace(/^.*\/media\//, "");
      if (station.takes("import")) station.held.push(media);
      else station.media.add(media);
    },

    async fetch(url: string, init: RequestInit = {}): Promise<Response> {
      const method = init.method ?? "GET";
      const route = url.slice(STATION_URL.length).replace(/^\/api\/station\/1\//, "");
      station.calls.push(`${method} ${route}`);
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

      // The library catches up by itself a little later
      if (method === "GET" && route === "files") {
        const answer = [...station.media].map((path, i) => ({ id: i + 1, path }));
        station.held.splice(0).forEach(path => station.media.add(path));
        return json(answer);
      }
      if (method === "PUT" && route === "files/batch" && body.do === "playlist") {
        for (const list of station.playlists) {
          if (body.playlists.includes(list.id)) list.files = [...new Set([...list.files, ...body.files])];
        }
        return json({ success: true });
      }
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

/** One second of a quiet 440 Hz tone, as a WAV file. */
export function syntheticAudio(seconds = 1): Buffer {
  const rate = 8000, samples = rate * seconds, data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 3000), i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + data.length, 4); header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
