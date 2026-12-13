// The probe and the list builder (plan v1 sections 2 and 4; zero-downtime 95b49e4e sections 3 and 4; the site's reader, aton-chain-web
// #276): nothing here touches the network; the RPC call and the clock are passed in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { probeAll } from "../scripts/probe.mjs";
import { foldProbes, buildList, envelopeFor } from "../scripts/build.mjs";

const MONAD = { chainId: 143, chainName: "Monad", nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 }, rpcUrls: ["https://a.example", "https://b.example"], blockExplorerUrls: ["https://monadscan.com"], status: "supported", submittedAt: "2026-12-13", promotedAt: "2026-12-13" };
const NEW = { ...MONAD, chainId: 9, chainName: "Nine", rpcUrls: ["https://n.example"], status: "probation", submittedAt: "2026-12-04" };

// a fake RPC: chain id per host, a block height that moves on each call unless the host is frozen
function fakeRpc({ ids = {}, frozen = new Set(), down = new Set() } = {}) {
  const h = {};
  return async (url, method) => {
    if (down.has(url)) throw new Error("down");
    if (method === "eth_chainId") return { result: "0x" + (ids[url] ?? 143).toString(16), ms: 40 };
    h[url] = (h[url] ?? 100) + (frozen.has(url) ? 0 : 1);
    return { result: "0x" + h[url].toString(16), ms: 40 };
  };
}
const noWait = async () => {};

test("an RPC passes only with the right chain id and blocks that move", async () => {
  const run = await probeAll([MONAD], fakeRpc({ ids: { "https://b.example": 1 } }), noWait, "2026-12-13T22:00:00Z");
  assert.deepEqual(run, [{ chainId: 143, at: "2026-12-13T22:00:00Z", rpcs: [{ url: "https://a.example", ok: true, ms: 40 }, { url: "https://b.example", ok: false, ms: 40 }] }]);
  const frozen = await probeAll([MONAD], fakeRpc({ frozen: new Set(["https://a.example"]), down: new Set(["https://b.example"]) }), noWait, "2026-12-13T22:00:00Z");
  assert.deepEqual(frozen[0].rpcs.map((r) => [r.ok, r.ms]), [[false, 40], [false, null]]);
});

test("the two block reads are a wait apart, once for every RPC", async () => {
  let waits = 0;
  await probeAll([MONAD, NEW], fakeRpc(), async (ms) => { assert.equal(ms, 60_000); waits++; }, "2026-12-13T22:00:00Z");
  assert.equal(waits, 1);
});

test("folding: a day's share is probes with at least one RPC passing; uptime only after 30 days, never 0 before", () => {
  let p = { v: 1, chains: {} };
  p = foldProbes(p, [{ chainId: 143, at: "2026-12-13T22:00:00Z", rpcs: [{ url: "https://a.example", ok: true, ms: 40 }, { url: "https://b.example", ok: false, ms: null }] }]);
  p = foldProbes(p, [{ chainId: 143, at: "2026-12-13T22:10:00Z", rpcs: [{ url: "https://a.example", ok: false, ms: null }, { url: "https://b.example", ok: false, ms: null }] }]);
  const c = p.chains["143"];
  assert.equal(c.days.length, 30);
  assert.deepEqual(c.days.slice(0, 29), Array(29).fill(null));
  assert.equal(c.days[29], 0.5);
  assert.equal(c.uptime, null);
  assert.deepEqual(c.rpcs, [{ url: "https://a.example", ok: false, ms: null, at: "2026-12-13T22:10:00Z" }, { url: "https://b.example", ok: false, ms: null, at: "2026-12-13T22:10:00Z" }]);
});

test("folding keeps 30 days and gives uptime once 30 days are probed", () => {
  let p = { v: 1, chains: {} };
  for (let d = 0; d < 31; d++) {
    const at = new Date(Date.UTC(2026, 10, 13 + d, 12)).toISOString();
    p = foldProbes(p, [{ chainId: 143, at, rpcs: [{ url: "https://a.example", ok: d !== 30, ms: 40 }] }]);
  }
  const c = p.chains["143"];
  assert.equal(Object.keys(c.daily).length, 30);
  assert.equal(c.days[29], 0);
  assert.equal(c.uptime, 96.67);
});

test("the list: no removed network, each file's own RPC order, probation's day from its submission", () => {
  const list = buildList([MONAD, NEW, { ...MONAD, chainId: 7, chainName: "Gone", status: "removed" }], 4, "2026-12-13T22:00:00Z");
  assert.equal(list.version, 4);
  assert.deepEqual(list.chains.map((c) => c.chainId), [143, 9]);
  assert.deepEqual(list.chains[0].rpcUrls, ["https://a.example", "https://b.example"]);
  assert.equal(list.chains[1].day, 10);
  assert.equal(list.chains[0].day, undefined);
  assert.equal("signed" in list, false);
});

test("the envelope: canonical (sorted keys, no spaces), sha256 of the list bytes, 7 days to expiry", () => {
  const bytes = Buffer.from(JSON.stringify({ version: 4 }));
  const env = envelopeFor(bytes, 4, "a", "2026-12-13T22:00:00.000Z");
  assert.equal(env, JSON.stringify({ expiresAt: "2026-12-20T22:00:00.000Z", issuedAt: "2026-12-13T22:00:00.000Z", keyId: "a", list: "chain-list.aton-chain.com", sha256: createHash("sha256").update(bytes).digest("hex"), v: 1, version: 4 }));
  assert.ok(Buffer.byteLength(env) <= 4096);
});

test("one run: the entries probed, folded and built; the list bytes are what the envelope hashes; the version moves up by one", async () => {
  const { runOnce } = await import("../scripts/run.mjs");
  const prev = { version: 6 };
  const out = await runOnce({ entries: [MONAD, NEW], prevList: prev, prevProbes: null, rpc: fakeRpc({ ids: { "https://n.example": 9 } }), wait: noWait, now: "2026-12-13T22:00:00.000Z", keyId: "a" });
  const list = JSON.parse(out.list.toString("utf8"));
  assert.equal(list.version, 7);
  assert.deepEqual(list.chains.map((c) => c.chainId), [143, 9]);
  const probes = JSON.parse(out.probes.toString("utf8"));
  assert.deepEqual(Object.keys(probes.chains).sort(), ["143", "9"]);
  assert.equal(probes.chains["9"].rpcs[0].ok, true);
  assert.equal(JSON.parse(out.envelope).sha256, createHash("sha256").update(out.list).digest("hex"));
  assert.equal(JSON.parse(out.envelope).version, 7);
});

test("a first run starts at version 1", async () => {
  const { runOnce } = await import("../scripts/run.mjs");
  const out = await runOnce({ entries: [MONAD], prevList: null, prevProbes: null, rpc: fakeRpc(), wait: noWait, now: "2026-12-13T22:00:00.000Z", keyId: "a" });
  assert.equal(JSON.parse(out.list.toString("utf8")).version, 1);
});
