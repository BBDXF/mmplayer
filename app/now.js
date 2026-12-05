// Now-playing page: large cover + track info (lyrics join in step 5). Look: .now-* in style.js.
import * as ui from "drawgui";
import { coverBytes } from "./covers.js";
import * as CV from "./coverview.js";
import * as P from "./player.js";
import { pl } from "./player.js";
import { loadLyrics, lineAt } from "./lyrics.js";

export const SIZE = 280;

export function create(parent) {
  const root = ui.box(parent, { direction: "row", align: "center", justify: "center", width: "100%", grow: 1, shrink: 1, gap: 40, visible: false });
  const left = ui.box(root, { direction: "column", align: "center", justify: "center", width: SIZE, shrink: 0, gap: 16 });
  const cv = ui.box(left, { class: "cover", direction: "column", align: "center", justify: "center", width: SIZE, height: SIZE, shrink: 0, overflow: "clip" });
  const img = ui.image(cv, { width: SIZE, height: SIZE, image_fit: "cover", visible: false });
  const note = ui.text(cv, { class: "cover-note-big", width: SIZE, text_align: "center", text: "♪" });
  const info = ui.box(left, { direction: "column", justify: "center", width: SIZE, shrink: 1, gap: 6 });
  const title = ui.text(info, { class: "now-title", width: "100%" });
  const artist = ui.text(info, { class: "now-artist", width: "100%" });
  const album = ui.text(info, { class: "page-sub", width: "100%" });
  // --- lyrics: list (synced lines padded with PAD blank rows so the first/last line can sit centred) ---
  const PAD = 5, ROW = 56, FOLLOW_PAUSE = 3000;
  let lyr = null, synced = false, cur = -1, pausedUntil = 0, showLyrics = true, lastKey = "";
  const lines = () => (lyr ? lyr.lines : []);
  const pad = () => (synced ? PAD : 0);
  let rowCount = 0;
  const lbox = ui.box(root, { direction: "column", grow: 1, shrink: 1, min_width: 0, height: "100%", visible: false });
  const empty = ui.text(lbox, { class: "lyr-empty", width: "100%", height: "100%", text_align: "center", visible: false, text: "暂无歌词" });
  const rowsState = new Map(); // row root handle -> {text, tr}
  const list = ui.list(lbox, {
    class: "lyr-list", width: "100%", grow: 1, shrink: 1, min_height: 0, rowHeight: ROW,
    provider: {
      count: () => rowCount,
      key: (i) => i + 1,
      bind(row, r) {
        let st = rowsState.get(r.handle);
        if (!st) {
          const box = ui.box(r, { direction: "column", justify: "center", width: "100%", height: ROW, padding_l: 16, padding_r: 16, gap: 2 });
          rowsState.set(r.handle, (st = { root: r, text: ui.text(box, { class: "lyr-text", width: "100%" }), tr: ui.text(box, { class: "lyr-tr", width: "100%" }) }));
        }
        st.row = row;
        const i = row - pad();
        const l = lines()[i];
        r.set("class", "lyr-row" + (synced && i === cur ? " cur" : "") + (synced && l && i < cur ? " past" : ""));
        st.text.set("text", l ? l.text : "");
        st.tr.set("text", l && l.tr ? l.tr : "");
        st.tr.set("visible", !!(l && l.tr));
      },
    },
    onScroll: () => (pausedUntil = Date.now() + FOLLOW_PAUSE),
    onSelect(e) {
      const l = synced ? lines()[e.index - PAD] : null;
      if (!l) return;
      pausedUntil = 0;
      if (P.current()) P.seekTo(l.t);
    },
  });
  const follow = (force) => {
    if (!synced || !showLyrics) return;
    const i = lineAt(lines(), pl.pos);
    if (i === cur && !force) return;
    cur = i;
    list.call("refresh");
    if (i >= 0 && (force || Date.now() >= pausedUntil)) scrollSoon(i + PAD);
  };
  const scrollSoon = (row) => list.call("scroll_to", row, 2); // 2 = centre; drawgui defers it until the list is laid out
  const apply = () => {
    info.set("visible", true);
    lbox.set("visible", showLyrics);
    root.set("gap", showLyrics ? 40 : 0);
    empty.set("visible", showLyrics && !lyr);
    list.set("visible", showLyrics && !!lyr);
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
    rowCount = lyr ? lines().length + 2 * pad() : 0;
    list.call("refresh");
  };
  return {
    root, img, list, listNode: list,
    rowNode: (i) => [...rowsState.values()].find((st) => st.row === i)?.root,
    range() { let first = 1e9, last = -1; for (const st of rowsState.values()) if (st.row >= 0) (first = Math.min(first, st.row), (last = Math.max(last, st.row))); return { first: last < 0 ? -1 : first, last }; },
    lyrics: () => ({ shown: showLyrics, synced, cur, count: lines().length, has: !!lyr, pausedUntil }),
    isShown: () => showLyrics,
    setLyrics(v) { showLyrics = v; apply(); this.refresh(); },
    on(ev) { if (ev === "pos") follow(false); },
    show: (v) => root.set("visible", v),
    refresh() {
      const t = P.current();
      const data = t ? coverBytes(t) : null;
      note.set("visible", !data);
      CV.bind(img, data ? t : null, SIZE * 2);
      title.set("text", t ? t.title : "未在播放");
      artist.set("text", t ? t.artist : "");
      album.set("text", t ? t.album : "");
      loadFor(t);
      apply();
      follow(true);
    },
  };
}
