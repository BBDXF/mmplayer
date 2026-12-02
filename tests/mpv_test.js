// mpv bridge: play a generated WAV with ao=null; time-pos advances (<= 4 Hz),
// pause/seek work, end-file(eof) arrives, a bad file yields end-file(error).
import * as mpv from "mpv";
import { ui, sys, env, watchdog, makeExpect, waitFor, sleep } from "./lib.js";

const T = "mpv";
const expect = makeExpect(T);
watchdog(30000, T);

const media = env("MM_TEST_MEDIA");
const app = ui.createApp();
ui.run(app);

const events = [];
mpv.create({ ao: "null" });
mpv.onEvent((e) => events.push({ ...e, t: Date.now() }));
for (const p of ["time-pos", "duration", "pause", "eof-reached"]) mpv.observe(p);

const has = (fn) => events.find(fn);
const t0 = Date.now();
mpv.command(["loadfile", media + "/a_tone.wav"]);
expect(await waitFor(() => has((e) => e.event === "file-loaded"), 5000), "file-loaded event");

const dur = mpv.getProperty("duration");
expect(Math.abs(dur - 2.0) < 0.1, `duration ~2 s (got ${dur})`);

await waitFor(() => events.filter((e) => e.name === "time-pos" && e.value !== null).length >= 2, 3000);
const tp = events.filter((e) => e.name === "time-pos" && e.value !== null);
expect(tp.length >= 2, `time-pos events arrived (${tp.length})`);
expect(tp[tp.length - 1].value > tp[0].value, `time-pos advances (${tp[0].value} -> ${tp[tp.length - 1].value})`);

// throttle: over the first ~1.2 s of playback no more than 4 Hz (+2 slack)
await sleep(600);
const win = events.filter((e) => e.name === "time-pos" && e.t - t0 < 1500);
const span = (Math.max(...win.map((e) => e.t)) - Math.min(...win.map((e) => e.t))) / 1000;
expect(win.length <= Math.ceil(span * 4) + 2, `time-pos throttled: ${win.length} events in ${span.toFixed(2)} s`);

// pause: property event + position stops
mpv.setProperty("pause", true);
expect(await waitFor(() => has((e) => e.name === "pause" && e.value === true), 2000), "pause=true event");
expect(mpv.getProperty("pause") === true, "getProperty(pause) is true");
const p1 = mpv.getProperty("time-pos");
await sleep(400);
const p2 = mpv.getProperty("time-pos");
expect(Math.abs(p2 - p1) < 0.02, `position frozen while paused (${p1} / ${p2})`);
mpv.setProperty("pause", false);

// seek into the second half, then expect natural EOF
mpv.command(["seek", "1.0", "absolute"]);
expect(await waitFor(() => (mpv.getProperty("time-pos") ?? 0) >= 0.95, 2000), "seek to 1.0 s");
const eof = await waitFor(() => has((e) => e.event === "end-file"), 5000);
expect(eof && eof.reason === "eof", `end-file reason eof (got ${eof && eof.reason})`);

// error path
events.length = 0;
mpv.command(["loadfile", media + "/does-not-exist.wav"]);
const bad = await waitFor(() => has((e) => e.event === "end-file"), 5000);
expect(bad && bad.reason === "error", `missing file -> end-file error (${bad && bad.reason})`);

// property set/get roundtrip
mpv.setProperty("volume", 42);
expect(Math.round(mpv.getProperty("volume")) === 42, "volume roundtrip");

mpv.destroy();
console.log("TEST OK (mpv)");
ui.quit(0);
