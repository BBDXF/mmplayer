// Settings page: library folders (add / remove / rescan + scan progress) and theme. Look lives in style.js.
import * as ui from "drawgui";
import { cfg } from "./config.js";
import * as L from "./library.js";

export function create(parent, { onAdd, onTheme }) {
  const root = ui.box(parent, { class: "settings", direction: "column", width: "100%", grow: 1, shrink: 1, gap: 10, padding_t: 8, visible: false });
  ui.text(root, { class: "section-title", width: "100%", text: "音乐库文件夹" });
  const rowsState = new Map(); // row root handle -> {path, rm, row}
  const folders = ui.list(root, {
    class: "folder-list", width: "100%", grow: 1, shrink: 1, min_height: 120, rowHeight: 40,
    provider: {
      count: () => cfg.folders.length,
      key: (i) => i + 1,
      bind(i, r) {
        let st = rowsState.get(r.handle);
        if (!st) {
          r.set("class", "folder-row");
          const box = ui.box(r, { direction: "row", align: "center", width: "100%", height: 40, gap: 8, padding_l: 12, padding_r: 8 });
          st = { i: -1, path: ui.text(box, { class: "folder-path", grow: 1, shrink: 1, min_width: 0 }), rm: ui.button(box, { class: "btn", width: 64, height: 28, text: "移除" }) };
          st.rm.on("activate", () => removeAt(st.i));
          rowsState.set(r.handle, st);
        }
        st.i = i;
        st.row = i;
        st.path.set("text", cfg.folders[i] ?? "");
      },
    },
  });
  const actions = ui.box(root, { direction: "row", align: "center", width: "100%", height: 36, gap: 8, shrink: 0 });
  const add = ui.button(actions, { class: "btn", width: 120, height: 34, text: "添加文件夹" });
  const rescan = ui.button(actions, { class: "btn", width: 100, height: 34, text: "重新扫描" });
  const progress = ui.text(actions, { class: "scan-status", grow: 1, padding_l: 8 });
  ui.text(root, { class: "section-title", width: "100%", margin_t: 12, text: "外观" });
  const themeRow = ui.box(root, { direction: "row", align: "center", width: "100%", height: 36, gap: 8, shrink: 0 });
  const theme = ui.button(themeRow, { class: "btn", width: 160, height: 34, text: "切换深色模式" });

  function removeAt(i) {
    if (i < 0 || i >= cfg.folders.length) return;
    L.setFolders(cfg.folders.filter((_, k) => k !== i));
    refresh();
  }
  add.on("activate", onAdd);
  rescan.on("activate", () => L.scan());
  theme.on("activate", onTheme);
  function refresh() {
    folders.call("refresh");
    progress.set("text", L.lib.scanning ? `扫描中 ${L.lib.done}/${L.lib.total}` : `${L.lib.tracks.length} 首歌曲`);
  }
  return {
    rowState: (i) => [...rowsState.values()].find((st) => st.row === i),
    root, folders, add, rescan, progress, theme, refresh, removeAt,
    show: (v) => root.set("visible", v),
    setDark: (dark) => theme.set("text", dark ? "切换浅色模式" : "切换深色模式"),
  };
}
