// mmplayer - main over drawgui's embeddable QuickJS runtime (drawgui::js).
// Registers the native modules "mpv", "http" and "sys" (src/modules.h) on the
// shared QuickJS engine and runs app/main.js.
//
//   mmplayer [--verify] [script.js] [args...]
// A first argument ending in .js runs that script; anything else runs the
// bundled app/main.js with the arguments.
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include <drawgui/js/drawgui_js.h>

#include "modules.h"

#ifdef _WIN32
#include <stdlib.h>
#endif

namespace mm {
namespace {
dgjs_t* g_js = nullptr;

int register_all(JSContext* ctx, void*) {
  return mm::register_mpv(ctx) && mm::register_http(ctx) && mm::register_sys(ctx) && mm::register_tags(ctx) && mm::register_media(ctx) ? 0 : -1;
}
double hook_deadline(void*) { return mm::mpv_next_deadline(); }
int hook_pump(JSContext* ctx, void*) { return mm::pump_http(ctx) && mm::pump_mpv(ctx) && mm::pump_media(ctx) ? 1 : 0; }
void hook_shutdown(JSContext* ctx, void*) {
  mm::shutdown_media(ctx);
  mm::shutdown_http(ctx);
  mm::shutdown_mpv(ctx);
}
}  // namespace

dg_app_t* host_app() { return g_js ? dgjs_app(g_js) : nullptr; }
double now_ms() { return dgjs_now_ms(); }
}  // namespace mm

int main(int argc, char** argv) {
  std::vector<std::string> rest;
  bool verify = false;
  for (int i = 1; i < argc; ++i) {
    if (std::strcmp(argv[i], "--verify") == 0 && rest.empty()) {
      verify = true;
    } else {
      rest.emplace_back(argv[i]);
    }
  }
  if (rest.empty() || rest[0].size() < 3 || rest[0].compare(rest[0].size() - 3, 3, ".js") != 0) {
    rest.insert(rest.begin(), mm::exe_dir() + "/app/main.js");
  }
  if (verify) {
#ifdef _WIN32
    _putenv_s("DG_VERIFY", "1");
    if (!std::getenv("SDL_VIDEODRIVER")) _putenv_s("SDL_VIDEODRIVER", "dummy");
#else
    setenv("DG_VERIFY", "1", 1);
    setenv("SDL_VIDEODRIVER", "dummy", 0);
#endif
  }
  std::vector<const char*> av;
  for (const std::string& s : rest) av.push_back(s.c_str());

  dgjs_t* js = dgjs_new(static_cast<int>(av.size()), av.data());
  if (!js) {
    std::fprintf(stderr, "mmplayer: cannot create the JS runtime\n");
    return 2;
  }
  mm::g_js = js;
  if (dgjs_register_modules(js, mm::register_all, nullptr) != 0) {
    std::fprintf(stderr, "mmplayer: module registration failed\n");
    dgjs_free(js);
    return 2;
  }
  dgjs_hooks hooks{};
  hooks.next_deadline = mm::hook_deadline;
  hooks.pump = mm::hook_pump;
  hooks.shutdown = mm::hook_shutdown;
  dgjs_set_hooks(js, &hooks);
  if (dgjs_run_file(js, av[0]) != 0) {
    std::fprintf(stderr, "mmplayer: cannot read %s\n", av[0]);
    dgjs_free(js);
    return 2;
  }
  const int code = dgjs_run(js);
  dgjs_free(js);
  mm::g_js = nullptr;
  return code;
}
