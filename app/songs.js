// Songs view: ONE ui.table over a row source. Sources (modes): "lib" (all songs: search + sort), "group" (tracks of the
// selected artist/album), "playlist" (user order, reorder/remove), "queue" (play queue: reorder/remove/jump).
// Playing row = row class "playing" (look in style.js). Row buttons (add / up / down / remove) live in the last column.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { ICON } from "./ctx.js";
import { fmt, cmp } from "./util.js";
import { cfg, saveConfigSoon } from "./config.js";
import * as L from "./library.js";
import * as P from "./player.js";
import { state } from "./store.js";
import * as CV from "./coverview.js";

const KEY = [null, (t) => t.title, (t) => t.artist, (t) => t.album, null];

/** hooks: onInfo(count), addTo(tracks, anchorNode), source() -> {mode, tracks, playlist?}. */
export function create(app, parent, { onInfo, addTo, source }) {
  let rows = [];
  let src = { mode: "lib", tracks: [] };
  const sortKey = () => (src.mode === "lib" ? "all" : src.mode === "group" ? "group" : null);
  const sortOf = () => (sortKey() ? cfg.sort?.[sortKey()] : null);
  const isCur = (r) => (src.mode === "queue" ? r === P.pl.cur : rows[r] && rows[r].path === (P.current()?.path ?? "\0"));
  const act = (name, row, node) => {
    if (row < 0 || row >= rows.length) return;
    if (name === "add") return addTo([rows[row]], node);
    const d = name === "up" ? -1 : 1;
    if (name === "rm") {
      if (src.mode === "queue") P.removeAt(row);
      else if (src.mode === "playlist") L.removeFromPlaylist(src.playlist, row);
      else return;
      table.remove(row, 1);
    } else {
      const j = src.mode === "queue" ? P.move(row, d) : src.mode === "playlist" ? L.movePlaylistTrack(src.playlist, row, d) : row;
      if (j === row) return;
      table.move(row, 1, j);
      table.select(j);
    }
    refresh();
  };
  const table = ui.table(app, parent, {
    count: 0, rowHeight: 40, headerHeight: 34, grow: 1,
    columns: [
      { title: "#", width: 56, min: 40, resizable: false, align: "right", text: (r) => String(r + 1) },
      {
        title: "标题", width: 100, min: 100, flex: 3, sortable: true,
        build(box) {
          const cv = ui.append(app, box, { type: "box", props: { width: 32, height: 32, shrink: 0, overflow: "clip", margin_r: 10 } });
          dg.dg_node_set_class(cv, "cover");
          const img = ui.append(app, cv, { type: "image", props: { width: 32, height: 32, image_fit: "cover", visible: false } });
          const text = ui.append(app, box, { type: "label", props: { text_align: "left", grow: 1, shrink: 1, min_width: 0, height: 32 } });
          return { img, text };
        },
        bind(st, r) {
          ui.setText(st.text, rows[r]?.title ?? "");
          CV.bind(st.img, rows[r] ?? null, 64);
        },
      },
      { title: "歌手", width: 80, min: 80, flex: 2, sortable: true, text: (r) => rows[r]?.artist ?? "" },
      { title: "专辑", width: 80, min: 80, flex: 2, sortable: true, text: (r) => rows[r]?.album ?? "" },
      { title: "时长", width: 70, min: 56, resizable: false, sortable: true, align: "right", text: (r) => (rows[r]?.dur ? fmt(rows[r].dur) : "") },
      {
        title: "", width: 124, min: 124, resizable: false,
        build(box) {
          const mkb = (name, icon, tip, cls = "ghost") => {
            const b = ui.append(app, box, { type: "button", props: { width: 32, height: 30 } });
            dg.dg_node_set_class(b, cls);
            dg.dg_node_set_icon(b, ICON[icon] ?? 0);
            dg.dg_node_set_tooltip(b, tip);
            ui.on(b, "click", (e) => act(name, e.item, b));
            return b;
          };
          return { add: mkb("add", "playlist-add", "添加到歌单"), up: mkb("up", "chevron-up", "上移"), down: mkb("down", "chevron-down", "下移"), rm: mkb("rm", "close", "移除") };
        },
        bind(st) {
          const q = src.mode === "queue" || src.mode === "playlist";
          ui.setProp(st.add, "visible", !q);
          for (const k of ["up", "down", "rm"]) ui.setProp(st[k], "visible", q);
        },
      },
    ],
    rowClass: (r) => (isCur(r) ? "playing" : ""),
    onResize(col, w) {
      cfg.cols = { ...(cfg.cols ?? {}), [col]: w };
      saveConfigSoon();
    },
    onSort(col, asc) {
      const k = sortKey();
      if (!k) return table.setSort(-1, true);
      cfg.sort = { ...(cfg.sort ?? {}), [k]: { c: col, asc } };
      saveConfigSoon();
      refresh();
    },
    onSelect(row, activated) {
      if (!activated || !rows[row]) return;
      if (src.mode === "queue") P.jumpTo(row);
      else P.playList(rows, row);
    },
  });
  for (const [c, w] of Object.entries(cfg.cols ?? {})) if (Number.isFinite(w)) table.setColumnWidth(Number(c), w);
  function refresh() {
    src = source();
    let r = src.mode === "lib" ? L.filterTracks(src.tracks, state.search) : src.tracks;
    const s = sortOf();
    if (s && s.c > 0) {
      const dir = s.asc ? 1 : -1;
      r = r.slice();
      if (s.c === 4) r.sort((a, b) => (a.dur - b.dur) * dir);
      else r.sort((a, b) => cmp(KEY[s.c](a), KEY[s.c](b)) * dir);
    }
    rows = r;
    table.setCount(rows.length);
    table.rebind();
    table.setSort(s && s.c > 0 ? s.c : -1, !s || s.asc);
    if (onInfo) onInfo(rows.length);
  }
  return { table, refresh, rebind: () => table.rebind(), rows: () => rows, mode: () => src.mode, indexOf: (path) => rows.findIndex((t) => t.path === path), act };
}
