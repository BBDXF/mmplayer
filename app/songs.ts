// Songs view: ONE ui.table over a row source. Sources (modes): "lib" (all songs: search + sort), "group" (tracks of the
// selected artist/album), "playlist" (user order, reorder/remove), "queue" (play queue: reorder/remove/jump).
// Rows are painted by a ui.table provider (cell callback per column). Playing row = cell class "playing" (look in style.js).
// Row buttons (add / up / down / remove) live in the last column.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { ICON } from "./ctx.js";
import { fmt, cmp } from "./util.js";
import * as L from "./library.js";
import * as PD from "./playlistdata.js";
import * as P from "./player.js";
import { state } from "./store.js";
import * as CV from "./coverview.js";

const KEY = [null, (t) => t.title, (t) => t.artist, (t) => t.album, null];
const COLUMNS = [
  { title: "#", width: 56, min: 40, resizable: false, align: "right" as const },
  { title: "标题", width: 100, min: 100, flex: 3, sortable: true },
  { title: "歌手", width: 80, min: 80, flex: 2, sortable: true },
  { title: "专辑", width: 80, min: 80, flex: 2, sortable: true },
  { title: "时长", width: 70, min: 56, resizable: false, sortable: true, align: "right" as const },
  { title: "", width: 124, min: 124, resizable: false },
];

/** hooks: onInfo(count), addTo(tracks, anchorNode), source() -> {mode, tracks, playlist?}. */
export function create(parent, { onInfo, addTo, source }) {
  let rows = [];
  let src: any = { mode: "lib", tracks: [] };
  const sortKey = () => (src.mode === "lib" ? "all" : src.mode === "group" ? "group" : null);
  const sorts: any = {}; // per source kind, in memory only
  const sortOf = () => (sortKey() ? sorts[sortKey()] : null);
  let selectedRow = -1;
  let binds = 0; // provider cell calls (bench / tests)
  const echoes = []; // sort_by calls whose echo event is still pending
  let shown = null; // sort indicator currently painted: {c, asc} | null
  const isCur = (r) => (src.mode === "queue" ? r === P.pl.cur : rows[r] && rows[r].path === (P.current()?.path ?? "\0"));
  const act = (name, row, node) => {
    if (row < 0 || row >= rows.length) return;
    if (name === "add") return addTo([rows[row]], node);
    const d = name === "up" ? -1 : 1;
    if (name === "rm") {
      if (src.mode === "queue") P.removeAt(row);
      else if (src.mode === "playlist") PD.removeFromPlaylist(src.playlist, row);
      else return;
    } else {
      const j = src.mode === "queue" ? P.move(row, d) : src.mode === "playlist" ? PD.movePlaylistTrack(src.playlist, row, d) : row;
      if (j === row) return;
      refresh();
      selectedRow = j;
      table.set("selected", j);
      return;
    }
    refresh();
  };

  // --- cells: built once per recycled cell box (state kept per handle), rebound on every row bind ---
  const cells = new Map(); // cell handle -> {row, ...nodes}
  const label = (cell, props) => ui.text(cell, { grow: 1, shrink: 1, min_width: 0, ...props });
  function build(col, cell) {
    const st: any = { row: -1, col };
    if (col === 1) {
      const cv = ui.box(cell, { class: "cover", width: 32, height: 32, shrink: 0, overflow: "clip", margin_r: 10 });
      st.img = ui.image(cv, { width: 32, height: 32, image_fit: "cover", visible: false });
      st.text = label(cell, {});
    } else if (col === 5) {
      const mkb = (name, icon, tip) => {
        const b = ui.button(cell, { class: "ghost", width: 32, height: 30, icon: ICON[icon] || undefined });
        b.on("activate", () => act(name, st.row, b));
        return b;
      };
      st.add = mkb("add", "playlist-add", "添加到歌单");
      st.up = mkb("up", "chevron-up", "上移");
      st.down = mkb("down", "chevron-down", "下移");
      st.rm = mkb("rm", "close", "移除");
    } else {
      st.text = label(cell, col === 0 || col === 4 ? { text_align: "right" } : {});
    }
    return st;
  }
  const textOf = (col, r) => {
    const t = rows[r];
    return col === 0 ? String(r + 1) : col === 2 ? t?.artist ?? "" : col === 3 ? t?.album ?? "" : col === 4 ? (t?.dur ? fmt(t.dur) : "") : t?.title ?? "";
  };
  const cell = (r, col, node, rebind) => {
    let st = cells.get(node.handle);
    if (!st) cells.set(node.handle, (st = build(col, node)));
    st.row = r;
    binds++;
    node.set("class", isCur(r) ? "tc playing" : "tc");
    if (col === 5) {
      const q = src.mode === "queue" || src.mode === "playlist";
      st.add.set("visible", !q);
      for (const k of ["up", "down", "rm"]) st[k].set("visible", q);
      return;
    }
    st.text.set("text", textOf(col, r));
    if (col === 1) CV.bind(st.img, rows[r] ?? null, 128);
  };

  const table = ui.table(parent, {
    rowHeight: 40, headerHeight: 34, grow: 1, columns: COLUMNS,
    provider: { count: () => rows.length, key: (i) => i + 1, cell },
    onSort(e) {
      if (!sortKey()) return clearIndicator();
      const k = echoes.findIndex((x) => x.c === e.index && x.asc === (e.value !== 0));
      if (k >= 0) return void echoes.splice(0, k + 1); // our own (possibly late) sort_by echo
      echoes.length = 0;
      sorts[sortKey()] = { c: e.index, asc: e.value !== 0 };
      refresh();
    },
    onSelect: (e) => (selectedRow = e.index),
    onActivate(e) {
      const row = e.index;
      if (!rows[row]) return;
      if (src.mode === "queue") P.jumpTo(row);
      else P.playList(rows, row);
    },
  });
  // table.sort_by(-1) clears the sort indicator
  function clearIndicator() {
    table.sort_by(-1);
    shown = null;
  }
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
    const want = s && s.c > 0 ? s : null;
    if (!want && shown) clearIndicator();
    else if (want && (!shown || shown.c !== want.c || shown.asc !== want.asc)) {
      shown = { c: want.c, asc: want.asc };
      echoes.push({ c: want.c, asc: want.asc });
      table.sort_by(want.c, want.asc);
    }
    table.call("refresh");
    if (onInfo) onInfo(rows.length);
  }
  const body = table.part("body");
  /** test/bench probe: the table's live state through public calls only */
  const probe = {
    body, header: table.part("header"),
    selected: () => selectedRow,
    binds: () => binds,
    widths() { const t = dg.dg_get_columns(table.handle).text.split("\t"); return t.slice(3).map(Number); },
    viewportWidth: () => Number(dg.dg_get_columns(table.handle).text.split("\t")[0]),
    scrollOffset: () => dg.dg_node_get_scroll_offset(body.handle).y,
    range() { let first = 1e9, last = -1; for (const st of cells.values()) if (st.col === 0 && st.row >= 0) (first = Math.min(first, st.row), (last = Math.max(last, st.row))); return { first: last < 0 ? -1 : first, last }; },
    cell(row, col) { let r = null; for (const st of cells.values()) if (st.col === col && st.row === row) r = st; return r; },
  };
  return { table, probe, refresh, sorts, rebind: () => table.call("refresh"), rows: () => rows, mode: () => src.mode, indexOf: (path) => rows.findIndex((t) => t.path === path), act };
}
