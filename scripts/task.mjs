// The Chain List task (zero-downtime 95b49e4e sections 3-4, 22:01Z): the image's entrypoint. Reads the last v1/list.json and
// v1/probes.json from the bucket, runs once (run.mjs), has KMS sign the envelope (RAW, ED25519_SHA_512; the key never leaves KMS), and
// writes ONLY the four objects below, in this order, each read back before the next. Env: CHAIN_LIST_BUCKET, CHAIN_LIST_KEY_ALIAS,
// CHAIN_LIST_KEY_ID (a|b). S3 and KMS are passed in so the rules are tested without AWS.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runOnce } from "./run.mjs";
import { jsonRpc } from "./probe.mjs";

export const PREFIX = "v1/";
export const WRITES = ["v1/probes.json", "v1/list.json", "v1/list.sig.json", "v1/version"];
const TYPE = { "v1/probes.json": "application/json", "v1/list.json": "application/json", "v1/list.sig.json": "application/json", "v1/version": "text/plain" };

const json = (b) => { try { return b ? JSON.parse(Buffer.from(b).toString("utf8")) : null; } catch { return null; } };

export async function runTask({ env, s3, kms, rpc, wait, entries, now = new Date().toISOString() }) {
  const { CHAIN_LIST_BUCKET: bucket, CHAIN_LIST_KEY_ALIAS: alias, CHAIN_LIST_KEY_ID: keyId } = env;
  if (!bucket || !alias || !/^alias\//.test(alias)) throw new Error("CHAIN_LIST_BUCKET and CHAIN_LIST_KEY_ALIAS are required");
  if (keyId !== "a" && keyId !== "b") throw new Error("CHAIN_LIST_KEY_ID must be a or b");
  const [prevList, prevProbes] = await Promise.all([s3.get(PREFIX + "list.json"), s3.get(PREFIX + "probes.json")]);
  const r = await runOnce({ entries, prevList: json(prevList), prevProbes: json(prevProbes), rpc, wait, now, keyId });
  const sig = Buffer.from(await kms.sign(alias, Buffer.from(r.envelope, "utf8")));
  if (sig.length !== 64) throw new Error("KMS returned a signature that is not 64 bytes");
  const version = String(JSON.parse(r.list.toString("utf8")).version);
  const bytes = {
    "v1/probes.json": r.probes, "v1/list.json": r.list,
    "v1/list.sig.json": Buffer.from(JSON.stringify({ envelope: r.envelope, sig: sig.toString("base64") })), "v1/version": Buffer.from(version),
  };
  for (const k of WRITES) {
    await s3.put(k, bytes[k], TYPE[k]);
    const back = await s3.get(k);
    if (!back || !Buffer.from(back).equals(bytes[k])) throw new Error(`${k} did not read back the same`);
  }
  return { version: Number(version), networks: JSON.parse(r.list.toString("utf8")).chains.length };
}

async function aws(bucket) {
  const { S3Client, GetObjectCommand, PutObjectCommand } = await import("@aws-sdk/client-s3");
  const { KMSClient, SignCommand } = await import("@aws-sdk/client-kms");
  const s3c = new S3Client({}), kmsc = new KMSClient({});
  return {
    s3: {
      get: async (key) => {
        try { const o = await s3c.send(new GetObjectCommand({ Bucket: bucket, Key: key })); return Buffer.from(await o.Body.transformToByteArray()); }
        catch (e) { if (e?.name === "NoSuchKey") return null; throw e; }
      },
      put: (key, body, type) => s3c.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: type, CacheControl: "no-cache" })),
    },
    kms: { sign: async (alias, msg) => (await kmsc.send(new SignCommand({ KeyId: alias, Message: msg, MessageType: "RAW", SigningAlgorithm: "ED25519_SHA_512" }))).Signature },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = new URL("../chains/", import.meta.url).pathname;
  const entries = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
  const { s3, kms } = await aws(process.env.CHAIN_LIST_BUCKET);
  const out = await runTask({ env: process.env, s3, kms, rpc: jsonRpc, wait: (ms) => new Promise((ok) => setTimeout(ok, ms)), entries });
  console.log(JSON.stringify({ ok: true, ...out }));
}
