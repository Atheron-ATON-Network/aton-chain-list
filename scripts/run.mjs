// One run of the Chain List task (zero-downtime 95b49e4e section 3): probe every listed network, fold the run into probes.json, build
// list.json one version up, and write the envelope KMS signs. Signing and the bucket writes (list.json -> list.sig.json -> version, each
// read back) are the task's own step; nothing here holds a key.
//   node scripts/run.mjs --out <dir> [--prev-list <list.json>] [--prev-probes <probes.json>] [--key-id a]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { probeAll, jsonRpc } from "./probe.mjs";
import { foldProbes, buildList, envelopeFor } from "./build.mjs";

/** { list, probes } as the bytes to publish, and the envelope string to sign. */
export async function runOnce({ entries, prevList, prevProbes, rpc, wait, now = new Date().toISOString(), keyId = "a" }) {
  const live = entries.filter((e) => e.status !== "removed");
  const run = await probeAll(live, rpc, wait, now);
  const probes = Buffer.from(JSON.stringify(foldProbes(prevProbes, run)));
  const version = (Number.isSafeInteger(prevList?.version) ? prevList.version : 0) + 1;
  const list = Buffer.from(JSON.stringify(buildList(entries, version, now)));
  return { list, probes, envelope: envelopeFor(list, version, keyId, now) };
}

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const readJson = (p) => (p ? JSON.parse(readFileSync(p, "utf8")) : null);

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = arg("--out");
  if (!out) { console.error("usage: node scripts/run.mjs --out <dir> [--prev-list f] [--prev-probes f] [--key-id a]"); process.exit(2); }
  const dir = new URL("../chains/", import.meta.url).pathname;
  const entries = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
  const r = await runOnce({ entries, prevList: readJson(arg("--prev-list")), prevProbes: readJson(arg("--prev-probes")), rpc: jsonRpc, wait: (ms) => new Promise((ok) => setTimeout(ok, ms)), keyId: arg("--key-id") ?? "a" });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "list.json"), r.list);
  writeFileSync(join(out, "probes.json"), r.probes);
  writeFileSync(join(out, "envelope.txt"), r.envelope);
  console.log(`list version ${JSON.parse(r.list).version}, ${JSON.parse(r.list).chains.length} networks`);
}
