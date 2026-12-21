// All editorial scheduling is expressed in the station's timezone; the database
// stores unambiguous UTC instants.
export const STATION_TZ = "America/Chicago";

function wallParts(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(date)) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  return p;
}

function offsetMs(date: Date, tz: string): number {
  const p = wallParts(date, tz);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wallAsUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** "2026-07-04T18:00" typed as station wall-clock time -> UTC ISO instant. */
export function stationLocalToIso(local: string, tz = STATION_TZ): string {
  const [d, t] = local.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [h, min] = t.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, day, h, min);
  let utc = guess - offsetMs(new Date(guess), tz);
  utc = guess - offsetMs(new Date(utc), tz); // second pass settles DST boundaries
  return new Date(utc).toISOString();
}

/** UTC ISO instant -> "YYYY-MM-DDTHH:mm" in station wall-clock time. */
export function isoToStationLocal(iso: string, tz = STATION_TZ): string {
  const p = wallParts(new Date(iso), tz);
  const z = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${z(p.month)}-${z(p.day)}T${z(p.hour)}:${z(p.minute)}`;
}

export function formatStationTime(iso: string, tz = STATION_TZ): string {
  return (
    new Date(iso).toLocaleString("en-US", { timeZone: tz, dateStyle: "medium", timeStyle: "short" }) + " CT"
  );
}
