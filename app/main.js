// mmplayer - desktop music player on drawgui + libmpv. Wiring only: views live in shell/songs/playerbar, look in style.js.
//   mmplayer [folder]   (a folder argument is added to the library)
// Env: MMPLAYER_VERIFY=1 scripted self-check (ctest); MMPLAYER_SHOT=<png> one screenshot then exit;
//      MMPLAYER_BENCH=<n> fake-library scroll bench; MMPLAYER_SYSTEM_FRAME=1 system title bar.
import * as ui from "drawgui";
import { dg } from "drawgui";
import * as sys from "sys";
import { norm, isAudio } from "./util.js";
import { cfg, saveConfig, saveConfigSoon } from "./config.js";
import { app, window, K, ICON, setVariant } from "./ctx.js";
import * as store from "./store.js";
import { state } from "./store.js";
import * as style from "./style.js";
import * as shell from "./shell.js";
import * as songs from "./songs.js";
import * as groups from "./groups.js";
import * as playlists from "./playlists.js";
import * as playerbar from "./playerbar.js";
import * as L from "./library.js";
import * as P from "./player.js";
import * as now from "./now.js";
import * as settings from "./settings.js";
import * as shortcuts from "./shortcuts.js";
import * as media from "./media.js";

style.load();
const n = shell.build();
const bar = playerbar.create(n);
const GROUPS = { artists: "歌手", albums: "专辑", folders: "文件夹" };
const TITLES = { all: "全部歌曲", queue: "播放队列", settings: "设置", now: "正在播放", ...GROUPS };
const curPlaylist = () => (state.view.kind === "playlist" ? L.playlists.find((p) => p.id === state.view.arg) : undefined);
const curGroup = () => (GROUPS[state.view.kind] ? grp.find(state.view.arg) : undefined);
const grp = groups.create(n.content, {
  onSelect: (g) => store.set({ view: { kind: state.view.kind, arg: g.key } }),
  onPlay: (g) => g.tracks.length && P.playList(g.tracks, 0),
});
const view = songs.create(app, n.content, {
  onInfo: () => updateSub(),
  addTo: (tracks, anchor) => pls.addMenu(tracks, anchor),
  source() {
    const k = state.view.kind;
    if (k === "queue") return { mode: "queue", tracks: P.pl.queue };
    if (k === "playlist") { const p = curPlaylist(); return { mode: "playlist", playlist: p, tracks: p ? L.playlistTracks(p) : [] }; }
    if (GROUPS[k]) return { mode: "group", tracks: curGroup()?.tracks ?? [] };
    return { mode: "lib", tracks: L.lib.tracks };
  },
});
const page = settings.create(n.page, { onAdd: () => addFolder(), onTheme: () => toggleTheme() });
const nowPage = now.create(n.page);
const pls = playlists.create(n, {
  onOpen: (p) => store.set({ view: { kind: "playlist", arg: p.id } }),
  onAdded: (p, count) => ui.setText(n.sub, `已添加 ${count} 首到「${p.name}」`),
});
function updateSub() {
  const k = state.view.kind;
  if (k === "settings") return ui.setText(n.sub, L.lib.scanning ? `扫描中 ${L.lib.done}/${L.lib.total}` : `${cfg.folders.length} 个文件夹`);
  const c = view.rows().length;
  if (GROUPS[k]) return ui.setText(n.sub, `${grp.groups().length} 个${GROUPS[k]} · ${c} 首`);
  if (k === "queue" || k === "playlist") return ui.setText(n.sub, `${c} 首`);
  ui.setText(n.sub, L.lib.scanning ? `${c} 首 · 扫描中 ${L.lib.done}/${L.lib.total}` : state.search ? `${c} 首匹配` : `${c} 首歌曲`);
}
// header buttons per view: [label, handler]
function headerActions() {
  const k = state.view.kind;
  if (GROUPS[k]) {
    const g = curGroup();
    return [["播放全部", () => g && g.tracks.length && P.playList(g.tracks, 0)], ["加入歌单", () => g && pls.addMenu(g.tracks, n.act[1])], ["随机播放", () => g && P.playShuffled(g.tracks)]];
  }
  if (k === "queue") {
    return [["清空队列", () => P.clearQueue()], ["存为歌单", () => P.pl.queue.length && pls.prompt("存为歌单", L.uniquePlaylistName("播放队列"), (name) => name && store.set({ view: { kind: "playlist", arg: L.createPlaylist(name, P.pl.queue.map((t) => t.path)).id } }))]];
  }
  if (k === "playlist") {
    const p = curPlaylist();
    return [["播放", () => p && p.tracks.length && P.playList(L.playlistTracks(p), 0)], ["重命名", () => p && pls.rename(p)], ["删除", () => p && pls.confirm("删除歌单", `确定删除歌单「${p.name}」吗？此操作不可撤销。`, "删除", () => (L.deletePlaylist(p), store.set({ view: { kind: "all", arg: null } })))]];
  }
  if (k === "all") return [["随机播放", () => P.playShuffled(view.rows())]];
  return [];
}
let actHandlers = [];
n.act.forEach((b, i) => ui.on(b, "click", () => actHandlers[i] && actHandlers[i]()));
ui.on(n.plAdd, "click", () => pls.create());

// reload every view piece from the store (cheap; lazy lists only touch visible rows)
function reload() {
  const k = state.view.kind;
  if (k === "settings") return;
  if (k === "now") return nowPage.refresh();
  if (GROUPS[k]) {
    grp.refresh(k, state.search, state.view.arg);
    if (!curGroup() && grp.groups().length) return store.set({ view: { kind: k, arg: grp.groups()[0].key } }); // reload follows
  }
  view.refresh();
  pls.refresh();
  const acts = headerActions();
  actHandlers = acts.map((a) => a[1]);
  n.act.forEach((b, i) => {
    ui.setProp(b, "visible", !!acts[i]);
    if (acts[i]) ui.setText(b, acts[i][0]);
  });
  const p = curPlaylist();
  ui.setText(n.title, k === "playlist" ? (p ? p.name : "歌单") : TITLES[k]);
  updateSub();
}

// --- theme: a variant switch; the stylesheet follows through tokens -----------------------------------------------------------
function applyTheme() {
  setVariant(state.dark);
  if (n.titlebar) dg.dg_titlebar_set_icon(n.titlebar, state.dark ? ICON.brandDark : ICON.brandLight);
  if (n.theme) {
    dg.dg_node_set_icon(n.theme, ICON[state.dark ? "light-theme" : "dark-theme"]);
    dg.dg_node_set_tooltip(n.theme, state.dark ? "浅色模式" : "深色模式");
  }
}
export function toggleTheme() {
  cfg.dark = !state.dark;
  store.set({ dark: cfg.dark });
  saveConfig();
}
if (n.theme) ui.on(n.theme, "click", toggleTheme);

// --- nav + search ---------------------------------------------------------------------------------------------------------------
function applyNav() {
  const k = state.view.kind;
  for (const [key, node] of Object.entries(n.nav)) dg.dg_node_set_class(node, "nav-item" + (k === key ? " active" : ""));
  const st = k === "settings", nw = k === "now";
  ui.setProp(n.content, "visible", !st && !nw);
  nowPage.show(nw);
  grp.show(!!GROUPS[k]);
  page.show(st);
  ui.setProp(n.search, "visible", !st && !nw);
  ui.setProp(n.addFolder, "visible", k === "all");
  ui.setProp(n.search, "placeholder", GROUPS[k] ? "搜索" + GROUPS[k] : "搜索歌曲、歌手、专辑");
  if (st || nw) {
    n.act.forEach((b) => ui.setProp(b, "visible", false));
    ui.setText(n.title, TITLES[k]);
    ui.setText(n.sub, "");
  }
  cfg.view = { kind: k, arg: state.view.arg ?? "" };
  saveConfigSoon();
  page.refresh();
  reload();
}
for (const k of Object.keys(n.nav)) ui.on(n.nav[k], "click", () => store.set({ view: { kind: k, arg: null } }));
let searchT = null;
const goAll = () => state.view.kind !== "all" && store.set({ view: { kind: "all", arg: null } });
function toggleLyrics() {
  if (state.view.kind !== "now") (nowPage.setLyrics(true), store.set({ view: { kind: "now", arg: null } }));
  else nowPage.setLyrics(!nowPage.isShown());
}
const run = shortcuts.init({ searchNode: n.search, goAll, toggleLyrics });
ui.on(n.search, "text_changed", () => {
  if (searchT !== null) clearTimeout(searchT);
  searchT = setTimeout(() => ((searchT = null), store.set({ search: ui.getText(n.search).trim() })), 150);
});

store.subscribe((keys) => {
  if (keys.has("dark")) (applyTheme(), page.setDark(state.dark));
  if (keys.has("view")) applyNav();
  else if (keys.has("search") || keys.has("lib") || keys.has("data")) (reload(), keys.has("lib") && page.refresh());
  else if (keys.has("rev")) view.rebind();
});

// --- adding folders: native dialog -------------------------------------------------------------------------------------------------
let pendingDialog = -1;
export function addFolder() {
  const start = cfg.folders.length ? cfg.folders[cfg.folders.length - 1] : "";
  const r = dg.dg_window_show_open_folder_dialog(window, 0, start && sys.isDir(start) ? start : "");
  if (r.status < 0) return console.log("native folder dialog unavailable: " + dg.dg_last_error());
  pendingDialog = r.out_request_id;
}
ui.on(n.addFolder, "click", addFolder);
ui.on(window, "file_dialog", (e) => {
  if (e.x !== pendingDialog && pendingDialog !== -1) return;
  pendingDialog = -1;
  if (e.y !== K.DG_FILE_DIALOG_OK || e.item < 0) return;
  const t = dg.dg_event_get_text(app, e.item_key, 0);
  if (t.status >= 0) addLibraryFolder(t.text);
});
export function addLibraryFolder(p) {
  p = norm(p);
  if (!cfg.folders.includes(p)) L.setFolders([...cfg.folders, p]);
  else L.scan();
}

// --- drag and drop: folders join the library, audio files play ---------------------------------------------------------------
let dropped = [];
ui.on(window, "drop_begin", () => (dropped = []));
ui.on(window, "drop_file", (e) => {
  const t = dg.dg_event_get_text(app, e.item_key, 0);
  if (t.status >= 0) dropped.push(t.text.replace(/^file:\/\//, ""));
});
export function handleDrop(paths) {
  const dirs = paths.filter((p) => sys.isDir(p));
  const files = paths.filter((p) => !sys.isDir(p) && isAudio(p));
  if (dirs.length) dirs.forEach(addLibraryFolder);
  else if (files.length) P.playList(files.map((f) => L.ensureTrack(norm(f))), 0);
}
ui.on(window, "drop_complete", () => handleDrop(dropped.splice(0)));

// --- logic -> store ----------------------------------------------------------------------------------------------------------------
L.onPlaylists(() => store.set({ data: state.data + 1 }));
L.onLibrary(() => store.set({ lib: L.lib.version }));
P.onPlayer((ev) => {
  media.onPlayer(ev);
  bar.on(ev);
  nowPage.on(ev);
  if (ev === "track") (store.set({ rev: state.rev + 1 }), state.view.kind === "now" && nowPage.refresh());
  if (ev === "queue") store.set({ data: state.data + 1 });
});
ui.on(window, "window_closed", () => {
  media.cleanup();
  P.flush();
  L.flushPlaylists();
  ui.quit(0);
});
const saveSize = (() => {
  let t = null;
  return () => {
    if (t !== null) clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      cfg.win.max = (dg.dg_window_get_state(window) & K.DG_WINDOW_STATE_MAXIMIZED) !== 0;
      if (!cfg.win.max) {
        const s = dg.dg_window_get_size(window);
        if (s.status >= 0 && s.width > 200) (cfg.win.w = s.width), (cfg.win.h = s.height);
        const q = dg.dg_window_get_position(window);
        if (q.status >= 0) (cfg.win.x = q.x), (cfg.win.y = q.y);
      }
      saveConfig();
    }, 600);
  };
})();
ui.on(window, "window_resized", saveSize);
ui.on(window, "window_moved", saveSize);
// scroll position of the songs table (restored once at startup)
ui.on(view.table.list, "scroll", () => {
  cfg.scroll = view.table.scrollOffset();
  saveConfigSoon();
});
// clean shutdown on SIGTERM/SIGINT (stray processes would keep the MPRIS bus name)
globalThis.__mmOnSignal = () => (media.cleanup(), P.flush(), L.flushPlaylists(), saveConfig(), ui.quit(0));

// --- startup -----------------------------------------------------------------------------------------------------------------------
P.init();
applyTheme();
page.setDark(state.dark);
applyNav();
{
  const arg = ui.argv[1];
  if (arg && sys.isDir(norm(arg)) && !cfg.folders.includes(norm(arg))) cfg.folders.push(norm(arg));
}
if (cfg.win.max) dg.dg_window_maximize(window);
else if (Number.isFinite(cfg.win.x) && Number.isFinite(cfg.win.y)) dg.dg_window_set_position(window, cfg.win.x, cfg.win.y);
L.loadCached();
P.restore();
if (state.view.kind === "playlist" && !curPlaylist()) store.set({ view: { kind: "all", arg: null } });
reload();
if (cfg.scroll > 0 && !["settings", "now"].includes(state.view.kind)) {
  let tries = 30;
  const t = setInterval(() => {
    if (--tries < 0 || dg.dg_node_get_rect(view.table.root).h > 0) {
      clearInterval(t);
      if (tries >= 0) view.table.setScrollOffset(cfg.scroll);
    }
  }, 50);
}
bar.all();
if (cfg.folders.length) L.scan();
media.init();

const A = { toggleLyrics, nowPage, page, grp, pls, curPlaylist, run, n, view, store, L, P, pl: P.pl, bar, handleDrop, toggleTheme, media };
if (ui.env("MMPLAYER_VERIFY") === "1") import("./selftest.js").then((m) => m.verify(A));
if (ui.env("MMPLAYER_SHOT")) import("./selftest.js").then((m) => m.shot(A, ui.env("MMPLAYER_SHOT")));
if (ui.env("MMPLAYER_BENCH")) import("./bench.js").then((m) => m.bench(A, Number(ui.env("MMPLAYER_BENCH"))));
