// Now-playing lyrics: loads lyrics for the current track, shows a window of lines with the current one centred
// (synced), or a plain scrolling list (unsynced). Click a synced line to seek. Also feeds the bottom-bar mini lyric.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { N, pal, window } from "./ctx.js";
import { LY_ROWS, LY_H } from "./layout.js";
import * as P from "./player.js";
import { pl } from "./player.js";
import { loadLyrics, lineAt } from "./lyrics.js";

export const LY = { data: null, path: "", idx: -2, rows: 0, onLine: null, visible: false };
const sp = (k, p, v) => ui.setProp(N[k], p, v);
let timer = null, posAt = 0, posVal = 0;

export const hasSynced = () => !!LY.data && LY.data.synced;
// current line text for the bottom bar ("" when none)
export const miniLine = () => (hasSynced() && LY.idx >= 0 ? LY.data.lines[LY.idx].text : "");

function rowCount() {
  const s = dg.dg_window_get_size(window);
  const h = s && s.status >= 0 ? s.height : 700;
  // window height - title bar - bottom bar - page paddings - title block
  const avail = h - 32 - 88 - 24 - 24 - 130 - 8;
  let n = Math.floor(avail / LY_H);
  n = Math.max(3, Math.min(LY_ROWS.length, n));
  return n % 2 ? n : n - 1;
}

export function setTrack(t) {
  LY.path = t?.path ?? "";
  LY.data = t ? loadLyrics(t) : null;
  LY.idx = -2;
  render(true);
  if (LY.onLine) LY.onLine();
}

function applyMode() {
  const d = LY.data;
  const synced = !!d && d.synced;
  sp("nLyrHint", "visible", !d);
  sp("nLyrics", "visible", !!d && !d.synced);
  sp("nLyWin", "visible", synced);
  if (d && !d.synced) dg.dg_list_set_items(N.nLyrics, d.lines.map((l) => l.text), 0);
  if (!d) ui.setText(N.nLyrHint, P.current() ? "暂无歌词（同名 .lrc 文件放在歌曲旁，或使用内嵌歌词）" : "");
}

export function render(force = false) {
  const p = pal();
  if (force) { applyMode(); LY.rows = rowCount(); }
  const d = LY.data;
  sp("nLyrHint", "text_color", p.muted);
  if (!d || !d.synced) return;
  const idx = lineAt(d.lines, estPos());
  if (!force && idx === LY.idx) return;
  const changed = idx !== LY.idx;
  LY.idx = idx;
  const rows = LY.rows || rowCount(), mid = (rows - 1) >> 1;
  for (let i = 0; i < LY_ROWS.length; i++) {
    const on = i < rows;
    sp(`lyRow${i}`, "visible", on);
    if (!on) continue;
    const li = idx + i - mid, line = d.lines[li];
    const cur = i === mid && idx >= 0;
    const dist = Math.abs(i - mid);
    ui.setText(N[`lyMain${i}`], line ? line.text : "");
    ui.setText(N[`lyTr${i}`], line?.tr ?? "");
    sp(`lyTr${i}`, "visible", !!line?.tr);
    sp(`lyMain${i}`, "font_size", cur ? 26 : 18);
    sp(`lyMain${i}`, "font_weight", cur ? 700 : 400);
    sp(`lyMain${i}`, "text_color", cur ? p.accent : dist === 1 ? p.text : p.muted);
    sp(`lyTr${i}`, "text_color", cur ? p.accent : p.faint);
    sp(`lyTr${i}`, "font_size", cur ? 16 : 14);
    sp(`lyRow${i}`, "background_color", "#00000000");
  }
  if (changed && LY.onLine) LY.onLine();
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
  if (on) { render(true); }
  syncTimer();
}
export function syncTimer() {
  const need = LY.visible && hasSynced() && !pl.paused && pl.loaded;
  if (need && timer === null) timer = setInterval(() => render(), 100);
  else if (!need && timer !== null) (clearInterval(timer), (timer = null));
}
export function init() {
  for (let i = 0; i < LY_ROWS.length; i++) {
    ui.on(N[`lyRow${i}`], "click", () => {
      const d = LY.data;
      if (!d || !d.synced) return;
      const mid = ((LY.rows || rowCount()) - 1) >> 1;
      const line = d.lines[LY.idx + i - mid];
      if (line) { P.seekTo(line.t); posVal = line.t; posAt = Date.now(); render(); }
    });
  }
  ui.on(window, "window_resized", () => LY.visible && render(true));
}
