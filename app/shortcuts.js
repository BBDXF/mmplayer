// App-wide keyboard shortcuts (dg_app_add_shortcut, lowest router level: focused widgets such as text fields get keys first).
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app, window, N } from "./ctx.js";
import * as P from "./player.js";
import { pl } from "./player.js";

const BASE = 32770;
const KEYS = [
  ["Space", "toggle", true], ["Ctrl+Left", "prev"], ["Ctrl+Right", "next"], ["Left", "back5", true], ["Right", "fwd5", true],
  ["Ctrl+Up", "volup"], ["Ctrl+Down", "voldown"], ["Ctrl+F", "search"], ["M", "mute", true], ["L", "lyrics", true],
];
export const SHORTCUTS = KEYS.map((k) => k[0]);

export function init(V) {
  const textFocused = () => {
    const f = dg.dg_window_get_focus(window);
    return f !== null && (f === N.search || f === N.rename || f === N.bpath);
  };
  const act = {
    toggle: () => P.togglePause(),
    prev: () => P.prev(),
    next: () => P.next(),
    back5: () => pl.cur >= 0 && P.seekTo(Math.max(0, pl.pos - 5)),
    fwd5: () => pl.cur >= 0 && P.seekTo(pl.duration > 0 ? Math.min(pl.duration - 0.5, pl.pos + 5) : pl.pos + 5),
    volup: () => P.setVolume(Math.min(1, (pl.muted ? 0 : pl.volume) / 100 + 0.05)),
    voldown: () => P.setVolume(Math.max(0, pl.volume / 100 - 0.05)),
    mute: () => P.toggleMute(),
    lyrics: () => (V.V.view.kind === "now" ? V.back() : V.go("now")),
    search: () => {
      const k = V.V.view.kind;
      if (k === "now" || k === "settings" || k === "browser" || k === "queue") V.go("all");
      dg.dg_node_focus(N.search);
    },
  };
  const byId = new Map();
  KEYS.forEach(([chord, name, bare], i) => {
    byId.set(BASE + i, { name, bare: !!bare });
    const rc = dg.dg_app_add_shortcut(app, chord, BASE + i);
    if (rc < 0) console.log("shortcut " + chord + " failed: " + dg.dg_last_error());
  });
  ui.on(null, "action", (e) => {
    const a = byId.get(e.action_id);
    if (!a) return;
    if (a.bare && textFocused()) return;
    if (V.isBrowserOpen() && a.name !== "toggle" && a.bare) return;
    act[a.name]();
  });
  return (name) => act[name]();
}
