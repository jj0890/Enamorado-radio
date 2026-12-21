import { describe, it, expect, beforeEach } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { createRequire } from "module";
import { eq } from "drizzle-orm";
import {
  editorialProjects, editorialRevisions, magazineContent, contributors,
} from "../shared/schema";
import { publishDueProjects, publishProjectNow, PublishBlockedError } from "../server/editorial/publishing";

// drizzle-kit's ESM build cannot load under vitest; its CommonJS build can
const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");

const jsonBody = JSON.stringify([
  { id: "1", type: "paragraph", content: [{ type: "text", text: "Untouched draft body", styles: {} }] },
]);

const past = new Date(Date.now() - 60_000);
const future = new Date(Date.now() + 3_600_000);

let db: any;

beforeEach(async () => {
  const client = new PGlite();
  db = drizzle(client);
  const { apply } = await pushSchema({ editorialProjects, editorialRevisions, magazineContent, contributors }, db);
  await apply();
});

async function seed() {
  const rows = await db.insert(editorialProjects).values([
    { title: "Due essay (JSON body)", type: "essay", status: "ready", scheduledAt: past, content: jsonBody },
    { title: "Due interview", type: "interview", status: "ready", scheduledAt: past, interviewee: "Ana Ruiz", content: "<p>Hi</p><script>x()</script>" },
    { title: "Not yet due", type: "essay", status: "ready", scheduledAt: future, content: "<p>later</p>" },
    { title: "Due but still in edit", type: "essay", status: "in-progress", scheduledAt: past, content: "<p>wip</p>" },
    { title: "Due but unreadable", type: "essay", status: "ready", scheduledAt: past, content: "[corrupt" },
  ]).returning();
  return Object.fromEntries(rows.map((r: any) => [r.title, r]));
}

const statusOf = async (id: number) =>
  (await db.select().from(editorialProjects).where(eq(editorialProjects.id, id)))[0];

describe("scheduled publishing", () => {
  it("two simultaneous workers publish each due article exactly once", async () => {
    const p = await seed();
    const [a, b] = await Promise.all([publishDueProjects(db), publishDueProjects(db)]);

    const publishedTitles = [...a.published, ...b.published].map((x: any) => x.title).sort();
    expect(publishedTitles).toEqual(["Due essay (JSON body)", "Due interview"]);
    expect([...a.blocked, ...b.blocked]).toHaveLength(1);

    expect((await statusOf(p["Not yet due"].id)).status).toBe("ready");
    expect((await statusOf(p["Due but still in edit"].id)).status).toBe("in-progress");
    expect((await statusOf(p["Due but unreadable"].id)).status).toBe("ready");
    expect((await statusOf(p["Due essay (JSON body)"].id)).status).toBe("published");
  });

  it("normalizes an untouched JSON body and keeps the original as a revision", async () => {
    const p = await seed();
    await publishDueProjects(db);
    const essay = await statusOf(p["Due essay (JSON body)"].id);
    expect(essay.content).toBe("<p>Untouched draft body</p>");
    expect(essay.wordCount).toBe(3);
    const revs = await db.select().from(editorialRevisions).where(eq(editorialRevisions.projectId, essay.id));
    expect(revs.some((r: any) => r.label === "Original before publish" && r.content === jsonBody)).toBe(true);
  });

  it("matches manual publishing: magazine entry, contributor, sanitized body", async () => {
    const p = await seed();
    await publishDueProjects(db);
    const interview = await statusOf(p["Due interview"].id);
    expect(interview.content).toBe("<p>Hi</p>");
    expect(interview.magazineContentId).toBeTruthy();
    expect(await db.select().from(magazineContent)).toHaveLength(1);
    expect(await db.select().from(contributors)).toHaveLength(1);
  });

  it("manual publish refuses an unreadable body", async () => {
    const p = await seed();
    await expect(publishProjectNow(db, p["Due but unreadable"].id)).rejects.toBeInstanceOf(PublishBlockedError);
    expect((await statusOf(p["Due but unreadable"].id)).status).toBe("ready");
  });
});
