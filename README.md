# mmplayer

Portable desktop music player: [drawgui](https://github.com/BBDXF/drawgui) UI + QuickJS (JS app logic) + libmpv ([libmmpv](https://github.com/BBDXF/libmmpv)).
Status: **P1 (desktop skeleton)** — see [docs/plan.md](docs/plan.md).

License: TBD (owner decides).

## What it is
`mmplayer` is a C++20 host executable embedding QuickJS with:
- `dg` / `drawgui` modules (drawgui C ABI + helpers, from the pinned drawgui tag),
- `mpv` (libmpv, dlopen'ed; events on the main thread, `time-pos` ≤ 4 Hz),
- `http` (libcurl worker threads, Promise + cancel),
- `sys` (readdir/writeFile/cpuMs helpers).

`app/main.js` is the minimal player (track list, play/pause, seek slider, time, volume, folder dialog).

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

## Build (Windows, MSVC + vcpkg)
```
vcpkg install curl:x64-windows-static-md
cmake -S . -B build -DCMAKE_TOOLCHAIN_FILE=%VCPKG_ROOT%/scripts/buildsystems/vcpkg.cmake -DVCPKG_TARGET_TRIPLET=x64-windows-static-md
cmake --build build --config Release
ctest --test-dir build -C Release --output-on-failure
```
`libmpv-2.dll` (mingw) is loaded at runtime via `LoadLibrary`, so no import library is needed.

## Tests
`fixture_media` (generated WAVs), `mpv_playback`, `http_request` (local python server), `idle_cpu` (prints `IDLE_CPU_PERCENT`), `app_smoke` (runs `app/main.js` in verify mode).
