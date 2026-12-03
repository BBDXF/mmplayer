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
import * as playerbar from "./playerbar.js";
import * as L from "./library.js";
import * as P from "./player.js";
import * as settings from "./settings.js";
import * as shortcuts from "./shortcuts.js";
import * as media from "./media.js";

style.load();
const n = shell.build();
const bar = playerbar.create(n);
const view = songs.create(app, n.page, () => updateSub());
const page = settings.create(n.page, { onAdd: () => addFolder(), onTheme: () => toggleTheme() });
function updateSub() {
  if (state.view.kind === "settings") return ui.setText(n.sub, L.lib.scanning ? `扫描中 ${L.lib.done}/${L.lib.total}` : `${cfg.folders.length} 个文件夹`);
  const c = view.rows().length;
  ui.setText(n.sub, L.lib.scanning ? `${c} 首 · 扫描中 ${L.lib.done}/${L.lib.total}` : state.search ? `${c} 首匹配` : `${c} 首歌曲`);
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
  const st = k === "settings";
  ui.setProp(view.table.root, "visible", !st);
  page.show(st);
  ui.setProp(n.search, "visible", !st);
  ui.setProp(n.addFolder, "visible", !st);
  ui.setText(n.title, st ? "设置" : "全部歌曲");
  cfg.view = { kind: k, arg: "" };
  saveConfigSoon();
  page.refresh();
  updateSub();
}
ui.on(n.nav.all, "click", () => store.set({ view: { kind: "all", arg: null } }));
ui.on(n.nav.settings, "click", () => store.set({ view: { kind: "settings", arg: null } }));
let searchT = null;
const goAll = () => state.view.kind !== "all" && store.set({ view: { kind: "all", arg: null } });
const run = shortcuts.init({ searchNode: n.search, goAll });
ui.on(n.search, "text_changed", () => {
  if (searchT !== null) clearTimeout(searchT);
  searchT = setTimeout(() => ((searchT = null), store.set({ search: ui.getText(n.search).trim() })), 150);
});

store.subscribe((keys) => {
  if (keys.has("dark")) (applyTheme(), page.setDark(state.dark));
  if (keys.has("view")) applyNav();
  if (keys.has("search") || keys.has("lib")) view.refresh();
  else if (keys.has("rev")) view.rebind();
  if (keys.has("lib")) (page.refresh(), updateSub());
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
L.onLibrary(() => store.set({ lib: L.lib.version }));
P.onPlayer((ev) => {
  media.onPlayer(ev);
  bar.on(ev);
  if (ev === "track") store.set({ rev: state.rev + 1 });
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
      }
      saveConfig();
    }, 600);
  };
})();
ui.on(window, "window_resized", saveSize);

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
L.loadCached();
P.restore();
view.refresh();
bar.all();
if (cfg.folders.length) L.scan();
media.init();

const A = { page, run, n, view, store, L, P, pl: P.pl, bar, handleDrop, toggleTheme, media };
if (ui.env("MMPLAYER_VERIFY") === "1") import("./selftest.js").then((m) => m.verify(A));
if (ui.env("MMPLAYER_SHOT")) import("./selftest.js").then((m) => m.shot(A, ui.env("MMPLAYER_SHOT")));
if (ui.env("MMPLAYER_BENCH")) import("./bench.js").then((m) => m.bench(A, Number(ui.env("MMPLAYER_BENCH"))));
