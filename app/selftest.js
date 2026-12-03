// MMPLAYER_SHOTS=<dir> screenshots and MMPLAYER_VERIFY=1 scripted self-check (kept out of main.js).
import * as ui from "drawgui";
import { dg } from "drawgui";
import * as sys from "sys";
import { window, theme_ } from "./ctx.js";
import { norm, join, base } from "./util.js";
import { cfg, configDir } from "./config.js";
import * as tags from "tags";
import { parseLrc, lineAt, loadLyrics, clearLyricsCache } from "./lyrics.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function run(A, o) {
  if (o.SHOTS) shots(A, o);
  if (o.VERIFY) verify(A, o);
}

async function shots(A, o) {
  const { V, P, L, pl, N } = A;
  const dir = o.SHOTS;
  sys.mkdir(dir);
  const snap = async (name) => {
    await sleep(500);
    const png = dg.dg_debug_capture_png(window);
    if (png) sys.writeFile(`${dir}/${name}.png`, png);
    else console.log("capture failed " + name);
  };
  for (let i = 0; i < 100 && L.lib.scanning; i++) await sleep(100);
  if (!L.playlists.length) L.createPlaylist("我的收藏", L.lib.tracks.slice(0, 4).map((t) => t.path));
  V.refreshPlaylists();
  for (const dark of [false, true]) {
    const tag = dark ? "dark" : "light";
    if (theme_.dark !== dark) V.toggleTheme(o.titlebar);
    V.go("all");
    await snap(`${tag}-all`);
    P.playList(V.V.rows, 1);
    pl.paused = false; pl.pos = 83; pl.duration = 232;
    P.onPlayer; V.renderBar();
    await snap(`${tag}-playing`);
    V.go("playlist", { id: L.playlists[0].id }); await snap(`${tag}-playlist`);
    V.go("artists"); await snap(`${tag}-artists`);
    V.go("albums"); await snap(`${tag}-albums`);
    V.go("queue"); await snap(`${tag}-queue`);
    if (!pl.paused) P.togglePause();
    await sleep(300);
    pl.pos = 83; A.LV.onPos();
    V.go("now"); await snap(`${tag}-now`);
    {
      const lt = L.lib.tracks.find((t) => t.path.includes("七里香"));
      if (lt) { P.playList([lt], 0); await sleep(600); if (!pl.paused) P.togglePause(); pl.pos = 2.5; A.LV.onPos(); V.go("now"); await sleep(700); A.LV.onPos(); await snap(`${tag}-now-lyrics`); }
    }
    P.enqueue(L.lib.tracks.slice(5, 9));
    V.go("group", { from: "albums", key: L.albums()[1].key, label: L.albums()[1].label }); await snap(`${tag}-album`);
    V.go("settings"); await snap(`${tag}-settings`);
    P.setMode("shuffle");
    V.go("all");
    dg.dg_list_set_selected(V.tableList(), 2);
    await snap(`${tag}-shuffle`);
    P.setMode("seq");
  }
  console.log("SHOTS DONE");
  ui.quit(0);
}

async function verify(A, o) {
  const { V, P, L, pl, N, handleDrop } = A;
  const until = async (cond, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (cond()) return true;
    return false;
  };
  const fail = (m) => {
    console.log("VERIFY FAIL: " + m);
    ui.quit(1);
    throw new Error(m);
  };
  setTimeout(() => fail("watchdog 40 s"), 40000);
  const root = norm(ui.argv[1] ?? "");
  L.setFolders([root]);
  if (!(await until(() => !L.lib.scanning && L.lib.tracks.length === 3, 8000))) fail(`expected 3 tracks (recursive), got ${L.lib.tracks.length}`);
  const dur = L.lib.tracks.map((t) => Math.round(t.dur)).sort().join();
  if (dur !== "1,1,2") fail("durations from tags: " + dur);
  // views + search
  V.go("all");
  if (V.V.rows.length !== 3) fail("table rows " + V.V.rows.length);
  V.V.query = "c_tone"; V.refreshTable();
  if (V.V.rows.length !== 1) fail("search filter gave " + V.V.rows.length);
  V.V.query = ""; ui.setText(N.search, ""); V.refreshTable();
  dg.dg_list_set_selected(V.tableList(), 1); V.refreshTable();
  if (dg.dg_list_get_selected(V.tableList()) !== 1) fail("table selection lost on refresh");
  for (const k of ["artists", "albums", "folders"]) { V.go(k); if (!V.V.groupRows.length) fail("no groups in " + k); }
  if (V.V.groupRows.length !== 2) fail("folders view expected 2 groups, got " + V.V.groupRows.length);
  V.go("all");
  // playback, advance, modes
  const all = V.V.rows;
  P.setMode("seq");
  P.playList(all, 0);
  if (!(await until(() => pl.duration > 0.5 && pl.pos > 0.1, 5000))) fail(`no playback progress (dur ${pl.duration} pos ${pl.pos})`);
  if (!(ui.getSlider(N.seek) > 0)) fail("seek slider did not follow time-pos");
  P.togglePause();
  if (!(await until(() => pl.paused, 2000))) fail("pause did not take effect");
  P.togglePause();
  if (!(await until(() => !pl.paused, 2000))) fail("resume did not take effect");
  P.setVolume(0.3);
  if (Math.round(mpvVol()) !== 30) fail("volume not applied");
  {
    const key = async (k) => { dg.dg_debug_post_key(window, 1, k); dg.dg_debug_post_key(window, 0, k); await sleep(150); };
    await key("Space");
    if (!(await until(() => pl.paused, 2000))) fail("Space shortcut did not pause");
    await key("Space");
    if (!(await until(() => !pl.paused, 2000))) fail("Space shortcut did not resume");
    const m0 = pl.muted;
    await key("M");
    if (pl.muted === m0) fail("M shortcut did not toggle mute");
    await key("M");
    dg.dg_node_focus(N.search);
    await key("M");
    if (pl.muted !== m0) fail("M must not toggle mute while the search field has focus");
    dg.dg_window_clear_focus(window);
  }
  if (!(await until(() => pl.cur === 1, 8000))) fail("did not advance to the next track after EOF");
  P.setMode("shuffle");
  if (pl.queue.length !== 3 || P.current() !== all[1]) fail("shuffle must keep the current track");
  P.setMode("seq");
  if (pl.queue.map((t) => t.path).join() !== all.map((t) => t.path).join()) fail("leaving shuffle must restore the order");
  // queue editing
  P.stop();
  P.playNext([all[0]]);
  if (pl.queue.length !== 4 || pl.queue[pl.cur + 1] !== all[0]) fail("play next");
  P.enqueue([all[2]]);
  const j = P.move(0, 1);
  if (j !== 1) fail("move");
  P.removeAt(4);
  if (pl.queue.length !== 4) fail("remove");
  // playlists
  const p = L.createPlaylist("verify", [all[0].path, all[1].path]);
  V.refreshPlaylists();
  V.go("playlist", { id: p.id });
  if (V.V.rows.length !== 2) fail("playlist view rows " + V.V.rows.length);
  L.flushPlaylists();
  if (!/verify/.test(sys.readFile(configDir() + "/playlists.json") ?? "")) fail("playlists not saved");
  V.deletePlaylist(p);
  // remember state
  P.flush();
  const saved = sys.readFile(configDir() + "/queue.json") ?? "";
  if (!saved.includes("a_tone.wav")) fail("queue not saved");
  P.restore();
  if (pl.queue.length !== 4 || pl.loaded) fail("restore must give the queue, paused");
  if (!/"folders"/.test(sys.readFile(configDir() + "/config.json") ?? "")) fail("config not saved");
  // drop: files play
  handleDrop([root + "/sub/c_tone.wav", root + "/a_tone.wav"]);
  if (pl.queue.length !== 2) fail("drop of files gave " + pl.queue.length);
  // folder browser fallback
  V.openBrowser();
  if (!V.isBrowserOpen() || !V.browse(norm(root + "/.."))) fail("browser");
  if (!/个音频文件/.test(V.binfoText)) fail("browser info " + V.binfoText);
  V.closeBrowser();
  if (V.isBrowserOpen()) fail("browser stayed open");
  // lyrics: LRC parsing (multi stamps, offset, translation, BOM / GBK decoding)
  {
    const r = parseLrc("[ti:x]\n[offset:500]\n[00:10.00][00:30.50]hello\n[00:10.00]你好\n[00:20]second\n");
    if (!r.synced || r.lines.length !== 3) fail("lrc lines " + r.lines.length);
    if (Math.abs(r.lines[0].t - 9.5) > 1e-6 || r.lines[0].tr !== "你好" || Math.abs(r.lines[2].t - 30) > 1e-6) fail("lrc stamps/offset/translation " + JSON.stringify(r.lines));
    if (lineAt(r.lines, 19.6) !== 1 || lineAt(r.lines, 1) !== -1) fail("lineAt");
    if (parseLrc("a\nb").synced !== false) fail("plain lyrics");
    const u8 = (a) => new Uint8Array(a).buffer;
    if (tags.decodeText(u8([0xEF, 0xBB, 0xBF, 0xE4, 0xBD, 0xA0])) !== "你") fail("utf8 bom");
    if (tags.decodeText(u8([0xFF, 0xFE, 0x60, 0x4F])) !== "你") fail("utf16 le bom");
    if (tags.decodeText(u8([0xC4, 0xE3, 0xBA, 0xC3])) !== "你好") fail("gbk");
    sys.writeFile(root + "/a_tone.lrc", "[00:00.50]one\n[00:01.00]two\n");
    clearLyricsCache();
    const lt = loadLyrics(L.ensureTrack(root + "/a_tone.wav"));
    if (!lt || lt.src !== "lrc" || lt.lines.length !== 2) fail("lrc next to file");
    sys.remove(root + "/a_tone.lrc");
  }
  // unplayable file shows an error
  const bad = L.ensureTrack("/nonexistent/x.mp3");
  P.playList([bad], 0);
  if (!(await until(() => /无法播放/.test(pl.error), 4000))) fail("playback error not shown");
  console.log("VERIFY OK");
  ui.quit(0);
}
import * as mpv from "mpv";
const mpvVol = () => mpv.getProperty("volume");
