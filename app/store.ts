// UI state. Views read it and subscribe; logic modules never import it. set() coalesces notifications into one microtask.
import { cfg } from "./config.js";
import type { UiState } from "./model.js";

export const state: UiState = {
  view: { kind: "all", arg: null }, // kind: all | artists | albums (arg=group key) | playlist (arg=id) | queue | settings | (later: now)
  search: "",
  dark: cfg.dark === true,
  lib: 0, // library version
  data: 0, // bumps when the queue / playlists change
  rev: 0, // bumps when the playing track / library changes: songs rebinds rows
};
type Sub = (keys: Set<keyof UiState>) => void;
const subs = new Set<Sub>();
let pending: Set<keyof UiState> | null = null;
export const subscribe = (fn: Sub) => (subs.add(fn), () => subs.delete(fn));
export function set(patch: Partial<UiState>) {
  const changed: (keyof UiState)[] = [];
  for (const k of Object.keys(patch) as (keyof UiState)[]) if (state[k] !== patch[k]) (changed.push(k), ((state as any)[k] = patch[k]));
  if (!changed.length) return;
  const p = pending;
  if (p) return void changed.forEach((k) => p.add(k));
  pending = new Set(changed);
  queueMicrotask(() => {
    const keys = pending!;
    pending = null;
    subs.forEach((f) => f(keys));
  });
}
