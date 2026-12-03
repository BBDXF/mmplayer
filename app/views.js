// Views: navigation, track tables, groups, queue, now playing, settings, folder browser, bottom bar, theme.
import * as ui from "drawgui";
import { dg } from "drawgui";
import * as sys from "sys";
import * as tags from "tags";
import { app, window, N, K, ICON, PAL, pal, theme, theme_, setIcon } from "./ctx.js";
import { norm, base, join, home, parentOf, isAudio, fmt, fmtLong, cmp, debounce, dbg, ext } from "./util.js";
import { cfg, saveConfig, saveConfigSoon } from "./config.js";
import * as L from "./library.js";
import { lib } from "./library.js";
import * as P from "./player.js";
import { pl, MODE_NAME } from "./player.js";
import * as LV from "./lyricview.js";
import * as CV from "./covers.js";

const FORCE_FALLBACK = ui.env("MMPLAYER_FORCE_FALLBACK") === "1";
const ACT_PLAY = 32768;

// --- state -------------------------------------------------------------------------------------------------
export const V = {
  view: { kind: "all", arg: null }, // all | artists | albums | folders | group{from,key,label} | playlist{id} | queue | now | settings | browser
  prev: null, // where "back" goes from now/browser
  rows: [], // tracks shown in the table (filtered + sorted)
  groupRows: [], // groups shown in the groups list
  query: "",
  renaming: null,
};
const NAV = [
  ["all", "全部歌曲", "music-note"], ["artists", "歌手", "person"], ["albums", "专辑", "album"], ["folders", "文件夹", "folder-open"], ["queue", "播放队列", "list"],
];
const COLS = ["#", "标题", "歌手", "专辑", "时长"];
const TRACK_KEYS = { 1: (t) => t.title, 2: (t) => t.artist, 3: (t) => t.album };

const setProp = (k, p, v) => ui.setProp(N[k], p, v);
const show = (k, on) => ui.setProp(N[k], "visible", !!on);
const mono = (n) => n.map(() => 0);

// --- theme ------------------------------------------------------------------------------------------------------
const SUBTLE = ["prev", "next", "vol", "mode", "lyr", "queueBtn", "bup", "bhome", "back", "plAdd", "plMore", "setBtn", "qUp", "qDown", "qRemove", "qClear", "sAdd", "sDel", "sScan", "sDark", "bcancel", "bgo", "theme"];
const CLEAR = ["top", "body", "main", "head", "titleCol", "pages", "pTracks", "pGroups", "pQueue", "qbar", "qsp", "pNow", "nCoverCol", "nText", "nGap", "pSettings", "sActs", "sasp", "sTheme",
  "pBrowser", "bnav", "bact", "pEmpty", "plHead", "bLeft", "bText", "bCenter", "bRight", "r1", "r2"];
export function paint(titlebar) {
  const p = pal();
  if (theme.value !== null) dg.dg_theme_set_variant(theme.value, theme_.dark ? "dark" : "light");
  const bg = (k, c) => setProp(k, "background_color", c);
  const tx = (k, c) => setProp(k, "text_color", c);
  bg("root", p.bg);
  for (const k of CLEAR) bg(k, "#00000000");
  bg("side", p.side); setProp("side", "border_color", p.line);
  bg("bar", p.surface); setProp("bar", "border_color", p.line);
  for (const l of ["qTable", "groups", "blist", "sFolders"]) { bg(l, p.surface); setProp(l, "border_color", p.line); }
  for (const l of ["nav", "plList", "nLyrics"]) { bg(l, "#00000000"); for (const e of ["l", "t", "r", "b"]) setProp(l, "border_width_" + e, 0); }
  for (const k of SUBTLE) { bg(k, "#00000000"); tx(k, p.text); }
  bg("shufAll", p.surface); tx("shufAll", p.text); setProp("shufAll", "border_color", p.line);
  setProp("shufAll", "border_width_l", 1); setProp("shufAll", "border_width_r", 1); setProp("shufAll", "border_width_t", 1); setProp("shufAll", "border_width_b", 1);
  bg("bCover", "#00000000");
  if (titlebar) {
    bg("theme", theme_.dark ? "#202020" : "#F3F3F3");
    dg.dg_titlebar_set_icon(titlebar, theme_.dark ? ICON.brandDark : ICON.brandLight);
  }
  for (const k of ["title", "bTitle", "nTitle", "e1", "plTitle", "sH1", "sH2", "sH3"]) tx(k, p.text);
  for (const k of ["sub", "bArtist", "nSub", "nMeta", "tcur", "ttot", "binfo", "e2", "nLyrHint", "sH1b", "sAbout", "sPaths", "sScanInfo"]) tx(k, p.muted);
  tx("plTitle", p.faint);
  setIcon(N.theme, theme_.dark ? "light-theme" : "dark-theme");
  dg.dg_node_set_tooltip(N.theme, theme_.dark ? "浅色模式" : "深色模式");
  ui.setText(N.sDark, theme_.dark ? "切换浅色" : "切换深色");
  LV.render(true);
  renderBar();
  renderCoverBg();
}
export function toggleTheme(titlebar) {
  theme_.dark = !theme_.dark;
  cfg.dark = theme_.dark;
  paint(titlebar);
  saveConfig();
}

// --- cover art ----------------------------------------------------------------------------------------------------
const FOLDER_COVERS = ["cover", "folder", "front", "album", "Cover", "Folder"];
const coverCache = new Map(); // path -> ArrayBuffer | null   (small LRU)
export function coverBytes(t) {
  if (coverCache.has(t.path)) return coverCache.get(t.path);
  let data = null;
  if (t.hasCover || !t.tagged) {
    const r = tags.read(t.path, true);
    if (r && r.cover) data = r.cover;
  }
  if (!data) {
    const dir = t.path.slice(0, t.path.lastIndexOf("/"));
    for (const n of FOLDER_COVERS) {
      for (const e of ["jpg", "jpeg", "png"]) {
        const f = `${dir}/${n}.${e}`;
        if (sys.exists(f)) { data = sys.readBytes(f); if (data) break; }
      }
      if (data) break;
    }
  }
  coverCache.set(t.path, data);
  if (coverCache.size > 12) coverCache.delete(coverCache.keys().next().value);
  return data;
}
function hueColor(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const hue = h % 360, sat = theme_.dark ? 0.32 : 0.42, lum = theme_.dark ? 0.32 : 0.62;
  const a = sat * Math.min(lum, 1 - lum);
  const f = (n) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (lum - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return "#" + [f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
let coverState = { has: false, key: "" };
function renderCoverBg() {
  const t = P.current();
  const c = coverState.has ? "#00000000" : t ? hueColor(t.album + t.artist) : theme_.dark ? "#333333" : "#E3E3E3";
  setProp("bCover", "background_color", c);
  setProp("nCover", "background_color", c);
}
export function updateCover() {
  const t = P.current();
  const data = t ? coverBytes(t) : null;
  coverState = { has: !!data, key: t?.path ?? "" };
  for (const [k, big, small] of [["bImg", 60, 26], ["nImg", 340, 120]]) {
    if (data) {
      setProp(k, "width", big); setProp(k, "height", big);
      ui.setProp(N[k], "image_fit", "cover");
      dg.dg_node_set_image_data_ex(N[k], data, 0, k === "nImg" ? 800 : 160, K.DG_IMAGE_LOAD_ASYNC);
    } else {
      setProp(k, "width", small); setProp(k, "height", small);
      ui.setProp(N[k], "image_fit", "contain");
      dg.dg_node_set_image_data_ex(N[k], noteSvg(), theme_.dark ? 0xb0ffffff : 0xb0ffffff, 0, 0);
    }
  }
  renderCoverBg();
}
let noteBytes = null;
function noteSvg() {
  if (!noteBytes) {
    const r = dg.dg_res_read(null, "icons/fluent/music-note.svg");
    noteBytes = Uint8Array.from(unescape(encodeURIComponent(r.text ?? "")), (c) => c.charCodeAt(0));
  }
  return noteBytes;
}

// --- bottom bar -------------------------------------------------------------------------------------------------------
let lastSec = -1;
export function renderBar(only) {
  const t = P.current();
  const playing = !!t && !pl.paused && pl.loaded;
  if (!only || only === "track") {
    ui.setText(N.bTitle, t ? t.title : "没有在播放");
    const mini = pl.error ? "" : LV.miniLine();
    ui.setText(N.bArtist, pl.error || mini || (t ? t.artist + (t.album && t.album !== L.UNKNOWN.album ? " · " + t.album : "") : "选择一首歌曲开始播放"));
    ui.setProp(N.bArtist, "text_color", pl.error ? pal().err : mini ? pal().accent : pal().muted);
    ui.setText(N.nTitle, t ? t.title : "没有在播放");
    ui.setText(N.nSub, t ? t.artist : "");
    ui.setText(N.nMeta, t ? [t.album !== L.UNKNOWN.album ? t.album : "", t.year].filter(Boolean).join(" · ") : "");
  }
  if (!only || only === "state" || only === "volume" || only === "mode") {
    setIcon(N.play, playing ? "pause" : "play");
    dg.dg_node_set_tooltip(N.play, playing ? "暂停" : "播放");
    const off = pl.muted || pl.volume === 0;
    setIcon(N.vol, off ? "mute" : "volume");
    dg.dg_node_set_tooltip(N.vol, pl.muted ? "取消静音" : "静音");
    setIcon(N.mode, { seq: "list", loop: "repeat", one: "repeat-one", shuffle: "shuffle" }[pl.mode]);
    dg.dg_node_set_tooltip(N.mode, MODE_NAME[pl.mode] + "（点击切换）");
    setProp("mode", "text_color", pl.mode === "seq" ? pal().text : pal().accent);
    ui.setProp(N.vs, "value", pl.muted ? 0 : pl.volume / 100);
  }
  if (!only || only === "pos" || only === "duration") {
    const sec = Math.floor(pl.pos);
    if (sec !== lastSec || only !== "pos") {
      lastSec = sec;
      ui.setText(N.tcur, fmt(pl.pos));
      ui.setText(N.ttot, fmt(pl.duration));
    }
    ui.setProp(N.seek, "value", pl.duration > 0 ? Math.min(1, pl.pos / pl.duration) : 0);
  }
}

// --- tables --------------------------------------------------------------------------------------------------------------
// App stylesheet (loaded after the built-in + ui.table ones): theme tokens, one class for the playing row.
const APP_CSS = `
.mm-table-host { background-color: var(--color-surface); border-color: var(--color-border); }
.mm-cell { color: var(--color-on-surface); }
.mm-cell.muted { color: var(--color-on-surface-muted); }
.mm-cell.playing { background-color: var(--color-selected); color: var(--color-primary); font-weight: 600; }
.dg-th-row { background-color: var(--color-surface-alt); }
`;
let tbl = null;
const TCOL = [
  { title: "#", width: 64, min: 40, max: 160, align: "right", resizable: true, muted: true },
  { title: "标题", width: 300, min: 100, max: 900, flex: 3, sortable: true },
  { title: "歌手", width: 180, min: 80, max: 600, flex: 2, sortable: true },
  { title: "专辑", width: 200, min: 80, max: 600, flex: 2, sortable: true },
  { title: "时长", width: 80, min: 56, max: 160, align: "right", sortable: true, muted: true },
];
let numbering = null;
const tableText = (row, c) => {
  const t = V.rows[row];
  if (!t) return "";
  switch (c) {
    case 0: return String(numbering ? numbering(t, row) : row + 1);
    case 1: return t.title;
    case 2: return t.artist;
    case 3: return t.album;
    default: return t.dur ? fmt(t.dur) : "";
  }
};
function tableSize() {
  const r = dg.dg_node_get_rect(N.table);
  // host has a 1px border; before the first layout the rect is 0 -> estimate from the window
  if (r.status >= 0 && r.w > 100 && r.h > 100) return [r.w - 2, r.h - 2];
  const s = dg.dg_window_get_size(window);
  return [Math.max(300, s.width - 240 - 48 - 2), Math.max(200, s.height - 88 - 80 - 12 - 40 - 2)];
}
export function syncTableSize() {
  if (!tbl) return;
  const [w, h] = tableSize();
  tbl.resize(w, h);
}
export function initTables() {
  dg.dg_app_load_stylesheet(app, APP_CSS);
  dg.dg_node_set_class(N.table, "mm-table-host");
  const [w, h] = tableSize();
  tbl = ui.table(app, N.table, {
    width: w, height: h, count: 0, rowHeight: 40, headerHeight: 36,
    columns: TCOL.map((c, i) => ({
      ...c,
      build: (box) => { dg.dg_node_set_class(box, "mm-cell"); return append(box); },
      bind: (lab, row, col, box) => {
        const t = V.rows[row];
        ui.setText(lab, tableText(row, col));
        dg.dg_node_set_class(box, t && t === P.current() ? "mm-cell playing" : c.muted ? "mm-cell muted" : "mm-cell");
      },
    })),
    onSort(col, asc) {
      const key = viewKey();
      const cur = cfg.sort[key];
      // old tri-state: asc -> desc -> none
      if (cur && cur.c === col && !cur.asc) { cfg.sort[key] = { c: 0, asc: true }; tbl.setSort(-1); }
      else cfg.sort[key] = { c: col, asc: !(cur && cur.c === col && cur.asc) };
      saveConfigSoon();
      refreshTable(false);
    },
    onSelect(row, activated) { if (activated && V.rows[row]) P.playList(V.rows, row); },
  });
  CV.init(coverBytes, () => {});
  dg.dg_table_set_columns(N.qTable, ["#", "标题", "歌手", "时长"], [64, 50, 30, 76], [K.DG_LENGTH_UNIT_PX, K.DG_LENGTH_UNIT_PERCENT, K.DG_LENGTH_UNIT_PERCENT, K.DG_LENGTH_UNIT_PX], null);
}
function append(box) {
  return ui.append(app, box, { type: "label", props: { grow: 1, height: 32, text_align: "left" } });
}
function setCells(node, tracks, cols, curTrack, numbering, covers = false) {
  const n = tracks.length, nc = cols;
  const cells = new Array(n * nc), icons = new Array(n * nc).fill(0), flags = new Array(n * nc).fill(0);
  for (let i = 0; i < n; i++) {
    const t = tracks[i], o = i * nc;
    const playing = t === curTrack;
    cells[o] = numbering ? String(numbering(t, i)) : String(i + 1);
    if (playing) { icons[o] = ICON.play; cells[o] = ""; flags[o] = K.DG_ROW_ACCENT; }
    if (covers) icons[o + 1] = CV.idOf(t) || ICON.album;
    cells[o + 1] = t.title;
    cells[o + 2] = t.artist;
    if (nc === 5) { cells[o + 3] = t.album; cells[o + 4] = t.dur ? fmt(t.dur) : ""; } else cells[o + 3] = t.dur ? fmt(t.dur) : "";
  }
  const rc = dg.dg_table_set_cells_ex(node, cells, icons, flags, n);
  if (rc < 0) console.log('set_cells_ex rc=' + rc + ' ' + dg.dg_last_error());
}
let trackSeq = 0;
const viewKey = () => V.view.kind + (V.view.arg?.key ?? V.view.arg?.id ?? "");
function currentTracks() {
  const v = V.view;
  if (v.kind === "all") return lib.tracks;
  if (v.kind === "playlist") {
    const p = L.playlists.find((x) => x.id === v.arg.id);
    return p ? L.playlistTracks(p) : [];
  }
  if (v.kind === "group") {
    const g = L.groupsOf(v.arg.from).find((x) => x.key === v.arg.key);
    return g ? g.tracks : [];
  }
  return [];
}
function sortRows(rows) {
  const s = cfg.sort?.[viewKey()];
  if (!s || !s.c) return rows;
  const out = rows.slice();
  const dir = s.asc ? 1 : -1;
  if (s.c === 4) out.sort((a, b) => (a.dur - b.dur) * dir);
  else out.sort((a, b) => cmp(TRACK_KEYS[s.c](a), TRACK_KEYS[s.c](b)) * dir);
  return out;
}
function redrawTable() {
  numbering = V.view.kind === "group" && V.view.arg.from === "albums" ? (t, i) => t.trackNo || i + 1 : null;
  tbl.setCount(V.rows.length);
  tbl.setKeys(V.rows.map((t) => t.id ?? (t.id = ++trackSeq)));
  tbl.rebind();
}
export function refreshTable(keepSel = true) {
  const all = currentTracks();
  const rows = sortRows(L.filterTracks(all, V.query));
  V.rows = rows;
  redrawTable();
  const s = cfg.sort?.[viewKey()];
  tbl.setSort(s && s.c ? s.c : -1, !!(s && s.asc));
  renderHeader(all, rows);
  renderPages();
}
export function refreshGroups() {
  const kind = V.view.kind;
  let list = L.groupsOf(kind);
  if (V.query) {
    const q = V.query.toLowerCase().split(/\s+/).filter(Boolean);
    list = list.filter((g) => q.every((w) => (g.label + " " + (g.sub ?? "")).toLowerCase().includes(w)));
  }
  V.groupRows = list;
  const icon = { artists: ICON.person, albums: ICON.album, folders: ICON["folder-open"] }[kind];
  const texts = list.map((g) => g.label);
  const subs = list.map((g) => (g.sub ? g.sub + "  ·  " : "") + g.tracks.length + " 首");
  if (list.length) dg.dg_list_set_rows(N.groups, texts, subs, list.map(() => icon), null, null, 52);
  else dg.dg_list_set_items(N.groups, [], 0);
  renderHeader(null, null);
  renderPages();
}
export function refreshQueue() {
  setCells(N.qTable, pl.queue, 4, P.current());
  if (pl.cur >= 0 && V.view.kind === "queue") dg.dg_table_set_selected(N.qTable, Math.min(pl.cur, pl.queue.length - 1));
  if (V.view.kind === "queue") renderHeader();
}
const scanText = () => (lib.scanning ? (lib.phase === "tags" ? `  ·  读取标签 ${lib.done}/${lib.total}` : `  ·  扫描中… ${lib.total}`) : "");
function renderHeader(all, rows) {
  const v = V.view;
  const titles = { all: "全部歌曲", artists: "歌手", albums: "专辑", folders: "文件夹", queue: "播放队列", settings: "设置", browser: "选择文件夹", now: "正在播放" };
  let title = titles[v.kind] ?? "", sub = "";
  if (v.kind === "group") title = v.arg.label;
  if (v.kind === "playlist") title = L.playlists.find((p) => p.id === v.arg.id)?.name ?? "歌单";
  const trackView = v.kind === "all" || v.kind === "group" || v.kind === "playlist";
  if (trackView) {
    all = all ?? currentTracks();
    rows = rows ?? V.rows;
    const total = rows.reduce((a, t) => a + t.dur, 0);
    sub = V.query ? `${rows.length} / ${all.length} 首` : `${all.length} 首${total ? "  ·  " + fmtLong(total) : ""}`;
    if (v.kind === "group" && v.arg.from === "albums") { const t0 = all[0]; if (t0) sub = [t0.albumArtist || t0.artist, t0.year].filter(Boolean).join(" · ") + "  ·  " + sub; }
  } else if (v.kind === "artists" || v.kind === "albums" || v.kind === "folders") sub = `${V.groupRows.length} 项`;
  else if (v.kind === "queue") sub = `${pl.queue.length} 首  ·  ${MODE_NAME[pl.mode]}${pl.mode === "shuffle" ? "（已按随机顺序排列）" : ""}`;
  else if (v.kind === "settings") sub = `${cfg.folders.length} 个文件夹  ·  ${lib.tracks.length} 首歌曲`;
  else if (v.kind === "now") sub = "";
  ui.setText(N.title, title);
  ui.setText(N.sub, sub + scanText());
}
function renderPages() {
  const k = V.view.kind;
  const trackView = k === "all" || k === "group" || k === "playlist";
  const groupView = k === "artists" || k === "albums" || k === "folders";
  const empty = (k === "all" || groupView) && !lib.tracks.length && !lib.scanning;
  show("pTracks", trackView && !empty);
  show("pGroups", groupView && !empty);
  show("pQueue", k === "queue");
  show("pNow", k === "now");
  show("pSettings", k === "settings");
  show("pBrowser", k === "browser");
  show("pEmpty", empty);
  show("head", k !== "now" && k !== "browser" && !empty);
  show("search", trackView || groupView);
  show("playAll", trackView);
  show("shufAll", trackView);
  show("plMore", k === "playlist");
  show("back", k === "group" || k === "now" || k === "browser");
  if (empty) ui.setText(N.e2, cfg.folders.length ? "音乐文件夹里没有找到音频文件" : "添加一个音乐文件夹，或把文件夹 / 音频文件拖进窗口");
}

// --- navigation -----------------------------------------------------------------------------------------------------------------
export function go(kind, arg = null, opts = {}) {
  const cur = V.view;
  if ((kind === "now" || kind === "browser") && cur.kind !== kind) V.prev = cur;
  if (V.renaming) endRename(false);
  if (kind !== cur.kind || JSON.stringify(arg) !== JSON.stringify(cur.arg)) {
    if (!opts.keepQuery) { V.query = ""; ui.setText(N.search, ""); }
  }
  V.view = { kind, arg };
  syncNav();
  if (kind === "all" || kind === "group" || kind === "playlist") refreshTable(false);
  else if (kind === "artists" || kind === "albums" || kind === "folders") refreshGroups();
  else if (kind === "queue") (refreshQueue(), renderHeader(), renderPages());
  else if (kind === "settings") (refreshSettings(), renderHeader(), renderPages());
  else (renderHeader(), renderPages());
  if (kind === "now") updateCover();
  LV.setVisible(kind === "now");
  if (!opts.noSave && kind !== "now" && kind !== "browser") {
    cfg.view = { kind, arg };
    saveConfigSoon();
  }
}
export function back() {
  const k = V.view.kind;
  if (k === "group") return go(V.view.arg.from);
  if (k === "browser" && V.prev) return closeBrowser();
  const p = V.prev && V.prev.kind !== "now" && V.prev.kind !== "browser" ? V.prev : { kind: "all", arg: null };
  go(p.kind, p.arg, { keepQuery: true });
}
function syncNav() {
  const k = V.view.kind;
  const idx = NAV.findIndex((n) => n[0] === (k === "group" ? V.view.arg.from : k));
  if (idx >= 0) dg.dg_list_set_selected(N.nav, idx);
  else dg.dg_list_set_selected(N.nav, -1);
  if (k === "playlist") {
    const i = L.playlists.findIndex((p) => p.id === V.view.arg.id);
    dg.dg_list_set_selected(N.plList, i);
  } else dg.dg_list_set_selected(N.plList, -1);
}
export function initNav() {
  dg.dg_list_set_rows(N.nav, NAV.map((n) => n[1]), null, NAV.map((n) => ICON[n[2]]), null, null, 40);
}
export function refreshPlaylists() {
  const ps = L.playlists;
  if (ps.length) dg.dg_list_set_rows(N.plList, ps.map((p) => p.name), ps.map((p) => String(p.tracks.length)), ps.map(() => ICON["music-note"]), null, null, 38);
  else dg.dg_list_set_items(N.plList, [], 0);
  if (V.view.kind === "playlist") { syncNav(); renderHeader(); }
}

// --- playlists UI --------------------------------------------------------------------------------------------------------------------
export function newPlaylist(paths = []) {
  const p = L.createPlaylist(L.uniquePlaylistName("新歌单"), paths);
  go("playlist", { id: p.id });
  startRename(p);
  return p;
}
function startRename(p) {
  V.renaming = p;
  ui.setText(N.rename, p.name);
  show("title", false);
  show("rename", true);
  dg.dg_node_focus(N.rename);
}
function endRename(apply) {
  const p = V.renaming;
  V.renaming = null;
  if (p && apply) L.renamePlaylist(p, ui.getText(N.rename));
  show("rename", false);
  show("title", true);
  renderHeader();
}
export const curPlaylist = () => (V.view.kind === "playlist" ? L.playlists.find((p) => p.id === V.view.arg.id) : null);

// context menu: labels + handlers
let menuActions = [];
function openMenu(x, y, anchor, items) {
  menuActions = items.map((i) => i[1]);
  dg.dg_menu_open(window, anchor, x, y, items.map((i) => i[0]), null);
}
export function onMenu(e) {
  const fn = menuActions[e.x];
  menuActions = [];
  if (fn) fn();
}
function trackMenu(e, tracks, opts = {}) {
  if (!tracks.length) return;
  const items = [
    ["播放", () => P.playList(opts.queueFrom ?? tracks, opts.queueFrom ? opts.index : 0)],
    ["下一首播放", () => P.playNext(tracks)],
    ["添加到播放队列", () => P.enqueue(tracks)],
  ];
  items.push(["新建歌单并添加", () => newPlaylist(tracks.map((t) => t.path))]);
  for (const p of L.playlists.slice(0, 10)) items.push([`添加到「${p.name}」`, () => L.addToPlaylist(p, tracks)]);
  if (opts.removeFromPlaylist) items.push(["从此歌单移除", opts.removeFromPlaylist]);
  openMenu(e.x, e.y, null, items);
}

// --- event wiring for the views ------------------------------------------------------------------------------------------------------------
const sel = (node) => dg.dg_table_get_selected(node);
export function wireViews({ addFolder, titlebar }) {
  ui.on(N.theme, "click", () => toggleTheme(titlebar));
  // nav + playlists
  ui.on(N.nav, "list_select", (e) => {
    const r = e.item >= 0 ? e.item : e.x;
    if (NAV[r]) go(NAV[r][0]);
  });
  ui.on(N.plList, "list_select", (e) => {
    const r = e.item >= 0 ? e.item : e.x;
    const p = L.playlists[r];
    if (p) go("playlist", { id: p.id });
  });
  ui.on(N.plList, "context_click", (e) => {
    const p = L.playlists[e.item];
    if (p) openMenu(e.x, e.y, null, [["播放", () => P.playList(L.playlistTracks(p), 0)], ["重命名", () => (go("playlist", { id: p.id }), startRename(p))], ["删除歌单", () => deletePlaylist(p)]]);
  });
  ui.on(N.plAdd, "click", () => newPlaylist());
  ui.on(N.setBtn, "click", () => go("settings"));
  ui.on(N.plMore, "click", () => {
    const p = curPlaylist();
    if (p) openMenu(0, 0, N.plMore, [["重命名", () => startRename(p)], ["删除歌单", () => deletePlaylist(p)]]);
  });
  ui.on(N.back, "click", back);
  ui.on(N.rename, "submit", () => V.renaming && endRename(true));
  ui.on(N.rename, "blur", () => V.renaming && endRename(true));
  ui.on(N.bpath, "submit", () => browse(ui.getText(N.bpath)));
  // header
  ui.on(N.playAll, "click", () => P.playList(V.rows, 0));
  ui.on(N.shufAll, "click", () => P.playShuffled(V.rows));
  const doSearch = debounce(() => {
    V.query = ui.getText(N.search).trim();
    const k = V.view.kind;
    if (k === "artists" || k === "albums" || k === "folders") refreshGroups();
    else refreshTable();
  }, 120);
  ui.on(N.search, "text_changed", doSearch);
  // table
  // double-click / Enter: tbl.onSelect. context menu: header-less body events carry the row in e.item
  ui.on(tbl.list, "context_click", (e) => {
    const t = V.rows[e.item];
    if (!t) return;
    const pls = curPlaylist();
    trackMenu(e, [t], { queueFrom: V.rows, index: e.item, removeFromPlaylist: pls && (() => (L.removeFromPlaylist(pls, pls.tracks.indexOf(t.path)), refreshTable(false), refreshPlaylists())) });
  });
  ui.on(window, "window_resized", syncTableSize);
  // groups
  const openGroup = (r) => {
    const g = V.groupRows[r];
    if (g) go("group", { from: V.view.kind, key: g.key, label: g.label });
  };
  ui.on(N.groups, "list_select", (e) => e.clicks >= 1 && openGroup(e.item >= 0 ? e.item : e.x));
  dg.dg_window_add_shortcut(N.groups, "Enter", ACT_PLAY);
  ui.on(N.groups, "action", (e) => e.action_id === ACT_PLAY && openGroup(dg.dg_list_get_selected(N.groups)));
  ui.on(N.groups, "context_click", (e) => {
    const g = V.groupRows[e.item];
    if (g) trackMenu(e, g.tracks, { queueFrom: g.tracks, index: 0 });
  });
  // queue
  ui.on(N.qTable, "table_select", (e) => e.clicks >= 2 && pl.queue[e.x] && P.jumpTo(e.x));
  dg.dg_window_add_shortcut(N.qTable, "Enter", ACT_PLAY);
  ui.on(N.qTable, "action", (e) => e.action_id === ACT_PLAY && pl.queue[sel(N.qTable)] && P.jumpTo(sel(N.qTable)));
  ui.on(N.qUp, "click", () => { const r = sel(N.qTable); if (r > 0) { const j = P.move(r, -1); refreshQueue(); dg.dg_table_set_selected(N.qTable, j); } });
  ui.on(N.qDown, "click", () => { const r = sel(N.qTable); if (r >= 0) { const j = P.move(r, 1); refreshQueue(); dg.dg_table_set_selected(N.qTable, j); } });
  ui.on(N.qRemove, "click", () => { const r = sel(N.qTable); if (r >= 0) { P.removeAt(r); refreshQueue(); dg.dg_table_set_selected(N.qTable, Math.min(r, pl.queue.length - 1)); } });
  ui.on(N.qClear, "click", () => P.clearQueue());
  ui.on(N.qSave, "click", () => pl.queue.length && newPlaylist(pl.queue.map((t) => t.path)));
  ui.on(N.qTable, "context_click", (e) => {
    const t = pl.queue[e.item];
    if (t) openMenu(e.x, e.y, null, [["播放", () => P.jumpTo(e.item)], ["下一首播放", () => P.playNext([t])], ["从队列移除", () => P.removeAt(e.item)], ["新建歌单并添加", () => newPlaylist([t.path])]]);
  });
  // bar
  ui.on(N.play, "click", P.togglePause);
  ui.on(N.prev, "click", P.prev);
  ui.on(N.next, "click", () => P.next());
  ui.on(N.mode, "click", P.cycleMode);
  ui.on(N.vol, "click", P.toggleMute);
  ui.on(N.seek, "slider_changed", () => P.seekFrac(ui.getSlider(N.seek)));
  ui.on(N.vs, "slider_changed", () => P.setVolume(ui.getSlider(N.vs)));
  ui.on(N.queueBtn, "click", () => go(V.view.kind === "queue" ? "all" : "queue"));
  const toggleNow = () => (V.view.kind === "now" ? back() : go("now"));
  ui.on(N.bCover, "click", toggleNow);
  ui.on(N.lyr, "click", toggleNow);
  // settings / empty / browser
  ui.on(N.eAdd, "click", addFolder);
  ui.on(N.sAdd, "click", addFolder);
  ui.on(N.sDel, "click", () => {
    const r = dg.dg_list_get_selected(N.sFolders);
    if (r >= 0 && cfg.folders[r]) { L.setFolders(cfg.folders.filter((_, i) => i !== r)); saveConfig(); refreshSettings(); }
  });
  ui.on(N.sScan, "click", () => L.scan());
  ui.on(N.sDark, "click", () => toggleTheme(titlebar));
  ui.on(N.bup, "click", () => browse(parentOf(bPath)));
  ui.on(N.bhome, "click", () => browse(home()));
  ui.on(N.bgo, "click", () => browse(ui.getText(N.bpath)));
  ui.on(N.blist, "list_select", (e) => { const r = e.item >= 0 ? e.item : e.x; e.clicks >= 1 && bDirs[r] !== undefined && browse(join(bPath, bDirs[r])); });
  ui.on(N.bopen, "click", () => {
    const typed = ui.getText(N.bpath).trim();
    if (norm(typed) !== bPath && !browse(typed)) return;
    browserAccept();
  });
  ui.on(N.bcancel, "click", closeBrowser);
}

export function deletePlaylist(p) {
  L.deletePlaylist(p);
  if (V.view.kind === "playlist" && V.view.arg.id === p.id) go("all");
  refreshPlaylists();
}

// --- settings ---------------------------------------------------------------------------------------------------------------------------
export function refreshSettings() {
  if (cfg.folders.length) dg.dg_list_set_rows(N.sFolders, cfg.folders, cfg.folders.map((f) => (sys.isDir(f) ? "" : "找不到")), cfg.folders.map(() => ICON["folder-open"]), null, null, 40);
  else dg.dg_list_set_items(N.sFolders, [], 0);
  ui.setText(N.sScanInfo, lib.scanning ? scanText().replace(/^\s+·\s+/, "") : `${lib.tracks.length} 首歌曲`);
  ui.setText(N.sPaths, "配置：" + cfgDirText());
}
let cfgDirText = () => "";
export const setCfgDirText = (f) => (cfgDirText = f);

// --- folder browser (fallback when no native dialog) ---------------------------------------------------------------------------------------
export let binfoText = "", bPath = "", bDirs = [];
export const isBrowserOpen = () => V.view.kind === "browser";
export function browse(path) {
  path = norm(path.trim() || home());
  const entries = sys.isDir(path) ? sys.readdir(path) : null;
  if (!entries) return (ui.setText(N.binfo, `无法打开 ${path}`), false);
  bPath = path;
  bDirs = entries.filter((e) => e.dir && !e.name.startsWith(".")).map((e) => e.name).sort((a, b) => cmp(a, b));
  const n = entries.filter((e) => !e.dir && isAudio(e.name)).length;
  ui.setText(N.bpath, path);
  binfoText = `此文件夹有 ${n} 个音频文件 · ${bDirs.length} 个子文件夹 · 子文件夹也会被扫描`;
  ui.setText(N.binfo, binfoText);
  if (bDirs.length) dg.dg_list_set_rows(N.blist, bDirs, null, bDirs.map(() => ICON["folder-open"]), null, null, 40);
  else dg.dg_list_set_items(N.blist, [], 0);
  return true;
}
export function openBrowser() {
  go("browser", null, { noSave: true });
  browse(cfg.folders.length && sys.isDir(cfg.folders[cfg.folders.length - 1]) ? parentOf(cfg.folders[cfg.folders.length - 1]) : home());
}
export function closeBrowser() {
  const p = V.prev && V.prev.kind !== "browser" ? V.prev : { kind: "settings", arg: null };
  go(p.kind, p.arg, { keepQuery: true });
}
export function browserAccept() {
  addLibraryFolder(bPath);
  closeBrowser();
}
export function addLibraryFolder(dir) {
  dir = norm(dir.trim());
  if (!sys.isDir(dir)) return false;
  if (cfg.folders.includes(dir)) return (L.scan(), true);
  // a parent folder swallows children that are already listed
  const kept = cfg.folders.filter((f) => !f.startsWith(dir + "/"));
  L.setFolders([...kept, dir]);
  saveConfig();
  return true;
}
export { FORCE_FALLBACK };
export const tableList = () => tbl.list;
export const viewKeyOf = () => viewKey();
export const windowOf = () => window;
