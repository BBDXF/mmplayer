// Cover bytes for a track: embedded art first, then a folder image. Small LRU (no UI imports).
import * as sys from "sys";
import * as tags from "tags";
import * as http from "http";
import { coverRev } from "./store.js";
import type { Track } from "./model.js";

const FOLDER_COVERS = ["cover", "folder", "front", "album", "Cover", "Folder"];
// Cache key = album (dir + album name): all tracks of an album share one entry (also a negative one: null = no art).
// Bounded by entry count and by byte budget (LRU via Map order).
const MAX_BYTES = 24 * 1024 * 1024, MAX_ENTRIES = 400;
const cache = new Map<string, ArrayBuffer | null>();
let bytes = 0;
// online tracks: artwork URL fetched through the http module (<= MAX_ART bytes, https/http only), same LRU; misses are cached as null.
const MAX_ART = 600 * 1024;
const fetching = new Set<string>();
const readyCbs: ((key: string) => void)[] = [];
/** called (with the cover key) when an online cover arrived */
export const onReady = (cb: (key: string) => void) => void readyCbs.push(cb);
const artUrl = (t: Track): string => {
  const u = t.online?.song?.artwork;
  return typeof u === "string" && /^https?:\/\//i.test(u) ? u : "";
};
function store(k: string, data: ArrayBuffer | null) {
  cache.set(k, data);
  bytes += data ? data.byteLength : 0;
  while ((bytes > MAX_BYTES || cache.size > MAX_ENTRIES) && cache.size > 1) {
    const [ok, ov] = cache.entries().next().value!;
    cache.delete(ok);
    bytes -= ov ? ov.byteLength : 0;
  }
}
function fetchArt(t: Track, k: string, url: string) {
  if (fetching.has(k)) return;
  fetching.add(k);
  http.request({ url, as: "arraybuffer", timeout: 10000, followRedirects: true }).then((r) => {
    const b = r && r.status >= 200 && r.status < 300 ? (r.body as ArrayBuffer) : null;
    store(k, b && b.byteLength > 0 && b.byteLength <= MAX_ART ? b : null);
  }, () => store(k, null)).finally(() => { fetching.delete(k); for (const cb of readyCbs) cb(k); coverRev.update((n) => n + 1); });
}
export const coverKey = (t: Pick<Track, "path" | "album" | "online">) => t.online ? "online\0" + (t.online.song?.artwork ?? "") : t.path.slice(0, t.path.lastIndexOf("/")) + "\0" + (t.album || "");
/** cached result: ArrayBuffer | null (known: no art) | undefined (not loaded yet) */
export function peek(t: Track) {
  const k = coverKey(t);
  if (!cache.has(k)) return undefined;
  const v = cache.get(k) as ArrayBuffer | null;
  cache.delete(k);
  cache.set(k, v);
  return v;
}
export const cacheStats = () => ({ entries: cache.size, bytes });
export function coverBytes(t: Track): ArrayBuffer | null {
  const k = coverKey(t);
  const hit = peek(t);
  if (hit !== undefined) return hit;
  if (t.online) {
    const u = artUrl(t);
    if (!u) { store(k, null); return null; }
    fetchArt(t, k, u); // result arrives later (onReady); not cached until then
    return null;
  }
  let data: ArrayBuffer | null = null;
  if (t.hasCover || !t.tagged) {
    const r = tags.read(t.path, true);
    if (r && r.cover) data = r.cover;
  }
  if (!data) {
    const dir = t.path.slice(0, t.path.lastIndexOf("/"));
    for (const n of FOLDER_COVERS) {
      for (const e of ["jpg", "jpeg", "png"]) {
        const f = `${dir}/${n}.${e}`;
        if (sys.exists(f)) { data = sys.readBytes(f); if (data) break; }
      }
      if (data) break;
    }
  }
  cache.set(k, data);
  bytes += data ? data.byteLength : 0;
  while ((bytes > MAX_BYTES || cache.size > MAX_ENTRIES) && cache.size > 1) {
    const [ok, ov] = cache.entries().next().value!;
    cache.delete(ok);
    bytes -= ov ? ov.byteLength : 0;
  }
  return data;
}
