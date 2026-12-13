// The probe's safety (security-ops-renders-2 22:20Z): it runs WITH the signing role and fetches URLs that strangers submit, so: https
// only, never a redirect, and never a host that resolves to a loopback, private, link-local (169.254.x, the task metadata endpoint) or
// unique-local address, checked on the address actually connected to (no DNS rebinding); a probe error is data, never echoed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isBlockedAddress, safeLookup, jsonRpc } from "../scripts/probe.mjs";
import { probeAll } from "../scripts/probe.mjs";

test("blocked addresses: loopback, private, link-local, metadata, unique-local, unspecified, mapped and CGNAT", () => {
  for (const a of ["127.0.0.1", "127.8.9.1", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "169.254.170.2", "0.0.0.0", "100.64.0.1",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:169.254.169.254"])
    assert.equal(isBlockedAddress(a), true, a);
  for (const a of ["1.1.1.1", "8.8.8.8", "172.32.0.1", "104.18.0.1", "2606:4700::1111"]) assert.equal(isBlockedAddress(a), false, a);
});

test("safeLookup refuses a name whose answer is a blocked address, at connect time, and passes a public one", async () => {
  const fake = (addrs) => (host, opts, cb) => cb(null, addrs.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));
  const run = (addrs) => new Promise((ok) => safeLookup("x.example", { all: true }, (err, res) => ok({ err, res }), fake(addrs)));
  assert.ok((await run(["169.254.169.254"])).err);
  assert.ok((await run(["1.1.1.1", "10.0.0.1"])).err, "any blocked answer refuses the name");
  const good = await run(["1.1.1.1"]);
  assert.equal(good.err, null);
});

test("jsonRpc refuses http, an IP literal that is blocked, and localhost, before any request", async () => {
  await assert.rejects(jsonRpc("http://rpc.example", "eth_chainId"), /https only/);
  await assert.rejects(jsonRpc("https://127.0.0.1:8545", "eth_chainId"), /blocked/);
  await assert.rejects(jsonRpc("https://169.254.169.254/latest", "eth_chainId"), /blocked/);
  await assert.rejects(jsonRpc("https://[::1]/", "eth_chainId"), /blocked/);
  await assert.rejects(jsonRpc("https://localhost/", "eth_chainId"), /blocked/);
});

test("a redirect is refused, never followed", async () => {
  const { refuseRedirect } = await import("../scripts/probe.mjs");
  assert.throws(() => refuseRedirect(301, "https://elsewhere"), /redirect/);
  assert.throws(() => refuseRedirect(307, undefined), /redirect/);
  assert.doesNotThrow(() => refuseRedirect(200, undefined));
});

test("a probe error is data: the run records ok false and ms null, no message", async () => {
  const run = await probeAll([{ chainId: 1, rpcUrls: ["https://x.example"] }], async () => { throw new Error("secret detail from the far side"); }, async () => {}, "2026-12-13T22:00:00Z");
  assert.deepEqual(run[0].rpcs, [{ url: "https://x.example", ok: false, ms: null }]);
  assert.equal(JSON.stringify(run).includes("secret"), false);
});

test("IPv4-mapped and -compatible IPv6, in any spelling, are blocked (the reviewer 22:24Z MEDIUM)", async () => {
  for (const a of ["::ffff:a9fe:a9fe", "::ffff:7f00:1", "::ffff:0a00:0001", "::ffff:0:0", "::a9fe:a9fe", "::7f00:1"]) assert.equal(isBlockedAddress(a), true, a);
  await assert.rejects(jsonRpc("https://[::ffff:169.254.169.254]/", "eth_chainId"), /blocked/);
  await assert.rejects(jsonRpc("https://[::ffff:a9fe:a9fe]/", "eth_chainId"), /blocked/);
});

test("one wall-clock limit: an RPC that trickles bytes is cut at the limit, not held by an idle timer (the reviewer 22:24Z LOW)", async () => {
  const { EventEmitter } = await import("node:events");
  let destroyed = false;
  const trickle = (u, opts, onRes) => {
    const req = new EventEmitter();
    req.end = () => {
      const res = new EventEmitter(); res.statusCode = 200; res.headers = {}; res.resume = () => {};
      onRes(res);
      const t = setInterval(() => res.emit("data", Buffer.from(" ")), 5);
      req.destroy = (e) => { destroyed = true; clearInterval(t); req.emit("error", e ?? new Error("destroyed")); };
    };
    req.destroy = () => {};
    return req;
  };
  const t0 = Date.now();
  await assert.rejects(jsonRpc("https://rpc.example", "eth_chainId", { request: trickle, wallMs: 60 }), /timeout/);
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(destroyed, true);
});

test("6to4 (2002::/16) and Teredo (2001::/32), which can carry a private IPv4 inside, are blocked (renders-2 22:26Z LOW)", () => {
  for (const a of ["2002:a9fe:a9fe::1", "2002:7f00:1::", "2002:0a00:0001::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2"]) assert.equal(isBlockedAddress(a), true, a);
  for (const a of ["2001:4860:4860::8888", "2606:4700::1111"]) assert.equal(isBlockedAddress(a), false, a);
});
