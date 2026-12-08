# mmplayer 架构（当前状态）

## 技术栈
- TypeScript + JSX，运行在 drawgui（preview.21）上：`drawgui/reactive`（signal / computed / effect）、`drawgui/jsx`。
- 状态集中在 `app/store.ts` 的 signal store；数据层不依赖 UI；派生状态放 `vm.ts`；视图为 `.tsx`，用响应式 props 绑定 signal。
- 播放用 libmpv，原生模块（mpv/http/media）在 `src/`。

## 分层
1. 数据层（无 UI）：`model / library / player / playlistdata / lyrics / config / media / covers`，只写 store、不碰节点。
2. 派生层：`vm.ts`。
3. 视图层：`shell / playerbar / songs / groups / playlists / now / settings`（.tsx）。

## 模块表（app/）
- `main.ts` 接线入口。
- `store.ts` 响应式 signal 状态。
- `model.ts` 共享领域类型。
- `vm.ts` 视图模型：由 store 与数据模块派生（行、分组、歌词行等）。
- `library.ts` 文件夹扫描（增量、分片）、标签缓存、分组。
- `player.ts` libmpv 播放、队列、播放模式、播放状态持久化。
- `playlistdata.ts` 用户歌单数据（playlists.json）。
- `lyrics.ts` 歌词查找、解码（UTF-8/UTF-16/GBK）、LRC 解析。
- `config.ts` 设置与缓存，JSON 原子写入。
- `media.ts` 系统媒体会话（MPRIS / SMTC）。
- `covers.ts` 封面字节获取（内嵌 → 文件夹图片，LRU）。
- `coverview.ts` 把封面挂到图片节点（行、播放栏、正在播放）。
- `ctx.ts` drawgui app / window / theme。
- `style.ts` 唯一样式表，颜色/圆角/间距仅用主题 token。
- `shortcuts.ts` 全局快捷键。
- `util.ts` 路径、格式化、环境标志。
- `shell.tsx` 标题栏 + 侧栏 + 主区 + 播放栏结构。
- `playerbar.tsx` 底部播放栏。
- `songs.tsx` 虚拟化歌曲表（全部/分组/歌单/队列）。
- `groups.tsx` 歌手/专辑/文件夹分组列表。
- `playlists.tsx` 侧栏歌单、命名、加入歌单菜单。
- `now.tsx` 正在播放页（大封面 + 歌词）。
- `plugins.ts` 插件管理数据层（扫描 / 热重载 / 启用 / 配置 / 日志，见 docs/plugins.md）。
- `pluginsview.tsx` 插件页（“插件”）：列表 + 启用开关、详情、按 userVariables 生成的配置表单、日志、删除（确认）、重新扫描 / 打开文件夹 / 拖入 .js 导入；仅在页面可见时监视目录。
- `settings.tsx` 设置页：库文件夹、主题。
- `types/` drawgui 类型声明。

## 开发流程
1. 安装 esbuild（如 `npm i esbuild`），设 `DRAWGUI_ESBUILD=<path>/node_modules/.bin/esbuild`。
2. `cmake -S . -B <build> -G Ninja` 配置时会写出 `app/tsconfig.paths.json`（drawgui 类型路径）。
3. 类型检查：`npx tsc --noEmit -p app`。
4. 构建：`ninja -C <build>`。
5. 开发运行：`MMPLAYER_APP_DIR=<build>/mmplayer_pack_stage <build>/bin/mmplayer`。
6. 无测试套件；验证 = tsc + 构建 + 无头启动：`SDL_VIDEODRIVER=dummy MMPLAYER_AO=null timeout -s KILL 5 bin/mmplayer`，无 JS 报错。
