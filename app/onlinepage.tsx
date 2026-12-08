// Online page ("在线"): plugin chips + search box + recommendation categories above the shared songs table (rows = S.onlineRows).
// Data: plugins.call (search / recommend / getRecommendCategories). Results are cached per (plugin, category|keyword) while the app runs;
// a generation counter drops responses of a query that was left. Nothing runs while the page is hidden (no timers, no polling).
import * as ui from "drawgui";
import { render, For, Show } from "drawgui/jsx";
import { computed, effect, signal, untrack } from "drawgui/reactive";
import * as PM from "./plugins.js";
import * as S from "./store.js";
import { cfg, saveConfig } from "./config.js";
import { onlineTrack } from "./online.js";
import type { PluginInfo, Track } from "./model.js";

const CAP = 1000, MAX_ENTRIES = 24;
interface Cat { id: string; name: string; children?: Cat[] }
interface CatState { status: "loading" | "ok" | "error"; error: string; list: Cat[]; group: string; leaf: string }
interface Entry { key: string; pid: string; page: number; hasMore: boolean; status: "idle" | "loading" | "error"; error: string; loaded: boolean; note: string; seen: Set<string>; tracks: Track[] }

const errMsg = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error:\s*/, "");

export function create(n: any) {
  const shown = () => S.view().kind === "online";
  const srcs = computed<PluginInfo[]>(() => S.plugins().filter((p) => p.type === "music" && p.status === "ok" && p.enabled));
  const srcKey = computed(() => srcs().map((p) => p.id).join("\n"));
  const pid = signal<string>(typeof cfg.onlineSource === "string" ? cfg.onlineSource : "");
  const kw = signal("");
  const rev = signal(0); // bumps on every change of the current entry / category state
  const cats = new Map<string, CatState>();
  const entries = new Map<string, Entry>();
  const curEntry = signal<Entry | null>(null);
  let gen = 0;
  let field!: ui.TextField;

  const effPid = (): string => { const l = srcs.peek(); return l.some((p) => p.id === pid.peek()) ? pid.peek() : l[0]?.id ?? ""; };
  const info = (id: string) => srcs.peek().find((p) => p.id === id);
  const has = (id: string, cap: string) => !!info(id)?.capabilities.includes(cap);

  // --- categories ---
  const leavesOf = (c: CatState): Cat[] => {
    const two = c.list.some((x) => x.children?.length);
    if (!two) return c.list;
    const g = c.list.find((x) => x.id === c.group) ?? c.list[0];
    return g?.children?.length ? g.children : g ? [g] : [];
  };
  const normCats = (raw: unknown): Cat[] => {
    const one = (x: any): Cat | null => (x && x.id != null ? { id: String(x.id), name: String(x.name ?? x.id), children: Array.isArray(x.children) ? x.children.map(one).filter((c: Cat | null): c is Cat => !!c) : undefined } : null);
    return (Array.isArray(raw) ? raw : []).map(one).filter((c): c is Cat => !!c);
  };
  async function loadCats(id: string) {
    const c: CatState = { status: "loading", error: "", list: [], group: "", leaf: "" };
    cats.set(id, c);
    rev.update((v) => v + 1);
    try {
      c.list = normCats(await PM.call(id, "getRecommendCategories"));
      c.group = c.list[0]?.id ?? "";
      c.leaf = leavesOf(c)[0]?.id ?? "";
      c.status = "ok";
    } catch (e) { c.status = "error"; c.error = errMsg(e); }
    rev.update((v) => v + 1);
    if (shown() && effPid() === id && kw.peek() === "") sync();
  }
  const catOf = (id: string) => cats.get(id);

  // --- entries ---
  function publish() { S.onlineRows.set(curEntry.peek()?.tracks.slice() ?? []); rev.update((v) => v + 1); }
  /** resolve the current query to an entry and show it (loads page 1 when new) */
  function sync() {
    gen++;
    const prev = curEntry.peek();
    if (prev && prev.status === "loading") prev.status = "idle"; // its in-flight response is dropped by the generation check
    const id = effPid();
    let e: Entry | null = null;
    if (id) {
      const k = kw.peek();
      let key = "";
      if (k) key = id + "|s|" + k;
      else if (has(id, "getRecommendCategories")) {
        const c = catOf(id);
        if (!c) void loadCats(id);
        else if (c.status === "ok") key = id + "|c|" + c.leaf;
      } else key = id + "|c|";
      if (key) {
        e = entries.get(key) ?? null;
        if (!e) {
          if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
          e = { key, pid: id, page: 1, hasMore: true, status: "idle", error: "", loaded: false, note: "", seen: new Set(), tracks: [] };
          const typesOk = !k || !info(id)?.searchTypes || info(id)!.searchTypes!.includes("song");
          if (!typesOk) { e.loaded = true; e.hasMore = false; e.note = "该插件不支持搜索歌曲"; }
          entries.set(key, e);
        }
      }
    }
    curEntry.set(e);
    publish();
    if (e && !e.loaded && e.status === "idle") void loadMore(e);
  }
  async function loadMore(e: Entry) {
    if (e.status === "loading" || !e.hasMore || curEntry.peek() !== e) return;
    const g = gen, k = kw.peek();
    e.status = "loading";
    rev.update((v) => v + 1);
    try {
      const c = catOf(e.pid);
      const r: any = k ? await PM.call(e.pid, "search", k, e.page, "song") : await PM.call(e.pid, "recommend", e.page, c && c.status === "ok" ? c.leaf : undefined);
      if (g !== gen || curEntry.peek() !== e) return; // left this query meanwhile
      const items: any[] = Array.isArray(r?.items) ? r.items : [];
      let added = 0;
      for (const s of items) {
        if (!s || s.id == null || s.id === "") continue;
        const id = String(s.id);
        if (e.seen.has(id) || e.tracks.length >= CAP) continue;
        e.seen.add(id);
        e.tracks.push(onlineTrack(e.pid, s));
        added++;
      }
      e.page++;
      e.hasMore = !!r?.hasMore && added > 0 && e.tracks.length < CAP;
      e.loaded = true;
      e.status = "idle";
      if (!e.tracks.length && Array.isArray(r?.albums) && r.albums.length) e.note = "这里只有专辑 / 歌单（暂不支持），请换一个分类或直接搜索";
    } catch (err) {
      if (g !== gen || curEntry.peek() !== e) return;
      e.status = "error";
      e.error = errMsg(err);
    }
    publish();
  }
  const retry = () => {
    const e = curEntry.peek();
    if (e) { e.status = "idle"; void loadMore(e); return; }
    const id = effPid(), c = catOf(id);
    if (id && c?.status === "error") { cats.delete(id); sync(); }
  };

  // --- actions ---
  const pick = (id: string) => { if (id === effPid()) return; pid.set(id); cfg.onlineSource = id; saveConfig(); sync(); };
  const search = () => { kw.set(ui.getText(field).trim()); sync(); };
  const pickGroup = (id: string) => { const c = catOf(effPid()); if (!c) return; c.group = id; c.leaf = leavesOf(c)[0]?.id ?? ""; rev.update((v) => v + 1); sync(); };
  const pickLeaf = (id: string) => { const c = catOf(effPid()); if (!c) return; c.leaf = id; rev.update((v) => v + 1); sync(); };

  // --- derived view state ---
  const cs = computed(() => (rev(), pid(), srcKey(), catOf(effPid())));
  const twoLevel = computed(() => (rev(), !!cs()?.list.some((x) => x.children?.length) && kw() === ""));
  const groupList = computed(() => (rev(), kw() === "" && twoLevel() ? cs()!.list : []));
  const leafList = computed(() => { rev(); const c = cs(); return kw() === "" && c && c.status === "ok" ? leavesOf(c) : []; });
  const rows = () => S.onlineRows();
  const phase = computed<string>(() => {
    rev(); curEntry();
    if (!srcs().length) return "noplugin";
    const e = curEntry.peek(), c = cs();
    if (!e) return kw() === "" ? (c?.status === "error" ? "error" : has(effPid(), "getRecommendCategories") || !has(effPid(), "recommend") && !has(effPid(), "getRecommendCategories") ? (c?.status === "loading" || !c ? "loading" : "empty") : "loading") : "empty";
    if (e.tracks.length) return e.status === "loading" ? "more" : e.status === "error" ? "moreerr" : "ok";
    return e.status === "loading" ? "loading" : e.status === "error" ? "error" : e.note ? "note" : e.loaded ? "empty" : "loading";
  });
  const bigTitle = computed(() => {
    switch (phase()) {
      case "noplugin": return "还没有可用的音乐插件";
      case "loading": return "加载中…";
      case "error": return "加载失败";
      case "note": return curEntry()?.note ?? "";
      case "empty": return kw() === "" && !curEntry() ? "该插件没有推荐内容，请输入关键词搜索" : "没有结果";
      default: return "";
    }
  });
  const bigSub = computed(() => {
    const p = phase();
    if (p === "noplugin") return "把音乐插件（.js）放进插件文件夹并启用，或打开「插件」页查看。";
    if (p === "error") { rev(); return curEntry()?.error || cs()?.error || ""; }
    return "";
  });
  const subH = () => { let u = 0; for (const ch of bigSub()) u += ch.charCodeAt(0) > 255 ? 2 : 1; return 18 * Math.max(1, Math.min(4, Math.ceil(u / 56))); };
  const footer = computed(() => {
    const p = phase();
    if (p === "more") return "加载中…";
    if (p === "moreerr") return "加载失败：" + (curEntry()?.error ?? "");
    if (p === "ok") { const e = curEntry(); return e && !e.hasMore ? (e.tracks.length >= CAP ? `已显示前 ${CAP} 首` : "没有更多了") : ""; }
    return "";
  });

  const Chip = (p: { label: string; on: () => boolean; onClick: () => void }) => (
    <button class={() => "chip" + (p.on() ? " on" : "")} height={30} padding_l={14} padding_r={14} shrink={0} text={p.label} onActivate={p.onClick} />
  );

  render(() => (
    <>
      <box direction="row" align="center" width="100%" height={46} gap={8} shrink={0} visible={() => srcs().length > 0}>
        <box direction="row" align="center" gap={6} shrink={1} min_width={0} overflow="clip">
          <For each={srcs} key={(p: PluginInfo) => p.id}>
            {(p: PluginInfo) => <Chip label={p.name} on={() => effPid() === p.id} onClick={() => pick(p.id)} />}
          </For>
        </box>
        <text_field class="search" grow={1} shrink={1} min_width={120} height={34} placeholder="搜索在线歌曲；留空显示推荐" ref={(f) => { field = f; }} onSubmit={() => search()} />
        <button class="btn" width={88} height={34} shrink={0} text="搜索" onActivate={() => search()} />
      </box>
      <box direction="column" width="100%" shrink={0} gap={6} padding_b={6} visible={() => groupList().length > 0 || leafList().length > 1}>
        <box direction="row" align="center" gap={6} width="100%" height={32} shrink={0} overflow="clip" visible={() => groupList().length > 0}>
          <For each={groupList} key={(c: Cat) => c.id}>
            {(c: Cat) => <Chip label={c.name} on={() => cs()?.group === c.id} onClick={() => pickGroup(c.id)} />}
          </For>
        </box>
        <box direction="row" align="center" gap={6} width="100%" height={32} shrink={0} overflow="clip" visible={() => leafList().length > 1}>
          <For each={leafList} key={(c: Cat) => c.id}>
            {(c: Cat) => <Chip label={c.name} on={() => cs()?.leaf === c.id} onClick={() => pickLeaf(c.id)} />}
          </For>
        </box>
      </box>
    </>
  ), n.onlineHead);

  render(() => (
    <>
      <box direction="row" align="center" width="100%" height={30} shrink={0} gap={10} padding_l={4}
        visible={() => shown() && rows().length > 0 && footer() !== ""}>
        <text class="scan-status" shrink={1} min_width={0} text_overflow="ellipsis" text={footer} />
        <button class="btn" width={64} height={26} shrink={0} text="重试" visible={() => phase() === "moreerr"} onActivate={() => retry()} />
      </box>
      <box direction="column" width="100%" grow={1} shrink={1} min_height={0} align="center" justify="center" gap={10}
        visible={() => shown() && rows().length === 0}>
        <text class="section-title" text={bigTitle} />
        <text class="page-sub" width={440} wrap_text height={subH} text_align="center" visible={() => bigSub() !== ""} text={bigSub} />
        <button class="btn" width={112} height={34} text="重试" visible={() => phase() === "error"} onActivate={() => retry()} />
        <button class="btn" width={140} height={34} text="打开插件页" visible={() => phase() === "noplugin"} onActivate={() => S.set({ view: { kind: "plugins", arg: null } })} />
      </box>
    </>
  ), n.page);

  // the page follows visibility and the plugin set; hidden = nothing is loaded
  effect(() => {
    const on = shown();
    srcKey();
    untrack(() => { if (on) sync(); else gen++; });
  });
  return { sync, retry, search, pick, pickGroup, pickLeaf, nearEnd: () => { const e = curEntry.peek(); if (e && shown()) void loadMore(e); }, entries, curEntry, phase, field: () => field };
}
