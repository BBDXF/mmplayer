// Cover thumbnails for track-table rows (loaded in the background, top rows first). One image per album (dir + album + artist), decoded off-thread at thumbnail size
// (DG_IMAGE_LOAD_ASYNC | KEEP_COLORS). Requests are spread one per timer tick so 5000 tracks stay smooth.
// The cache owns one reference per image id (rows/nodes hold their own); evicting releases it.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app, N, K, SC } from "./ctx.js";

export const ROW_H = 40; // table row height (logical px)
const MAX_DIM = Math.max(32, Math.ceil(32 * SC)); // drawgui draws table icons at a fixed 16 px: 2x for crispness
const LIMIT = 600;
const cache = new Map(); // album key -> image id (> 0) | 0 (no cover); insertion order = LRU
const pending = new Map(); // request id -> album key
const queue = []; // [key, track]
const queued = new Set();
let bytesOf = () => null, onChange = () => {}, pumping = false, notifyTimer = null;

export function init(coverBytes, changed) {
  bytesOf = coverBytes;
  onChange = changed;
  ui.on(null, "image_loaded", (e) => {
    const key = pending.get(Number(e.item_key));
    if (key === undefined) return;
    pending.delete(Number(e.item_key));
    if (e.x === 0 && e.item > 0) { cache.set(key, e.item); evict(); } else cache.set(key, 0);
    if (!notifyTimer) notifyTimer = setTimeout(() => { notifyTimer = null; onChange(); }, 300);
  });
}
function evict() {
  while (cache.size > LIMIT) {
    const [k, id] = cache.entries().next().value;
    cache.delete(k);
    if (id > 0) dg.dg_app_release_image(app, id);
  }
}
export function keyOf(t) {
  return t.path.slice(0, t.path.lastIndexOf("/")) + "\u0001" + t.album + "\u0001" + (t.albumArtist || ""); // tags arrive after the scan: never cache
}
// cached image id for a track's cover, or 0 (not loaded / none)
export const idOf = (t) => cache.get(keyOf(t)) ?? 0;

let rows = [];
export function setRows(r) { rows = r; ensure(); }
// drawgui exposes no scroll offset / visible range for tables, so queue every album of the current rows in row order
// (top rows first), one per tick, capped; per-album dedup keeps this to one decode per album, not per track.
export function ensure() {
  let n = 0;
  for (let i = 0; i < rows.length && n < LIMIT - 50; i++) {
    const k = keyOf(rows[i]);
    if (cache.has(k) || queued.has(k)) continue;
    n++;
    queued.add(k);
    queue.push([k, rows[i]]);
  }
  if (!pumping && queue.length) { pumping = true; setTimeout(pump, 0); }
}
function pump() {
 
  const it = queue.shift();
  if (!it) { pumping = false; return; }
  const [k, t] = it;
  queued.delete(k);
  let data = null;
  try { data = bytesOf(t); } catch (e) { data = null; }
  if (!data) cache.set(k, 0);
  else {
    const id = dg.dg_app_load_image_ex(app, data, 0, MAX_DIM, K.DG_IMAGE_LOAD_ASYNC | K.DG_IMAGE_LOAD_KEEP_COLORS);
    if (id > 0) pending.set(id, k); else cache.set(k, 0);
  }
  if (queue.length) setTimeout(pump, 8); else pumping = false;
}
