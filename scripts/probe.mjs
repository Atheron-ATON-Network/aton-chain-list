// The probe (plan v1 section 2; zero-downtime 95b49e4e section 3): every RPC of every listed network answers eth_chainId with the
// file's chain id, and its block height moves between two reads a minute apart. ms is the eth_chainId answer time. The RPC call and the
// wait are passed in, so the rules are tested without the network.

const hex = (n) => "0x" + n.toString(16);
const height = (r) => (typeof r?.result === "string" && /^0x[0-9a-f]+$/i.test(r.result) ? BigInt(r.result) : null);
const safe = async (f) => { try { return await f(); } catch { return null; } };

/** One run over every network: [{ chainId, at, rpcs: [{ url, ok, ms }] }]. */
export async function probeAll(chains, rpc, wait, at = new Date().toISOString()) {
  const each = chains.flatMap((c) => c.rpcUrls.map((url) => ({ c, url })));
  const first = await Promise.all(each.map(async ({ c, url }) => {
    const id = await safe(() => rpc(url, "eth_chainId"));
    const b1 = await safe(() => rpc(url, "eth_blockNumber"));
    return { idOk: id?.result?.toLowerCase?.() === hex(c.chainId), ms: id && typeof id.ms === "number" ? Math.round(id.ms) : null, b1: height(b1) };
  }));
  await wait(60_000);
  const second = await Promise.all(each.map(({ url }) => safe(() => rpc(url, "eth_blockNumber"))));
  const rows = each.map(({ c, url }, i) => {
    const f = first[i], b2 = height(second[i]);
    return { chainId: c.chainId, url, ok: f.idOk && f.b1 !== null && b2 !== null && b2 > f.b1, ms: f.ms };
  });
  return chains.map((c) => ({ chainId: c.chainId, at, rpcs: rows.filter((r) => r.chainId === c.chainId).map(({ url, ok, ms }) => ({ url, ok, ms })) }));
}

/* SAFETY (security-ops-renders-2 22:20Z): the probe runs with the signing role and fetches URLs strangers submit. https only, never a
   redirect, and never an address that is loopback, private, link-local (169.254.x: the task metadata endpoint), unique-local, CGNAT,
   multicast or unspecified (IPv4-mapped and -compatible IPv6, 6to4 and Teredo refused whole, in any spelling), checked on the address the socket actually connects to (the lookup below), so DNS rebinding cannot reach
   one. A probe error is data (ok false), never echoed into the list. */
import { BlockList, isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns";
import { request } from "node:https";

// two lists: a BlockList matches an IPv4 address against IPv6 ::ffff: rules too, which would block every IPv4 address
const BLOCKED = new BlockList(), BLOCKED6 = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4]]) BLOCKED.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 96], ["::ffff:0:0", 96], ["::1", 128], ["fe80::", 10], ["fc00::", 7], ["ff00::", 8], ["64:ff9b::", 96], ["2002::", 16], ["2001::", 32]]) BLOCKED6.addSubnet(net, bits, "ipv6");

/** Whether an address must never be probed (anything that is not an IP is refused too). */
export function isBlockedAddress(ip) {
  const v = isIP(ip);
  if (v === 4) return BLOCKED.check(ip, "ipv4");
  if (v !== 6) return true;
  const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  return mapped ? BLOCKED.check(mapped[1], "ipv4") : BLOCKED6.check(ip, "ipv6");
}

/** dns.lookup that refuses a name when ANY answer is a blocked address; used as the socket's own lookup, so the checked address is the one connected to. */
export function safeLookup(host, opts, cb, resolve = dnsLookup) {
  const o = typeof opts === "number" ? { family: opts } : { ...(opts ?? {}) };
  resolve(host, { ...o, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list?.length || list.some((x) => isBlockedAddress(x.address))) return cb(Object.assign(new Error(`blocked address for ${host}`), { code: "EBLOCKED" }));
    return o.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });
}

/** A redirect is refused, never followed. */
export function refuseRedirect(status, location) {
  if (status >= 300 && status < 400) throw new Error(`redirect refused (${status})`);
}

/** A JSON-RPC call over https with ONE wall-clock limit (10 s, a trickling answer included) and a 1 MB answer limit: { result, ms }. */
export function jsonRpc(url, method, { request: send = request, wallMs = 10_000 } = {}) {
  let u;
  try { u = new URL(url); } catch { return Promise.reject(new Error("bad url")); }
  if (u.protocol !== "https:") return Promise.reject(new Error("https only"));
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if ((isIP(host) && isBlockedAddress(host)) || host === "localhost" || host.endsWith(".localhost")) return Promise.reject(new Error("blocked address"));
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] });
  const t = performance.now();
  return new Promise((resolve, reject) => {
    let wall;
    const ok = (v) => { clearTimeout(wall); resolve(v); }, fail = (e) => { clearTimeout(wall); reject(e); };
    const req = send(u, { method: "POST", lookup: safeLookup, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) } }, (res) => {
      try { refuseRedirect(res.statusCode ?? 0, res.headers.location); } catch (e) { res.resume(); return fail(e); }
      if ((res.statusCode ?? 0) < 200 || (res.statusCode ?? 0) >= 300) { res.resume(); return fail(new Error(`${res.statusCode}`)); }
      const parts = []; let n = 0;
      res.on("data", (c) => { n += c.length; if (n > 1_000_000) { req.destroy(new Error("answer too large")); } else parts.push(c); });
      res.on("end", () => { try { ok({ result: JSON.parse(Buffer.concat(parts).toString("utf8")).result, ms: performance.now() - t }); } catch (e) { fail(e); } });
      res.on("error", fail);
    });
    req.on("error", fail);
    wall = setTimeout(() => req.destroy(new Error("timeout")), wallMs);
    req.end(body);
  });
}
