// The list's own checks (plan v1 §1), the same rules as schema.json, with no dependency: run on every pull request.
import { readdirSync, readFileSync } from "node:fs";

const KEYS = new Set(["chainId", "chainName", "nativeCurrency", "rpcUrls", "blockExplorerUrls", "infoUrl", "status", "submittedAt", "promotedAt", "testnet"]);
const HTTPS = /^https:\/\/[a-z0-9.-]+(:[0-9]{2,5})?(\/[A-Za-z0-9._~/-]*)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NAME = /^[\p{L}\p{N} .()\-]{2,60}$/u;

/** Every rule an entry breaks, in words (empty: it passes). */
export function checkEntry(e, file) {
  const out = [];
  if (!e || typeof e !== "object" || Array.isArray(e)) return [`${file}: not an object`];
  for (const k of Object.keys(e)) if (!KEYS.has(k)) out.push(`${file}: unknown field ${k}`);
  if (!Number.isInteger(e.chainId) || e.chainId < 1 || e.chainId > 4503599627370476) out.push(`${file}: chainId`);
  if (file !== `${e.chainId}.json`) out.push(`${file}: the file must be named ${e.chainId}.json`);
  if (typeof e.chainName !== "string" || !NAME.test(e.chainName)) out.push(`${file}: chainName`);
  const c = e.nativeCurrency;
  if (!c || typeof c.name !== "string" || c.name.length < 1 || c.name.length > 40 || !/^[A-Za-z0-9]{2,8}$/.test(c.symbol ?? "") || c.decimals !== 18 || Object.keys(c).length !== 3)
    out.push(`${file}: nativeCurrency`);
  /* an upcoming network (not open yet) carries no RPC and no explorer, so no wallet can call or sign on it; a live one needs 1-8 RPCs */
  const upcoming = e.status === "upcoming";
  if (!Array.isArray(e.rpcUrls) || (upcoming ? e.rpcUrls.length !== 0 : e.rpcUrls.length < 1 || e.rpcUrls.length > 8) || new Set(e.rpcUrls).size !== e.rpcUrls.length || !e.rpcUrls.every((u) => HTTPS.test(u)))
    out.push(upcoming ? `${file}: rpcUrls (none while upcoming)` : `${file}: rpcUrls (1-8, https, no repeats)`);
  if (!Array.isArray(e.blockExplorerUrls) || e.blockExplorerUrls.length > (upcoming ? 0 : 4) || !e.blockExplorerUrls.every((u) => HTTPS.test(u))) out.push(upcoming ? `${file}: blockExplorerUrls (none while upcoming)` : `${file}: blockExplorerUrls (https)`);
  if (e.infoUrl !== undefined && !HTTPS.test(e.infoUrl)) out.push(`${file}: infoUrl (https)`);
  if (!["upcoming", "probation", "supported", "removed"].includes(e.status)) out.push(`${file}: status`);
  if (typeof e.submittedAt !== "string" || !DATE.test(e.submittedAt)) out.push(`${file}: submittedAt (YYYY-MM-DD)`);
  if (e.testnet !== undefined && e.testnet !== true) out.push(`${file}: testnet (true or absent)`);
  if (e.promotedAt !== undefined && (typeof e.promotedAt !== "string" || !DATE.test(e.promotedAt))) out.push(`${file}: promotedAt (YYYY-MM-DD)`);
  return out;
}

/** Every entry's rules, plus no two entries sharing a chainId or a name. */
export function checkAll(list) {
  const out = list.flatMap(({ file, entry }) => checkEntry(entry, file));
  const ids = new Map(), names = new Map();
  for (const { file, entry } of list) {
    const n = String(entry?.chainName ?? "").toLowerCase();
    if (ids.has(entry?.chainId)) out.push(`${file}: chainId also in ${ids.get(entry.chainId)}`);
    if (names.has(n)) out.push(`${file}: name also in ${names.get(n)}`);
    ids.set(entry?.chainId, file); names.set(n, file);
  }
  return out;
}

/* run directly: check chains/ and exit non-zero on any break */
if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = new URL("../chains/", import.meta.url);
  const list = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => {
    try { return { file: f, entry: JSON.parse(readFileSync(new URL(f, dir), "utf8")) }; } catch { return { file: f, entry: null }; }
  });
  const errs = checkAll(list);
  for (const e of errs) console.error(e);
  console.log(errs.length ? `FAIL ${errs.length}` : `ok ${list.length} chains`);
  process.exit(errs.length ? 1 : 0);
}
