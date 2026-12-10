#include "plugin_crypto.h"

#include <cstdint>
#include <cstdio>
#include <cstring>
#include <random>
#include <stdexcept>
#include <vector>
#if defined(__linux__)
#include <sys/random.h>
#endif

namespace mm::pcrypto {
namespace {
using Err = std::runtime_error;
inline uint32_t rol32(uint32_t x, int s) { return (x << s) | (x >> (32 - s)); }
inline uint32_t ror32(uint32_t x, int s) { return (x >> s) | (x << (32 - s)); }
inline uint64_t ror64(uint64_t x, int s) { return (x >> s) | (x << (64 - s)); }

// Merkle-Damgard padding: 0x80, zeros, big-endian bit length (lenbytes = 8 or 16).
std::string md_pad(const std::string& s, size_t bs, size_t lenbytes) {
  std::string m = s;
  m.push_back(char(0x80));
  while ((m.size() + lenbytes) % bs) m.push_back(0);
  uint64_t bits = uint64_t(s.size()) * 8;
  std::string l(lenbytes, 0);
  for (int i = 0; i < 8; ++i) l[lenbytes - 1 - i] = char(bits >> (8 * i));
  return m + l;
}
inline uint32_t be32(const uint8_t* p) { return (uint32_t(p[0]) << 24) | (p[1] << 16) | (p[2] << 8) | p[3]; }
inline uint64_t be64(const uint8_t* p) { return (uint64_t(be32(p)) << 32) | be32(p + 4); }

std::string sha1_impl(const std::string& s) {
  uint32_t h[5] = {0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0};
  std::string m = md_pad(s, 64, 8);
  for (size_t o = 0; o < m.size(); o += 64) {
    auto* p = reinterpret_cast<const uint8_t*>(m.data() + o);
    uint32_t w[80];
    for (int i = 0; i < 16; ++i) w[i] = be32(p + 4 * i);
    for (int i = 16; i < 80; ++i) w[i] = rol32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
    for (int i = 0; i < 80; ++i) {
      uint32_t f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5A827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
      else { f = b ^ c ^ d; k = 0xCA62C1D6; }
      uint32_t t = rol32(a, 5) + f + e + k + w[i];
      e = d; d = c; c = rol32(b, 30); b = a; a = t;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e;
  }
  std::string out;
  for (uint32_t v : h) for (int j = 3; j >= 0; --j) out.push_back(char(v >> (8 * j)));
  return out;
}

std::string sha256_impl(const std::string& s) {
  static const uint32_t K[64] = {
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be,
      0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
      0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85,
      0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
      0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f,
      0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};
  uint32_t h[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
  std::string m = md_pad(s, 64, 8);
  for (size_t o = 0; o < m.size(); o += 64) {
    auto* p = reinterpret_cast<const uint8_t*>(m.data() + o);
    uint32_t w[64];
    for (int i = 0; i < 16; ++i) w[i] = be32(p + 4 * i);
    for (int i = 16; i < 64; ++i) {
      uint32_t s0 = ror32(w[i - 15], 7) ^ ror32(w[i - 15], 18) ^ (w[i - 15] >> 3);
      uint32_t s1 = ror32(w[i - 2], 17) ^ ror32(w[i - 2], 19) ^ (w[i - 2] >> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    uint32_t v[8];
    memcpy(v, h, sizeof v);
    for (int i = 0; i < 64; ++i) {
      uint32_t S1 = ror32(v[4], 6) ^ ror32(v[4], 11) ^ ror32(v[4], 25);
      uint32_t ch = (v[4] & v[5]) ^ (~v[4] & v[6]);
      uint32_t t1 = v[7] + S1 + ch + K[i] + w[i];
      uint32_t S0 = ror32(v[0], 2) ^ ror32(v[0], 13) ^ ror32(v[0], 22);
      uint32_t mj = (v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]);
      uint32_t t2 = S0 + mj;
      v[7] = v[6]; v[6] = v[5]; v[5] = v[4]; v[4] = v[3] + t1; v[3] = v[2]; v[2] = v[1]; v[1] = v[0]; v[0] = t1 + t2;
    }
    for (int i = 0; i < 8; ++i) h[i] += v[i];
  }
  std::string out;
  for (uint32_t x : h) for (int j = 3; j >= 0; --j) out.push_back(char(x >> (8 * j)));
  return out;
}

std::string sha512_impl(const std::string& s) {
  static const uint64_t K[80] = {
      0x428a2f98d728ae22ULL, 0x7137449123ef65cdULL, 0xb5c0fbcfec4d3b2fULL, 0xe9b5dba58189dbbcULL, 0x3956c25bf348b538ULL, 0x59f111f1b605d019ULL,
      0x923f82a4af194f9bULL, 0xab1c5ed5da6d8118ULL, 0xd807aa98a3030242ULL, 0x12835b0145706fbeULL, 0x243185be4ee4b28cULL, 0x550c7dc3d5ffb4e2ULL,
      0x72be5d74f27b896fULL, 0x80deb1fe3b1696b1ULL, 0x9bdc06a725c71235ULL, 0xc19bf174cf692694ULL, 0xe49b69c19ef14ad2ULL, 0xefbe4786384f25e3ULL,
      0x0fc19dc68b8cd5b5ULL, 0x240ca1cc77ac9c65ULL, 0x2de92c6f592b0275ULL, 0x4a7484aa6ea6e483ULL, 0x5cb0a9dcbd41fbd4ULL, 0x76f988da831153b5ULL,
      0x983e5152ee66dfabULL, 0xa831c66d2db43210ULL, 0xb00327c898fb213fULL, 0xbf597fc7beef0ee4ULL, 0xc6e00bf33da88fc2ULL, 0xd5a79147930aa725ULL,
      0x06ca6351e003826fULL, 0x142929670a0e6e70ULL, 0x27b70a8546d22ffcULL, 0x2e1b21385c26c926ULL, 0x4d2c6dfc5ac42aedULL, 0x53380d139d95b3dfULL,
      0x650a73548baf63deULL, 0x766a0abb3c77b2a8ULL, 0x81c2c92e47edaee6ULL, 0x92722c851482353bULL, 0xa2bfe8a14cf10364ULL, 0xa81a664bbc423001ULL,
      0xc24b8b70d0f89791ULL, 0xc76c51a30654be30ULL, 0xd192e819d6ef5218ULL, 0xd69906245565a910ULL, 0xf40e35855771202aULL, 0x106aa07032bbd1b8ULL,
      0x19a4c116b8d2d0c8ULL, 0x1e376c085141ab53ULL, 0x2748774cdf8eeb99ULL, 0x34b0bcb5e19b48a8ULL, 0x391c0cb3c5c95a63ULL, 0x4ed8aa4ae3418acbULL,
      0x5b9cca4f7763e373ULL, 0x682e6ff3d6b2b8a3ULL, 0x748f82ee5defb2fcULL, 0x78a5636f43172f60ULL, 0x84c87814a1f0ab72ULL, 0x8cc702081a6439ecULL,
      0x90befffa23631e28ULL, 0xa4506cebde82bde9ULL, 0xbef9a3f7b2c67915ULL, 0xc67178f2e372532bULL, 0xca273eceea26619cULL, 0xd186b8c721c0c207ULL,
      0xeada7dd6cde0eb1eULL, 0xf57d4f7fee6ed178ULL, 0x06f067aa72176fbaULL, 0x0a637dc5a2c898a6ULL, 0x113f9804bef90daeULL, 0x1b710b35131c471bULL,
      0x28db77f523047d84ULL, 0x32caab7b40c72493ULL, 0x3c9ebe0a15c9bebcULL, 0x431d67c49c100d4cULL, 0x4cc5d4becb3e42b6ULL, 0x597f299cfc657e2aULL,
      0x5fcb6fab3ad6faecULL, 0x6c44198c4a475817ULL};
  uint64_t h[8] = {0x6a09e667f3bcc908ULL, 0xbb67ae8584caa73bULL, 0x3c6ef372fe94f82bULL, 0xa54ff53a5f1d36f1ULL,
                   0x510e527fade682d1ULL, 0x9b05688c2b3e6c1fULL, 0x1f83d9abfb41bd6bULL, 0x5be0cd19137e2179ULL};
  std::string m = md_pad(s, 128, 16);
  for (size_t o = 0; o < m.size(); o += 128) {
    auto* p = reinterpret_cast<const uint8_t*>(m.data() + o);
    uint64_t w[80];
    for (int i = 0; i < 16; ++i) w[i] = be64(p + 8 * i);
    for (int i = 16; i < 80; ++i) {
      uint64_t s0 = ror64(w[i - 15], 1) ^ ror64(w[i - 15], 8) ^ (w[i - 15] >> 7);
      uint64_t s1 = ror64(w[i - 2], 19) ^ ror64(w[i - 2], 61) ^ (w[i - 2] >> 6);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    uint64_t v[8];
    memcpy(v, h, sizeof v);
    for (int i = 0; i < 80; ++i) {
      uint64_t S1 = ror64(v[4], 14) ^ ror64(v[4], 18) ^ ror64(v[4], 41);
      uint64_t ch = (v[4] & v[5]) ^ (~v[4] & v[6]);
      uint64_t t1 = v[7] + S1 + ch + K[i] + w[i];
      uint64_t S0 = ror64(v[0], 28) ^ ror64(v[0], 34) ^ ror64(v[0], 39);
      uint64_t mj = (v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]);
      uint64_t t2 = S0 + mj;
      v[7] = v[6]; v[6] = v[5]; v[5] = v[4]; v[4] = v[3] + t1; v[3] = v[2]; v[2] = v[1]; v[1] = v[0]; v[0] = t1 + t2;
    }
    for (int i = 0; i < 8; ++i) h[i] += v[i];
  }
  std::string out;
  for (uint64_t x : h) for (int j = 7; j >= 0; --j) out.push_back(char(x >> (8 * j)));
  return out;
}

template <class H>
std::string hmac(H hash, std::string key, const std::string& msg, size_t bs) {
  if (key.size() > bs) key = hash(key);
  key.resize(bs, 0);
  std::string ip(bs, 0), op(bs, 0);
  for (size_t i = 0; i < bs; ++i) { ip[i] = key[i] ^ 0x36; op[i] = key[i] ^ 0x5c; }
  return hash(op + hash(ip + msg));
}

// ---- AES
struct AesTables {
  uint8_t sbox[256], inv[256];
  AesTables() {
    // generate S-box from GF(2^8) inverse + affine transform
    uint8_t p = 1, q = 1;
    do {
      p = p ^ uint8_t(p << 1) ^ ((p & 0x80) ? 0x1B : 0);
      q ^= q << 1; q ^= q << 2; q ^= q << 4;
      if (q & 0x80) q ^= 0x09;
      uint8_t x = q ^ rol8(q, 1) ^ rol8(q, 2) ^ rol8(q, 3) ^ rol8(q, 4);
      sbox[p] = x ^ 0x63;
    } while (p != 1);
    sbox[0] = 0x63;
    for (int i = 0; i < 256; ++i) inv[sbox[i]] = uint8_t(i);
  }
  static uint8_t rol8(uint8_t x, int s) { return uint8_t((x << s) | (x >> (8 - s))); }
};
const AesTables& T() { static AesTables t; return t; }
inline uint8_t xt(uint8_t x) { return uint8_t((x << 1) ^ ((x & 0x80) ? 0x1B : 0)); }
inline uint8_t gmul(uint8_t a, uint8_t b) {
  uint8_t r = 0;
  while (b) { if (b & 1) r ^= a; a = xt(a); b >>= 1; }
  return r;
}
struct Aes {
  int nr;
  uint8_t rk[15][16];
  explicit Aes(const std::string& key) {
    size_t nk = key.size() / 4;
    nr = int(nk) + 6;
    std::vector<uint8_t> w(16 * (nr + 1));
    memcpy(w.data(), key.data(), key.size());
    uint8_t rc = 1;
    for (size_t i = nk; i < size_t(4 * (nr + 1)); ++i) {
      uint8_t t[4];
      memcpy(t, &w[4 * (i - 1)], 4);
      if (i % nk == 0) {
        uint8_t u = t[0];
        t[0] = T().sbox[t[1]] ^ rc; t[1] = T().sbox[t[2]]; t[2] = T().sbox[t[3]]; t[3] = T().sbox[u];
        rc = xt(rc);
      } else if (nk > 6 && i % nk == 4) {
        for (auto& b : t) b = T().sbox[b];
      }
      for (int j = 0; j < 4; ++j) w[4 * i + j] = w[4 * (i - nk) + j] ^ t[j];
    }
    for (int r = 0; r <= nr; ++r) memcpy(rk[r], &w[16 * r], 16);
  }
  static void addk(uint8_t* s, const uint8_t* k) { for (int i = 0; i < 16; ++i) s[i] ^= k[i]; }
  void enc(uint8_t* s) const {
    addk(s, rk[0]);
    for (int r = 1; r <= nr; ++r) {
      uint8_t t[16];
      for (int c = 0; c < 4; ++c) for (int row = 0; row < 4; ++row) t[4 * c + row] = T().sbox[s[4 * ((c + row) % 4) + row]];
      if (r != nr) {
        for (int c = 0; c < 4; ++c) {
          uint8_t* a = t + 4 * c;
          uint8_t a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3];
          s[4 * c + 0] = xt(a0) ^ (xt(a1) ^ a1) ^ a2 ^ a3;
          s[4 * c + 1] = a0 ^ xt(a1) ^ (xt(a2) ^ a2) ^ a3;
          s[4 * c + 2] = a0 ^ a1 ^ xt(a2) ^ (xt(a3) ^ a3);
          s[4 * c + 3] = (xt(a0) ^ a0) ^ a1 ^ a2 ^ xt(a3);
        }
      } else memcpy(s, t, 16);
      addk(s, rk[r]);
    }
  }
  void dec(uint8_t* s) const {
    addk(s, rk[nr]);
    for (int r = nr - 1; r >= 0; --r) {
      uint8_t t[16];
      for (int c = 0; c < 4; ++c) for (int row = 0; row < 4; ++row) t[4 * ((c + row) % 4) + row] = T().inv[s[4 * c + row]];
      memcpy(s, t, 16);
      addk(s, rk[r]);
      if (r != 0) {
        for (int c = 0; c < 4; ++c) {
          uint8_t* a = s + 4 * c;
          uint8_t a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3];
          a[0] = gmul(a0, 14) ^ gmul(a1, 11) ^ gmul(a2, 13) ^ gmul(a3, 9);
          a[1] = gmul(a0, 9) ^ gmul(a1, 14) ^ gmul(a2, 11) ^ gmul(a3, 13);
          a[2] = gmul(a0, 13) ^ gmul(a1, 9) ^ gmul(a2, 14) ^ gmul(a3, 11);
          a[3] = gmul(a0, 11) ^ gmul(a1, 13) ^ gmul(a2, 9) ^ gmul(a3, 14);
        }
      }
    }
  }
};

// ---- bigint (little-endian 32-bit words, fixed width)
using Big = std::vector<uint32_t>;
int hexval(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}
Big big_from_hex(std::string h, const char* what) {
  if (h.size() >= 2 && h[0] == '0' && (h[1] == 'x' || h[1] == 'X')) h = h.substr(2);
  if (h.empty()) throw Err(std::string(what) + " is empty");
  Big b((h.size() + 7) / 8, 0);
  for (size_t i = 0; i < h.size(); ++i) {
    int v = hexval(h[h.size() - 1 - i]);
    if (v < 0) throw Err(std::string(what) + " is not valid hex");
    b[i / 8] |= uint32_t(v) << (4 * (i % 8));
  }
  return b;
}
size_t bitlen(const Big& b) {
  for (size_t i = b.size(); i-- > 0;)
    if (b[i]) { size_t n = 0; for (uint32_t v = b[i]; v; v >>= 1) ++n; return i * 32 + n; }
  return 0;
}
bool bit(const Big& b, size_t i) { return (b[i / 32] >> (i % 32)) & 1; }
int cmp(const Big& a, const Big& b) {
  for (size_t i = a.size(); i-- > 0;) if (a[i] != b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}
// a += b (same width); returns carry
uint32_t add(Big& a, const Big& b) {
  uint64_t c = 0;
  for (size_t i = 0; i < a.size(); ++i) { c += uint64_t(a[i]) + b[i]; a[i] = uint32_t(c); c >>= 32; }
  return uint32_t(c);
}
void sub(Big& a, const Big& b) {
  int64_t br = 0;
  for (size_t i = 0; i < a.size(); ++i) {
    int64_t d = int64_t(a[i]) - b[i] - br;
    br = d < 0; a[i] = uint32_t(d);
  }
}
// a = (a mod n) given a < 2n, width W where n has headroom (top word zero)
void reduce1(Big& a, const Big& n) { if (cmp(a, n) >= 0) sub(a, n); }
void shl1(Big& a) {
  uint32_t c = 0;
  for (auto& w : a) { uint32_t nc = w >> 31; w = (w << 1) | c; c = nc; }
}
// r = a*b mod n, a,b < n
Big mulmod(const Big& a, const Big& b, const Big& n) {
  Big r(n.size(), 0);
  size_t bl = bitlen(b);
  for (size_t i = bl; i-- > 0;) {
    shl1(r); reduce1(r, n);
    if (bit(b, i)) { add(r, a); reduce1(r, n); }
  }
  return r;
}
}  // namespace

std::string sha1(const std::string& s) { return sha1_impl(s); }
std::string sha256(const std::string& s) { return sha256_impl(s); }
std::string sha512(const std::string& s) { return sha512_impl(s); }
std::string hmac_sha1(const std::string& k, const std::string& m) { return hmac(sha1_impl, k, m, 64); }
std::string hmac_sha256(const std::string& k, const std::string& m) { return hmac(sha256_impl, k, m, 64); }

std::string aes_crypt(bool encrypt, const std::string& data, const std::string& key, const std::string& iv, bool ecb, bool pkcs7) {
  if (key.size() != 16 && key.size() != 24 && key.size() != 32)
    throw Err("AES key must be 16, 24 or 32 bytes (got " + std::to_string(key.size()) + ")");
  if (!ecb && iv.size() != 16) throw Err("AES-CBC iv must be 16 bytes (got " + std::to_string(iv.size()) + ")");
  Aes aes(key);
  std::string in = data;
  if (encrypt) {
    if (pkcs7) in.append(16 - in.size() % 16, char(16 - in.size() % 16));
    else if (in.size() % 16) throw Err("AES input length must be a multiple of 16 when padding is 'none'");
  } else if (in.size() % 16 || (pkcs7 && in.empty())) {
    throw Err("AES ciphertext length must be a non-zero multiple of 16");
  }
  std::string out(in.size(), 0);
  uint8_t prev[16];
  if (!ecb) memcpy(prev, iv.data(), 16);
  for (size_t o = 0; o < in.size(); o += 16) {
    uint8_t b[16];
    memcpy(b, in.data() + o, 16);
    if (encrypt) {
      if (!ecb) for (int i = 0; i < 16; ++i) b[i] ^= prev[i];
      aes.enc(b);
      if (!ecb) memcpy(prev, b, 16);
    } else {
      uint8_t c[16];
      memcpy(c, b, 16);
      aes.dec(b);
      if (!ecb) { for (int i = 0; i < 16; ++i) b[i] ^= prev[i]; memcpy(prev, c, 16); }
    }
    memcpy(&out[o], b, 16);
  }
  if (!encrypt && pkcs7) {
    uint8_t n = uint8_t(out.back());
    if (n < 1 || n > 16 || n > out.size()) throw Err("AES decrypt failed: bad padding (wrong key/iv or corrupt data)");
    for (size_t i = out.size() - n; i < out.size(); ++i)
      if (uint8_t(out[i]) != n) throw Err("AES decrypt failed: bad padding (wrong key/iv or corrupt data)");
    out.resize(out.size() - n);
  }
  return out;
}

std::string rsa_nopad_hex(const std::string& data_hex, const std::string& mod_hex, const std::string& exp_hex) {
  Big n = big_from_hex(mod_hex, "modulus"), d = big_from_hex(data_hex, "data"), e = big_from_hex(exp_hex, "exponent");
  size_t nb = bitlen(n);
  if (nb < 2) throw Err("RSA modulus must be greater than 1");
  if (nb > 4096) throw Err("RSA modulus too large (max 4096 bits)");
  if (bitlen(e) == 0 || bitlen(e) > 4096) throw Err("RSA exponent must be between 1 and 4096 bits");
  size_t W = (nb + 31) / 32 + 1;  // one spare word so doubling never overflows
  n.resize(W, 0); d.resize(std::max(W, d.size()), 0);
  Big dd(d.begin() + W, d.end());
  for (uint32_t w : dd) if (w) throw Err("RSA data must be smaller than the modulus");
  d.resize(W);
  if (cmp(d, n) >= 0) throw Err("RSA data must be smaller than the modulus");
  Big r(W, 0); r[0] = 1;
  for (size_t i = bitlen(e); i-- > 0;) {
    r = mulmod(r, r, n);
    if (bit(e, i)) r = mulmod(r, d, n);
  }
  size_t bytes = (nb + 7) / 8;
  std::string raw(bytes, 0);
  for (size_t i = 0; i < bytes; ++i) raw[bytes - 1 - i] = char((r[i / 4] >> (8 * (i % 4))) & 0xff);
  return hex_encode(raw);
}

std::string random_bytes(size_t n) {
  std::string out(n, 0);
  size_t got = 0;
#if defined(__linux__)
  while (got < n) {
    ssize_t r = getrandom(&out[got], n - got, 0);
    if (r <= 0) break;
    got += size_t(r);
  }
#elif !defined(_WIN32)
  if (FILE* f = fopen("/dev/urandom", "rb")) { got = fread(&out[0], 1, n, f); fclose(f); }
#endif
  if (got < n) {
    std::random_device rd;  // Windows (mingw uses the OS source) and last-resort fallback
    for (; got < n; ++got) out[got] = char(rd() & 0xff);
  }
  return out;
}

std::string hex_encode(const std::string& raw) {
  static const char* h = "0123456789abcdef";
  std::string o;
  o.reserve(raw.size() * 2);
  for (unsigned char c : raw) { o += h[c >> 4]; o += h[c & 15]; }
  return o;
}
std::string hex_decode(const std::string& s) {
  if (s.size() % 2) throw Err("invalid hex: odd length");
  std::string o;
  o.reserve(s.size() / 2);
  for (size_t i = 0; i < s.size(); i += 2) {
    int a = hexval(s[i]), b = hexval(s[i + 1]);
    if (a < 0 || b < 0) throw Err("invalid hex digit");
    o.push_back(char(a * 16 + b));
  }
  return o;
}
}  // namespace mm::pcrypto
