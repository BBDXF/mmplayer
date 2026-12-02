// The widget tree: sidebar + header + pages + bottom bar. Only structure here; behaviour lives in views.js / main.js.
import * as ui from "drawgui";
import { dg } from "drawgui";
import { app, window, N, ICON, SYSTEM_FRAME, setIcon } from "./ctx.js";

const ref = (k) => (n) => (N[k] = n);
const pct = "100%";
const rad = (r) => ({ border_radius_tl: r, border_radius_tr: r, border_radius_bl: r, border_radius_br: r });
const frame = (r = 8) => ({ border_width_l: 1, border_width_t: 1, border_width_r: 1, border_width_b: 1, ...rad(r), overflow: "clip" });
const box = (key, props, children) => ({ type: "box", key, ref: ref(key), props, children });
const row = (key, props, children) => box(key, { direction: "row", align: "center", ...props }, children);
const col = (key, props, children) => box(key, { direction: "column", ...props }, children);
const lbl = (key, props, text = "") => ({ type: "label", key, props: { text_align: "left", ...props }, text, ref: ref(key) });
const btn = (key, props, text = "") => ({ type: "button", key, props: { width: 36, height: 36, ...props }, text, ref: ref(key) });
const space = (key, props = {}) => box(key, { grow: 1, height: 1, ...props });

export const LY_ROWS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
export const LY_H = 62;
const nowPage = row("pNow", { width: pct, grow: 1, padding_l: 48, padding_r: 48, padding_t: 8, padding_b: 16, gap: 56, visible: false, align: "center", justify: "center" }, [
  col("nCoverCol", { width: 340, height: 340, shrink: 0, align: "center", gap: 16 }, [
    box("nCover", { direction: "column", width: 340, height: 340, shrink: 0, ...rad(14), overflow: "clip", align: "center", justify: "center" }, [
      { type: "image", key: "nImg", ref: ref("nImg"), props: { width: 340, height: 340, image_fit: "cover" } },
    ]),
  ]),
  col("nText", { grow: 1, height: pct, gap: 4, padding_t: 24 }, [
    lbl("nTitle", { width: pct, height: 44, font_size: 30, font_weight: 600 }),
    lbl("nSub", { width: pct, height: 28, font_size: 15 }),
    lbl("nMeta", { width: pct, height: 24, font_size: 13 }),
    box("nGap", { width: pct, height: 14 }),
    // lyrics: `nLyWin` = fixed window of rows with the current line in the middle (synced), `nLyrics` = plain scrolling list (unsynced)
    lbl("nLyrHint", { width: pct, height: 30, font_size: 15 }, "暂无歌词"),
    { type: "list", key: "nLyrics", ref: ref("nLyrics"), props: { width: pct, grow: 1, visible: false } },
    col("nLyWin", { width: pct, grow: 1, justify: "center", visible: false }, LY_ROWS.map((_, i) =>
      ({ type: "button", key: `lyRow${i}`, ref: ref(`lyRow${i}`), props: { width: pct, height: LY_H, padding_l: 8, padding_r: 8, padding_t: 0, padding_b: 0, direction: "column", justify: "center", ...rad(8) }, children: [
        lbl(`lyMain${i}`, { width: pct, height: 36, font_size: 18 }),
        lbl(`lyTr${i}`, { width: pct, height: 22, font_size: 14 }),
      ] }))),
  ]),
]);

const queuePage = col("pQueue", { width: pct, grow: 1, padding_l: 24, padding_r: 24, padding_b: 12, gap: 8, visible: false }, [
  row("qbar", { width: pct, height: 38, gap: 8 }, [
    btn("qUp", { width: 84 }, "上移"),
    btn("qDown", { width: 84 }, "下移"),
    btn("qRemove", { width: 84 }, "移除"),
    btn("qClear", { width: 84 }, "清空"),
    space("qsp"),
    btn("qSave", { width: 140 }, "保存为歌单"),
  ]),
  { type: "table", key: "qTable", ref: ref("qTable"), props: { width: pct, grow: 1, ...frame() } },
]);

const settingsPage = col("pSettings", { width: pct, grow: 1, padding_l: 24, padding_r: 24, padding_b: 12, gap: 10, visible: false }, [
  lbl("sH1", { width: pct, height: 30, font_size: 16, font_weight: 600 }, "音乐文件夹"),
  lbl("sH1b", { width: pct, height: 22, font_size: 13 }, "添加文件夹后会在后台扫描（包含子文件夹），并缓存标签、时长。"),
  { type: "list", key: "sFolders", ref: ref("sFolders"), props: { width: pct, height: 130, ...frame() } },
  row("sActs", { width: pct, height: 38, gap: 8 }, [
    btn("sAdd", { width: 132 }, "添加文件夹"),
    btn("sDel", { width: 112 }, "移除所选"),
    btn("sScan", { width: 112 }, "重新扫描"),
    space("sasp"),
    lbl("sScanInfo", { width: 300, height: 24, font_size: 13, text_align: "right" }),
  ]),
  lbl("sH2", { width: pct, height: 30, font_size: 16, font_weight: 600, margin_t: 12 }, "外观"),
  row("sTheme", { width: pct, height: 38, gap: 8 }, [btn("sDark", { width: 132 }, "切换深色")]),
  lbl("sH3", { width: pct, height: 30, font_size: 16, font_weight: 600, margin_t: 12 }, "关于"),
  lbl("sAbout", { width: pct, height: 22, font_size: 13 }, "mmplayer · drawgui + libmpv"),
  lbl("sPaths", { width: pct, height: 22, font_size: 13 }),
]);

const browserPage = col("pBrowser", { width: pct, grow: 1, padding_l: 24, padding_r: 24, padding_b: 12, gap: 8, visible: false }, [
  row("bnav", { width: pct, height: 38, gap: 8 }, [
    btn("bup", {}),
    btn("bhome", {}),
    { type: "text_field", key: "bpath", ref: ref("bpath"), props: { grow: 1, height: 36, placeholder: "输入或粘贴文件夹路径" } },
    btn("bgo", { width: 56 }, "转到"),
  ]),
  lbl("binfo", { width: pct, height: 24, font_size: 14 }),
  { type: "list", key: "blist", ref: ref("blist"), props: { width: pct, grow: 1, ...frame() } },
  row("bact", { width: pct, height: 40, gap: 8, justify: "end" }, [
    btn("bcancel", { width: 96 }, "取消"),
    btn("bopen", { width: 176, font_weight: 600 }, "添加此文件夹"),
  ]),
]);

const emptyPage = col("pEmpty", { width: pct, grow: 1, align: "center", justify: "center", gap: 10, visible: false }, [
  lbl("e1", { width: 560, height: 40, font_size: 22, font_weight: 600, text_align: "center" }, "还没有音乐"),
  lbl("e2", { width: 560, height: 28, font_size: 15, text_align: "center" }, "添加一个音乐文件夹，或把文件夹 / 音频文件拖进窗口"),
  btn("eAdd", { width: 168, height: 40, font_weight: 600 }, "添加音乐文件夹"),
]);

export const spec = col("root", { width: pct, height: pct }, [
  row("top", { width: 0, height: 0, visible: false }, [btn("theme", {})]), // moved into the title bar's slot by main.js
  row("body", { width: pct, grow: 1, align: "stretch" }, [
    col("side", { width: 216, padding_l: 10, padding_r: 10, padding_t: 12, padding_b: 10, gap: 6, border_width_r: 1 }, [
      { type: "list", key: "nav", ref: ref("nav"), props: { width: pct, height: 5 * 40 + 6 } },
      row("plHead", { width: pct, height: 36, padding_l: 10, margin_t: 8 }, [
        lbl("plTitle", { grow: 1, height: 28, font_size: 13, font_weight: 600 }, "我的歌单"),
        btn("plAdd", { width: 28, height: 28 }),
      ]),
      { type: "list", key: "plList", ref: ref("plList"), props: { width: pct, grow: 1 } },
      btn("setBtn", { width: pct, height: 38, text_align: "left" }, "设置"),
    ]),
    col("main", { grow: 1, height: pct }, [
      row("head", { width: pct, height: 80, padding_l: 24, padding_r: 24, padding_t: 12, gap: 10 }, [
        btn("back", {}),
        col("titleCol", { grow: 1, height: 56, justify: "center" }, [
          lbl("title", { width: pct, height: 34, font_size: 26, font_weight: 600 }),
          { type: "text_field", key: "rename", ref: ref("rename"), props: { width: 320, height: 34, visible: false, placeholder: "歌单名称，回车确认" } },
          lbl("sub", { width: pct, height: 20, font_size: 13 }),
        ]),
        btn("playAll", { width: 112, height: 36, font_weight: 600 }, "播放全部"),
        btn("shufAll", { width: 112, height: 36 }, "随机播放"),
        btn("plMore", { width: 36 }),
        { type: "text_field", key: "search", ref: ref("search"), props: { width: 220, height: 36, placeholder: "搜索标题 / 歌手 / 专辑" } },
      ]),
      col("pages", { width: pct, grow: 1 }, [
        col("pTracks", { width: pct, grow: 1, padding_l: 24, padding_r: 24, padding_b: 12 }, [
          { type: "table", key: "table", ref: ref("table"), props: { width: pct, grow: 1, ...frame() } },
        ]),
        col("pGroups", { width: pct, grow: 1, padding_l: 24, padding_r: 24, padding_b: 12, visible: false }, [
          { type: "list", key: "groups", ref: ref("groups"), props: { width: pct, grow: 1, ...frame() } },
        ]),
        queuePage, nowPage, settingsPage, browserPage, emptyPage,
      ]),
    ]),
  ]),
  row("bar", { width: pct, height: 88, padding_l: 16, padding_r: 16, gap: 12, border_width_t: 1 }, [
    row("bLeft", { width: 300, height: 64, gap: 12 }, [
      { type: "button", key: "bCover", ref: ref("bCover"), props: { width: 60, height: 60, padding_l: 0, padding_r: 0, padding_t: 0, padding_b: 0, ...rad(8), overflow: "clip" }, children: [
        { type: "image", key: "bImg", ref: ref("bImg"), props: { width: 60, height: 60, image_fit: "cover" } },
      ] },
      col("bText", { grow: 1, height: 60, justify: "center", gap: 2 }, [
        lbl("bTitle", { width: pct, height: 24, font_size: 15, font_weight: 600 }),
        lbl("bArtist", { width: pct, height: 20, font_size: 13 }),
      ]),
    ]),
    col("bCenter", { grow: 1, height: 76, justify: "center", gap: 2 }, [
      row("r2", { width: pct, height: 44, gap: 10, justify: "center" }, [
        btn("mode", { width: 36 }),
        btn("prev", { width: 40, height: 40 }),
        btn("play", { width: 56, height: 44, ...rad(22) }),
        btn("next", { width: 40, height: 40 }),
        btn("lyr", { width: 36 }),
      ]),
      row("r1", { width: pct, height: 26, gap: 10 }, [
        lbl("tcur", { width: 48, height: 22, font_size: 12, text_align: "right" }, "0:00"),
        { type: "slider", key: "seek", ref: ref("seek"), props: { grow: 1, height: 22, min_value: 0, max_value: 1, step: 0.001, value: 0 } },
        lbl("ttot", { width: 48, height: 22, font_size: 12 }, "0:00"),
      ]),
    ]),
    row("bRight", { width: 300, height: 64, gap: 8, justify: "end" }, [
      btn("vol", {}),
      { type: "slider", key: "vs", ref: ref("vs"), props: { width: 100, height: 22, min_value: 0, max_value: 1, step: 0.01, value: 1 } },
      btn("queueBtn", {}),
    ]),
  ]),
]);

ui.mount(app, window, spec);
ui.run(app);

// icon buttons: Fluent icons (painted in the button's text colour) + tooltips
export const SUBTLE = ["prev", "next", "vol", "mode", "lyr", "queueBtn", "bup", "bhome", "back", "plAdd", "plMore", "setBtn", "qUp", "qDown", "qRemove", "qClear", "sAdd", "sDel", "sScan", "sDark"];
for (const [k, ic, tip] of [
  ["prev", "previous", "上一首"], ["next", "next", "下一首"], ["play", "play", "播放"], ["vol", "volume", "静音"], ["mode", "list", "顺序播放"],
  ["lyr", "music-note", "正在播放页"], ["queueBtn", "menu", "播放队列"], ["bup", "arrow-up", "上一级"], ["bhome", "home", "主目录"], ["back", "arrow-left", "返回"],
  ["plAdd", "add", "新建歌单"], ["plMore", "more", "更多"], ["setBtn", "settings", ""], ["playAll", "play", ""], ["shufAll", "shuffle", ""],
  ["qUp", "chevron-up", "上移所选"], ["qDown", "chevron-down", "下移所选"], ["qRemove", "close", "从队列移除所选"], ["qClear", "delete", "清空队列"], ["qSave", "save", ""],
  ["sAdd", "add", ""], ["sDel", "delete", ""], ["sScan", "refresh", ""], ["eAdd", "add", ""],
]) {
  setIcon(N[k], ic);
  if (tip) dg.dg_node_set_tooltip(N[k], tip);
}
export { SYSTEM_FRAME };
