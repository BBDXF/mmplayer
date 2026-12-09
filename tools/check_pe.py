#!/usr/bin/env python3
"""check_pe.py <exe>: print PE Subsystem (2 = GUI, 3 = console) and whether an icon group (RT_GROUP_ICON=14) resource exists."""
import struct, sys
d = open(sys.argv[1], "rb").read()
pe = struct.unpack_from("<I", d, 0x3C)[0]
assert d[pe:pe + 4] == b"PE\0\0", "not a PE file"
nsec, = struct.unpack_from("<H", d, pe + 6); osz, = struct.unpack_from("<H", d, pe + 20)
opt = pe + 24; magic, = struct.unpack_from("<H", d, opt)
sub, = struct.unpack_from("<H", d, opt + 68)
dd = opt + (112 if magic == 0x20B else 96)
rva, size = struct.unpack_from("<II", d, dd + 16)  # resource directory
print("Subsystem:", sub, {2: "GUI", 3: "console"}.get(sub, "other"))
secs = [struct.unpack_from("<IIII", d, opt + osz + i * 40 + 8) for i in range(nsec)]  # vsize, va, rawsize, rawptr
def off(r):
    for vs, va, rs, rp in secs:
        if va <= r < va + max(vs, rs): return r - va + rp
def entries(base, o):
    n = struct.unpack_from("<HH", d, o + 12); out = []
    for i in range(n[0] + n[1]):
        nid, t = struct.unpack_from("<II", d, o + 16 + i * 8); out.append((nid, base + (t & 0x7FFFFFFF), bool(t >> 31)))
    return out
icon = ver = False
if rva and off(rva) is not None:
    base = off(rva)
    for nid, o, _ in entries(base, base):
        if nid == 14: icon = True
        if nid == 16: ver = True
print("Resource section:", bool(rva and size))
print("Icon group:", icon)
print("Version info:", ver)
