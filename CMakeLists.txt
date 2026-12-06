cmake_minimum_required(VERSION 3.20)
project(mmplayer LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_STANDARD 11)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin")
foreach(cfg DEBUG RELEASE RELWITHDEBINFO MINSIZEREL)
  set(CMAKE_RUNTIME_OUTPUT_DIRECTORY_${cfg} "${CMAKE_BINARY_DIR}/bin")
endforeach()

include(cmake/Deps.cmake)

list(PREPEND CMAKE_PREFIX_PATH "${DRAWGUI_ROOT}")
find_package(drawgui CONFIG REQUIRED COMPONENTS js)
find_package(CURL REQUIRED)
if(UNIX)
  # libdrawgui.so links SDL3 privately, but the Linux linker still wants to resolve it
  find_package(SDL3 CONFIG REQUIRED)
endif()
find_package(Threads REQUIRED)

# --- host: main over drawgui::js (libdrawgui_js: QuickJS + dg bindings); mpv/http/sys registered on its engine ------------------------------------------------------------------------------
add_executable(mmplayer
  src/main.cpp src/mod_mpv.cpp src/mod_http.cpp src/mod_sys.cpp src/mod_tags.cpp src/mod_media.cpp)
target_include_directories(mmplayer PRIVATE src "${MMPV_ROOT}/include")
target_link_libraries(mmplayer PRIVATE drawgui::js CURL::libcurl Threads::Threads ${CMAKE_DL_LIBS})
if(UNIX)
  target_link_libraries(mmplayer PRIVATE SDL3::SDL3)
endif()
if(WIN32)
  target_link_libraries(mmplayer PRIVATE runtimeobject)
endif()
if(MSVC)
  target_compile_options(mmplayer PRIVATE /W3 /utf-8 /permissive-)
  target_compile_definitions(mmplayer PRIVATE _CRT_SECURE_NO_WARNINGS NOMINMAX)
else()
  target_compile_options(mmplayer PRIVATE -Wall -Wextra -Wno-unused-parameter)
endif()
set_target_properties(mmplayer PROPERTIES LINKER_LANGUAGE CXX)

# runtime files next to the exe: libmpv (dlopen'ed), drawgui/SDL3 DLLs on Windows, JS app
if(WIN32)
  file(GLOB _rt "${DRAWGUI_ROOT}/bin/*.dll" "${DRAWGUI_ROOT}/lib/*.dll" "${MMPV_ROOT}/bin/*.dll")
else()
  file(GLOB _rt "${MMPV_ROOT}/lib/libmpv.so*")
endif()
foreach(f ${_rt})
  add_custom_command(TARGET mmplayer POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E copy_if_different "${f}" "$<TARGET_FILE_DIR:mmplayer>")
endforeach()
# JS app (+ manifest) as bytecode, embedded into the exe; theme/icons come from drawgui's builtin pack
# Workaround: drawgui v0.3.0-preview.14's drawgui_add_pack does not parse ENTRY/EXTERNAL
# (cmake_parse_arguments lacks them). Re-define it from a patched copy until upstream fixes it.
find_file(_dg_packcmake DrawguiPack.cmake PATHS "${DRAWGUI_ROOT}/lib/cmake/drawgui" NO_DEFAULT_PATH)
file(READ "${_dg_packcmake}" _dg_pack_src)
string(REPLACE "\"BYTECODE;EMBED\" \"DIR;OUTPUT\" \"\"" "\"BYTECODE;EMBED\" \"DIR;OUTPUT;ENTRY\" \"EXTERNAL\"" _dg_pack_src "${_dg_pack_src}")
string(REPLACE "CMAKE_CURRENT_LIST_DIR" "_DG_PACK_ORIG_DIR" _dg_pack_src "${_dg_pack_src}")
get_filename_component(_DG_PACK_ORIG_DIR "${_dg_packcmake}" DIRECTORY)
string(REGEX REPLACE "string\\(REPLACE \";\"[^\n]*_ext[^\n]*\\)" [=[set(_ext "${P_EXTERNAL}")]=] _dg_pack_src "${_dg_pack_src}")
file(WRITE "${CMAKE_BINARY_DIR}/DrawguiPackPatched.cmake" "${_dg_pack_src}")
include("${CMAKE_BINARY_DIR}/DrawguiPackPatched.cmake")
drawgui_add_pack(mmplayer DIR "${CMAKE_SOURCE_DIR}/app" BYTECODE EMBED EXTERNAL mpv http sys tags media)

enable_testing()
add_subdirectory(tests)
