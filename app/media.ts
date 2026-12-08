// OS media session glue (MPRIS on Linux, SMTC on Windows) over the native `media` module. Silent when unavailable.
import * as sys from "sys";
import * as native from "media";
import { join } from "./util.js";
import * as P from "./player.js";
import { pl } from "./player.js";
import * as L from "./library.js";
import * as S from "./store.js";
import { effect, untrack } from "drawgui/reactive";
import { coverBytes } from "./covers.js";

export const M = { backend: "", art: "", serial: 0, lastPos: 0, lastAt: 0, log: [] as string[] };

const status = () => (!P.current() ? "stopped" : pl.paused || !pl.loaded ? "paused" : "playing");
const imgExt = (b: ArrayBuffer) => {
  const v = new Uint8Array(b, 0, Math.min(8, b.byteLength));
  return v[0] === 0x89 && v[1] === 0x50 ? "png" : v[0] === 0x52 ? "webp" : "jpg";
};

function pushMeta() {
  const t = P.current();
  let art = "";
  if (t) {
    try {
      const data = coverBytes(t);
      if (data) {
        art = join(sys.tmpdir(), `mmplayer-cover-${M.serial++ % 2}.${imgExt(data)}`);
        if (!sys.writeFile(art, data)) art = "";
      }
    } catch (e) { art = ""; }
  }
  M.art = art;
  native.setMetadata(t ? { title: t.title, artist: t.artist === L.UNKNOWN.artist ? "" : t.artist, album: t.album === L.UNKNOWN.album ? "" : t.album, length: pl.duration || t.dur || 0, artPath: art } : {});
  pushState(true);
}
function pushState(withPos: boolean) {
  const hasQ = pl.queue.length > 0;
  const o: any = { status: status(), volume: pl.muted ? 0 : pl.volume / 100, canNext: hasQ, canPrev: hasQ, loop: pl.mode === "one" ? 1 : pl.mode === "loop" ? 2 : 0, shuffle: pl.mode === "shuffle" ? 1 : 0 };
  if (withPos) o.position = pl.pos;
  native.setState(o);
}

/** Mirrors the player signals into the OS media session (effects live while the backend exists). */
function bridge() {
  effect(() => { S.trackRev(); S.queue(); S.cur(); untrack(pushMeta); });
  effect(() => { S.coverRev(); untrack(pushMeta); }); // online cover arrived
  effect(() => { S.paused(); S.loaded(); S.queue(); S.mode(); untrack(() => pushState(true)); });
  effect(() => { S.volume(); S.muted(); untrack(() => pushState(false)); });
  effect(() => { const d = S.duration(); untrack(() => native.setState({ length: d })); });
  effect(() => {
    const p = S.pos();
    untrack(() => {
      const now = Date.now();
      const expect = M.lastPos + (status() === "playing" ? (now - M.lastAt) / 1000 : 0);
      if (Math.abs(p - expect) > 1.5 && M.lastAt) native.seeked(p);
      M.lastPos = p;
      M.lastAt = now;
    });
  });
}

/** Host hooks keep this module UI-free: `raise` shows the window, `quit` flushes persisted data and exits. */
export interface MediaHooks { raise(): void; quit(): void }
export function init(hooks: MediaHooks) {
  M.backend = native.init();
  if (!M.backend) return;
  native.onCommand((c) => {
    M.log.push(c.cmd);
    switch (c.cmd) {
      case "play": if (pl.paused || !pl.loaded) P.togglePause(); break;
      case "pause": if (!pl.paused && pl.loaded) P.togglePause(); break;
      case "playpause": P.togglePause(); break;
      case "stop": P.stop(); break;
      case "next": P.next(); break;
      case "previous": P.prev(); break;
      case "seek": P.seekTo(pl.pos + c.value); break;
      case "setPosition": P.seekTo(c.value); break;
      case "setVolume": P.setVolume(c.value); break;
      case "setLoop": P.setMode(c.value === 1 ? "one" : c.value === 2 ? "loop" : pl.mode === "shuffle" ? "shuffle" : "seq"); break;
      case "setShuffle": P.setMode(c.value ? "shuffle" : "seq"); break;
      case "raise": hooks.raise(); break;
      case "quit": hooks.quit(); break;
    }
  });
  bridge();
}
export function cleanup() {
  if (M.art) sys.remove(M.art);
}
