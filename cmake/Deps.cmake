# Pinned, hash-verified dependencies. Everything is downloaded into the build
# tree (MMPLAYER_DEPS_DIR); no binaries are ever committed.
#
# Outputs: drawgui_DIR (find_package ready), DRAWGUI_SRC (source tag archive,
# used only for the QuickJS bindings), QJS_SRC, MMPV_ROOT (libmmpv package).

set(MMPLAYER_DEPS_DIR "${CMAKE_BINARY_DIR}/deps" CACHE PATH "Download/extract cache for pinned deps")

set(DG_VER "0.3.0-preview.3")
set(DG_TAG "v0.3.0-preview.3")
set(MMPV_TAG "v0.1.0-preview.1")
set(QJS_VER "0.18.0")

if(WIN32)
  set(DG_PKG "drawgui-${DG_VER}-windows-x64.zip")
  set(DG_SHA "c1ca762db0435ca75beff0f7f0b09bf9ba944c6f19b0ac7441a5a5e6cc00bead")
  set(MMPV_PKG "libmmpv-music-win-x86_64-net.zip")
  set(MMPV_SHA "f8c77a6374ae7bceeadde440bdb9e0cf8f60e929e02981f2ab01eeab8fa0386e")
elseif(CMAKE_SYSTEM_NAME STREQUAL "Linux")
  set(DG_PKG "drawgui-${DG_VER}-linux-x64.tar.gz")
  set(DG_SHA "821382fdefd86f3a9e72b0fd2aca5f1d6440c79a281e7515916d4d68f1877f8e")
  set(MMPV_PKG "libmmpv-music-linux-x86_64-net.tar.gz")
  set(MMPV_SHA "d34375baf8ae0df7d9dde23c0576673ae75be97f2d9fb4316e31503da6adc692")
else()
  message(FATAL_ERROR "mmplayer P1 supports Linux x64 and Windows x64 only")
endif()

# mmplayer_fetch(<name> <url> <sha256> <out_extract_dir>) - download (3 tries) + extract once.
function(mmplayer_fetch name url sha out_dir)
  file(MAKE_DIRECTORY "${MMPLAYER_DEPS_DIR}")
  get_filename_component(fname "${url}" NAME)
  set(archive "${MMPLAYER_DEPS_DIR}/${name}-${fname}")
  set(stamp "${out_dir}/.extracted")
  if(NOT EXISTS "${stamp}")
    set(ok FALSE)
    foreach(try RANGE 1 3)
      file(DOWNLOAD "${url}" "${archive}" EXPECTED_HASH SHA256=${sha} STATUS st TLS_VERIFY ON)
      list(GET st 0 code)
      if(code EQUAL 0)
        set(ok TRUE)
        break()
      endif()
      message(WARNING "download ${name} try ${try} failed: ${st}")
      file(REMOVE "${archive}")
    endforeach()
    if(NOT ok)
      message(FATAL_ERROR "could not download ${url} (sha256 ${sha})")
    endif()
    file(REMOVE_RECURSE "${out_dir}")
    file(MAKE_DIRECTORY "${out_dir}")
    file(ARCHIVE_EXTRACT INPUT "${archive}" DESTINATION "${out_dir}")
    file(WRITE "${stamp}" "${sha}\n")
  endif()
endfunction()

# --- drawgui binary package (C ABI library + headers + cmake config) -----------
set(_dg_base "https://github.com/BBDXF/drawgui/releases/download/${DG_TAG}")
mmplayer_fetch(drawgui "${_dg_base}/${DG_PKG}" "${DG_SHA}" "${MMPLAYER_DEPS_DIR}/drawgui-pkg")
file(GLOB _dg_roots LIST_DIRECTORIES TRUE "${MMPLAYER_DEPS_DIR}/drawgui-pkg/*")
foreach(r ${_dg_roots})
  if(IS_DIRECTORY "${r}" AND EXISTS "${r}/include/drawgui/abi/drawgui.h")
    set(DRAWGUI_ROOT "${r}")
  endif()
endforeach()
if(NOT DRAWGUI_ROOT AND EXISTS "${MMPLAYER_DEPS_DIR}/drawgui-pkg/include/drawgui/abi/drawgui.h")
  set(DRAWGUI_ROOT "${MMPLAYER_DEPS_DIR}/drawgui-pkg")
endif()
if(NOT DRAWGUI_ROOT)
  message(FATAL_ERROR "drawgui package layout not recognised under ${MMPLAYER_DEPS_DIR}/drawgui-pkg")
endif()

# --- drawgui source tag: only bindings/quickjs/{src,js} are used (the prebuilt
# package ships the drawgui_qjs executable but no reusable host library) -----
mmplayer_fetch(drawgui-src
  "https://github.com/BBDXF/drawgui/archive/refs/tags/${DG_TAG}.tar.gz"
  "2132806eea3978c59407a924a8e6af893ef98aa2b2f475a894e2ad7a264db28d"
  "${MMPLAYER_DEPS_DIR}/drawgui-src")
set(DRAWGUI_QJS_SRC "${MMPLAYER_DEPS_DIR}/drawgui-src/drawgui-${DG_VER}/bindings/quickjs")
if(NOT EXISTS "${DRAWGUI_QJS_SRC}/src/dgq.cpp")
  file(GLOB _s LIST_DIRECTORIES TRUE "${MMPLAYER_DEPS_DIR}/drawgui-src/*")
  message(FATAL_ERROR "drawgui source layout unexpected: ${_s}")
endif()

# --- quickjs-ng (same pin as drawgui's cmake/FetchQuickJS.cmake) ---------------
mmplayer_fetch(quickjs
  "https://github.com/quickjs-ng/quickjs/archive/refs/tags/v${QJS_VER}.tar.gz"
  "28bcd89aa3683fd2a946537e5ce3f11cc46b5cbf3383c7561aaef3df5ff9f1dd"
  "${MMPLAYER_DEPS_DIR}/quickjs")
set(QJS_SRC "${MMPLAYER_DEPS_DIR}/quickjs/quickjs-${QJS_VER}")

# --- libmmpv (music profile, network) -------------------------------------------
mmplayer_fetch(libmmpv "https://github.com/BBDXF/libmmpv/releases/download/${MMPV_TAG}/${MMPV_PKG}"
  "${MMPV_SHA}" "${MMPLAYER_DEPS_DIR}/libmmpv")
file(GLOB _mp_roots LIST_DIRECTORIES TRUE "${MMPLAYER_DEPS_DIR}/libmmpv/*")
foreach(r ${_mp_roots})
  if(IS_DIRECTORY "${r}" AND EXISTS "${r}/include/mpv/client.h")
    set(MMPV_ROOT "${r}")
  endif()
endforeach()
if(NOT MMPV_ROOT AND EXISTS "${MMPLAYER_DEPS_DIR}/libmmpv/include/mpv/client.h")
  set(MMPV_ROOT "${MMPLAYER_DEPS_DIR}/libmmpv")
endif()
if(NOT MMPV_ROOT)
  message(FATAL_ERROR "libmmpv package layout not recognised")
endif()
