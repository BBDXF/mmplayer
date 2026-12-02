// Native module "http": libcurl on a small worker-thread pool.
//
//   http.request({method, url, headers:{}, body, timeout (ms), as: "text"|"arraybuffer",
//                 followRedirects: true})
//     -> Promise<{status, headers (lower-case names), body}>   with .cancel() on the promise
// Workers never touch JS: they push a finished result into a mutex-protected
// queue and call dg_post_user_event(); the host loop then runs pump_http() on the
// main thread, which settles the promises. Rejections are Error objects
// (name "AbortError" for cancel, "TimeoutError" for timeouts, "NetworkError" otherwise).
#include <curl/curl.h>

#include <atomic>
#include <condition_variable>
#include <cstring>
#include <deque>
#include <map>
#include <memory>
#include <mutex>
#include <thread>
#include <vector>

#include "modules.h"

namespace mm {
namespace {

constexpr uint64_t kUserPayload = 0x4D4D4854;  // "MMHT"
constexpr int kWorkers = 4;

struct Req {
  int id = 0;
  std::string method = "GET", url, body;
  bool has_body = false;
  std::vector<std::string> headers;
  long timeout_ms = 0;
  bool follow = true;
  bool as_text = true;
  std::atomic<bool> cancel{false};
  // result (written by the worker before it is queued as done)
  long status = 0;
  std::vector<std::pair<std::string, std::string>> rheaders;
  std::string rbody;
  CURLcode code = CURLE_OK;
  std::string err;
  // main thread only
  JSValue resolve = JS_UNDEFINED, reject = JS_UNDEFINED;
};

struct Pool {
  std::mutex mu;
  std::condition_variable cv;
  std::deque<std::shared_ptr<Req>> queue;
  std::deque<std::shared_ptr<Req>> done;
  std::map<int, std::shared_ptr<Req>> live;  // main thread: id -> request
  std::vector<std::thread> threads;
  bool stop = false;
  bool curl_ready = false;
  int next_id = 1;
  std::atomic<dg_app_t*> app{nullptr};
};
Pool P;

size_t write_cb(char* p, size_t sz, size_t n, void* ud) {
  static_cast<std::string*>(ud)->append(p, sz * n);
  return sz * n;
}

size_t header_cb(char* p, size_t sz, size_t n, void* ud) {
  auto* r = static_cast<Req*>(ud);
  const size_t len = sz * n;
  std::string line(p, len);
  while (!line.empty() && (line.back() == '\r' || line.back() == '\n')) line.pop_back();
  if (line.rfind("HTTP/", 0) == 0) {
    r->rheaders.clear();  // new response block (redirect / 100-continue)
  } else if (size_t c = line.find(':'); c != std::string::npos) {
    std::string k = line.substr(0, c), v = line.substr(c + 1);
    for (char& ch : k) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    size_t b = v.find_first_not_of(" \t");
    r->rheaders.emplace_back(k, b == std::string::npos ? "" : v.substr(b));
  }
  return len;
}

int xfer_cb(void* ud, curl_off_t, curl_off_t, curl_off_t, curl_off_t) {
  return static_cast<Req*>(ud)->cancel.load() ? 1 : 0;
}

void perform(Req& r) {
  if (r.cancel) {
    r.code = CURLE_ABORTED_BY_CALLBACK;
    return;
  }
  CURL* c = curl_easy_init();
  if (!c) {
    r.code = CURLE_FAILED_INIT;
    r.err = "curl_easy_init failed";
    return;
  }
  char errbuf[CURL_ERROR_SIZE] = {0};
  curl_slist* hl = nullptr;
  for (const auto& h : r.headers) hl = curl_slist_append(hl, h.c_str());
  curl_easy_setopt(c, CURLOPT_URL, r.url.c_str());
  curl_easy_setopt(c, CURLOPT_CUSTOMREQUEST, r.method.c_str());
  if (r.method == "HEAD") curl_easy_setopt(c, CURLOPT_NOBODY, 1L);
  if (r.has_body) {
    curl_easy_setopt(c, CURLOPT_POSTFIELDS, r.body.data());
    curl_easy_setopt(c, CURLOPT_POSTFIELDSIZE_LARGE, static_cast<curl_off_t>(r.body.size()));
  }
  if (hl) curl_easy_setopt(c, CURLOPT_HTTPHEADER, hl);
  curl_easy_setopt(c, CURLOPT_FOLLOWLOCATION, r.follow ? 1L : 0L);
  curl_easy_setopt(c, CURLOPT_MAXREDIRS, 10L);
  curl_easy_setopt(c, CURLOPT_NOSIGNAL, 1L);
  curl_easy_setopt(c, CURLOPT_USERAGENT, "mmplayer/0.1");
  curl_easy_setopt(c, CURLOPT_ACCEPT_ENCODING, "");
  curl_easy_setopt(c, CURLOPT_CONNECTTIMEOUT_MS, r.timeout_ms > 0 ? r.timeout_ms : 30000L);
  if (r.timeout_ms > 0) curl_easy_setopt(c, CURLOPT_TIMEOUT_MS, r.timeout_ms);
  curl_easy_setopt(c, CURLOPT_WRITEFUNCTION, write_cb);
  curl_easy_setopt(c, CURLOPT_WRITEDATA, &r.rbody);
  curl_easy_setopt(c, CURLOPT_HEADERFUNCTION, header_cb);
  curl_easy_setopt(c, CURLOPT_HEADERDATA, &r);
  curl_easy_setopt(c, CURLOPT_XFERINFOFUNCTION, xfer_cb);
  curl_easy_setopt(c, CURLOPT_XFERINFODATA, &r);
  curl_easy_setopt(c, CURLOPT_NOPROGRESS, 0L);
  curl_easy_setopt(c, CURLOPT_ERRORBUFFER, errbuf);
  r.code = curl_easy_perform(c);
  if (r.code == CURLE_OK) {
    curl_easy_getinfo(c, CURLINFO_RESPONSE_CODE, &r.status);
  } else {
    r.err = errbuf[0] ? errbuf : curl_easy_strerror(r.code);
  }
  curl_slist_free_all(hl);
  curl_easy_cleanup(c);
}

void worker() {
  for (;;) {
    std::shared_ptr<Req> r;
    {
      std::unique_lock<std::mutex> lk(P.mu);
      P.cv.wait(lk, [] { return P.stop || !P.queue.empty(); });
      if (P.stop) return;
      r = P.queue.front();
      P.queue.pop_front();
    }
    perform(*r);
    {
      std::lock_guard<std::mutex> lk(P.mu);
      P.done.push_back(r);
    }
    if (dg_app_t* a = P.app.load()) dg_post_user_event(a, kUserPayload);
  }
}

bool ensure_pool() {
  if (P.curl_ready) return true;
  if (curl_global_init(CURL_GLOBAL_DEFAULT) != CURLE_OK) return false;
  P.curl_ready = true;
  for (int i = 0; i < kWorkers; ++i) P.threads.emplace_back(worker);
  return true;
}

JSValue make_error(JSContext* ctx, const char* name, const std::string& msg) {
  JSValue e = JS_NewError(ctx);
  JS_SetPropertyStr(ctx, e, "name", JS_NewString(ctx, name));
  JS_SetPropertyStr(ctx, e, "message", JS_NewString(ctx, msg.c_str()));
  return e;
}

bool get_bytes(JSContext* ctx, JSValueConst v, std::string* out) {
  if (JS_IsString(v)) {
    size_t n = 0;
    const char* s = JS_ToCStringLen(ctx, &n, v);
    if (!s) return false;
    out->assign(s, n);
    JS_FreeCString(ctx, s);
    return true;
  }
  size_t n = 0;
  if (const uint8_t* p = JS_GetArrayBuffer(ctx, &n, v)) {
    out->assign(reinterpret_cast<const char*>(p), n);
    return true;
  }
  JS_FreeValue(ctx, JS_GetException(ctx));
  size_t off = 0, len = 0, bpe = 0;
  JSValue ab = JS_GetTypedArrayBuffer(ctx, v, &off, &len, &bpe);
  if (JS_IsException(ab)) return false;
  size_t total = 0;
  const uint8_t* base = JS_GetArrayBuffer(ctx, &total, ab);
  JS_FreeValue(ctx, ab);
  if (!base) return false;
  out->assign(reinterpret_cast<const char*>(base) + off, len);
  return true;
}

std::string prop_str(JSContext* ctx, JSValueConst o, const char* k, const char* def) {
  JSValue v = JS_GetPropertyStr(ctx, o, k);
  std::string r = def;
  if (!JS_IsUndefined(v) && !JS_IsNull(v)) {
    if (const char* s = JS_ToCString(ctx, v)) {
      r = s;
      JS_FreeCString(ctx, s);
    }
  }
  JS_FreeValue(ctx, v);
  return r;
}

JSValue js_cancel(JSContext* ctx, JSValueConst, int, JSValueConst*, int, JSValue* data) {
  int32_t id = 0;
  JS_ToInt32(ctx, &id, data[0]);
  auto it = P.live.find(id);
  if (it == P.live.end()) return JS_FALSE;
  it->second->cancel = true;
  return JS_TRUE;
}

JSValue js_request(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1 || !JS_IsObject(argv[0])) return JS_ThrowTypeError(ctx, "http.request({url, ...})");
  dg_app_t* app = host_app();
  if (!app) return JS_ThrowInternalError(ctx, "http.request: call ui.run(app) first (completion needs the app loop)");
  if (!ensure_pool()) return JS_ThrowInternalError(ctx, "curl_global_init failed");
  P.app = app;
  JSValueConst o = argv[0];
  auto r = std::make_shared<Req>();
  r->url = prop_str(ctx, o, "url", "");
  if (r->url.empty()) return JS_ThrowTypeError(ctx, "http.request: url required");
  r->method = prop_str(ctx, o, "method", "GET");
  for (char& c : r->method) c = static_cast<char>(std::toupper(static_cast<unsigned char>(c)));
  r->as_text = prop_str(ctx, o, "as", "text") != "arraybuffer";
  {
    JSValue t = JS_GetPropertyStr(ctx, o, "timeout");
    double ms = 0;
    if (!JS_IsUndefined(t) && JS_ToFloat64(ctx, &ms, t) == 0 && ms > 0) r->timeout_ms = static_cast<long>(ms);
    JS_FreeValue(ctx, t);
    JSValue f = JS_GetPropertyStr(ctx, o, "followRedirects");
    if (JS_IsBool(f)) r->follow = JS_ToBool(ctx, f) != 0;
    JS_FreeValue(ctx, f);
  }
  JSValue b = JS_GetPropertyStr(ctx, o, "body");
  if (!JS_IsUndefined(b) && !JS_IsNull(b)) {
    r->has_body = get_bytes(ctx, b, &r->body);
    if (!r->has_body) {
      JS_FreeValue(ctx, b);
      return JS_ThrowTypeError(ctx, "http.request: body must be string, ArrayBuffer or typed array");
    }
  }
  JS_FreeValue(ctx, b);
  JSValue hs = JS_GetPropertyStr(ctx, o, "headers");
  if (JS_IsObject(hs)) {
    JSPropertyEnum* tab = nullptr;
    uint32_t n = 0;
    if (JS_GetOwnPropertyNames(ctx, &tab, &n, hs, JS_GPN_STRING_MASK | JS_GPN_ENUM_ONLY) == 0) {
      for (uint32_t i = 0; i < n; ++i) {
        const char* k = JS_AtomToCString(ctx, tab[i].atom);
        JSValue v = JS_GetProperty(ctx, hs, tab[i].atom);
        const char* vs = JS_ToCString(ctx, v);
        if (k && vs) r->headers.push_back(std::string(k) + ": " + vs);
        if (vs) JS_FreeCString(ctx, vs);
        if (k) JS_FreeCString(ctx, k);
        JS_FreeValue(ctx, v);
        JS_FreeAtom(ctx, tab[i].atom);
      }
      js_free(ctx, tab);
    }
  }
  JS_FreeValue(ctx, hs);

  JSValue fns[2];
  JSValue promise = JS_NewPromiseCapability(ctx, fns);
  if (JS_IsException(promise)) return promise;
  r->id = P.next_id++;
  r->resolve = fns[0];
  r->reject = fns[1];
  P.live[r->id] = r;
  JSValue idv = JS_NewInt32(ctx, r->id);
  JSValue cancel = JS_NewCFunctionData(ctx, js_cancel, 0, 0, 1, &idv);
  JS_FreeValue(ctx, idv);
  JS_SetPropertyStr(ctx, promise, "cancel", cancel);
  {
    std::lock_guard<std::mutex> lk(P.mu);
    P.queue.push_back(r);
  }
  P.cv.notify_one();
  return promise;
}

void settle(JSContext* ctx, Req& r) {
  JSValue fn, val;
  if (r.code == CURLE_OK) {
    val = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, val, "status", JS_NewInt32(ctx, static_cast<int32_t>(r.status)));
    JSValue h = JS_NewObject(ctx);
    for (auto& [k, v] : r.rheaders) {
      JSValue prev = JS_GetPropertyStr(ctx, h, k.c_str());
      if (JS_IsString(prev)) {  // repeated header: join like fetch()
        const char* ps = JS_ToCString(ctx, prev);
        std::string j = std::string(ps ? ps : "") + ", " + v;
        if (ps) JS_FreeCString(ctx, ps);
        JS_SetPropertyStr(ctx, h, k.c_str(), JS_NewString(ctx, j.c_str()));
      } else {
        JS_SetPropertyStr(ctx, h, k.c_str(), JS_NewString(ctx, v.c_str()));
      }
      JS_FreeValue(ctx, prev);
    }
    JS_SetPropertyStr(ctx, val, "headers", h);
    JS_SetPropertyStr(ctx, val, "body",
                      r.as_text ? JS_NewStringLen(ctx, r.rbody.data(), r.rbody.size())
                                : JS_NewArrayBufferCopy(ctx, reinterpret_cast<const uint8_t*>(r.rbody.data()), r.rbody.size()));
    fn = r.resolve;
  } else {
    const char* name = "NetworkError";
    if (r.cancel) name = "AbortError";
    else if (r.code == CURLE_OPERATION_TIMEDOUT) name = "TimeoutError";
    val = make_error(ctx, name, r.cancel ? "request cancelled" : r.err);
    fn = r.reject;
  }
  JSValue ret = JS_Call(ctx, fn, JS_UNDEFINED, 1, &val);
  JS_FreeValue(ctx, ret);
  JS_FreeValue(ctx, val);
  JS_FreeValue(ctx, r.resolve);
  JS_FreeValue(ctx, r.reject);
  r.resolve = r.reject = JS_UNDEFINED;
}

int http_init(JSContext* ctx, JSModuleDef* m) {
  return JS_SetModuleExport(ctx, m, "request", JS_NewCFunction(ctx, js_request, "request", 1));
}

}  // namespace

bool register_http(JSContext* ctx) {
  JSModuleDef* m = JS_NewCModule(ctx, "http", http_init);
  if (!m) return false;
  return JS_AddModuleExport(ctx, m, "request") == 0;
}

bool pump_http(JSContext* ctx) {
  std::deque<std::shared_ptr<Req>> done;
  {
    std::lock_guard<std::mutex> lk(P.mu);
    done.swap(P.done);
  }
  for (auto& r : done) {
    P.live.erase(r->id);
    settle(ctx, *r);
  }
  return true;
}

void shutdown_http(JSContext* ctx) {
  if (P.curl_ready) {
    {
      std::lock_guard<std::mutex> lk(P.mu);
      P.stop = true;
      for (auto& [id, r] : P.live) r->cancel = true;
    }
    P.cv.notify_all();
    for (auto& t : P.threads) t.join();
    P.threads.clear();
    curl_global_cleanup();
    P.curl_ready = false;
  }
  P.app = nullptr;
  for (auto& [id, r] : P.live) {
    JS_FreeValue(ctx, r->resolve);
    JS_FreeValue(ctx, r->reject);
    r->resolve = r->reject = JS_UNDEFINED;
  }
  P.live.clear();
  P.queue.clear();
  P.done.clear();
}

}  // namespace mm
