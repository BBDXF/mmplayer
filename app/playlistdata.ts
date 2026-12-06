// User playlists (configDir/playlists.json: [{id,name,tracks:[path]}]); data only, notifies through onPlaylists.
import type { Playlist, Track } from "./model.js";
import { debounce } from "./util.js";
import { configDir, readJson, writeJson } from "./config.js";
import { ensureTrack } from "./library.js";

const plPath = () => configDir() + "/playlists.json";
export const playlists = readJson<Playlist[]>(plPath(), []).filter((p) => p && typeof p.name === "string" && Array.isArray(p.tracks));
const plListeners = new Set<() => void>();
export const onPlaylists = (fn: () => void) => plListeners.add(fn);
const savePl = debounce(() => writeJson(plPath(), playlists, true), 300);
const plChanged = () => (savePl(), plListeners.forEach((f) => f()));
export const flushPlaylists = () => savePl.flush();
let nextId = playlists.reduce((m, p) => Math.max(m, p.id ?? 0), 0) + 1;
export function createPlaylist(name: string, paths: string[] = []) {
  const p: Playlist = { id: nextId++, name: name.trim() || "新建歌单", tracks: paths.slice() };
  playlists.push(p);
  plChanged();
  return p;
}
export const renamePlaylist = (p: Playlist, name: string) => name.trim() && ((p.name = name.trim()), plChanged());
export const deletePlaylist = (p: Playlist) => (playlists.splice(playlists.indexOf(p), 1), plChanged());
export function addToPlaylist(p: Playlist, tracks: Track[]) {
  const have = new Set(p.tracks);
  let n = 0;
  for (const t of tracks) if (!have.has(t.path)) (p.tracks.push(t.path), have.add(t.path), n++);
  if (n) plChanged();
  return n;
}
export const removeFromPlaylist = (p: Playlist, idx: number) => (p.tracks.splice(idx, 1), plChanged());
export function movePlaylistTrack(p: Playlist, i: number, d: number) {
  const j = i + d;
  if (i < 0 || j < 0 || i >= p.tracks.length || j >= p.tracks.length) return i;
  [p.tracks[i], p.tracks[j]] = [p.tracks[j], p.tracks[i]];
  plChanged();
  return j;
}
export const playlistTracks = (p: Playlist) => p.tracks.map(ensureTrack);
export const uniquePlaylistName = (base0: string) => {
  let n = base0, i = 2;
  while (playlists.some((p) => p.name === n)) n = `${base0} ${i++}`;
  return n;
};
