import type { CSSProperties } from "react";

/**
 * Colour tokens per concept. The same object feeds the CSS custom properties and the
 * WCAG contrast test (tests/designTokens.test.ts), so what is documented is what ships.
 */
export interface Tokens {
  ground: string;   // page background
  band: string;     // secondary surface
  ink: string;      // primary text
  muted: string;    // secondary text
  accent: string;   // links, active state (Enamorado blue)
  live: string;     // live indicator only
  rule: string;     // hairlines
  inverse: string;  // dark surface (player bar, panels)
  onInverse: string;
  onAccent: string;
}

export type ConceptId = "magazine" | "archive" | "journal";

export const tokens: Record<ConceptId, Tokens> = {
  magazine: {
    ground: "#FBFAF6", band: "#EFEDE5", ink: "#111111", muted: "#5A5A55", accent: "#2449A5",
    live: "#B83228", rule: "#111111", inverse: "#111111", onInverse: "#FFFFFF", onAccent: "#FFFFFF",
  },
  archive: {
    ground: "#F4F0E6", band: "#EBE6D7", ink: "#171717", muted: "#5F5F59", accent: "#2449A5",
    live: "#B83228", rule: "#171717", inverse: "#171717", onInverse: "#F4F0E6", onAccent: "#FFFFFF",
  },
  journal: {
    ground: "#FAF8F2", band: "#F1EDE0", ink: "#14263D", muted: "#586070", accent: "#2449A5",
    live: "#B83228", rule: "#C9C3B0", inverse: "#14263D", onInverse: "#FAF8F2", onAccent: "#FFFFFF",
  },
};

export const cssVars = (t: Tokens): CSSProperties =>
  ({
    "--ground": t.ground, "--band": t.band, "--ink": t.ink, "--muted": t.muted, "--accent": t.accent,
    "--live": t.live, "--rule": t.rule, "--inverse": t.inverse, "--on-inverse": t.onInverse, "--on-accent": t.onAccent,
  }) as CSSProperties;

// ── WCAG 2.x contrast ────────────────────────────────────────────────────────
const lin = (c: number) => (c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
export function luminance(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
