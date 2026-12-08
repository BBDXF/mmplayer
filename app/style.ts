// The app's own stylesheet = theme-default/user.css, embedded in the exe (non-JS files of app/ are packed by drawgui_add_pack).
// It goes into the LOWEST layer (DEFAULT) so every theme's user.css (THEME layer) and the personal user.css (APP layer) can override it.
// Colours / radii / spacing come from theme tokens only, so light/dark and themes are a token switch. Structure sizes (px) are set where the node is built.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app } from "./ctx.js";

export const DEFAULT_CSS = "theme-default/user.css";

export function load() {
  if (!ui.resExists(app, DEFAULT_CSS)) return console.log("warning: embedded " + DEFAULT_CSS + " missing; the app will look unstyled");
  const r = ui.loadStyleFile(app, DEFAULT_CSS, 0 /* DG_STYLE_LAYER_DEFAULT */);
  if (r !== 0) console.log("warning: " + DEFAULT_CSS + ": status " + r + " " + (dg.dg_last_error() ?? ""));
}
