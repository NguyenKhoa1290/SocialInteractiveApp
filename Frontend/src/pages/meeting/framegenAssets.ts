// Immutable copies in our repository, matched to the local JS bindings. Keep
// original attribution/hashes in public/framegen/upstream.json. Viewers fetch
// from GitHub directly; the Callimeet application server never relays assets.
export const FRAMEGEN_ASSET_BASE = "https://raw.githubusercontent.com/NguyenKhoa1290/SocialInteractiveApp/625df2777677d16c0dc3e2305cf48f4b0daa4ad3/Frontend/checks/framegen-assets/";
const hashes = {
  "flyhigh_web_bg.wasm": "b0b25e99c22f7ba28b8e75cd3b1af4a0e6e4996dd66febdc32ccbe21db801c27",
  "flyhighfg2s.bin": "a1dce13a0baefa372647a6516cf0af334788127f6053d99908687129051de549",
  "flyhighfg2s.json": "9b7aafeb98756dea015d0d9da8e39a0ec48577325994f05347bf10d6ab560ef0",
  "graph2s.json": "3e6e878b427d76c5632d9cf22013254c1091721ca2d3f484780514b900f80ff6",
  "flyhighfg2.bin": "c17d9baecfeec664607677cea5f69ff2d6400d68d8af4bb8fa0137853dc14e67",
  "flyhighfg2.json": "fb8a69e1e3749c5bb82cba0c155c49e5928607b6fc4d558f2ef02451fbede5ba",
  "graph2.json": "b8e472ddb4b044713789620f5f522ac489568622b8df5f2276a479e9b947202f",
};
type Asset = keyof typeof hashes;
const memory = new Map<Asset, ArrayBuffer>();
const CACHE_NAME = "callimeet-framegen-assets-v1";
const checkAbort = (signal: AbortSignal) => {
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
};
async function valid(name: Asset, bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") === hashes[name];
}

export async function loadFramegenAsset(name: Asset, signal: AbortSignal): Promise<ArrayBuffer> {
  checkAbort(signal);
  const existing = memory.get(name);
  if (existing) return existing;
  const url = `${FRAMEGEN_ASSET_BASE}${name}`;
  // Storage can be disabled or full. Downloading must still work in that case.
  let cache: Cache | undefined;
  try { cache = await caches.open(CACHE_NAME); } catch { /* HTTP cache remains available. */ }
  checkAbort(signal);
  try {
    const cached = await cache?.match(url);
    if (cached) {
      const bytes = await cached.arrayBuffer();
      if (await valid(name, bytes)) {
        checkAbort(signal); memory.set(name, bytes); return bytes;
      }
      await cache?.delete(url);
    }
  } catch { checkAbort(signal); }
  checkAbort(signal);
  const response = await fetch(url, { signal, mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", cache: "force-cache" });
  if (!response.ok) throw new Error("Framegen asset unavailable");
  const bytes = await response.arrayBuffer();
  if (!await valid(name, bytes)) throw new Error("Framegen asset integrity mismatch");
  checkAbort(signal);
  memory.set(name, bytes);
  try { await cache?.put(url, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } })); }
  catch { /* The verified in-memory copy still works without disk caching. */ }
  return bytes;
}
