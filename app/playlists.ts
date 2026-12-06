// Playlists: sidebar list, name prompt (create/rename) and the "add to playlist" menu. Data lives in library.js.
import * as ui from "drawgui";
import * as L from "./library.js";
import { state } from "./store.js";

const log = (...a) => ui.env("MMPLAYER_DBG") && console.log(...a);

export function create(n, { onOpen, onAdded }) {
  let activeId = -1;
  const rowsState = new Map(); // row root handle -> label node
  const list = n.plList;
  list.set({
    rowHeight: 36,
    provider: {
      count: () => L.playlists.length,
      key: (i) => i + 1,
      bind(i, r) {
        let lab = rowsState.get(r.handle);
        if (!lab) rowsState.set(r.handle, (lab = ui.text(r, { width: "100%", height: 36, padding_l: 12, padding_r: 8 })));
        const p = L.playlists[i];
        r.set("class", "nav-item" + (p && p.id === activeId ? " active" : ""));
        lab.set("text", p ? `${p.name}  ·  ${p.tracks.length}` : "");
      },
    },
    onSelect: (e) => L.playlists[e.index] && onOpen(L.playlists[e.index]),
  });

  // --- name prompt: a modal popup with a text field (create / rename) ---
  const dlg = ui.popup(n.root, { modal: true });
  dlg.set({ direction: "column", width: 340, padding_l: 20, padding_r: 20, padding_t: 16, padding_b: 16, gap: 12 });
  const dlgTitle = ui.text(dlg, { class: "dlg-title", width: "100%" });
  const field = ui.textField(dlg, { class: "search", width: "100%", height: 34, placeholder: "歌单名称" });
  const btns = ui.box(dlg, { direction: "row", justify: "end", width: "100%", height: 36, gap: 8 });
  const okBtn = ui.button(btns, { class: "accent-btn", width: 80, height: 32, text: "确定" });
  const noBtn = ui.button(btns, { class: "btn", width: 80, height: 32, text: "取消" });
  let promptCb = null;
  const answer = (ok) => {
    const cb = promptCb;
    promptCb = null;
    dlg.call("close");
    if (ok && cb) cb(ui.getText(field).trim());
  };
  okBtn.on("activate", () => answer(true));
  noBtn.on("activate", () => answer(false));
  field.on("submit", () => answer(true));
  dlg.on("close", () => (promptCb = null));
  function prompt(title, initial, cb) {
    dlgTitle.set("text", title);
    field.set("text", initial);
    promptCb = cb;
    dlg.call("open");
    field.call("focus");
  }
  /** yes/no dialog; `cb` runs on the first button */
  function confirm(title, message, okLabel, cb) {
    const d = ui.dialog(n.root, { title, body: message, buttons: [[1, okLabel], [2, "取消"]] });
    d.on("activate", (e) => {
      log("dialog activate " + JSON.stringify(e));
      if (e.key === 1) cb();
    });
    d.on("close", () => setTimeout(() => d.remove(), 0));
    d.call("open");
  }

  // --- "add to playlist" menu (items rebuilt on every open) ---
  let menuCtx = null;
  const menu = ui.menu(n.root, {});
  menu.on("activate", (e) => {
    log("menu activate " + JSON.stringify(e));
    const c = menuCtx;
    menuCtx = null;
    if (!c) return;
    const i = e.key - 1;
    if (i === L.playlists.length) return prompt("新建歌单", L.uniquePlaylistName("新建歌单"), (name) => name && onAdded(L.createPlaylist(name, c.tracks.map((t) => t.path)), c.tracks.length));
    const p = L.playlists[i];
    if (p) onAdded(p, L.addToPlaylist(p, c.tracks));
  });
  menu.on("close", () => setTimeout(() => (menuCtx = null), 0)); // after the activate event of the same turn
  return {
    list,
    prompt,
    confirm,
    field,
    dialog: dlg,
    refresh() {
      activeId = state.view.kind === "playlist" ? state.view.arg : -1;
      list.call("refresh");
    },
    create: () => prompt("新建歌单", L.uniquePlaylistName("新建歌单"), (name) => name && onOpen(L.createPlaylist(name))),
    rename: (p) => prompt("重命名歌单", p.name, (name) => name && L.renamePlaylist(p, name)),
    /** popup of playlists (+ "new playlist") for adding `tracks`; anchored below `anchor` */
    addMenu(tracks, anchor) {
      if (!tracks.length) return;
      menuCtx = { tracks };
      menu.set({ items: [...L.playlists.map((p, i) => [i + 1, p.name]), [L.playlists.length + 1, "新建歌单…"]], anchor });
      menu.call("open");
    },
  };
}
