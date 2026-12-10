// Host-side crypto primitives for the plugin sandbox (no third-party deps). Raw byte strings in/out;
// functions throw std::runtime_error with a readable message on bad input.
#pragma once
#include <string>

namespace mm::pcrypto {
std::string sha1(const std::string& s);
std::string sha256(const std::string& s);
std::string sha512(const std::string& s);
std::string hmac_sha1(const std::string& key, const std::string& msg);
std::string hmac_sha256(const std::string& key, const std::string& msg);
// AES-128/192/256 by key length. ecb: no iv. pkcs7: pad on encrypt / unpad+validate on decrypt; otherwise
// the data length must be a multiple of 16.
std::string aes_crypt(bool encrypt, const std::string& data, const std::string& key, const std::string& iv, bool ecb, bool pkcs7);
// textbook RSA: data^e mod n; all hex (no 0x). Output lowercase hex left-padded to the modulus byte length.
std::string rsa_nopad_hex(const std::string& data_hex, const std::string& mod_hex, const std::string& exp_hex);
std::string random_bytes(size_t n);
std::string hex_encode(const std::string& raw);
std::string hex_decode(const std::string& hex);  // throws on odd length / bad digit
}  // namespace mm::pcrypto
