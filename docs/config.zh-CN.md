# 数据目录

[English](config.md)

mmplayer 会读取**可执行文件同目录**下可选的引导文件 `mmplayer.json`（程序只读取，从不写入）：

```json
{ "dataDir": "." }
```

| `dataDir` | 含义 |
|---|---|
| `"."`（文件或键缺失时的默认值） | 可执行文件所在目录（便携模式） |
| 绝对路径、相对 exe 目录的路径、`~/...` | 该目录（自定义） |
| `"user"` | 操作系统用户目录：配置为 `$XDG_CONFIG_HOME` / `%APPDATA%` / `~/.config` 加 `/mmplayer`，缓存为 `$XDG_CACHE_HOME` / `%LOCALAPPDATA%` / `~/.cache` 加 `/mmplayer` |

## 目录布局（目录 `D`，非 `"user"`）

```
D/config.json queue.json playlists.json plugins.json   设置与状态
D/plugins/*.js                                          通过界面导入的插件
D/cache/                                                标签缓存、歌词、封面、插件存储
```
`"user"` 模式下路径与以往完全一致。
插件还会扫描 `<exe 目录>/plugins/`；两处存在同 id 插件时 exe 目录的优先，另一个显示“duplicate id”错误。

## 回退与旧版规则

- 若 `D` 无法创建或写入（通过临时文件探测），改用用户目录并记录原因（设置页“数据目录”一行显示）。
- 旧用户保护：**没有** `mmplayer.json`、`<exe 目录>/config.json` 不存在、且用户目录已有 `config.json` 时，继续使用用户目录，避免丢失数据。写入 `{"dataDir": "."}` 的 `mmplayer.json` 即可切换（数据不会自动迁移，需要可自行复制）。

## 制作便携版

在可执行文件旁放置内容为 `{"dataDir": "."}` 的 `mmplayer.json`（或者直接放一个空的 `config.json`），并确保该目录可写。

## `mmplayer.json` 里的主题字段与命令行

除 `dataDir` 外，`mmplayer.json` 还接受（都可选；相对路径相对于 exe，支持 `~`）：

| 字段 | 含义 |
|---|---|
| `"themes": ["<目录或zip>", "<含多个主题的文件夹>"]` | 额外的主题位置，会出现在设置页的主题列表里 |
| `"theme": "<路径>"` 或 `[...]` | 额外的主题目录 / zip / `.json` / `.css` 文件，在个人文件之后应用（不进列表） |
| `"css": "<文件>"` 或 `[...]` | 额外的样式表，在个人 `user.css` 之后应用 |

环境变量：`MMPLAYER_THEME`、`MMPLAYER_CSS`（效果同上面的字段）、`MMPLAYER_THEMES`（加入列表）。多个条目用 `:` 分隔（Windows 用 `;`）。命令行（可重复，最后应用）：`--theme <路径>`、`--css <文件>`。顺序与细节见 [theming.zh-CN.md](theming.zh-CN.md)。

## 托盘与 `closeToTray`

`config.json` 选项 `closeToTray`（布尔，默认 `false`，设置页也有开关）。开启且系统托盘创建成功时，点关闭按钮会把窗口隐藏到托盘而不是退出；播放继续，托盘菜单“显示窗口”找回窗口，“退出”则退出（并保存配置）。没有托盘时（无头驱动、缺少 GTK3 + AppIndicator 支持的 Linux 桌面）该选项无效且设置页不显示此行。点击托盘图标无动作（SDL 限制），请用菜单。
