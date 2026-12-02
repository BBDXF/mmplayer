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
add_custom_command(TARGET mmplayer POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${CMAKE_SOURCE_DIR}/app" "$<TARGET_FILE_DIR:mmplayer>/app")
# drawgui theme + Fluent icons, found by app/main.js at <exe dir>/share/drawgui
add_custom_command(TARGET mmplayer POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${DRAWGUI_ROOT}/share/drawgui/themes/fluent2" "$<TARGET_FILE_DIR:mmplayer>/share/drawgui/themes/fluent2"
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${DRAWGUI_ROOT}/share/drawgui/icons/fluent" "$<TARGET_FILE_DIR:mmplayer>/share/drawgui/icons/fluent")

enable_testing()
add_subdirectory(tests)
