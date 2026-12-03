// Cover bytes for a track: embedded art first, then a folder image. Small LRU (no UI imports).
import * as sys from "sys";
import * as tags from "tags";

const FOLDER_COVERS = ["cover", "folder", "front", "album", "Cover", "Folder"];
const cache = new Map();
export function coverBytes(t) {
  if (cache.has(t.path)) return cache.get(t.path);
  let data = null;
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
  cache.set(t.path, data);
  if (cache.size > 12) cache.delete(cache.keys().next().value);
  return data;
}
