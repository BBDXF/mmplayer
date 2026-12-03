// mmplayer - desktop music player on drawgui + libmpv.
//   mmplayer [folder]   (a folder argument is added to the library)
// Env: MMPLAYER_VERIFY=1 scripted self-check (ctest); MMPLAYER_FORCE_FALLBACK=1 skip the native folder dialog;
//      MMPLAYER_SHOTS=<dir> write screenshots, then exit; MMPLAYER_SYSTEM_FRAME=1 use the system title bar / frame.
import * as ui from "drawgui";
import { dg } from "drawgui";
import * as sys from "sys";
import { DEBUG, dbg, norm, isAudio, base } from "./util.js";
import { cfg, saveConfig, configDir, cacheDir } from "./config.js";
import { app, window, N, K, SYSTEM_FRAME, ICON, theme_ } from "./ctx.js";
import { SUBTLE } from "./layout.js";
import * as L from "./library.js";
import { lib } from "./library.js";
import * as P from "./player.js";
import { pl } from "./player.js";
import * as V from "./views.js";
import * as LV from "./lyricview.js";
import * as SC from "./shortcuts.js";
import * as media from "./media.js";
import { run as selftest } from "./selftest.js";

const VERIFY = ui.env("MMPLAYER_VERIFY") === "1";
const SHOTS = ui.env("MMPLAYER_SHOTS");

// drawgui's own title bar (replaces the system one): app icon + title, the theme button in its slot, then min/max/close.
let titlebar = null;
if (!SYSTEM_FRAME) {
  titlebar = dg.dg_titlebar_create(window, N.root, "mmplayer", ICON.brandLight, 0);
  if (titlebar === null) console.log("warning: title bar failed: " + dg.dg_last_error());
  else dg.dg_node_insert_before(dg.dg_titlebar_slot(titlebar), N.theme, null);
}
if (titlebar !== null) ui.setProp(N.top, "visible", false);
else ui.setProp(N.top, "visible", true), ui.setProp(N.top, "height", 36), ui.setProp(N.top, "width", "100%");

// --- adding folders: native dialog first, built-in browser as the fallback -------------------------------------------
let pendingDialog = -1;
function addFolder() {
  if (V.isBrowserOpen()) return;
  if (V.FORCE_FALLBACK) return V.openBrowser();
  const start = cfg.folders.length ? cfg.folders[cfg.folders.length - 1] : "";
  const r = dg.dg_window_show_open_folder_dialog(window, 0, start && sys.isDir(start) ? start : "");
  if (r.status < 0) {
    console.log("native folder dialog unavailable: " + dg.dg_last_error());
    return V.openBrowser();
  }
  pendingDialog = r.out_request_id;
}
ui.on(window, "file_dialog", (e) => {
  if (e.x !== pendingDialog && pendingDialog !== -1) return;
  pendingDialog = -1;
  const t = e.item >= 0 ? dg.dg_event_get_text(app, e.item_key, 0) : { status: -1, text: "" };
  if (e.y === K.DG_FILE_DIALOG_OK) {
    if (t.status >= 0) V.addLibraryFolder(t.text);
  } else if (e.y === K.DG_FILE_DIALOG_ERROR) {
    console.log("native folder dialog failed: " + (t.status >= 0 ? t.text : "?"));
    V.openBrowser();
  }
});
ui.on(window, "menu_activate", V.onMenu);

// --- drag and drop: folders join the library, audio files play ---------------------------------------------------------
let dropped = [];
ui.on(window, "drop_begin", () => (dropped = []));
ui.on(window, "drop_file", (e) => {
  const t = dg.dg_event_get_text(app, e.item_key, 0);
  if (t.status >= 0) dropped.push(t.text.replace(/^file:\/\//, ""));
});
export function handleDrop(paths) {
  if (!paths.length) return;
  const dirs = paths.filter((p) => sys.isDir(p));
  const files = paths.filter((p) => !sys.isDir(p) && isAudio(p));
  if (V.isBrowserOpen()) V.closeBrowser();
  if (dirs.length) dirs.forEach((d) => V.addLibraryFolder(d));
  else if (files.length) P.playList(files.map((f) => L.ensureTrack(norm(f))), 0);
}
ui.on(window, "drop_complete", () => handleDrop(dropped.splice(0)));

// --- reactions to library / player / playlist changes -----------------------------------------------------------------------
LV.init();
LV.LY.onLine = () => V.renderBar("track");
V.initTables();
V.initNav();
V.setCfgDirText(() => configDir() + "   缓存：" + cacheDir());
V.wireViews({ addFolder, titlebar });

const refreshView = () => {
  const k = V.V.view.kind;
  if (k === "all" || k === "group" || k === "playlist") V.refreshTable();
  else if (k === "artists" || k === "albums" || k === "folders") V.refreshGroups();
  else if (k === "settings") V.refreshSettings();
};
L.onLibrary(() => (refreshView(), V.refreshPlaylists()));
L.onPlaylists(() => V.refreshPlaylists());
const refreshMarks = (() => {
  let t = null;
  return () => t === null && (t = setTimeout(() => ((t = null), (V.V.view.kind === "queue" ? V.refreshQueue() : refreshView())), 30));
})();
P.onPlayer((ev) => {
  media.onPlayer(ev);
  if (ev === "pos" || ev === "duration") return (V.renderBar(ev), ev === "pos" && LV.onPos());
  if (ev === "track") {
    LV.setTrack(P.current());
    V.renderBar("track");
    V.renderBar("pos");
    V.renderBar("state");
    V.updateCover();
    refreshMarks();
  } else if (ev === "state" || ev === "volume" || ev === "mode") (V.renderBar(ev), ev === "state" && LV.syncTimer());
  else if (ev === "error") V.renderBar("track");
  else if (ev === "queue") {
    if (V.V.view.kind === "queue") (V.refreshQueue());
  }
  if (ev === "mode") V.V.view.kind === "queue" && V.refreshQueue();
});
ui.on(window, "window_closed", () => {
  media.cleanup();
  P.flush();
  L.flushPlaylists();
  ui.quit(0);
});
// remember the window size (not while maximized)
const saveSize = (() => {
  let t = null;
  return () => {
    if (t !== null) clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      const st = dg.dg_window_get_state(window);
      cfg.win.max = (st & K.DG_WINDOW_STATE_MAXIMIZED) !== 0;
      if (!cfg.win.max) {
        const s = dg.dg_window_get_size(window);
        if (s.status >= 0 && s.width > 200) cfg.win.w = s.width, cfg.win.h = s.height;
      }
      saveConfig();
    }, 600);
  };
})();
ui.on(window, "window_resized", saveSize);

// --- startup ----------------------------------------------------------------------------------------------------------------------
P.init();
V.paint(titlebar);
{
  const arg = ui.argv[1];
  if (arg && sys.isDir(norm(arg)) && !cfg.folders.includes(norm(arg))) cfg.folders.push(norm(arg));
}
if (cfg.win.max) dg.dg_window_maximize(window);
L.loadCached();
V.refreshPlaylists();
P.restore();
{
  const v = cfg.view ?? { kind: "all", arg: null };
  const ok = ["all", "artists", "albums", "folders", "queue", "settings"].includes(v.kind) || (v.kind === "playlist" && L.playlists.some((p) => p.id === v.arg?.id)) || (v.kind === "group" && v.arg);
  V.go(ok ? v.kind : "all", ok ? v.arg : null, { noSave: true });
}
if (cfg.folders.length) L.scan();
else V.go("all", null, { noSave: true });
V.renderBar();
V.updateCover();
// `main` exposes a few things to the verify / screenshot helpers below
SC.init(V);
media.init(V);
const A = { V, L, P, lib, pl, N, handleDrop, addFolder, LV, media };

selftest(A, { VERIFY, SHOTS, titlebar });
if (ui.env("MMPLAYER_BENCH")) import("./bench.js").then((m) => m.bench(Number(ui.env("MMPLAYER_BENCH"))));
