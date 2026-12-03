// Now-playing page: large cover + track info (lyrics join in step 5). Look: .now-* in style.js.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app } from "./ctx.js";
import { coverBytes } from "./covers.js";
import * as CV from "./coverview.js";
import * as P from "./player.js";

const label = (props, text = "") => ({ type: "label", props: { text_align: "left", ...props }, text });
export const SIZE = 280;

export function create(parent) {
  const root = ui.append(app, parent, { type: "box", props: { direction: "row", align: "center", justify: "center", width: "100%", grow: 1, shrink: 1, gap: 40, visible: false } });
  const cv = ui.append(app, root, { type: "box", props: { direction: "column", align: "center", justify: "center", width: SIZE, height: SIZE, shrink: 0, overflow: "clip" } });
  dg.dg_node_set_class(cv, "cover");
  const img = ui.append(app, cv, { type: "image", props: { width: SIZE, height: SIZE, image_fit: "cover", visible: false } });
  const note = ui.append(app, cv, label({ width: SIZE, height: SIZE, text_align: "center" }, "♪"));
  dg.dg_node_set_class(note, "cover-note-big");
  const info = ui.append(app, root, { type: "box", props: { direction: "column", justify: "center", width: 360, shrink: 1, gap: 8 } });
  const title = ui.append(app, info, label({ width: "100%", height: 34 }));
  const artist = ui.append(app, info, label({ width: "100%", height: 22 }));
  const album = ui.append(app, info, label({ width: "100%", height: 20 }));
  dg.dg_node_set_class(title, "now-title");
  dg.dg_node_set_class(artist, "now-artist");
  dg.dg_node_set_class(album, "page-sub");
  return {
    root, img,
    show: (v) => ui.setProp(root, "visible", v),
    refresh() {
      const t = P.current();
      const data = t ? coverBytes(t) : null;
      ui.setProp(note, "visible", !data);
      CV.bind(img, data ? t : null, SIZE * 2);
      ui.setText(title, t ? t.title : "未在播放");
      ui.setText(artist, t ? t.artist : "");
      ui.setText(album, t ? t.album : "");
    },
  };
}
