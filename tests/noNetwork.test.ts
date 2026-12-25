import { describe, it, expect } from "vitest";

describe("the test run is cut off from the network", () => {
  it("refuses to connect anywhere but this machine", async () => {
    // TEST-NET-1, reserved for documentation: nothing is there to reach even if the guard failed
    const error = await fetch("http://192.0.2.1/").catch(e => e);
    expect(String(error.cause ?? error)).toContain("Blocked: tests may not connect to 192.0.2.1");
  });
});
