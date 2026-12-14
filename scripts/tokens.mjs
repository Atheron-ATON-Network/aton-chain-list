// The signed token list (Shawn via the coordinator 08:52Z (3); zero-downtime 08:56Z: one list, this one). tokens/<chainId>.json holds a
// network's tokens; every token carries its icon on ATON Pin by CIDv1 (no icon, no listing) and is built into the token-lists form for
// v1/tokens.json, which the list's task signs with the list's key. Zero dependencies, the same as check.mjs.
import { readdirSync, readFileSync } from "node:fs";

export const GATEWAY = "https://ipfs.aton-chain.com/ipfs";
const TOP = new Set(["chainId", "tokens"]);
const KEYS = new Set(["address", "name", "symbol", "decimals", "logo"]);
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const NAME = /^[\p{L}\p{N} .()\-]{1,40}$/u;
const SYMBOL = /^[A-Za-z0-9][A-Za-z0-9.-]{0,11}$/;
/* an ATON Pin path: ipfs://<CIDv1 base32, sha-256>[/<name>...], no '.' or '..' part; never the presale wave art root (site-design 09:23Z) */
export const LOGO = /^ipfs:\/\/(b[a-z2-7]{58})((?:\/(?!\.\.?(?:\/|$))[A-Za-z0-9._-]+)*)$/;
const WAVE_ART = "bafybeih7jir4qgwjngwbulpa3bhx5pjeip4ewllkswpetxjwrxoymkdvrq";

/** Every rule a token file breaks, in words (empty: it passes). chains: chainId -> its chains/ entry. */
export function checkTokenFile(e, file, chains) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return [`${file}: not an object`];
  const out = [];
  for (const k of Object.keys(e)) if (!TOP.has(k)) out.push(`${file}: unknown field ${k}`);
  if (file !== `${e.chainId}.json`) out.push(`${file}: the file must be named ${e.chainId}.json`);
  const chain = chains.get(e.chainId);
  if (!chain) out.push(`${file}: no chains/${e.chainId}.json`);
  else if (chain.status === "removed") out.push(`${file}: chain ${e.chainId} is removed`);
  if (!Array.isArray(e.tokens) || e.tokens.length < 1 || e.tokens.length > 100) { out.push(`${file}: tokens (1-100)`); return out; }
  const seen = new Set();
  e.tokens.forEach((t, i) => {
    const at = `${file}: token ${i + 1}`;
    if (!t || typeof t !== "object" || Array.isArray(t)) { out.push(`${at}: not an object`); return; }
    for (const k of Object.keys(t)) if (!KEYS.has(k)) out.push(`${at}: unknown field ${k}`);
    if (typeof t.address !== "string" || !ADDR.test(t.address)) out.push(`${at}: address`);
    else if (seen.has(t.address.toLowerCase())) out.push(`${at}: address listed twice`);
    else seen.add(t.address.toLowerCase());
    if (typeof t.name !== "string" || !NAME.test(t.name)) out.push(`${at}: name`);
    if (typeof t.symbol !== "string" || !SYMBOL.test(t.symbol)) out.push(`${at}: symbol`);
    if (!Number.isInteger(t.decimals) || t.decimals < 0 || t.decimals > 36) out.push(`${at}: decimals (0-36)`);
    if (typeof t.logo !== "string" || !LOGO.test(t.logo) || t.logo.includes(WAVE_ART)) out.push(`${at}: logo (ipfs://<CIDv1>/<path> on ATON Pin)`);
  });
  return out;
}

/** Every file's rules, plus no chain in two files. */
export function checkTokens(files, chains) {
  const out = files.flatMap(({ file, entry }) => checkTokenFile(entry, file, chains));
  const ids = new Set();
  for (const { file, entry } of files) { if (ids.has(entry?.chainId)) out.push(`${file}: chain ${entry.chainId} in two files`); ids.add(entry?.chainId); }
  return out;
}

/** The token-lists form (https://uniswap.org/tokenlist.schema.json), tokens in file order, chains in id order. */
export function buildTokenList(files, { patch, timestamp }) {
  const tokens = [...files].sort((a, b) => a.entry.chainId - b.entry.chainId).flatMap(({ entry }) => entry.tokens.map((t) => ({
    chainId: entry.chainId, address: t.address, name: t.name, symbol: t.symbol, decimals: t.decimals,
    logoURI: `${GATEWAY}/${t.logo.slice("ipfs://".length)}`, extensions: { ipfs: t.logo },
  })));
  return { name: "ATON Chain List tokens", timestamp, version: { major: 1, minor: 0, patch }, keywords: ["aton"], tokens };
}

/** tokens/ as read from the repo. */
export function readTokenFiles(dir = new URL("../tokens/", import.meta.url)) {
  return readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => {
    try { return { file: f, entry: JSON.parse(readFileSync(new URL(f, dir), "utf8")) }; } catch { return { file: f, entry: null }; }
  });
}
