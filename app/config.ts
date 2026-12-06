// Persistent settings (config dir) and caches (cache dir), JSON written atomically.
import * as sys from "sys";
import type { Config, QueueDoc } from "./model.js";
import { norm, home, debounce, dbg } from "./util.js";

const xdg = (v: string, fallback: string) => norm(sys.getenv(v) ?? sys.getenv("APPDATA") ?? home() + fallback) + "/mmplayer";
export const configDir = () => xdg("XDG_CONFIG_HOME", "/.config");
export const cacheDir = () => {
  const c = sys.getenv("XDG_CACHE_HOME") ?? sys.getenv("LOCALAPPDATA");
  return norm(c ?? home() + "/.cache") + "/mmplayer";
};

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

const DEFAULTS: Config = {
  dark: false, folders: [], volume: 100, muted: false, mode: "seq",
  current: -1, pos: 0, lastFolder: "",
};
export const cfg: Config = { ...DEFAULTS, ...readJson(configDir() + "/config.json", {}) };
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
