// The probe (plan v1 section 2; zero-downtime 95b49e4e section 3): every RPC of every listed network answers eth_chainId with the
// file's chain id, and its block height moves between two reads a minute apart. ms is the eth_chainId answer time. The RPC call and the
// wait are passed in, so the rules are tested without the network.

const hex = (n) => "0x" + n.toString(16);
const height = (r) => (typeof r?.result === "string" && /^0x[0-9a-f]+$/i.test(r.result) ? BigInt(r.result) : null);
const safe = async (f) => { try { return await f(); } catch { return null; } };

/** One run over every network: [{ chainId, at, rpcs: [{ url, ok, ms }] }]. */
export async function probeAll(chains, rpc, wait, at = new Date().toISOString()) {
  const each = chains.flatMap((c) => c.rpcUrls.map((url) => ({ c, url })));
  const first = await Promise.all(each.map(async ({ c, url }) => {
    const id = await safe(() => rpc(url, "eth_chainId"));
    const b1 = await safe(() => rpc(url, "eth_blockNumber"));
    return { idOk: id?.result?.toLowerCase?.() === hex(c.chainId), ms: id && typeof id.ms === "number" ? Math.round(id.ms) : null, b1: height(b1) };
  }));
  await wait(60_000);
  const second = await Promise.all(each.map(({ url }) => safe(() => rpc(url, "eth_blockNumber"))));
  const rows = each.map(({ c, url }, i) => {
    const f = first[i], b2 = height(second[i]);
    return { chainId: c.chainId, url, ok: f.idOk && f.b1 !== null && b2 !== null && b2 > f.b1, ms: f.ms };
  });
  return chains.map((c) => ({ chainId: c.chainId, at, rpcs: rows.filter((r) => r.chainId === c.chainId).map(({ url, ok, ms }) => ({ url, ok, ms })) }));
}

/** A JSON-RPC call over https with a 10 s limit: { result, ms }. */
export async function jsonRpc(url, method) {
  const t = performance.now();
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] }), redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`${r.status}`);
  const j = await r.json();
  return { result: j.result, ms: performance.now() - t };
}
