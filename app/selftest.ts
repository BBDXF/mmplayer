import type { Track } from "./model.js";
// MMPLAYER_VERIFY=1 scripted self-check of the real shell (ctest app_smoke) and MMPLAYER_SHOT=<png> single screenshot.
import * as ui from "drawgui";
import { dg } from "drawgui";
import * as sys from "sys";
import * as mpv from "mpv";
import * as tags from "tags";
import { window } from "./ctx.js";
import * as PD from "./playlistdata.js";
import * as VM from "./vm.js";
import { norm } from "./util.js";
import { cfg, configDir } from "./config.js";
import { parseLrc, lineAt, loadLyrics, clearLyricsCache } from "./lyrics.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (cond: () => unknown, ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (cond()) return true;
  return false;
};

export async function shot({ L, P, pl, view, store, nowPage }: any, path: string) {
  await until(() => !L.lib.scanning && L.lib.tracks.length > 0, 8000);
  await sleep(300);
  if (L.lib.tracks.length) {
    P.playList(view.rows(), Math.min(1, view.rows().length - 1));
    await sleep(700);
    if (!pl.paused) P.togglePause();
    pl.pos = 83; pl.duration = 232;
  }
  if (ui.env("MMPLAYER_SHOT_MULTI")) {
    // MMPLAYER_SHOT=<dir>: one png per main page (all, artists, albums, playlist, queue, now, settings, dark all)
    const dir = path;
    sys.mkdir(dir);
    const pw = PD.createPlaylist("Shot list", view.rows().map((t: Track) => t.path));
    pl.queue.length || P.playList(view.rows(), 0);
    const pages = [["all"], ["artists"], ["albums"], ["playlist", pw.id], ["queue"], ["now"], ["settings"], ["all", null, true]];
    for (const [i, [kind, arg, dark]] of pages.entries()) {
      if (dark) store.set({ dark: true });
      store.set({ view: { kind, arg: arg ?? null } });
      await sleep(600);
      const png = dg.dg_debug_capture_png(window);
      if (png) sys.writeFile(`${dir}/${i}_${kind}${dark ? "_dark" : ""}.png`, png);
    }
    console.log("SHOT DONE " + dir);
    return ui.quit(0);
  }
  if (ui.env("MMPLAYER_SHOT_NOW")) {
    store.set({ view: { kind: "now", arg: null } });
    await sleep(300);
    pl.pos = 1.0;
  }
  await sleep(700);
  const png = dg.dg_debug_capture_png(window);
  if (png) sys.writeFile(path, png);
  else console.log("capture failed");
  console.log("SHOT DONE " + path);
  ui.quit(0);
}

export async function verify(A: any) {
  const { n, view, store, L, P, pl, handleDrop, toggleTheme } = A;
  const fail = (m: string) => {
    console.log("VERIFY FAIL: " + m);
    ui.quit(1);
    throw new Error(m);
  };
  setTimeout(() => fail("watchdog 40 s"), 40000);
  const rect = (node: any) => dg.dg_node_get_rect(ui.unwrap(node));
  const mid = (node: any) => { const r = rect(node); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };
  const click = async (x: number, y: number, times = 1) => {
    x = Math.round(x); y = Math.round(y);
    dg.dg_debug_warp_pointer(window, x, y);
    await sleep(60);
    for (let i = 0; i < times; i++) {
      dg.dg_debug_post_pointer_button_ex(window, 1, x, y, 1, 0);
      dg.dg_debug_post_pointer_button_ex(window, 0, x, y, 1, 0);
      await sleep(40);
    }
    await sleep(120);
  };
  const clickNode = (node: any, times?: number) => { const m = mid(node); return click(m.x, m.y, times); };
  const key = async (k: string) => { dg.dg_debug_post_key(window, 1, k); dg.dg_debug_post_key(window, 0, k); await sleep(150); };

  PD.playlists.mutate((a) => a.splice(0));
  store.set({ view: { kind: "all", arg: null }, search: "" });
  const root = norm(ui.argv[1] ?? "");
  // a folder image (cover.png beside the tracks) is the fixture for the cover pipeline
  sys.writeFile(root + "/cover.png", new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,8,0,0,0,8,8,2,0,0,0,75,109,41,220,0,0,0,17,73,68,65,84,120,156,99,48,152,240,0,43,98,24,90,18,0,119,32,104,1,171,213,235,8,0,0,0,0,73,69,78,68,174,66,96,130]).buffer);
  L.setFolders([root]);
  if (!(await until(() => !L.lib.scanning && L.lib.tracks.length === 3, 8000))) fail(`expected 3 tracks (recursive), got ${L.lib.tracks.length}`);
  const dur = L.lib.tracks.map((t: Track) => Math.round(t.dur)).sort().join();
  if (dur !== "1,1,2") fail("durations from tags: " + dur);

  // --- shell: table fills the page, titlebar, nav, search -------------------------------------------------------------------
  await sleep(300);
  const T = view.probe;
  if (view.rows().length !== 3) fail("table rows " + view.rows().length);
  const tr = rect(view.table), pr = rect(n.page), br = rect(n.bar);
  if (!(tr.w > 400 && tr.h > 150)) fail(`table not laid out: ${JSON.stringify(tr)}`);
  if (Math.abs(tr.h - pr.h) > 4 || Math.abs(tr.w - (pr.w - 48)) > 4) fail(`table does not fill the page: table ${JSON.stringify(tr)} page ${JSON.stringify(pr)}`);
  if (br.y + br.h > rect(n.root).y + rect(n.root).h + 1 || br.h < 60) fail("player bar not at the bottom " + JSON.stringify(br));
  if (!n.titlebar) fail("no titlebar");
  const widthSum = T.widths().reduce((a: number, b: number) => a + b, 0);
  if (Math.abs(widthSum - T.viewportWidth()) > 4) fail(`flex columns do not fill the viewport: ${widthSum} vs ${T.viewportWidth()}`);
  // --- covers: title-cell thumbnails decode async, hidden placeholder until loaded, recycled rows never keep a stale picture ---
  {
    const CVS = await import("./coverview.js"), CO = await import("./covers.js");
    const imgOf = (r: number) => T.cell(r, 1)?.img;
    const rootRows = view.rows().map((t: Track, i: number) => [t, i]).filter(([t]: [Track, number]) => t.path.startsWith(root + "/") && !t.path.slice(root.length + 1).includes("/"));
    if (!rootRows.length) fail("no root-level tracks for the cover test");
    const [, ri] = rootRows[0];
    if (!(await until(() => CVS.stats.loaded > 0, 4000))) fail(`no cover loaded: ${JSON.stringify(CVS.stats)}`);
    if (!imgOf(ri) || rect(imgOf(ri)).w < 8) fail("cover image node not laid out");
    if (CO.cacheStats().entries < 1) fail("cover cache empty");
    if (CVS.stats.reads > 3) fail("cover read once per album, got " + CVS.stats.reads);
    // recycle: bind the same node to nothing -> hidden (no stale picture)
    CVS.bind(imgOf(ri), null);
    await sleep(30);
    if (CVS.isShown(imgOf(ri))) fail("cover node still visible after unbind");
    view.table.call("refresh");
    await sleep(200);
    if (!(await until(() => CVS.isShown(imgOf(ri)), 3000))) fail("cover not re-shown after rebind");
  }
  store.set({ search: "c_tone" });
  await sleep(100);
  if (view.rows().length !== 1) fail("search filter gave " + view.rows().length);
  store.set({ search: "" });
  await sleep(100);
  if (view.rows().length !== 3) fail("search clear gave " + view.rows().length);

  // --- sort by header click ----------------------------------------------------------------------------------------------------
  const hdr = rect(T.header);
  const w = T.widths();
  const colX = (c: number) => hdr.x + w.slice(0, c).reduce((a: number, b: number) => a + b, 0) + w[c] / 2;
  const titles = () => view.rows().map((t: Track) => t.title).join("|");
  await click(colX(1), hdr.y + hdr.h / 2);
  const asc = [...view.rows()].map((t: Track) => t.title.toLowerCase());
  if (asc.join() !== [...asc].sort().join() || VM.sorts().all?.c !== 1) fail("header click did not sort ascending: " + titles());
  await click(colX(1), hdr.y + hdr.h / 2);
  const desc = view.rows().map((t: Track) => t.title.toLowerCase());
  if (desc.join() !== [...asc].reverse().join() || VM.sorts().all?.asc !== false) fail("second header click did not sort descending: " + titles());
  // resize: drag the divider at the right edge of the title column
  {
    const x0 = Math.round(hdr.x + w[0] + w[1] - 3), y = Math.round(hdr.y + hdr.h / 2);
    dg.dg_debug_warp_pointer(window, x0, y);
    dg.dg_debug_post_pointer_button_ex(window, 1, x0, y, 1, 0);
    await sleep(60);
    dg.dg_debug_warp_pointer(window, x0 - 40, y);
    await sleep(60);
    dg.dg_debug_post_pointer_button_ex(window, 0, x0 - 40, y, 1, 0);
    await sleep(120);
    if (!(T.widths()[1] < w[1] - 20)) fail(`column resize by drag failed: ${w[1]} -> ${T.widths()[1]}`);
  }
  VM.sorts.update((o) => ({ ...o, all: { c: 0, asc: true } }));

  // --- play: double-click a row, Enter on the keyboard selection ---------------------------------------------------------
  P.setMode("seq");
  const lr = rect(T.body);
  await click(lr.x + 200, lr.y + 20, 2);
  if (!(await until(() => P.current() && P.current().path === view.rows()[0].path, 3000))) fail("double-click did not play row 0");
  if (pl.queue.length !== 3) fail("double-click must queue the whole list, got " + pl.queue.length);
  if (!(await until(() => pl.duration > 0.5 && pl.pos > 0.1, 5000))) fail(`no playback progress (dur ${pl.duration} pos ${pl.pos})`);
  if (!(n.seek.get("value") > 0)) fail("seek slider did not follow time-pos");
  if (!T.cell(0, 1)) fail("playing row not materialised");
  view.table.call("focus");
  await key("Down");
  await key("Enter");
  if (!(await until(() => pl.cur === 1 || P.current()?.path === view.rows()[T.selected()]?.path, 3000))) fail("Enter did not play the selected row");

  // --- player bar controls ---------------------------------------------------------------------------------------------------
  const wasPaused = pl.paused;
  await clickNode(n.play);
  if (!(await until(() => pl.paused !== wasPaused, 2000))) fail("play button did not toggle pause");
  await clickNode(n.play);
  if (!(await until(() => pl.paused === wasPaused, 2000))) fail("play button did not toggle back");
  const before = pl.cur;
  await clickNode(n.next);
  if (!(await until(() => pl.cur !== before, 2000))) fail("next button did not advance");
  await clickNode(n.prev);
  if (!(await until(() => pl.cur === before, 2000))) fail("prev button did not go back");
  {
    const sr = rect(n.vol);
    await click(sr.x + sr.w * 0.3, sr.y + sr.h / 2);
    if (!(await until(() => Math.abs(mpv.getProperty("volume") - 30) < 15, 2000))) fail("volume slider click: volume " + mpv.getProperty("volume"));
    const sk = rect(n.seek);
    await click(sk.x + sk.w * 0.5, sk.y + sk.h / 2);
    await sleep(300);
    if (!(pl.pos > 0)) fail("seek slider click");
  }
  P.setVolume(0.3);
  if (Math.round(mpv.getProperty("volume")) !== 30) fail("volume not applied");
  await clickNode(n.mode);
  if (pl.mode === "seq") fail("mode button did not cycle");
  P.setMode("seq");
  await clickNode(n.mute);
  if (!pl.muted) fail("mute button");
  await clickNode(n.mute);
  // --- keyboard shortcuts (real key events through the shortcut router) -------------------------------------------------
  {
    P.setMode("one");
    P.playList(view.rows(), 0);
    await until(() => pl.loaded, 3000);
    if (pl.paused) P.togglePause();
    await until(() => !pl.paused, 2000);
    view.table.call("focus");
    const p0 = pl.paused;
    await key("Space");
    await sleep(500);
    if (!(await until(() => pl.paused !== p0, 2000))) fail("Space shortcut did not toggle pause");
    await key("Space");
    await key("M");
    if (!pl.muted) fail("M shortcut did not mute");
    await key("M");
    P.setVolume(0.5);
    await key("Mod+Up");
    if (!(await until(() => pl.volume > 52, 1500))) fail("Ctrl+Up did not raise volume: " + pl.volume);
    await key("Mod+Down");
    const c0 = pl.cur;
    await key("Mod+Right");
    if (!(await until(() => pl.cur !== c0, 2000))) fail("Ctrl+Right did not advance");
    await key("Mod+Left");
    if (!(await until(() => pl.cur === c0, 2000))) fail("Ctrl+Left did not go back");
    P.setMode("seq");
  }
  // --- settings page: folders list, remove/add, rescan, theme button; search box typed with real input ---------------
  {
    await clickNode(n.nav.settings);
    if (store.view().kind !== "settings") fail("settings nav click");
    if (rect(A.page.root).h < 100 || rect(A.page.root).w < 300) fail("settings page not laid out " + JSON.stringify(rect(A.page.root)));
    if (!A.page.rowState(0)) fail("folder list has no rows");
    const st = A.page.rowState(0);
    if (!st) fail("folder row not materialised");
    await clickNode(A.page.rescan);
    if (!(await until(() => !L.lib.scanning && L.lib.tracks.length === 3, 8000))) fail("rescan");
    await clickNode(st.rm);
    if (cfg.folders.length !== 0 || L.lib.tracks.length !== 0) fail(`remove folder: ${cfg.folders.length} folders, ${L.lib.tracks.length} tracks`);
    L.setFolders([root]);
    await until(() => !L.lib.scanning && L.lib.tracks.length === 3, 8000);
    if (cfg.folders.length !== 1) fail("re-add folder");
    const dark0 = store.dark();
    await clickNode(A.page.theme);
    await sleep(100);
    if (store.dark() === dark0) fail("settings theme button");
    toggleTheme();
    await sleep(100);
    // Ctrl+F leaves settings, focuses search; typing filters the table
    await key("Mod+F");
    if (store.view().kind !== "all") fail("Ctrl+F did not go to the library");
    await sleep(100);
    if (dg.dg_window_get_focus(window) !== n.search.handle) fail("Ctrl+F did not focus search");
    dg.dg_debug_post_text_input(window, "c_tone");
    if (!(await until(() => view.rows().length === 1, 2000))) fail("typing in search gave " + view.rows().length);
    await key("Space");
    dg.dg_debug_post_text_input(window, "x");
    await sleep(300);
    if (view.rows().length !== 0) fail("Space in the search box must type, not toggle; rows " + view.rows().length);
    for (let i = 0; i < 8; i++) dg.dg_debug_post_text_field_key(window, 1, "Backspace", 0), dg.dg_debug_post_text_field_key(window, 0, "Backspace", 0);
    if (!(await until(() => view.rows().length === 3, 2000))) fail("clearing search gave " + view.rows().length);
  }
  // --- groups / playlists / queue (real clicks, dialog + menu keys) ----------------------------------------------------
  {
    const { grp, pls } = A;
    const T2 = view.table, TP = view.probe;
    const cell = (row: number, name: string) => { const st = TP.cell(row, 5); if (!st) fail("row not materialised " + row); return st[name]; };
    for (const kind of ["artists", "albums", "folders"]) {
      await clickNode(n.nav[kind]);
      if (store.view().kind !== kind) fail("nav " + kind);
      await sleep(150);
      const gl = grp.groups();
      if (gl.length < 1) fail(kind + " has no groups");
      const gr = rect(grp.root), tr2 = rect(T2);
      if (!(gr.w > 200 && gr.h > 100) || !(tr2.x >= gr.x + gr.w - 2) || tr2.w < 300) fail(`${kind} layout group ${JSON.stringify(gr)} table ${JSON.stringify(tr2)}`);
      const total = gl.reduce((a: number, g: any) => a + g.tracks.length, 0);
      if (total !== 3) fail(kind + " groups lose tracks: " + total);
      const first = grp.rowState(0);
      if (!first) fail(kind + " group row not materialised");
      await click(gr.x + 60, gr.y + 28 + 56 * (gl.length > 1 ? 1 : 0));
      const gsel = gl[gl.length > 1 ? 1 : 0];
      if (store.view().arg !== gsel.key || view.rows().length !== gsel.tracks.length) fail(`${kind} click on group: arg ${store.view().arg} rows ${view.rows().length}/${gsel.tracks.length}`);
      await click(gr.x + 60, gr.y + 28 + 56 * (gl.length > 1 ? 1 : 0), 2);
      if (!(await until(() => P.current() && gsel.tracks.some((t: Track) => t.path === P.current().path) && pl.queue.length === gsel.tracks.length, 3000))) fail(kind + " double-click on group did not play it");
    }
    // now-playing page: shows the playing track with its large cover
    await clickNode(n.nav.now);
    await sleep(300);
    if (store.view().kind !== "now" || !(rect(A.nowPage.root).w > 300)) fail("now page not shown");
    {
      const CVS = await import("./coverview.js");
      if (!(await until(() => CVS.stats.loaded >= 2, 3000))) fail("now-playing cover not loaded");
    }
    // lyrics view: synced lazy list, centred current line, click-to-seek, L toggle, no-lyrics state
    {
      const np = A.nowPage;
      const tp = P.current().path;
      const lrc = tp.replace(/\.[^./]+$/, ".lrc");
      sys.writeFile(lrc, Array.from({ length: 40 }, (_, i) => `[00:00.${String(i * 2).padStart(2, "0")}]line ${i}`).join("\n"));
      clearLyricsCache();
      A.bar.reloadLyrics();
      let ly = np.lyrics();
      if (!ly.has || !ly.synced || ly.count !== 40 || !ly.shown) fail("lyrics not loaded " + JSON.stringify(ly));
      if (!pl.paused) P.togglePause();
      await sleep(100);
      P.seekTo(0.21); // lines are 20 ms apart (fixtures are 1-2 s long)
      if (!(await until(() => np.lyrics().cur >= 3, 3000))) fail("lyrics current line " + np.lyrics().cur);
      A.bar.reloadLyrics();
      P.seekTo(0.23);
      if (!(await until(() => /^line \d+$/.test(A.bar.lyricText()), 3000))) fail("bar lyric line: " + A.bar.lyricText());
      await sleep(800);
      const ci = np.lyrics().cur;
      const rg = np.range();
      if (!(rg.first <= ci + 5 && rg.last >= ci + 5)) fail("current lyric line not scrolled into view " + JSON.stringify(rg));
      const vr = rect(np.listNode), mid = vr.y + vr.h / 2;
      const cr = rect(np.rowNode(ci + 5));
      if (Math.abs(cr.y + cr.h / 2 - mid) > cr.h * 1.5) fail(`current lyric not centred ${cr.y + cr.h / 2} vs ${mid}`);
      // click a visible line -> seek to its time
      // built rows include overscan: pick the last row fully inside the list viewport
      let target = np.range().last;
      while (target > ci + 5 && rect(np.rowNode(target)).y + rect(np.rowNode(target)).h > vr.y + vr.h) target--;
      await clickNode(np.rowNode(target));
      if (!(await until(() => Math.abs(pl.pos - (target - 5) * 0.02) < 0.15, 3000))) fail(`lyric click seek: pos ${pl.pos} want ${(target - 5) * 0.02}`);
      await key("L");
      if (np.lyrics().shown) fail("L did not hide lyrics");
      await key("L");
      if (!np.lyrics().shown) fail("L did not show lyrics");
      sys.writeFile(lrc, "plain one\nplain two\n");
      clearLyricsCache();
      A.bar.reloadLyrics();
      ly = np.lyrics();
      if (!ly.has || ly.synced || ly.count !== 2) fail("plain lyrics " + JSON.stringify(ly));
      sys.remove(lrc);
      clearLyricsCache();
      A.bar.reloadLyrics();
      if (np.lyrics().has) fail("no-lyrics state");
    }
    await clickNode(n.nav.all);
    // playlists: create via sidebar button + dialog with typed name
    await clickNode(n.plAdd);
    await sleep(200);
    await clickNode(pls.field);
    dg.dg_debug_post_text_input(window, "X");
    await sleep(100);
    await key("Enter");
    if (!(await until(() => PD.playlists().length === 1 && store.view().kind === "playlist", 2000))) fail(`playlist create: ${PD.playlists().length} ${store.view().kind}`);
    const p1 = PD.playlists()[0];
    if (!/X$/.test(p1.name)) fail("typed name not in playlist name: " + p1.name);
    // add a track from the all-songs table: row button -> menu (Enter on the first entry)
    await clickNode(n.nav.all);
    await sleep(150);
    await clickNode(cell(0, "add"));
    await sleep(150);
    await key("Enter");
    if (!(await until(() => p1.tracks.length === 1, 2000))) fail("add-to-playlist menu: " + p1.tracks.length);
    PD.addToPlaylist(p1, view.rows());
    if (p1.tracks.length !== 3) fail("playlist add tracks " + p1.tracks.length);
    // playlist view: rows in playlist order, reorder / remove by row buttons
    store.set({ view: { kind: "playlist", arg: p1.id } });
    await sleep(200);
    if (view.mode() !== "playlist" || view.rows().length !== 3) fail("playlist view rows " + view.rows().length);
    const first3 = view.rows().map((t: Track) => t.path);
    await clickNode(cell(0, "down"));
    if (p1.tracks.join() !== [first3[1], first3[0], first3[2]].join()) fail("playlist move down");
    await sleep(100);
    await clickNode(cell(1, "up"));
    if (p1.tracks.join() !== first3.join()) fail("playlist move up");
    await sleep(100);
    await clickNode(cell(2, "rm"));
    if (p1.tracks.length !== 2 || view.rows().length !== 2) fail("playlist remove " + p1.tracks.length);
    await clickNode(n.act[0]); // 播放
    if (!(await until(() => pl.queue.length === 2 && P.current()?.path === p1.tracks[0], 3000))) fail("playlist play button");
    await clickNode(n.act[1]); // 重命名
    await sleep(200);
    await clickNode(pls.field);
    dg.dg_debug_post_text_input(window, "Y");
    await sleep(100);
    await key("Enter");
    if (!(await until(() => /Y$/.test(p1.name), 2000))) fail("playlist rename: " + p1.name);
    if (!(rect(n.plList).h > 30)) fail("playlist sidebar list not laid out");
    // queue view: reorder / remove / jump / clear
    await clickNode(n.nav.queue);
    await sleep(200);
    if (view.mode() !== "queue" || view.rows().length !== pl.queue.length) fail("queue view rows");
    // fixtures are 1-2 s long: pause so a track ending (list loop) cannot move `cur` mid-check
    if (!pl.paused) P.togglePause();
    await sleep(100);
    const q0 = pl.queue.map((t: Track) => t.path);
    const c0 = pl.cur;
    await clickNode(cell(0, "down"));
    if (!(await until(() => pl.queue[1].path === q0[0], 2000)) || pl.cur !== (c0 === 0 ? 1 : c0 === 1 ? 0 : c0)) fail("queue move down: cur " + pl.cur);
    await sleep(100);
    await clickNode(cell(1, "up"));
    if (!(await until(() => pl.queue.map((t: Track) => t.path).join() === q0.join(), 2000))) fail("queue move up");
    await sleep(100);
    const lr2 = rect(TP.body);
    await click(lr2.x + 200, lr2.y + 20 + 40, 2);
    if (!(await until(() => pl.cur === 1, 2000))) fail("queue double-click jump: cur " + pl.cur);
    const len = pl.queue.length;
    await clickNode(cell(len - 1, "rm"));
    if (pl.queue.length !== len - 1) fail("queue remove");
    await sleep(100);
    await clickNode(n.act[0]); // 清空队列
    if (pl.queue.length !== 0 || (await sleep(150), view.rows().length !== 0)) fail("queue clear");
    P.playList(L.lib.tracks.slice(), 0);
    // delete the playlist from its header button
    store.set({ view: { kind: "playlist", arg: p1.id } });
    await sleep(150);
    await clickNode(n.act[2]);
    await sleep(250);
    if (PD.playlists().length !== 1) fail("playlist deleted without confirmation");
    await key("Escape"); // cancel keeps it
    await sleep(200);
    if (PD.playlists().length !== 1) fail("confirm cancel deleted the playlist");
    await clickNode(n.act[2]);
    await sleep(250);
    await key("Enter");
    if (!(await until(() => PD.playlists().length === 0 && store.view().kind === "all", 2000))) fail("playlist delete after confirm");
    await sleep(150);
  }
  // --- theme ----------------------------------------------------------------------------------------------------------------------
  {
    const was = store.dark();
    await clickNode(n.theme);
    await sleep(100);
    if (store.dark() === was || cfg.dark === was) fail("theme button did not switch");
    toggleTheme();
    await sleep(100);
    if (store.dark() !== was) fail("theme did not switch back");
  }
  // --- player logic (modes / queue / restore) ------------------------------------------------------------------------------
  const all = view.rows();
  {
    // play modes: cycle order, queue behaviour at the ends, shuffle keeps set + restores order
    P.setMode("seq");
    P.playList(all, 0);
    P.jumpTo(all.length - 1);
    P.next();
    if (pl.cur !== all.length - 1) fail("seq next at end must stay");
    P.setMode("loop");
    P.next();
    if (pl.cur !== 0) fail("loop next at end must wrap");
    P.setMode("one");
    P.next();
    if (pl.cur !== 1) fail("one: manual next advances");
    P.setMode("shuffle");
    if (pl.queue.length !== all.length || new Set(pl.queue).size !== all.length || pl.cur !== pl.queue.indexOf(all[1])) fail("shuffle set/current");
    P.setMode("seq");
    if (pl.queue.some((t: Track, i: number) => t !== all[i])) fail("leaving shuffle must restore order");
    P.cycleMode(); P.cycleMode(); P.cycleMode(); P.cycleMode();
    if (pl.mode !== "seq") fail("mode cycle is not 4-periodic");
    await key("Mod+M");
    if (!(await until(() => pl.mode === "loop", 1000))) fail("Ctrl+M did not cycle mode");
    P.setMode("seq");
    P.stop();
  }
  P.setMode("shuffle");
  if (pl.queue.length !== 3) fail("shuffle must keep the queue");
  P.setMode("seq");
  P.stop();
  P.playNext([all[0]]);
  if (pl.queue.length !== 4) fail("play next");
  P.enqueue([all[2]]);
  P.removeAt(4);
  if (pl.queue.length !== 4) fail("remove");
  P.flush();
  if (!(sys.readFile(configDir() + "/queue.json") ?? "").includes("a_tone.wav")) fail("queue not saved");
  P.restore();
  if (pl.queue.length !== 4 || pl.loaded) fail("restore must give the queue, paused");
  if (!/"folders"/.test(sys.readFile(configDir() + "/config.json") ?? "")) fail("config not saved");
  P.setVolume(0.63);
  P.flush();
  {
    const c = JSON.parse(sys.readFile(configDir() + "/config.json"));
    if (c.volume !== 63) fail("volume not persisted: " + c.volume);
    for (const k of ["view", "win", "sort", "cols", "scroll"]) if (k in c) fail("config must not persist " + k);
  }
  cfg.volume = 100; P.setVolume(1);
  P.flush();
  handleDrop([root + "/sub/c_tone.wav", root + "/a_tone.wav"]);
  if (pl.queue.length !== 2) fail("drop of files gave " + pl.queue.length);
  // lyrics parsing (module kept; UI comes with the lyrics view)
  {
    const r = parseLrc("[ti:x]\n[offset:500]\n[00:10.00][00:30.50]hello\n[00:10.00]你好\n[00:20]second\n");
    if (!r.synced || r.lines.length !== 3) fail("lrc lines " + r.lines.length);
    if (lineAt(r.lines, 19.6) !== 1 || lineAt(r.lines, 1) !== -1) fail("lineAt");
    const u8 = (a: ArrayLike<number>) => new Uint8Array(a).buffer;
    if (tags.decodeText(u8([0xC4, 0xE3, 0xBA, 0xC3])) !== "你好") fail("gbk");
    sys.writeFile(root + "/a_tone.lrc", "[00:00.50]one\n[00:01.00]two\n");
    clearLyricsCache();
    const lt = loadLyrics(L.ensureTrack(root + "/a_tone.wav"));
    if (!lt || lt.src !== "lrc" || lt.lines.length !== 2) fail("lrc next to file");
    sys.remove(root + "/a_tone.lrc");
  }
  const bad = L.ensureTrack("/nonexistent/x.mp3");
  P.playList([bad], 0);
  if (!(await until(() => /无法播放/.test(pl.error), 4000))) fail("playback error not shown");
  console.log("VERIFY OK");
  ui.quit(0);
}
