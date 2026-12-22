import { describe, it, expect } from "vitest";
import { tokens, contrast, type ConceptId } from "../client/src/design/tokens";

// Every text/surface pairing used by the concepts must meet WCAG 2.x AA (4.5:1 normal text).
// Primary text is held to AAA (7:1).
const pairs: [string, (t: (typeof tokens)[ConceptId]) => [string, string], number][] = [
  ["ink on ground", t => [t.ink, t.ground], 7],
  ["ink on band", t => [t.ink, t.band], 7],
  ["muted on ground", t => [t.muted, t.ground], 4.5],
  ["muted on band", t => [t.muted, t.band], 4.5],
  ["accent on ground", t => [t.accent, t.ground], 4.5],
  ["accent on band", t => [t.accent, t.band], 4.5],
  ["live on ground", t => [t.live, t.ground], 4.5],
  ["on-accent on accent", t => [t.onAccent, t.accent], 4.5],
  ["on-inverse on inverse", t => [t.onInverse, t.inverse], 7],
];

describe("design tokens meet WCAG AA", () => {
  for (const id of Object.keys(tokens) as ConceptId[]) {
    for (const [name, pick, min] of pairs) {
      it(`${id}: ${name} >= ${min}:1`, () => {
        const [fg, bg] = pick(tokens[id]);
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(min);
      });
    }
  }
});
