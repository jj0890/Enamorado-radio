import { describe, it, expect, beforeEach, vi } from "vitest";

const load = async () => {
  vi.resetModules();
  return { data: await import("../client/src/design/fixtures"), content: await import("../client/src/design/content") };
};

describe("supplying your own content", () => {
  let env: Awaited<ReturnType<typeof load>>;
  beforeEach(async () => { env = await load(); });

  it("reads plain text into questions, answers, quotes and photos", () => {
    const blocks = env.content.parseArticle("Intro line\nwrapped.\n\nQ: Why?\n\nA: Because.\n\n> Quote\n\n[photo 2 | A caption]\n\n## Heading");
    expect(blocks.map(b => b.type)).toEqual(["p", "qa-q", "qa-a", "quote", "image", "h"]);
    expect(blocks[0].text).toBe("Intro line wrapped.");
    expect(blocks[4]).toMatchObject({ image: "h2", caption: "A caption" });
  });

  it("takes over matching slots and removes placeholder prose beside your own", () => {
    const { data, content } = env;
    content.applyContent({
      article: { title: "Real title", deck: "" },
      mix: { title: "Real mix", tracklist: ["1:02:03 A - B - C"], durationMinutes: 90 },
      resident: { name: "Real Person" },
      broadcast: { programme: "Real show", date: "2027-01-09", start: "20:00", end: "22:00" },
    }, { audio: "/x.mp3" }, new Date("2027-01-01T12:00:00Z"));
    expect(data.articles[0]).toMatchObject({ slug: content.SLOTS.article, title: "Real title", deck: "" });
    expect(data.byId("006")).toMatchObject({ note: "", description: "" });
    expect(data.articles[1].deck).not.toBe(""); // untouched slots stay as placeholders
    expect(data.byId("006")).toMatchObject({ title: "Real mix", durationSec: 5400, audioUrl: "/x.mp3", tracklist: [{ at: 3723, artist: "A", title: "B - C" }] });
    expect(data.residents[1].name).toBe("Real Person");
    expect(data.recordings.some(r => r.presenter === "Marisol Vega")).toBe(false);
    expect(data.upcoming).toHaveLength(1);
    expect(data.upcoming[0].start).toBe("2027-01-10T02:00:00.000Z"); // 20:00 in San Antonio
    expect(data.NOW).toBe("2027-01-01T12:00:00.000Z");
  });

  it.each(["launch", "quiet"] as const)("leaves no dangling links in %s mode", async scenario => {
    const { data, content } = await load();
    content.applyScenario(scenario);
    const known = (id: string) => !!data.byId(id) || !!data.articleBySlug(id);
    for (const a of data.articles) expect([...a.related, ...(a.companion ? [a.companion] : [])].every(known)).toBe(true);
    for (const r of data.recordings) if (r.relatedArticle) expect(known(r.relatedArticle)).toBe(true);
    expect(data.issue.contents.every(c => known(c.slug))).toBe(true);
    if (scenario === "quiet") expect(data.upcoming).toHaveLength(0);
    else expect([data.articles.length, data.recordings.length, data.upcoming.length]).toEqual([1, 2, 1]);
  });
});
