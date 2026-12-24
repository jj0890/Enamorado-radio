import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from "crypto";
import { promisify } from "util";

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export const MIN_PASSWORD_LENGTH = 10;

/** Stored for an invited account that has not chosen a password. Nothing matches it. */
export const NO_PASSWORD = "invited$";

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.trim(), salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

const sameBytes = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/**
 * Accounts created before hashing still hold their password as written. Those keep
 * working unchanged and are hashed the next time the password is set.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (stored === NO_PASSWORD) return false;
  const given = password.trim();
  const [scheme, salt, key] = stored.split("$");
  if (scheme === "scrypt" && salt && key) {
    const expected = Buffer.from(key, "base64");
    return sameBytes(await scrypt(given, Buffer.from(salt, "base64"), expected.length), expected);
  }
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return sameBytes(digest(given), digest(stored));
}
