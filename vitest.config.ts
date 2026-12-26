// A proxy set in the developer's shell would carry requests past the network guard, so tests
// run without one. Station settings are cleared for the same reason. This runs before the
// test processes start, which is when Node reads its proxy settings.
for (const name of Object.keys(process.env)) {
  if (/^(https?|all|no)_proxy$|^NODE_USE_ENV_PROXY$|^npm_config_(https?_)?proxy$|^(STATION|AZURACAST|AZ_|SFTP)/i.test(name)) delete process.env[name];
}
process.env.NODE_OPTIONS = (process.env.NODE_OPTIONS ?? "").replace(/--use-env-proxy\b/g, "").trim();

import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/support/noNetwork.ts"],
    // Each database test file builds its own database, which is slow when several run at once
    hookTimeout: 60_000,
    environment: "node",
  },
});
