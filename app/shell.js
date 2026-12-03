// The window shell: titlebar + sidebar + main (header + page slot) + player bar. Structure only; look = style.js, behaviour = views.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app, window, ICON, SYSTEM_FRAME } from "./ctx.js";
import { state } from "./store.js";

const label = (props, text = "") => ({ type: "label", props: { text_align: "left", ...props }, text });

/** Builds the tree under the window root; returns the named nodes. */
export function build() {
  const n = {};
  const root = ui.mount(app, window, { type: "box", props: { direction: "column", width: "100%", height: "100%" } });
  n.root = root.node;
  dg.dg_node_set_class(n.root, "app-root");
  // drawgui's own titlebar (window border + min/max/close); the theme toggle sits in its slot
  n.titlebar = null;
  if (!SYSTEM_FRAME) {
    n.titlebar = dg.dg_titlebar_create(window, n.root, "mmplayer", ICON.brandLight, 0);
    if (n.titlebar === null) console.log("warning: title bar failed: " + dg.dg_last_error());
  }
  const mk = (parent, cls, spec) => {
    const node = ui.append(app, parent, spec);
    if (cls) dg.dg_node_set_class(node, cls);
    return node;
  };
  if (n.titlebar) {
    n.theme = mk(dg.dg_titlebar_slot(n.titlebar), "ghost", { type: "button", props: { width: 36, height: 28 } });
  } else {
    n.theme = null;
  }

  const body = mk(n.root, "", { type: "box", props: { direction: "row", width: "100%", grow: 1, shrink: 1 } });
  // sidebar
  n.side = mk(body, "sidebar", { type: "box", props: { direction: "column", width: 208, height: "100%", shrink: 0, padding_l: 12, padding_r: 12, padding_t: 12, gap: 2 } });
  mk(n.side, "nav-title", label({ width: "100%", height: 28, padding_l: 12 }, "音乐库"));
  n.nav = {};
  const navBtn = (key, text, icon) => {
    n.nav[key] = mk(n.side, "nav-item", { type: "button", props: { width: "100%", height: 38, shrink: 0, text_align: "left" }, text });
    dg.dg_node_set_icon(n.nav[key], ICON[icon]);
  };
  navBtn("all", "全部歌曲", "music-note");
  navBtn("artists", "歌手", "person");
  navBtn("albums", "专辑", "album");
  navBtn("folders", "文件夹", "folder-open");
  navBtn("now", "正在播放", "play");
  navBtn("queue", "播放队列", "queue-next");
  const plHead = mk(n.side, "", { type: "box", props: { direction: "row", align: "center", width: "100%", height: 36, shrink: 0, margin_t: 8 } });
  mk(plHead, "nav-title", label({ grow: 1, height: 28, padding_l: 12 }, "歌单"));
  n.plAdd = mk(plHead, "ghost", { type: "button", props: { width: 30, height: 28 } });
  dg.dg_node_set_icon(n.plAdd, ICON.add);
  dg.dg_node_set_tooltip(n.plAdd, "新建歌单");
  n.plList = mk(n.side, "pl-list", { type: "list", props: { width: "100%", grow: 1, shrink: 1, min_height: 0 } });
  navBtn("settings", "设置", "settings");
  // main
  n.main = mk(body, "main", { type: "box", props: { direction: "column", grow: 1, shrink: 1, height: "100%", min_width: 0 } });
  const head = mk(n.main, "page-head", { type: "box", props: { direction: "row", align: "center", width: "100%", height: 72, padding_l: 24, padding_r: 24, gap: 12, shrink: 0 } });
  const titles = mk(head, "", { type: "box", props: { direction: "column", grow: 1, shrink: 1, gap: 2 } });
  n.title = mk(titles, "page-title", label({ width: "100%", height: 30 }, "全部歌曲"));
  n.sub = mk(titles, "page-sub", label({ width: "100%", height: 18 }, ""));
  n.search = mk(head, "search", { type: "text_field", props: { width: 240, height: 34, placeholder: "搜索歌曲、歌手、专辑", padding_l: 10, padding_r: 10 } });
  n.act = [0, 1, 2].map(() => mk(head, "btn", { type: "button", props: { width: 96, height: 34, visible: false }, text: "" }));
  n.addFolder = mk(head, "btn", { type: "button", props: { width: 120, height: 34 }, text: "添加文件夹" });
  n.page = mk(n.main, "", { type: "box", props: { direction: "column", width: "100%", grow: 1, shrink: 1, padding_l: 24, padding_r: 24, min_height: 0 } });
  n.content = mk(n.page, "", { type: "box", props: { direction: "row", width: "100%", grow: 1, shrink: 1, min_height: 0, gap: 12 } });

  // player bar
  n.bar = mk(n.root, "playerbar", { type: "box", props: { direction: "row", align: "center", width: "100%", height: 84, shrink: 0, padding_l: 16, padding_r: 16, gap: 16 } });
  const left = mk(n.bar, "", { type: "box", props: { direction: "row", align: "center", width: 280, shrink: 0, gap: 12 } });
  n.cover = mk(left, "cover", { type: "box", props: { direction: "column", align: "center", justify: "center", width: 56, height: 56, shrink: 0, overflow: "clip" } });
  n.coverImg = mk(n.cover, "", { type: "image", props: { width: 56, height: 56, image_fit: "cover", visible: false } });
  n.coverNote = mk(n.cover, "cover-note", label({ width: 56, height: 56, text_align: "center" }, "♪"));
  const info = mk(left, "", { type: "box", props: { direction: "column", grow: 1, shrink: 1, min_width: 0, gap: 2 } });
  n.btitle = mk(info, "track-title", label({ width: "100%", height: 20 }, ""));
  n.bartist = mk(info, "track-sub", label({ width: "100%", height: 16 }, ""));
  n.blyric = mk(info, "bar-lyric", label({ width: "100%", height: 16 }, ""));
  const mid = mk(n.bar, "", { type: "box", props: { direction: "column", align: "center", grow: 1, shrink: 1, min_width: 0, gap: 6 } });
  const tr = mk(mid, "", { type: "box", props: { direction: "row", align: "center", justify: "center", gap: 10, height: 40 } });
  n.mode = mk(tr, "ghost", { type: "button", props: { width: 36, height: 36 } });
  n.prev = mk(tr, "ghost", { type: "button", props: { width: 36, height: 36 } });
  n.play = mk(tr, "accent", { type: "button", props: { width: 40, height: 40 } });
  n.next = mk(tr, "ghost", { type: "button", props: { width: 36, height: 36 } });
  const sk = mk(mid, "", { type: "box", props: { direction: "row", align: "center", width: "100%", max_width: 640, gap: 10, height: 22 } });
  n.tcur = mk(sk, "time", label({ width: 44, height: 18, text_align: "right" }, "0:00"));
  n.seek = mk(sk, "", { type: "slider", props: { grow: 1, height: 22, min_value: 0, max_value: 1, step: 0.001, value: 0 } });
  n.ttot = mk(sk, "time", label({ width: 44, height: 18 }, "0:00"));
  const right = mk(n.bar, "", { type: "box", props: { direction: "row", align: "center", justify: "end", width: 200, shrink: 0, gap: 8 } });
  n.mute = mk(right, "ghost", { type: "button", props: { width: 36, height: 36 } });
  n.vol = mk(right, "", { type: "slider", props: { width: 120, height: 22, min_value: 0, max_value: 1, step: 0.01, value: 1 } });
  for (const [k, ic] of [["prev", "previous"], ["next", "next"], ["play", "play"], ["mode", "repeat"], ["mute", "volume"]]) dg.dg_node_set_icon(n[k], ICON[ic]);
  ui.run(app);
  return n;
}
