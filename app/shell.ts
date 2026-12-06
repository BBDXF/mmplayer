// The window shell: titlebar + sidebar + main (header + page slot) + player bar. Structure only; look = style.js, behaviour = views.
// Built with the uniform component API (ui.<kind>(parent, props)); text auto-sizes and ellipsizes by default.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app, window, ICON, SYSTEM_FRAME } from "./ctx.js";

const { box, text, button } = ui;

/** Builds the tree under the window root; returns the named nodes. */
export function build() {
  const n: any = {};
  const rootHandle = dg.dg_node_create(app, dg.constants.DG_NODE_TYPE_BOX);
  ui.check(dg.dg_window_set_root(window, rootHandle), "window root");
  n.root = ui.wrap(rootHandle);
  n.root.set({ direction: "column", width: "100%", height: "100%", class: "app-root" });
  // drawgui's own titlebar (window border + min/max/close); the theme toggle sits in its slot
  n.titlebar = null;
  n.theme = null;
  if (!SYSTEM_FRAME) {
    n.titlebar = ui.titlebar(n.root, { title: "mmplayer" });
    dg.dg_titlebar_set_icon(n.titlebar.handle, ICON.brandLight);
    n.theme = button(n.titlebar.part("slot"), { class: "ghost", width: 36, height: 28 });
  }

  const body = box(n.root, { direction: "row", width: "100%", grow: 1, shrink: 1 });
  // sidebar
  n.side = box(body, { class: "sidebar", direction: "column", width: 208, height: "100%", shrink: 0, padding_l: 12, padding_r: 12, padding_t: 12, gap: 2 });
  text(n.side, { class: "nav-title", width: "100%", padding_l: 12, text: "音乐库" });
  n.nav = {};
  const navBtn = (key, label, icon) => {
    n.nav[key] = button(n.side, { class: "nav-item", width: "100%", height: 38, shrink: 0, text: label, icon: ICON[icon] || undefined });
  };
  navBtn("all", "全部歌曲", "music-note");
  navBtn("artists", "歌手", "person");
  navBtn("albums", "专辑", "album");
  navBtn("folders", "文件夹", "folder-open");
  navBtn("now", "正在播放", "play");
  navBtn("queue", "播放队列", "queue-next");
  const plHead = box(n.side, { direction: "row", align: "center", width: "100%", height: 36, shrink: 0, margin_t: 8 });
  text(plHead, { class: "nav-title", grow: 1, padding_l: 12, text: "歌单" });
  n.plAdd = button(plHead, { class: "ghost", width: 30, height: 28, icon: ICON.add || undefined, tooltip: "新建歌单" });
  n.plList = ui.list(n.side, { class: "pl-list", width: "100%", grow: 1, shrink: 1, min_height: 0 });
  navBtn("settings", "设置", "settings");
  // main
  n.main = box(body, { class: "main", direction: "column", grow: 1, shrink: 1, height: "100%", min_width: 0 });
  const head = box(n.main, { class: "page-head", direction: "row", align: "center", width: "100%", height: 72, padding_l: 24, padding_r: 24, gap: 12, shrink: 0 });
  const titles = box(head, { direction: "column", grow: 1, shrink: 1, min_width: 0, gap: 2 });
  n.title = text(titles, { class: "page-title", width: "100%", text: "全部歌曲" });
  n.sub = text(titles, { class: "page-sub", width: "100%" });
  n.search = ui.textField(head, { class: "search", width: 240, height: 34, placeholder: "搜索歌曲、歌手、专辑" });
  n.act = [0, 1, 2].map(() => button(head, { class: "btn", width: 96, height: 34, visible: false }));
  n.addFolder = button(head, { class: "btn", width: 120, height: 34, text: "添加文件夹" });
  n.page = box(n.main, { direction: "column", width: "100%", grow: 1, shrink: 1, padding_l: 24, padding_r: 24, min_height: 0 });
  n.content = box(n.page, { direction: "row", width: "100%", grow: 1, shrink: 1, min_height: 0, gap: 12 });

  // player bar
  n.bar = box(n.root, { class: "playerbar", direction: "row", align: "center", width: "100%", height: 84, shrink: 0, padding_l: 16, padding_r: 16, gap: 16 });
  const left = box(n.bar, { direction: "row", align: "center", width: 280, shrink: 0, gap: 12 });
  n.cover = box(left, { class: "cover", direction: "column", align: "center", justify: "center", width: 56, height: 56, shrink: 0, overflow: "clip" });
  n.coverImg = ui.image(n.cover, { width: 56, height: 56, image_fit: "cover", visible: false });
  n.coverNote = text(n.cover, { class: "cover-note", width: 56, text_align: "center", text: "♪" });
  const info = box(left, { direction: "column", grow: 1, shrink: 1, min_width: 0, gap: 2 });
  n.btitle = text(info, { class: "track-title", width: "100%" });
  n.bartist = text(info, { class: "track-sub", width: "100%" });
  n.blyric = text(info, { class: "bar-lyric", width: "100%" });
  const mid = box(n.bar, { direction: "column", align: "center", grow: 1, shrink: 1, min_width: 0, gap: 6 });
  const tr = box(mid, { direction: "row", align: "center", justify: "center", gap: 10, height: 40 });
  n.mode = button(tr, { class: "ghost", width: 36, height: 36, icon: ICON.repeat || undefined });
  n.prev = button(tr, { class: "ghost", width: 36, height: 36, icon: ICON.previous || undefined });
  n.play = button(tr, { class: "accent", width: 40, height: 40, icon: ICON.play || undefined });
  n.next = button(tr, { class: "ghost", width: 36, height: 36, icon: ICON.next || undefined });
  const sk = box(mid, { direction: "row", align: "center", width: "100%", max_width: 640, gap: 10, height: 22 });
  n.tcur = text(sk, { class: "time", width: 44, text_align: "right", text: "0:00" });
  n.seek = ui.slider(sk, { grow: 1, height: 22, min: 0, max: 1, step: 0.001, value: 0 });
  n.ttot = text(sk, { class: "time", width: 44, text: "0:00" });
  const right = box(n.bar, { direction: "row", align: "center", justify: "end", width: 200, shrink: 0, gap: 8 });
  n.mute = button(right, { class: "ghost", width: 36, height: 36, icon: ICON.volume || undefined });
  n.vol = ui.slider(right, { width: 120, height: 22, min: 0, max: 1, step: 0.01, value: 1 });
  ui.run(app);
  return n;
}
