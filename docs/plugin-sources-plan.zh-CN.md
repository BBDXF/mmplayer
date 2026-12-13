# 音源插件规划（中文）

目标：多接几个音源，**不加 cookie 就能用，加了更好**。English: [plugin-sources-plan.md](plugin-sources-plan.md)。

## 原则
1. 匿名优先：`getMediaSource` 先走匿名链路，失败或想要更高音质时才带 cookie（`userVariables` / webview 登录，`cookieDomains`）。
2. 按返回码自动降级：QQ `104003`=VIP 曲需登录，`101404`=该音质档需登录 → 回落到免费档。
3. 沙箱够用就留在插件里；缺的原语放宿主（`mod_plugin.cpp`），插件保持薄。
4. 不依赖易死的第三方公共解析站；有备用域名/实例时用列表轮询。
5. 每个插件在 README 写明来源、风险（非官方接口，可能随时失效，使用风险自负）。

## 宿主能力（先做）
| 能力 | 用途 | 状态 |
|---|---|---|
| `sha1/sha256/sha512`、`hmacSha1/hmacSha256` | Spotify、Qobuz、PKCE、Meting 类 token | 已完成 |
| `aesEncrypt/aesDecrypt`（CBC/ECB，PKCS7） | 酷我高码率、网易 weapi | 同上 |
| `rsaNoPadEncrypt` | 网易 weapi（固定公钥） | 同上 |
| `randomHex`、`util.hexEncode/hexDecode` | guid、nonce | 同上 |
| （按需）yt-dlp 外部进程 | YouTube 兜底 | 暂不做 |

## 实测结论（匿名，2026-12-10）
| 音源 | 链路 | 匿名能力 | 加 cookie 更好 |
|---|---|---|---|
| QQ | `musicu.fcg` 搜索 → `fcg_play_single_song.fcg` 取 `media_mid` → `CgiGetVkey` 取 vkey | 免费曲 128k ✅；VIP 曲 104003 | `uin`+`qm_keyst`：VIP、192/320/flac |
| 酷狗 | `song_search_v2` → `getSongInfo.php?cmd=playInfo&hash=` | 128k ✅ 零签名 | `KugooID/kg_mid`：320/sq |
| 酷我 | `search.kuwo.cn/r.s` → `antiserver.kuwo.cn/anti.s?type=convert_url3&rid=&format=mp3` | 128k ✅ | 高码率（AES，借宿主能力） |

注意：QQ 取链必须用 `CgiGetVkey`；请求头要用 Meting 那组（`QQ音乐/54409 CFNetwork` UA + pgv cookie + `Referer: http://y.qq.com`），否则返回 `invalidq`。filename = 音质前缀 + `media_mid` + 扩展名（`M500`/`M800`/`C600`/`F000`）。

## 分批计划
**第一批（中文三大平台，全部匿名可用）**
1. 酷狗插件：搜索、播放、歌词、榜单/歌单。
2. QQ 插件：在现有 `lyrics-qq` 基础上补 `search` + `getMediaSource`；cookie 可选。
3. 酷我插件：搜索、播放（antiserver）；高码率用宿主 AES。
4. LRCLIB 歌词插件（无 key，同步 LRC）。

**第二批（开放与自建）**
5. Navidrome/Subsonic（`t=md5(密码+salt)`，歌词原生；兼容 Jellyfin）。
6. radio-browser（全球电台，与 `radio-cn` 互补）。
7. Invidious/Piped（多实例轮询，服务端已解密，插件零 decipher）。
8. Audius（含 LRC）、Internet Archive、Deezer（30s 预览）、Jamendo/Magnatune（CC）。
   → **已完成（2026-12-13）：** Internet Archive 与 Jamendo 已内置（`internetarchive.js`、`jamendo.js`），
   另加 ccMixter（`ccmixter.js`）、维基共享资源（`wikimedia.js`）、Free Music Archive（`fma.js`）与
   5sing（`5sing.js`），全部免登录、整曲、逐源设 mime。Deezer（30s 预览）仍待做。

**第三批（视需求）**
9. 网易云增强：`MUSIC_U` cookie、多档音质；weapi 改用宿主 AES+RSA。
10. B站音乐分区；咪咕（2025 起加签，难）；洛雪源桥（`lx.request` shim，导入社区 source.js）；Meting 代理。
11. Spotify 元数据（client-credentials）、SoundCloud、Bandcamp、Qobuz（候补）。

明确不做：YouTube InnerTube 直连、librespot 播放、Tidal（缺原语且 DRM/风控）。

## 每个插件的完成标准
- 无 cookie：搜索 + 播放一首免费曲成功（一次冒烟，本地验证）。
- cookie 可选项写进 `userVariables`，缺失时不报错。
- 失败信息可读（HTTP 状态/返回码），不静默。
- 插件 README 双语条目；插件放 `plugins/`，随包发布，**默认关闭**（与示例插件相同的 opt-in 策略待定，见下）。

## 待你决定
- 新音源插件随包默认开启还是默认关闭？（建议：与现有 netease/bilibili 一致，随包开启；风险提示写在 README。）
- 第一批是否包含咪咕？（建议放第三批。）
