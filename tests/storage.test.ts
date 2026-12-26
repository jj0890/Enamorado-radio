import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import http from "http";
import type { AddressInfo } from "net";
import { createRequire } from "module";
import { cp, mkdir, mkdtemp, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../shared/schema";

// Backing up the database with its files, losing the originals, and restoring both somewhere else.
const h = vi.hoisted(() => ({ db: null as any }));
vi.mock("../server/db", () => ({ get db() { return h.db; } }));
const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api");

let work = "";
beforeAll(async () => { work = await mkdtemp(path.join(os.tmpdir(), "storage-test-")); });
afterAll(async () => {
  delete process.env.FILES_DIR;
  await rm(work, { recursive: true, force: true });
});

/** The app's modules as they would load on a server configured with this folder. */
async function appWith(filesDir: string) {
  process.env.FILES_DIR = filesDir;
  vi.resetModules();
  return {
    paths: await import("../server/filePaths"),
    check: await import("../server/fileCheck"),
    radio: await import("../server/radio/routes"),
  };
}

describe("production storage settings", () => {
  it("refuses anything that would lose uploads, and leaves development alone", async () => {
    const { storageProblem } = (await appWith(work)).paths;
    const production = (FILES_DIR?: string) => storageProblem({ NODE_ENV: "production", FILES_DIR }, "/srv/app");
    expect(storageProblem({ NODE_ENV: "development" })).toBeNull();
    expect(production()).toContain("not set");
    expect(production("data")).toContain("full path");
    expect(production("/srv/app/")).toContain("app folder");
    expect(production(path.join(work, "not-attached"))).toContain("Is the volume attached?");
    await writeFile(path.join(work, "a-file"), "x");
    expect(production(path.join(work, "a-file"))).toContain("not a folder");
    expect(production(work)).toBeNull();
  });

  it("finds a moved file only inside the storage folders", async () => {
    const root = path.join(work, "move");
    await mkdir(path.join(root, "submissions"), { recursive: true });
    await writeFile(path.join(root, "submissions", "take.wav"), "x");
    await writeFile(path.join(root, "secret"), "x");
    const { resolveStoredFile } = (await appWith(root)).paths;
    expect(resolveStoredFile("/old/uploads/volume/submissions/take.wav")).toBe(path.join(root, "submissions", "take.wav"));
    expect(resolveStoredFile("/old/submissions/../secret")).toBe("/old/submissions/../secret");
    expect(resolveStoredFile("/old/elsewhere/take.wav")).toBe("/old/elsewhere/take.wav");
  });
});

describe("restoring a backup", () => {
  it("brings back recordings and artwork with their records, even under another folder", async () => {
    const original = path.join(work, "original"), backup = path.join(work, "backup"), restored = path.join(work, "restored");
    const recording = path.join(original, "submissions", "episode one.wav");
    for (const [file, body] of [
      [recording, "the recording"], [path.join(original, "public", "artwork", "cover.png"), "art"],
      [path.join(original, "uploads", "editorial", "photo one.jpg"), "photo"],
    ]) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, body);
    }

    const before = new PGlite();
    const db = drizzle(before, { schema });
    await (await pushSchema(schema, db)).apply();
    const [episode] = await db.insert(schema.episodes).values({
      title: "One", hostName: "Dee", airDate: new Date(), duration: 60, audioUrl: "/api/episodes/1/audio",
      genre: "Cumbia", status: "published", artworkUrl: "/artwork/cover.png",
    }).returning();
    await db.insert(schema.episodeSubmissions).values({
      residentName: "Dee", title: "One", genre: "Cumbia", audioFilePath: recording, archiveEpisodeId: episode.id,
    });
    await db.insert(schema.editorialProjects).values({
      title: "Essay", type: "essay",
      content: '<p><img src="/uploads/editorial/photo%20one.jpg"> <img src="https://images.example/uploads/elsewhere.jpg"></p>',
    });
    const query = (pg: PGlite) => (sql: string) => pg.query(sql) as Promise<{ rows: any[] }>;
    const first = await (await appWith(original)).check.checkFiles(query(before));
    expect(first).toMatchObject({ checked: 3, missing: [] });

    // Back up both, lose the originals, restore into a new database and a different folder
    const dump = await before.dumpDataDir();
    await cp(original, backup, { recursive: true });
    await before.close();
    await rm(original, { recursive: true, force: true });
    await cp(backup, restored, { recursive: true });
    const after = new PGlite({ loadDataDir: dump });
    h.db = drizzle(after, { schema });
    const app = await appWith(restored);
    expect(await app.check.checkFiles(query(after))).toMatchObject({ checked: 3, missing: [] });

    const server = express();
    app.radio.registerRadioDesk(server);
    const listening = http.createServer(server);
    await new Promise<void>(r => listening.listen(0, "127.0.0.1", r));
    const played = await fetch(`http://127.0.0.1:${(listening.address() as AddressInfo).port}/api/episodes/${episode.id}/audio`);
    expect(played.status).toBe(200);
    expect(await played.text()).toBe("the recording");
    await new Promise(r => listening.close(r));

    // And what a restore forgot is named
    await rm(path.join(restored, "public", "artwork", "cover.png"));
    expect((await app.check.checkFiles(query(after))).missing).toEqual([
      { table: "episodes", id: episode.id, file: "/artwork/cover.png" },
    ]);
    await after.close();
  }, 60_000);
});

describe("media referenced by name", () => {
  it("finds file names with spaces, and reports the ones a server would not have", async () => {
    const { checkFiles } = await import("../server/fileCheck");
    const rows: Record<string, unknown>[] = [
      { id: 1, audio: "/attached_assets/no such mix (1).mp3" },
      { id: 2, body: "Listen at /episodes/gone.mp3, or see /episode/12 and https://example.com/uploads/x.jpg" },
    ];
    const report = await checkFiles(async sql => ({
      rows: sql.includes("information_schema") ? [{ table_name: "t" }] : rows.map(row => ({ row })),
    }));
    expect(report.missing.map(m => m.file)).toEqual(["/attached_assets/no such mix (1).mp3", "/episodes/gone.mp3"]);
  });
});
