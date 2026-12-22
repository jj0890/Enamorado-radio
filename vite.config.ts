import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

/**
 * Keeps the /design exploration out of normal production builds. Tree-shaking alone drops its
 * code but still emits its fonts, so the import is replaced unless VITE_DESIGN_PREVIEW=true.
 */
function excludeDesignPreview(): Plugin {
  const STUB = "\0no-design-preview";
  let include = false;
  return {
    name: "exclude-design-preview",
    apply: "build",
    enforce: "pre",
    configResolved(config) { include = config.env.VITE_DESIGN_PREVIEW === "true"; },
    resolveId(id) { return !include && id === "./design/DesignPreview" ? STUB : null; },
    load(id) { return id === STUB ? "export default function DesignPreview() { return null; }" : null; },
  };
}

export default defineConfig({
  plugins: [
    excludeDesignPreview(),
    react(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:5001",
      "/uploads": "http://localhost:5001",
      "/stream.mp3": "http://localhost:5001",
      "/health": "http://localhost:5001",
      "/attached_assets": "http://localhost:5001",
      "/public": "http://localhost:5001",
    },
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "wouter",
      "lucide-react",
      "@tanstack/react-query",
    ],
  },
});
