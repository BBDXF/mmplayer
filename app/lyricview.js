// Now-playing lyrics: loads lyrics for the current track into a scrolling list. Synced lyrics highlight the current
// line (accent) and glide it to the centre with dg_node_scroll_to; the user's own wheel scrolling pauses that for 3 s.
// Click a synced line to seek. Also feeds the bottom-bar mini lyric.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { N, SC, pal, window } from "./ctx.js";
import * as P from "./player.js";
import { pl } from "./player.js";
import { loadLyrics, lineAt } from "./lyrics.js";

export const LY = { data: null, path: "", idx: -2, onLine: null, visible: false };
const sp = (k, p, v) => ui.setProp(N[k], p, v);
const PAD = 4; // blank rows above/below so the first/last lines can reach the centre
const ROW_H = 56; // logical px
const PAUSE_MS = 3000;
let timer = null, posAt = 0, posVal = 0, userUntil = 0, needCenter = false, shown = null;

export const hasSynced = () => !!LY.data && LY.data.synced;
// current line text for the bottom bar ("" when none)
export const miniLine = () => (hasSynced() && LY.idx >= 0 ? LY.data.lines[LY.idx].text : "");

export function setTrack(t) {
  LY.path = t?.path ?? "";
  LY.data = t ? loadLyrics(t) : null;
  LY.idx = -2;
  shown = null;
  render(true);
  if (LY.onLine) LY.onLine();
}

function fill(idx) {
  const d = LY.data;
  const synced = d.synced, pad = synced ? PAD : 0, n = d.lines.length + 2 * pad;
  const texts = new Array(n).fill(""), subs = new Array(n).fill("");
  d.lines.forEach((l, i) => { texts[i + pad] = l.text; subs[i + pad] = l.tr ?? ""; });
  dg.dg_list_set_rows(N.nLyrics, texts, subs, null, null, null, Math.round(ROW_H * SC));
  mark(idx);
}
// the current line is the list's selection (a primary-colour highlight; list rows have no accent text flag)
const mark = (idx) => dg.dg_list_set_selected(N.nLyrics, synced_() && idx >= 0 ? idx + PAD : -1);
const synced_ = () => !!LY.data && LY.data.synced;

function center(ms) {
  if (LY.idx < 0) return;
  const r = dg.dg_node_get_rect(N.nLyrics);
  if (!r || r.status < 0 || r.h <= 0) return;
  const rh = Math.round(ROW_H * SC), H = r.h * SC;
  const y = Math.max(0, (LY.idx + PAD) * rh - (H - rh) / 2);
  dg.dg_node_scroll_to(N.nLyrics, 0, y, ms);
  needCenter = false;
}

export function render(force = false) {
  const d = LY.data;
  sp("nLyrHint", "text_color", pal().muted);
  sp("nLyrHint", "visible", !d);
  sp("nLyrics", "visible", !!d);
  if (!d) {
    ui.setText(N.nLyrHint, P.current() ? "暂无歌词（同名 .lrc 文件放在歌曲旁，或使用内嵌歌词）" : "");
    return;
  }
  if (!d.synced) {
    if (force || shown !== d) { fill(-1); shown = d; }
    return;
  }
  const idx = lineAt(d.lines, estPos());
  if (!force && idx === LY.idx && shown === d) {
    if (needCenter && Date.now() >= userUntil && LY.visible) center(400);
    return;
  }
  const first = shown !== d || force;
  LY.idx = idx;
  if (first) fill(idx); else mark(idx);
  shown = d;
  needCenter = true;
  if (LY.visible && (first || Date.now() >= userUntil)) center(first ? 0 : 450);
  if (LY.onLine) LY.onLine();
}

const estPos = () => (pl.paused || !pl.loaded ? pl.pos : posVal + (Date.now() - posAt) / 1000);

// player position events (4 Hz) re-anchor the estimate; while the lyric page is showing and playing, a 100 ms timer keeps lines tight
export function onPos() {
  posVal = pl.pos;
  posAt = Date.now();
  if (LY.visible || hasSynced()) render();
}
export function setVisible(on) {
  LY.visible = on;
  if (on) { userUntil = 0; render(true); }
  syncTimer();
}
export function syncTimer() {
  const need = LY.visible && hasSynced() && !pl.paused && pl.loaded;
  if (need && timer === null) timer = setInterval(() => render(), 100);
  else if (!need && timer !== null) (clearInterval(timer), (timer = null));
}
export function init() {
  ui.on(N.nLyrics, "scroll", () => { userUntil = Date.now() + PAUSE_MS; needCenter = true; });
  ui.on(N.nLyrics, "list_select", (e) => {
    const d = LY.data;
    if (!d || !d.synced) return;
    const r = e.item >= 0 ? e.item : e.x;
    const line = d.lines[r - PAD];
    mark(LY.idx);
    if (line) { P.seekTo(line.t); posVal = line.t; posAt = Date.now(); userUntil = 0; render(); }
  });
  ui.on(window, "window_resized", () => LY.visible && hasSynced() && center(0));
}
