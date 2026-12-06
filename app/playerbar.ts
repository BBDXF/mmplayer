// Bottom player bar: cover + title, transport, seek, time, volume. Reads player state; actions go to player.js.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { K, ICON } from "./ctx.js";
import { fmt } from "./util.js";
import * as P from "./player.js";
import { pl } from "./player.js";
import { coverBytes } from "./covers.js";
import { loadLyrics, lineAt } from "./lyrics.js";
import * as CV from "./coverview.js";

const MODE_ICON = { seq: "list", loop: "repeat", one: "repeat-one", shuffle: "shuffle" };

export function create(n) {
  const icon = (node, name) => node.set("icon", ICON[name] || undefined);
  const tip = (node, text) => node.set("tooltip", text);
  tip(n.prev, "上一首"); tip(n.next, "下一首");
  ui.on(n.play, "activate", () => P.togglePause());
  ui.on(n.prev, "activate", () => P.prev());
  ui.on(n.next, "activate", () => P.next());
  ui.on(n.mode, "activate", () => P.cycleMode());
  ui.on(n.mute, "activate", () => P.toggleMute());
  n.seek.on("change", (e) => P.seekFrac(e.value));
  n.vol.on("change", (e) => P.setVolume(e.value));

  let lyr = null, lyrCur = -2, lyrText = "";
  const setLyric = (txt) => txt !== lyrText && ui.setText(n.blyric, (lyrText = txt));
  const lyric = () => {
    const i = lyr && lyr.synced ? lineAt(lyr.lines, pl.pos) : -1;
    if (i === lyrCur) return;
    lyrCur = i;
    setLyric(i >= 0 ? lyr.lines[i].text : "");
  };
  const r: any = {
    lyricText: () => lyrText,
    track() {
      const t = P.current();
      try { lyr = t ? loadLyrics(t) : null; } catch (e) { lyr = null; }
      lyrCur = -2;
      setLyric("");
      ui.setText(n.btitle, t ? t.title : (pl.error ? "" : "未在播放"));
      ui.setText(n.bartist, pl.error ? pl.error : t ? `${t.artist} · ${t.album}` : "");
      const data = t ? coverBytes(t) : null;
      ui.setProp(n.coverNote, "visible", !data);
      CV.bind(n.coverImg, data ? t : null, 128);
      if (r.onTrack) r.onTrack(t, data);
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
      n.seek.set("value", pl.duration > 0 ? Math.min(1, pl.pos / pl.duration) : 0);
      lyric();
    },
    volume() {
      icon(n.mute, pl.muted || pl.volume === 0 ? "mute" : "volume");
      n.vol.set("value", pl.muted ? 0 : pl.volume / 100);
    },
    mode() {
      icon(n.mode, MODE_ICON[pl.mode]);
      tip(n.mode, P.MODE_NAME[pl.mode] + "（Ctrl+M 切换）");
      n.mode.set("class", pl.mode === "seq" ? "ghost" : "ghost on");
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
