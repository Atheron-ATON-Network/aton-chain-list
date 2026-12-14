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
  assert.ok(!bad({ nativeCurrency: { name: "ATHR", symbol: "ATHR", decimals: 18, icon: "ipfs://bafkreidqnnj5dcdfhysdv5p57zlakscvrcjxhokh54bbwkq5sc3l2xarn4" } }), "a native icon on ATON Pin");
  assert.ok(bad({ nativeCurrency: { name: "ATHR", symbol: "ATHR", decimals: 18, icon: "https://example.com/a.png" } }), "a native icon only by CIDv1");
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
  assert.deepEqual(all.map((x) => x.entry.chainId).sort((a, b) => a - b), [143, 8453, 28667]);
});
