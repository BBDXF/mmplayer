// Manual lyric matching (Now Playing): a modal panel with a search box, candidates from all enabled lyrics plugins and "clear".
// Logic lives in lyricsrc.ts (searchCandidates / applyCandidate / clearManual); this file is only the panel.
import * as ui from "drawgui";
import { render } from "drawgui/jsx";
import { signal } from "drawgui/reactive";
import { ICON } from "./ctx.js";
import * as P from "./player.js";
import * as LS from "./lyricsrc.js";
import { dropLyrics } from "./lyrics.js";
import * as VM from "./vm.js";
import type { Track } from "./model.js";

const ROW = 52;
const mmss = (ms?: number) => { const s = Math.round((ms || 0) / 1000); return s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : ""; };

export function create(parent: ui.Node) {
  let dlg!: ui.Popup, field!: ui.TextField, list!: ui.List;
  const rowsState = new Map<number, { title: ui.Text; sub: ui.Text }>();
  let items: LS.Scored[] = [];
  let track: Track | null = null;
  let gen = 0;
  const msg = signal("");
  const busy = signal(false);
  const manual = signal(false);
  const head = signal("");

  const reload = (t: Track) => { dropLyrics(t.path); VM.reloadLyrics(); };
  const setItems = (v: LS.Scored[]) => { items = v; list.call("refresh"); };

  async function search() {
    const t = track;
    if (!t || busy.peek()) return;
    const g = ++gen;
    busy.set(true);
    msg.set("搜索中… Searching…");
    setItems([]);
    try {
      const r = await LS.searchCandidates(t, ui.getText(field));
      if (g !== gen) return;
      setItems(r.items);
      const errs = r.errors.map((e) => `${e.plugin}：${e.msg}`).join("；");
      if (!r.plugins) msg.set("没有启用的歌词插件，请在插件页安装/启用 (No lyrics plugin enabled)");
      else if (!r.items.length) msg.set(errs ? `没有结果。出错：${errs}` : "没有找到歌词，换个关键词试试。No results; try another keyword.");
      else msg.set(errs ? `共 ${r.items.length} 条，部分插件出错：${errs}` : `共 ${r.items.length} 条，点击一条应用。Click a result to apply.`);
    } catch (e) {
      if (g === gen) msg.set("搜索失败：" + String((e as Error)?.message ?? e));
    } finally { if (g === gen) busy.set(false); }
  }

  async function pick(i: number) {
    const t = track, x = items[i];
    if (!t || !x || busy.peek()) return;
    busy.set(true);
    msg.set("正在获取歌词… Fetching…");
    try {
      await LS.applyCandidate(t, x.pid, x.c);
      manual.set(true);
      if (P.current() === t) reload(t);
      msg.set(`已应用：${x.c.title} - ${x.c.artist}。Applied.`);
    } catch (e) {
      msg.set("应用失败：" + String((e as Error)?.message ?? e).replace(/^Error:\s*/, ""));
    } finally { busy.set(false); }
  }

  function clear() {
    const t = track;
    if (!t) return;
    LS.clearManual(t);
    manual.set(false);
    if (P.current() === t) reload(t);
    msg.set("已清除，将重新自动匹配。Cleared; automatic matching will run again.");
  }

  function open() {
    const t = P.current();
    if (!t) return;
    track = t;
    gen++;
    busy.set(false);
    manual.set(LS.hasManual(t));
    head.set(t.title || "");
    msg.set("");
    setItems([]);
    dlg.call("open");
    ui.setText(field, LS.defaultKeyword(t));
    field.call("focus");
    void search();
  }

  render(() => (
    <popup class="dialog match-dialog" modal ref={(p) => { dlg = p; }} direction="column" width={540} max_width="92%" padding_l={20} padding_r={20} padding_t={16} padding_b={16} gap={10}
      onClose={() => { gen++; }}>
      <text class="dlg-title" width="100%" text="匹配歌词 Match lyrics" />
      <text class="set-desc" width="100%" text_overflow="ellipsis" text={() => "当前歌曲：" + head()} />
      <box direction="row" width="100%" height={34} gap={8} shrink={0}>
        <text_field class="search" grow={1} shrink={1} min_width={0} height={34} placeholder="歌名 歌手" ref={(f) => { field = f; }} onSubmit={() => void search()} />
        <button class="accent-btn" width={88} height={34} shrink={0} icon={ICON.search || undefined} onActivate={() => void search()}>搜索</button>
      </box>
      <list class="folder-list" width="100%" height={ROW * 5} shrink={1} min_height={ROW * 2} rowHeight={ROW} ref={(l) => { list = l; }}
        provider={{
          count: () => items.length,
          key: (i: number) => i + 1,
          bind: (i: number, r: ui.Node) => {
            let st = rowsState.get(r.handle);
            if (!st) {
              r.set("class", "folder-row");
              const box = ui.box(r, { class: "row-box", direction: "column", justify: "center", width: "100%", height: ROW, padding_l: 10, padding_r: 10, gap: 2 });
              rowsState.set(r.handle, (st = { title: ui.text(box, { class: "folder-path", width: "100%", text_overflow: "ellipsis" }), sub: ui.text(box, { class: "set-desc", width: "100%", text_overflow: "ellipsis" }) }));
            }
            const x = items[i];
            st.title.set("text", x ? x.c.title : "");
            st.sub.set("text", x ? [x.c.artist, x.c.album, mmss(x.c.durationMs), x.plugin, x.score >= 0 ? `匹配 ${Math.round(x.score * 100)}%` : "时长不符"].filter(Boolean).join(" · ") : "");
          },
        }}
        onSelect={(e) => void pick(e.index)} />
      <text class="set-note" width="100%" height={24} shrink={0} text_overflow="ellipsis" text={msg} />
      <box direction="row" justify="end" width="100%" height={36} gap={8} shrink={0}>
        <button class="btn danger" height={32} padding_l={12} padding_r={12} icon={ICON.delete || undefined} visible={manual} onActivate={clear}>清除手动匹配 Clear</button>
        <button class="btn" width={88} height={32} icon={ICON.close || undefined} onActivate={() => dlg.call("close")}>关闭</button>
      </box>
    </popup>
  ), parent);

  return { open, search, pick, clear, items: () => items, msg: () => msg.peek(), dialog: () => dlg, field: () => field, setKeyword: (s: string) => field.set("text", s) };
}
