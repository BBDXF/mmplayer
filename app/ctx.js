// Shared UI context: drawgui app + window, theme, icons, named nodes. Created once at import time.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { IS_WIN, norm, parentOf } from "./util.js";
import { cfg } from "./config.js";

export const K = dg.constants;
export const SYSTEM_FRAME = ui.env("MMPLAYER_SYSTEM_FRAME") === "1";
export const PAL = {
  light: { bg: "#F3F3F3", side: "#F7F7F7", surface: "#FFFFFF", line: "#E0E0E0", text: "#242424", muted: "#616161", faint: "#8A8A8A", accent: "#0F6CBD", err: "#B10E1C", sel: "#E5F0FA", mark: "#DDEBF7" },
  dark: { bg: "#1F1F1F", side: "#242424", surface: "#292929", line: "#3D3D3D", text: "#FFFFFF", muted: "#ADADAD", faint: "#8A8A8A", accent: "#479EF5", err: "#FF99A4", sel: "#0C3B5E", mark: "#10304B" },
};
export const theme_ = { dark: cfg.dark === true };
export const pal = () => (theme_.dark ? PAL.dark : PAL.light);

export const app = ui.createApp();
{
  const dir = ui.env("DG_FONT_DIR") ?? (IS_WIN ? "C:\\Windows\\Fonts" : "/usr/share/fonts");
  const families = ["Noto Sans CJK SC", "Noto Sans", "DejaVu Sans", "Segoe UI", "Microsoft YaHei", "Arial"];
  if (!families.some((f) => dg.dg_app_add_font(app, dir, f) === 0)) console.log("warning: no font family found; text will not render");
}
// share/drawgui (themes + icons) sits next to app/ : <root>/app/main.js, <root>/share/drawgui
const script = norm(ui.argv[0] ?? "");
export const APP_DIR = script.includes("/") ? parentOf(script) : ".";
export const RES = parentOf(APP_DIR) + "/share/drawgui";
export const theme = dg.dg_theme_load_dir(app, RES + "/themes/fluent2");
if (theme.value === null) console.log("warning: fluent2 theme failed: " + theme.err.status + " (" + RES + ")");
else dg.dg_app_set_theme(app, theme.value);

export const ICON = {};
for (const n of ["previous", "next", "play", "pause", "volume", "mute", "folder-open", "dark-theme", "light-theme", "music-note", "arrow-up", "arrow-left", "home",
  "shuffle", "repeat", "list", "menu", "search", "settings", "person", "add", "delete", "chevron-up", "chevron-down", "close", "save", "refresh", "edit", "more", "heart", "star"]) {
  const id = dg.dg_app_load_image_file(app, `${RES}/icons/fluent/${n}.svg`, 0);
  ICON[n] = id > 0 ? id : 0;
  if (id <= 0) console.log("warning: icon " + n + " not loaded");
}
for (const n of ["album", "repeat-one"]) {
  const id = dg.dg_app_load_image_file(app, `${APP_DIR}/icons/${n}.svg`, 0);
  ICON[n] = id > 0 ? id : 0;
  if (id <= 0) console.log("warning: icon " + n + " not loaded");
}
// the title bar's app icon keeps its own colour (not tinted by drawgui), so one copy per theme variant
for (const [k, argb] of [["brandLight", 0xff0f6cbd], ["brandDark", 0xff479ef5]]) {
  const id = dg.dg_app_load_image_file(app, `${RES}/icons/fluent/music-note.svg`, argb);
  ICON[k] = id > 0 ? id : 0;
}
dg.dg_app_set_image_cache_limit(app, 96n * 1024n * 1024n);
export const setIcon = (node, name) => dg.dg_node_set_icon(node, ICON[name] ?? 0);

export const window = ui.createWindow(app, {
  title: "mmplayer", width: cfg.win.w, height: cfg.win.h, minWidth: 880, minHeight: 540,
  background: 0xfff3f3f3, borderless: !SYSTEM_FRAME,
});
export const SC = dg.dg_window_get_scale(window).scale || 1;
export const N = {}; // named nodes (filled by layout.js refs)
