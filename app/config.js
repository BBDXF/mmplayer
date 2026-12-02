// Persistent settings (config dir) and caches (cache dir), JSON written atomically.
import * as sys from "sys";
import { norm, home, debounce, dbg } from "./util.js";

const xdg = (v, fallback) => norm(sys.getenv(v) ?? sys.getenv("APPDATA") ?? home() + fallback) + "/mmplayer";
export const configDir = () => xdg("XDG_CONFIG_HOME", "/.config");
export const cacheDir = () => {
  const c = sys.getenv("XDG_CACHE_HOME") ?? sys.getenv("LOCALAPPDATA");
  return norm(c ?? home() + "/.cache") + "/mmplayer";
};

export function readJson(path, dflt) {
  try {
    const t = sys.readFile(path);
    return t ? JSON.parse(t) ?? dflt : dflt;
  } catch (e) {
    dbg("bad json " + path + ": " + e.message);
    return dflt;
  }
}
export function writeJson(path, obj, pretty = false) {
  const dir = path.slice(0, path.lastIndexOf("/"));
  sys.mkdir(dir);
  const tmp = path + ".tmp";
  if (!sys.writeFile(tmp, JSON.stringify(obj, null, pretty ? 2 : 0))) return false;
  return sys.rename(tmp, path) || sys.writeFile(path, JSON.stringify(obj));
}

const DEFAULTS = {
  dark: false, folders: [], volume: 100, muted: false, mode: "seq",
  win: { w: 1120, h: 720, max: false }, view: { kind: "all", arg: "" },
  sort: {}, current: -1, pos: 0, lastFolder: "",
};
export const cfg = { ...DEFAULTS, ...readJson(configDir() + "/config.json", {}) };
cfg.win = { ...DEFAULTS.win, ...(cfg.win ?? {}) };
if (!Array.isArray(cfg.folders)) cfg.folders = [];
if (cfg.lastFolder && !cfg.folders.length) cfg.folders = [cfg.lastFolder]; // migrate the old single folder
delete cfg.lastFolder;

export const saveConfig = () => writeJson(configDir() + "/config.json", cfg, true);
export const saveConfigSoon = debounce(saveConfig, 800);

// queue.json: the play queue (paths) - kept apart so config.json stays small
export const loadQueue = () => readJson(configDir() + "/queue.json", { items: [], orig: null });
export const saveQueue = (q) => writeJson(configDir() + "/queue.json", q);
export const saveQueueSoon = (() => {
  let get = null;
  const d = debounce(() => get && saveQueue(get()), 600);
  return (getter) => ((get = getter), d());
})();
