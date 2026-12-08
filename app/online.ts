// Online songs from music plugins as first-class Tracks. Key = `online:<pluginId>:<songId>` (never a real path).
// The media URL is never stored: player.ts resolves it through the plugin at play time.
import type { OnlineMap, Track } from "./model.js";

export const ONLINE_PREFIX = "online:";
export const isOnline = (t: Track | null | undefined): boolean => !!(t && t.online);
export const isOnlineKey = (k: string) => k.startsWith(ONLINE_PREFIX);
export const keyOf = (pluginId: string, song: any) => ONLINE_PREFIX + pluginId + ":" + String(song?.id ?? "");

const reg = new Map<string, Track>(); // key -> Track (same key = same song, identity kept so queue / playlists share it)

/** build a Track from a plugin song (not registered) */
export function trackFromSong(pluginId: string, song: any): Track {
  const title = String(song?.title ?? "").trim() || String(song?.id ?? "");
  const artist = String(song?.artist ?? "").trim() || "未知歌手";
  const album = String(song?.album ?? "").trim() || "未知专辑";
  const ms = Number(song?.duration) || 0;
  const path = keyOf(pluginId, song);
  return {
    path, root: "", rel: "", size: 0, mtime: 0, title, artist, album, albumArtist: "", trackNo: 0, year: "",
    dur: song?.live === true ? 0 : ms > 0 ? ms / 1000 : 0, hasCover: false, tagged: true,
    hay: (title + " " + artist + " " + album + " " + path).toLowerCase(),
    tTitle: title, tArtist: artist, tAlbum: album, tTrack: "", fnArtist: "", fnTitle: title,
    adhoc: true, online: { plugin: pluginId, song },
  };
}
/** the shared Track for a song (created on first use) */
export function onlineTrack(pluginId: string, song: any): Track {
  const k = keyOf(pluginId, song);
  let t = reg.get(k);
  if (!t) reg.set(k, (t = trackFromSong(pluginId, song)));
  return t;
}
/** side map entries for the keys that are online tracks */
export function onlineMapOf(keys: Iterable<string>): OnlineMap | undefined {
  let m: OnlineMap | undefined;
  for (const k of keys) {
    const t = reg.get(k);
    if (t && t.online) (m ??= {})[k] = { plugin: t.online.plugin, song: t.online.song };
  }
  return m;
}
/** register the entries of a persisted side map */
export function loadOnlineMap(m: OnlineMap | undefined) {
  if (!m || typeof m !== "object") return;
  for (const k of Object.keys(m)) {
    const e = m[k];
    if (isOnlineKey(k) && e && typeof e.plugin === "string" && e.song && typeof e.song === "object" && !reg.has(k)) reg.set(k, trackFromSong(e.plugin, e.song));
  }
}
/** Track for a persisted online key; unknown keys (map entry lost) become a stub that fails to play with a clear error */
export function ensureOnline(key: string): Track {
  let t = reg.get(key);
  if (!t) {
    const rest = key.slice(ONLINE_PREFIX.length), i = rest.indexOf(":");
    t = trackFromSong(i < 0 ? "?" : rest.slice(0, i), { id: i < 0 ? rest : rest.slice(i + 1), title: key });
    t.path = key;
    reg.set(key, t);
  }
  return t;
}
