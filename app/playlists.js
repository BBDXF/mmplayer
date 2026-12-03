// Playlists: sidebar list, name prompt (create/rename) and the "add to playlist" menu. Data lives in library.js.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app, window, K } from "./ctx.js";
import * as L from "./library.js";
import { state } from "./store.js";

const log = (...a) => ui.env("MMPLAYER_DBG") && console.log(...a);

export function create(n, { onOpen, onAdded }) {
  let activeId = -1;
  const list = ui.lazyList(app, n.plList, {
    rowHeight: 36, count: 0,
    types: {
      row: {
        build(r) {
          const lab = ui.append(app, r, { type: "label", props: { text_align: "left", width: "100%", height: 36, padding_l: 12, padding_r: 8 } });
          return { lab };
        },
        bind(st, row, r) {
          const p = L.playlists[row];
          dg.dg_node_set_class(r, "nav-item" + (p && p.id === activeId ? " active" : ""));
          ui.setText(st.lab, p ? `${p.name}  ·  ${p.tracks.length}` : "");
        },
      },
    },
  });
  ui.on(n.plList, "list_select", (e) => L.playlists[e.x] && onOpen(L.playlists[e.x]));

  // --- name prompt: a dialog whose content is a text field ---
  const field = ui.append(app, n.root, { type: "text_field", props: { width: 280, height: 34, padding_l: 10, padding_r: 10, placeholder: "歌单名称", visible: false } });
  dg.dg_node_set_class(field, "search");
  let promptCb = null;
  let menuCtx = null;
  function prompt(title, initial, cb) {
    ui.setText(field, initial);
    promptCb = () => cb(ui.getText(field).trim());
    const id = dg.dg_dialog_open_ex(window, title, "", ["确定", "取消"], 0, -1, field);
    if (id < 0) return console.log("dialog failed: " + dg.dg_last_error());
    ui.setProp(field, "visible", true);
    dg.dg_node_focus(field);
  }
  /** yes/no dialog (no content field); `cb` runs on the first button */
  function confirm(title, message, okLabel, cb) {
    promptCb = cb;
    const id = dg.dg_dialog_open_ex(window, title, message, [okLabel, "取消"], 0, -1, null);
    if (id < 0) (promptCb = null, console.log("dialog failed: " + dg.dg_last_error()));
  }
  ui.on(window, "dialog_result", (e) => {
    log("dialog_result " + JSON.stringify(e));
    const cb = promptCb;
    promptCb = null;
    if (cb && e.x === 0) cb();
    ui.setProp(field, "visible", false);
  });
  ui.on(window, "menu_activate", (e) => {
    log("menu_activate " + JSON.stringify(e));
    const c = menuCtx;
    menuCtx = null;
    if (!c) return;
    const i = e.item;
    if (i === L.playlists.length) return prompt("新建歌单", L.uniquePlaylistName("新建歌单"), (name) => name && onAdded(L.createPlaylist(name, c.tracks.map((t) => t.path)), c.tracks.length));
    const p = L.playlists[i];
    if (p) onAdded(p, L.addToPlaylist(p, c.tracks));
  });
  ui.on(window, "menu_dismiss", () => (menuCtx = null));
  return {
    list,
    prompt,
    confirm,
    field,
    refresh() {
      activeId = state.view.kind === "playlist" ? state.view.arg : -1;
      list.setCount(L.playlists.length);
      list.rebind();
    },
    create: () => prompt("新建歌单", L.uniquePlaylistName("新建歌单"), (name) => name && onOpen(L.createPlaylist(name))),
    rename: (p) => prompt("重命名歌单", p.name, (name) => name && L.renamePlaylist(p, name)),
    /** popup of playlists (+ "new playlist") for adding `tracks`; anchored below `anchor` */
    addMenu(tracks, anchor) {
      if (!tracks.length) return;
      menuCtx = { tracks };
      const labels = [...L.playlists.map((p) => p.name), "新建歌单…"];
      const r = dg.dg_menu_open(window, anchor, 0, 0, labels, null);
      if (r < 0) (menuCtx = null), console.log("menu failed: " + dg.dg_last_error());
    },
  };
}
