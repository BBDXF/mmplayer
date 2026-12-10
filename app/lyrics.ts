// Lyrics: find (.lrc next to the file / embedded tag), decode (UTF-8 / UTF-16 BOM / GBK) and parse LRC.
import * as sys from "sys";
import * as tags from "tags";
import type { Track, Lyrics, LyricLine, FoundLyrics } from "./model.js";
import { stem, parentOf, base } from "./util.js";
import { cachedText, manualText } from "./lyricsrc.js";

// Parse LRC text -> { synced, lines: [{ t (sec), text, tr? }] }.
//  - several [mm:ss.xx] stamps on one line, [offset:ms] tag, <mm:ss.xx> word stamps stripped,
//  - consecutive entries with the same timestamp: the 2nd is the translation shown under the 1st.
export function parseLrc(raw: unknown): Lyrics {
  const text = String(raw ?? "").replace(/^\uFEFF/, "");
  const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  let offset = 0;
  const timed: { t: number; text: string; o: number }[] = [];
  const plain: string[] = [];
  let order = 0;
  for (const line of text.split(/\r\n|\n|\r/)) {
    const l = line.trim();
    if (!l) continue;
    const meta = /^\[([A-Za-z#]+)\s*:(.*)\]$/.exec(l);
    if (meta) {
      if (meta[1].toLowerCase() === "offset") offset = parseInt(meta[2], 10) || 0;
      continue;
    }
    const stamps: number[] = [];
    STAMP.lastIndex = 0;
    let m: RegExpExecArray | null, end = 0;
    while ((m = STAMP.exec(l)) !== null && m.index === end) {
      const frac = m[3] ? parseInt(m[3], 10) / Math.pow(10, m[3].length) : 0;
      stamps.push(parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac);
      end = STAMP.lastIndex;
    }
    const body = l.slice(end).replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, "").trim();
    if (!stamps.length) {
      if (!/^\[.*\]$/.test(l)) plain.push(l);
      continue;
    }
    for (const t of stamps) timed.push({ t, text: body, o: order++ });
  }
  if (!timed.length) return { synced: false, lines: plain.map((t) => ({ t: 0, text: t })) };
  timed.sort((a, b) => a.t - b.t || a.o - b.o);
  const lines: LyricLine[] = [];
  for (const e of timed) {
    const t = Math.max(0, e.t - offset / 1000);
    const prev = lines[lines.length - 1];
    if (prev && Math.abs(prev.t - t) < 0.001 && prev.text !== "" && e.text !== "") prev.tr = prev.tr ? prev.tr + " " + e.text : e.text;
    else lines.push({ t, text: e.text });
  }
  return { synced: true, lines };
}

const decode = (bytes: ArrayBuffer | null | undefined) => (bytes && bytes.byteLength ? tags.decodeText(bytes) : "");

// Lyrics for a track: { src: "lrc" | "embedded", synced, lines } or null.
const cache = new Map<string, FoundLyrics | null>();
export const clearLyricsCache = () => cache.clear();
export const dropLyrics = (path: string) => cache.delete(path);
export function loadLyrics(t: Track | null): FoundLyrics | null {
  if (!t) return null;
  if (cache.has(t.path)) return cache.get(t.path)!;
  const res = find(t);
  cache.set(t.path, res);
  if (cache.size > 30) cache.delete(cache.keys().next().value!);
  return res;
}
function find(t: Track): FoundLyrics | null {
  if (t.online) { // no local files: only the cached plugin lyric
    const c = t.online.song?.live === true ? "" : cachedText(t);
    const r = c ? parseLrc(c) : null;
    return r && r.lines.length ? { src: "plugin", ...r } : null;
  }
  const m = manualText(t); // the user's manual pick beats everything else
  if (m) { const r = parseLrc(m); if (r.lines.length) return { src: "plugin", ...r }; }
  const dir = parentOf(t.path);
  const cands = [stem(t.path) + ".lrc", stem(t.path) + ".LRC"];
  if (t.artist && t.title) cands.push(`${dir}/${t.artist} - ${t.title}.lrc`);
  for (const f of cands) {
    if (!sys.exists(f)) continue;
    const txt = decode(sys.readBytes(f));
    const r = parseLrc(txt);
    if (r.lines.length) return { src: "lrc", ...r };
  }
  let emb: { lyrics?: string } | null = null;
  try { emb = tags.read(t.path, false, true); } catch (e) { emb = null; }
  if (emb && emb.lyrics) {
    const r = parseLrc(emb.lyrics);
    if (r.lines.length) return { src: "embedded", ...r };
  }
  const c = cachedText(t); // lyrics fetched earlier from the lyrics plugins
  if (c) {
    const r = parseLrc(c);
    if (r.lines.length) return { src: "plugin", ...r };
  }
  return null;
}

// index of the line playing at `sec` (-1 before the first line)
export function lineAt(lines: LyricLine[], sec: number) {
  let lo = 0, hi = lines.length - 1, r = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= sec + 0.05) { r = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return r;
}
