// Now-playing page: large cover + track info (lyrics join in step 5). Look: .now-* in style.js.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app } from "./ctx.js";
import { coverBytes } from "./covers.js";
import * as CV from "./coverview.js";
import * as P from "./player.js";
import { pl } from "./player.js";
import { loadLyrics, lineAt } from "./lyrics.js";

const label = (props, text = "") => ({ type: "label", props: { text_align: "left", ...props }, text });
export const SIZE = 280;

export function create(parent) {
  const root = ui.append(app, parent, { type: "box", props: { direction: "row", align: "center", justify: "center", width: "100%", grow: 1, shrink: 1, gap: 40, visible: false } });
  const left = ui.append(app, root, { type: "box", props: { direction: "column", align: "center", justify: "center", width: SIZE, shrink: 0, gap: 16 } });
  const cv = ui.append(app, left, { type: "box", props: { direction: "column", align: "center", justify: "center", width: SIZE, height: SIZE, shrink: 0, overflow: "clip" } });
  dg.dg_node_set_class(cv, "cover");
  const img = ui.append(app, cv, { type: "image", props: { width: SIZE, height: SIZE, image_fit: "cover", visible: false } });
  const note = ui.append(app, cv, label({ width: SIZE, height: SIZE, text_align: "center" }, "♪"));
  dg.dg_node_set_class(note, "cover-note-big");
  const info = ui.append(app, left, { type: "box", props: { direction: "column", justify: "center", width: SIZE, shrink: 1, gap: 6 } });
  const title = ui.append(app, info, label({ width: "100%", height: 34 }));
  const artist = ui.append(app, info, label({ width: "100%", height: 22 }));
  const album = ui.append(app, info, label({ width: "100%", height: 20 }));
  dg.dg_node_set_class(title, "now-title");
  dg.dg_node_set_class(artist, "now-artist");
  dg.dg_node_set_class(album, "page-sub");
  // --- lyrics: lazy list (synced lines padded with PAD blank rows so the first/last line can sit centred) ---
  const PAD = 5, ROW = 56, FOLLOW_PAUSE = 3000;
  let lyr = null, synced = false, cur = -1, pausedUntil = 0, showLyrics = true, lastKey = "";
  const lines = () => (lyr ? lyr.lines : []);
  const pad = () => (synced ? PAD : 0);
  const lbox = ui.append(app, root, { type: "box", props: { direction: "column", grow: 1, shrink: 1, min_width: 0, height: "100%", visible: false } });
  const empty = ui.append(app, lbox, label({ width: "100%", height: "100%", text_align: "center", visible: false }, "暂无歌词"));
  dg.dg_node_set_class(empty, "lyr-empty");
  const lroot = ui.append(app, lbox, { type: "list", props: { width: "100%", grow: 1, shrink: 1, min_height: 0 } });
  dg.dg_node_set_class(lroot, "lyr-list");
  const list = ui.lazyList(app, lroot, {
    rowHeight: ROW, count: 0,
    types: {
      row: {
        build(r) {
          const box = ui.append(app, r, { type: "box", props: { direction: "column", justify: "center", width: "100%", height: ROW, padding_l: 16, padding_r: 16, gap: 2 } });
          const text = ui.append(app, box, label({ width: "100%", height: 26 }));
          const tr = ui.append(app, box, label({ width: "100%", height: 18 }));
          dg.dg_node_set_class(text, "lyr-text");
          dg.dg_node_set_class(tr, "lyr-tr");
          return { text, tr };
        },
        bind(st, row, r) {
          const i = row - pad();
          const l = lines()[i];
          dg.dg_node_set_class(r, "lyr-row" + (synced && i === cur ? " cur" : "") + (synced && l && i < cur ? " past" : ""));
          ui.setText(st.text, l ? l.text : "");
          ui.setText(st.tr, l && l.tr ? l.tr : "");
          ui.setProp(st.tr, "visible", !!(l && l.tr));
        },
      },
    },
  });
  ui.on(lroot, "scroll", () => (pausedUntil = Date.now() + FOLLOW_PAUSE));
  ui.on(lroot, "list_select", (e) => {
    const l = synced ? lines()[e.x - PAD] : null;
    if (!l) return;
    pausedUntil = 0;
    if (P.current()) P.seekTo(l.t);
  });
  const follow = (force) => {
    if (!synced || !showLyrics) return;
    const i = lineAt(lines(), pl.pos);
    if (i === cur && !force) return;
    cur = i;
    list.rebind();
    if (i >= 0 && (force || Date.now() >= pausedUntil)) scrollSoon(i + PAD);
  };
  // scrolling a list that has not been laid out yet (startup on this page) crashes drawgui: wait until it has a size
  let scrollTimer = null;
  function scrollSoon(row, tries = 20) {
    if (scrollTimer !== null) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      scrollTimer = null;
      const r = dg.dg_node_get_rect(lroot);
      if (!(r.h > 0)) return tries > 0 ? scrollSoon(row, tries - 1) : undefined;
      list.scrollToRow(row, "center");
    }, 30);
  }
  const apply = () => {
    ui.setProp(info, "visible", true);
    ui.setProp(lbox, "visible", showLyrics);
    ui.setProp(root, "gap", showLyrics ? 40 : 0);
    ui.setProp(empty, "visible", showLyrics && !lyr);
    ui.setProp(lroot, "visible", showLyrics && !!lyr);
  };
  const loadFor = (t) => {
    const key = t ? t.path : "";
    const r = t ? loadLyrics(t) : null;
    if (key === lastKey && r === lyr) return;
    lastKey = key;
    lyr = r;
    synced = !!(lyr && lyr.synced);
    cur = -1;
    pausedUntil = 0;
    list.setCount(lyr ? lines().length + 2 * pad() : 0);
    list.rebind();
  };
  return {
    root, img, list, listNode: lroot,
    lyrics: () => ({ shown: showLyrics, synced, cur, count: lines().length, has: !!lyr, pausedUntil }),
    isShown: () => showLyrics,
    setLyrics(v) { showLyrics = v; apply(); this.refresh(); },
    on(ev) { if (ev === "pos") follow(false); },
    show: (v) => ui.setProp(root, "visible", v),
    refresh() {
      const t = P.current();
      const data = t ? coverBytes(t) : null;
      ui.setProp(note, "visible", !data);
      CV.bind(img, data ? t : null, SIZE * 2);
      ui.setText(title, t ? t.title : "未在播放");
      ui.setText(artist, t ? t.artist : "");
      ui.setText(album, t ? t.album : "");
      loadFor(t);
      apply();
      follow(true);
    },
  };
}
