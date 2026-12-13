# Music source plugin plan

Goal: add more sources that **work without cookies and work better with them**. 中文: [plugin-sources-plan.zh-CN.md](plugin-sources-plan.zh-CN.md).

## Principles
1. Anonymous first: `getMediaSource` tries the anonymous path; cookies (`userVariables` / webview login, `cookieDomains`) are only used when it fails or for higher quality.
2. Degrade by return code: QQ `104003` = VIP song needs login, `101404` = this quality needs login → fall back to the free tier.
3. If the sandbox can do it, keep it in the plugin; missing primitives go into the host (`mod_plugin.cpp`) so plugins stay thin.
4. No dependence on fragile third-party resolver sites; rotate through a list when mirrors/instances exist.
5. Every plugin README states the source and the risk (unofficial APIs, may break at any time, use at your own risk).

## Host capabilities (first)
| Capability | Used for | Status |
|---|---|---|
| `sha1/sha256/sha512`, `hmacSha1/hmacSha256` | Spotify, Qobuz, PKCE, Meting-style tokens | done |
| `aesEncrypt/aesDecrypt` (CBC/ECB, PKCS7) | Kuwo high bitrate, NetEase weapi | done |
| `rsaNoPadEncrypt` | NetEase weapi (fixed public key) | done |
| `randomHex`, `util.hexEncode/hexDecode` | guid, nonce | done |
| (on demand) yt-dlp child process | YouTube fallback | not planned yet |

## Measured results (anonymous, 2026-12-10)
| Source | Chain | Anonymous | Better with cookie |
|---|---|---|---|
| QQ | `musicu.fcg` search → `fcg_play_single_song.fcg` for `media_mid` → `CgiGetVkey` | free songs 128k ✅; VIP songs 104003 | `uin`+`qm_keyst`: VIP, 192/320/flac |
| Kugou | `song_search_v2` → `getSongInfo.php?cmd=playInfo&hash=` | 128k ✅ no signature | `KugooID/kg_mid`: 320/sq |
| Kuwo | `search.kuwo.cn/r.s` → `antiserver.kuwo.cn/anti.s?type=convert_url3&rid=&format=mp3` | 128k ✅ | high bitrate (AES, via host) |

Notes: QQ must use `CgiGetVkey`; use Meting's request headers (`QQ音乐/54409 CFNetwork` UA + pgv cookie + `Referer: http://y.qq.com`) or you get `invalidq`. filename = quality prefix + `media_mid` + extension (`M500`/`M800`/`C600`/`F000`).

## Batches
**Batch 1 (the three big Chinese platforms, all anonymous)**
1. Kugou: search, play, lyrics, charts/playlists.
2. QQ: add `search` + `getMediaSource` on top of `lyrics-qq`; cookie optional.
3. Kuwo: search, play (antiserver); high bitrate through host AES.
4. LRCLIB lyrics (no key, synced LRC).

**Batch 2 (open / self-hosted)**
5. Navidrome/Subsonic (`t=md5(password+salt)`, native lyrics; Jellyfin-compatible).
6. radio-browser (worldwide radio, complements `radio-cn`).
7. Invidious/Piped (instance rotation, server-side decipher).
8. Audius (with LRC), Internet Archive, Deezer (30 s previews), Jamendo/Magnatune (CC).
   → **Done (2026-12-13):** Internet Archive and Jamendo are shipped (`internetarchive.js`, `jamendo.js`),
   plus ccMixter (`ccmixter.js`), Wikimedia Commons (`wikimedia.js`), Free Music Archive (`fma.js`) and
   5sing (`5sing.js`). All no-login, full-file, mime per source. Deezer (30 s previews) remains open.

**Batch 3 (as needed)**
9. NetEase upgrade: `MUSIC_U` cookie, multiple qualities; weapi via host AES+RSA.
10. Bilibili music section; Migu (signed since 2025, hard); LX source bridge (`lx.request` shim, import community source.js); Meting proxy.
11. Spotify metadata (client-credentials), SoundCloud, Bandcamp, Qobuz (candidates).

Not planned: YouTube InnerTube direct, librespot playback, Tidal (missing primitives, DRM/risk control).

## Definition of done per plugin
- No cookie: search + play one free song works (one smoke test, local).
- Optional cookie in `userVariables`; missing cookie is not an error.
- Readable failures (HTTP status / return code), never silent.
- Bilingual README entry; plugin ships in `plugins/`.

## Open questions
- New source plugins on or off by default in the package? (Suggested: on, like netease/bilibili; risk note in README.)
- Include Migu in batch 1? (Suggested: batch 3.)
