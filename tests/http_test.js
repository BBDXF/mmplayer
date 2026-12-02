// http module against tests/http_server.py (base URL in $MM_HTTP_BASE).
import * as http from "http";
import { ui, env, watchdog, makeExpect, sleep } from "./lib.js";

const T = "http";
const expect = makeExpect(T);
watchdog(40000, T);
const base = env("MM_HTTP_BASE");
const app = ui.createApp();
ui.run(app);

const r = await http.request({ url: base + "/hello" });
expect(r.status === 200 && r.body === "hello mmplayer", `GET text (${r.status} ${JSON.stringify(r.body)})`);
expect(r.headers["x-test"] === "yes", "response headers lower-cased");

const b = await http.request({ url: base + "/bin", as: "arraybuffer" });
const u8 = new Uint8Array(b.body);
expect(b.body instanceof ArrayBuffer && u8.length === 256 && u8[0] === 0 && u8[255] === 255, "GET arraybuffer 256 bytes");

const p = await http.request({ method: "POST", url: base + "/echo", headers: { "X-Custom": "abc", "Content-Type": "text/plain" }, body: "ping-body" });
const j = JSON.parse(p.body);
expect(j.method === "POST" && j.body === "ping-body" && j.x_custom === "abc", `POST echo ${p.body}`);

const nf = await http.request({ url: base + "/missing" });
expect(nf.status === 404, "404 is a resolved response, not an exception");

const rd = await http.request({ url: base + "/redirect" });
expect(rd.status === 200 && rd.body === "hello mmplayer", "redirect followed");

// concurrency: 12 parallel requests (4 workers)
const many = await Promise.all(Array.from({ length: 12 }, (_, i) => http.request({ url: base + "/echo?i=" + i, method: "POST", body: "n" + i })));
expect(many.every((m, i) => JSON.parse(m.body).body === "n" + i), "12 concurrent requests all correct");

// timeout
let err = null;
const t0 = Date.now();
try {
  await http.request({ url: base + "/slow", timeout: 400 });
} catch (e) {
  err = e;
}
expect(err && err.name === "TimeoutError" && Date.now() - t0 < 3000, `timeout rejects (${err && err.name})`);

// cancel
const pr = http.request({ url: base + "/slow" });
await sleep(150);
pr.cancel();
err = null;
const t1 = Date.now();
try {
  await pr;
} catch (e) {
  err = e;
}
expect(err && err.name === "AbortError" && Date.now() - t1 < 3000, `cancel rejects (${err && err.name})`);

// connection refused
err = null;
try {
  await http.request({ url: "http://127.0.0.1:9/", timeout: 2000 });
} catch (e) {
  err = e;
}
expect(err && err.name === "NetworkError", `connection refused rejects (${err && err.name})`);

console.log("TEST OK (http)");
ui.quit(0);
