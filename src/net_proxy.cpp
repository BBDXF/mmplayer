#include "net_proxy.h"

#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <map>
#include <mutex>
#include <vector>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <winhttp.h>
#endif

namespace netproxy {
namespace {

std::string lower(std::string s) {
  for (char& c : s) c = char(std::tolower(static_cast<unsigned char>(c)));
  return s;
}
std::vector<std::string> split_any(const std::string& s, const char* seps) {
  std::vector<std::string> out;
  std::string cur;
  for (char c : s) {
    if (std::strchr(seps, c)) { if (!cur.empty()) out.push_back(cur); cur.clear(); }
    else cur += c;
  }
  if (!cur.empty()) out.push_back(cur);
  return out;
}
bool wild(const char* p, const char* s) {  // '*' wildcard, case already folded
  while (*p) {
    if (*p == '*') {
      while (*p == '*') ++p;
      if (!*p) return true;
      for (; *s; ++s) if (wild(p, s)) return true;
      return false;
    }
    if (*p != *s) return false;
    ++p; ++s;
  }
  return !*s;
}

std::mutex g_mu;
std::string g_cfg;
struct Entry { Result r; std::chrono::steady_clock::time_point t; };
std::map<std::string, Entry> g_cache;

bool env_set(const char* n) { const char* v = std::getenv(n); return v && *v; }

#ifdef _WIN32
std::wstring widen(const std::string& s) {
  if (s.empty()) return std::wstring();
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0);
  std::wstring w(size_t(n > 0 ? n : 0), L'\0');
  if (n > 0) MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), &w[0], n);
  return w;
}
std::string narrow(const wchar_t* w) {
  if (!w) return std::string();
  int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
  if (n <= 1) return std::string();
  std::string s(size_t(n - 1), '\0');
  WideCharToMultiByte(CP_UTF8, 0, w, -1, &s[0], n, nullptr, nullptr);
  return s;
}
void gfree(LPWSTR p) { if (p) GlobalFree(p); }

Result system_proxy(const std::string& url, const std::string& host, bool https) {
  Result r;
  WINHTTP_CURRENT_USER_IE_PROXY_CONFIG ie;
  std::memset(&ie, 0, sizeof ie);
  if (!WinHttpGetIEProxyConfigForCurrentUser(&ie)) return r;
  const std::string manual = narrow(ie.lpszProxy), bypass = narrow(ie.lpszProxyBypass);
  const std::string pacurl = narrow(ie.lpszAutoConfigUrl);
  const bool autodetect = ie.fAutoDetect != FALSE;
  gfree(ie.lpszProxy); gfree(ie.lpszProxyBypass); gfree(ie.lpszAutoConfigUrl);
  r.source = "system";
  if (autodetect || !pacurl.empty()) {
    HINTERNET s = WinHttpOpen(L"mmplayer", WINHTTP_ACCESS_TYPE_NO_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (s) {
      WinHttpSetTimeouts(s, 3000, 3000, 3000, 3000);
      WINHTTP_AUTOPROXY_OPTIONS ao;
      std::memset(&ao, 0, sizeof ao);
      std::wstring wpac = widen(pacurl);
      if (autodetect) {
        ao.dwFlags |= WINHTTP_AUTOPROXY_AUTO_DETECT;
        ao.dwAutoDetectFlags = WINHTTP_AUTO_DETECT_TYPE_DHCP | WINHTTP_AUTO_DETECT_TYPE_DNS_A;
      }
      if (!pacurl.empty()) {
        ao.dwFlags |= WINHTTP_AUTOPROXY_CONFIG_URL;
        ao.lpszAutoConfigUrl = wpac.c_str();
      }
      ao.fAutoLogonIfChallenged = TRUE;
      WINHTTP_PROXY_INFO pi;
      std::memset(&pi, 0, sizeof pi);
      const std::wstring wurl = widen(url);
      const BOOL ok = WinHttpGetProxyForUrl(s, wurl.c_str(), &ao, &pi);
      WinHttpCloseHandle(s);
      if (ok) {
        std::string list = pi.dwAccessType == WINHTTP_ACCESS_TYPE_NAMED_PROXY ? narrow(pi.lpszProxy) : std::string();
        gfree(pi.lpszProxy); gfree(pi.lpszProxyBypass);
        r.pac = true;
        r.set = true;  // PAC answered: either a proxy or an explicit DIRECT
        r.proxy = parse_proxy_list(list, https);
        return r;
      }
      // PAC lookup failed: fall through to the manual setting (if any)
    }
  }
  if (!manual.empty()) {
    if (!bypass.empty() && bypass_match(host, bypass)) { r.set = true; return r; }
    r.proxy = parse_proxy_list(manual, https);
    r.set = !r.proxy.empty();
  }
  return r;
}
#endif

}  // namespace

std::string host_of(const std::string& url) {
  size_t i = url.find("://");
  i = i == std::string::npos ? 0 : i + 3;
  size_t e = url.find_first_of("/?#", i);
  std::string a = url.substr(i, e == std::string::npos ? std::string::npos : e - i);
  size_t at = a.rfind('@');
  if (at != std::string::npos) a = a.substr(at + 1);
  if (!a.empty() && a[0] == '[') { size_t b = a.find(']'); return lower(a.substr(1, b == std::string::npos ? std::string::npos : b - 1)); }
  size_t c = a.find(':');
  if (c != std::string::npos) a = a.substr(0, c);
  return lower(a);
}

std::string safe_proxy(const std::string& p) {
  std::string s = p;
  size_t i = s.find("://");
  if (i != std::string::npos) s = s.substr(i + 3);
  size_t at = s.rfind('@');
  if (at != std::string::npos) s = s.substr(at + 1);
  size_t e = s.find('/');
  if (e != std::string::npos) s = s.substr(0, e);
  return s;
}

bool debug_on() {
  const char* d = std::getenv("MMPLAYER_DEBUG");
  return d && *d && std::strcmp(d, "0") != 0;
}

std::string parse_proxy_list(const std::string& s, bool https) {
  std::string plain;
  for (const std::string& e : split_any(s, "; \t")) {
    size_t eq = e.find('=');
    if (eq != std::string::npos && e.find("://") > eq) {  // "scheme=host:port" (not "http://h=..")
      const std::string k = lower(e.substr(0, eq)), v = e.substr(eq + 1);
      if (k == (https ? "https" : "http") && !v.empty()) return v;
    } else if (plain.empty()) {
      plain = e;
    }
  }
  return plain;
}

bool bypass_match(const std::string& host, const std::string& list) {
  const std::string h = lower(host);
  if (h.empty()) return false;
  for (std::string t : split_any(list, ";, \t")) {
    t = lower(t);
    if (t == "<local>") { if (h.find('.') == std::string::npos) return true; continue; }
    size_t i = t.find("://");
    if (i != std::string::npos) t = t.substr(i + 3);
    size_t c = t.rfind(':');
    if (c != std::string::npos && t.find(']') == std::string::npos && t.find_first_not_of("0123456789*", c + 1) == std::string::npos) t = t.substr(0, c);
    if (!t.empty() && wild(t.c_str(), h.c_str())) return true;
  }
  return false;
}

void set_config(const std::string& v) {
  std::lock_guard<std::mutex> lk(g_mu);
  g_cfg = v;
  g_cache.clear();
}

Result resolve(const std::string& url) {
  const bool https = url.rfind("https://", 0) == 0;
  const std::string host = host_of(url);
  std::string cfgv;
  {
    std::lock_guard<std::mutex> lk(g_mu);
    cfgv = g_cfg;
  }
  Result r;
  const char* ev = std::getenv("MMPLAYER_PROXY");
  const bool from_env = ev && *ev;
  const std::string v = from_env ? std::string(ev) : cfgv;
  if (!v.empty()) {  // explicit: used as is, "none"/"direct" forces a direct connection
    r.set = true;
    r.source = from_env ? "env" : "config";
    const std::string lv = lower(v);
    if (lv != "none" && lv != "direct") r.proxy = v;
    return r;
  }
  if (env_set("HTTPS_PROXY") || env_set("https_proxy") || env_set("ALL_PROXY") || env_set("all_proxy") ||
      env_set("HTTP_PROXY") || env_set("http_proxy")) {
    r.source = "env";  // curl handles these itself
    return r;
  }
#ifdef _WIN32
  const std::string key = (https ? "s|" : "p|") + host;
  const auto now = std::chrono::steady_clock::now();
  {
    std::lock_guard<std::mutex> lk(g_mu);
    auto it = g_cache.find(key);
    if (it != g_cache.end() && now - it->second.t < std::chrono::seconds(60)) return it->second.r;
  }
  r = system_proxy(url, host, https);
  {
    std::lock_guard<std::mutex> lk(g_mu);
    g_cache[key] = Entry{r, now};
  }
#else
  (void)https; (void)host;
#endif
  return r;
}

}  // namespace netproxy
