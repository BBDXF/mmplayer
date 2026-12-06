// Bottom player bar: cover + title, transport, seek, time, volume. JSX with reactive props over the player signals; actions go to player.ts.
import * as ui from "drawgui";
import { effect, signal } from "drawgui/reactive";
import { ICON } from "./ctx.js";
import { fmt } from "./util.js";
import * as P from "./player.js";
import * as S from "./store.js";
import { coverBytes } from "./covers.js";
import { loadLyrics, lineAt } from "./lyrics.js";
import * as CV from "./coverview.js";

const MODE_ICON: Record<string, string> = { seq: "list", loop: "repeat", one: "repeat-one", shuffle: "shuffle" };
const ico = (name: string) => ICON[name] || undefined;

const track = S.memo(() => (S.trackRev(), P.current())); // the playing Track (changes only when it is another one)
const hasCover = S.memo(() => { const t = track(); return !!(t && coverBytes(t)); });
/** bump to re-read the lyrics of the playing track (after the .lrc file changed) */
const lyricsRev = signal(0);
const lyr = S.memo(() => { lyricsRev(); const t = track(); try { return t ? loadLyrics(t) : null; } catch { return null; } });
export const lyricText = S.memo(() => {
  const l = lyr();
  const i = l && l.synced ? lineAt(l.lines, S.pos()) : -1;
  return l && i >= 0 ? l.lines[i].text : "";
});
export const reloadLyrics = () => lyricsRev.update((v) => v + 1);

export function PlayerBar({ n }: { n: any }) {
  return (
    <box class="playerbar" direction="row" align="center" width="100%" height={84} shrink={0} padding_l={16} padding_r={16} gap={16} ref={(b) => { n.bar = b; }}>
      <box direction="row" align="center" width={280} shrink={0} gap={12}>
        <box class="cover" direction="column" align="center" justify="center" width={56} height={56} shrink={0} overflow="clip">
          <image width={56} height={56} image_fit="cover" visible={false} ref={(i) => { n.coverImg = i; }} />
          <text class="cover-note" width={56} text_align="center" text="♪" visible={() => !hasCover()} />
        </box>
        <box direction="column" grow={1} shrink={1} min_width={0} gap={2}>
          <text class="track-title" width="100%" text={() => { const t = track(); return t ? t.title : S.error() ? "" : "未在播放"; }} />
          <text class="track-sub" width="100%" text={() => { const t = track(); return S.error() ? S.error() : t ? `${t.artist} · ${t.album}` : ""; }} />
          <text class="bar-lyric" width="100%" text={lyricText} ref={(t) => { n.blyric = t; }} />
        </box>
      </box>
      <box direction="column" align="center" grow={1} shrink={1} min_width={0} gap={6}>
        <box direction="row" align="center" justify="center" gap={10} height={40}>
          <button class={() => (S.mode() === "seq" ? "ghost" : "ghost on")} width={36} height={36} icon={() => ico(MODE_ICON[S.mode()])}
            tooltip={() => P.MODE_NAME[S.mode()] + "（Ctrl+M 切换）"} ref={(b) => { n.mode = b; }} onActivate={() => P.cycleMode()} />
          <button class="ghost" width={36} height={36} icon={ico("previous")} tooltip="上一首" ref={(b) => { n.prev = b; }} onActivate={() => P.prev()} />
          <button class="accent" width={40} height={40} icon={() => ico(S.paused() || !S.loaded() ? "play" : "pause")} tooltip={() => (S.paused() ? "播放" : "暂停")}
            ref={(b) => { n.play = b; }} onActivate={() => P.togglePause()} />
          <button class="ghost" width={36} height={36} icon={ico("next")} tooltip="下一首" ref={(b) => { n.next = b; }} onActivate={() => P.next()} />
        </box>
        <box direction="row" align="center" width="100%" max_width={640} gap={10} height={22}>
          <text class="time" width={44} text_align="right" text={() => fmt(S.pos())} />
          <slider grow={1} height={22} min={0} max={1} step={0.001} value={() => (S.duration() > 0 ? Math.min(1, S.pos() / S.duration()) : 0)}
            ref={(s) => { n.seek = s; }} onChange={(e) => P.seekFrac(e.value)} />
          <text class="time" width={44} text={() => (S.duration() > 0 ? fmt(S.duration()) : "0:00")} />
        </box>
      </box>
      <box direction="row" align="center" justify="end" width={200} shrink={0} gap={8}>
        <button class="ghost" width={36} height={36} icon={() => ico(S.muted() || S.volume() === 0 ? "mute" : "volume")} ref={(b) => { n.mute = b; }} onActivate={() => P.toggleMute()} />
        <slider width={120} height={22} min={0} max={1} step={0.01} value={() => (S.muted() ? 0 : S.volume() / 100)} ref={(s) => { n.vol = s; }} onChange={(e) => P.setVolume(e.value)} />
      </box>
    </box>
  );
}

/** imperative bits that need the built nodes: the cover thumbnail follows the playing track */
export function wire(n: any) {
  effect(() => { const t = track(); CV.bind(n.coverImg, hasCover() ? t : null, 128); });
  return { lyricText, reloadLyrics, track: reloadLyrics };
}
