# mmplayer UI rewrite (branch `rewrite`)

Full rewrite of the UI layer on drawgui **v0.3.0-preview.13**. The old UI (`views.js`, `layout.js`,
`lyricview.js`, `covers.js`, `shortcuts.js`, old `selftest.js`) is *not* a reference for structure; only the feature list is.
Native modules (`src/mod_*.cpp`) and the non-UI JS logic (`util`, `config`, `library`, `player`, `lyrics`) are kept.
Merge to `main` when the checklist below is complete.

## 1. Architecture

```
native (mpv/http/sys/tags/media)           unchanged
 └─ logic modules (no drawgui imports)     util, config, library, player, lyrics     (kept)
     └─ store.js    one UI state object + subscribe(); the ONLY thing views read
         └─ views   each = composition of drawgui primitives, bound to the store
              shell.js (titlebar + sidebar + main + playerbar), nav.js, songs.js, playerbar.js, ...
         └─ style.js   ONE app stylesheet, loaded at STYLE_LAYER.APP, colours via theme tokens only
```

* **Primitives, not controls.** Views are `box / label / image / list(lazy)` + classes; behaviour comes from the
  node kind (button/slider/table). No per-view colour calls: `setProp(..., "background_color")` is banned except for
  per-row dynamic data. Look lives in `style.js` (`.nav-item:selected`, `.row.playing`, `.pbar`…).
* **Theme.** drawgui `fluent2` pack, variants `light` (default) and `dark` via `dg_theme_set_variant`. The app sheet
  only uses `var(--color-*)`/`var(--radius-*)`/`var(--space-*)` tokens, so a theme switch needs no repaint code.
  Persisted in `cfg.dark`.
* **State store** (`store.js`): `{view, search, sort{col,asc}, rows, playingKey, theme}`; `set(patch)` notifies
  subscribers on a microtask, so many changes → one refresh. Player/library events are translated to store changes in
  `main.js`; views never talk to each other.
* **Lists.** Every track list is `ui.table` (lazy, auto-size to parent via `grow`, sort/resize built in);
  groups/playlists/queue reuse the same `songs` view with a different row source (no copies of table code).
  Playing row = `rowClass(row) → "playing"`; playing changes call `rebind()` only.
* **Titlebar.** drawgui borderless window + `dg_titlebar_create` (window border + caption buttons by drawgui);
  theme toggle lives in its slot.
* **Selftest.** `selftest.js` drives the real shell through `store`/`dg_debug_*` input and asserts (nav, table
  sort/resize/dblclick/Enter play, playerbar controls, volume, theme switch). `MMPLAYER_VERIFY=1` + ctest `app_smoke`.
  `MMPLAYER_BENCH=<n>` fake library scroll bench.

## 2. Module layout (`app/`)

| file | role | status |
|---|---|---|
| `util.js config.js library.js player.js lyrics.js` | logic (see above) | kept |
| `ctx.js` | app, window, fonts, theme load/variant, icons | rewritten |
| `store.js` | UI state + subscribe | new |
| `style.js` | the app stylesheet | new |
| `shell.js` | window root: titlebar, sidebar, main slot, playerbar | new |
| `nav.js` | sidebar nav (library / playlists / settings) | new |
| `songs.js` | track table view (all/group/playlist/queue source) | new |
| `playerbar.js` | cover + title, transport, seek, time, volume, mode | new |
| `settings.js` `shortcuts.js` | settings page (folders/rescan/theme), app shortcuts | step 2 (done) |
| `groups.js` `playlists.js` | artist/album group list; playlist sidebar + name dialog + add menu | step 3 (done) |
| `now.js` | now-playing page (cover + info + lyrics list) | step 4/5 (done) |
| `coverview.js` `covers.js` | async cover binder for recycled nodes / album-keyed bytes LRU | step 4 (done) |
| (lyrics view) | lives in `now.js` (lazy list beside the cover) | step 5 (done) |
| `media.js` | MPRIS-SMTC glue | port (todo) |
| `selftest.js` `bench.js` | verify + bench | rewritten |
| `main.js` | wiring only | rewritten |

## 3. Feature parity checklist (from the old app)

- [x] Library: folder scan (UI: settings page + header add-folder, progress in subtitle/settings) (incremental, time-sliced), tag cache, GBK fix, filename fallback, cover (embedded + folder)
- [x] Settings: add (native dialog) / remove folders, rescan, scan progress, dark/light toggle (`settings.js`; built-in fallback folder browser still todo)
- [x] All-songs table: sort (3 columns+), resize, playing row, double-click/Enter plays, state restore of sort
- [x] Artists / Albums groups → group song list (`groups.js`, incl. folders)
- [x] Playlists: create/rename/delete, add (row button → menu)/remove/reorder tracks, save queue as playlist, sidebar lazy list (`playlists.js`)
- [x] Queue view: move up/down (lazy `move`)/remove/clear/jump, current mark
- [x] Player core: play/pause/prev/next, seek, volume, mute (UI: transport/seek/volume done; mute key todo)
- [x] Play modes: seq/loop/one/shuffle (mode button highlighted when ≠ seq + tooltip, Ctrl+M cycles, 随机播放 header button on all/groups; selftest covers queue behaviour)
- [x] Search (title/artist/album live filter, Ctrl+F focuses; selftest types via real text input)
- [x] State restore (minimal by decision): current track + position (paused), queue, playlists, volume/mute, play mode, theme, library folders. NOT restored/saved: page/view, scroll, column widths, sort, window size/position (opens at default size). Selftest checks volume persisted and that no layout keys are written
- [x] Cover thumbnails in table + group list + bar + now-playing (`covers.js` cache, `coverview.js` binder, `now.js`)
- [x] Now-playing page, synced lyrics (lrc/embedded/GBK), plain fallback, no-lyrics state, click-to-seek, `L` toggle / [x] bar lyric line (`playerbar.js`, third line under artist)
- [x] Shortcuts (`shortcuts.js`): Space, Ctrl+←/→, ←/→ seek, Ctrl+↑/↓ vol, M, Ctrl+F + L (lyrics) + Ctrl+M (mode) — bare keys yield to the search field
- [x] MPRIS (Linux) / SMTC (Windows) metadata + commands (MPRIS verified with busctl; SMTC compile path untouched except new loop/shuffle fields ignored on Windows, not built here)
- [x] Drag & drop folders/files (`drop_*` events → `handleDrop`; selftest calls handleDrop, real OS drop not testable headless)
- [x] Titlebar w/ window border, min/max/close, theme button
- [x] Selftest (shell) / [ ] selftest (all features) / [x] bench (20k)

## 4. Task list (each ≈ 1–2 h)

1. **Shell + songs table + playerbar** (this step; done) — deps bump, store, style, titlebar, sidebar, table, bar, selftest, bench.
2. **Library plumbing + settings + search**: scan progress in sidebar/header, settings page (folders add/remove/rescan,
   theme), search box, native folder dialog + built-in fallback browser (as a `ui.table`-less list), drag-drop.
3. **Groups + playlists + queue views** (done): artists/albums/folders as lazy list of group rows → songs view; playlist CRUD with
   context actions; queue view with reorder; row actions via row buttons in cells (`build/bind`).
4. **Covers** (done): cover cache keyed by album, `dg_node_set_image`-based thumbnails in table cell (visible range via
   `t.range()`), cover in bar; now-playing page.
5. **Lyrics + now-playing**: port `lyrics.js` into a lazy list view with scrollToRow centering; bar lyric line.
6. **Shortcuts + MPRIS/SMTC** port (`dg_app_add_shortcut`, `media.js` cover source from covers module), modes UI.
7. **State restore polish + selftest completion + CI/packaging** (window max/size, view, scroll/selection restore;
   selftest covers every checklist item; merge to `main`, README/plan.md update).

## 5. drawgui API 笔记（v0.3.0-preview.13）

* **统一 uniform API**：`ui.<kind>(parent, props)` 创建节点（`ui.box/label/image/button/table/list/...`），`props` 含样式 class 与属性；事件用 `ui.on(node, "event", fn)`；节点方法用 `node.call("method", ...)`（如 `scroll_to_row`、`sort_by`）。
* **Providers**：table/list 用 provider（行数 + `build/bind` 回调）懒加载虚拟化；数据变化调用 `rebind()`，不重建节点。
* **table**：`selected` = 行索引（不是 key）；重排后需自行 select 被移动的行；`sort_by(col, asc)` 设置排序指示，`sort_by(-1)` 清除指示；排序由应用在 `onSort` 中完成，再 `sort_by` 回显（避免 onSort 来回触发）。
* flex 列只增长不收缩，基础宽度 = 最小宽度；表格无按内容自适应列宽。
* 无 `dg_app_set_tokens`：应用色只用主题 token；样式集中在 `style.js`。
* 对话框/菜单：`dg_dialog_open_ex`/`dg_menu_open` 的 `count` 由数组推导，不要传；对话框 `content` 必须是 `ui.append` 创建的 text_field。
* 未布局的 list 上 `scroll_to_row` 会崩溃，需等有高度后（timer 延迟）再滚动。
* 封面：节点无法按缓存 image id 设图，每个节点自行异步解码（`covers.js` 按 目录+专辑 缓存字节，LRU 24 MB / 400 项）。
* 调试：`dg_debug_post_key` 用 `Mod+Up`；文本输入先点击聚焦，再 `dg_debug_post_text_input`，Enter 前 sleep ~100 ms。
* 残留的 `mmplayer` 进程不响应 SIGTERM，需 `kill -9`。
* 布局状态（页面、滚动、列宽、排序、窗口位置）有意不持久化；SIGTERM/SIGINT 经 `dg_wake` → `__mmOnSignal` 保存状态后退出。
* 截图：`MMPLAYER_SHOT=<dir> MMPLAYER_SHOT_MULTI=1` 每页一张 png。

## 6. Bench（20k 曲目 + 4000 封面，dummy 驱动）

| 项 | 结果 |
|---|---|
| 滚动 | 2.99 ms/frame |
| 排序后滚动 | 3.11 ms/frame |
| RSS | 93 MB |

`MMPLAYER_BENCH=<n>` 假库；`MMPLAYER_BENCH_COVERS=<dir>`（`<dir>/<0..3999>/cover.png`）。
