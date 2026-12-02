# 跨端音乐播放器方案 v2

> 状态：**P1 进行中**（v2 方案；仓库 BBDXF/mmplayer，Linux 骨架 + CI 构建 Linux/Windows）。
> 结论：**桌面**一套共享框架 = drawgui UI + QuickJS 业务核心 + libmpv；**Android** 只复用 libmpv `.so` 与 QuickJS，其余全原生（本质是 andyplayer 把 ExoPlayer 换成 libmpv）。先 Windows + Linux，先只做音乐。

---

## 1. 已确认决策

1. **Android**：仅复用底层 libmpv `.so`（libmmpv music profile，`audiotrack` AO）和 QuickJS。UI 用 Kotlin，后台播放用前台 Service，MediaSession/通知、AudioFocus、网络均走原生。**不使用 drawgui。**
2. **桌面**（Windows、Linux，之后 macOS）：同一套 drawgui UI + QuickJS 业务核心 + libmpv，各桌面系统代码相同。
3. **优先级**：Windows 和 Linux 先行。macOS 延后（libmmpv 与 drawgui 目前都不支持 macOS）。
4. **桌面 JS 插件网络**：libcurl。TLS 后端优先 mbedTLS，与 libmmpv 保持一致；Windows 也可用 Schannel（见待定）。
5. **只做音乐**。video、Surface、`--wid`、自定义绘制都延后。

## 2. 现状（已核验）

- **libmmpv**：支持 Linux x86_64/arm64、Windows x86_64/arm64（llvm-mingw，只导入系统 DLL）、Android 4 个 ABI。music 版 gzip 约 2.6–2.7 MB。只导出 C ABI `mpv_*`。
- **drawgui**：**v0.3.0-preview.9 已基本可用**（ABI 0.8）：HiDPI、LIST 虚拟化、图片引用计数、字体、拖放/文件对话框/剪贴板、无边框窗口 + 内置标题栏（`MMPLAYER_SYSTEM_FRAME=1` 可改回系统边框）；预编译包（Linux 需系统 SDL3 ≥ 3.2；Windows 自带 SDL3.dll）；
  QuickJS 宿主 `drawgui_qjs`（轮询事件循环，`setTimeout`/Promise/console，模块 `dg` 含全部 136 个 C ABI 函数，辅助模块 `drawgui`：on/once/run/mount/patch）；
  线程安全的 `dg_wake()` / `dg_post_user_event()`。
  - 预编译包只带 `drawgui_qjs` 可执行文件，**没有可复用的宿主库**，无法注册额外原生模块 → P1 自建宿主（见 §3.1）。
- **工具链**：drawgui 用 MSVC，libmmpv 用 mingw，**不能静态链接成一个二进制**。Windows 包 = `app.exe` + `libmpv-2.dll` + `SDL3.dll`（+ curl），只走纯 C ABI 边界，内存用 `mpv_free` 释放。
- **andyplayer**（`/home/andy/ai_home/learn/andyplayer`）：Kotlin/Compose/ExoPlayer，QuickJS 插件（bili、lyrics_kuwo、lyrics_netease 等）需要 HTTP。

## 依赖引用（固定版本，CMake 下载并校验 SHA256，不提交二进制）

| 依赖 | 版本 | 用途 |
|---|---|---|
| drawgui | `v0.3.0-preview.9`（linux-x64.tar.gz / windows-x64.zip） | C ABI 库 `libdrawgui`、JS 运行时库 `drawgui_js`（`drawgui::js`：`dg` 绑定、`drawgui.js`、导出 QuickJS C API） |
| libmmpv | `v0.1.0-preview.1`（music-linux-x86_64-net / music-win-x86_64-net） | libmpv 动态库 + `mpv/client.h` |
| quickjs-ng | 内置于 `drawgui_js`（`v0.18.0`），mmplayer 不再单独引用 | JS 引擎 |
| libcurl | Linux 系统 dev 包；Windows vcpkg（`x64-windows-static-md`） | `http.request` |

哈希见 `cmake/Deps.cmake`。

> 截至 2026-12-02 核对：drawgui `v0.3.0-preview.9`、libmmpv `v0.1.0-preview.1` 均为各自最新发布版本。

## 3. 架构

**桌面**（Windows / Linux，同一份代码）
```
drawgui UI (SDL3 + Skia CPU)        <- 事件、UI 树
        ^ dg_wake / DG_EVENT_USER
QuickJS 业务核心（主线程唯一执行 JS）
  队列 / 插件 / 歌词 / SQLite / http.request / setTimeout / Promise
        |                    |
   mpv bridge             libcurl worker 线程
        |
libmpv (libmmpv music, 动态库)
```
- `mpv_set_wakeup_callback` 和 curl worker 线程只调用 `dg_wake` / 投递 `DG_EVENT_USER`。
- 主循环被唤醒后 `mpv_wait_event(0)` 取空事件，并只在主线程执行 JS。

### 3.1 P1 实现决策
- **宿主**：自有可执行文件 `mmplayer`（C++20），`src/main.cpp` 链接 `drawgui::js`（`find_package(drawgui COMPONENTS js)`），在其导出的 QuickJS 引擎上注册原生模块 `mpv`、`http`、`sys`，并通过 `dgjs_set_hooks` 挂接 mpv 唤醒时限 / 泵 / 关闭回调；不再 fork host.cpp，也不再依赖源码包。
- **libmpv 加载**：运行时 `dlopen`/`LoadLibrary`（只用 `client.h`），MSVC 无需导入库（`libmpv.dll.a` 是 mingw 格式，不生成 `.lib`）。查找顺序：`MMPLAYER_LIBMPV` → exe 同目录 → 系统路径。
- **事件**：`mpv_set_wakeup_callback` → `dg_wake`；curl worker → `dg_post_user_event`；主循环醒来后在主线程 `mpv_wait_event(0)` / 结算 Promise。`time-pos` 限速 ≤ 4 Hz。
- **http**：libcurl，4 个 worker 线程；`http.request({method,url,headers,body,timeout,as})` → Promise，可 `.cancel()`。

**Android**（不使用 drawgui）
```
Kotlin UI (Compose)
前台 Service + MediaSession/通知 + AudioFocus
网络：原生 HTTP 栈
QuickJS（插件/业务 JS，经 JNI）
libmpv .so (music, audiotrack AO) <- 替换 ExoPlayer
```

## 4. 阶段

### P1 桌面骨架（Linux）— 进行中
（drawgui 已提供 HiDPI/LIST 虚拟化/文件对话框/QuickJS 宿主，P1 不再自己补这些，只做 mpv/http 原生模块和最小 JS 播放器；CI 同时构建 Linux + Windows。）
QuickJS host、mpv bridge、`dg_wake` 事件循环、curl `http.request`、`setTimeout`/Promise；用 JS 写最小播放器（列表、播放/暂停、进度）。
- 在 Linux 上播放本地 mp3 并出声。
- JS 里 `http.request` 能完成一次 HTTPS GET。
- 空闲 CPU < 1%。
- mpv 和 curl 回调不直接执行 JS，只走 `dg_wake`。

### P2 Windows 打包
完成 drawgui Windows 部分：SDL3 DLL 随包，便携 zip，干净机器运行。
- 同一份 JS 在 Windows 上与 Linux 行为一致。
- CI 冒烟：MSVC 编译的 exe 加载 mingw 的 `libmpv-2.dll` 并播放。
- 干净 Windows 机器解压即运行，不需安装其他依赖。
- 便携 zip < 20 MB。

### P3 桌面 MVP
本地文件、队列、随机/循环、一个在线插件（bili）、歌词、SQLite 持久化。
- 本地目录扫描并播放，队列顺序和随机/循环正确。
- bili 插件能搜索并播放一首歌。
- 歌词同步显示。
- 重启后队列和设置恢复。

### P4 Android
andyplayer 的 ExoPlayer 换成 libmpv `.so`（JNI）；尽量复用桌面的 QuickJS 插件/业务 JS；后台播放、MediaSession 保持原生。
- 真机播放本地和 bili 音频，息屏后继续播放。
- 通知栏/耳机按键控制正常，AudioFocus 行为正确。
- 现有 JS 插件无需改动或仅小改即可运行。
- APK 增量约为 libmpv music 的 2.5 MB 加 QuickJS。

### Later
macOS（需先补 libmmpv 和 drawgui 支持）、更多插件、video。

## 5. 不做（当前）
video、Surface/`--wid`、drawgui 自定义绘制、macOS、Android 上的 drawgui。分发前核对 LGPL（libmpv/FFmpeg）等许可证。

## 6. 待定小问题

1. libcurl TLS 后端：全平台 mbedTLS，还是 Windows 用 Schannel。
2. 桌面与 Android 共享的 JS 业务代码边界：插件接口（`http`、存储、日志）如何统一，Android 的 `http` 由原生实现。
3. SQLite 在桌面静态链入还是随包；Android 是否仍用 Room。
4. 桌面 UI 在 Linux 上用哪种音频后端的默认选择（ALSA / PulseAudio / PipeWire）。

## 空闲 CPU 调查（2026-12-02）

现象：dummy 驱动下空闲 ≈2.8–3.9% CPU，去掉 mpv 后相同。
实测（单线程，只有主线程消耗；curl worker/mpv 线程 0 ticks）：约 **820 次上下文切换/秒**，`dummy` 与 `offscreen` 驱动一致（3.2–3.9%）。
原因：非 mmplayer 代码。host 无定时器时 `dg_wait_events(-1)` 无限等待；`app/main.js` 无周期定时器；mpv 仅在有挂起的 time-pos 时给出 deadline。
drawgui `src/platform/sdl3/window_manager.cpp:1372`（`WindowManager::pump`）调用 `SDL_WaitEventTimeout`，而 SDL3 的 dummy/offscreen 视频驱动没有 `WaitEventTimeout`+`SendWakeupEvent`
（SDL_events.c `SDL_WaitEventTimeoutNS` 要求二者齐备，否则回退为 ~1 ms 轮询）。因此这是 dummy 驱动的假象；X11/Wayland 驱动是真阻塞等待（本机无 Xvfb，未能实测）。
无需改 mmplayer；上游（drawgui）无需改动，仅在需要无头 CI 度量时注意。`idle_cpu` 测试阈值仍为 5%（dummy 下的轮询底噪）；真实显示下目标 <1% 待在有显示的机器上确认。

## FLAC 播放结束时的 mpv 报错（2026-12-02）
现象：每首 FLAC 播完后 stderr 出现 `flac: invalid sync code / invalid frame header / decode_frame() failed`、`Error decoding audio`。
证据（~/shared/media/*.flac，只读）：`flac -t` 对 4/5 个文件在“已处理 total_samples 个采样之后”报 LOST_SYNC；
STREAMINFO total_samples 与完整解码输出一致（如 10231200 / 8999900 / 9918000 / 10260614 样本全部解出），无 ID3v1；
文件尾部在最后一帧之后还有多余字节（多个文件尾部相同的 `f000ff0f44444048463c360e55fff0` 类数据，被解码器当作帧头）。
结论：音频未被截断，属良性（文件尾部有垃圾/非 FLAC 数据，FFmpeg 解码器在 EOF 前尝试解析）。
处理：应用默认不再向终端打印 mpv 日志（仅 MMPLAYER_DEBUG=1 打印）；真正失败仍通过 end-file reason=error 在 UI 状态栏提示。
上游事项（可选）：FFmpeg flac 解码器/解复用器可在已达 STREAMINFO total_samples 后忽略尾部数据，避免日志噪声。

## 路线图：A1 / A2 / B（2026-12-02）

目标：从“能播放”变成日常可用的本地播放器，界面参考网易云 / QQ 音乐（左侧导航、大封面、歌词页）。

### A1 本地播放器核心 + 布局（已完成）
- `app/` 拆成模块：`util / config / ctx / layout / library / player / views / selftest / main`。
- 原生 `tags` 模块（`src/mod_tags.cpp`，无第三方依赖）：读 MP3(ID3v2.2–2.4)、FLAC、Ogg Vorbis/Opus、MP4/M4A、WAV 的标题/歌手/专辑/时长/内嵌封面；GB2312/GBK 乱码自动转 UTF-8；失败时回退文件名“歌手 - 标题”。
- 标签缓存 `~/.cache/mmplayer/library.json`（路径 + mtime + 大小为键），增量扫描、分片执行（5000 首约 4 s 后台扫完，界面不卡）。
- 媒体库：多个音乐文件夹（设置页增删）、全部歌曲 / 歌手 / 专辑 / 文件夹、用户歌单（新建 / 重命名 / 删除 / 加歌 / 移除，`playlists.json`）。
- 播放：顺序 / 列表循环 / 单曲循环 / 随机（队列即播放顺序，随机时队列显示随机顺序）；队列面板：下一首播放、加入队列、移除、上移下移、清空、保存为歌单。
- 搜索：当前视图内模糊过滤（多词 AND，字母按序匹配）。
- 记忆：队列、当前曲目、进度、模式、音量、窗口大小、上次视图；启动后恢复为暂停。
- 正在播放页：大封面 + 标题信息；歌词区域预留（`nLyrics` 列表，A2 填充）。

### A2 歌词 + 快捷键 / 系统集成（已完成，托盘除外）
- 本地 `.lrc`（同名文件、内嵌歌词）解析，正在播放页逐行高亮滚动；底栏迷你歌词可选。
- 应用内快捷键（空格、左右、音量、模式、搜索 Ctrl+F），全局媒体键。
- Linux MPRIS（D-Bus）、Windows SMTC：元数据、封面、播放控制；托盘 / 最小化到托盘可选。

### B 插件系统（兼容 AndyPlayer）+ 网络
- 参考 `learn/andyplayer`（Android Kotlin，README + docs/PLUGIN_API.md，只读）：在 QuickJS 里实现同名插件 API，使现有 JS 插件尽量无需修改。
- 音源插件：搜索 / 取播放地址 / 音质选择；歌词插件；电台；插件的用户配置与 cookie（`http` 模块已有 libcurl）。
- 在线曲目进入同一队列 / 歌单；缓存与错误提示沿用 A1 的结构（Track 增加 `source` 字段）。
- 在线封面 / 歌词的异步加载走 `dg_node_set_image_data_ex(ASYNC)`。

### drawgui 缺口（A1 记录；preview.8 已解决大部分）
- 已解决（preview.8）：`DG_ROW_ACCENT` 播放行高亮；`DG_EVENT_SUBMIT/BLUR` 替代 Enter 快捷键；`table_set_cells` 保留选中（并支持行 key）；`dg_node_scroll_to` + `DG_EVENT_SCROLL`；`dg_node_get_rect`；`dg_app_load_image_ex(ASYNC|KEEP_COLORS)`；内置 album / repeat-one 等图标（已删除 `app/icons/`）。
- 仍存在：表格行图标固定 16 px（封面缩略图只有 16 px）；表格不支持 `dg_node_get_scroll_offset` / `scroll_to`，无法得知可见行，封面按“全部专辑、从上到下、每 tick 一张”后台加载（每专辑一次，缓存上限 600）；列表行没有强调色文字标志，歌词当前行用选中高亮；对话框内文本输入（`dg_dialog_open_ex` content）未采用，歌单重命名仍是标题处内联文本框（现用 SUBMIT/BLUR 确认）。

### P8 实现记录（2026-12-02）
- 播放行：`DG_ROW_ACCENT` + 首列小播放图标；封面：`app/covers.js`（按 目录+专辑+专辑歌手 去重，异步解码 ≤64 px，缓存持有一份引用，淘汰时释放；占位用 album 图标）。
- 歌词页：`nLyrics` 列表 + 前后各 4 个空行，`dg_node_scroll_to` 450 ms 缓动居中，用户滚轮（`DG_EVENT_SCROLL`）后 3 s 内不自动滚动；点行跳转。取代固定行窗口。

### A2 实现记录（2026-12-02）
- 歌词：`app/lyrics.js`（找 `.lrc`：同名 / “歌手 - 标题.lrc” / 内嵌 USLT·SYLT·Vorbis LYRICS·MP4 ©lyr；`tags.decodeText` 识别 UTF-8/UTF-16 BOM/GBK；多时间戳、`[offset:]`、同时间戳第二行作翻译）；`app/lyricview.js`：正在播放页固定行数窗口，当前行居中高亮，点击行跳转，无时间轴歌词用普通列表；底栏第二行显示当前歌词。
  - （P8 起改为滚动列表 + `dg_node_scroll_to`，见上。）
- 快捷键（`app/shortcuts.js`，`dg_app_add_shortcut`）：Space、Ctrl+←/→、←/→ ±5s、Ctrl+↑/↓ 音量、Ctrl+F、M、L；文本框有焦点时不触发裸键。
- `media` 原生模块（`src/mod_media.cpp` + `app/media.js`）：Linux = MPRIS，运行时 `dlopen("libdbus-1.so.3")`，无链接依赖，无会话总线则静默关闭；封面写临时文件作 `mpris:artUrl`。Windows = SMTC（C++/WinRT + `ISystemMediaTransportControlsInterop`，窗口句柄用 EnumWindows 找本进程顶层窗口），含媒体键。**Windows 部分只通过 MSVC CI 编译，未在真机验证。**
- 未做：托盘 / 最小化到托盘；SMTC 进度拖动只做了 PlaybackPositionChangeRequested。

## 单 exe 分发（drawgui preview.9 资源包）
- `app/`（含 `manifest.json`）以 BYTECODE 编译为 pack 并 EMBED 进 `mmplayer`；`main.cpp` 挂载内嵌 pack 后运行 manifest 的 `main`。开发模式：`MMPLAYER_APP_DIR=<dir>` 或 `--app <dir>` 挂载目录（高优先级）。第一个参数为 `.js` 时仍直接运行该脚本（测试用）。
- 主题/图标走 `dg_theme_load_pack` / `dg_app_load_icon`（内置包已含 fluent2 与所需全部图标，无需额外资源）；不再复制 `share/drawgui`。
- Linux 包：`bin/mmplayer lib/*.so run.sh LICENSES`（无 `app/`、`share/`）。Windows CI 产出便携 zip 作为 artifact。
- exe 大小：约 310 KB → 400 KB（pack 约 85 KB）。
