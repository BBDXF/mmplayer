// System tray (drawgui ABI >= 0.42): icon + menu, and the optional close-to-tray. Silent when the platform has no tray.
// SDL has no tray-icon click callback, so everything goes through the menu (显示窗口 first).
import * as ui from "drawgui";
import { dg } from "drawgui";
import { signal, effect } from "drawgui/reactive";
import { app, window, K, ICON_PIXELS } from "./ctx.js";
import { ICON_SIZE } from "./iconpx.js";
import { cfg, saveConfig } from "./config.js";
import { dbg } from "./util.js";
import * as P from "./player.js";
import * as S from "./store.js";

/** true once dg_app_tray_create succeeded (the settings row is only shown then) */
export const available = signal(false);
/** the user's closeToTray option; effective only together with `available` */
export const closeOn = signal(cfg.closeToTray === true);

const ID = { show: 1, play: 2, prev: 3, next: 4, quit: 5 };
let created = false;
let confirming = false;

/** show + restore + raise (also the MPRIS "raise") */
export function showWindow() {
  dg.dg_window_show(window);
}
export function destroy() {
  if (created) { created = false; dg.dg_app_tray_destroy(app); }
}

function applyClose() {
  const want = created && closeOn.peek();
  if (want === confirming) return;
  confirming = want;
  dg.dg_window_set_close_confirmation(window, want ? 1 : 0);
}
export function setCloseToTray(on: boolean) {
  cfg.closeToTray = on;
  closeOn.set(on);
  saveConfig();
  applyClose();
}

export function init({ quit }: { quit: () => void }) {
  const st = dg.dg_app_tray_create(app, ICON_PIXELS, ICON_SIZE, ICON_SIZE, ICON_SIZE * 4, K.DG_PIXEL_FORMAT_RGBA8888, "mmplayer");
  if (st !== 0) { dbg("tray unavailable (status " + st + "): " + dg.dg_last_error()); return; }
  created = true;
  available.set(true);
  let lastMenu = "", lastTip = "";
  effect(() => {
    const playing = !S.paused() && S.loaded();
    const menu = [`${ID.show}\t显示窗口`, `${ID.play}\t${playing ? "暂停" : "播放"}`, `${ID.prev}\t上一首`, `${ID.next}\t下一首`, "0\t-", `${ID.quit}\t退出`].join("\n");
    if (menu !== lastMenu) { lastMenu = menu; dg.dg_app_tray_set_menu(app, menu); }
  });
  effect(() => {
    S.trackRev(); // title may be edited / filled in later
    const t = P.current();
    const tip = t?.title ? ("mmplayer - " + t.title).slice(0, 100) : "mmplayer";
    if (tip !== lastTip) { lastTip = tip; dg.dg_app_tray_set_tooltip(app, tip); }
  });
  ui.on(null, "tray_activate", (e) => {
    switch (e.index) {
      case ID.show: showWindow(); break;
      case ID.play: P.togglePause(); break;
      case ID.prev: P.prev(); break;
      case ID.next: P.next(); break;
      case ID.quit: quit(); break;
    }
  });
  ui.on(window, "close_requested", () => {
    if (created && closeOn.peek()) dg.dg_window_hide(window); // playback (libmpv) keeps running; the window stays open, just hidden
    else dg.dg_window_close(window);
  });
  applyClose();
}
