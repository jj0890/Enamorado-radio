// Public projection of a resident. This is an allowlist: anything not named here
// (passwords, AzuraCast credentials, email, mount point, flags) can never be sent.
const SAFE_LINK_KEYS = ["instagram", "soundcloud", "mixcloud", "bandcamp", "website", "twitter"];

export function toPublicResident(r: any) {
  const links: Record<string, string> = {};
  if (r.socialLinks && typeof r.socialLinks === "object") {
    for (const k of SAFE_LINK_KEYS) {
      const v = (r.socialLinks as Record<string, unknown>)[k];
      if (typeof v === "string" && v.trim()) links[k] = v.trim();
    }
  }
  return {
    id: r.id as number,
    displayName: r.displayName as string,
    showTitle: (r.showTitle ?? null) as string | null,
    showDescription: (r.showDescription ?? null) as string | null,
    bio: (r.bio ?? null) as string | null,
    avatarUrl: (r.avatarUrl ?? null) as string | null,
    genres: Array.isArray(r.genres) ? (r.genres as string[]) : [],
    socialLinks: links,
  };
}

export const isPubliclyListed = (r: any) => r.isActive !== false;
