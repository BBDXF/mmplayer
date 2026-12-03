// MMPLAYER_BENCH=<n>: fake n-track library, then measure table scroll / sort / refresh (dev only).
import * as ui from "drawgui";
import { dg } from "drawgui";
import { cfg } from "./config.js";
import * as V from "./views.js";
import * as L from "./library.js";

export async function bench(n) {
  const t0 = Date.now();
  const tr = [];
  for (let i = 0; i < n; i++) {
    const artist = "Artist " + ((i * 7919) % 1500), album = "Album " + ((i * 104729) % 4000), title = "Track title number " + ((i * 31337) % n);
    tr.push({ path: `/fake/${i}.mp3`, root: "/fake", rel: "", title, artist, album, albumArtist: "", trackNo: i % 12, dur: 120 + ((i * 13) % 300), tagged: true, hay: (title + " " + artist + " " + album).toLowerCase() });
  }
  L.lib.tracks.splice(0, L.lib.tracks.length, ...tr);
  L.lib.version++;
  const g0 = Date.now();
  V.go("all", null, { noSave: true });
  V.refreshTable(false);
  await ui.sleep(100);
  const load = Date.now() - g0;
  const list = V.tableList();
  const frames = async (k, step) => { const s = Date.now(); for (let i = 0; i < k; i++) { step(i); await ui.sleep(0); } return (Date.now() - s) / k; };
  const idle = await frames(300, () => {});
  const scroll = await frames(600, (i) => dg.dg_node_scroll_to(list, 0, i * 53 + 1, 0));
  const out = {};
  for (const c of [1, 2, 3, 4]) {
    const s = Date.now();
    cfg.sort[V.viewKeyOf()] = { c, asc: true };
    V.refreshTable(false);
    out["sort" + c] = Date.now() - s;
  }
  await ui.sleep(100);
  const after = await frames(300, (i) => dg.dg_node_scroll_to(list, 0, i * 97 + 1, 0));
  console.log(`BENCH n=${n} gen=${g0 - t0}ms show=${load}ms idle=${idle.toFixed(3)}ms scroll=${scroll.toFixed(3)}ms/frame sorted_scroll=${after.toFixed(3)} sort(title,artist,album,dur)=${out.sort1},${out.sort2},${out.sort3},${out.sort4}ms nodes=${dg.dg_debug_node_count(V.windowOf())}`);
  const shot = ui.env("MMPLAYER_BENCH_SHOT");
  if (shot) {
    const P = await import("./player.js");
    P.pl.queue = V.V.rows.slice(); P.pl.cur = 4;
    dg.dg_node_scroll_to(list, 0, 0, 0);
    V.refreshTable(true);
    await ui.sleep(600);
    const png = dg.dg_debug_capture_png(V.windowOf());
    if (png) (await import("sys")).writeFile(shot, png);
  }
  ui.quit(0);
}
