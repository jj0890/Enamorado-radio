import { describe, it, expect } from "vitest";
import { sameMediaSource } from "../client/src/lib/mediaSource";

const base = "https://enamorado.example/radio";

describe("sameMediaSource", () => {
  it("treats a relative URL and its absolute form as the same source", () => {
    expect(sameMediaSource("https://enamorado.example/stream.mp3", "/stream.mp3", base)).toBe(true);
    expect(sameMediaSource("https://enamorado.example/episodes/a.mp3", "/episodes/a.mp3", base)).toBe(true);
  });
  it("detects a real source change", () => {
    expect(sameMediaSource("https://enamorado.example/episodes/a.mp3", "/stream.mp3", base)).toBe(false);
    expect(sameMediaSource("", "/stream.mp3", base)).toBe(false);
  });
  it("matches identical absolute URLs", () => {
    expect(sameMediaSource("https://cdn.example/a.mp3", "https://cdn.example/a.mp3", base)).toBe(true);
  });
});
