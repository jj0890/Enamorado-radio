import { describe, it, expect } from "vitest";
import { stationLocalToIso, isoToStationLocal } from "../shared/stationTime";

describe("station time (America/Chicago)", () => {
  it("6 pm in summer is 23:00 UTC", () => {
    expect(stationLocalToIso("2026-07-04T18:00")).toBe("2026-07-04T23:00:00.000Z");
  });
  it("6 pm in winter is 00:00 UTC the next day", () => {
    expect(stationLocalToIso("2026-12-20T18:00")).toBe("2026-12-21T00:00:00.000Z");
  });
  it("round-trips back to the same wall-clock value", () => {
    for (const local of ["2026-07-04T18:00", "2026-12-20T09:30", "2026-03-08T12:00", "2026-11-01T12:00"]) {
      expect(isoToStationLocal(stationLocalToIso(local))).toBe(local);
    }
  });
  it("does not show UTC clock time as local time", () => {
    expect(isoToStationLocal("2026-07-04T23:00:00.000Z")).toBe("2026-07-04T18:00");
  });
});
