find_package(Python3 COMPONENTS Interpreter REQUIRED)

set(MM_MEDIA "${CMAKE_BINARY_DIR}/test-media")
set(MM_ENV "SDL_VIDEODRIVER=dummy" "MM_TEST_MEDIA=${MM_MEDIA}")

function(mm_js_test name script)
  add_test(NAME ${name} COMMAND mmplayer "${CMAKE_CURRENT_SOURCE_DIR}/${script}" ${ARGN})
  set_tests_properties(${name} PROPERTIES ENVIRONMENT "${MM_ENV}" TIMEOUT 60)
endfunction()

# fixture: generated audio files
mm_js_test(fixture_media gen_fixtures.js)
set_tests_properties(fixture_media PROPERTIES FIXTURES_SETUP media TIMEOUT 30)

mm_js_test(mpv_playback mpv_test.js)
set_tests_properties(mpv_playback PROPERTIES FIXTURES_REQUIRED media)

mm_js_test(idle_cpu idle_test.js)

# app smoke test: the real app/main.js in verify mode on the generated folder
add_test(NAME app_smoke COMMAND mmplayer "${MM_MEDIA}")
set_tests_properties(app_smoke PROPERTIES ENVIRONMENT "${MM_ENV};MMPLAYER_VERIFY=1;MMPLAYER_AO=null;XDG_CONFIG_HOME=${CMAKE_BINARY_DIR}/test-config;XDG_CACHE_HOME=${CMAKE_BINARY_DIR}/test-cache"
  FIXTURES_REQUIRED media TIMEOUT 60)

add_test(NAME http_request
  COMMAND "${Python3_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/http_server.py"
          "$<TARGET_FILE:mmplayer>" "${CMAKE_CURRENT_SOURCE_DIR}/http_test.js")
set_tests_properties(http_request PROPERTIES ENVIRONMENT "${MM_ENV}" TIMEOUT 120)
