// MMPLAYER_BENCH=<n>: fake n-track library, then measure table scroll / sort / refresh (dev only).
import * as ui from "drawgui";
import { dg } from "drawgui";
import { cfg } from "./config.js";
import * as L from "./library.js";
import { window } from "./ctx.js";

export async function bench({ view, n, P }, count) {
  const t0 = Date.now();
  const tr = [];
  for (let i = 0; i < count; i++) {
    const artist = "Artist " + ((i * 7919) % 1500), album = "Album " + ((i * 104729) % 4000), title = "Track title number " + ((i * 31337) % count);
    tr.push({ path: `/fake/${i}.mp3`, root: "/fake", rel: "", title, artist, album, albumArtist: "", trackNo: i % 12, dur: 120 + ((i * 13) % 300), tagged: true, hay: (title + " " + artist + " " + album).toLowerCase() });
  }
  L.lib.tracks.splice(0, L.lib.tracks.length, ...tr);
  L.lib.version++;
  const g0 = Date.now();
  view.refresh();
  await ui.sleep(100);
  const show = Date.now() - g0;
  const list = view.table.list;
  const frames = async (k, step) => { const s = Date.now(); for (let i = 0; i < k; i++) { step(i); await ui.sleep(0); } return (Date.now() - s) / k; };
  const idle = await frames(300, () => {});
  const st0 = view.table.stats();
  const r0 = view.table.range();
  let moved = 0, lastFirst = r0.first;
  const scroll = await frames(600, (i) => {
    dg.dg_node_scroll_to(list, 0, i * 53 + 1, 0);
    const f = view.table.range().first;
    if (f !== lastFirst) (moved++, (lastFirst = f));
  });
  const st1 = view.table.stats();
  const calls = Number(st1.out_provider_calls) - Number(st0.out_provider_calls);
  console.log(`BENCH scroll check: first row ${r0.first} -> ${lastFirst}, range changed on ${moved}/600 frames, provider calls ${calls}, offset ${view.table.scrollOffset()}`);
  if (moved < 300 || calls < 600) { console.log("BENCH FAIL: scroll did not rebind rows"); ui.quit(1); return; }
  const out = [];
  for (const c of [1, 2, 3, 4]) {
    const s = Date.now();
    cfg.sort = { all: { c, asc: true } };
    view.refresh();
    out.push(Date.now() - s);
  }
  await ui.sleep(100);
  const after = await frames(300, (i) => dg.dg_node_scroll_to(list, 0, i * 97 + 1, 0));
  console.log(`BENCH n=${count} gen=${g0 - t0}ms show=${show}ms idle=${idle.toFixed(3)}ms scroll=${scroll.toFixed(3)}ms/frame sorted_scroll=${after.toFixed(3)} sort(title,artist,album,dur)=${out.join(",")}ms nodes=${dg.dg_debug_node_count(window)}`);
  ui.quit(0);
}
