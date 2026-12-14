// The signed token list (Shawn via the coordinator 08:52Z (3); zero-downtime 08:56Z: one list, this one): tokens/<chainId>.json, each token
// with its icon on ATON Pin (no icon, no listing), built into the token-lists form v1/tokens.json. Zero dependencies: node:test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { checkTokenFile, checkTokens, buildTokenList, GATEWAY } from "../scripts/tokens.mjs";

const ART = "ipfs://bafybeih7jir4qgwjngwbulpa3bhx5pjeip4ewllkswpetxjwrxoymkdvrq/static";
const w1 = { address: "0xCC7EEBeB294593FD9D2AEAA3F3f38518Cc9Afcbe", name: "ATHR Wave 1", symbol: "ATHR-W1", decimals: 18, logo: `${ART}/athr-w01-256.png` };
const good = { chainId: 28667, tokens: [w1] };
const chains = new Map([[28667, { status: "supported" }], [8453, { status: "supported" }], [9, { status: "removed" }]]);

test("a good token file passes", () => assert.deepEqual(checkTokenFile(good, "28667.json", chains), []));

test("each rule refuses what breaks it", () => {
  const bad = (t, f = "28667.json", top = {}) => checkTokenFile({ ...good, ...top, tokens: [{ ...w1, ...t }] }, f, chains).length > 0;
  assert.ok(bad({}, "8453.json"), "file named by another id");
  assert.ok(bad({}, "9.json", { chainId: 9 }), "a removed chain lists no token");
  assert.ok(bad({}, "77.json", { chainId: 77 }), "a chain not in chains/");
  assert.ok(bad({ address: "0x123" }));
  assert.ok(bad({ logo: undefined }), "no icon, no listing");
  assert.ok(bad({ logo: "https://example.com/x.png" }), "icons only from ATON Pin, by CID");
  assert.ok(bad({ logo: "ipfs://Qm123/x.png" }), "CIDv1 only");
  assert.ok(bad({ logo: `${ART}/../x.png` }));
  assert.ok(bad({ symbol: "<b>" }));
  assert.ok(bad({ name: "" }));
  assert.ok(bad({ decimals: 40 }));
  assert.ok(bad({ extra: 1 }), "unknown field");
  assert.ok(checkTokenFile({ ...good, extra: 1 }, "28667.json", chains).length > 0);
  assert.ok(checkTokenFile({ ...good, tokens: [w1, { ...w1, address: w1.address.toLowerCase() }] }, "28667.json", chains).length > 0, "one address once");
});

test("the list is in the token-lists form, icons on the gateway and by ipfs://", () => {
  const l = buildTokenList([{ file: "28667.json", entry: good }], { patch: 3, timestamp: "2026-12-14T09:00:00.000Z" });
  assert.equal(l.name, "ATON Chain List tokens");
  assert.deepEqual(l.version, { major: 1, minor: 0, patch: 3 });
  assert.equal(l.timestamp, "2026-12-14T09:00:00.000Z");
  assert.deepEqual(l.tokens[0], { chainId: 28667, address: w1.address, name: "ATHR Wave 1", symbol: "ATHR-W1", decimals: 18,
    logoURI: `${GATEWAY}/bafybeih7jir4qgwjngwbulpa3bhx5pjeip4ewllkswpetxjwrxoymkdvrq/static/athr-w01-256.png`, extensions: { ipfs: w1.logo } });
  assert.equal(GATEWAY, "https://ipfs.aton-chain.com/ipfs");
});

test("the seed: ATHR-W1..W10 on the ATON Lab, in wave order, every one with its icon", () => {
  const dir = new URL("../tokens/", import.meta.url);
  const files = readdirSync(dir).map((f) => ({ file: f, entry: JSON.parse(readFileSync(new URL(f, dir), "utf8")) }));
  const cdir = new URL("../chains/", import.meta.url);
  const cs = new Map(readdirSync(cdir).map((f) => { const e = JSON.parse(readFileSync(new URL(f, cdir), "utf8")); return [e.chainId, e]; }));
  assert.deepEqual(checkTokens(files, cs), []);
  const lab = files.find((x) => x.file === "28667.json").entry.tokens;
  assert.deepEqual(lab.map((t) => t.symbol), Array.from({ length: 10 }, (_, i) => `ATHR-W${i + 1}`));
  lab.forEach((t, i) => assert.equal(t.logo, `${ART}/athr-w${String(i + 1).padStart(2, "0")}-256.png`));
});
