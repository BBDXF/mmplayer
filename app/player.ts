// Playback (libmpv) + play queue + play modes + persisted playback state.
import * as ui from "drawgui";
import * as mpv from "mpv";
import { dbg, DEBUG, base, shuffleInPlace } from "./util.js";
import type { PlayerState, PlayMode, Track } from "./model.js";
import { cfg, saveConfigSoon, loadQueue, saveQueueSoon, saveConfig, saveQueue } from "./config.js";
import { ensureTrack } from "./library.js";
import * as S from "./store.js";
import { batch } from "drawgui/reactive";

export const MODES: PlayMode[] = ["seq", "loop", "one", "shuffle"];
export const MODE_NAME: Record<PlayMode, string> = { seq: "顺序播放", loop: "列表循环", one: "单曲循环", shuffle: "随机播放" };

// `pl` is a facade: scalar fields are backed by signals (S.*), so reads inside effects / JSX getters track them.
// queue edits are in place; every edit calls touchQueue() (S.queueRev).
S.mode.set(MODES.includes(cfg.mode) ? cfg.mode : "seq");
S.volume.set(cfg.volume ?? 100);
S.muted.set(!!cfg.muted);
const plPlain = {
  orig: null as Track[] | null, // queue order before shuffle (restored when leaving shuffle)
  errors: 0,
  startAt: 0, // restore position applied on the first play after a restart
};
export const pl = plPlain as unknown as PlayerState;
const sigs: Record<string, S.Sig> = { cur: S.cur, paused: S.paused, loaded: S.loaded, pos: S.pos, duration: S.duration, volume: S.volume, muted: S.muted, mode: S.mode, error: S.error, queue: S.queue };
for (const k of Object.keys(sigs)) {
  const sg = sigs[k];
  Object.defineProperty(pl, k, {
    enumerable: true,
    get: () => (k === "queue" ? (S.queueRev(), sg()) : sg()),
    set: (v) => { if (k === "queue") S.queueRev.update((n) => n + 1); sg.set(v); },
  });
}
const touchQueue = () => S.queueRev.update((n) => n + 1);
const touchTrack = () => S.trackRev.update((n) => n + 1);
export const current = () => pl.queue[pl.cur] ?? null;

let lastMpvError = "";
export function init() {
  const ao = ui.env("MMPLAYER_AO"); // e.g. "null" for headless runs
  mpv.create(ao ? { ao } : {});
  mpv.setProperty("volume", pl.volume);
  mpv.setProperty("mute", pl.muted);
  mpv.onEvent(onMpv);
  for (const p of ["time-pos", "duration", "pause"]) mpv.observe(p);
}

function onMpv(e: any) {
  if (e.event === "log") {
    if (DEBUG) console.log(`mpv[${e.prefix}] ${e.level}: ${e.text.trimEnd()}`);
    if (e.level === "error" || e.level === "fatal") lastMpvError = e.text.trim();
    return;
  }
  if (e.event === "property-change") {
    if (e.name === "time-pos" && e.value !== null) {
      pl.pos = e.value;
      posSaveTick();
    } else if (e.name === "duration" && e.value !== null) {
      pl.duration = e.value;
      const t = current();
      if (t && !t.dur) t.dur = e.value;
    } else if (e.name === "pause") {
      pl.paused = e.value === true;
    }
  } else if (e.event === "end-file" && e.reason === "eof") {
    onEnded();
  } else if (e.event === "end-file" && e.reason === "error") {
    const t = current();
    pl.error = "无法播放 " + (t ? t.title : "") + "：" + (e.error ?? "error") + (lastMpvError ? " (" + lastMpvError + ")" : "");
    pl.errors++;
    pl.loaded = false;
    if (pl.errors < 3 && pl.cur + 1 < pl.queue.length) setTimeout(() => next(true), 300); // skip broken files, but not forever
  }
}

function onEnded() {
  pl.errors = 0;
  if (pl.mode === "one") return playIndex(pl.cur);
  if (pl.cur + 1 < pl.queue.length) return playIndex(pl.cur + 1);
  if (pl.mode === "loop" || pl.mode === "shuffle") {
    if (pl.mode === "shuffle" && pl.queue.length > 1) reshuffle(false);
    return playIndex(0);
  }
  pl.paused = true;
  pl.loaded = false;
  pl.pos = 0;
}

// --- playing --------------------------------------------------------------------------------------------
function playIndex0(i: number, startAt = 0) {
  if (i < 0 || i >= pl.queue.length) return;
  pl.cur = i;
  pl.pos = startAt;
  pl.duration = pl.queue[i].dur || 0;
  pl.error = "";
  lastMpvError = "";
  const t = pl.queue[i];
  dbg("loadfile " + t.path);
  try {
    mpv.command(startAt > 0 ? ["loadfile", t.path, "replace", "-1", "start=" + startAt] : ["loadfile", t.path]);
    mpv.setProperty("pause", false);
    pl.paused = false; // the pause observer does not fire when mpv's property did not change
    pl.loaded = true;
  } catch (err) {
    pl.error = "无法播放 " + t.title + "：" + (err as Error).message;
  }
  touchTrack();
  persist();
}

// Replace the queue with `tracks` and start at `index` (shuffle mode: starts there, rest shuffled).
export function playList(tracks: Track[], index = 0) {
  if (!tracks.length) return;
  const first = tracks[index];
  pl.orig = null;
  pl.queue = tracks.slice();
  if (pl.mode === "shuffle") {
    pl.orig = tracks.slice();
    shuffleKeep(first);
    index = 0;
  }
  touchQueue();
  playIndex(index);
}
export function playShuffled(tracks: Track[]) {
  if (!tracks.length) return;
  setMode("shuffle");
  playList(tracks, Math.floor(Math.random() * tracks.length));
}
function shuffleKeep(first: Track | null) {
  const rest = pl.queue.filter((t) => t !== first);
  shuffleInPlace(rest);
  pl.queue = first ? [first, ...rest] : rest;
  pl.cur = first ? 0 : pl.cur;
}
function reshuffle(keepCurrent: boolean) {
  const t = current();
  if (keepCurrent && t) shuffleKeep(t);
  else {
    shuffleInPlace(pl.queue);
    pl.cur = -1;
  }
  touchQueue();
}

export function togglePause() {
  if (pl.cur < 0) return pl.queue.length ? playIndex(0) : undefined;
  if (!pl.loaded) return playIndex(pl.cur, pl.startAt || (pl.pos > 1 ? pl.pos : 0)), (pl.startAt = 0);
  mpv.setProperty("pause", !pl.paused);
}
export function next(auto = false) {
  if (!pl.queue.length) return;
  if (pl.cur + 1 < pl.queue.length) return playIndex(pl.cur + 1);
  if (pl.mode === "loop" || pl.mode === "shuffle" || pl.mode === "one") {
    if (pl.mode === "shuffle" && pl.queue.length > 1) reshuffle(false);
    return playIndex(0);
  }
}
export function prev() {
  if (!pl.queue.length) return;
  if (pl.pos > 3 && pl.loaded) return seekTo(0);
  playIndex(pl.cur > 0 ? pl.cur - 1 : pl.mode === "seq" ? 0 : pl.queue.length - 1);
}
export function seekTo(sec: number) {
  sec = Math.max(0, sec);
  if (!pl.loaded) {
    pl.startAt = sec;
    pl.pos = sec;
    return;
  }
  mpv.command(["seek", String(sec), "absolute"]);
}
export const seekFrac = (f: number) => pl.duration > 0 && seekTo(f * pl.duration);
export function setVolume(frac: number) {
  pl.volume = Math.round(Math.max(0, Math.min(1, frac)) * 100);
  mpv.setProperty("volume", pl.volume);
  cfg.volume = pl.volume;
  saveConfigSoon();
}
export function toggleMute() {
  pl.muted = !pl.muted;
  mpv.setProperty("mute", pl.muted);
  cfg.muted = pl.muted;
  saveConfigSoon();
}

// --- modes ---------------------------------------------------------------------------------------------------
function setMode0(m: PlayMode) {
  if (m === pl.mode) return;
  const was = pl.mode;
  pl.mode = m;
  if (m === "shuffle") {
    pl.orig = pl.queue.slice();
    if (pl.queue.length > 1) shuffleKeep(current());
  } else if (was === "shuffle" && pl.orig) {
    const cur = current();
    const set = new Set(pl.queue);
    const keep = pl.orig.filter((t) => set.has(t));
    for (const t of pl.queue) if (!keep.includes(t)) keep.push(t); // tracks added while shuffled
    pl.queue = keep;
    pl.cur = cur ? keep.indexOf(cur) : -1;
    pl.orig = null;
  }
  cfg.mode = m;
  saveConfigSoon();
  persist();
  touchQueue();
}
export const cycleMode = () => setMode(MODES[(MODES.indexOf(pl.mode) + 1) % MODES.length]);

// --- queue editing ---------------------------------------------------------------------------------------------
const changed = () => (persist(), touchQueue());
export function enqueue(tracks: Track[]) {
  if (!tracks.length) return;
  pl.queue.push(...tracks);
  if (pl.orig) pl.orig.push(...tracks);
  if (pl.cur < 0) pl.cur = 0;
  changed();
}
export function playNext(tracks: Track[]) {
  if (!tracks.length) return;
  if (!pl.queue.length) return enqueue(tracks);
  pl.queue.splice(pl.cur + 1, 0, ...tracks);
  if (pl.orig) pl.orig.push(...tracks);
  changed();
}
export function removeAt(i: number) {
  if (i < 0 || i >= pl.queue.length) return;
  const [t] = pl.queue.splice(i, 1);
  if (pl.orig) pl.orig.splice(pl.orig.indexOf(t!), 1);
  if (i < pl.cur) pl.cur--;
  else if (i === pl.cur) {
    if (pl.cur >= pl.queue.length) pl.cur = pl.queue.length - 1;
    if (pl.queue.length) playIndex(pl.cur);
    else stop();
  }
  changed();
}
export function move(i: number, d: number) {
  const j = i + d;
  if (i < 0 || j < 0 || i >= pl.queue.length || j >= pl.queue.length) return i;
  const q = pl.queue;
  [q[i], q[j]] = [q[j], q[i]];
  if (pl.cur === i) pl.cur = j;
  else if (pl.cur === j) pl.cur = i;
  changed();
  return j;
}
export function clearQueue() {
  stop();
  pl.queue = [];
  pl.orig = null;
  pl.cur = -1;
  changed();
  touchTrack();
}
function stop0() {
  try { mpv.command(["stop"]); } catch (e) {}
  pl.loaded = false;
  pl.paused = true;
  pl.pos = 0;
  pl.duration = 0;
}
export function jumpTo(i: number) {
  playIndex(i);
}

// --- persistence ------------------------------------------------------------------------------------------------------
const queueDoc = () => ({ items: pl.queue.map((t) => t.path), orig: pl.orig ? pl.orig.map((t) => t.path) : null });
function persist() {
  cfg.current = pl.cur;
  saveConfigSoon();
  saveQueueSoon(queueDoc);
}
let lastPosSave = 0;
function posSaveTick() {
  const now = Date.now();
  if (now - lastPosSave < 5000) return;
  lastPosSave = now;
  cfg.pos = pl.pos;
  saveConfigSoon();
}
export function flush() {
  cfg.current = pl.cur;
  cfg.pos = pl.pos;
  cfg.mode = pl.mode;
  saveConfig();
  saveQueue(queueDoc());
}
// restore the saved queue paused: nothing is loaded into mpv until the user presses play
function restore0() {
  const q = loadQueue();
  pl.queue = (q.items ?? []).map(ensureTrack);
  pl.orig = pl.mode === "shuffle" && q.orig ? q.orig.map(ensureTrack) : null;
  if (pl.mode === "shuffle" && !pl.orig) pl.orig = pl.queue.slice();
  pl.cur = Number.isInteger(cfg.current) && cfg.current < pl.queue.length ? cfg.current : -1;
  pl.pos = pl.cur >= 0 ? cfg.pos || 0 : 0;
  pl.startAt = pl.pos;
  pl.duration = current()?.dur || 0;
  pl.loaded = false;
  touchQueue();
  touchTrack();
}

export const playIndex = (i: number, startAt = 0) => batch(() => playIndex0(i, startAt));

export const setMode = (m: PlayMode) => batch(() => setMode0(m));

export const stop = () => batch(() => stop0());

export const restore = () => batch(() => restore0());
