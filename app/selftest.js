// MMPLAYER_VERIFY=1 scripted self-check of the real shell (ctest app_smoke) and MMPLAYER_SHOT=<png> single screenshot.
import * as ui from "drawgui";
import { dg } from "drawgui";
import * as sys from "sys";
import * as mpv from "mpv";
import * as tags from "tags";
import { window } from "./ctx.js";
import { norm } from "./util.js";
import { cfg, configDir } from "./config.js";
import { parseLrc, lineAt, loadLyrics, clearLyricsCache } from "./lyrics.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (cond, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (cond()) return true;
  return false;
};

export async function shot({ L, P, pl, view }, path) {
  await until(() => !L.lib.scanning && L.lib.tracks.length > 0, 8000);
  await sleep(300);
  if (L.lib.tracks.length) {
    P.playList(view.rows(), Math.min(1, view.rows().length - 1));
    await sleep(700);
    if (!pl.paused) P.togglePause();
    pl.pos = 83; pl.duration = 232;
    P.onPlayer; // eslint: pos shown by next event
  }
  await sleep(700);
  const png = dg.dg_debug_capture_png(window);
  if (png) sys.writeFile(path, png);
  else console.log("capture failed");
  console.log("SHOT DONE " + path);
  ui.quit(0);
}

export async function verify(A) {
  const { n, view, store, L, P, pl, handleDrop, toggleTheme } = A;
  const fail = (m) => {
    console.log("VERIFY FAIL: " + m);
    ui.quit(1);
    throw new Error(m);
  };
  setTimeout(() => fail("watchdog 40 s"), 40000);
  const rect = (node) => dg.dg_node_get_rect(node);
  const mid = (node) => { const r = rect(node); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };
  const click = async (x, y, times = 1) => {
    x = Math.round(x); y = Math.round(y);
    dg.dg_debug_warp_pointer(window, x, y);
    for (let i = 0; i < times; i++) {
      dg.dg_debug_post_pointer_button_ex(window, 1, x, y, 1, 0);
      dg.dg_debug_post_pointer_button_ex(window, 0, x, y, 1, 0);
      await sleep(40);
    }
    await sleep(120);
  };
  const clickNode = (node, times) => { const m = mid(node); return click(m.x, m.y, times); };
  const key = async (k) => { dg.dg_debug_post_key(window, 1, k); dg.dg_debug_post_key(window, 0, k); await sleep(150); };

  const root = norm(ui.argv[1] ?? "");
  L.setFolders([root]);
  if (!(await until(() => !L.lib.scanning && L.lib.tracks.length === 3, 8000))) fail(`expected 3 tracks (recursive), got ${L.lib.tracks.length}`);
  const dur = L.lib.tracks.map((t) => Math.round(t.dur)).sort().join();
  if (dur !== "1,1,2") fail("durations from tags: " + dur);

  // --- shell: table fills the page, titlebar, nav, search -------------------------------------------------------------------
  await sleep(300);
  const T = view.table;
  if (view.rows().length !== 3) fail("table rows " + view.rows().length);
  const tr = rect(T.root), pr = rect(n.page), br = rect(n.bar);
  if (!(tr.w > 400 && tr.h > 150)) fail(`table not laid out: ${JSON.stringify(tr)}`);
  if (Math.abs(tr.h - pr.h) > 4 || Math.abs(tr.w - (pr.w - 48)) > 4) fail(`table does not fill the page: table ${JSON.stringify(tr)} page ${JSON.stringify(pr)}`);
  if (br.y + br.h > rect(n.root).y + rect(n.root).h + 1 || br.h < 60) fail("player bar not at the bottom " + JSON.stringify(br));
  if (!n.titlebar) fail("no titlebar");
  const widthSum = T.widths().reduce((a, b) => a + b, 0);
  if (Math.abs(widthSum - T.viewportWidth()) > 4) fail(`flex columns do not fill the viewport: ${widthSum} vs ${T.viewportWidth()}`);
  store.set({ search: "c_tone" });
  await sleep(100);
  if (view.rows().length !== 1) fail("search filter gave " + view.rows().length);
  store.set({ search: "" });
  await sleep(100);
  if (view.rows().length !== 3) fail("search clear gave " + view.rows().length);

  // --- sort by header click ----------------------------------------------------------------------------------------------------
  const hdr = rect(T.header);
  const w = T.widths();
  const colX = (c) => hdr.x + w.slice(0, c).reduce((a, b) => a + b, 0) + w[c] / 2;
  const titles = () => view.rows().map((t) => t.title).join("|");
  await click(colX(1), hdr.y + hdr.h / 2);
  const asc = [...view.rows()].map((t) => t.title.toLowerCase());
  if (asc.join() !== [...asc].sort().join() || cfg.sort.all?.c !== 1) fail("header click did not sort ascending: " + titles());
  await click(colX(1), hdr.y + hdr.h / 2);
  const desc = view.rows().map((t) => t.title.toLowerCase());
  if (desc.join() !== [...asc].reverse().join() || cfg.sort.all.asc !== false) fail("second header click did not sort descending: " + titles());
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
  cfg.sort = { all: { c: 0, asc: true } };
  view.refresh();

  // --- play: double-click a row, Enter on the keyboard selection ---------------------------------------------------------
  P.setMode("seq");
  const lr = rect(T.list);
  await click(lr.x + 200, lr.y + 20, 2);
  if (!(await until(() => P.current() && P.current().path === view.rows()[0].path, 3000))) fail("double-click did not play row 0");
  if (pl.queue.length !== 3) fail("double-click must queue the whole list, got " + pl.queue.length);
  if (!(await until(() => pl.duration > 0.5 && pl.pos > 0.1, 5000))) fail(`no playback progress (dur ${pl.duration} pos ${pl.pos})`);
  if (!(ui.getSlider(n.seek) > 0)) fail("seek slider did not follow time-pos");
  if (T.stateOf(0) === undefined) fail("playing row not materialised");
  dg.dg_node_focus(T.list);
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
  // --- theme ----------------------------------------------------------------------------------------------------------------------
  {
    const was = store.state.dark;
    await clickNode(n.theme);
    await sleep(100);
    if (store.state.dark === was || cfg.dark === was) fail("theme button did not switch");
    toggleTheme();
    await sleep(100);
    if (store.state.dark !== was) fail("theme did not switch back");
  }
  // --- player logic (modes / queue / restore) ------------------------------------------------------------------------------
  const all = view.rows();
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
  handleDrop([root + "/sub/c_tone.wav", root + "/a_tone.wav"]);
  if (pl.queue.length !== 2) fail("drop of files gave " + pl.queue.length);
  // lyrics parsing (module kept; UI comes with the lyrics view)
  {
    const r = parseLrc("[ti:x]\n[offset:500]\n[00:10.00][00:30.50]hello\n[00:10.00]你好\n[00:20]second\n");
    if (!r.synced || r.lines.length !== 3) fail("lrc lines " + r.lines.length);
    if (lineAt(r.lines, 19.6) !== 1 || lineAt(r.lines, 1) !== -1) fail("lineAt");
    const u8 = (a) => new Uint8Array(a).buffer;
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
