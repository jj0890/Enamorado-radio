import { describe, it, expect, afterEach, vi } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import { isPublicAddress, network, resolveScrapeTarget, BlockedUrlError } from "../server/editorial/scrapeTarget";

const PUBLIC = "93.184.216.34";

// Fake DNS and HTTP: `hosts` maps names to addresses, `redirects` maps URLs to Location values
function fakeNetwork(hosts: Record<string, string[]> = {}, redirects: Record<string, string> = {}) {
  const resolve = vi.spyOn(network, "resolve").mockImplementation(async (host) => {
    const found = hosts[host];
    if (!found) throw new Error("ENOTFOUND");
    return found.map(address => ({ address, family: address.includes(":") ? 6 : 4 }));
  });
  const probe = vi.spyOn(network, "probe").mockImplementation(async (url) =>
    redirects[url.href] ? { status: 302, location: redirects[url.href] } : { status: 200 });
  return { resolve, probe };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("isPublicAddress", () => {
  it.each([
    "127.0.0.1", "127.8.8.8", "0.0.0.0", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1",
    "169.254.169.254", "100.100.100.200", "168.63.129.16", "224.0.0.1", "255.255.255.255",
    "::", "::1", "fe80::1", "fc00::1", "fd00:ec2::254", "ff02::1",
    "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2001:db8::1",
    "not-an-address",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([PUBLIC, "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111"])("allows %s", (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
});

describe("resolveScrapeTarget", () => {
  it.each([
    "file:///etc/hosts", "ftp://example.com/", "javascript:alert(1)", "example.com/page", "",
    "http://user:pass@example.com/",
    "http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://127.1:8080/",
    "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://169.254.169.254/latest/meta-data/",
  ])("refuses %s without connecting", async (url) => {
    const { probe } = fakeNetwork({ "example.com": [PUBLIC] });
    await expect(resolveScrapeTarget(url)).rejects.toBeInstanceOf(BlockedUrlError);
    expect(probe).not.toHaveBeenCalled();
  });

  it.each([
    ["localhost", ["127.0.0.1"]],
    ["metadata.internal", ["169.254.169.254"]],
    ["intranet.example", ["10.0.0.5"]],
    ["mixed.example", [PUBLIC, "192.168.0.10"]],
    ["v6.example", ["fe80::1"]],
  ])("checks what %s resolves to", async (host, addresses) => {
    const { probe } = fakeNetwork({ [host]: addresses });
    await expect(resolveScrapeTarget(`http://${host}/`)).rejects.toBeInstanceOf(BlockedUrlError);
    expect(probe).not.toHaveBeenCalled();
  });

  it("returns a public link unchanged and connects to the addresses it checked", async () => {
    const { probe } = fakeNetwork({ "example.com": [PUBLIC] });
    await expect(resolveScrapeTarget("https://example.com/post?x=1")).resolves.toBe("https://example.com/post?x=1");
    expect(probe.mock.calls[0][1]).toEqual([{ address: PUBLIC, family: 4 }]);
  });

  it("follows public redirects, including relative ones, to the final URL", async () => {
    fakeNetwork({ "short.example": [PUBLIC], "example.com": [PUBLIC] }, {
      "http://short.example/a": "https://example.com/b",
      "https://example.com/b": "/c",
    });
    await expect(resolveScrapeTarget("http://short.example/a")).resolves.toBe("https://example.com/c");
  });

  it.each(["http://127.0.0.1/admin", "http://169.254.169.254/", "http://intranet.example/", "file:///etc/hosts"])(
    "refuses a redirect to %s", async (location) => {
      const { probe } = fakeNetwork(
        { "example.com": [PUBLIC], "intranet.example": ["10.0.0.5"] },
        { "http://example.com/go": location },
      );
      await expect(resolveScrapeTarget("http://example.com/go")).rejects.toBeInstanceOf(BlockedUrlError);
      expect(probe).toHaveBeenCalledTimes(1);
    });

  it("gives up on a redirect loop", async () => {
    const { probe } = fakeNetwork({ "example.com": [PUBLIC] }, { "http://example.com/": "http://example.com/" });
    await expect(resolveScrapeTarget("http://example.com/")).rejects.toThrow("too many times");
    expect(probe).toHaveBeenCalledTimes(6);
  });

  it("refuses a link it cannot reach, so unchecked redirects are never passed on", async () => {
    const { probe } = fakeNetwork({ "example.com": [PUBLIC] });
    probe.mockRejectedValue(new Error("ECONNRESET"));
    await expect(resolveScrapeTarget("http://example.com/")).rejects.toThrow("could not be reached");
  });
});

describe("network.probe", () => {
  it("connects only to the addresses it is given and does not follow redirects", async () => {
    const seen: string[] = [];
    const server = http.createServer((req, res) => {
      seen.push(`${req.headers.host}${req.url}`);
      res.writeHead(302, { Location: "/elsewhere" }).end();
    });
    await new Promise<void>(r => server.listen(0, "127.0.0.1", () => r()));
    const { port } = server.address() as AddressInfo;
    try {
      // The name does not exist, so this only works if no second lookup happens
      const url = new URL(`http://pinned.invalid:${port}/start`);
      const response = await network.probe(url, [{ address: "127.0.0.1", family: 4 }], AbortSignal.timeout(5000));
      expect(response).toEqual({ status: 302, location: "/elsewhere" });
      expect(seen).toEqual([`pinned.invalid:${port}/start`]);
    } finally {
      await new Promise(r => server.close(r));
    }
  });
});
