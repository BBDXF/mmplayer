// Persistent settings (config dir) and caches (cache dir), JSON written atomically.
import * as sys from "sys";
import type { Config, QueueDoc } from "./model.js";
import { norm, home, debounce, dbg } from "./util.js";

const userConfigDir = () => norm(sys.getenv("XDG_CONFIG_HOME") ?? sys.getenv("APPDATA") ?? home() + "/.config") + "/mmplayer";
const userCacheDir = () => {
  const c = sys.getenv("XDG_CACHE_HOME") ?? sys.getenv("LOCALAPPDATA");
  return norm(c ?? home() + "/.cache") + "/mmplayer";
};

export interface DataDirInfo { dir: string; mode: "exe" | "custom" | "user"; reason?: string }

/** Optional bootstrap file <exeDir>/mmplayer.json { "dataDir": "." | "<path>" | "user" } (only read, never written). */
function resolveDataDir(): { info: DataDirInfo; cfg: string; cache: string } {
  const exe = norm(sys.exeDir());
  const user = (reason?: string) => ({ info: { dir: userConfigDir(), mode: "user" as const, reason }, cfg: userConfigDir(), cache: userCacheDir() });
  let want = ".", hasBoot = false;
  const txt = sys.readFile(exe + "/mmplayer.json");
  if (typeof txt === "string") {
    hasBoot = true;
    try {
      const d = JSON.parse(txt)?.dataDir;
      if (typeof d === "string" && d.trim()) want = d.trim();
    } catch (e) { dbg("bad mmplayer.json: " + (e as Error).message); }
  }
  if (want === "user") return user();
  if (!hasBoot && !sys.exists(exe + "/config.json") && sys.exists(userConfigDir() + "/config.json")) return user(); // legacy install keeps its data
  let dir: string, mode: "exe" | "custom" = "custom";
  if (want === ".") { dir = exe; mode = "exe"; }
  else if (want === "~" || want.startsWith("~/") || want.startsWith("~\\")) dir = norm(home() + want.slice(1));
  else if (want.startsWith("/") || want.startsWith("\\") || /^[A-Za-z]:/.test(want)) dir = norm(want);
  else { dir = norm(exe + "/" + want); }
  dir = norm(dir.replace(/(^|\/)\.(?=\/|$)/g, "$1")) || exe;
  if (want !== "." && dir === exe) mode = "exe";
  const probe = dir + "/.mmplayer-write-test-" + Date.now();
  if (!(sys.mkdir(dir) || sys.exists(dir)) || !sys.writeFile(probe, "x")) return user("cannot write " + dir);
  sys.remove(probe);
  return { info: { dir, mode }, cfg: dir, cache: dir + "/cache" };
}
const resolved = resolveDataDir();
export const dataDirInfo: DataDirInfo = resolved.info;
export const configDir = () => resolved.cfg;
export const cacheDir = () => resolved.cache;
export const exeDir = () => norm(sys.exeDir());

export function readJson<T>(path: string, dflt: T): T {
  try {
    const t = sys.readFile(path);
    return t ? JSON.parse(t) ?? dflt : dflt;
  } catch (e) {
    dbg("bad json " + path + ": " + (e as Error).message);
    return dflt;
  }
}
export function writeJson(path: string, obj: unknown, pretty = false) {
  const dir = path.slice(0, path.lastIndexOf("/"));
  sys.mkdir(dir);
  const tmp = path + ".tmp";
  if (!sys.writeFile(tmp, JSON.stringify(obj, null, pretty ? 2 : 0))) return false;
  return sys.rename(tmp, path) || sys.writeFile(path, JSON.stringify(obj));
}

export const THEMES = [
  { id: "fluent2", name: "Fluent 2" }, { id: "material3", name: "Material 3" },
  { id: "ant", name: "Ant Design" }, { id: "shadcn", name: "shadcn/ui" },
];
/** user theme dirs: <dataDir>/themes/<name>/theme.json (full theme packs), listed after the built-ins */
export const USER_THEME_DIR: Record<string, string> = {};
try {
  const list: any[] = sys.readdir(configDir() + "/themes") || [];
  for (const x of list.filter((x) => x.dir && !x.name.startsWith(".")).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const d = configDir() + "/themes/" + x.name;
    if (!sys.exists(d + "/theme.json")) continue;
    const id = "user:" + x.name;
    USER_THEME_DIR[id] = d;
    THEMES.push({ id, name: x.name });
  }
} catch (e) { dbg("user themes scan: " + (e as Error).message); }
const DEFAULTS: Config = {
  dark: false, theme: "fluent2", folders: [], volume: 100, muted: false, mode: "seq",
  current: -1, pos: 0, lastFolder: "",
};
export const cfg: Config = { ...DEFAULTS, ...readJson(configDir() + "/config.json", {}) };
if (!THEMES.some((t) => t.id === cfg.theme)) cfg.theme = "fluent2";
if (!Array.isArray(cfg.folders)) cfg.folders = [];
if (cfg.lastFolder && !cfg.folders.length) cfg.folders = [cfg.lastFolder]; // migrate the old single folder
delete cfg.lastFolder;
for (const k of ["win", "view", "sort", "cols", "scroll"]) delete cfg[k]; // UI layout is no longer persisted (older config files)

export const saveConfig = () => writeJson(configDir() + "/config.json", cfg, true);
export const saveConfigSoon = debounce(saveConfig, 800);

// queue.json: the play queue (paths) - kept apart so config.json stays small
export const loadQueue = () => readJson<QueueDoc>(configDir() + "/queue.json", { items: [], orig: null });
export const saveQueue = (q: QueueDoc) => writeJson(configDir() + "/queue.json", q);
export const saveQueueSoon = (() => {
  let get: (() => QueueDoc) | null = null;
  const d = debounce(() => get && saveQueue(get()), 600);
  return (getter: () => QueueDoc) => ((get = getter), d());
})();
