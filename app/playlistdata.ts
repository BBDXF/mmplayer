// User playlists (configDir/playlists.json: [{id,name,tracks:[path]}]); data only, notifies through onPlaylists.
import type { Playlist, Track } from "./model.js";
import { debounce } from "./util.js";
import { configDir, readJson, writeJson } from "./config.js";
import { playlists as pls } from "./store.js";
import { ensureTrack } from "./library.js";
import { loadOnlineMap, onlineMapOf, onlineTrack } from "./online.js";

const plPath = () => configDir() + "/playlists.json";
export const playlists = pls;
// file: a bare array (no online tracks) or {playlists, online: {key: {plugin, song}}} (online side map, only referenced entries)
const doc = readJson<any>(plPath(), []);
loadOnlineMap(Array.isArray(doc) ? undefined : doc?.online);
playlists.set((Array.isArray(doc) ? doc : doc?.playlists ?? []).filter((p: Playlist) => p && typeof p.name === "string" && Array.isArray(p.tracks)));
const saveDoc = () => {
  const all = playlists.peek();
  const online = onlineMapOf(all.flatMap((p) => p.tracks));
  return online ? { playlists: all, online } : all;
};
const savePl = debounce(() => writeJson(plPath(), saveDoc(), true), 300);
/** edit the playlists in place, then notify + save */
const edit = <R>(fn: (all: Playlist[]) => R): R => { const r = playlists.mutate(fn); savePl(); return r; };
export const flushPlaylists = () => savePl.flush();
let nextId = playlists.peek().reduce((m, p) => Math.max(m, p.id ?? 0), 0) + 1;
export function createPlaylist(name: string, paths: string[] = []) {
  const p: Playlist = { id: nextId++, name: name.trim() || "新建歌单", tracks: paths.slice() };
  edit((all) => all.push(p));
  return p;
}
export const renamePlaylist = (p: Playlist, name: string) => name.trim() && edit(() => (p.name = name.trim()));
export const deletePlaylist = (p: Playlist) => edit((all) => all.splice(all.indexOf(p), 1));
export function addToPlaylist(p: Playlist, tracks: Track[]) {
  const have = new Set(p.tracks);
  const add = tracks.filter((t) => !have.has(t.path) && have.add(t.path));
  if (add.length) edit(() => p.tracks.push(...add.map((t) => t.path)));
  return add.length;
}
export const removeFromPlaylist = (p: Playlist, idx: number) => edit(() => p.tracks.splice(idx, 1));
export function movePlaylistTrack(p: Playlist, i: number, d: number) {
  const j = i + d;
  if (i < 0 || j < 0 || i >= p.tracks.length || j >= p.tracks.length) return i;
  edit(() => ([p.tracks[i], p.tracks[j]] = [p.tracks[j], p.tracks[i]]));
  return j;
}
export const playlistTracks = (p: Playlist) => p.tracks.map(ensureTrack);
export const uniquePlaylistName = (base0: string) => {
  let n = base0, i = 2;
  while (playlists.peek().some((p) => p.name === n)) n = `${base0} ${i++}`;
  return n;
};
/** add online songs (from music plugin `pluginId`) to a user playlist; dedupes by key, returns the number added */
export const addOnlineToPlaylist = (p: Playlist, songs: any[], pluginId: string) => addToPlaylist(p, songs.map((s) => onlineTrack(pluginId, s)));
