/** True when two media URLs point at the same resource, resolving relative URLs first. */
export function sameMediaSource(a: string, b: string, base = "http://localhost/"): boolean {
  if (!a || !b) return false;
  try {
    return new URL(a, base).href === new URL(b, base).href;
  } catch {
    return a === b;
  }
}
