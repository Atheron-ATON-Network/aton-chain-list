// The list builder (plan v1 section 4; zero-downtime 95b49e4e section 4; read by aton-chain-web #276): folds each probe run into
// probes.json (30 days of daily counters per network, the day shares, uptime once 30 days are probed, each RPC's last probe) and builds
// list.json from the entry files (no removed network, each file's own RPC order, probation's day of 30). The envelope is what KMS signs.
import { createHash } from "node:crypto";

const day = (iso) => iso.slice(0, 10);
const DAY_MS = 86_400_000;

/** probes.json after one run. */
export function foldProbes(prev, run) {
  const chains = { ...(prev?.chains ?? {}) };
  for (const r of run) {
    const id = String(r.chainId), c = chains[id] ?? { daily: {} };
    const daily = { ...c.daily }, d = day(r.at), cell = daily[d] ?? { n: 0, pass: 0 };
    daily[d] = { n: cell.n + 1, pass: cell.pass + (r.rpcs.some((x) => x.ok) ? 1 : 0) };
    const keep = Object.keys(daily).sort().slice(-30);
    const kept = Object.fromEntries(keep.map((k) => [k, daily[k]]));
    const end = Date.parse(d + "T00:00:00Z");
    const days = Array.from({ length: 30 }, (_, i) => {
      const k = new Date(end - (29 - i) * DAY_MS).toISOString().slice(0, 10), x = kept[k];
      return x ? Math.round((x.pass / x.n) * 10_000) / 10_000 : null;
    });
    const probed = days.filter((x) => x !== null);
    const sum = keep.reduce((a, k) => ({ n: a.n + kept[k].n, pass: a.pass + kept[k].pass }), { n: 0, pass: 0 });
    chains[id] = {
      daily: kept, days,
      uptime: probed.length === 30 ? Math.round((sum.pass / sum.n) * 10_000) / 100 : null,
      rpcs: r.rpcs.map((x) => ({ url: x.url, ok: x.ok, ms: x.ms, at: r.at })),
    };
  }
  return { v: 1, chains };
}

/** list.json from the entry files. */
export function buildList(entries, version, now = new Date().toISOString()) {
  const t = Date.parse(day(now) + "T00:00:00Z");
  const chains = entries.filter((e) => e.status !== "removed").sort((a, b) => (a.status === b.status ? a.chainId - b.chainId : a.status === "supported" ? -1 : 1))
    .map((e) => (e.status === "probation" ? { ...e, day: Math.min(30, Math.floor((t - Date.parse(e.submittedAt + "T00:00:00Z")) / DAY_MS) + 1) } : { ...e }));
  return { version, generatedAt: now, chains };
}

/** The envelope KMS signs (RAW, ED25519_SHA_512), canonical: sorted keys, no spaces. */
export function envelopeFor(listBytes, version, keyId, now = new Date().toISOString()) {
  const e = {
    expiresAt: new Date(Date.parse(now) + 7 * DAY_MS).toISOString(), issuedAt: new Date(Date.parse(now)).toISOString(), keyId,
    list: "chain-list.aton-chain.com", sha256: createHash("sha256").update(listBytes).digest("hex"), v: 1, version,
  };
  return JSON.stringify(Object.fromEntries(Object.entries(e).sort(([a], [b]) => (a < b ? -1 : 1))));
}
