// Idle CPU sanity: a window on the dummy video driver plus an initialised
// (idle) libmpv; measures process CPU time over 4 s. Prints IDLE_CPU_PERCENT.
import * as mpv from "mpv";
import { ui, sys, env, watchdog, makeExpect, sleep } from "./lib.js";

const T = "idle_cpu";
const expect = makeExpect(T);
watchdog(30000, T);
const limit = Number(env("MM_IDLE_LIMIT") ?? "5");

const app = ui.createApp();
const win = ui.createWindow(app, { title: "idle", width: 320, height: 200 });
const m = ui.mount(app, win, { type: "box", props: { direction: "column", width: 320, height: 200 }, children: [{ type: "label", key: "l", props: { width: 300, height: 30 }, text: "idle" }] });
ui.run(app);
mpv.create({ ao: "null" });
mpv.onEvent(() => {});
for (const p of ["time-pos", "duration", "pause", "eof-reached"]) mpv.observe(p);

await sleep(1500); // settle: first frames, library init
const c0 = sys.cpuMs();
const w0 = Date.now();
await sleep(4000);
const cpu = sys.cpuMs() - c0;
const wall = Date.now() - w0;
const pct = (cpu / wall) * 100;
console.log(`IDLE_CPU_PERCENT=${pct.toFixed(2)} (cpu ${cpu.toFixed(1)} ms over ${wall} ms)`);
expect(pct < limit, `idle CPU ${pct.toFixed(2)}% < ${limit}%`);
mpv.destroy();
console.log("TEST OK (idle_cpu)");
ui.quit(0);
