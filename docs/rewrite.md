# mmplayer UI rewrite (branch `rewrite`)

Full rewrite of the UI layer on drawgui **v0.3.0-preview.11 (ABI 0.14)**. The old UI (`views.js`, `layout.js`,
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

## 5. Notes / friction found

* `ui.table` has no per-column auto-fit-to-content; flex columns (`flex`) + fixed widths are used ("auto-size" = table
  fills its parent and flex columns re-fill on `RESIZED`).
* No `dg_app_set_tokens`: app-specific colours are limited to existing theme tokens (+ `dg_theme_override` if needed).
* CI (`ci.yml`) only runs on `main` pushes and PRs, so the `rewrite` branch is verified locally until a PR is opened.
* Debug key chords: `dg_debug_post_key` needs `Mod+Up` (not `Ctrl+Up`); text goes through `dg_debug_post_text_input` after focusing the field.
* Fixed in player: `pl.paused` went stale after a queue ended (mpv pause property unchanged → no observer event).
* `dg_dialog_open_ex`/`dg_menu_open` JS bindings derive `count` from the array: do not pass it (shifts the args). Dialog result:
  button index in `e.x` (`y` = 1 when answered); menu: `e.item`. A dialog `content` must be a live text_field made by `ui.append`.
  Test text input: click the field first, then `dg_debug_post_text_input`, sleep ~100 ms before Enter.
* Bench check (step 3): the step 1/2 numbers (1.33 / 0.092 ms) were not trustworthy; bench now asserts rows rebound
  (range moves + provider calls). Real 20k scroll: ~2.2 ms/frame incl. `sleep(0)` timer turn (idle 0.11 ms) on the dummy driver.

## 6. Step 4 notes (covers)

* `covers.js`: key = dir + album (shared by all tracks of an album, negative results cached), LRU bounded by 24 MB / 400 entries.
  `coverview.js bind(node, track, maxPx)`: hides the node, queues the disk read (2 albums per timer turn), decodes with
  `dg_node_set_image_data_ex(ASYNC, max_dimension)`, shows on `image_loaded` only if the node still wants that key → no stale image on recycled rows.
* **ABI gap**: no call to set a *node's* picture from a cached image id (`dg_app_load_image` ids only work for list/table cell icons and
  buttons). Every node therefore decodes its own copy from the cached bytes. Wanted: `dg_node_set_image_id(node, id)` (shares one decoded bitmap, no per-bind decode).
* Bench 20k (dummy driver, 4000 albums × 270 KB PNG folder art, `MMPLAYER_BENCH_COVERS=<dir>` with `<dir>/<0..3999>/cover.png`):
  scroll 3.2 ms/frame with covers vs 1.84 ms without (before covers 2.2); peak RSS 118 MB vs 91 MB (cover cache ≈25 MB).
* Delete-playlist confirm dialog default button is 删除 (focus on the 2nd button via keys did not work in the selftest); Esc cancels.
* Now-playing page has no lyrics yet (step 5). Artist/folder groups use the first track's art.

## 7. Step 5 notes (lyrics)

* Lyrics list lives in `now.js` (right of cover/info, `L` toggles it; `L` from another page opens now-playing with lyrics). Synced lines are a lazy list padded with 5 blank rows each side so the first/last line can be centred; current line = row class `cur` (`.lyr-row.cur .lyr-text`, `transition` in style.js); `pos` events → `lineAt` → `rebind()` + `scrollToRow(i, "center")`.
* User wheel (`scroll` event) pauses auto-follow for 3 s; clicking a line seeks to it and resumes following. Plain lyrics: unhighlighted list; none: "暂无歌词".
* **drawgui bug**: `dg_lazy_scroll_to_row` on a list that is not laid out yet (app starts on the now page) SIGSEGVs in `RenderTree::local_bounds`; scrolling is therefore deferred via a timer until the list has a height.
* Sidebar nav buttons: `text_align: "left"` prop on the button. Bar lyric line still todo (step 6/7).
* Selftest uses 20 ms-spaced LRC lines (fixtures are 1–2 s), pauses and seeks; `MMPLAYER_SHOT_NOW=1` makes `MMPLAYER_SHOT` capture the now page.

## 8. Step 6 notes (modes / MPRIS / bar lyric)

* Bar lyric line: `playerbar.js` loads lyrics itself on `track` (shared cache) and updates on `pos` via `lineAt` (only when the line changes).
* MPRIS: `LoopStatus` (None/Track/Playlist ↔ seq/one/loop) and `Shuffle` are now read-write (`mod_media.cpp`, commands `setLoop`/`setShuffle`; `media.setState({loop, shuffle})`). Checked with busctl on the session bus: Play/Pause/Next/Seek, Volume set, Metadata (title, length, artUrl, trackid), Position, Loop/Shuffle set + read.
* Gotcha: leftover `mmplayer` processes ignore SIGTERM; a stale instance keeps the bus name and makes tests look like old code (use `kill -9`).
* Still open: drag&drop verification, state restore polish (step 7).

## 9. Step 7 notes (restore / polish)

* SIGTERM/SIGINT: `src/main.cpp` handler → `dg_wake` → pump hook calls `globalThis.__mmOnSignal` (JS saves state, `ui.quit`); a third signal `_Exit`s. Verified with `kill -TERM` on a running instance.
* Layout state (view, scroll, columns, sort, window geometry) is deliberately not persisted; old config keys are dropped on load. Sort lives in memory (`view.sorts`).
* Table flex columns only *grow* from their base width, never shrink: base widths = min widths now, otherwise the group-mode table (narrower) got a horizontal scrollbar.
* Visual check: `MMPLAYER_SHOT=<dir> MMPLAYER_SHOT_MULTI=1` writes one png per page (all, artists, albums, playlist, queue, now, settings, dark).
