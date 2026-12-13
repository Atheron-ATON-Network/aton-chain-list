// The Chain List task (zero-downtime 22:01Z: its own image, run.mjs's step as the entrypoint): reads the last list and probes from the
// bucket, runs once, signs the envelope with KMS (RAW, ED25519_SHA_512), and writes ONLY v1/probes.json, v1/list.json, v1/list.sig.json,
// v1/version, in that order, each read back. S3 and KMS are passed in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runTask, WRITES } from "../scripts/task.mjs";

const MONAD = { chainId: 143, chainName: "Monad", nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 }, rpcUrls: ["https://a.example"], blockExplorerUrls: [], status: "supported", submittedAt: "2026-12-13" };
const rpc = (() => { let h = 100; return async (url, m) => (m === "eth_chainId" ? { result: "0x8f", ms: 30 } : { result: "0x" + (h++).toString(16), ms: 30 }); })();
const ENV = { CHAIN_LIST_BUCKET: "atheron-dev-cac1-chain-list", CHAIN_LIST_KEY_ALIAS: "alias/atheron-dev-chain-list-a", CHAIN_LIST_KEY_ID: "a" };

function fakes(start = {}) {
  const objects = { ...start }, log = [];
  return {
    objects, log,
    s3: { get: async (k) => (k in objects ? objects[k] : null), put: async (k, b, type) => { log.push(["put", k, type]); objects[k] = Buffer.from(b); } },
    kms: { sign: async (alias, msg) => { log.push(["sign", alias, Buffer.from(msg).toString("utf8")]); return Buffer.alloc(64, 7); } },
  };
}

test("writes only the four objects, in order, after one KMS Sign of the envelope", async () => {
  const f = fakes();
  await runTask({ env: ENV, s3: f.s3, kms: f.kms, rpc, wait: async () => {}, entries: [MONAD], now: "2026-12-13T22:00:00.000Z" });
  assert.deepEqual(WRITES, ["v1/probes.json", "v1/list.json", "v1/list.sig.json", "v1/version"]);
  assert.deepEqual(f.log.map((x) => x[0] + " " + x[1]), ["sign alias/atheron-dev-chain-list-a", "put v1/probes.json", "put v1/list.json", "put v1/list.sig.json", "put v1/version"]);
  const sig = JSON.parse(f.objects["v1/list.sig.json"].toString("utf8"));
  assert.equal(sig.envelope, f.log[0][2]);
  assert.equal(sig.sig, Buffer.alloc(64, 7).toString("base64"));
  assert.equal(JSON.parse(sig.envelope).keyId, "a");
  assert.equal(f.objects["v1/version"].toString("utf8"), "1");
});

test("the version moves up from the bucket's last list; probes carry over", async () => {
  const f = fakes({ "v1/list.json": Buffer.from(JSON.stringify({ version: 41, chains: [] })), "v1/probes.json": Buffer.from(JSON.stringify({ v: 1, chains: { "143": { daily: { "2026-12-12": { n: 3, pass: 3 } } } } })) });
  await runTask({ env: ENV, s3: f.s3, kms: f.kms, rpc, wait: async () => {}, entries: [MONAD], now: "2026-12-13T22:00:00.000Z" });
  assert.equal(JSON.parse(f.objects["v1/list.json"].toString("utf8")).version, 42);
  assert.deepEqual(Object.keys(JSON.parse(f.objects["v1/probes.json"].toString("utf8")).chains["143"].daily), ["2026-12-12", "2026-12-13"]);
});

test("refuses without its env, a bad key id, or a read-back that differs", async () => {
  for (const env of [{}, { ...ENV, CHAIN_LIST_BUCKET: "" }, { ...ENV, CHAIN_LIST_KEY_ID: "c" }])
    await assert.rejects(runTask({ env, ...fakes(), rpc, wait: async () => {}, entries: [MONAD] }));
  const f = fakes();
  const lying = { ...f.s3, get: async (k) => (k === "v1/list.json" && f.objects[k] ? Buffer.from("changed") : f.s3.get(k)) };
  await assert.rejects(runTask({ env: ENV, s3: lying, kms: f.kms, rpc, wait: async () => {}, entries: [MONAD] }), /read back/);
  assert.equal("v1/list.sig.json" in f.objects, false);
});

test("a KMS signature that is not 64 bytes stops the run before any write", async () => {
  const f = fakes();
  await assert.rejects(runTask({ env: ENV, s3: f.s3, kms: { sign: async () => Buffer.alloc(10) }, rpc, wait: async () => {}, entries: [MONAD] }));
  assert.deepEqual(Object.keys(f.objects), []);
});
