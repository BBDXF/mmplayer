// Reactive state (drawgui/reactive signals). Data modules write the slices, views read them inside effects / JSX getters.
// Logic modules stay UI-free: they only import this file (and drawgui/reactive), never ctx or drawgui nodes.
import { signal, batch, effect } from "drawgui/reactive";
import { cfg } from "./config.js";
import type { PlayMode, Track, View } from "./model.js";

// --- UI state ---
/** kind: all | artists | albums | folders (arg = group key) | playlist (arg = id) | queue | settings | now */
export const view = signal<View>({ kind: "all", arg: null });
export const search = signal("");
export const dark = signal(cfg.dark === true);

// --- player slices (player.ts owns the writes; `pl` there is a facade over these) ---
export const cur = signal(-1);
export const paused = signal(true);
export const loaded = signal(false);
export const pos = signal(0);
export const duration = signal(0);
export const volume = signal(100);
export const muted = signal(false);
export const mode = signal<PlayMode>("seq");
export const error = signal("");
export const queue = signal<Track[]>([]);
/** bumps when the queue array is edited in place (reorder / insert / remove) or replaced */
export const queueRev = signal(0);
/** bumps on every (re)start of a track, even the same index: lyrics / cover reload */
export const trackRev = signal(0);

// --- data versions ---
export const libRev = signal(0); // library tracks / tags / scan progress changed (throttled while scanning)
export const playlistsRev = signal(0); // playlists added / renamed / edited

/** set several UI slices at once (one effect flush). */
export function set(patch: { view?: View; search?: string; dark?: boolean }) {
  batch(() => {
    if (patch.view !== undefined) view.set(patch.view);
    if (patch.search !== undefined) search.set(patch.search);
    if (patch.dark !== undefined) dark.set(patch.dark);
  });
}
/** any signal (for lookup tables) */
export type Sig = ReturnType<typeof signal<any>>;

/** A derived value with equality: effects that read it rerun only when the value really changed (computed() has none). */
export function memo<T>(fn: () => T): () => T {
  const s = signal<T>(undefined as T);
  effect(() => { s.set(fn()); });
  return s;
}
