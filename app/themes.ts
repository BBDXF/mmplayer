// Themes = a directory (or zip) with theme.json (token overrides, partial allowed) + optional user.css, applied through drawgui's theme pair.
// Load order (later wins): drawgui builtin fluent2 -> embedded default look (theme-default/user.css, DEFAULT layer, style.ts)
//   -> selected theme pair (theme.json tokens + user.css in the THEME layer) -> personal <dataDir>/theme.json + user.css (APP layer)
//   -> extras: mmplayer.json "theme"/"css", MMPLAYER_THEME / MMPLAYER_CSS, --theme / --css (in that order).
// Missing = silently nothing; a bad file = one warning line.
import * as sys from "sys";
import { dg } from "drawgui";
import { app, isDark, setVariant } from "./ctx.js";
import { load as loadDefaultLook } from "./style.js";
import { bootDoc, cli, configDir, exeDir } from "./config.js";
import { IS_WIN, base, dbg, home, norm, stem } from "./util.js";

export interface ThemeEntry { id: string; name: string; path: string; zip: boolean; source: "bundled" | "user" | "extra" }

const A: any = dg;
const LAYER_THEME = 1, LAYER_APP = 2;
const KNOWN: Record<string, string> = { material3: "Material 3", ant: "Ant Design", shadcn: "shadcn/ui" };
const warn = (m: string) => console.log("warning: " + m);
const list = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const envList = (n: string) => (sys.getenv(n) ?? "").split(IS_WIN ? ";" : ":").map((x) => x.trim()).filter(Boolean);
/** ~ / relative paths -> absolute (relative to `rel`) */
const abs = (p: string, rel: string) => {
  p = norm(p);
  if (p === "~" || p.startsWith("~/")) return norm(home() + p.slice(1));
  return p.startsWith("/") || /^[A-Za-z]:/.test(p) ? p : norm(rel + "/" + p);
};
const cwd = () => norm(sys.getenv("PWD") ?? ".");
const has = (loc: string) => A.dg_res_exists(app, loc) === 1;
const isZip = (p: string) => /\.zip$/i.test(p);
const isThemeDir = (d: string) => sys.exists(d + "/theme.json") || sys.exists(d + "/user.css");

function displayName(e: { id: string; path: string; zip: boolean }) {
  if (KNOWN[e.id]) return KNOWN[e.id];
  if (!e.zip) {
    try {
      const n = JSON.parse(sys.readFile(e.path + "/theme.json") ?? "{}")?.name;
      if (typeof n === "string" && n.trim()) return n.trim();
    } catch { /* name stays the dir name */ }
  }
  return e.id;
}
function scanDir(dir: string, source: ThemeEntry["source"], out: Map<string, ThemeEntry>) {
  let ents: any[] = [];
  try { ents = sys.readdir(dir) || []; } catch { return; }
  for (const x of ents) {
    if (x.name.startsWith(".")) continue;
    const p = dir + "/" + x.name;
    if (x.dir && isThemeDir(p)) out.set(x.name, { id: x.name, name: "", path: p, zip: false, source });
    else if (!x.dir && isZip(x.name)) out.set(stem(x.name), { id: stem(x.name), name: "", path: p, zip: true, source });
  }
}
function build() {
  const m = new Map<string, ThemeEntry>(); // later sources win on the same name: bundled < user < extra
  scanDir(exeDir() + "/themes", "bundled", m);
  scanDir(configDir() + "/themes", "user", m);
  for (const raw of [...list(bootDoc.themes), ...envList("MMPLAYER_THEMES")]) {
    const p = abs(raw, exeDir());
    if (isZip(p) && sys.exists(p)) m.set(stem(base(p)), { id: stem(base(p)), name: "", path: p, zip: true, source: "extra" });
    else if (sys.isDir(p)) isThemeDir(p) ? m.set(base(p), { id: base(p), name: "", path: p, zip: false, source: "extra" }) : scanDir(p, "extra", m);
  }
  const order = ["material3", "ant", "shadcn"];
  const all = [...m.values()].sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99) || (a.id < b.id ? -1 : 1));
  for (const e of all) e.name = displayName(e);
  return all;
}
export const ENTRIES: ThemeEntry[] = build();
/** settings chips: fluent2 (drawgui builtin) + every theme found */
export const THEMES: { id: string; name: string }[] = [{ id: "fluent2", name: "Fluent 2" }, ...ENTRIES.map((e) => ({ id: e.id, name: e.name }))];

/** a stored value (name | absolute path | legacy "user:<name>") -> entry, or null for the builtin / unknown */
function find(value: string | undefined): ThemeEntry | null {
  if (!value || value === "fluent2") return null;
  const name = value.startsWith("user:") ? value.slice(5) : value;
  const e = ENTRIES.find((x) => x.id === name);
  if (e) return e;
  if (/^(\/|[A-Za-z]:[\\/])/.test(value)) {
    const p = norm(value);
    if (isZip(p) && sys.exists(p)) return { id: p, name: base(p), path: p, zip: true, source: "extra" };
    if (sys.isDir(p) && isThemeDir(p)) return { id: p, name: base(p), path: p, zip: false, source: "extra" };
  }
  return null;
}
/** the value to keep in cfg.theme: a known name, an existing absolute path, else fluent2 */
export const canonTheme = (value: string | undefined) => find(value)?.id ?? "fluent2";

const mounted = new Map<string, string>();
/** the location drawgui resolves: the directory itself, or "<zipname>" inside a mounted zip (the zip holds a top-level folder of that name) */
function locationOf(path: string, zip: boolean): string | null {
  if (!zip) return path;
  let loc = mounted.get(path);
  if (loc === undefined) {
    const id = A.dg_res_mount_file(path, 10);
    const n = typeof id === "number" ? id : (id?.value ?? 0);
    if (n <= 0) { warn("theme zip " + path + " cannot be mounted"); return null; }
    mounted.set(path, (loc = stem(base(path))));
  }
  return loc;
}
const tokensFrom = (loc: string) => { if (has(loc)) { const r = A.dg_app_set_tokens_file(app, loc); if (r !== 0) warn(loc + ": rejected (status " + r + ") " + (dg.dg_last_error() ?? "")); else dbg("tokens " + loc); } };
const cssFrom = (loc: string) => { if (has(loc)) { const r = A.dg_app_load_stylesheet_file(app, loc, LAYER_APP); if (r < 0) warn(loc + ": rejected (status " + r + ") " + (dg.dg_last_error() ?? "")); else dbg("css " + loc); } };
/** an extra location: a dir / zip with theme.json + user.css, or a single .json / .css file */
function extra(raw: string, rel: string) {
  try {
    const p = abs(raw, rel);
    if (/\.json$/i.test(p)) return tokensFrom(p);
    if (/\.css$/i.test(p)) return cssFrom(p);
    const loc = isZip(p) ? (sys.exists(p) ? locationOf(p, true) : null) : sys.isDir(p) ? p : null;
    if (loc) { tokensFrom(loc + "/theme.json"); cssFrom(loc + "/user.css"); }
    else if (sys.exists(p)) cssFrom(p);
  } catch (e) { warn("extra theme " + raw + " ignored: " + (e as Error).message); }
}

/** Switch to `value` (name / path / fluent2) and re-apply the personal + extra files; safe to call at any time. */
export function apply(value: string | undefined) {
  try {
    A.dg_app_clear_tokens(app);
    A.dg_app_clear_stylesheets(app, LAYER_THEME);
    A.dg_app_clear_stylesheets(app, LAYER_APP);
    loadDefaultLook(); // observed: the clears above also drop the app's DEFAULT-layer sheet, so (re)load it after them
    const e = find(value);
    if (e) {
      const loc = locationOf(e.path, e.zip);
      if (loc) { const r = A.dg_app_apply_theme_pair(app, loc); if (r !== 0) warn("theme " + e.id + ": status " + r + " " + (dg.dg_last_error() ?? "")); else dbg("theme pair " + loc); }
    }
    const d = configDir();
    tokensFrom(d + "/theme.json");
    cssFrom(d + "/user.css");
    const ex = exeDir();
    for (const p of list(bootDoc.theme)) extra(p, ex);
    for (const p of list(bootDoc.css)) extra(p, ex);
    for (const p of envList("MMPLAYER_THEME")) extra(p, cwd());
    for (const p of envList("MMPLAYER_CSS")) extra(p, cwd());
    for (const p of cli.themes) extra(p, cwd());
    for (const p of cli.css) extra(p, cwd());
    setVariant(isDark()); // re-assert light/dark after the token clear / pair
  } catch (e) { warn("theme apply failed: " + (e as Error).message); }
}
