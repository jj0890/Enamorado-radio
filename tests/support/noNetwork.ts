/**
 * Loaded before every test: nothing may connect beyond this machine. Parts of the app fall
 * back to the station's real address when none is configured, so this is not optional.
 */
import net from "net";

const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);
const connect = net.Socket.prototype.connect;

net.Socket.prototype.connect = function (this: net.Socket, ...args: any[]) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === "object"
    ? (first.path ? "localhost" : first.host ?? "localhost")
    : typeof args[1] === "string" && typeof first === "number" ? args[1] : "localhost";
  const refused = (where: string) => new Error(`Blocked: tests may not connect to ${where}`);

  // A caller that resolves names itself is judged on the address it resolves to
  if (typeof first === "object" && typeof first.lookup === "function") {
    const lookup = first.lookup;
    first.lookup = (name: string, options: any, done: any) => lookup(name, options, (error: any, address: any, family: any) => {
      const found: string[] = Array.isArray(address) ? address.map(a => a.address) : [address];
      const outside = !error && found.find(a => !LOCAL.has(a));
      done(outside ? refused(outside) : error, address, family);
    });
  } else if (!LOCAL.has(host)) {
    process.nextTick(() => this.destroy(refused(host)));
    return this;
  }
  return (connect as any).apply(this, args);
} as typeof connect;

// Checked by address as well as by socket: a proxy would otherwise carry the request out
// through a connection to this machine.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: RequestInit) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^https?:$/.test(url.protocol) && !LOCAL.has(host)) {
    throw new TypeError("fetch failed", { cause: new Error(`Blocked: tests may not connect to ${host}`) });
  }
  return realFetch(input, init);
}) as typeof fetch;
