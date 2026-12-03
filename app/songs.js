// Songs view: one ui.table over the (filtered + sorted) track list. Playing row = row class "playing" (look in style.js).
import * as ui from "drawgui";
import { fmt, cmp } from "./util.js";
import { cfg, saveConfigSoon } from "./config.js";
import * as L from "./library.js";
import * as P from "./player.js";
import { state } from "./store.js";

const KEY = [null, (t) => t.title, (t) => t.artist, (t) => t.album, null];
const SORT_KEY = "all";

export function create(app, parent, onInfo) {
  let rows = [];
  const sort = () => cfg.sort?.[SORT_KEY];
  const table = ui.table(app, parent, {
    count: 0, rowHeight: 40, headerHeight: 34, grow: 1,
    columns: [
      { title: "#", width: 56, min: 40, resizable: false, align: "right", text: (r) => String(r + 1) },
      { title: "标题", width: 260, min: 100, flex: 3, sortable: true, text: (r) => rows[r]?.title ?? "" },
      { title: "歌手", width: 160, min: 80, flex: 2, sortable: true, text: (r) => rows[r]?.artist ?? "" },
      { title: "专辑", width: 160, min: 80, flex: 2, sortable: true, text: (r) => rows[r]?.album ?? "" },
      { title: "时长", width: 80, min: 56, resizable: false, sortable: true, align: "right", text: (r) => (rows[r]?.dur ? fmt(rows[r].dur) : "") },
    ],
    rowClass: (r) => (rows[r] && rows[r].path === (P.current()?.path ?? "\0") ? "playing" : ""),
    onSort(col, asc) {
      cfg.sort = { ...(cfg.sort ?? {}), [SORT_KEY]: { c: col, asc } };
      saveConfigSoon();
      refresh();
    },
    onSelect(row, activated) {
      if (activated && rows[row]) P.playList(rows, row);
    },
  });
  function refresh() {
    let r = L.filterTracks(L.lib.tracks, state.search);
    const s = sort();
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
  return { table, refresh, rebind: () => table.rebind(), rows: () => rows, indexOf: (path) => rows.findIndex((t) => t.path === path) };
}
