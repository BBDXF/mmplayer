// THE app stylesheet (STYLE_LAYER.APP). Colours/radii/spacing come from theme tokens only, so light/dark is a variant switch.
// Structure sizes (px) are set where the node is built; everything visual is here.
import * as ui from "drawgui";
import { app } from "./ctx.js";

export const CSS = `
.app-root { background-color: var(--color-surface-alt); color: var(--color-on-surface); }
.sidebar { background-color: var(--color-surface-alt); border-color: var(--color-border); border-width: 0 1px 0 0; }
.nav-head { background-color: transparent; border-width: 0; }
.nav-title { color: var(--color-on-surface-muted); font-size: 12px; font-weight: 600; }
.nav-item { background-color: transparent; color: var(--color-on-surface); border-width: 0; border-radius: var(--radius-md); justify-content: flex-start; padding: 0 12px; gap: 10px; }
.nav-item:hover { background-color: var(--color-hover); }
.nav-item:active { background-color: var(--color-pressed); }
.nav-item.active { background-color: var(--color-selected); color: var(--color-primary); font-weight: 600; }

.pl-list { background-color: transparent; border-width: 0; }
.group-list { background-color: var(--color-surface); border-color: var(--color-border); border-width: 0 1px 0 0; }
.row-box { background-color: transparent; }
.group-row { border-radius: var(--radius-md); }
.group-row:hover { background-color: var(--color-hover); }
.group-row:selected, .group-row.active { background-color: var(--color-selected); }
.group-name { font-size: 14px; font-weight: 600; color: var(--color-on-surface); }
.group-sub { font-size: 12px; color: var(--color-on-surface-muted); }

.main { background-color: var(--color-surface); }
.page-head { background-color: var(--color-surface); }
.page-title { font-size: 26px; font-weight: 600; color: var(--color-on-surface); }
.page-sub { font-size: 13px; color: var(--color-on-surface-muted); }
.search { background-color: var(--color-control); border-color: var(--color-border-strong); border-width: 1px; border-radius: var(--radius-md); }
.btn { background-color: var(--color-control); color: var(--color-on-surface); border-color: var(--color-border-strong); border-width: 1px; border-radius: 17px; }
.btn:hover { background-color: var(--color-hover); }
.btn:active { background-color: var(--color-pressed); }
.ghost { background-color: transparent; color: var(--color-on-surface); border-width: 0; border-radius: var(--radius-md); }
.ghost:hover { background-color: var(--color-hover); }
.ghost:active { background-color: var(--color-pressed); }
.ghost.on { color: var(--color-primary); background-color: var(--color-selected); }
.playerbar .ghost { border-radius: 18px; }
.accent { background-color: var(--color-primary); color: var(--color-on-primary); border-width: 0; border-radius: 20px; box-shadow: 0 3px 10px var(--color-shadow); }
.accent:hover { background-color: var(--color-primary-hover); }
.accent:active { background-color: var(--color-primary-pressed); }

.chip { background-color: var(--color-control); color: var(--color-on-surface); border-color: var(--color-border-strong); border-width: 1px; border-radius: 16px; font-size: 13px; }
.chip:hover { background-color: var(--color-hover); }
.chip.on { background-color: var(--color-selected); color: var(--color-primary); border-color: var(--color-primary); font-weight: 600; }

.header { background-color: var(--color-surface); border-color: var(--color-border); border-width: 0 0 1px 0; }
.header .cell { color: var(--color-on-surface-muted); font-size: 11px; font-weight: 600; }
.tc { color: var(--color-on-surface); font-size: 14px; }
.tc.sec, .tc.sec Label { color: var(--color-on-surface-muted); font-size: 13px; }
.tc.cur, .tc.playing { background-color: var(--color-selected); }
.tc.playing, .tc.playing Label { color: var(--color-primary); font-weight: 600; }
.cover-row { border-radius: 8px; }
.cover-click { cursor: pointer; box-shadow: 0 2px 8px var(--color-shadow); }
.page-head .cover { box-shadow: 0 6px 18px var(--color-shadow); border-radius: 12px; }
.accent-btn { background-color: var(--color-primary); color: var(--color-on-primary); border-width: 0; border-radius: 17px; box-shadow: 0 3px 10px var(--color-shadow); }
.accent-btn:hover { background-color: var(--color-primary-hover); }
.dlg-title { font-size: 16px; font-weight: 600; color: var(--color-on-surface); }

.section-title { font-size: 15px; font-weight: 600; color: var(--color-on-surface); }
.scan-status { font-size: 13px; color: var(--color-on-surface-muted); }
.folder-list { background-color: var(--color-surface); border-color: var(--color-border); border-width: 1px; border-radius: var(--radius-md); }
.folder-row:hover { background-color: var(--color-hover); }
.folder-row:selected { background-color: var(--color-selected); }
.folder-path { font-size: 14px; color: var(--color-on-surface); }

.playerbar { background-color: var(--color-control); border-color: var(--color-border); border-width: 1px 0 0 0; box-shadow: 0 -4px 16px var(--color-shadow); }
.bar-sec, .track-title, .track-sub, .bar-lyric, .time { background-color: transparent; }
.cover { background-color: var(--color-surface-alt); border-radius: var(--radius-md); }
.cover-note { color: var(--color-on-surface-muted); font-size: 22px; }
.track-title { font-size: 14px; font-weight: 600; color: var(--color-on-surface); }
.bar-lyric { font-size: 12px; color: var(--color-primary); }
.track-sub { font-size: 12px; color: var(--color-on-surface-muted); }
.cover-note-big { color: var(--color-on-surface-muted); font-size: 96px; }
.now-title { font-size: 26px; font-weight: 600; color: var(--color-on-surface); }
.now-artist { font-size: 16px; color: var(--color-on-surface-muted); }
.lyr-list { background-color: transparent; border-width: 0; }
.lyr-empty { font-size: 18px; color: var(--color-on-surface-muted); }
.lyr-row { background-color: transparent; }
.lyr-row:hover { background-color: transparent; }
.lyr-row:selected { background-color: transparent; }
.lyr-text { font-size: 18px; color: var(--color-on-surface-muted); transition: color 0.25s, font-size 0.25s; }
.lyr-tr { font-size: 13px; color: var(--color-on-surface-muted); }
.lyr-row.cur .lyr-text { font-size: 24px; font-weight: 600; color: var(--color-primary); }
.plg-dot { border-radius: var(--radius-md); background-color: var(--color-border-strong); }
.plg-dot.ok { background-color: var(--color-primary); }
.plg-dot.err { background-color: var(--color-on-surface); }
.plg-val { font-size: 13px; color: var(--color-on-surface); }
.plg-err { background-color: var(--color-surface-alt); border-color: var(--color-on-surface); border-width: 1px; border-radius: var(--radius-md); }
.plg-err-text { font-size: 13px; font-weight: 600; color: var(--color-on-surface); }
.plg-loglist { background-color: var(--color-surface-alt); border-color: var(--color-border); border-width: 1px; border-radius: var(--radius-md); }
.plg-log { font-size: 12px; color: var(--color-on-surface-muted); }
.plg-log-row { background-color: transparent; }
.plg-log-row:hover, .plg-log-row:selected { background-color: transparent; }
.plg-log-row.err .plg-log { color: var(--color-on-surface); font-weight: 600; }
.time { font-size: 12px; color: var(--color-on-surface-muted); }
`;

export function load() {
  const r = ui.loadStyle(app, CSS, ui.STYLE_LAYER.APP);
  if (r < 0) console.log("warning: app stylesheet: status " + r);
}
