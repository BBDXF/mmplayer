// Group list (artists / albums): a ui.list of group rows on the left of the songs table. Look: .group-row in style.js.
import * as ui from "drawgui";
import * as L from "./library.js";
import * as CV from "./coverview.js";

export function create(parent, { onSelect, onPlay }) {
  let groups = [];
  let kind = "artists";
  let sel = "";
  const rowsState = new Map(); // row root handle -> {name, sub, img}
  const root = ui.list(parent, {
    class: "group-list", width: 300, height: "100%", shrink: 0, visible: false, rowHeight: 56,
    provider: {
      count: () => groups.length,
      key: (i) => i + 1,
      bind(i, r) {
        let st = rowsState.get(r.handle);
        if (!st) {
          const row = ui.box(r, { direction: "row", align: "center", width: "100%", height: 56, gap: 10, padding_l: 10, padding_r: 10 });
          const cv = ui.box(row, { class: "cover", width: 40, height: 40, shrink: 0, overflow: "clip" });
          const img = ui.image(cv, { width: 40, height: 40, image_fit: "cover", visible: false });
          const box = ui.box(row, { direction: "column", justify: "center", grow: 1, shrink: 1, min_width: 0, gap: 2 });
          rowsState.set(r.handle, (st = { row: -1, img, name: ui.text(box, { class: "group-name", width: "100%" }), sub: ui.text(box, { class: "group-sub", width: "100%" }) }));
        }
        st.row = i;
        const g = groups[i];
        r.set("class", "group-row" + (g && g.key === sel ? " active" : ""));
        st.name.set("text", g?.label ?? "");
        CV.bind(st.img, g ? g.tracks[0] ?? null : null, 128);
        st.sub.set("text", g ? `${g.tracks.length} 首${g.sub ? " · " + g.sub : ""}` : "");
      },
    },
    onSelect(e) {
      const g = groups[e.index];
      if (g) onSelect(g);
    },
    onActivate(e) {
      const g = groups[e.index];
      if (g) onPlay(g);
    },
  });
  return {
    root, list: root,
    rowState: (i) => [...rowsState.values()].find((st) => st.row === i),
    groups: () => groups,
    find: (key) => groups.find((g) => g.key === key),
    /** reload the groups of `k` (filtered by `q` on the label); `selKey` is the highlighted group */
    refresh(k, q, selKey) {
      kind = k;
      sel = selKey ?? "";
      const all = L.groupsOf(kind);
      const w = q.toLowerCase();
      groups = w ? all.filter((g) => g.label.toLowerCase().includes(w)) : all;
      root.call("refresh");
    },
    show: (v) => root.set("visible", v),
  };
}
