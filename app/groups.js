// Group list (artists / albums): a lazy list of group rows on the left of the songs table. Look: .group-row in style.js.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app } from "./ctx.js";
import * as L from "./library.js";
import * as CV from "./coverview.js";

const label = (props, text = "") => ({ type: "label", props: { text_align: "left", ...props }, text });

export function create(parent, { onSelect, onPlay }) {
  let groups = [];
  let kind = "artists";
  let sel = "";
  const root = ui.append(app, parent, { type: "list", props: { width: 300, height: "100%", shrink: 0, visible: false } });
  dg.dg_node_set_class(root, "group-list");
  const list = ui.lazyList(app, root, {
    rowHeight: 56, count: 0,
    types: {
      row: {
        build(r) {
          const row = ui.append(app, r, { type: "box", props: { direction: "row", align: "center", width: "100%", height: 56, gap: 10, padding_l: 10, padding_r: 10 } });
          const cv = ui.append(app, row, { type: "box", props: { width: 40, height: 40, shrink: 0, overflow: "clip" } });
          dg.dg_node_set_class(cv, "cover");
          const img = ui.append(app, cv, { type: "image", props: { width: 40, height: 40, image_fit: "cover", visible: false } });
          const box = ui.append(app, row, { type: "box", props: { direction: "column", justify: "center", grow: 1, shrink: 1, min_width: 0, height: 56, gap: 2 } });
          const name = ui.append(app, box, label({ width: "100%", height: 20 }));
          const sub = ui.append(app, box, label({ width: "100%", height: 16 }));
          dg.dg_node_set_class(name, "group-name");
          dg.dg_node_set_class(sub, "group-sub");
          return { name, sub, img };
        },
        bind(st, row, r) {
          const g = groups[row];
          dg.dg_node_set_class(r, "group-row" + (g && g.key === sel ? " active" : ""));
          ui.setText(st.name, g?.label ?? "");
          CV.bind(st.img, g ? g.tracks[0] ?? null : null, 128);
          ui.setText(st.sub, g ? `${g.tracks.length} 首${g.sub ? " · " + g.sub : ""}` : "");
        },
      },
    },
  });
  ui.on(root, "list_select", (e) => {
    const g = groups[e.x];
    if (!g) return;
    onSelect(g);
    if (e.clicks === 2) onPlay(g);
  });
  return {
    root, list,
    groups: () => groups,
    find: (key) => groups.find((g) => g.key === key),
    /** reload the groups of `k` (filtered by `q` on the label); `selKey` is the highlighted group */
    refresh(k, q, selKey) {
      kind = k;
      sel = selKey ?? "";
      const all = L.groupsOf(kind);
      const w = q.toLowerCase();
      groups = w ? all.filter((g) => g.label.toLowerCase().includes(w)) : all;
      list.setCount(groups.length);
      list.rebind();
    },
    show: (v) => ui.setProp(root, "visible", v),
  };
}
