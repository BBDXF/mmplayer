# Bundled plugins

Twenty-two plugins, each a **single self-contained `.js` file** — some ported from [andyplayer](https://github.com/), some new. Release packages do not include them; copy the files you want into `<dataDir>/plugins` (or `<exe dir>/plugins`).

| File | Plugin id | Type | What it does | Third-party service |
|---|---|---|---|---|
| `music-audius.js` | `mm.music.audius` | music | Audius decentralized music (Western indie / electronic); recommend (trending tracks) + browse by genre categories; search; free tracks play as full MP3 320K; optional apiKey for a few restricted tracks; lyrics via Audius lrc endpoint with LRCLIB fallback | Audius (+ LRCLIB fallback) |
| `music-bilibili.js` | `mm.music.bilibili` | music | search / recommend / play audio of Bilibili videos; optional login cookie unlocks favorites & collections | Bilibili |
| `music-invidious.js` | `mm.music.invidious` | music | YouTube audio via public Invidious instances (4 hardcoded, auto-failover); Piped fallback; no config, no cookie, no lyrics | Invidious instances (+ Piped fallback) |
| `music-kugou.js` | `mm.music.kugou` | music | Kugou search / playback-URL resolution / lyrics / charts; optional cookie unlocks VIP / higher quality; anonymous gets full 128K | Kugou (m.kugou.com) |
| `music-kuwo.js` | `mm.music.kuwo` | music | Kuwo search / quality-based URL resolution via car-device API (FLAC / 320K / 192K OGG / 128K); built-in lyrics; optional cookie | Kuwo |
| `music-navidrome.js` | `mm.music.navidrome` | music | self-hosted Navidrome / Subsonic server: search, play original files without transcoding, lyrics from the server; server URL + username + password required | Navidrome (self-hosted) |
| `music-fnos.js` | `mm.music.fnos` | music | fnOS / 飞牛 NAS "飞牛音乐" private library: search / browse your NAS music and stream the server's original files (often lossless FLAC/DSF) without transcoding; lyrics from the server; serverUrl + username + password required; no anonymous mode | fnOS 飞牛音乐 (self-hosted) |
| `music-netease.js` | `mm.music.netease` | music | NetEase Cloud Music search / recommend / albums / playlists / playback / lyrics; optional cookie for daily recommend & VIP quality | NetEase Cloud Music |
| `music-netease-ex.js` | `mm.music.netease-ex` | music | NetEase EX: same as `music-netease.js` plus a GD-studio public mirror pre-step that returns anonymous FLAC for lossless/hires before falling back to the official player API | NetEase Cloud Music + music-api.gdstudio.xyz mirror |
| `music-ccmixter.js` | `mm.music.ccmixter` | music | ccMixter CC remix pool: search + FLAC/OGG/MP3 downloads; anonymous, no login | ccMixter |
| `music-fma.js` | `mm.music.fma` | music | Free Music Archive CC free music, mostly 320K MP3 (some FLAC); anonymous, no login | Free Music Archive |
| `music-internetarchive.js` | `mm.music.internetarchive` | music | Internet Archive audio: public-domain / netlabel / live recordings, often FLAC; item search expanded into tracks; anonymous | Internet Archive |
| `music-jamendo.js` | `mm.music.jamendo` | music | Jamendo CC independent music: public endpoints with a per-path signature, ~128–160kbps VBR full-track downloads; anonymous, no client_id | Jamendo |
| `music-5sing.js` | `mm.music.5sing` | music | 5sing (China original-music base) original / covers / accompaniment; sq/hq/lq tiers; anonymous | 5sing (kugou) |
| `music-wikimedia.js` | `mm.music.wikimedia` | music | Wikimedia Commons public-domain / CC audio, often FLAC/OGG originals; MediaWiki API; anonymous | Wikimedia Commons |
| `music-qqmusic.js` | `mm.music.qqmusic` | music | QQ Music search / playback / lyrics in 5 quality tiers; optional cookie unlocks VIP & higher quality | QQ Music |
| `music-radio-browser.js` | `mm.music.radio-browser` | music | Radio Browser international internet-radio directory; recommend (top-clicked stations) + browse by tag / country categories; search by station name; mirror auto-failover | Radio Browser API |
| `music-radio-cn.js` | `mm.music.radio-cn` | music | China live radio: Qingting FM, Ximalaya, Yunting + Radio Browser China stations and CNR static streams; browse by source / province / genre | Qingting FM, Ximalaya, radio.cn |
| `lrclib.js` | `mm.lyrics.lrclib` | lyrics | LRCLIB open community lyrics database; timed LRC preferred; no config, no cookie | LRCLIB |
| `lyrics-kuwo.js` | `mm.lyrics.kuwo` | lyrics | Kuwo lyric search by keyword; timed lyrics by musicId | Kuwo |
| `lyrics-netease.js` | `mm.lyrics.netease` | lyrics | NetEase Cloud lyric search; timed LRC by song id with translated lines merged | NetEase Cloud Music |
| `lyrics-qq.js` | `mm.lyrics.qq` | lyrics | QQ Music lyric search; timed LRC by song mid with translated lines merged; optional cookie | QQ Music |

## Disclaimer

These plugins call **third-party public / unofficial APIs** that are unstable and can change or stop working at any time. They may be subject to rate limits, account / VIP restrictions and regional restrictions. They are provided as is, without warranty; you are responsible for how you use them and for complying with the services' terms and local law. Content belongs to its respective owners.

## How they were merged

In andyplayer, `config_common.js` (and `lyrics_common.js` for lyrics plugins) are separate helper scripts. Here the helpers are concatenated in front of each plugin (music-bilibili/netease: config_common + plugin; lyrics: config_common + lyrics_common + plugin; radio-cn: unchanged) so each file stands alone. A 3-line comment header was added; the logic is unchanged.

## Install / disable

- Release packages do not include plugins.
- Manual: copy the `.js` files into `<exe dir>/plugins` or `<dataDir>/plugins`, then restart.
- URL install: the plugin page's **安装插件** field accepts one URL per line, so paste the
  whole block below to install every source at once (`github.com/.../blob/...` links are
  rewritten to their raw form; raw links pass through):

```
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-netease.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-netease-ex.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-qqmusic.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-kugou.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-kuwo.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-bilibili.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-radio-cn.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-radio-browser.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-audius.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-invidious.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-ccmixter.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-wikimedia.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-jamendo.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-fma.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-internetarchive.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-5sing.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-navidrome.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/music-fnos.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/lyrics-netease.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/lyrics-qq.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/lyrics-kuwo.js
https://raw.githubusercontent.com/BBDXF/mmplayer/dev-plugin/plugins/lrclib.js
```

- Disable or remove: use the plugin page in the app to switch a plugin off, or delete its file.
