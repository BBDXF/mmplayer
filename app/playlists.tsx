// Playlists: sidebar list, name prompt (create/rename) and the "add to playlist" menu. Data lives in library.js.
import * as ui from "drawgui";
import { render } from "drawgui/jsx";
import { effect, signal, untrack } from "drawgui/reactive";
import * as L from "./library.js";
import * as PD from "./playlistdata.js";
import { ICON } from "./ctx.js";
import * as S from "./store.js";
import type { Playlist, Track } from "./model.js";

const log = (...a: unknown[]) => ui.env("MMPLAYER_DBG") && console.log(...a);

export function create(n: any, { onOpen, onAdded }: { onOpen: (p: Playlist) => void; onAdded: (p: Playlist, count: number) => void }) {
  const rowsState = new Map<number, ui.Text>(); // row root handle -> label node
  const list: ui.List = n.plList;
  list.set({
    rowHeight: 36,
    provider: {
      count: () => PD.playlists().length,
      key: (i: number) => i + 1,
      bind(i: number, r: ui.Node) {
        let lab = rowsState.get(r.handle);
        if (!lab) rowsState.set(r.handle, (lab = ui.text(r, { width: "100%", height: 36, padding_l: 12, padding_r: 8 })));
        const p = PD.playlists()[i];
        r.set("class", "nav-item" + (p && S.view.peek().kind === "playlist" && p.id === S.view.peek().arg ? " active" : ""));
        lab.set("text", p ? `${p.name}  ·  ${p.tracks.length}` : "");
      },
    },
    onSelect: (e: ui.SelectPayload) => PD.playlists()[e.index] && onOpen(PD.playlists()[e.index]),
  });
  // list content / highlighted playlist follow the data and the view
  effect(() => { PD.playlists(); S.view(); untrack(() => list.call("refresh")); });

  // --- name prompt: a modal popup with a text field (create / rename) ---
  let promptCb: ((name: string) => void) | null = null;
  let dlg!: ui.Popup, dlgTitle!: ui.Text, field!: ui.TextField;
  const answer = (ok: boolean) => {
    const cb = promptCb;
    promptCb = null;
    dlg.call("close");
    if (ok && cb) cb(ui.getText(field).trim());
  };
  render(() => (
    <popup class="dialog name-dialog" modal ref={(p) => { dlg = p; }} direction="column" width={340} padding_l={20} padding_r={20} padding_t={16} padding_b={16} gap={12}
      onClose={() => { promptCb = null; }}>
      <text class="dlg-title" width="100%" ref={(t) => { dlgTitle = t; }} />
      <text_field class="search" width="100%" height={34} placeholder="歌单名称" ref={(f) => { field = f; }} onSubmit={() => answer(true)} />
      <box direction="row" justify="end" width="100%" height={36} gap={8}>
        <button class="accent-btn" width={88} height={32} icon={ICON.checkmark || undefined} onActivate={() => answer(true)}>确定</button>
        <button class="btn" width={88} height={32} icon={ICON.close || undefined} onActivate={() => answer(false)}>取消</button>
      </box>
    </popup>
  ), n.root);
  function prompt(title: string, initial: string, cb: (name: string) => void) {
    dlgTitle.set("text", title);
    field.set("text", initial);
    promptCb = cb;
    dlg.call("open");
    field.call("focus");
  }
  /** yes/no dialog; `cb` runs on the first button */
  const cfm = signal({ title: "", body: "", okLabel: "确定" });
  let cfmCb: (() => void) | null = null, cfmDlg!: ui.Dialog;
  function confirm(title: string, message: string, okLabel: string, cb: () => void) {
    cfm.set({ title, body: message, okLabel });
    cfmCb = cb;
    cfmDlg.call("open");
  }

  // --- "add to playlist" menu (items rebuilt on every open) ---
  let menuCtx: { tracks: Track[] } | null = null;
  const menuItems = signal<[number, string][]>([]);
  const menuAnchor = signal<ui.Node | undefined>(undefined);
  let menu!: ui.Menu;
  const onMenuActivate = (e: { key: number }) => {
    log("menu activate " + JSON.stringify(e));
    const c = menuCtx;
    menuCtx = null;
    if (!c) return;
    const i = e.key - 1;
    if (i === PD.playlists().length) return prompt("新建歌单", PD.uniquePlaylistName("新建歌单"), (name) => name && onAdded(PD.createPlaylist(name, c.tracks.map((t) => t.path)), c.tracks.length));
    const p = PD.playlists()[i];
    if (p) onAdded(p, PD.addToPlaylist(p, c.tracks));
  };
  render(() => (
    <>
      <dialog class="dialog confirm-dialog" ref={(d) => { cfmDlg = d; }} title={() => cfm().title} body={() => cfm().body} buttons={() => [[1, cfm().okLabel], [2, "取消"]]}
        onActivate={(e) => { log("dialog activate " + JSON.stringify(e)); const cb = cfmCb; cfmCb = null; if (e.key === 1 && cb) cb(); }} />
      <menu class="menu" ref={(m) => { menu = m; }} items={menuItems} anchor={menuAnchor} onActivate={onMenuActivate}
        onClose={() => setTimeout(() => (menuCtx = null), 0)} /> {/* after the activate event of the same turn */}
    </>
  ), n.root);
  return {
    list,
    prompt,
    confirm,
    field,
    dialog: dlg,
    create: () => prompt("新建歌单", PD.uniquePlaylistName("新建歌单"), (name) => name && onOpen(PD.createPlaylist(name))),
    rename: (p: Playlist) => prompt("重命名歌单", p.name, (name) => name && PD.renamePlaylist(p, name)),
    /** popup of playlists (+ "new playlist") for adding `tracks`; anchored below `anchor` */
    addMenu(tracks: Track[], anchor: ui.Node) {
      if (!tracks.length) return;
      menuCtx = { tracks };
      menuItems.set([...PD.playlists().map((p, i): [number, string] => [i + 1, p.name]), [PD.playlists().length + 1, "新建歌单…"]]);
      menuAnchor.set(anchor);
      menu.call("open");
    },
  };
}
