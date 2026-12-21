import { describe, it, expect } from "vitest";
import { toPublicResident, isPubliclyListed } from "../server/publicResidents";

const row = {
  id: 7, username: "u", password: "pw-secret", email: "a@b.c",
  displayName: "DJ Nova", bio: "bio", avatarUrl: null,
  azuracastUsername: "az", azuracastPassword: "az-secret", mountPoint: "/live/x",
  azuracastStreamerId: 3, canGoLive: true, isActive: true,
  showTitle: "Late Night", showDescription: "d", genres: ["house"],
  socialLinks: { instagram: "@nova", token: "leak-me", website: " https://n.example " },
};

describe("public resident projection", () => {
  it("never exposes credentials or internal fields", () => {
    const out = JSON.stringify(toPublicResident(row));
    for (const secret of ["pw-secret", "az-secret", "a@b.c", "/live/x", "leak-me", "username", "password"]) {
      expect(out).not.toContain(secret);
    }
  });
  it("keeps showcase fields and only known link keys", () => {
    const out = toPublicResident(row);
    expect(out.displayName).toBe("DJ Nova");
    expect(out.socialLinks).toEqual({ instagram: "@nova", website: "https://n.example" });
  });
  it("hides inactive residents", () => {
    expect(isPubliclyListed({ ...row, isActive: false })).toBe(false);
  });
});
