// Music library: folder scan (incremental, time-sliced), tag cache, groups, user playlists.
import * as sys from "sys";
import * as tags from "tags";
import { norm, base, stem, join, isAudio, cmp, dbg, debounce } from "./util.js";
import { cfg, cacheDir, configDir, readJson, writeJson } from "./config.js";

export const lib = {
  tracks: [], // Track[] in scan order
  byPath: new Map(),
  scanning: false,
  phase: "", // "walk" | "tags" | ""
  done: 0, total: 0,
  version: 0, // bumps whenever tracks/tags change (views cache on it)
};
const listeners = new Set<any>();
export const onLibrary = (fn) => (listeners.add(fn), () => listeners.delete(fn));
let notifyT: any = null;
function notify(now = false) {
  lib.version++;
  if (now) return void listeners.forEach((f) => f());
  if (notifyT !== null) return;
  notifyT = setTimeout(() => ((notifyT = null), listeners.forEach((f) => f())), 250);
}

const UNKNOWN_ARTIST = "未知歌手", UNKNOWN_ALBUM = "未知专辑";

// --- tracks ---------------------------------------------------------------------------------------
// Track: {path, root, rel (dir below root), title, artist, album, albumArtist, track, year, dur, hasCover, mtime, size, tagged, hay}
function fromFilename(t) {
  const name = stem(base(t.path));
  const m = /^(.+?)\s+[-－–—]\s+(.+)$/.exec(name);
  if (m) {
    t.fnArtist = m[1].trim();
    t.fnTitle = m[2].trim();
  } else {
    t.fnArtist = "";
    t.fnTitle = name;
  }
}
function finish(t) {
  t.title = t.tTitle || t.fnTitle;
  t.artist = t.tArtist || t.fnArtist || UNKNOWN_ARTIST;
  t.album = t.tAlbum || UNKNOWN_ALBUM;
  t.trackNo = parseInt(t.tTrack, 10) || 0;
  t.hay = (t.title + " " + t.artist + " " + t.album + " " + base(t.path)).toLowerCase();
  return t;
}
function applyTags(t, r) {
  t.tTitle = r.title ?? "";
  t.tArtist = r.artist || r.albumArtist || "";
  t.tAlbum = r.album ?? "";
  t.albumArtist = r.albumArtist ?? "";
  t.tTrack = r.track ?? "";
  t.year = r.year ?? "";
  t.dur = r.duration || 0;
  t.hasCover = !!r.hasCover;
  t.tagged = true;
  return finish(t);
}
function newTrack(path, root, rel, size, mtime) {
  const t = { path, root, rel, size, mtime, tTitle: "", tArtist: "", tAlbum: "", tTrack: "", albumArtist: "", year: "", dur: 0, hasCover: false, tagged: false };
  fromFilename(t);
  return finish(t);
}

// --- tag cache: cacheDir/library.json  {v, t: {path: [mtime,size,title,artist,album,albumArtist,track,year,dur,cover]}} --
const cachePath = () => cacheDir() + "/library.json";
let cache = { v: 1, t: {} };
const saveCache = debounce(() => {
  const t = {};
  for (const x of lib.tracks) if (x.tagged) t[x.path] = [x.mtime, x.size, x.tTitle, x.tArtist, x.tAlbum, x.albumArtist, x.tTrack, x.year, x.dur, x.hasCover ? 1 : 0];
  cache = { v: 1, t };
  writeJson(cachePath(), cache);
}, 500);
const fromCache = (t, c) => {
  t.tTitle = c[2]; t.tArtist = c[3]; t.tAlbum = c[4]; t.albumArtist = c[5]; t.tTrack = c[6]; t.year = c[7]; t.dur = c[8]; t.hasCover = c[9] === 1; t.tagged = true;
  return finish(t);
};
const rootOf = (path) => {
  let best = "";
  for (const r of cfg.folders) if ((path === r || path.startsWith(r + "/")) && r.length > best.length) best = r;
  return best;
};
const relOf = (path, root) => {
  const d = path.slice(0, path.lastIndexOf("/"));
  return root && d.length > root.length ? d.slice(root.length + 1) : "";
};

// Show the cached library immediately (no disk walk); scan() then verifies it.
export function loadCached() {
  cache = readJson(cachePath(), { v: 1, t: {} });
  if (cache.v !== 1 || !cache.t) cache = { v: 1, t: {} };
  const out = [];
  for (const p of Object.keys(cache.t)) {
    const root = rootOf(p);
    if (!root) continue;
    const c = cache.t[p];
    out.push(fromCache(newTrack(p, root, relOf(p, root), c[1], c[0]), c));
  }
  out.sort((a, b) => (a.path < b.path ? -1 : 1));
  setTracks(out);
  notify(true);
  return out.length;
}
function setTracks(arr) {
  const byPath = new Map();
  // keep object identity of tracks already known (queue/playlists hold them)
  lib.tracks = arr.map((t) => {
    const old = lib.byPath.get(t.path);
    if (old && old.mtime === t.mtime && old.size === t.size) {
      old.root = t.root; old.rel = t.rel;
      byPath.set(t.path, old);
      return old;
    }
    byPath.set(t.path, t);
    return t;
  });
  for (const [p, t] of lib.byPath) if (!byPath.has(p) && t.adhoc) byPath.set(p, t);
  lib.byPath = byPath;
}

// Track for any path (queue restore, dropped file): library entry, or a one-off with tags read right away.
export function ensureTrack(path) {
  path = norm(path);
  let t = lib.byPath.get(path);
  if (t) return t;
  const root = rootOf(path);
  t = newTrack(path, root, relOf(path, root), 0, 0);
  const r = tags.read(path, false);
  if (r) applyTags(t, r);
  t.adhoc = true;
  lib.byPath.set(path, t);
  return t;
}

// --- scan ---------------------------------------------------------------------------------------------
let token = 0;
const slice = (fn) => setTimeout(fn, 0);
export function scan(roots = cfg.folders) {
  const my = ++token;
  roots = roots.filter((r) => sys.isDir(r));
  lib.scanning = true;
  lib.phase = "walk";
  lib.done = lib.total = 0;
  const stack = roots.slice().reverse().map((r) => ({ dir: r, root: r, rel: "" }));
  const found = [];
  const walk = () => {
    if (my !== token) return;
    const t0 = Date.now();
    while (stack.length && Date.now() - t0 < 8) {
      const d = stack.pop();
      const ents = sys.readdir(d.dir);
      if (!ents) continue;
      const subs = [];
      for (const e of ents) {
        if (e.name.startsWith(".")) continue;
        if (e.dir) subs.push({ dir: join(d.dir, e.name), root: d.root, rel: d.rel ? d.rel + "/" + e.name : e.name });
        else if (isAudio(e.name)) found.push({ path: join(d.dir, e.name), root: d.root, rel: d.rel, size: e.size, mtime: e.mtime });
      }
      for (let i = subs.length - 1; i >= 0; i--) stack.push(subs[i]);
    }
    lib.total = found.length;
    if (stack.length) return void slice(walk);
    // walk done: build the track list (cache hits are complete, misses use the file name until tagged)
    const todo = [];
    const arr = found.map((f) => {
      const c = cache.t[f.path];
      const t = newTrack(f.path, f.root, f.rel, f.size, f.mtime);
      if (c && c[0] === f.mtime && c[1] === f.size) fromCache(t, c);
      else todo.push(t);
      return t;
    });
    setTracks(arr);
    // tracks that kept identity but changed on disk must be re-read
    for (let i = 0; i < arr.length; i++) {
      const t = lib.tracks[i];
      if (t !== arr[i] && !t.tagged) todo.push(t);
    }
    lib.phase = "tags";
    lib.total = todo.length;
    lib.done = 0;
    let idx = 0, changed = 0;
    notify(true);
    const tagStep = () => {
      if (my !== token) return;
      const t1 = Date.now();
      while (idx < todo.length && Date.now() - t1 < 10) {
        const t = todo[idx++];
        const r = tags.read(t.path, false);
        if (r) applyTags(t, r);
        else t.tagged = true;
        lib.done = idx;
        changed++;
      }
      if (idx < todo.length) {
        if (changed) notify();
        return void slice(tagStep);
      }
      lib.scanning = false;
      lib.phase = "";
      const removed = Object.keys(cache.t).length;
      notify(true);
      if (todo.length || removed !== lib.tracks.length) saveCache();
      dbg(`scan done: ${lib.tracks.length} tracks, ${todo.length} tagged`);
    };
    tagStep();
  };
  walk();
}
export const cancelScan = () => {
  token++;
  lib.scanning = false;
  lib.phase = "";
};
export function setFolders(list) {
  cfg.folders = list;
  setTracks(lib.tracks.filter((t) => rootOf(t.path)));
  for (const t of lib.tracks) {
    t.root = rootOf(t.path);
    t.rel = relOf(t.path, t.root);
  }
  notify(true);
  scan();
}

// --- groups (artists / albums / folders) ------------------------------------------------------------------
const groupCache = {};
function groupBy(kind, keyOf, labelOf) {
  const c = groupCache[kind];
  if (c && c.v === lib.version) return c.list;
  const m = new Map();
  for (const t of lib.tracks) {
    const k = keyOf(t);
    let g = m.get(k);
    if (!g) m.set(k, (g = { key: k, label: labelOf(t, k), tracks: [], dur: 0 }));
    g.tracks.push(t);
    g.dur += t.dur;
  }
  const list = [...m.values()].sort((a, b) => cmp(a.label, b.label));
  groupCache[kind] = { v: lib.version, list };
  return list;
}
export const artists = () => groupBy("artist", (t) => t.artist, (t) => t.artist);
export const albums = () =>
  groupBy("album", (t) => t.album + "\u0001" + (t.album === UNKNOWN_ALBUM ? "" : t.albumArtist || ""), (t) => t.album).map((g) => {
    g.sub = [...new Set(g.tracks.map((t) => t.albumArtist || t.artist))].slice(0, 2).join(" / ");
    g.tracks.sort((a, b) => a.trackNo - b.trackNo || (a.path < b.path ? -1 : 1));
    return g;
  });
export const folders = () => groupBy("folder", (t) => t.root + "\u0001" + t.rel, (t) => (t.rel ? t.rel : base(t.root) || t.root));
export function groupsOf(kind) {
  return kind === "artists" ? artists() : kind === "albums" ? albums() : folders();
}
export const UNKNOWN = { artist: UNKNOWN_ARTIST, album: UNKNOWN_ALBUM };

// --- search ----------------------------------------------------------------------------------------------
// every whitespace-separated word must occur in title/artist/album/file name; a word that does not occur
// literally still matches if its letters appear in order inside the title or artist (loose "fuzzy").
const subseq = (needle, hay) => {
  let i = 0;
  for (let j = 0; j < hay.length && i < needle.length; j++) if (hay[j] === needle[i]) i++;
  return i === needle.length;
};
export function filterTracks(tracks, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return tracks;
  return tracks.filter((t) => words.every((w) => t.hay.includes(w) || (w.length >= 2 && (subseq(w, t.title.toLowerCase()) || subseq(w, t.artist.toLowerCase())))));
}

// --- playlists (configDir/playlists.json: [{id,name,tracks:[path]}]) -------------------------------------------
const plPath = () => configDir() + "/playlists.json";
export const playlists = readJson(plPath(), []).filter((p) => p && typeof p.name === "string" && Array.isArray(p.tracks));
const plListeners = new Set<any>();
export const onPlaylists = (fn) => plListeners.add(fn);
const savePl = debounce(() => writeJson(plPath(), playlists, true), 300);
const plChanged = () => (savePl(), plListeners.forEach((f) => f()));
export const flushPlaylists = () => savePl.flush();
let nextId = playlists.reduce((m, p) => Math.max(m, p.id ?? 0), 0) + 1;
export function createPlaylist(name, paths = []) {
  const p = { id: nextId++, name: name.trim() || "新建歌单", tracks: paths.slice() };
  playlists.push(p);
  plChanged();
  return p;
}
export const renamePlaylist = (p, name) => name.trim() && ((p.name = name.trim()), plChanged());
export const deletePlaylist = (p) => (playlists.splice(playlists.indexOf(p), 1), plChanged());
export function addToPlaylist(p, tracks) {
  const have = new Set(p.tracks);
  let n = 0;
  for (const t of tracks) if (!have.has(t.path)) (p.tracks.push(t.path), have.add(t.path), n++);
  if (n) plChanged();
  return n;
}
export const removeFromPlaylist = (p, idx) => (p.tracks.splice(idx, 1), plChanged());
export function movePlaylistTrack(p, i, d) {
  const j = i + d;
  if (i < 0 || j < 0 || i >= p.tracks.length || j >= p.tracks.length) return i;
  [p.tracks[i], p.tracks[j]] = [p.tracks[j], p.tracks[i]];
  plChanged();
  return j;
}
export const playlistTracks = (p) => p.tracks.map(ensureTrack);
export const uniquePlaylistName = (base0) => {
  let n = base0, i = 2;
  while (playlists.some((p) => p.name === n)) n = `${base0} ${i++}`;
  return n;
};
