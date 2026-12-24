// Decides which links may be handed to the scraper: public http(s) destinations only.
//
// This covers the link itself and the redirects this server can observe. The
// scraper resolves and fetches the page again on its own, so it should also be
// run with outbound access limited to the public internet.
import { lookup } from "dns/promises";
import http from "http";
import https from "https";
import { BlockList, isIP } from "net";

export class BlockedUrlError extends Error {}

type Address = { address: string; family: number };

const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 8000;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

const nonPublicV4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) {
  nonPublicV4.addSubnet(network, prefix, "ipv4");
}
nonPublicV4.addAddress("168.63.129.16", "ipv4"); // cloud platform service in a public range

// IPv6 is allow-listed: global unicast, minus tunnelling and documentation blocks
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const nonPublicV6 = new BlockList();
for (const [network, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) {
  nonPublicV6.addSubnet(network, prefix, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !nonPublicV4.check(address, "ipv4");
  if (family === 6) return globalV6.check(address, "ipv6") && !nonPublicV6.check(address, "ipv6");
  return false;
}

// Network access, kept in one object so tests can replace it
export const network = {
  resolve: (host: string): Promise<Address[]> => lookup(host, { all: true, verbatim: true }),

  /** One request with no redirect following, connected only to the given addresses. */
  probe: (url: URL, addresses: Address[], signal: AbortSignal) =>
    new Promise<{ status: number; location?: string }>((resolve, reject) => {
      const client = url.protocol === "https:" ? https : http;
      const request = client.request(url, {
        agent: false,
        signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)", Accept: "text/html,*/*" },
        // Reuse the checked addresses instead of resolving the name a second time
        lookup: ((_host: string, options: { all?: boolean }, done: (...args: any[]) => void) => {
          if (options.all) done(null, addresses);
          else done(null, addresses[0].address, addresses[0].family);
        }) as any,
      }, (response) => {
        resolve({ status: response.statusCode ?? 0, location: response.headers.location });
        response.destroy();
      });
      request.on("error", reject);
      request.end();
    }),
};

async function publicAddressesFor(url: URL): Promise<Address[]> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BlockedUrlError("Only http and https links can be fetched");
  }
  if (url.username || url.password) {
    throw new BlockedUrlError("Links that contain a username or password can't be fetched");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: Address[];
  if (isIP(host)) {
    addresses = [{ address: host, family: isIP(host) }];
  } else {
    addresses = await network.resolve(host).catch(() => {
      throw new BlockedUrlError("That link's host name could not be found");
    });
  }

  // Every address must be public: the connection could use any of them
  if (!addresses.length || !addresses.every(a => isPublicAddress(a.address))) {
    throw new BlockedUrlError("Only public web addresses can be fetched");
  }
  return addresses;
}

function parse(value: string, base?: URL): URL {
  try {
    return new URL(value, base);
  } catch {
    throw new BlockedUrlError("Enter a full http or https link");
  }
}

/** Follows redirects, checking every hop, and returns the final URL. */
export async function resolveScrapeTarget(raw: string): Promise<string> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = parse(raw);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const addresses = await publicAddressesFor(url);
    const response = await network.probe(url, addresses, signal).catch(() => {
      throw new BlockedUrlError("That link could not be reached");
    });
    if (!REDIRECT_STATUSES.includes(response.status) || !response.location) return url.href;
    url = parse(response.location, url);
  }
  throw new BlockedUrlError("That link redirects too many times");
}
