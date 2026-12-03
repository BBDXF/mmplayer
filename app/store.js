// UI state. Views read it and subscribe; logic modules never import it. set() coalesces notifications into one microtask.
import { cfg } from "./config.js";

export const state = {
  view: { kind: ["settings", "artists", "albums", "folders", "queue", "now", "playlist"].includes(cfg.view?.kind) ? cfg.view.kind : "all", arg: cfg.view?.arg || null }, // kind: all | artists | albums (arg=group key) | playlist (arg=id) | queue | settings | (later: now)
  search: "",
  dark: cfg.dark === true,
  lib: 0, // library version
  data: 0, // bumps when the queue / playlists change
  rev: 0, // bumps when the playing track / library changes: songs rebinds rows
};
const subs = new Set();
let pending = null;
export const subscribe = (fn) => (subs.add(fn), () => subs.delete(fn));
export function set(patch) {
  const changed = [];
  for (const k of Object.keys(patch)) if (state[k] !== patch[k]) (changed.push(k), (state[k] = patch[k]));
  if (!changed.length) return;
  if (pending) return void changed.forEach((k) => pending.add(k));
  pending = new Set(changed);
  queueMicrotask(() => {
    const keys = pending;
    pending = null;
    subs.forEach((f) => f(keys));
  });
}
