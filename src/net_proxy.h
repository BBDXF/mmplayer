// Proxy resolution for host-side HTTP (plugin fetches via libcurl) and the stream proxy handed to mpv.
// Priority: config.json "proxy" / MMPLAYER_PROXY ("none" = force direct) -> standard env (left to curl)
// -> Windows system proxy (WinHTTP: PAC / auto-detect / manual + bypass list). Other platforms: nothing new.
#pragma once
#include <string>

namespace netproxy {

struct Result {
  bool set = false;       // true: apply `proxy` via CURLOPT_PROXY (an empty `proxy` then means "force direct")
  std::string proxy;      // "http://h:p" style (or h:p), empty = direct
  bool pac = false;       // resolved through PAC / auto-detect
  std::string source;     // "config" | "env" | "system" | "" (for logs)
};

/// proxy option from config.json (called by the app at startup); empty = unset.
void set_config(const std::string& v);
/// resolve for a URL (cached per scheme+host for ~60 s). Thread-safe.
Result resolve(const std::string& url);
/// host part of a URL, lowercase, no credentials/port/path ("" if none)
std::string host_of(const std::string& url);
/// "host:port" of a proxy string for logs (credentials and scheme stripped)
std::string safe_proxy(const std::string& p);
bool debug_on();

// pure helpers (no OS APIs; also used by the standalone parser check)
/// pick the entry for http/https from `http=h:p;https=h:p` / `h:p` / `h1:p1;h2:p2` forms; "" if none applies
std::string parse_proxy_list(const std::string& s, bool https);
/// WinINET-style bypass list (`;`/`,`/space separated, `*` wildcard, `<local>`) matches host?
bool bypass_match(const std::string& host, const std::string& list);

}  // namespace netproxy
