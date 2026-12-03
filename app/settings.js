// Settings page: library folders (add / remove / rescan + scan progress) and theme. Look lives in style.js.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app } from "./ctx.js";
import { cfg } from "./config.js";
import * as L from "./library.js";

const label = (props, text = "") => ({ type: "label", props: { text_align: "left", ...props }, text });

export function create(parent, { onAdd, onTheme }) {
  const mk = (p, cls, spec) => {
    const node = ui.append(app, p, spec);
    if (cls) dg.dg_node_set_class(node, cls);
    return node;
  };
  const root = mk(parent, "settings", { type: "box", props: { direction: "column", width: "100%", grow: 1, shrink: 1, gap: 10, padding_t: 8, visible: false } });
  mk(root, "section-title", label({ width: "100%", height: 24 }, "音乐库文件夹"));
  const listNode = mk(root, "folder-list", { type: "list", props: { width: "100%", grow: 1, shrink: 1, min_height: 120 } });
  const actions = mk(root, "", { type: "box", props: { direction: "row", align: "center", width: "100%", height: 36, gap: 8, shrink: 0 } });
  const add = mk(actions, "btn", { type: "button", props: { width: 120, height: 34 }, text: "添加文件夹" });
  const rescan = mk(actions, "btn", { type: "button", props: { width: 100, height: 34 }, text: "重新扫描" });
  const progress = mk(actions, "scan-status", label({ grow: 1, height: 20, padding_l: 8 }, ""));
  mk(root, "section-title", label({ width: "100%", height: 24, margin_t: 12 }, "外观"));
  const themeRow = mk(root, "", { type: "box", props: { direction: "row", align: "center", width: "100%", height: 36, gap: 8, shrink: 0 } });
  const theme = mk(themeRow, "btn", { type: "button", props: { width: 160, height: 34 }, text: "切换深色模式" });

  const folders = ui.lazyList(app, listNode, {
    rowHeight: 40, count: 0,
    types: {
      row: {
        build(r) {
          dg.dg_node_set_class(r, "folder-row");
          const box = mk(r, "", { type: "box", props: { direction: "row", align: "center", width: "100%", height: 40, gap: 8, padding_l: 12, padding_r: 8 } });
          const path = mk(box, "folder-path", label({ grow: 1, shrink: 1, min_width: 0, height: 20 }, ""));
          const rm = mk(box, "btn", { type: "button", props: { width: 64, height: 28 }, text: "移除" });
          ui.on(rm, "click", (e) => removeAt(e.item));
          return { path, rm };
        },
        bind(st, row) { ui.setText(st.path, cfg.folders[row] ?? ""); },
      },
    },
  });
  function removeAt(i) {
    if (i < 0 || i >= cfg.folders.length) return;
    L.setFolders(cfg.folders.filter((_, k) => k !== i));
    refresh();
  }
  ui.on(add, "click", onAdd);
  ui.on(rescan, "click", () => L.scan());
  ui.on(theme, "click", onTheme);
  function refresh() {
    folders.setCount(cfg.folders.length);
    folders.rebind();
    ui.setText(progress, L.lib.scanning ? `扫描中 ${L.lib.done}/${L.lib.total}` : `${L.lib.tracks.length} 首歌曲`);
  }
  return {
    root, folders, add, rescan, progress, theme, refresh, removeAt,
    show: (v) => ui.setProp(root, "visible", v),
    setDark: (dark) => ui.setText(theme, dark ? "切换浅色模式" : "切换深色模式"),
  };
}
