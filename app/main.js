// mmplayer P1 - minimal player: track list, play/pause, seek slider, time, volume.
//   mmplayer [folder]        (no folder: use the "Open folder" button or pass one)
// MMPLAYER_VERIFY=1 runs a scripted self-check and exits 0/1 (used by ctest).
import * as ui from "drawgui";
import { dg } from "drawgui";
import * as mpv from "mpv";
import * as sys from "sys";

const VERIFY = ui.env("MMPLAYER_VERIFY") === "1";
const W = 640, H = 480;
const AUDIO = new Set(["mp3", "flac", "wav", "ogg", "opus", "m4a", "aac", "wma", "ape", "aiff"]);

const st = { tracks: [], current: -1, paused: true, duration: 0, pos: 0, volume: 100 };

// --- app + window -------------------------------------------------------------
const app = ui.createApp();
{
  const win = ui.env("OS") === "Windows_NT";
  const dir = ui.env("DG_FONT_DIR") ?? (win ? "C:\\Windows\\Fonts" : "/usr/share/fonts");
  const families = ["Noto Sans CJK SC", "Noto Sans", "DejaVu Sans", "Segoe UI", "Microsoft YaHei", "Arial"];
  if (!families.some((f) => dg.dg_app_add_font(app, dir, f) === 0)) console.log("warning: no font family found; text will not render");
}
const window = ui.createWindow(app, { title: "mmplayer", width: W, height: H, resizable: false });

let list, btnPlay, btnOpen, seek, timeLbl, volume, status;
const spec = {
  type: "box",
  props: { direction: "column", width: W, height: H, gap: 8, padding_l: 8, padding_t: 8, padding_r: 8 },
  children: [
    {
      type: "box", key: "top", props: { direction: "row", gap: 8, width: W - 16, height: 36 },
      children: [
        { type: "button", key: "open", props: { width: 120, height: 32 }, text: "Open folder", ref: (n) => (btnOpen = n) },
        { type: "label", key: "status", props: { width: W - 150, height: 32 }, text: "", ref: (n) => (status = n) },
      ],
    },
    { type: "list", key: "list", props: { width: W - 16, height: 330 }, ref: (n) => (list = n) },
    {
      type: "box", key: "bar", props: { direction: "row", gap: 8, width: W - 16, height: 36 },
      children: [
        { type: "button", key: "play", props: { width: 80, height: 32 }, text: "Play", ref: (n) => (btnPlay = n) },
        { type: "slider", key: "seek", props: { width: 340, height: 32, min_value: 0, max_value: 1, step: 0.001, value: 0 }, ref: (n) => (seek = n) },
        { type: "label", key: "time", props: { width: 150, height: 32 }, text: "0:00 / 0:00", ref: (n) => (timeLbl = n) },
      ],
    },
    {
      type: "box", key: "vol", props: { direction: "row", gap: 8, width: W - 16, height: 36 },
      children: [
        { type: "label", key: "vl", props: { width: 80, height: 32 }, text: "Volume" },
        { type: "slider", key: "vs", props: { width: 340, height: 32, min_value: 0, max_value: 1, step: 0.01, value: 1 }, ref: (n) => (volume = n) },
      ],
    },
  ],
};
ui.mount(app, window, spec);
ui.run(app);

// --- helpers -------------------------------------------------------------------
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const base = (p) => p.slice(p.lastIndexOf("/") + 1);
function refreshTime() {
  ui.setText(timeLbl, `${fmt(st.pos)} / ${fmt(st.duration)}`);
}
function setStatus(t) {
  ui.setText(status, t);
}

function loadFolder(dir) {
  dir = dir.replace(/\\/g, "/").replace(/\/+$/, "");
  const entries = sys.readdir(dir);
  if (!entries) return setStatus("cannot read " + dir);
  st.tracks = entries
    .filter((e) => !e.dir && AUDIO.has(e.name.split(".").pop().toLowerCase()))
    .map((e) => ({ path: dir + "/" + e.name, title: e.name }));
  ui.check(dg.dg_list_update_items(list, 0, st.tracks.map((t) => t.title), st.tracks.length), "list update");
  setStatus(`${st.tracks.length} tracks - ${dir}`);
}

function play(i) {
  if (i < 0 || i >= st.tracks.length) return;
  st.current = i;
  st.pos = 0;
  st.duration = 0;
  mpv.command(["loadfile", st.tracks[i].path]);
  mpv.setProperty("pause", false);
  setStatus("Playing: " + st.tracks[i].title);
}
function togglePause() {
  if (st.current < 0) return play(0);
  mpv.setProperty("pause", !st.paused);
}
function seekTo(frac) {
  if (st.duration > 0) mpv.command(["seek", String(frac * st.duration), "absolute"]);
}
function setVolume(frac) {
  st.volume = Math.round(frac * 100);
  mpv.setProperty("volume", st.volume);
}

// --- mpv events (delivered on the main thread via dg_wake) ---------------------------
const ao = ui.env("MMPLAYER_AO"); // e.g. "null" for headless runs
mpv.create(ao ? { ao } : {});
mpv.onEvent((e) => {
  if (e.event === "property-change") {
    if (e.name === "time-pos" && e.value !== null) {
      st.pos = e.value;
      if (st.duration > 0) ui.setProp(seek, "value", Math.min(1, st.pos / st.duration));
      refreshTime();
    } else if (e.name === "duration" && e.value !== null) {
      st.duration = e.value;
      refreshTime();
    } else if (e.name === "pause") {
      st.paused = e.value === true;
      ui.setText(btnPlay, st.paused ? "Play" : "Pause");
    }
  } else if (e.event === "end-file" && e.reason === "eof") {
    if (st.current + 1 < st.tracks.length) play(st.current + 1);
    else setStatus("Finished");
  } else if (e.event === "end-file" && e.reason === "error") {
    setStatus("Error: " + (e.error ?? "cannot play") + " - " + base(st.tracks[st.current]?.path ?? ""));
  }
});
for (const p of ["time-pos", "duration", "pause"]) mpv.observe(p);

// --- UI events -----------------------------------------------------------------------
ui.on(btnPlay, "click", togglePause);
ui.on(list, "list_select", (e) => {
  if (e.clicks >= 1) play(e.item);
});
ui.on(seek, "slider_changed", () => seekTo(ui.getSlider(seek)));
ui.on(volume, "slider_changed", () => setVolume(ui.getSlider(volume)));
ui.on(btnOpen, "click", () => {
  const r = dg.dg_window_show_open_folder_dialog(window, 0, null);
  if (r.status < 0) setStatus("cannot open dialog: " + dg.dg_last_error());
});
ui.on(window, "file_dialog", (e) => {
  if (e.y !== 0) return; // canceled / error
  const t = dg.dg_event_get_text(app, e.item_key, 0);
  if (t.status >= 0) loadFolder(t.text);
});
ui.on(window, "window_closed", () => ui.quit(0));

const folder = ui.argv[1];
if (folder) loadFolder(folder);
else setStatus("Open a folder with music");

// --- scripted self-check ---------------------------------------------------------------
async function verify() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (cond, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (cond()) return true;
    return false;
  };
  const fail = (m) => {
    console.log("VERIFY FAIL: " + m);
    ui.quit(1);
    throw new Error(m);
  };
  setTimeout(() => fail("watchdog 30 s"), 30000);
  if (st.tracks.length !== 2) fail(`expected 2 tracks, got ${st.tracks.length}`);
  play(0);
  if (!(await until(() => st.duration > 1.5 && st.pos > 0.2, 5000))) fail(`no playback progress (dur ${st.duration} pos ${st.pos})`);
  const v = ui.getSlider(seek);
  if (!(v > 0)) fail("seek slider did not follow time-pos: " + v);
  togglePause();
  if (!(await until(() => st.paused, 2000))) fail("pause did not take effect");
  togglePause();
  if (!(await until(() => !st.paused, 2000))) fail("resume did not take effect");
  seekTo(0.5);
  if (!(await until(() => st.pos >= 0.9, 3000))) fail("seek failed, pos " + st.pos);
  setVolume(0.3);
  if (Math.round(mpv.getProperty("volume")) !== 30) fail("volume not applied");
  if (!(await until(() => st.current === 1, 8000))) fail("did not advance to the next track after EOF");
  console.log("VERIFY OK");
  ui.quit(0);
}
if (VERIFY) verify();
