// The list's own checks (plan v1 §1): every chains/<id>.json matches the schema's rules, is named by its own chainId, and no two
// entries share a chainId or a name; RPCs and explorers are https only. Zero dependencies: node:test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkEntry, checkAll } from "../scripts/check.mjs";

const good = { chainId: 28667, chainName: "ATON Lab", nativeCurrency: { name: "ATHR", symbol: "ATHR", decimals: 18 },
  rpcUrls: ["https://rpc-lab.aton-chain.com/public"], blockExplorerUrls: ["https://explorer.aton-chain.com/lab"], status: "supported", submittedAt: "2026-12-13" };

test("a good entry passes", () => assert.deepEqual(checkEntry(good, "28667.json"), []));

test("each rule refuses what breaks it", () => {
  const bad = (o, f = "28667.json") => checkEntry({ ...good, ...o }, f).length > 0;
  assert.ok(bad({ chainId: 0 }));
  assert.ok(bad({}, "1.json"), "file named by another id");
  assert.ok(bad({ rpcUrls: ["http://rpc.example"] }), "http RPC");
  assert.ok(bad({ rpcUrls: [] }), "no RPC");
  assert.ok(bad({ blockExplorerUrls: ["javascript:alert(1)"] }));
  assert.ok(bad({ status: "trusted" }));
  assert.ok(bad({ nativeCurrency: { name: "X", symbol: "X$", decimals: 18 } }));
  assert.ok(bad({ nativeCurrency: { name: "X", symbol: "XX", decimals: 6 } }));
  assert.ok(bad({ chainName: "<script>" }));
  assert.ok(bad({ extra: 1 }), "unknown field");
  assert.ok(bad({ submittedAt: "13/12/2026" }));
});

test("no two entries share a chainId or a name", () => {
  const two = [{ file: "28667.json", entry: good }, { file: "8453.json", entry: { ...good, chainId: 8453 } }];
  assert.ok(checkAll(two).some((e) => /name/.test(e)));
});

test("the seed in chains/ passes", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../chains/", import.meta.url);
  const all = readdirSync(dir).map((f) => ({ file: f, entry: JSON.parse(readFileSync(new URL(f, dir), "utf8")) }));
  assert.deepEqual(checkAll(all), []);
  assert.deepEqual(all.map((x) => x.entry.chainId).sort((a, b) => a - b), [1, 143, 2866, 8453, 28661, 28667, 11155111]);
});

// ETHEREUM AND SEPOLIA (Shawn via the coordinator 02:11Z + 02:12Z revisions: for now ONLY the three ATON networks, Base, Monad and
// Ethereum mainnet usable; Sepolia under 'Show test networks'; nothing else added now. The list stays generic so more networks are
// later just entries).
const LIVE = [1, 143, 8453, 28667];
const TESTNETS = [11155111];
test("the list carries Ethereum, Base, Monad and ATON Lab as supported, and Sepolia flagged as a test network", async () => {
  const { readFileSync } = await import("node:fs");
  for (const id of [...LIVE, ...TESTNETS]) {
    const e = JSON.parse(readFileSync(new URL(`../chains/${id}.json`, import.meta.url), "utf8"));
    assert.equal(e.status, "supported", String(id));
    assert.equal(e.testnet === true, TESTNETS.includes(id), `${id} testnet flag`);
    assert.deepEqual(checkEntry(e, `${id}.json`), [], String(id));
  }
});
test("testnet is an optional true flag, nothing else", () => {
  assert.deepEqual(checkEntry({ ...good, testnet: true }, "28667.json"), []);
  assert.ok(checkEntry({ ...good, testnet: "yes" }, "28667.json").length > 0);
});

// UPCOMING networks (Shawn via the coordinator 02:01Z): ATON's Proving Grounds and mainnet are listed before they open, greyed in the
// wallet, never addable: an 'upcoming' entry carries NO RPC and no explorer (so no wallet can call or sign on it); it opens when the
// signed list flips its status. A live entry still needs at least one RPC.
const upcoming = { chainId: 28661, chainName: "ATON Proving Grounds", nativeCurrency: { name: "ATHR", symbol: "ATHR", decimals: 18 },
  rpcUrls: [], blockExplorerUrls: [], status: "upcoming", submittedAt: "2026-12-14" };

test("an upcoming entry passes with no RPC and no explorer", () => assert.deepEqual(checkEntry(upcoming, "28661.json"), []));
test("an upcoming entry may not carry an RPC or an explorer", () => {
  assert.ok(checkEntry({ ...upcoming, rpcUrls: ["https://rpc.example"] }, "28661.json").length > 0);
  assert.ok(checkEntry({ ...upcoming, blockExplorerUrls: ["https://x.example"] }, "28661.json").length > 0);
});
test("a live entry still needs an RPC", () => {
  assert.ok(checkEntry({ ...upcoming, status: "probation" }, "28661.json").length > 0);
});
test("the repo lists ATON's Proving Grounds and mainnet as upcoming", async () => {
  const { readFileSync } = await import("node:fs");
  for (const id of [28661, 2866]) {
    const e = JSON.parse(readFileSync(new URL(`../chains/${id}.json`, import.meta.url), "utf8"));
    assert.equal(e.status, "upcoming", String(id));
    assert.deepEqual(checkEntry(e, `${id}.json`), []);
  }
});

// Never ONE public endpoint (Shawn 02:05Z; the reviewer 02:13Z LOW): every live entry carries at least two RPCs.
test("every live entry carries at least two RPCs", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../chains/", import.meta.url);
  for (const f of readdirSync(dir)) {
    const e = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    if (e.status !== "upcoming") assert.ok(e.rpcUrls.length >= 2, `${f}: ${e.rpcUrls.length} RPC`);
  }
});
test("the ATON networks carry Shawn's final names (03:58Z ruling: ATON Lab, ATON Proving Grounds, ATON One; never 'Atheron ...')", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const name = (id) => JSON.parse(readFileSync(new URL(`../chains/${id}.json`, import.meta.url), "utf8")).chainName;
  assert.equal(name(28667), "ATON Lab");
  assert.equal(name(28661), "ATON Proving Grounds");
  assert.equal(name(2866), "ATON One");
  for (const f of readdirSync(new URL("../chains/", import.meta.url))) assert.doesNotMatch(readFileSync(new URL(`../chains/${f}`, import.meta.url), "utf8"), /Atheron/, f);
});
