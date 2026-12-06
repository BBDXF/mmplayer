# mmplayer

Portable desktop music player: [drawgui](https://github.com/BBDXF/drawgui) UI + QuickJS (JS app logic) + libmpv ([libmmpv](https://github.com/BBDXF/libmmpv)).
Status: **P1 (desktop skeleton)** — see [docs/plan.md](docs/plan.md).

License: MIT (see [License](#license)).

## What it is
`mmplayer` is a C++20 host executable embedding QuickJS with:
- `dg` / `drawgui` modules (drawgui C ABI + helpers, from the pinned drawgui tag),
- `mpv` (libmpv, dlopen'ed; events on the main thread, `time-pos` ≤ 4 Hz),
- `http` (libcurl worker threads, Promise + cancel),
- `sys` (readdir/writeFile/cpuMs helpers).

`app/main.js` is the player: light theme (dark toggle, remembered), recursive folder scan, transport bar. "Open folder" tries the native dialog first and falls back to a built-in folder browser (no portal/zenity needed, e.g. WSL); drag & drop of folders/audio files works too. Last folder and theme are stored in `~/.config/mmplayer/config.json`. Env: `MMPLAYER_FORCE_FALLBACK=1` always uses the built-in browser.

## Build (Linux)
Needs: cmake ≥ 3.20, ninja/make, g++ (C++20), libcurl dev (`libcurl4-openssl-dev`), python3, system SDL3 ≥ 3.2 at runtime
(`libsdl3-dev`; or `CMAKE_PREFIX_PATH` + `LD_LIBRARY_PATH` to your own build), and libpulse/libpipewire runtime libs for libmpv.
```
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build
SDL_VIDEODRIVER=dummy ctest --test-dir build --output-on-failure
build/bin/mmplayer ~/Music          # run the player on a folder
```
Dependencies (drawgui, libmmpv, quickjs-ng) are downloaded into `build/deps` with SHA256 verification.

## Linux package
`scripts/package-linux.sh` (after building) creates `dist/mmplayer-linux-x64{,.tar.gz}` (RPATH `$ORIGIN/../lib`, bundles libdrawgui, libdrawgui_js, libmpv, libSDL3, licenses, `run.sh`). Set `SDL3_LIB_DIR` to the dir with `libSDL3.so.0` if not auto-found.

## Build (Windows, MSVC + vcpkg)
```
vcpkg install curl:x64-windows-static-md
cmake -S . -B build -DCMAKE_TOOLCHAIN_FILE=%VCPKG_ROOT%/scripts/buildsystems/vcpkg.cmake -DVCPKG_TARGET_TRIPLET=x64-windows-static-md
cmake --build build --config Release
ctest --test-dir build -C Release --output-on-failure
```
`libmpv-2.dll` (mingw) is loaded at runtime via `LoadLibrary`, so no import library is needed.

## Tests
`fixture_media` (generated WAVs), `mpv_playback`, `http_request` (local python server), `idle_cpu` (prints `IDLE_CPU_PERCENT`), `app_smoke` (runs the embedded app pack in verify mode).

## License
mmplayer's own code is MIT-licensed (see `LICENSE`, © 2026 BBDXF). The JS runtime comes from drawgui's `drawgui_js` library (MIT, includes quickjs-ng, MIT).

Third-party components:
| Component | License | Notes |
|---|---|---|
| libmpv / FFmpeg (via libmmpv) | LGPL | dynamically loaded; ship its `LICENSES` with binaries |
| drawgui | MIT | |
| quickjs-ng | MIT | |
| SDL3 | zlib | |
| libcurl | curl license | |


## 功能（A1）
本地音乐库（多文件夹、标签/封面/时长缓存）、全部歌曲/歌手/专辑/文件夹视图、歌单、播放队列与四种播放模式、搜索、正在播放页、记忆状态。数据位置：配置 `~/.config/mmplayer`（config.json / queue.json / playlists.json），缓存 `~/.cache/mmplayer/library.json`。路线图见 docs/plan.md。

## Building against a local drawgui (dev override)

By default the build downloads the pinned, hash-verified drawgui release (`cmake/Deps.cmake`). To test against a local
drawgui build/install instead (pins untouched), point `MMPLAYER_DRAWGUI_LOCAL` at its install prefix (the dir holding
`include/drawgui/abi/drawgui.h` and `lib/cmake/drawgui`), as a cmake option or an env var:

```sh
cmake -S . -B build -DMMPLAYER_DRAWGUI_LOCAL=$HOME/drawgui/build/install
MMPLAYER_DRAWGUI_LOCAL=$HOME/drawgui/build/install cmake -S . -B build   # same, via env
```

Dev mode: the app is TypeScript (`app/*.ts`, bundled by esbuild at build time; set `DRAWGUI_ESBUILD` or have `esbuild` on PATH). `MMPLAYER_APP_DIR=<build>/mmplayer_pack_stage` runs the bundled stage dir; typecheck with `npx -y -p typescript tsc --noEmit -p app` (types come from the drawgui package via the CMake-generated, gitignored `app/tsconfig.paths.json`; re-run cmake configure after changing drawgui version).
