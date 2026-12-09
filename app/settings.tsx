// Settings page: library folders (add / remove / rescan + scan progress) and theme. Look lives in style.ts.
import * as ui from "drawgui";
import { render } from "drawgui/jsx";
import { effect, untrack } from "drawgui/reactive";
import * as L from "./library.js";
import { dataDirInfo } from "./config.js";
import { THEMES } from "./themes.js";
import * as S from "./store.js";
import { ICON, app } from "./ctx.js";
import { dg } from "drawgui";
import * as tray from "./tray.js";
import * as sys from "sys";
import { signal } from "drawgui/reactive";
import * as A from "./about.js";

export function create(parent: ui.Node, { onAdd, onTheme, onPickTheme }: { onAdd: () => void; onTheme: () => void; onPickTheme: (id: string) => void }) {
  let root!: ui.Box, folders!: ui.List, add!: ui.Button, rescan!: ui.Button, theme!: ui.Button, progress!: ui.Text;
  const rowsState = new Map<number, { i: number; row: number; path: ui.Text; rm: ui.Button }>(); // row root handle -> widgets
  const removeAt = (i: number) => {
    const all = S.folders.peek();
    if (i >= 0 && i < all.length) L.setFolders(all.filter((_, k) => k !== i));
  };
  const bindFolder = (i: number, r: ui.Node) => {
    let st = rowsState.get(r.handle);
    if (!st) {
      r.set("class", "folder-row");
      const box = ui.box(r, { class: "row-box", direction: "row", align: "center", width: "100%", height: 40, gap: 8, padding_l: 12, padding_r: 8 });
      const w = { i: -1, row: -1, path: ui.text(box, { class: "folder-path", grow: 1, shrink: 1, min_width: 0 }), rm: ui.button(box, { class: "btn", width: 64, height: 28, text: "移除" }) };
      w.rm.on("activate", () => removeAt(w.i));
      rowsState.set(r.handle, (st = w));
    }
    st.i = st.row = i;
    st.path.set("text", S.folders.peek()[i] ?? "");
  };
  const copied = signal("");
  const lic = signal(""); // licences folder, resolved when the page is shown
  effect(() => { if (S.view().kind === "settings") lic.set(A.licensesPath()); });
  render(() => (
    <box ref={(b) => { root = b; }} class="settings" direction="column" width="100%" grow={1} shrink={1} gap={10} padding_t={8} visible={() => S.view().kind === "settings"}>
      <scroll width="100%" grow={1} shrink={1} min_height={0}>
      <box direction="column" width="100%" gap={10} padding_r={8}>
      <text class="section-title" width="100%" text="音乐库文件夹" />
      <list class="folder-list" padding_l={5} padding_r={5} padding_t={5} padding_b={5} width="100%" height={160} shrink={0} ref={(l) => { folders = l; }}
        rowHeight={40} provider={{ count: () => S.folders().length, key: (i: number) => i + 1, bind: bindFolder }} />
      <box direction="row" align="center" width="100%" height={36} gap={8} shrink={0}>
        <button class="btn" width={128} height={34} text="添加文件夹" icon={ICON["folder-open"] || undefined} ref={(b) => { add = b; }} onActivate={onAdd} />
        <button class="btn" width={116} height={34} text="重新扫描" icon={ICON.refresh || undefined} ref={(b) => { rescan = b; }} onActivate={() => L.scan()} />
        <text class="scan-status" grow={1} padding_l={8} ref={(t) => { progress = t; }}
          text={() => { S.libRev(); return L.lib.scanning ? `扫描中 ${L.lib.done}/${L.lib.total}` : `${L.lib.tracks.length} 首歌曲`; }} />
      </box>
      <box direction="row" align="center" width="100%" height={36} gap={8} shrink={0} visible={() => tray.available()}>
        <button class={() => "chip" + (tray.closeOn() ? " on" : "")} height={30} padding_l={14} padding_r={14} shrink={0} text="关闭窗口时最小化到托盘" onActivate={() => tray.setCloseToTray(!tray.closeOn.peek())} />
        <text class="scan-status" grow={1} text={() => (tray.closeOn() ? "已开启：关闭窗口后继续在托盘播放，用托盘菜单“显示窗口”找回" : "已关闭：关闭窗口即退出")} />
      </box>
      <text class="section-title" width="100%" margin_t={12} text="外观" />
      <box direction="row" align="center" width="100%" height={36} gap={8} shrink={0}>
        <button class="btn btn-variant" width={176} height={34} icon={() => ICON[S.dark() ? "light-theme" : "dark-theme"] || undefined} text={() => (S.dark() ? "切换浅色模式" : "切换深色模式")} ref={(b) => { theme = b; }} onActivate={onTheme} />
      </box>
      <box class="theme-chips" direction="row" align="center" width="100%" height={36} gap={8} shrink={0}>
        {THEMES.map((t) => <button class={() => "chip" + (S.themeId() === t.id ? " on" : "")} height={30} padding_l={14} padding_r={14} shrink={0} text={t.name} onActivate={() => onPickTheme(t.id)} />)}
      </box>
      <text class="scan-status" width="100%" shrink={0} text="颜色立即生效；部分控件尺寸需重启后完全生效" />
      <text class="section-title" width="100%" margin_t={12} text="关于" />
      <text class="scan-status" width="100%" shrink={0} text={() => "mmplayer " + A.VERSION + " — 便携音乐播放器（drawgui + libmpv）"} />
      <text class="scan-status" width="100%" shrink={0} text={() => { S.view(); return A.components().map(([k, v]) => k + " " + v).join("  ·  "); }} />
      <box direction="row" align="center" width="100%" height={36} gap={8} shrink={0}>
        <button class="btn" width={72} height={32} text="打开" onActivate={() => sys.openPath(A.PROJECT_URL)} />
        <text class="scan-status" grow={1} text={"项目主页: " + A.PROJECT_URL} />
      </box>
      <text class="scan-status" width="100%" shrink={0} text="许可：mmplayer 为 MIT；第三方组件遵循各自许可（libmpv/FFmpeg LGPL，drawgui/QuickJS MIT，libcurl，SDL3 zlib 等）" />
      <text class="scan-status" width="100%" shrink={0} text={"数据目录: " + dataDirInfo.dir + " (" + dataDirInfo.mode + (dataDirInfo.reason ? "，回退：" + dataDirInfo.reason : "") + ")"} />
      <text class="scan-status" width="100%" shrink={0} text="插件可能调用第三方非官方接口，不稳定、可能随时失效，使用风险与合规由使用者自行负责。" />
      <box direction="row" align="center" width="100%" height={36} gap={8} shrink={0}>
        <button class="btn" width={128} height={32} text="打开数据目录" onActivate={() => sys.openPath(dataDirInfo.dir)} />
        <button class="btn" width={152} height={32} text="打开许可证文件夹" visible={() => lic() !== ""} onActivate={() => sys.openPath(lic.peek())} />
        <button class="btn" width={128} height={32} text="复制诊断信息" onActivate={() => { copied.set(dg.dg_app_set_clipboard_text(app, A.diagnostics()) === 0 ? "已复制到剪贴板" : "复制失败"); }} />
        <text class="scan-status" grow={1} text={() => copied()} />
      </box>
      </box>
      </scroll>
    </box>
  ), parent);
  effect(() => { S.folders(); untrack(() => folders.call("refresh")); });
  return { rowState: (i: number) => [...rowsState.values()].find((st) => st.row === i), root, folders, add, rescan, progress, theme, removeAt };
}
