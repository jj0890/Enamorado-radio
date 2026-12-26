import { describe, it, expect, vi } from "vitest";
import { createReadiness, type Probes } from "../server/readiness";

vi.mock("../server/schemaVerify", () => ({ verifySchema: (query: (sql: string) => Promise<any>) => query("findings").then(r => r.rows) }));

function setup(changes: Partial<Probes> = {}) {
  const clock = { at: 1_000_000 };
  const state = { down: false, findings: [] as object[], asked: [] as string[] };
  const readiness = createReadiness({
    query: async sql => {
      state.asked.push(sql);
      if (state.down) throw new Error("connection refused at db.internal.example");
      return { rows: sql === "findings" ? state.findings : [] };
    },
    schedulerAlive: () => clock.at - 60_000,
    storage: () => null,
    now: () => clock.at,
    log: () => {},
    ...changes,
  });
  return { readiness, clock, state };
}

describe("readiness", () => {
  it("is ok when everything works, and looks at the structure only once", async () => {
    const { readiness, clock, state } = setup();
    expect((await readiness()).ok).toBe(true);
    clock.at += 10_000;
    expect((await readiness()).ok).toBe(true);
    expect(state.asked).toEqual(["select 1", "findings", "select 1"]);
  });

  it("answers repeated calls from the last result for a few seconds", async () => {
    const { readiness, state } = setup();
    await Promise.all([readiness(), readiness(), readiness()]);
    await readiness();
    expect(state.asked).toEqual(["select 1", "findings"]);
  });

  it("names what failed without saying why", async () => {
    const { readiness, clock, state } = setup();
    state.down = true;
    const down = await readiness();
    expect(down).toEqual({ ok: false, checks: { database: "failed", schema: "failed", storage: "ok", scheduler: "ok" } });
    expect(JSON.stringify(down)).not.toContain("internal");
    state.down = false;
    clock.at += 10_000;
    expect((await readiness()).ok).toBe(true);
  });

  it("fails on a critical difference in structure but not on a warning", async () => {
    const { readiness, clock, state } = setup();
    state.findings = [{ severity: "critical", table: "users", problem: "column id is missing" }];
    expect((await readiness()).checks.schema).toBe("failed");
    state.findings = [{ severity: "warning", table: "users", problem: "extra index" }];
    clock.at += 10_000;
    expect((await readiness()).checks.schema).toBe("ok");
  });

  it("notices missing storage and a silent or unstarted scheduler", async () => {
    expect((await setup({ storage: () => "no volume" }).readiness()).checks.storage).toBe("failed");
    expect((await setup({ schedulerAlive: () => null }).readiness()).checks.scheduler).toBe("failed");
    expect((await setup({ schedulerAlive: () => 1_000_000 - 4 * 60_000 }).readiness()).checks.scheduler).toBe("failed");
  });

  it("does not wait for a database that never answers", async () => {
    vi.useFakeTimers();
    try {
      const { readiness } = setup({ query: () => new Promise(() => {}) });
      const answer = readiness();
      await vi.advanceTimersByTimeAsync(3000);
      expect((await answer).checks.database).toBe("failed");
    } finally {
      vi.useRealTimers();
    }
  });
});
