import { describe, expect, it } from "vitest";
import { articleBySlug, byId, fmtDayMonth, fmtLongDate, fmtTime, recordings } from "../client/src/design/fixtures";

describe("design fixture formatting", () => {
  it("shows date-only values on their calendar day in station time", () => {
    expect(fmtDayMonth("2025-10-25")).toBe("25.10");
    expect(fmtLongDate("2026-12-14")).toBe("December 14, 2026");
  });

  it("formats broadcast times in America/Chicago regardless of the input offset", () => {
    expect(fmtTime("2026-12-21T18:00:00Z")).toBe("12:00");
  });

  it("keeps the archive numbered chronologically", () => {
    const byNumber = [...recordings].sort((a, b) => a.number - b.number).map(r => r.date);
    expect(byNumber).toEqual([...byNumber].sort());
  });

  it("only links to recordings and articles that exist", () => {
    for (const r of recordings) if (r.relatedArticle) expect(articleBySlug(r.relatedArticle), r.id).toBeTruthy();
    for (const slug of ["ines-calderon-in-conversation", "the-room-with-the-records", "westside-after-dark"]) {
      const a = articleBySlug(slug)!;
      if (a.companion) expect(byId(a.companion), slug).toBeTruthy();
      for (const id of a.related) expect(byId(id) ?? articleBySlug(id), `${slug} → ${id}`).toBeTruthy();
    }
  });
});
