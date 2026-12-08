// Now-playing page: large cover + track info + lyrics list (synced lines padded with PAD blank rows so the first/last line can sit centred).
// Everything follows signals (vm.ts: track / lyr / lyricLine); the only imperative bits are the recycled lyric rows and scroll-to-centre.
import * as ui from "drawgui";
import { render } from "drawgui/jsx";
import { effect, signal, untrack } from "drawgui/reactive";
import { coverBytes } from "./covers.js";
import * as CV from "./coverview.js";
import * as P from "./player.js";
import * as S from "./store.js";
import * as VM from "./vm.js";

export const SIZE = 280;
const GLOW = 48, BLUR = 10, GLOW_PX = 240; // halo around the cover: the cover enlarged + blurred (decoded small, so the blur stays cheap)
const PAD = 5, ROW = 56, FOLLOW_PAUSE = 3000, CENTRE = 2;

export const showLyrics = signal(true);

export function create(parent: ui.Node) {
  const lines = () => VM.lyr()?.lines ?? [];
  const pad = () => (VM.lyr()?.synced ? PAD : 0);
  let pausedUntil = 0; // manual scrolling pauses auto-follow
  let root!: ui.Box, img!: ui.Image, glow!: ui.Image, list!: ui.List;
  const rowsState = new Map<number, { root: ui.Node; row: number; text: ui.Text; tr: ui.Text }>(); // row root handle -> row widgets

  const bindRow = (row: number, r: ui.Node) => {
    let st = rowsState.get(r.handle);
    if (!st) {
      const box = ui.box(r, { class: "row-box", direction: "column", justify: "center", width: "100%", height: ROW, padding_l: 16, padding_r: 16, gap: 2 });
      rowsState.set(r.handle, (st = { root: r, row, text: ui.text(box, { class: "lyr-text", width: "100%" }), tr: ui.text(box, { class: "lyr-tr", width: "100%" }) }));
    }
    st.row = row;
    const synced = !!VM.lyr()?.synced, cur = VM.lyricLine.peek();
    const i = row - pad();
    const l = lines()[i];
    r.set("class", "lyr-row" + (synced && i === cur ? " cur" : "") + (synced && l && i < cur ? " past" : ""));
    st.text.set("text", l ? l.text : "");
    st.tr.set("text", l && l.tr ? l.tr : "");
    st.tr.set("visible", !!(l && l.tr));
  };

  render(() => (
    <box class="now-view" ref={(b) => { root = b; }} direction="row" align="center" justify="center" width="100%" height="100%" grow={1} shrink={1} gap={() => (showLyrics() ? 40 : 0)}
      visible={() => S.view().kind === "now"}>
      <box class="now-side" direction="column" align="center" justify="center" width={SIZE + 2 * GLOW} shrink={0} gap={16}>
        <box class="now-glow" width={SIZE + 2 * GLOW} height={SIZE + 2 * GLOW} shrink={0} overflow="clip">
          <image class="now-glow-img" width={SIZE + 2 * GLOW} height={SIZE + 2 * GLOW} image_fit="cover" image_blur={BLUR} visible={false} ref={(i) => { glow = i; }} />
          <box class="cover now-cover" margin_l={GLOW} margin_t={GLOW} width={SIZE} height={SIZE} overflow="clip">
            <image width={SIZE} height={SIZE} image_fit="cover" visible={false} ref={(i) => { img = i; }} />
            <text class="cover-note-big" width={SIZE} height={SIZE} text_align="center" text="♪" visible={() => !VM.hasCover()} />
          </box>
        </box>
        <box direction="column" justify="center" width={SIZE} shrink={1} gap={6}>
          <text class="now-title" width="100%" text={() => VM.track()?.title ?? "未在播放"} />
          <text class="now-artist" width="100%" text={() => VM.track()?.artist ?? ""} />
          <text class="page-sub" width="100%" text={() => VM.track()?.album ?? ""} />
        </box>
      </box>
      <box direction="column" grow={1} shrink={1} min_width={0} height="100%" visible={showLyrics}>
        <text class="lyr-empty" width="100%" height="100%" text_align="center" text="暂无歌词" visible={() => !VM.lyr()} />
        <list class="lyr-list" width="100%" grow={1} shrink={1} min_height={0} visible={() => !!VM.lyr()} ref={(l) => { list = l; }}
          rowHeight={ROW}
          provider={{
            count: () => { const l = VM.lyr(); return l ? l.lines.length + 2 * pad() : 0; },
            key: (i: number) => i + 1,
            bind: bindRow,
          }}
          onScroll={() => (pausedUntil = Date.now() + FOLLOW_PAUSE)}
          onSelect={(e) => {
            const l = VM.lyr()?.synced ? lines()[e.index - PAD] : null;
            if (!l) return;
            pausedUntil = 0;
            if (P.current()) P.seekTo(l.t);
          }} />
      </box>
    </box>
  ), parent);

  // cover: decoded only while the page is shown
  effect(() => {
    if (S.view().kind !== "now") return;
    const t = VM.track();
    CV.bind(img, VM.hasCover() && t ? t : null, SIZE * 2);
    CV.bind(glow, VM.hasCover() && t ? t : null, GLOW_PX);
  });
  // lyrics: repaint rows when the lyrics / current line change; keep the current line centred (unless the user scrolled; a new track / page forces it)
  let lastLyr: unknown = null, wasShown = false;
  effect(() => {
    const l = VM.lyr(), i = VM.lyricLine(), shown = showLyrics() && S.view().kind === "now";
    untrack(() => {
      const force = l !== lastLyr || shown !== wasShown;
      if (l !== lastLyr) pausedUntil = 0;
      lastLyr = l;
      wasShown = shown;
      list.call("refresh");
      if (shown && l?.synced && i >= 0 && (force || Date.now() >= pausedUntil)) list.call("scroll_to", i + PAD, CENTRE); // drawgui defers it until the list is laid out
    });
  });

  return {
    root, img, list, listNode: list,
    rowNode: (i: number) => [...rowsState.values()].find((st) => st.row === i)?.root,
    range() { let first = 1e9, last = -1; for (const st of rowsState.values()) if (st.row >= 0) (first = Math.min(first, st.row), (last = Math.max(last, st.row))); return { first: last < 0 ? -1 : first, last }; },
    lyrics: () => { const l = VM.lyr(); return { shown: showLyrics.peek(), synced: !!l?.synced, cur: VM.lyricLine.peek(), count: lines().length, has: !!l, pausedUntil }; },
    isShown: () => showLyrics.peek(),
    setLyrics: (v: boolean) => showLyrics.set(v),
  };
}
