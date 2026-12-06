// Cover bytes for a track: embedded art first, then a folder image. Small LRU (no UI imports).
import * as sys from "sys";
import * as tags from "tags";
import type { Track } from "./model.js";

const FOLDER_COVERS = ["cover", "folder", "front", "album", "Cover", "Folder"];
// Cache key = album (dir + album name): all tracks of an album share one entry (also a negative one: null = no art).
// Bounded by entry count and by byte budget (LRU via Map order).
const MAX_BYTES = 24 * 1024 * 1024, MAX_ENTRIES = 400;
const cache = new Map<string, ArrayBuffer | null>();
let bytes = 0;
export const coverKey = (t: Pick<Track, "path" | "album">) => t.path.slice(0, t.path.lastIndexOf("/")) + "\0" + (t.album || "");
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
