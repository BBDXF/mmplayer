// Shared helpers for the mmplayer ctest scripts (run with `mmplayer script.js`).
import * as ui from "drawgui";
import * as sys from "sys";

export const env = ui.env;

/** Fails the whole process (exit 1) if `ms` elapse before the test calls pass(). */
export function watchdog(ms, name) {
  setTimeout(() => {
    console.log(`TEST FAIL (${name}): watchdog ${ms} ms`);
    ui.quit(1);
  }, ms);
}

export function makeExpect(name) {
  let n = 0;
  const expect = (cond, msg) => {
    n++;
    if (!cond) {
      console.log(`TEST FAIL (${name}): ${msg}`);
      ui.quit(1);
      throw new Error(msg);
    }
    console.log(`  ok ${n}: ${msg}`);
  };
  return expect;
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Polls `cond` every 10 ms until truthy; resolves with its value or null on timeout. */
export async function waitFor(cond, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const v = cond();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(10);
  }
}

/** 16-bit mono PCM WAV of a sine wave, as an ArrayBuffer. */
export function sineWav(freq, seconds, rate = 22050) {
  const n = Math.floor(rate * seconds);
  const buf = new ArrayBuffer(44 + n * 2);
  const dv = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  dv.setUint32(4, 36 + n * 2, true);
  str(8, "WAVEfmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // mono
  dv.setUint32(24, rate, true);
  dv.setUint32(28, rate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  str(36, "data");
  dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), true);
  return buf;
}

export { sys, ui };
