# 内置插件

从 [andyplayer](https://github.com/) 移植的 6 个插件，每个都是**单文件、自包含的 `.js`**。发布包中默认启用。

| 文件 | 插件 id | 类型 | 功能 | 第三方服务 |
|---|---|---|---|---|
| `bilibili.js` | `builtin.bilibili` | 音乐 | 搜索 / 推荐 / 播放 B 站视频音频 | 哔哩哔哩 |
| `netease.js` | `builtin.netease` | 音乐 | 搜索、推荐、专辑、播放、歌词 | 网易云音乐 |
| `radio-cn.js` | `builtin.radio.cn` | 音乐 | 直播电台 | 蜻蜓 FM、喜马拉雅、radio.cn |
| `lyrics-netease.js` | `builtin.lyrics.netease` | 歌词 | 歌词搜索 | 网易云音乐 |
| `lyrics-qq.js` | `builtin.lyrics.qq` | 歌词 | 歌词搜索 | QQ 音乐 |
| `lyrics-kuwo.js` | `builtin.lyrics.kuwo` | 歌词 | 歌词搜索 | 酷我音乐 |

## 免责声明

这些插件调用**第三方公开 / 非官方接口**，接口不稳定，可能随时变更或失效，并可能受到频率限制、账号 / VIP 限制和地区限制。插件按“现状”提供，不作任何担保；如何使用由你自行负责，并须遵守相关服务条款与当地法律。内容版权归各自权利人所有。

## 合并方式

andyplayer 中 `config_common.js`（歌词插件还有 `lyrics_common.js`）是独立的辅助脚本。这里把辅助脚本按顺序拼接到每个插件前面（bilibili / netease：config_common + 插件；歌词：config_common + lyrics_common + 插件；radio-cn 不变），使每个文件独立可用。仅增加了 3 行注释头，逻辑未改动。

## 安装 / 禁用

- 发布包已包含（可执行文件旁的 `plugins/`；Linux 为 `bin/plugins/`）。
- 手动安装：把 `.js` 文件（或 `mmplayer-plugins-<版本>.zip` 内容）放进 `<程序目录>/plugins` 或 `<数据目录>/plugins`，重启。
- 禁用 / 移除：在应用的插件页关闭对应插件，或删除文件。
