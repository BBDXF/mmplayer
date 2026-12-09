// mmplayer - main over drawgui's embeddable QuickJS runtime (drawgui::js).
// Registers the native modules "mpv", "http" and "sys" (src/modules.h) on the
// shared QuickJS engine and runs app/main.js.
//
//   mmplayer [--app <dir>] [script.js] [args...]
// A first argument ending in .js runs that script; anything else runs the
// embedded app pack (or --app/MMPLAYER_APP_DIR dir) with the arguments.
#include <atomic>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#ifdef _WIN32
#include <windows.h>
#include <io.h>
#endif

#include <drawgui/js/drawgui_js.h>

#include "modules.h"

extern "C" {
extern const unsigned char mmplayer_pack_data[];
extern const unsigned long mmplayer_pack_size;
}

#ifdef _WIN32
#include <stdlib.h>
#endif

namespace mm {
namespace {
dgjs_t* g_js = nullptr;
std::atomic<int> g_sig{0};
std::atomic<int> g_sig_handled{0};

void on_signal(int) {
  const int n = g_sig.fetch_add(1) + 1;
  if (n >= 3) std::_Exit(130);  // third signal: the loop is stuck, die
  if (g_js) dg_wake(dgjs_app(g_js));
}
// SIGTERM/SIGINT: let JS save state and quit (globalThis.__mmOnSignal); no handler -> quit right away
void run_signal(JSContext* ctx) {
  if (g_sig.load() == 0 || g_sig_handled.exchange(1)) return;
  JSValue g = JS_GetGlobalObject(ctx);
  JSValue f = JS_GetPropertyStr(ctx, g, "__mmOnSignal");
  if (JS_IsFunction(ctx, f)) {
    JSValue r = JS_Call(ctx, f, JS_UNDEFINED, 0, nullptr);
    JS_FreeValue(ctx, r);
  } else if (g_js) {
    dgjs_quit(g_js, 0);
  }
  JS_FreeValue(ctx, f);
  JS_FreeValue(ctx, g);
}

int register_all(JSContext* ctx, void*) {
  return mm::register_mpv(ctx) && mm::register_http(ctx) && mm::register_sys(ctx) && mm::register_tags(ctx) && mm::register_media(ctx) && mm::register_plugin(ctx) ? 0 : -1;
}
double hook_deadline(void*) { return mm::mpv_next_deadline(); }
int hook_pump(JSContext* ctx, void*) { run_signal(ctx); return mm::pump_http(ctx) && mm::pump_mpv(ctx) && mm::pump_media(ctx) && mm::pump_plugin(ctx) ? 1 : 0; }
void hook_shutdown(JSContext* ctx, void*) {
  mm::shutdown_plugin(ctx);
  mm::shutdown_media(ctx);
  mm::shutdown_http(ctx);
  mm::shutdown_mpv(ctx);
}
}  // namespace

dg_app_t* host_app() { return g_js ? dgjs_app(g_js) : nullptr; }
double now_ms() { return dgjs_now_ms(); }
}  // namespace mm

#ifdef _WIN32
// GUI-subsystem exe: no console of its own. When started from a terminal, borrow the parent's console for
// stdout/stderr (only for streams that are not already redirected/piped); never create a new console.
static void attach_parent_console() {
  auto usable = [](DWORD id) {
    HANDLE h = GetStdHandle(id);
    return h != nullptr && h != INVALID_HANDLE_VALUE && GetFileType(h) != FILE_TYPE_UNKNOWN;
  };
  const bool need_out = !usable(STD_OUTPUT_HANDLE), need_err = !usable(STD_ERROR_HANDLE);
  if (!need_out && !need_err) return;
  if (!AttachConsole(ATTACH_PARENT_PROCESS)) return;
  if (need_out) { FILE* f = nullptr; freopen_s(&f, "CONOUT$", "w", stdout); }
  if (need_err) { FILE* f = nullptr; freopen_s(&f, "CONOUT$", "w", stderr); }
  if (!usable(STD_INPUT_HANDLE)) { FILE* f = nullptr; freopen_s(&f, "CONIN$", "r", stdin); }
}
#endif

int main(int argc, char** argv) {
#ifdef _WIN32
  attach_parent_console();
#endif
  std::vector<std::string> rest;
  for (int i = 1; i < argc; ++i) {
    rest.emplace_back(argv[i]);
  }
  // dev mode: --app <dir> / MMPLAYER_APP_DIR mounts a directory (with manifest.json) instead of the embedded pack
  std::string app_dir;
  if (const char* e = std::getenv("MMPLAYER_APP_DIR")) app_dir = e;
  if (rest.size() >= 2 && rest[0] == "--app") {
    app_dir = rest[1];
    rest.erase(rest.begin(), rest.begin() + 2);
  }
  const bool script_mode = !rest.empty() && rest[0].size() >= 3 && rest[0].compare(rest[0].size() - 3, 3, ".js") == 0;
  if (!script_mode) rest.insert(rest.begin(), "mmplayer");
  std::vector<const char*> av;
  for (const std::string& s : rest) av.push_back(s.c_str());

  dgjs_t* js = dgjs_new(static_cast<int>(av.size()), av.data());
  if (!js) {
    std::fprintf(stderr, "mmplayer: cannot create the JS runtime\n");
    return 2;
  }
  mm::g_js = js;
  std::signal(SIGTERM, mm::on_signal);
  std::signal(SIGINT, mm::on_signal);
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
  if (script_mode) {
    if (dgjs_run_file(js, av[0]) != 0) {
      std::fprintf(stderr, "mmplayer: cannot read %s\n", av[0]);
      dgjs_free(js);
      return 2;
    }
  } else {
    const int mid = app_dir.empty() ? dg_res_mount_memory(mmplayer_pack_data, static_cast<uint32_t>(mmplayer_pack_size), 0)
                                    : dg_res_mount_dir(app_dir.c_str(), 100);
    if (mid <= 0 || dgjs_run_pack_main(js) != 0) {
      std::fprintf(stderr, "mmplayer: cannot start the app pack (%s)\n", dg_last_error());
      dgjs_free(js);
      return 2;
    }
  }
  const int code = dgjs_run(js);
  dgjs_free(js);
  mm::g_js = nullptr;
  return code;
}
