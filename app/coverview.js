// Cover thumbnails on image nodes of recycled rows. bind(node, track) is cheap and safe to call on every row bind:
//  * the node is hidden (placeholder = its parent's background) until its picture is decoded;
//  * art is read from disk at most `PER_TICK` albums per timer turn (scroll stays smooth), decoded by drawgui on a worker
//    thread (DG_IMAGE_LOAD_ASYNC, downscaled to `max`), and shown on DG_EVENT_IMAGE_LOADED;
//  * a recycled node re-bound to another album can never show the old picture: want/loading keys are checked on every step
//    (a newer request supersedes a pending decode, whose event is then never queued).
// Gap (drawgui ABI): there is no "set node image from a cached image id" call, so each node decodes its own copy from the
// shared cached bytes; needed: dg_node_set_image_id(node, id) to share one decoded bitmap across rows.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { K, app } from "./ctx.js";
import { coverKey, peek, coverBytes } from "./covers.js";

const PER_TICK = 2;
const want = new Map(); // node -> {key, t, max}
const loading = new Map(); // node -> key (decode requested)
const shown = new Map(); // node -> key currently visible
const queue = [];
let timer = null;
export const stats = { reads: 0, decodes: 0, loaded: 0 };

function request(node, w, data) {
  stats.decodes++;
  const r = dg.dg_node_set_image_data_ex(node, data, 0, w.max, K.DG_IMAGE_LOAD_ASYNC);
  if (r < 0) hide(node);
  else loading.set(node, w.key);
}
function hide(node) {
  ui.setProp(node, "visible", false);
  shown.delete(node);
  loading.delete(node);
}
function pump() {
  timer = null;
  for (let i = 0; i < PER_TICK && queue.length; ) {
    const node = queue.shift();
    const w = want.get(node);
    if (!w || loading.get(node) === w.key || shown.get(node) === w.key) continue;
    const had = peek(w.t) !== undefined;
    const data = coverBytes(w.t);
    if (!had) (stats.reads++, i++);
    if (data) request(node, w, data);
  }
  if (queue.length) timer = setTimeout(pump, 0);
}
/** `max`: longest side in px to keep (≈2x the shown size). t = null clears the node. */
export function bind(node, t, max = 96) {
  if (!want.has(node)) ui.on(node, "image_loaded", (e) => {
    const w = want.get(node);
    if (e.x === 0 && w && loading.get(node) === w.key) {
      loading.delete(node);
      shown.set(node, w.key);
      stats.loaded++;
      ui.setProp(node, "visible", true);
    }
  });
  if (!t) { want.set(node, null); return hide(node); }
  const key = coverKey(t);
  const w = want.get(node);
  if (w && w.key === key && (shown.get(node) === key || loading.get(node) === key)) return; // unchanged row: keep
  want.set(node, { key, t, max });
  hide(node);
  const hit = peek(t);
  if (hit === null) return; // known: no art
  if (hit) return request(node, want.get(node), hit); // bytes cached: only the async decode remains
  queue.push(node);
  if (timer === null) timer = setTimeout(pump, 0);
}
