# Data directory

[中文](config.zh-CN.md)

mmplayer reads an optional bootstrap file `mmplayer.json` **next to the executable** (it is only read, never written by the app):

```json
{ "dataDir": "." }
```

| `dataDir` | Meaning |
|---|---|
| `"."` (default when the file/key is missing) | the executable's directory (portable mode) |
| an absolute path, or a path relative to the exe dir, or `~/...` | that directory (custom) |
| `"user"` | the OS user location: `$XDG_CONFIG_HOME` / `%APPDATA%` / `~/.config` + `/mmplayer` for config, `$XDG_CACHE_HOME` / `%LOCALAPPDATA%` / `~/.cache` + `/mmplayer` for caches |

## Layout (directory `D`, not `"user"`)

```
D/config.json queue.json playlists.json plugins.json   settings and state
D/plugins/*.js                                          plugins imported through the UI
D/cache/                                                tag cache, lyrics, covers, plugin storage
```
In `"user"` mode the paths are exactly the pre-existing ones.
Plugins are also scanned from `<exeDir>/plugins/`; if the same plugin id exists in both, the exe-dir one wins and the other shows "duplicate id".

## Fallback and legacy rules

- If `D` cannot be created or written (probed with a temp file), the user location is used and the reason is remembered (shown in Settings -> "数据目录" line).
- Legacy protection: with **no** `mmplayer.json`, no `<exeDir>/config.json`, and an existing user-location `config.json`, the user location keeps being used so existing data is not lost. Write `mmplayer.json` with `{"dataDir": "."}` to switch (data is not migrated automatically; copy the folder if wanted).

## Make it portable

Put `mmplayer.json` with `{"dataDir": "."}` next to the executable (or just create an empty `config.json` there), keep the folder on a writable drive.

## Theme fields in `mmplayer.json` and command line

Besides `dataDir`, `mmplayer.json` accepts (all optional; relative paths are relative to the executable, `~` works):

| Field | Meaning |
|---|---|
| `"themes": ["<dir or zip>", "<folder of themes>"]` | extra theme locations that appear in the Settings theme list |
| `"theme": "<path>"` or `[...]` | extra theme dirs / zips / `.json` / `.css` files applied after your personal files (not listed) |
| `"css": "<file>"` or `[...]` | extra stylesheets applied after your personal `user.css` |

Environment: `MMPLAYER_THEME`, `MMPLAYER_CSS` (applied like the fields above), `MMPLAYER_THEMES` (list entries). Several entries are separated by `:` (`;` on Windows). Command line (repeatable, applied last): `--theme <path>`, `--css <file>`. Order and details: [theming.md](theming.md).

## Tray and `closeToTray`

`config.json` option `closeToTray` (boolean, default `false`, also a switch in Settings). When on and the system tray was created, the close button hides the window to the tray instead of quitting; playback continues and the tray menu "显示窗口" brings the window back, "退出" quits (config is saved). Without a tray (headless driver, Linux desktop without GTK3 + AppIndicator support) the option has no effect and the Settings row is hidden. Tray icon clicks do nothing (SDL limitation); use the menu.
