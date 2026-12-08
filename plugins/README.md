# Bundled plugins

Six plugins ported from [andyplayer](https://github.com/), each a **single self-contained `.js` file**. They are enabled by default in release packages.

| File | Plugin id | Type | What it does | Third-party service |
|---|---|---|---|---|
| `bilibili.js` | `builtin.bilibili` | music | search / recommend / play audio of Bilibili videos | Bilibili |
| `netease.js` | `builtin.netease` | music | search, recommend, albums, playback, lyrics | NetEase Cloud Music |
| `radio-cn.js` | `builtin.radio.cn` | music | live radio stations | Qingting FM, Ximalaya, radio.cn |
| `lyrics-netease.js` | `builtin.lyrics.netease` | lyrics | lyric search | NetEase Cloud Music |
| `lyrics-qq.js` | `builtin.lyrics.qq` | lyrics | lyric search | QQ Music |
| `lyrics-kuwo.js` | `builtin.lyrics.kuwo` | lyrics | lyric search | Kuwo |

## Disclaimer

These plugins call **third-party public / unofficial APIs** that are unstable and can change or stop working at any time. They may be subject to rate limits, account / VIP restrictions and regional restrictions. They are provided as is, without warranty; you are responsible for how you use them and for complying with the services' terms and local law. Content belongs to its respective owners.

## How they were merged

In andyplayer, `config_common.js` (and `lyrics_common.js` for lyrics plugins) are separate helper scripts. Here the helpers are concatenated in front of each plugin (bilibili/netease: config_common + plugin; lyrics: config_common + lyrics_common + plugin; radio-cn: unchanged) so each file stands alone. A 3-line comment header was added; the logic is unchanged.

## Install / disable

- Release packages already include them (`plugins/` next to the executable; `bin/plugins/` on Linux).
- Manual: copy the `.js` files (or the `mmplayer-plugins-<version>.zip` contents) into `<exe dir>/plugins` or `<dataDir>/plugins`, then restart.
- Disable or remove: use the plugin page in the app to switch a plugin off, or delete its file.
