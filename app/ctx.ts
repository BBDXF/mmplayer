// Shared UI context: drawgui app + window + theme. Created once at import time.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { IS_WIN } from "./util.js";
import { cfg } from "./config.js";

export const K = dg.constants;
export const SYSTEM_FRAME = ui.env("MMPLAYER_SYSTEM_FRAME") === "1";

export const app = ui.createApp();
{
  const dir = ui.env("DG_FONT_DIR") ?? (IS_WIN ? "C:\\Windows\\Fonts" : "/usr/share/fonts");
  const fam = ui.env("DG_FONT_FAMILY");
  const families = [...(fam ? [fam] : []), "Noto Sans CJK SC", "Noto Sans", "DejaVu Sans", "Segoe UI", "Microsoft YaHei", "Arial"];
  if (!families.some((f) => dg.dg_app_add_font(app, dir, f) === 0)) console.log("warning: no font family found; text will not render");
}
let dark = cfg.dark === true;
function loadTheme(name: string) {
  const r = dg.dg_theme_load_pack(app, name);
  if (r.value === null) { console.log("warning: theme " + name + " failed: " + r.err.status); return null; }
  return r.value;
}
export let theme = loadTheme(cfg.theme ?? "fluent2") ?? loadTheme("fluent2");
if (theme !== null) dg.dg_app_set_theme(app, theme);
/** light (default) | dark: a variant switch of the theme; the app sheet follows through tokens. */
export function setVariant(d: boolean) {
  dark = d;
  if (theme !== null) dg.dg_theme_set_variant(theme, d ? "dark" : "light");
}
/** switch the drawgui theme pack (fluent2 | material3 | ant | shadcn), keeping the light/dark variant */
export function setThemePack(name: string) {
  const t = loadTheme(name);
  if (t === null) return false;
  theme = t;
  dg.dg_theme_set_variant(t, dark ? "dark" : "light");
  dg.dg_app_set_theme(app, t);
  return true;
}
setVariant(cfg.dark === true);

export const ICON : any = {};
for (const n of ["previous", "next", "play", "pause", "volume", "mute", "folder-open", "dark-theme", "light-theme", "music-note", "shuffle", "repeat", "repeat-one",
  "list", "search", "settings", "person", "add", "album", "home", "lyrics", "playlist-add", "chevron-up", "chevron-down", "close", "queue-next", "delete", "edit", "play", "save", "checkmark", "refresh"]) {
  const id = dg.dg_app_load_icon(app, n, "regular", 0);
  ICON[n] = id > 0 ? id : 0;
  if (id <= 0) console.log("warning: icon " + n + " not loaded");
}
// the title bar's app icon keeps its own colour (not tinted), one per variant
for (const [k, argb] of [["brandLight", 0xff0f6cbd], ["brandDark", 0xff479ef5]]) {
  const id = dg.dg_app_load_icon(app, "music-note", "regular", argb as number);
  ICON[k] = id > 0 ? id : 0;
}
// filled variants (selected nav item / playing); a pack without them falls back to the regular glyph
for (const n of ["music-note", "person", "album", "folder-open", "play", "queue-next", "list", "settings", "volume"]) {
  const id = dg.dg_app_load_icon(app, n, "filled", 0);
  ICON[n + "-f"] = id > 0 ? id : ICON[n];
}
dg.dg_app_set_image_cache_limit(app, 96n * 1024n * 1024n);

export const window = ui.createWindow(app, {
  title: "mmplayer", width: 1120, height: 720, minWidth: 880, minHeight: 540,
  background: cfg.dark === true ? 0xff202020 : 0xfff3f3f3, borderless: !SYSTEM_FRAME,
});
