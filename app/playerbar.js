// Bottom player bar: cover + title, transport, seek, time, volume. Reads player state; actions go to player.js.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { K, ICON } from "./ctx.js";
import { fmt } from "./util.js";
import * as P from "./player.js";
import { pl } from "./player.js";
import { coverBytes } from "./covers.js";

const MODE_ICON = { seq: "list", loop: "repeat", one: "repeat-one", shuffle: "shuffle" };

export function create(n) {
  const icon = (node, name) => dg.dg_node_set_icon(node, ICON[name] ?? 0);
  const tip = (node, text) => dg.dg_node_set_tooltip(node, text);
  tip(n.prev, "上一首"); tip(n.next, "下一首");
  ui.on(n.play, "click", () => P.togglePause());
  ui.on(n.prev, "click", () => P.prev());
  ui.on(n.next, "click", () => P.next());
  ui.on(n.mode, "click", () => P.cycleMode());
  ui.on(n.mute, "click", () => P.toggleMute());
  ui.on(n.seek, "slider_changed", () => P.seekFrac(ui.getSlider(n.seek)));
  ui.on(n.vol, "slider_changed", () => P.setVolume(ui.getSlider(n.vol)));

  const r = {
    track() {
      const t = P.current();
      ui.setText(n.btitle, t ? t.title : (pl.error ? "" : "未在播放"));
      ui.setText(n.bartist, pl.error ? pl.error : t ? `${t.artist} · ${t.album}` : "");
      const data = t ? coverBytes(t) : null;
      ui.setProp(n.coverImg, "visible", !!data);
      ui.setProp(n.coverNote, "visible", !data);
      if (data) dg.dg_node_set_image_data_ex(n.coverImg, data, 0, 160, K.DG_IMAGE_LOAD_ASYNC);
      r.state();
      r.pos();
    },
    state() {
      icon(n.play, pl.paused || !pl.loaded ? "play" : "pause");
      tip(n.play, pl.paused ? "播放" : "暂停");
    },
    pos() {
      ui.setText(n.tcur, fmt(pl.pos));
      ui.setText(n.ttot, pl.duration > 0 ? fmt(pl.duration) : "0:00");
      ui.setProp(n.seek, "value", pl.duration > 0 ? Math.min(1, pl.pos / pl.duration) : 0);
    },
    volume() {
      icon(n.mute, pl.muted || pl.volume === 0 ? "mute" : "volume");
      ui.setProp(n.vol, "value", pl.muted ? 0 : pl.volume / 100);
    },
    mode() {
      icon(n.mode, MODE_ICON[pl.mode]);
      tip(n.mode, P.MODE_NAME[pl.mode]);
    },
    all() { r.track(); r.volume(); r.mode(); },
    on(ev) {
      if (ev === "track") r.track();
      else if (ev === "state" || ev === "error") (ev === "error" ? r.track() : r.state());
      else if (ev === "pos" || ev === "duration") r.pos();
      else if (ev === "volume") r.volume();
      else if (ev === "mode") r.mode();
    },
  };
  return r;
}
