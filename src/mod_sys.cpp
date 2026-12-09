// Native module "sys": tiny filesystem/process helpers the JS app and tests need.
//   sys.readdir(path) -> [{name, dir}] (sorted by name) | null
//   sys.writeFile(path, ArrayBuffer|TypedArray|string) -> bool
//   sys.mkdir(path) -> bool (creates parents)   sys.exists(path) -> bool
//   sys.cpuMs() -> process CPU time (user+system) in ms
//   sys.getenv(name) -> string|null   sys.readFile(path) -> string|null (<=4 MiB)   sys.isDir(path)
//   sys.rename(a,b) / sys.remove(p) -> bool; readdir entries also carry size and mtime (ms) for files
//   sys.setProxy(str) (config.json "proxy")   sys.proxyFor(url) -> non-PAC proxy string for mpv or ""
//   sys.tmpdir() -> string   sys.exeDir() -> string
#include "net_proxy.h"
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <iterator>
#include <string>
#include <filesystem>
#include <fstream>
#include <vector>

#include "modules.h"

#ifdef _WIN32
#include <windows.h>
#include <shellapi.h>
#else
#include <sys/resource.h>
#include <sys/wait.h>
#include <fcntl.h>
#include <unistd.h>
#endif

namespace fs = std::filesystem;

namespace mm {

std::string exe_dir() {
#ifdef _WIN32
  char buf[MAX_PATH * 4];
  const DWORD n = GetModuleFileNameA(nullptr, buf, sizeof buf);
  std::string p(buf, n);
  for (char& c : p) {
    if (c == '\\') c = '/';
  }
#else
  char buf[4096];
  const ssize_t n = readlink("/proc/self/exe", buf, sizeof buf - 1);
  std::string p(buf, n > 0 ? static_cast<size_t>(n) : 0);
#endif
  const size_t s = p.find_last_of('/');
  return s == std::string::npos ? "." : p.substr(0, s);
}

namespace {

struct Str {
  JSContext* c;
  const char* s;
  Str(JSContext* ctx, JSValueConst v) : c(ctx), s(JS_ToCString(ctx, v)) {}
  ~Str() {
    if (s) JS_FreeCString(c, s);
  }
};

fs::path to_path(const char* s) {
  std::string t(s);
  return fs::path(std::u8string(t.begin(), t.end()));
}
std::string u8(const fs::path& p) {
  auto u = p.u8string();
  return std::string(u.begin(), u.end());
}

JSValue sys_readdir(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "readdir(path)");
  Str p(ctx, argv[0]);
  if (!p.s) return JS_EXCEPTION;
  std::error_code ec;
  struct Item {
    std::string name;
    bool dir;
    double size, mtime;
    bool operator<(const Item& o) const { return name < o.name; }
  };
  std::vector<Item> items;
  for (fs::directory_iterator it(to_path(p.s), ec), end; !ec && it != end; it.increment(ec)) {
    std::error_code e2;
    const bool isd = it->is_directory(e2);
    double sz = 0, mt = 0;
    if (!isd) {
      sz = static_cast<double>(it->file_size(e2));
      auto t = it->last_write_time(e2);
      if (!e2) mt = static_cast<double>(std::chrono::duration_cast<std::chrono::milliseconds>(t.time_since_epoch()).count());
    }
    items.push_back({u8(it->path().filename()), isd, sz, mt});
  }
  if (ec && items.empty()) return JS_NULL;
  std::sort(items.begin(), items.end());
  JSValue arr = JS_NewArray(ctx);
  uint32_t i = 0;
  for (auto& e : items) {
    JSValue o = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, o, "name", JS_NewString(ctx, e.name.c_str()));
    JS_SetPropertyStr(ctx, o, "dir", JS_NewBool(ctx, e.dir));
    JS_SetPropertyStr(ctx, o, "size", JS_NewFloat64(ctx, e.size));
    JS_SetPropertyStr(ctx, o, "mtime", JS_NewFloat64(ctx, e.mtime));
    JS_SetPropertyUint32(ctx, arr, i++, o);
  }
  return arr;
}

JSValue sys_write_file(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 2) return JS_ThrowTypeError(ctx, "writeFile(path, data)");
  Str p(ctx, argv[0]);
  if (!p.s) return JS_EXCEPTION;
  const uint8_t* data = nullptr;
  size_t len = 0;
  const char* text = nullptr;
  if (JS_IsString(argv[1])) {
    text = JS_ToCStringLen(ctx, &len, argv[1]);
    if (!text) return JS_EXCEPTION;
    data = reinterpret_cast<const uint8_t*>(text);
  } else {
    data = JS_GetArrayBuffer(ctx, &len, argv[1]);
    if (!data) {
      JS_FreeValue(ctx, JS_GetException(ctx));
      size_t off = 0, blen = 0, bpe = 0;
      JSValue ab = JS_GetTypedArrayBuffer(ctx, argv[1], &off, &blen, &bpe);
      if (JS_IsException(ab)) return JS_EXCEPTION;
      size_t total = 0;
      const uint8_t* base = JS_GetArrayBuffer(ctx, &total, ab);
      JS_FreeValue(ctx, ab);
      if (!base) return JS_EXCEPTION;
      data = base + off;
      len = blen;
    }
  }
  std::ofstream out(to_path(p.s), std::ios::binary | std::ios::trunc);
  if (out) out.write(reinterpret_cast<const char*>(data), static_cast<std::streamsize>(len));
  if (text) JS_FreeCString(ctx, text);
  return JS_NewBool(ctx, static_cast<bool>(out));
}

JSValue sys_mkdir(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "mkdir(path)");
  Str p(ctx, argv[0]);
  if (!p.s) return JS_EXCEPTION;
  std::error_code ec;
  fs::create_directories(to_path(p.s), ec);
  return JS_NewBool(ctx, !ec);
}

JSValue sys_rename(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 2) return JS_ThrowTypeError(ctx, "rename(from, to)");
  Str a(ctx, argv[0]), b(ctx, argv[1]);
  if (!a.s || !b.s) return JS_EXCEPTION;
  std::error_code ec;
  fs::rename(to_path(a.s), to_path(b.s), ec);
  return JS_NewBool(ctx, !ec);
}

JSValue sys_remove(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "remove(path)");
  Str a(ctx, argv[0]);
  if (!a.s) return JS_EXCEPTION;
  std::error_code ec;
  return JS_NewBool(ctx, fs::remove(to_path(a.s), ec));
}

JSValue sys_exists(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "exists(path)");
  Str p(ctx, argv[0]);
  if (!p.s) return JS_EXCEPTION;
  std::error_code ec;
  return JS_NewBool(ctx, fs::exists(to_path(p.s), ec));
}

JSValue sys_getenv(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "getenv(name)");
  Str p(ctx, argv[0]);
  if (!p.s) return JS_EXCEPTION;
  const char* v = std::getenv(p.s);
  return v ? JS_NewString(ctx, v) : JS_NULL;
}

JSValue sys_read_file(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "readFile(path)");
  Str p(ctx, argv[0]);
  if (!p.s) return JS_EXCEPTION;
  std::ifstream in(to_path(p.s), std::ios::binary);
  if (!in) return JS_NULL;
  std::string data((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
  if (data.size() > (32u << 20)) return JS_NULL;  // config/library-sized files only
  return JS_NewStringLen(ctx, data.data(), data.size());
}

JSValue sys_read_bytes(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "readBytes(path)");
  Str p(ctx, argv[0]);
  if (!p.s) return JS_EXCEPTION;
  std::ifstream in(to_path(p.s), std::ios::binary);
  if (!in) return JS_NULL;
  std::string data((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
  if (data.size() > (32u << 20)) return JS_NULL;
  return JS_NewArrayBufferCopy(ctx, reinterpret_cast<const uint8_t*>(data.data()), data.size());
}

JSValue sys_is_dir(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "isDir(path)");
  Str p(ctx, argv[0]);
  if (!p.s) return JS_EXCEPTION;
  std::error_code ec;
  return JS_NewBool(ctx, fs::is_directory(to_path(p.s), ec));
}

// sys.openPath(path): open a file/folder in the OS file manager (fire and forget) -> bool
JSValue sys_open_path(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "openPath(path)");
  Str p(ctx, argv[0]);
  if (!p.s) return JS_EXCEPTION;
#ifdef _WIN32
  const auto w = to_path(p.s).wstring();
  return JS_NewBool(ctx, reinterpret_cast<INT_PTR>(ShellExecuteW(nullptr, L"open", w.c_str(), nullptr, nullptr, SW_SHOWNORMAL)) > 32);
#else
#ifdef __APPLE__
  const char* opener = "open";
#else
  const char* opener = "xdg-open";
#endif
  const std::string path = p.s;
  const pid_t pid = fork();
  if (pid < 0) return JS_FALSE;
  if (pid == 0) {  // double fork: the grandchild is reparented, so no zombie is left behind
    if (fork() == 0) {
      setsid();
      const int nul = open("/dev/null", O_RDWR);
      if (nul >= 0) { dup2(nul, 0); dup2(nul, 1); dup2(nul, 2); }
      execlp(opener, opener, path.c_str(), static_cast<char*>(nullptr));
    }
    _exit(0);
  }
  int st = 0;
  waitpid(pid, &st, 0);
  return JS_TRUE;
#endif
}

JSValue sys_cpu_ms(JSContext* ctx, JSValueConst, int, JSValueConst*) {
#ifdef _WIN32
  FILETIME c, e, k, u;
  GetProcessTimes(GetCurrentProcess(), &c, &e, &k, &u);
  auto ms = [](FILETIME f) {
    return static_cast<double>((static_cast<unsigned long long>(f.dwHighDateTime) << 32) | f.dwLowDateTime) / 10000.0;
  };
  return JS_NewFloat64(ctx, ms(k) + ms(u));
#else
  rusage ru{};
  getrusage(RUSAGE_SELF, &ru);
  return JS_NewFloat64(ctx, ru.ru_utime.tv_sec * 1000.0 + ru.ru_utime.tv_usec / 1000.0 +
                                ru.ru_stime.tv_sec * 1000.0 + ru.ru_stime.tv_usec / 1000.0);
#endif
}

JSValue sys_tmpdir(JSContext* ctx, JSValueConst, int, JSValueConst*) {
  std::error_code ec;
  return JS_NewString(ctx, u8(fs::temp_directory_path(ec)).c_str());
}

JSValue sys_exe_dir(JSContext* ctx, JSValueConst, int, JSValueConst*) {
  return JS_NewString(ctx, exe_dir().c_str());
}

JSValue sys_set_proxy(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  Str p(ctx, argc > 0 ? argv[0] : JS_UNDEFINED);
  netproxy::set_config(p.s ? p.s : "");
  return JS_UNDEFINED;
}
// proxy for streaming a URL via mpv: the proxy chosen for this URL (explicit / system / PAC result), "" = direct
JSValue sys_proxy_for(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  Str p(ctx, argc > 0 ? argv[0] : JS_UNDEFINED);
  if (!p.s) return JS_NewString(ctx, "");
  const netproxy::Result r = netproxy::resolve(p.s);
  return JS_NewString(ctx, r.set ? r.proxy.c_str() : "");
}

const struct {
  const char* name;
  JSCFunction* fn;
  int arity;
} kFns[] = {{"readdir", sys_readdir, 1}, {"writeFile", sys_write_file, 2}, {"mkdir", sys_mkdir, 1},
            {"exists", sys_exists, 1},   {"cpuMs", sys_cpu_ms, 0},         {"tmpdir", sys_tmpdir, 0},
            {"exeDir", sys_exe_dir, 0}, {"rename", sys_rename, 2}, {"readBytes", sys_read_bytes, 1}, {"remove", sys_remove, 1},
            {"getenv", sys_getenv, 1},   {"readFile", sys_read_file, 1},   {"isDir", sys_is_dir, 1}, {"openPath", sys_open_path, 1},
            {"setProxy", sys_set_proxy, 1}, {"proxyFor", sys_proxy_for, 1}};

int sys_init(JSContext* ctx, JSModuleDef* m) {
  for (const auto& f : kFns) {
    if (JS_SetModuleExport(ctx, m, f.name, JS_NewCFunction(ctx, f.fn, f.name, f.arity)) < 0) return -1;
  }
  return 0;
}

}  // namespace

bool register_sys(JSContext* ctx) {
  JSModuleDef* m = JS_NewCModule(ctx, "sys", sys_init);
  if (!m) return false;
  for (const auto& f : kFns) JS_AddModuleExport(ctx, m, f.name);
  return true;
}

}  // namespace mm
