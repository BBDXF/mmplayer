// Native module "tags": small, dependency-free tag/duration/cover reader.
//   tags.read(path, wantCover=false) ->
//     { title, artist, album, albumArtist, track, year, duration (s, 0 = unknown),
//       hasCover, cover?: ArrayBuffer, coverExt?: "jpg"|"png"|... } | null (unreadable / unknown format)
// Formats: MP3 (ID3v2.2/2.3/2.4, Xing/Info/CBR duration), FLAC, Ogg Vorbis/Opus, MP4/M4A, WAV.
// Legacy 8-bit text that is valid GB2312/GBK is converted to UTF-8 (typical Chinese mojibake).
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <string>

#include "modules.h"

#ifdef _WIN32
#include <windows.h>
#else
#include <iconv.h>
#endif

namespace mm {
namespace {

using Bytes = std::string;

struct Meta {
  std::string title, artist, album, albumArtist, track, year;
  double duration = 0;
  bool hasCover = false;
  Bytes cover;
  std::string coverExt;
  int coverRank = -1;
  std::string lyrics, syltLyrics;  // embedded lyrics (only filled when requested)
};
bool g_want_lyrics = false;

// ---- text helpers --------------------------------------------------------------------------
void put_utf8(std::string& o, uint32_t c) {
  if (c < 0x80) {
    o += static_cast<char>(c);
  } else if (c < 0x800) {
    o += static_cast<char>(0xC0 | (c >> 6));
    o += static_cast<char>(0x80 | (c & 63));
  } else if (c < 0x10000) {
    o += static_cast<char>(0xE0 | (c >> 12));
    o += static_cast<char>(0x80 | ((c >> 6) & 63));
    o += static_cast<char>(0x80 | (c & 63));
  } else {
    o += static_cast<char>(0xF0 | (c >> 18));
    o += static_cast<char>(0x80 | ((c >> 12) & 63));
    o += static_cast<char>(0x80 | ((c >> 6) & 63));
    o += static_cast<char>(0x80 | (c & 63));
  }
}

bool valid_utf8(const std::string& s) {
  size_t i = 0;
  while (i < s.size()) {
    unsigned char c = static_cast<unsigned char>(s[i]);
    int n = c < 0x80 ? 0 : (c >> 5) == 6 ? 1 : (c >> 4) == 14 ? 2 : (c >> 3) == 30 ? 3 : -1;
    if (n < 0) return false;
    for (int k = 1; k <= n; ++k) {
      if (i + k >= s.size() || (static_cast<unsigned char>(s[i + k]) & 0xC0) != 0x80) return false;
    }
    i += static_cast<size_t>(n) + 1;
  }
  return true;
}

bool gbk_pairs_only(const std::string& s) {  // every high byte belongs to a GB2312-range pair
  bool any = false;
  for (size_t i = 0; i < s.size(); ++i) {
    unsigned char c = static_cast<unsigned char>(s[i]);
    if (c < 0x80) continue;
    if (c < 0xA1 || c > 0xFE || i + 1 >= s.size()) return false;
    unsigned char d = static_cast<unsigned char>(s[i + 1]);
    if (d < 0xA1 || d > 0xFE) return false;
    ++i;
    any = true;
  }
  return any;
}

std::string gbk_to_utf8(const std::string& s) {
#ifdef _WIN32
  int n = MultiByteToWideChar(936, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
  if (n <= 0) return s;
  std::wstring w(static_cast<size_t>(n), 0);
  MultiByteToWideChar(936, 0, s.data(), static_cast<int>(s.size()), w.data(), n);
  int m = WideCharToMultiByte(CP_UTF8, 0, w.data(), n, nullptr, 0, nullptr, nullptr);
  std::string o(static_cast<size_t>(m), 0);
  WideCharToMultiByte(CP_UTF8, 0, w.data(), n, o.data(), m, nullptr, nullptr);
  return o;
#else
  iconv_t cd = iconv_open("UTF-8", "GB18030");
  if (cd == reinterpret_cast<iconv_t>(-1)) return s;
  std::string out(s.size() * 3 + 4, 0);
  char* in = const_cast<char*>(s.data());
  size_t inl = s.size(), outl = out.size();
  char* op = out.data();
  size_t r = iconv(cd, &in, &inl, &op, &outl);
  iconv_close(cd);
  if (r == static_cast<size_t>(-1)) return s;
  out.resize(out.size() - outl);
  return out;
#endif
}

std::string latin1_to_utf8(const std::string& s) {
  std::string o;
  for (unsigned char c : s) put_utf8(o, c);
  return o;
}

std::string legacy_text(const std::string& s) {  // "ISO-8859-1" frames: prefer UTF-8 / GBK when it fits
  bool high = false;
  for (unsigned char c : s) {
    if (c >= 0x80) { high = true; break; }
  }
  if (!high || valid_utf8(s)) return s;
  if (gbk_pairs_only(s)) return gbk_to_utf8(s);
  return latin1_to_utf8(s);
}

std::string utf16_to_utf8(const std::string& s, bool be) {
  size_t i = 0;
  if (s.size() >= 2) {
    unsigned char a = static_cast<unsigned char>(s[0]), b = static_cast<unsigned char>(s[1]);
    if (a == 0xFF && b == 0xFE) { be = false; i = 2; }
    else if (a == 0xFE && b == 0xFF) { be = true; i = 2; }
  }
  std::string o;
  for (; i + 1 < s.size(); i += 2) {
    unsigned a = static_cast<unsigned char>(s[i]), b = static_cast<unsigned char>(s[i + 1]);
    uint32_t c = be ? (a << 8 | b) : (b << 8 | a);
    if (c >= 0xD800 && c < 0xDC00 && i + 3 < s.size()) {
      unsigned a2 = static_cast<unsigned char>(s[i + 2]), b2 = static_cast<unsigned char>(s[i + 3]);
      uint32_t d = be ? (a2 << 8 | b2) : (b2 << 8 | a2);
      if (d >= 0xDC00 && d < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00); i += 2; }
    }
    if (c == 0) break;
    put_utf8(o, c);
  }
  return o;
}

std::string trim(std::string s) {
  while (!s.empty() && (s.back() == 0 || s.back() == ' ' || s.back() == '\r' || s.back() == '\n')) s.pop_back();
  size_t i = 0;
  while (i < s.size() && (s[i] == ' ' || s[i] == 0)) ++i;
  return s.substr(i);
}

std::string cut_nul(std::string t) {
  auto z = t.find('\0');
  if (z != std::string::npos) t.resize(z);
  return t;
}

std::string decode_id3(unsigned enc, const std::string& s) {
  switch (enc) {
    case 0: return trim(legacy_text(cut_nul(s)));
    case 1: return trim(utf16_to_utf8(s, false));
    case 2: return trim(utf16_to_utf8(s, true));
    default: return trim(cut_nul(s));
  }
}

const char* sniff_ext(const Bytes& d, const std::string& mime) {
  if (d.size() > 3 && static_cast<unsigned char>(d[0]) == 0xFF && static_cast<unsigned char>(d[1]) == 0xD8) return "jpg";
  if (d.size() > 4 && d.compare(1, 3, "PNG") == 0) return "png";
  if (d.size() > 12 && d.compare(8, 4, "WEBP") == 0) return "webp";
  if (mime.find("png") != std::string::npos) return "png";
  return "jpg";
}

void set_cover(Meta& m, Bytes data, const std::string& mime, int rank, bool want) {
  if (data.size() < 16) return;
  m.hasCover = true;
  if (!want || rank <= m.coverRank) return;
  m.coverRank = rank;
  m.coverExt = sniff_ext(data, mime);
  m.cover = std::move(data);
}

std::string base64_decode(const std::string& in) {
  static int8_t T[256];
  static bool init = false;
  if (!init) {
    std::memset(T, -1, sizeof T);
    const char* a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for (int i = 0; i < 64; ++i) T[static_cast<unsigned char>(a[i])] = static_cast<int8_t>(i);
    init = true;
  }
  std::string o;
  uint32_t acc = 0;
  int bits = 0;
  for (unsigned char c : in) {
    if (T[c] < 0) continue;
    acc = (acc << 6) | static_cast<uint32_t>(T[c]);
    bits += 6;
    if (bits >= 8) { bits -= 8; o += static_cast<char>((acc >> bits) & 0xFF); }
  }
  return o;
}

// ---- file access -----------------------------------------------------------------------------
struct File {
  std::ifstream f;
  uint64_t size = 0;
  explicit File(const std::string& path) {
    std::u8string u(path.begin(), path.end());
    f.open(std::filesystem::path(u), std::ios::binary);
    if (f) {
      f.seekg(0, std::ios::end);
      size = static_cast<uint64_t>(f.tellg());
    }
  }
  bool ok() const { return static_cast<bool>(f); }
  Bytes read(uint64_t off, uint64_t len) {
    if (off >= size) return {};
    len = std::min<uint64_t>(len, size - off);
    Bytes b(static_cast<size_t>(len), '\0');
    f.clear();
    f.seekg(static_cast<std::streamoff>(off));
    f.read(b.data(), static_cast<std::streamsize>(len));
    b.resize(static_cast<size_t>(f.gcount()));
    return b;
  }
};

uint32_t be32(const Bytes& b, size_t o) {
  if (o + 4 > b.size()) return 0;
  return (uint32_t(uint8_t(b[o])) << 24) | (uint32_t(uint8_t(b[o + 1])) << 16) | (uint32_t(uint8_t(b[o + 2])) << 8) | uint8_t(b[o + 3]);
}
uint32_t le32(const Bytes& b, size_t o) {
  if (o + 4 > b.size()) return 0;
  return (uint32_t(uint8_t(b[o + 3])) << 24) | (uint32_t(uint8_t(b[o + 2])) << 16) | (uint32_t(uint8_t(b[o + 1])) << 8) | uint8_t(b[o]);
}
uint32_t syncsafe(const Bytes& b, size_t o) {
  if (o + 4 > b.size()) return 0;
  return (uint32_t(uint8_t(b[o]) & 0x7F) << 21) | (uint32_t(uint8_t(b[o + 1]) & 0x7F) << 14) | (uint32_t(uint8_t(b[o + 2]) & 0x7F) << 7) | (uint8_t(b[o + 3]) & 0x7F);
}

// skip a NUL-terminated string in ID3 encoding `enc`; returns the position after the terminator
size_t skip_term(const Bytes& b, size_t q, unsigned enc) {
  if (enc == 1 || enc == 2) {
    while (q + 1 < b.size() && !(b[q] == 0 && b[q + 1] == 0)) q += 2;
    return q + 2;
  }
  size_t z = b.find('\0', q);
  return z == Bytes::npos ? b.size() : z + 1;
}

std::string lrc_stamp(uint32_t ms) {
  char buf[32];
  std::snprintf(buf, sizeof buf, "[%02u:%02u.%02u]", ms / 60000, ms / 1000 % 60, ms % 1000 / 10);
  return buf;
}

void id3_uslt(const Bytes& body, Meta& m) {
  if (body.size() < 5 || !m.lyrics.empty()) return;
  unsigned enc = uint8_t(body[0]);
  size_t q = skip_term(body, 4, enc);
  if (q >= body.size()) return;
  m.lyrics = decode_id3(enc, body.substr(q));
}

void id3_sylt(const Bytes& body, Meta& m) {
  if (body.size() < 7 || !m.syltLyrics.empty()) return;
  unsigned enc = uint8_t(body[0]);
  if (uint8_t(body[5]) != 2) return;  // only millisecond timestamps
  size_t q = skip_term(body, 6, enc);
  std::string out;
  while (q < body.size()) {
    size_t e = skip_term(body, q, enc);
    std::string text = decode_id3(enc, body.substr(q, e - q));
    if (e + 4 > body.size()) break;
    uint32_t ms = be32(body, e);
    q = e + 4;
    while (!text.empty() && (text.front() == '\n' || text.front() == '\r')) text.erase(0, 1);
    out += lrc_stamp(ms) + text + "\n";
  }
  m.syltLyrics = out;
}

std::string upper(std::string s) {
  for (char& c : s) c = static_cast<char>(std::toupper(static_cast<unsigned char>(c)));
  return s;
}

// ---- ID3v2 -----------------------------------------------------------------------------------
uint64_t parse_id3v2(File& f, Meta& m, bool want, double* tlen) {
  Bytes h = f.read(0, 10);
  if (h.size() < 10 || h.compare(0, 3, "ID3") != 0) return 0;
  int ver = uint8_t(h[3]);
  uint8_t flags = uint8_t(h[5]);
  uint32_t size = syncsafe(h, 6);
  uint64_t total = 10 + uint64_t(size) + ((flags & 0x10) && ver == 4 ? 10 : 0);
  if (size > (64u << 20) || ver < 2 || ver > 4) return total;
  Bytes tag = f.read(10, size);
  if ((flags & 0x80) && ver < 4) {  // unsynchronisation: FF 00 -> FF
    Bytes t;
    t.reserve(tag.size());
    for (size_t i = 0; i < tag.size(); ++i) {
      t += tag[i];
      if (uint8_t(tag[i]) == 0xFF && i + 1 < tag.size() && tag[i + 1] == 0) ++i;
    }
    tag.swap(t);
  }
  size_t p = 0;
  if ((flags & 0x40) && tag.size() >= 4) p = ver == 4 ? syncsafe(tag, 0) : 4 + be32(tag, 0);
  const size_t idlen = ver == 2 ? 3 : 4, hlen = ver == 2 ? 6 : 10;
  while (p + hlen <= tag.size()) {
    if (tag[p] == 0) break;
    std::string id = tag.substr(p, idlen);
    uint32_t fs = ver == 2 ? (uint32_t(uint8_t(tag[p + 3])) << 16 | uint32_t(uint8_t(tag[p + 4])) << 8 | uint8_t(tag[p + 5]))
                : ver == 4 ? syncsafe(tag, p + 4) : be32(tag, p + 4);
    uint16_t fl = ver == 2 ? 0 : uint16_t((uint8_t(tag[p + 8]) << 8) | uint8_t(tag[p + 9]));
    size_t start = p + hlen;
    if (start + fs > tag.size()) break;
    Bytes body = tag.substr(start, fs);
    p = start + fs;
    if (ver == 4 && (fl & 0x0002)) {  // frame-level unsync
      Bytes t;
      for (size_t i = 0; i < body.size(); ++i) { t += body[i]; if (uint8_t(body[i]) == 0xFF && i + 1 < body.size() && body[i + 1] == 0) ++i; }
      body.swap(t);
    }
    if (ver == 4 && (fl & 0x0001) && body.size() >= 4) body.erase(0, 4);  // data length indicator
    if (body.empty()) continue;
    auto text = [&]() { return decode_id3(uint8_t(body[0]), body.substr(1)); };
    if (id == "TIT2" || id == "TT2") m.title = text();
    else if (id == "TPE1" || id == "TP1") m.artist = text();
    else if (id == "TALB" || id == "TAL") m.album = text();
    else if (id == "TPE2" || id == "TP2") m.albumArtist = text();
    else if (id == "TRCK" || id == "TRK") m.track = text();
    else if (id == "TDRC" || id == "TYER" || id == "TYE") m.year = text().substr(0, 4);
    else if (id == "TLEN" || id == "TLE") { double v = std::atof(text().c_str()); if (v > 0) *tlen = v / 1000.0; }
    else if ((id == "USLT" || id == "ULT") && g_want_lyrics) id3_uslt(body, m);
    else if (id == "SYLT" && g_want_lyrics) id3_sylt(body, m);
    else if (id == "APIC" || id == "PIC") {
      unsigned enc = uint8_t(body[0]);
      size_t q = 1;
      std::string mime;
      if (ver == 2) { mime = body.substr(q, 3); q += 3; }
      else { size_t z = body.find('\0', q); if (z == Bytes::npos) continue; mime = body.substr(q, z - q); q = z + 1; }
      if (q >= body.size()) continue;
      int type = uint8_t(body[q++]);
      // description: terminated by 1 or 2 NULs depending on encoding
      if (enc == 1 || enc == 2) { while (q + 1 < body.size() && !(body[q] == 0 && body[q + 1] == 0)) q += 2; q += 2; }
      else { size_t z = body.find('\0', q); q = z == Bytes::npos ? body.size() : z + 1; }
      if (q >= body.size()) continue;
      set_cover(m, body.substr(q), mime, type == 3 ? 2 : 1, want);
    }
  }
  return total;
}

// ---- MP3 duration ----------------------------------------------------------------------------
void mp3_duration(File& f, uint64_t audio_start, Meta& m, double tlen) {
  Bytes b = f.read(audio_start, 16384);
  size_t i = 0;
  for (; i + 4 < b.size(); ++i) {
    if (uint8_t(b[i]) == 0xFF && (uint8_t(b[i + 1]) & 0xE0) == 0xE0) {
      int ver = (uint8_t(b[i + 1]) >> 3) & 3, layer = (uint8_t(b[i + 1]) >> 1) & 3;
      int br = uint8_t(b[i + 2]) >> 4, sr = (uint8_t(b[i + 2]) >> 2) & 3;
      if (ver != 1 && layer != 0 && br != 0 && br != 15 && sr != 3) break;
    }
  }
  if (i + 4 >= b.size()) { m.duration = tlen; return; }
  int ver = (uint8_t(b[i + 1]) >> 3) & 3, layer = 4 - ((uint8_t(b[i + 1]) >> 1) & 3);
  int bri = uint8_t(b[i + 2]) >> 4, sri = (uint8_t(b[i + 2]) >> 2) & 3;
  bool mono = (uint8_t(b[i + 3]) >> 6) == 3;
  static const int srt[3] = {44100, 48000, 32000};
  double sr = srt[sri] / (ver == 3 ? 1.0 : ver == 2 ? 2.0 : 4.0);
  static const int b1[3][15] = {{0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448},
                                {0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384},
                                {0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320}};
  static const int b2[2][15] = {{0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256},
                                {0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160}};
  int kbps = ver == 3 ? b1[layer - 1][bri] : b2[layer == 1 ? 0 : 1][bri];
  int spf = layer == 1 ? 384 : (layer == 3 && ver != 3) ? 576 : 1152;
  size_t xo = i + 4 + (ver == 3 ? (mono ? 17 : 32) : (mono ? 9 : 17));
  if (xo + 12 <= b.size() && (b.compare(xo, 4, "Xing") == 0 || b.compare(xo, 4, "Info") == 0)) {
    uint32_t fl = be32(b, xo + 4);
    if (fl & 1) { m.duration = double(be32(b, xo + 8)) * spf / sr; return; }
  }
  if (i + 36 + 18 <= b.size() && b.compare(i + 36, 4, "VBRI") == 0) {
    m.duration = double(be32(b, i + 36 + 14)) * spf / sr;
    return;
  }
  if (tlen > 0) { m.duration = tlen; return; }
  uint64_t payload = f.size > audio_start + i ? f.size - audio_start - i : 0;
  if (f.size >= 128) { Bytes t = f.read(f.size - 128, 3); if (t == "TAG") payload = payload > 128 ? payload - 128 : 0; }
  if (kbps > 0) m.duration = double(payload) * 8.0 / (kbps * 1000.0);
}

// ---- Vorbis comments / FLAC pictures ---------------------------------------------------------
void parse_flac_picture(const Bytes& b, Meta& m, bool want) {
  size_t p = 0;
  uint32_t type = be32(b, p); p += 4;
  uint32_t ml = be32(b, p); p += 4;
  if (p + ml > b.size()) return;
  std::string mime = b.substr(p, ml); p += ml;
  uint32_t dl = be32(b, p); p += 4 + dl + 16;
  if (p + 4 > b.size()) return;
  uint32_t n = be32(b, p); p += 4;
  if (p + n > b.size()) return;
  set_cover(m, b.substr(p, n), mime, type == 3 ? 2 : 1, want);
}

void parse_vorbis_comment(const Bytes& b, size_t p, Meta& m, bool want) {
  if (p + 4 > b.size()) return;
  p += 4 + le32(b, p);
  if (p + 4 > b.size()) return;
  uint32_t n = le32(b, p); p += 4;
  for (uint32_t i = 0; i < n && p + 4 <= b.size(); ++i) {
    uint32_t l = le32(b, p); p += 4;
    if (p + l > b.size()) break;
    std::string kv = b.substr(p, l);
    p += l;
    auto eq = kv.find('=');
    if (eq == std::string::npos) continue;
    std::string k = upper(kv.substr(0, eq)), v = kv.substr(eq + 1);
    if (k == "TITLE") m.title = trim(v);
    else if (k == "ARTIST") { if (m.artist.empty()) m.artist = trim(v); }
    else if (k == "ALBUM") m.album = trim(v);
    else if (k == "ALBUMARTIST") m.albumArtist = trim(v);
    else if (k == "TRACKNUMBER") m.track = trim(v);
    else if (k == "DATE" || k == "YEAR") m.year = trim(v).substr(0, 4);
    else if ((k == "LYRICS" || k == "UNSYNCEDLYRICS" || k == "UNSYNCED LYRICS") && g_want_lyrics) { if (m.lyrics.empty()) m.lyrics = legacy_text(v); }
    else if (k == "METADATA_BLOCK_PICTURE") {
      if (want) parse_flac_picture(base64_decode(v), m, true);
      else m.hasCover = true;
    }
  }
}

bool parse_flac(File& f, uint64_t off, Meta& m, bool want) {
  uint64_t p = off + 4;
  for (int guard = 0; guard < 64; ++guard) {
    Bytes h = f.read(p, 4);
    if (h.size() < 4) break;
    bool last = uint8_t(h[0]) & 0x80;
    int type = uint8_t(h[0]) & 0x7F;
    uint32_t len = (uint32_t(uint8_t(h[1])) << 16) | (uint32_t(uint8_t(h[2])) << 8) | uint8_t(h[3]);
    if (type == 0) {
      Bytes b = f.read(p + 4, 34);
      if (b.size() >= 18) {
        uint64_t sr = (uint64_t(uint8_t(b[10])) << 12) | (uint64_t(uint8_t(b[11])) << 4) | (uint8_t(b[12]) >> 4);
        uint64_t total = (uint64_t(uint8_t(b[13]) & 15) << 32) | be32(b, 14);
        if (sr) m.duration = double(total) / double(sr);
      }
    } else if (type == 4 && len < (16u << 20)) {
      parse_vorbis_comment(f.read(p + 4, len), 0, m, want);
    } else if (type == 6 && len < (64u << 20)) {
      if (want) parse_flac_picture(f.read(p + 4, len), m, true);
      else m.hasCover = true;
    }
    p += 4 + len;
    if (last) break;
  }
  return true;
}

// ---- Ogg -------------------------------------------------------------------------------------
bool parse_ogg(File& f, Meta& m, bool want) {
  // collect the first 2 packets of the first logical stream (identification + comments)
  Bytes pkt[2];
  int np = 0;
  uint64_t p = 0;
  bool opus = false;
  uint32_t rate = 0;
  uint16_t preskip = 0;
  uint32_t serial = 0;
  bool have_serial = false;
  Bytes cur;
  for (int pages = 0; pages < 4096 && np < 2; ++pages) {
    Bytes h = f.read(p, 27);
    if (h.size() < 27 || h.compare(0, 4, "OggS") != 0) break;
    uint32_t ser = le32(h, 14);
    int nseg = uint8_t(h[26]);
    Bytes seg = f.read(p + 27, static_cast<uint64_t>(nseg));
    uint64_t body = 0;
    for (char c : seg) body += uint8_t(c);
    Bytes data = f.read(p + 27 + nseg, body);
    p += 27 + nseg + body;
    if (!have_serial) { serial = ser; have_serial = true; } else if (ser != serial) continue;
    size_t o = 0;
    for (char c : seg) {
      uint8_t l = uint8_t(c);
      cur.append(data, o, l);
      o += l;
      if (l < 255) {
        if (np < 2) pkt[np] = cur;
        ++np;
        cur.clear();
        if (np >= 2) break;
      }
    }
  }
  if (np < 2) return false;
  if (pkt[0].compare(0, 8, "OpusHead") == 0) {
    opus = true;
    preskip = uint16_t(uint8_t(pkt[0][10]) | (uint8_t(pkt[0][11]) << 8));
    rate = 48000;
    if (pkt[1].compare(0, 8, "OpusTags") == 0) parse_vorbis_comment(pkt[1], 8, m, want);
  } else if (pkt[0].size() > 16 && pkt[0].compare(1, 6, "vorbis") == 0) {
    rate = le32(pkt[0], 12);
    if (pkt[1].size() > 7 && pkt[1].compare(1, 6, "vorbis") == 0) parse_vorbis_comment(pkt[1], 7, m, want);
  } else {
    return false;
  }
  // duration: granule position of the last page
  uint64_t tail = std::min<uint64_t>(f.size, 65536 + 512);
  Bytes t = f.read(f.size - tail, tail);
  for (size_t i = t.size(); i >= 14;) {
    --i;
    if (i + 14 <= t.size() && t.compare(i, 4, "OggS") == 0) {
      uint64_t g = uint64_t(le32(t, i + 6)) | (uint64_t(le32(t, i + 10)) << 32);
      if (g != UINT64_MAX && rate) m.duration = std::max(0.0, double(g) - (opus ? preskip : 0)) / double(rate);
      break;
    }
    if (i == 0) break;
  }
  return true;
}

// ---- MP4 -------------------------------------------------------------------------------------
struct Atom { uint64_t off, size, hdr; std::string type; };

bool next_atom(File& f, uint64_t pos, uint64_t end, Atom& a) {
  if (pos + 8 > end) return false;
  Bytes h = f.read(pos, 16);
  if (h.size() < 8) return false;
  a.off = pos;
  a.size = be32(h, 0);
  a.type = h.substr(4, 4);
  a.hdr = 8;
  if (a.size == 1 && h.size() >= 16) { a.size = (uint64_t(be32(h, 8)) << 32) | be32(h, 12); a.hdr = 16; }
  else if (a.size == 0) a.size = end - pos;
  if (a.size < a.hdr || pos + a.size > end) a.size = end - pos;
  return true;
}

std::string mp4_text(File& f, const Atom& item) {  // item -> data atom payload
  uint64_t p = item.off + item.hdr, e = item.off + item.size;
  Atom d;
  while (next_atom(f, p, e, d)) {
    if (d.type == "data" && d.size > d.hdr + 8) return trim(f.read(d.off + d.hdr + 8, d.size - d.hdr - 8));
    p += d.size;
  }
  return {};
}

void parse_mp4(File& f, Meta& m, bool want) {
  Atom a;
  uint64_t p = 0;
  while (next_atom(f, p, f.size, a)) {
    if (a.type == "moov") {
      uint64_t q = a.off + a.hdr, e = a.off + a.size;
      Atom b;
      while (next_atom(f, q, e, b)) {
        if (b.type == "mvhd") {
          Bytes h = f.read(b.off + b.hdr, 32);
          if (!h.empty()) {
            if (uint8_t(h[0]) == 1) {
              uint32_t ts = be32(h, 20);
              uint64_t d = (uint64_t(be32(h, 24)) << 32) | be32(h, 28);
              if (ts) m.duration = double(d) / ts;
            } else {
              uint32_t ts = be32(h, 12), d = be32(h, 16);
              if (ts) m.duration = double(d) / ts;
            }
          }
        } else if (b.type == "udta") {
          uint64_t r = b.off + b.hdr, re = b.off + b.size;
          Atom c;
          while (next_atom(f, r, re, c)) {
            if (c.type == "meta") {
              uint64_t s = c.off + c.hdr + 4, se = c.off + c.size;
              Atom d;
              while (next_atom(f, s, se, d)) {
                if (d.type == "ilst") {
                  uint64_t t = d.off + d.hdr, te = d.off + d.size;
                  Atom it;
                  while (next_atom(f, t, te, it)) {
                    if (it.type == "\xA9nam") m.title = mp4_text(f, it);
                    else if (it.type == "\xA9" "ART") { if (m.artist.empty()) m.artist = mp4_text(f, it); }
                    else if (it.type == "\xA9" "alb") m.album = mp4_text(f, it);
                    else if (it.type == "\xA9" "lyr") { if (g_want_lyrics) m.lyrics = mp4_text(f, it); }
                    else if (it.type == "aART") m.albumArtist = mp4_text(f, it);
                    else if (it.type == "\xA9" "day") m.year = mp4_text(f, it).substr(0, 4);
                    else if (it.type == "trkn") {
                      uint64_t u = it.off + it.hdr, ue = it.off + it.size;
                      Atom dd;
                      while (next_atom(f, u, ue, dd)) {
                        if (dd.type == "data") { Bytes tb = f.read(dd.off + dd.hdr + 8, 4); if (tb.size() >= 4) m.track = std::to_string((uint8_t(tb[2]) << 8) | uint8_t(tb[3])); }
                        u += dd.size;
                      }
                    } else if (it.type == "covr") {
                      uint64_t u = it.off + it.hdr, ue = it.off + it.size;
                      Atom dd;
                      while (next_atom(f, u, ue, dd)) {
                        if (dd.type == "data" && dd.size > dd.hdr + 8) {
                          if (want && dd.size < (64u << 20)) set_cover(m, f.read(dd.off + dd.hdr + 8, dd.size - dd.hdr - 8), "", 2, true);
                          else m.hasCover = true;
                        }
                        u += dd.size;
                      }
                    }
                    t += it.size;
                  }
                }
                s += d.size;
              }
            }
            r += c.size;
          }
        }
        q += b.size;
      }
      return;
    }
    p += a.size;
  }
}

// ---- WAV -------------------------------------------------------------------------------------
void parse_wav(File& f, Meta& m) {
  uint64_t p = 12;
  uint32_t byterate = 0;
  while (p + 8 <= f.size) {
    Bytes h = f.read(p, 8);
    if (h.size() < 8) break;
    uint32_t sz = le32(h, 4);
    if (h.compare(0, 4, "fmt ") == 0) { Bytes b = f.read(p + 8, 16); byterate = le32(b, 8); }
    else if (h.compare(0, 4, "data") == 0) {
      uint64_t n = std::min<uint64_t>(sz, f.size - p - 8);
      if (byterate) m.duration = double(n) / byterate;
      break;
    }
    p += 8 + uint64_t(sz) + (sz & 1);
  }
}

bool read_tags(const std::string& path, Meta& m, bool want) {
  File f(path);
  if (!f.ok() || f.size < 12) return false;
  double tlen = 0;
  uint64_t off = parse_id3v2(f, m, want, &tlen);
  Bytes sig = f.read(off, 12);
  if (sig.compare(0, 4, "fLaC") == 0) return parse_flac(f, off, m, want);
  if (sig.compare(0, 4, "OggS") == 0) return parse_ogg(f, m, want);
  if (sig.compare(0, 4, "RIFF") == 0 && sig.compare(8, 4, "WAVE") == 0) { parse_wav(f, m); return true; }
  if (sig.size() >= 8 && sig.compare(4, 4, "ftyp") == 0) { parse_mp4(f, m, want); return true; }
  mp3_duration(f, off, m, tlen);
  return true;
}

void set_str(JSContext* ctx, JSValue o, const char* k, const std::string& v) {
  JS_SetPropertyStr(ctx, o, k, JS_NewStringLen(ctx, v.data(), v.size()));
}

JSValue tags_read(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  if (argc < 1) return JS_ThrowTypeError(ctx, "read(path, wantCover)");
  const char* p = JS_ToCString(ctx, argv[0]);
  if (!p) return JS_EXCEPTION;
  std::string path(p);
  JS_FreeCString(ctx, p);
  const bool want = argc > 1 && JS_ToBool(ctx, argv[1]) > 0;
  g_want_lyrics = argc > 2 && JS_ToBool(ctx, argv[2]) > 0;
  Meta m;
  bool ok = false;
  try {
    ok = read_tags(path, m, want);
  } catch (...) {
    ok = false;
  }
  if (!ok) return JS_NULL;
  JSValue o = JS_NewObject(ctx);
  set_str(ctx, o, "title", m.title);
  set_str(ctx, o, "artist", m.artist);
  set_str(ctx, o, "album", m.album);
  set_str(ctx, o, "albumArtist", m.albumArtist);
  set_str(ctx, o, "track", m.track);
  set_str(ctx, o, "year", m.year);
  JS_SetPropertyStr(ctx, o, "duration", JS_NewFloat64(ctx, std::isfinite(m.duration) ? m.duration : 0));
  JS_SetPropertyStr(ctx, o, "hasCover", JS_NewBool(ctx, m.hasCover));
  if (g_want_lyrics) set_str(ctx, o, "lyrics", !m.syltLyrics.empty() ? m.syltLyrics : m.lyrics);
  if (want && !m.cover.empty()) {
    JS_SetPropertyStr(ctx, o, "cover", JS_NewArrayBufferCopy(ctx, reinterpret_cast<const uint8_t*>(m.cover.data()), m.cover.size()));
    set_str(ctx, o, "coverExt", m.coverExt);
  }
  return o;
}

// decodeText(ArrayBuffer) -> string: BOM (UTF-8/16) / valid UTF-8 / GBK / Latin-1
JSValue tags_decode(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  size_t n = 0;
  uint8_t* d = argc > 0 ? JS_GetArrayBuffer(ctx, &n, argv[0]) : nullptr;
  if (!d) return JS_ThrowTypeError(ctx, "decodeText(ArrayBuffer)");
  std::string s(reinterpret_cast<char*>(d), n), o;
  if (s.size() >= 3 && s.compare(0, 3, "\xEF\xBB\xBF") == 0) o = s.substr(3);
  else if (s.size() >= 2 && s.compare(0, 2, "\xFF\xFE") == 0) o = utf16_to_utf8(s, false);
  else if (s.size() >= 2 && s.compare(0, 2, "\xFE\xFF") == 0) o = utf16_to_utf8(s, true);
  else if (valid_utf8(s)) o = s;
  else {
    o = gbk_to_utf8(s);
    if (o == s) o = latin1_to_utf8(s);
  }
  return JS_NewStringLen(ctx, o.data(), o.size());
}

int tags_init(JSContext* ctx, JSModuleDef* m) {
  return JS_SetModuleExport(ctx, m, "read", JS_NewCFunction(ctx, tags_read, "read", 3)) == 0 &&
                 JS_SetModuleExport(ctx, m, "decodeText", JS_NewCFunction(ctx, tags_decode, "decodeText", 1)) == 0
             ? 0
             : -1;
}

}  // namespace

bool register_tags(JSContext* ctx) {
  JSModuleDef* m = JS_NewCModule(ctx, "tags", tags_init);
  if (!m) return false;
  return JS_AddModuleExport(ctx, m, "read") == 0 && JS_AddModuleExport(ctx, m, "decodeText") == 0;
}

}  // namespace mm
