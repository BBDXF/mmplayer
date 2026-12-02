// mmplayer - desktop music player on drawgui + libmpv.
//   mmplayer [folder]   (no folder: reopen the last one, or use "Open folder" / drop a folder on the window)
// Env: MMPLAYER_VERIFY=1 scripted self-check (ctest); MMPLAYER_FORCE_FALLBACK=1 skip the native folder dialog;
//      MMPLAYER_SHOTS=<dir> write screenshots of the main view and the folder browser, then exit;
//      MMPLAYER_SYSTEM_FRAME=1 use the system title bar / frame (default: drawgui's own borderless frame + title bar).
import * as ui from "drawgui";
import { dg } from "drawgui";
import * as mpv from "mpv";
import * as sys from "sys";

const DEBUG = !!ui.env("MMPLAYER_DEBUG") && ui.env("MMPLAYER_DEBUG") !== "0";
const dbg = (m) => DEBUG && console.log("[dbg] " + m);
const VERIFY = ui.env("MMPLAYER_VERIFY") === "1";
const SHOTS = ui.env("MMPLAYER_SHOTS");
const FORCE_FALLBACK = ui.env("MMPLAYER_FORCE_FALLBACK") === "1";
const SYSTEM_FRAME = ui.env("MMPLAYER_SYSTEM_FRAME") === "1";
const K = dg.constants;
const IS_WIN = ui.env("OS") === "Windows_NT";
const AUDIO = new Set(["mp3", "flac", "ogg", "opus", "m4a", "aac", "wav", "ape", "wv", "mka", "wma", "aiff"]);
const MAX_TRACKS = 5000, MAX_DEPTH = 8;
const W = 960, H = 640;
let SC = 1;

const st = { muted: false, tracks: [], current: -1, paused: true, duration: 0, pos: 0, volume: 100, folder: "", dark: false };

// --- paths, config ------------------------------------------------------------------
const norm = (p) => {
  p = p.replace(/\\/g, "/").replace(/\/+/g, "/");
  return p.length > 1 && !/^[A-Za-z]:\/$/.test(p) ? p.replace(/\/$/, "") : p;
};
const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const ext = (n) => (n.includes(".") ? n.split(".").pop().toLowerCase() : "");
const isAudio = (n) => AUDIO.has(ext(n));
const home = () => norm(sys.getenv("HOME") ?? sys.getenv("USERPROFILE") ?? "/");
function parentOf(p) {
  p = norm(p);
  if (p === "/" || /^[A-Za-z]:\/?$/.test(p)) return p;
  const i = p.lastIndexOf("/");
  if (i <= 0) return p.startsWith("/") ? "/" : p;
  const up = p.slice(0, i);
  return /^[A-Za-z]:$/.test(up) ? up + "/" : up;
}
const join = (d, n) => (d.endsWith("/") ? d + n : d + "/" + n);
function configDir() {
  const x = sys.getenv("XDG_CONFIG_HOME") ?? sys.getenv("APPDATA");
  return norm(x ?? home() + "/.config") + "/mmplayer";
}
function loadConfig() {
  try {
    return JSON.parse(sys.readFile(configDir() + "/config.json") ?? "{}") ?? {};
  } catch (e) {
    return {};
  }
}
function saveConfig() {
  const dir = configDir();
  sys.mkdir(dir);
  return sys.writeFile(dir + "/config.json", JSON.stringify({ lastFolder: st.folder, dark: st.dark }, null, 2));
}
const cfg = loadConfig();
st.dark = cfg.dark === true; // light unless the user chose dark before

// --- theme: drawgui's Fluent 2 theme (light default, dark optional); only custom nodes get explicit colors ---
const PAL = {
  light: { bg: "#F3F3F3", surface: "#FFFFFF", line: "#E0E0E0", text: "#242424", muted: "#616161", accent: "#0F6CBD", err: "#B10E1C", sel: "#E5F0FA" },
  dark: { bg: "#1F1F1F", surface: "#292929", line: "#3D3D3D", text: "#FFFFFF", muted: "#ADADAD", accent: "#479EF5", err: "#FF99A4", sel: "#0C3B5E" },
};

// --- app + window -------------------------------------------------------------------------
const app = ui.createApp();
{
  const dir = ui.env("DG_FONT_DIR") ?? (IS_WIN ? "C:\\Windows\\Fonts" : "/usr/share/fonts");
  const families = ["Noto Sans CJK SC", "Noto Sans", "DejaVu Sans", "Segoe UI", "Microsoft YaHei", "Arial"];
  if (!families.some((f) => dg.dg_app_add_font(app, dir, f) === 0)) console.log("warning: no font family found; text will not render");
}
// share/drawgui (themes + icons) sits next to app/ : <root>/app/main.js, <root>/share/drawgui
const RES = (() => {
  const script = norm(ui.argv[0] ?? "");
  return parentOf(parentOf(script)) + "/share/drawgui";
})();
const theme = dg.dg_theme_load_dir(app, RES + "/themes/fluent2");
if (theme.value === null) console.log("warning: fluent2 theme failed: " + theme.err.status + " (" + RES + ")");
else dg.dg_app_set_theme(app, theme.value);
const ICON = {};
for (const n of ["previous", "next", "play", "pause", "volume", "mute", "folder-open", "dark-theme", "light-theme", "music-note", "arrow-up", "home"]) {
  const id = dg.dg_app_load_image_file(app, `${RES}/icons/fluent/${n}.svg`, 0);
  ICON[n] = id > 0 ? id : 0;
  if (id <= 0) console.log("warning: icon " + n + " not loaded");
}
// row icons (list/tree/table) are drawn by drawgui in the current theme's muted colour, button icons in the button text colour
ICON.folderRow = ICON["folder-open"];
// the title bar's app icon keeps its own colour (not tinted by drawgui), so one copy per theme variant
for (const [k, argb] of [["brandLight", 0xff0f6cbd], ["brandDark", 0xff479ef5]]) {
  const id = dg.dg_app_load_image_file(app, `${RES}/icons/fluent/music-note.svg`, argb);
  ICON[k] = id > 0 ? id : 0;
}
const setIcon = (node, name) => dg.dg_node_set_icon(node, ICON[name] ?? 0);
const window = ui.createWindow(app, { title: "mmplayer", width: W, height: H, minWidth: 720, minHeight: 480, background: 0xfff3f3f3, borderless: !SYSTEM_FRAME });
SC = dg.dg_window_get_scale(window).scale || 1;

// --- UI ---------------------------------------------------------------------------------------
const N = {}; // named nodes
const ref = (k) => (n) => (N[k] = n);
const pct = "100%";
const lbl = (key, props, text = "") => ({ type: "label", key, props: { text_align: "left", ...props }, text, ref: ref(key) });
const spec = {
  type: "box", key: "root", ref: ref("root"),
  props: { direction: "column", width: pct, height: pct },
  children: [
    { // top bar
      type: "box", key: "top", ref: ref("top"),
      props: { direction: "row", align: "center", gap: 10, width: pct, height: 60, padding_l: 20, padding_r: 20, border_width_b: 1 },
      children: [
        lbl("brand", { width: 160, height: 36, font_size: 20, font_weight: 600 }, "mmplayer"),
        { type: "box", key: "sp", ref: ref("sp"), props: { grow: 1, height: 10 } },
        { type: "button", key: "theme", props: { width: 36, height: 36 }, text: "", ref: ref("theme") },
        { type: "button", key: "open", props: { width: 36, height: 36 }, text: "", ref: ref("open") },
      ],
    },
    lbl("status", { width: pct, height: 36, font_size: 14, padding_l: 20, padding_r: 20 }, "Open a folder with music"),
    { // content: track list / empty state / folder browser share the same slot
      type: "box", key: "content", ref: ref("content"), props: { direction: "column", grow: 1, width: pct, padding_l: 20, padding_r: 20, padding_b: 12 },
      children: [
        { type: "list", key: "list", props: { width: pct, grow: 1, border_width_l: 1, border_width_t: 1, border_width_r: 1, border_width_b: 1, border_radius_tl: 10, border_radius_tr: 10, border_radius_bl: 10, border_radius_br: 10, overflow: "clip" }, ref: ref("list") },
        {
          type: "box", key: "empty", ref: ref("empty"),
          props: { direction: "column", align: "center", justify: "center", gap: 8, width: pct, grow: 1, visible: false },
          children: [
            lbl("e1", { width: 560, height: 40, font_size: 22, font_weight: 600, text_align: "center" }, "No music loaded"),
            lbl("e2", { width: 560, height: 28, font_size: 15, text_align: "center" }, "Click Open folder, or drop a folder / audio files here"),
          ],
        },
        {
          type: "box", key: "browser", ref: ref("browser"),
          props: { direction: "column", gap: 8, width: pct, grow: 1, visible: false },
          children: [
            { type: "box", key: "bnav", ref: ref("bnav"), props: { direction: "row", gap: 8, width: pct, height: 38, align: "center" }, children: [
              { type: "button", key: "bup", props: { width: 36, height: 36 }, text: "", ref: ref("bup") },
              { type: "button", key: "bhome", props: { width: 36, height: 36 }, text: "", ref: ref("bhome") },
              { type: "text_field", key: "bpath", props: { grow: 1, height: 36, placeholder: "type or paste a folder path" }, ref: ref("bpath") },
              { type: "button", key: "bgo", props: { width: 56, height: 36 }, text: "Go", ref: ref("bgo") },
            ] },
            lbl("binfo", { width: pct, height: 24, font_size: 14 }),
            { type: "list", key: "blist", props: { width: pct, grow: 1, border_width_l: 1, border_width_t: 1, border_width_r: 1, border_width_b: 1, border_radius_tl: 10, border_radius_tr: 10, border_radius_bl: 10, border_radius_br: 10, overflow: "clip" }, ref: ref("blist") },
            { type: "box", key: "bact", ref: ref("bact"), props: { direction: "row", gap: 8, width: pct, height: 40, justify: "end", align: "center" }, children: [
              { type: "button", key: "bcancel", props: { width: 96, height: 36 }, text: "Cancel", ref: ref("bcancel") },
              { type: "button", key: "bopen", props: { width: 176, height: 36, font_weight: 600 }, text: "Open this folder", ref: ref("bopen") },
            ] },
          ],
        },
      ],
    },
    { // transport bar
      type: "box", key: "bar", ref: ref("bar"),
      props: { direction: "column", gap: 4, width: pct, height: 108, padding_l: 20, padding_r: 20, padding_t: 10, border_width_t: 1 },
      children: [
        { type: "box", key: "r1", ref: ref("r1"), props: { direction: "row", gap: 12, width: pct, height: 30, align: "center" }, children: [
          lbl("tcur", { width: 48, height: 26, font_size: 13, text_align: "right" }, "0:00"),
          { type: "slider", key: "seek", props: { grow: 1, height: 26, min_value: 0, max_value: 1, step: 0.001, value: 0 }, ref: ref("seek") },
          lbl("ttot", { width: 48, height: 26, font_size: 13 }, "0:00"),
        ] },
        { type: "box", key: "r2", ref: ref("r2"), props: { direction: "row", gap: 8, width: pct, height: 52, align: "center" }, children: [
          { type: "button", key: "prev", props: { width: 40, height: 40 }, text: "", ref: ref("prev") },
          { type: "button", key: "play", props: { width: 56, height: 48, border_radius_tl: 24, border_radius_tr: 24, border_radius_bl: 24, border_radius_br: 24 }, text: "", ref: ref("play") },
          { type: "button", key: "next", props: { width: 40, height: 40 }, text: "", ref: ref("next") },
          lbl("now", { grow: 1, height: 40, font_size: 15, font_weight: 600, padding_l: 12 }),
          { type: "button", key: "vol", props: { width: 36, height: 36 }, text: "", ref: ref("vol") },
          { type: "slider", key: "vs", props: { width: 140, height: 26, min_value: 0, max_value: 1, step: 0.01, value: 1 }, ref: ref("vs") },
        ] },
      ],
    },
  ],
};
ui.mount(app, window, spec);
ui.run(app);
// icon buttons: Fluent icons (painted in the button's text color) + tooltips; prev/next/etc. are "subtle" (see paint)
const SUBTLE = ["theme", "open", "prev", "next", "vol", "bup", "bhome"];
for (const [k, ic, tip] of [["theme", "dark-theme", "Dark mode"], ["open", "folder-open", "Open folder"], ["prev", "previous", "Previous"], ["next", "next", "Next"],
  ["play", "play", "Play"], ["vol", "volume", "Mute"], ["bup", "arrow-up", "Parent folder"], ["bhome", "home", "Home folder"]]) {
  setIcon(N[k], ic);
  dg.dg_node_set_tooltip(N[k], tip);
}

// drawgui's own title bar (replaces the system one): app icon + title, the theme / open buttons in its slot,
// then minimize / maximize / close. The old top bar is hidden. Falls back to the system look if it cannot be built.
let titlebar = null;
if (!SYSTEM_FRAME) {
  titlebar = dg.dg_titlebar_create(window, N.root, "mmplayer", ICON.brandLight, 0);
  if (titlebar === null) {
    console.log("warning: title bar failed: " + dg.dg_last_error());
  } else {
    const slot = dg.dg_titlebar_slot(titlebar);
    dg.dg_node_insert_before(slot, N.theme, null);
    dg.dg_node_insert_before(slot, N.open, null);
    ui.setProp(N.top, "visible", false);
  }
}

function paint() {
  const p = st.dark ? PAL.dark : PAL.light;
  if (theme.value !== null) dg.dg_theme_set_variant(theme.value, st.dark ? "dark" : "light");
  const bg = (k, c) => ui.setProp(N[k], "background_color", c);
  const tx = (k, c) => ui.setProp(N[k], "text_color", c);
  bg("root", p.bg);
  for (const k of ["sp", "r1", "r2", "bnav", "bact", "content", "empty", "browser"]) bg(k, "#00000000");
  bg("top", p.surface); ui.setProp(N.top, "border_color", p.line);
  bg("bar", p.surface); ui.setProp(N.bar, "border_color", p.line);
  for (const l of ["list", "blist"]) { bg(l, p.surface); ui.setProp(N[l], "border_color", p.line); }
  for (const k of SUBTLE) { bg(k, "#00000000"); tx(k, p.text); }
  if (titlebar !== null) {
    // quiet buttons in the title bar: its own fill (so hover/press shades show) and the normal text colour
    for (const k of ["theme", "open"]) bg(k, st.dark ? "#202020" : "#F3F3F3");
    dg.dg_titlebar_set_icon(titlebar, st.dark ? ICON.brandDark : ICON.brandLight);
  }
  tx("brand", p.text); tx("tcur", p.muted); tx("ttot", p.muted); tx("now", p.text);
  tx("e1", p.text); tx("e2", p.muted); tx("binfo", p.muted);
  setStatus(statusMsg, statusErr);
  setIcon(N.theme, st.dark ? "light-theme" : "dark-theme");
  dg.dg_node_set_tooltip(N.theme, st.dark ? "Light mode" : "Dark mode");
}

let statusMsg = "", statusErr = false;
function setStatus(t, err = false) {
  statusMsg = t;
  statusErr = err;
  ui.setText(N.status, t);
  ui.setProp(N.status, "text_color", err ? (st.dark ? PAL.dark : PAL.light).err : (st.dark ? PAL.dark : PAL.light).muted);
  if (err) console.log("status: " + t);
  else dbg("status: " + t);
}

// --- helpers ----------------------------------------------------------------------------------
const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};
const stem = (n) => (n.includes(".") ? n.slice(0, n.lastIndexOf(".")) : n);

function setPlayIcon() {
  setVolIcon();
  const playing = st.current >= 0 && !st.paused;
  setIcon(N.play, playing ? "pause" : "play");
  dg.dg_node_set_tooltip(N.play, playing ? "Pause" : "Play");
}
function renderTransport() {
  ui.setText(N.tcur, fmt(st.pos));
  ui.setText(N.ttot, fmt(st.duration));
  setPlayIcon();
  const t = st.tracks[st.current];
  ui.setText(N.now, t ? t.title : "Nothing playing");
}
function renderList() {
  const has = st.tracks.length > 0;
  const showList = has && !browserOpen;
  ui.setProp(N.list, "visible", showList);
  ui.setProp(N.empty, "visible", !has && !browserOpen);
  ui.setProp(N.browser, "visible", browserOpen);
  if (has) {
    const texts = st.tracks.map((t, i) => `${String(i + 1).padStart(2, "0")}   ${t.title}`);
    const subs = st.tracks.map((t) => t.sub || "");
    const icons = st.tracks.map(() => ICON["music-note"]);
    ui.check(dg.dg_list_set_rows(N.list, texts, subs, icons, null, null, 44), "list rows");
    if (st.current >= 0) dg.dg_list_set_selected(N.list, st.current);
  } else ui.check(dg.dg_list_set_items(N.list, [], 0), "list clear");
}

// --- scanning (recursive, capped) --------------------------------------------------------------
function scan(root) {
  const out = [];
  let capped = false;
  const walk = (dir, rel, depth) => {
    const entries = sys.readdir(dir);
    if (!entries) return;
    const names = entries.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const e of names) {
      if (out.length >= MAX_TRACKS) return void (capped = true);
      if (e.name.startsWith(".")) continue;
      if (e.dir) {
        if (depth < MAX_DEPTH) walk(join(dir, e.name), rel ? rel + "/" + e.name : e.name, depth + 1);
      } else if (isAudio(e.name)) out.push({ path: join(dir, e.name), title: stem(e.name), sub: rel });
    }
  };
  walk(root, "", 0);
  return { tracks: out, capped };
}

function setTracks(tracks, label, capped = false) {
  st.tracks = tracks;
  st.current = -1;
  renderList();
  renderTransport();
  if (!tracks.length) setStatus(`No audio files found in ${label}`, true);
  else setStatus(`${tracks.length}${capped ? "+" : ""} tracks  ·  ${label}${capped ? `  (stopped at ${MAX_TRACKS})` : ""}`);
}

function loadFolder(dir) {
  dir = norm(dir.trim());
  if (!sys.isDir(dir)) return setStatus(`Not a folder: ${dir}`, true), false;
  if (!sys.readdir(dir)) return setStatus(`Cannot read folder: ${dir}`, true), false;
  const r = scan(dir);
  st.folder = dir;
  setTracks(r.tracks, dir, r.capped);
  saveConfig();
  return true;
}

function loadFiles(paths) {
  const tracks = paths.filter((p) => isAudio(p)).map((p) => ({ path: norm(p), title: stem(base(p)), sub: "" }));
  setTracks(tracks, "dropped files");
}

// --- playback -------------------------------------------------------------------------------------
function play(i) {
  if (i < 0 || i >= st.tracks.length) return;
  st.current = i;
  lastMpvError = "";
  st.pos = 0;
  st.duration = 0;
  ui.setProp(N.seek, "value", 0);
  dg.dg_list_set_selected(N.list, i);
  dbg("loadfile " + st.tracks[i].path);
  try {
    mpv.command(["loadfile", st.tracks[i].path]);
    mpv.setProperty("pause", false);
  } catch (err) {
    return setStatus("Cannot play " + st.tracks[i].title + ": " + err.message, true);
  }
  renderTransport();
  setStatus("Playing: " + st.tracks[i].title);
}
function togglePause() {
  if (st.current < 0) return play(0);
  mpv.setProperty("pause", !st.paused);
}
const seekTo = (frac) => st.duration > 0 && mpv.command(["seek", String(frac * st.duration), "absolute"]);
function setVolume(frac) {
  st.volume = Math.round(frac * 100);
  mpv.setProperty("volume", st.volume);
  setVolIcon();
}
function setVolIcon() {
  const off = st.muted || st.volume === 0;
  setIcon(N.vol, off ? "mute" : "volume");
  dg.dg_node_set_tooltip(N.vol, st.muted ? "Unmute" : "Mute");
}
function toggleMute() {
  st.muted = !st.muted;
  mpv.setProperty("mute", st.muted);
  setVolIcon();
}

let lastMpvError = "";
const ao = ui.env("MMPLAYER_AO"); // e.g. "null" for headless runs
mpv.create(ao ? { ao } : {});
mpv.onEvent((e) => {
  if (e.event === "log") {
    const line = `mpv[${e.prefix}] ${e.level}: ${e.text.trimEnd()}`;
    // Not printed by default: e.g. trailing junk after the last FLAC frame logs harmless "flac: invalid sync code" errors.
    // Real failures surface through end-file reason=error in the UI status.
    if (DEBUG) console.log(line);
    if (e.level === "error" || e.level === "fatal") lastMpvError = e.text.trim();
    return;
  }
  if (DEBUG && !(e.event === "property-change" && e.name === "time-pos")) dbg("mpv event " + JSON.stringify(e));
  if (e.event === "property-change") {
    if (e.name === "time-pos" && e.value !== null) {
      st.pos = e.value;
      if (st.duration > 0) ui.setProp(N.seek, "value", Math.min(1, st.pos / st.duration));
      ui.setText(N.tcur, fmt(st.pos));
    } else if (e.name === "duration" && e.value !== null) {
      st.duration = e.value;
      ui.setText(N.ttot, fmt(st.duration));
    } else if (e.name === "pause") {
      st.paused = e.value === true;
      setPlayIcon();
    }
  } else if (e.event === "end-file" && e.reason === "eof") {
    if (st.current + 1 < st.tracks.length) play(st.current + 1);
    else setStatus("Finished");
  } else if (e.event === "end-file" && e.reason === "error") {
    setStatus("Cannot play " + base(st.tracks[st.current]?.path ?? "") + ": " + (e.error ?? "error") + (lastMpvError ? " (" + lastMpvError + ")" : ""), true);
  }
});
for (const p of ["time-pos", "duration", "pause"]) mpv.observe(p);

// --- built-in folder browser -----------------------------------------------------------------------------
let binfoText = "", browserOpen = false, bPath = "", bDirs = [];
function browse(path) {
  path = norm(path.trim() || home());
  const entries = sys.isDir(path) ? sys.readdir(path) : null;
  if (!entries) return setStatus(`Cannot open ${path}`, true), false;
  bPath = path;
  bDirs = entries.filter((e) => e.dir && !e.name.startsWith(".")).map((e) => e.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const n = entries.filter((e) => !e.dir && isAudio(e.name)).length;
  ui.setText(N.bpath, path);
  binfoText = `${n} audio file${n === 1 ? "" : "s"} in this folder  ·  ${bDirs.length} subfolder${bDirs.length === 1 ? "" : "s"}  ·  subfolders are scanned too`;
  ui.setText(N.binfo, binfoText);
  ui.check(dg.dg_list_set_rows(N.blist, bDirs, null, bDirs.map(() => ICON.folderRow), null, null, 40), "browser rows");
  if (!bDirs.length) ui.check(dg.dg_list_set_items(N.blist, [], 0), "browser clear");
  setStatus("Choose a folder, then click “Open this folder”");
  return true;
}
function openBrowser(msg) {
  browserOpen = true;
  renderList();
  ui.setProp(N.open, "disabled", true);
  browse(st.folder && sys.isDir(st.folder) ? st.folder : home());
  if (msg) setStatus(msg);
}
function closeBrowser() {
  browserOpen = false;
  ui.setProp(N.open, "disabled", false);
  renderList();
  setStatus(st.folder ? statusFor() : "Open a folder with music");
}
const statusFor = () => `${st.tracks.length} tracks  ·  ${st.folder}`;
function browserAccept() {
  const p = bPath;
  if (loadFolder(p)) closeBrowser();
}

// --- opening: native dialog first, built-in browser as the fallback -------------------------------------
let pendingDialog = -1;
function openFolder() {
  if (browserOpen) return;
  if (FORCE_FALLBACK) return openBrowser("Choose a folder, then click “Open this folder”");
  const r = dg.dg_window_show_open_folder_dialog(window, 0, st.folder && sys.isDir(st.folder) ? st.folder : home());
  if (r.status < 0) {
    console.log("native folder dialog unavailable: " + dg.dg_last_error());
    return openBrowser("Native dialog unavailable - using the built-in folder browser");
  }
  pendingDialog = r.out_request_id;
}
ui.on(window, "file_dialog", (e) => {
  if (e.x !== pendingDialog && pendingDialog !== -1) return;
  pendingDialog = -1;
  const t = e.item >= 0 ? dg.dg_event_get_text(app, e.item_key, 0) : { status: -1, text: "" };
  if (e.y === K.DG_FILE_DIALOG_OK) {
    if (t.status >= 0) loadFolder(t.text);
  } else if (e.y === K.DG_FILE_DIALOG_ERROR) {
    console.log("native folder dialog failed: " + (t.status >= 0 ? t.text : "?"));
    openBrowser("System folder dialog is unavailable here - using the built-in browser");
  } // canceled: nothing to do
});

// --- drag and drop -----------------------------------------------------------------------------------
let dropped = [];
ui.on(window, "drop_begin", () => (dropped = []));
ui.on(window, "drop_file", (e) => {
  const t = dg.dg_event_get_text(app, e.item_key, 0);
  if (t.status >= 0) dropped.push(t.text.replace(/^file:\/\//, ""));
});
function handleDrop(paths) {
  if (!paths.length) return;
  if (browserOpen) closeBrowser();
  const dir = paths.find((p) => sys.isDir(p));
  if (dir) loadFolder(dir);
  else if (paths.some(isAudio)) loadFiles(paths);
  else setStatus("Dropped items are not audio files or folders", true);
}
ui.on(window, "drop_complete", () => handleDrop(dropped.splice(0)));

// --- UI events ----------------------------------------------------------------------------------------------
ui.on(N.play, "click", togglePause);
ui.on(N.prev, "click", () => (st.pos > 3 ? mpv.command(["seek", "0", "absolute"]) : play(Math.max(0, st.current - 1))));
ui.on(N.next, "click", () => st.current + 1 < st.tracks.length && play(st.current + 1));
// single click / arrow keys only select (clicks 0 = key, 1 = click); double-click (clicks >= 2) or Enter plays
const ACT_PLAY = 32768;
// NB: for DG_EVENT_LIST_SELECT the row index is in e.x (e.item is -1)
const rowOf = (e) => (e.item >= 0 ? e.item : e.x);
const onTrackSelect = (e) => {
  dbg(`list_select row=${rowOf(e)} clicks=${e.clicks}`);
  if (e.clicks >= 2) play(rowOf(e));
};
ui.on(N.list, "list_select", onTrackSelect);
dbg("enter shortcut rc=" + dg.dg_window_add_shortcut(N.list, "Enter", ACT_PLAY));
ui.on(N.list, "action", (e) => {
  dbg(`action id=${e.action_id}`);
  if (e.action_id === ACT_PLAY) {
    const sel = dg.dg_list_get_selected ? dg.dg_list_get_selected(N.list) : -1;
    if (typeof sel === "number" && sel >= 0) play(sel);
  }
});
ui.on(N.seek, "slider_changed", () => seekTo(ui.getSlider(N.seek)));
ui.on(N.vs, "slider_changed", () => setVolume(ui.getSlider(N.vs)));
ui.on(N.open, "click", openFolder);
ui.on(N.vol, "click", toggleMute);
ui.on(N.theme, "click", () => {
  st.dark = !st.dark;
  paint();
  saveConfig();
});
ui.on(N.bup, "click", () => browse(parentOf(bPath)));
ui.on(N.bhome, "click", () => browse(home()));
ui.on(N.bgo, "click", () => browse(ui.getText(N.bpath)));
ui.on(N.blist, "list_select", (e) => e.clicks >= 1 && bDirs[rowOf(e)] !== undefined && browse(join(bPath, bDirs[rowOf(e)])));
ui.on(N.bopen, "click", () => {
  const typed = ui.getText(N.bpath).trim();
  if (norm(typed) !== bPath && !browse(typed)) return;
  browserAccept();
});
ui.on(N.bcancel, "click", closeBrowser);
ui.on(window, "window_closed", () => ui.quit(0));

// --- startup ---------------------------------------------------------------------------------------------------
paint();
renderTransport();
renderList();
{
  const arg = ui.argv[1];
  if (arg) loadFolder(arg);
  else if (cfg.lastFolder && sys.isDir(cfg.lastFolder)) loadFolder(cfg.lastFolder);
  else setStatus("Open a folder with music");
}

// --- screenshots (MMPLAYER_SHOTS=<dir>) --------------------------------------------------------------------------
async function shots(dir) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const tag = ui.env("DRAWGUI_SCALE") ? "x" + ui.env("DRAWGUI_SCALE") : "x1";
  const snap = async (name) => {
    await sleep(250);
    const png = dg.dg_debug_capture_png(window);
    if (png) sys.writeFile(`${dir}/${name}-${tag}.png`, png);
    else console.log("capture failed " + name);
  };
  sys.mkdir(dir);
  const keep = st.folder;
  st.tracks = []; renderList(); setStatus("Open a folder with music");
  await snap("empty");
  loadFolder(keep);
  await snap("list");
  st.current = 2; st.paused = false; st.pos = 83; st.duration = 247;
  dg.dg_list_set_selected(N.list, 2);
  ui.setProp(N.seek, "value", 83 / 247);
  renderTransport();
  await snap("playing");
  openBrowser();
  await snap("browser");
  closeBrowser();
  st.dark = true; paint();
  await snap("dark");
  openBrowser();
  await snap("dark-browser");
  closeBrowser();
  st.dark = false; paint();
  await snap("dark-to-light");
  openBrowser();
  await snap("dark-to-light-browser");
  closeBrowser();
  console.log("SHOTS DONE");
  ui.quit(0);
}
if (SHOTS) shots(SHOTS);

// --- scripted self-check ------------------------------------------------------------------------------------------
async function verify() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (cond, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (cond()) return true;
    return false;
  };
  const fail = (m) => {
    console.log("VERIFY FAIL: " + m);
    ui.quit(1);
    throw new Error(m);
  };
  setTimeout(() => fail("watchdog 40 s"), 40000);
  if (st.tracks.length !== 3) fail(`expected 3 tracks (recursive), got ${st.tracks.length}`);
  // selection logic: single click selects only, double-click plays
  const click = (y, clicks) => {
    dg.dg_debug_post_pointer_button_ex(window, 1, 300, y, 1, clicks);
    dg.dg_debug_post_pointer_button_ex(window, 0, 300, y, 1, clicks);
  };
  // No node-bounds API: locate each row by sweeping single clicks down the list until the selection lands on it.
  // Retries until layout/first frame are ready (slow CI), so no coordinates are hard-coded.
  const rowY = {};
  const findRow = async (row) => {
    for (const end = Date.now() + 15000; Date.now() < end; await sleep(100)) {
      for (let y = 40; y < 420; y += 8) {
        click(y, 1);
        if (await until(() => dg.dg_list_get_selected(N.list) === row, 60)) return (rowY[row] = y + 4);
      }
    }
    return -1;
  };
  dg.dg_list_set_selected(N.list, -1);
  const y1 = await findRow(1);
  if (y1 < 0) fail("single click did not select row 1");
  await sleep(200);
  if (st.current !== -1) fail("single click must not play");
  click(y1, 2); // double-click plays that row
  if (!(await until(() => st.current === 1, 2000))) fail("double-click on row 1 did not play it (current " + st.current + ")");
  const y0 = await findRow(0);
  if (y0 < 0) fail("single click did not select row 0");
  click(y0, 2);
  if (!(await until(() => st.current === 0, 2000))) fail("double-click on row 0 did not play it");
  {
    st.tracks.push({ path: "/nonexistent/x.mp3", title: "x", sub: "" });
    play(st.tracks.length - 1);
    if (!(await until(() => statusErr && /Cannot play/.test(statusMsg), 4000))) fail("playback error not shown");
    st.tracks.pop();
    renderList();
  }
  play(0);
  if (!(await until(() => st.duration > 1.5 && st.pos > 0.2, 5000))) fail(`no playback progress (dur ${st.duration} pos ${st.pos})`);
  if (!(ui.getSlider(N.seek) > 0)) fail("seek slider did not follow time-pos");
  togglePause();
  if (!(await until(() => st.paused, 2000))) fail("pause did not take effect");
  togglePause();
  if (!(await until(() => !st.paused, 2000))) fail("resume did not take effect");
  seekTo(0.5);
  if (!(await until(() => st.pos >= 0.9, 3000))) fail("seek failed, pos " + st.pos);
  setVolume(0.3);
  if (Math.round(mpv.getProperty("volume")) !== 30) fail("volume not applied");
  if (!(await until(() => st.current === 1, 8000))) fail("did not advance to the next track after EOF");

  // recursive scan + config round trip on a synthetic tree
  const root = norm(join(norm(sys.tmpdir()), "mmplayer-verify-" + Date.now()));
  for (const d of ["", "/sub", "/sub/deep", "/.hidden"]) sys.mkdir(root + d);
  for (const f of ["a.mp3", "sub/b.FLAC", "sub/deep/c.opus", "sub/notes.txt", ".hidden/x.mp3"]) sys.writeFile(join(root, f), "x");
  const r = scan(root);
  if (r.tracks.length !== 3) fail("recursive scan expected 3 tracks, got " + r.tracks.length);
  if (r.tracks[1].sub !== "sub") fail("subfolder label wrong: " + r.tracks[1].sub);

  // in-app folder browser: a native dialog error must fall back to it
  openFolder();
  if (!browserOpen && pendingDialog >= 0) {
    dg.dg_debug_post_file_dialog_result(app, window, pendingDialog, K.DG_FILE_DIALOG_ERROR, ["no portal"]);
  }
  if (!(await until(() => browserOpen, 3000))) fail("folder browser did not open after dialog error");
  if (!(await until(() => bPath !== "", 1000))) fail("browser has no path");
  if (!browse(parentOf(root))) fail("browse parent failed");
  if (!bDirs.includes(base(root))) fail("browser does not list the test folder");
  if (!browse(join(bPath, base(root)))) fail("browse into folder failed");
  if (!bDirs.includes("sub") || bDirs.includes(".hidden")) fail("browser subfolder list wrong: " + bDirs);
  if (!/1 audio file /.test(binfoText)) fail("browser count text: " + binfoText);
  ui.setText(N.bpath, join(root, "sub"));
  ui.setText(N.bpath, root);
  browserAccept();
  if (browserOpen) fail("browser stayed open after accepting");
  if (st.tracks.length !== 3 || st.folder !== root) fail(`open from browser: ${st.tracks.length} tracks in ${st.folder}`);
  if (!/"lastFolder": "[^"]*mmplayer-verify/.test(sys.readFile(configDir() + "/config.json") ?? "")) fail("config not saved");
  if (browse("/definitely/not/here")) fail("bad path should fail");
  if (!statusErr) fail("bad path should show an error");
  handleDrop([root + "/sub/b.FLAC", root + "/a.mp3"]);
  if (st.tracks.length !== 2) fail("drop of files gave " + st.tracks.length);
  handleDrop([root]);
  if (st.tracks.length !== 3) fail("drop of folder gave " + st.tracks.length);
    console.log("VERIFY OK");
  ui.quit(0);
}
if (VERIFY) verify();

// MMPLAYER_AUTOPLAY=<n>: play track n, report mpv's audio output after 4 s, then quit (diagnostics)
if (ui.env("MMPLAYER_AUTOPLAY")) {
  const n = parseInt(ui.env("MMPLAYER_AUTOPLAY"), 10) || 0;
  setTimeout(() => {
    play(n);
    setTimeout(() => {
      const g = (p) => { try { return JSON.stringify(mpv.getProperty(p)); } catch (e) { return "ERR " + e.message; } };
      console.log(`AUTOPLAY track=${st.tracks[n]?.path} pos=${st.pos} dur=${st.duration} current-ao=${g("current-ao")} audio-out-params=${g("audio-out-params")} core-idle=${g("core-idle")} err=${statusErr ? statusMsg : ""}`);
      ui.quit(0);
    }, 4000);
  }, 500);
}

// MMPLAYER_CLICKTEST=1: synthesize a real double-click on the first list row and report what the list emitted
if (ui.env("MMPLAYER_CLICKTEST")) {
  setTimeout(() => {
    const W2 = Number(ui.env("MMPLAYER_CLICKTEST_Y") ?? 130);
    for (const clicks of [1, 2]) {
      dg.dg_debug_post_pointer_button_ex(window, 1, 300, W2, 1, clicks);
      dg.dg_debug_post_pointer_button_ex(window, 0, 300, W2, 1, clicks);
    }
    setTimeout(() => {
      console.log(`CLICKTEST current=${st.current}`);
      ui.quit(0);
    }, 3000);
  }, 800);
}
