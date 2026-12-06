// OS media session glue (MPRIS on Linux, SMTC on Windows) over the native `media` module. Silent when unavailable.
import * as sys from "sys";
import * as native from "media";
import { join } from "./util.js";
import * as P from "./player.js";
import { pl } from "./player.js";
import * as L from "./library.js";
import type { PlayerEvent } from "./model.js";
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

export function onPlayer(ev: PlayerEvent) {
  if (!M.backend) return;
  if (ev === "track") pushMeta();
  else if (ev === "state" || ev === "queue" || ev === "mode") pushState(true);
  else if (ev === "volume") pushState(false);
  else if (ev === "duration") native.setState({ length: pl.duration });
  else if (ev === "pos") {
    const now = Date.now();
    const expect = M.lastPos + (status() === "playing" ? (now - M.lastAt) / 1000 : 0);
    if (Math.abs(pl.pos - expect) > 1.5 && M.lastAt) native.seeked(pl.pos);
    M.lastPos = pl.pos;
    M.lastAt = now;
  }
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
  pushMeta();
}
export function cleanup() {
  if (M.art) sys.remove(M.art);
}
